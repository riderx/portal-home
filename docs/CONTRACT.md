# Portal Home — architecture & API contract (v2)

```
 ┌───────────────────── Meta Portal (Android 9, API 28, arm64, no Google services) ─────────────────────┐
 │  app/  Capacitor app "Portal Home" (HOME launcher)                                                     │
 │   ├─ Web UI (React + TS + Vite) ── live-updated with Capgo (@capgo/capacitor-updater)                 │
 │   └─ Native plugin "PortalNative" (Kotlin, ships in the APK, rarely changes):                         │
 │        always-on offline wake word + streaming STT (sherpa-onnx), Piper TTS, foreground service,       │
 │        boot start, volume/brightness, screen on/off, APK self-update, device info                       │
 └───────────────┬───────────────────────────────────────────────┬────────────────────────────────────────┘
                 │ HTTPS (state, feed, assistant)                 │ WSS + WebRTC (calls, instant events)
       ┌─────────▼──────────┐   bridge API (BRIDGE_TOKEN)   ┌─────▼──────────────────────────────┐
       │ backend/  "hub"    │◄──────────────────────────────┤ bridge/  Telegram bridge (Python)  │
       │ Cloudflare Worker  │                               │ grandpa's own Telegram account:    │
       │ D1 · R2 · Claude   │                               │ Pyrogram + py-tgcalls (ntgcalls)   │
       │ Workers AI         │                               │ + aiortc (WebRTC to the Portal)    │
       └────────────────────┘                               └──────────────┬─────────────────────┘
                                                                           │ real Telegram calls,
                                                                           ▼ messages, photos
                                                                 family's Telegram apps
```

Timestamps = epoch ms. All JSON unless stated. The device only needs **hub URL + device token** at first install; everything else (bridge URL, wake word, language, feature flags) comes from `GET /api/device/state` → `settings` and can be changed remotely.

## Secrets / tokens
| Token | Who holds it | Used for |
|---|---|---|
| `DEVICE_TOKEN` | Portal, hub, bridge | Portal → hub (`Authorization: Bearer`) and Portal → bridge WS (`?token=`) |
| `BRIDGE_TOKEN` | bridge, hub | bridge → hub (`Authorization: Bearer`) |
| `ADMIN_TOKEN` | you | remote admin API (`Authorization: Bearer`) |
| `FAMILY_PASSCODE` | family | family web page |

---

## 1. Hub (Cloudflare Worker, `backend/`)

### Device
`GET /api/device/state` (polled every 30 s and on WS reconnect; cheap)
```json
{
  "serverTime": 1764000000000,
  "settings": {
    "grandpaName": "Papy", "language": "fr", "city": "Lyon", "lat": 45.76, "lon": 4.83, "timezone": "Europe/Paris",
    "wakeWord": "bonjour portail",
    "bridgeUrl": "wss://bridge.example.com/portal",          // null => Telegram calls unavailable
    "nightStart": "22:00", "nightEnd": "07:00",
    "slideSeconds": 12,
    "allowCloudSpeech": true,                                 // cloud STT fallback allowed
    "highAccuracyStt": false,                                 // use Parakeet when RAM allows
    "voice": "local",                                         // "local" (Piper) | "cloud" (hub TTS)
    "updateChannel": "production"                             // Capgo channel
  },
  "contacts": [
    { "id": "tg_123456", "name": "Marie", "relation": "granddaughter", "photoUrl": "https://hub/c/tg_123456?sig=…",
      "channel": "telegram", "favorite": true }
  ],
  "reminders": [ { "id": "r_1", "time": "08:00", "days": "daily", "text": "Take your blood pressure pill" } ],
  "events": [ { "id": "ev_1", "type": "command", "command": "reload", "createdAt": 1764000000000 } ],
  "feedVersion": 1764000000000,
  "minNativeVersion": 1,                                      // native plugin version required by current web bundle
  "apk": { "versionCode": 2, "url": "https://hub/apk/portal-home-2.apk?sig=…" }   // null if none
}
```
`channel`: `"telegram"` (call via bridge) or `"web"` (fallback WebRTC room at `/call/:room`, link sent by Telegram bot if configured).

Event types: `command` with `command` ∈ `reload` (reload web app), `restart_voice`, `restart_app`, `install_apk` (uses `apk`), `show_message` (+`text`), `speak` (+`text`), `set_volume` (+`level`). Legacy `incoming_call` (web-room calls) `{callId, from, roomUrl}`. Ack: `POST /api/device/events/:id/ack`.

`GET /api/device/feed?limit=500` → `{ items: [{ id, kind: "photo"|"note", url, caption, text, sender, source: "telegram"|"upload"|"google_photos", createdAt, takenAt }] }` newest first. Photo URLs are pre-signed.

`POST /api/device/assistant` multipart: `text` (on-device transcript, preferred) **or** `audio` (WAV 16 kHz mono PCM16, fallback only), `context` (JSON `{history:[{role,text}], screen, weather, localTime}`), `wantAudio` (`"false"` when the Portal speaks with local Piper).
→ `{ transcript, reply, audioUrl|null, expectsFollowUp, actions: [...] }` with actions:
- `{ "type": "start_call", "contactId": "tg_123", "contactName": "Marie", "channel": "telegram", "video": true }` → Portal asks the bridge to call.
  For `channel:"web"` it also carries `callId` and `roomUrl`.
