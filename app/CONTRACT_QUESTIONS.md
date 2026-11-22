# Contract questions and assumptions (app ↔ hub / bridge)

These are gaps I found in `docs/CONTRACT.md` while building the app, with the behavior the app
uses today. Everything listed here is optional. The app works against the contract as it stands.

## Hub `GET /api/device/state` → `settings`: optional extra keys the app reads
| Key | Default | Why |
|---|---|---|
| `adminPin` | `"1234"` | PIN for the hidden admin screen (hold the clock for 5 s). Not in the contract. |
| `iceServers` | none | `RTCIceServer[]` for the Portal's peer connection. The bridge has `ICE_SERVERS` but the Portal cannot see it. Order of precedence: `settings.iceServers` > `hello.iceServers` (see below) > public STUN (Cloudflare and Google). **If the bridge is behind NAT, the Portal needs the same TURN server.** |
| `wakeAliases` | FR: `bonjour portail, bonjour portal, bonjour porte ail, bonjour portails, bon jour portail` | Extra spellings for the fuzzy wake match (French) or extra keywords (English KWS). |
| `voiceModels` | none | Per-kind model override, e.g. `{ "asr": "asr-fr-2023" }` to use the 398 MB French model instead of the default `asr-fr-kroko` (57 MB, about 2.5× less CPU; the 2023 model needs ~1.3 GB free space and does not fit on a Portal Mini). The ids are in `src/lib/voice.ts`. |
| `nightBrightness` | `3` | Window brightness (%) in night mode. |

## Bridge `hello`
- Proposed: `hello.iceServers` (`RTCIceServer[]`), so the bridge can share its TURN credentials. The app
  already uses it when it is present.

## Calls
- `start_call` → the app waits up to 20 s for the first `call_state` that carries the new `callId`.
  If the bridge cannot place the call (unknown contact, Telegram down), please still reply with
  `call_state` `{callId:"<any>", state:"failed", reason}` so the screen shows "L'appel n'a pas pu aboutir"
  right away instead of after the timeout.
- The app sends `rtc_offer` right after the first `call_state` (outgoing) or right after `answer`
  (incoming). ICE is trickled both ways, and candidates that arrive before `rtc_answer` are queued.
- A caller hanging up while we ring: the bridge sends `call_state` `ended`/`no_answer`/`declined` with
  the incoming `callId`. The app stops ringing and shows "Marie a essayé de vous appeler" with a "Rappeler" button.
- Mute is local only (track disabled). Camera off is local and is also sent as `set_video`.
- Only one call at a time: an `incoming_call` during a call is answered with `decline`.

## Hub events
- The app acks every event **before** running it, because `reload`/`restart_app` destroy the JS context.
  Handled ids are also remembered locally for 7 days, so a failed ack never replays a command.
- A legacy `incoming_call` event older than 60 s (`createdAt`) is ignored.
- `install_apk` installs `state.apk` even if its `versionCode` is not newer (explicit command).
  Automatic installs only happen when `nativeVersion < state.minNativeVersion`, at most once every 6 h
  per `versionCode`.

## Assistant
- `set_brightness` from the assistant is written to the **system** brightness (`persist: true`,
  needs WRITE_SETTINGS). Night mode and ringing only change the window brightness, temporarily.
- `context.screen` values: `home | photos | contacts | reminders | admin | call | incoming_call | reminder | night`.
- `context.history` contains the previous 6 turns (`{role:"user"|"assistant", text}`), not the current one.
- When no local ASR is ready and `allowCloudSpeech` is true, the app sends `audio` (WAV 16 kHz mono
  PCM16, file name `speech.wav`) and no `text`.

## Feed
- Photos are cached offline with the Cache API, keyed by feed item `id`. This only works if the
  pre-signed photo URLs send CORS headers (`Access-Control-Allow-Origin: *` or `https://localhost`,
  the Capacitor origin). Without CORS the app still displays photos, but they are not available offline.
- "1 year ago today" uses `takenAt` (±1 day, at least 300 days old). Items with no `takenAt` are never memories.
- The slideshow shows items created in the last 72 h first, then today's memories, then a shuffle of the rest.

## Heartbeat
The app adds these extra fields, which the hub can ignore: `webView`, `android`, `bridge`, `telegram`, `screen`, `night`.
`voice.wake|stt|tts` can also be `"missing"` (no model and nothing downloading) or `"fallback"` (TTS uses Android's engine).

## Reminders
`days` accepts `daily`, `weekdays`, `weekends`, or a comma list `mon,tue,…`, the same as the backend's
`normalizeDays`. Reminders fire in `settings.timezone`. If the app starts up to 10 minutes late, it still fires them.