- `{ "type": "show_photos", "sender": "Marie" }` (sender optional) · `{ "type": "set_volume", "level": 80 }` · `{ "type": "set_brightness", "level": 60 }`
- `{ "type": "show_home" }` · `{ "type": "end_call" }` · `{ "type": "answer_call" }` · `{ "type": "reminders_changed" }`

`POST /api/device/call` `{contactId}` (web channel only) → `{callId, roomUrl}`. `POST /api/device/call/:id/status` `{status}`.
`POST /api/device/heartbeat` `{ appVersion, bundleVersion, nativeVersion, battery, freeRamMb, voice: {wake: "ready"|"downloading"|"error", stt: "...", tts: "..."}, lastError }`.
`POST /api/device/log` `{ level, message, at }[]` (batched, for remote debugging).

### Bridge → hub (`Authorization: Bearer BRIDGE_TOKEN`)
- `PUT /api/bridge/contacts` `{ contacts: [{ id: "tg_<userId>", name, relation|null }] }` → full replace of telegram-channel contacts (keeps `favorite`/`relation` edits made by admin).
- `PUT /api/bridge/contacts/:id/photo` body = JPEG → contact picture.
- `POST /api/bridge/photo` multipart `photo`, `sender`, `text`, `takenAt` → feed (AI caption added).
- `POST /api/bridge/note` `{ sender, text }` → feed note.
- `POST /api/bridge/call-log` `{ contactId, direction, status, durationSec }` (for the assistant: "Marie tried to call you").
- `GET /api/bridge/config` → `{ settings }`.

### Admin (`Authorization: Bearer ADMIN_TOKEN`) — everything remote after first install
- `GET /api/admin/status` → last heartbeat, recent logs, versions.
- `PATCH /api/admin/settings` `{ ...partial settings }` (stored in D1, overrides wrangler vars).
- `POST /api/admin/command` `{ command, ...args }` → queued as device event.
- `PATCH /api/admin/contacts/:id` `{ relation?, favorite?, name? }`.
- `PUT /api/admin/apk?versionCode=N` body = APK → stored in R2, advertised in state.

### Family web page (`X-Family-Passcode`)
Unchanged: `GET /`, `POST /api/family/upload`, `POST /api/family/call` (web room), reminders CRUD.

---

## 2. Bridge (`bridge/`, Python, Docker)

Env: `TG_API_ID`, `TG_API_HASH`, `TG_SESSION_STRING` (created once with `python -m bridge.login`), `HUB_URL`, `BRIDGE_TOKEN`, `DEVICE_TOKEN`, `PORT` (default 8080), optional `ICE_SERVERS` JSON.

Responsibilities:
1. Sync grandpa's Telegram contacts (mutual contacts, names + profile photos) to the hub every 15 min and on change.
2. Forward incoming private messages from contacts: photos → `/api/bridge/photo`, text → `/api/bridge/note`. Ignore non-contacts (spam). Optionally send a ✅ reaction.
3. Calls: place/receive **private Telegram calls** (py-tgcalls / ntgcalls p2p) and relay media to/from the Portal over WebRTC (aiortc). One call at a time.

### Portal ↔ bridge WebSocket: `GET wss://<bridge>/portal?token=DEVICE_TOKEN`
Portal keeps it open permanently (reconnect with backoff, ping every 20 s). JSON messages:

Bridge → Portal
- `{ "type": "hello", "bridgeVersion": "1.0.0", "telegram": "connected"|"disconnected" }`
- `{ "type": "incoming_call", "callId": "c1", "contactId": "tg_123", "name": "Marie", "video": true }`
- `{ "type": "call_state", "callId": "c1", "state": "ringing"|"connecting"|"active"|"ended"|"declined"|"busy"|"no_answer"|"failed", "reason"?: "…" }`
- `{ "type": "rtc_answer", "callId": "c1", "sdp": "…" }` · `{ "type": "rtc_ice", "callId": "c1", "candidate": {…} }`
- `{ "type": "remote_video", "callId": "c1", "enabled": true }` (other side turned camera on/off)
- `{ "type": "contacts_changed" }` · `{ "type": "new_message" }` (Portal refetches feed/state)

Portal → Bridge
- `{ "type": "start_call", "contactId": "tg_123", "video": true }` → bridge replies `call_state` with a new `callId`
- `{ "type": "answer", "callId": "c1" }` · `{ "type": "decline", "callId": "c1" }` · `{ "type": "hangup", "callId": "c1" }`
- `{ "type": "rtc_offer", "callId": "c1", "sdp": "…" }` · `{ "type": "rtc_ice", "callId": "c1", "candidate": {…} }`
- `{ "type": "set_video", "callId": "c1", "enabled": false }` · `{ "type": "ping" }` → `{ "type": "pong" }`

Media flow: as soon as the Portal starts or answers a call it creates an `RTCPeerConnection` (camera 1280×720 + mic with echo cancellation), sends `rtc_offer`; the bridge (aiortc) answers. Bridge forwards Portal audio (48 kHz PCM) + video frames (I420) into the Telegram call via ntgcalls external media, and Telegram's remote audio/video frames back into aiortc tracks sent to the Portal. ICE servers: `ICE_SERVERS` or Google/Cloudflare STUN; the bridge should be on a public IP or behind TURN.
