# Portal Home — Telegram bridge

Runs grandpa's own Telegram account 24/7 so his Meta Portal can:

* show his Telegram **contacts** (names + profile photos);
* show **photos and messages** the family sends him (as a photo frame);
* make and receive **real private Telegram video calls** with the family's normal Telegram apps.

```
family's Telegram apps ⇄ Telegram (MTProto + p2p call) ⇄ bridge (kurigram + py-tgcalls/ntgcalls)
                                                          ⇅ raw PCM / I420 frames
                                                          bridge (aiortc) ⇄ WebRTC + WSS ⇄ Portal
                                                          bridge → hub API (contacts, feed, call log)
```

Protocols: `../docs/CONTRACT.md` §2. Feasibility and library findings: [RESEARCH.md](RESEARCH.md).
Open contract points: [CONTRACT_QUESTIONS.md](CONTRACT_QUESTIONS.md).

---

## 1. What you need

| | |
|---|---|
| A server, on 24/7 | Linux VPS with a **public IPv4** (recommended, 2 vCPU / 2 GB) or a Raspberry Pi 4/5 at home. amd64 and arm64 are supported. Fly.io works only with a TURN server (§6). |
| Telegram API ID + hash | from <https://my.telegram.org> (§2) |
| A phone number for grandpa | for his Telegram account (§3) |
| The hub URL + `BRIDGE_TOKEN` + `DEVICE_TOKEN` | from the hub deployment (`backend/`) |
| A domain for TLS | e.g. `bridge.example.com` pointing to the server (the Portal connects with `wss://`) |

## 2. Telegram API ID and hash

1. Log in at <https://my.telegram.org> with **grandpa's** phone number (or yours; the API
   app only identifies the software and is not tied to the account that uses it).
2. Open **API development tools** and create an application. Title "Portal Home", platform
   "Other". Any URL works.
3. Copy **App api_id** → `TG_API_ID` and **App api_hash** → `TG_API_HASH`. Keep the hash secret.

## 3. A phone number for grandpa

Telegram needs a real phone number to create the account and to log in once.

* Use a **prepaid SIM or an eSIM from a normal mobile operator**. It only has to receive one
  SMS (or one Telegram code) at setup. After that it can sit in a drawer, but keep it active
  (top it up as the operator requires), because you need it again if the session is ever lost.
* **Avoid VoIP / virtual numbers** (Google Voice, TextNow, many "SMS online" services):
  Telegram often refuses them or limits/bans new accounts created with them.
* Create the account in the official Telegram app first (on any phone). Set his name and
  profile photo, then:
  * Settings → Privacy → **Calls: My Contacts**, and **Phone number: My Contacts**;
  * Settings → Privacy → **Two-Step Verification: on** (strongly recommended);
  * add each family member as a contact, and ask them to add grandpa back: the bridge only
    shows **mutual** contacts and ignores messages and calls from anyone else.

## 4. One-time login → `TG_SESSION_STRING`

On any machine with Python 3.12+ and [uv](https://docs.astral.sh/uv/):

```bash
cd bridge
uv sync
uv run python -m bridge.login          # asks: API ID, API hash, phone, code, 2FA password
```

or with Docker on the server:

```bash
docker compose build
docker compose run --rm -it bridge python -m bridge.login
```

It prints a long **session string**. Put it in `.env` as `TG_SESSION_STRING`. It is a full
login to grandpa's account: keep it secret. You can revoke it any time in Telegram → Settings →
Devices ("Portal Home Bridge").

## 5. Deploy with Docker Compose (VPS or Raspberry Pi)

```bash
git clone … && cd portal/bridge
cp .env.example .env && nano .env      # TG_*, HUB_URL, BRIDGE_TOKEN, DEVICE_TOKEN, BRIDGE_DOMAIN
docker compose run --rm bridge python -m bridge.main --check-config
docker compose --profile tls up -d     # bridge + Caddy (HTTPS/WSS with Let's Encrypt)
docker compose logs -f bridge
curl -s https://bridge.example.com/health
# {"ok":true,"version":"1.0.0","telegram":true,"portal":false,"activeCall":null}
```

Then set the hub setting `bridgeUrl` to `wss://bridge.example.com/portal`
(`PATCH /api/admin/settings`). The Portal picks it up from `/api/device/state`.

Without the `tls` profile only the bridge starts (plain HTTP on `PORT`). Use that if you already
have a reverse proxy. It must support WebSockets and forward `/portal` and `/health`.

**Raspberry Pi:** use 64-bit Raspberry Pi OS (arm64) with Docker installed. The image builds
natively on the Pi. Software video coding is the bottleneck, so on a **Pi 4** set
`VIDEO_MAX_LONG=640` and `VIDEO_MAX_SHORT=360`; a **Pi 5** handles about `960`/`540`. At home,
see the NAT notes below.

**Multi-arch image** (build once, run on both):
`docker buildx build --platform linux/amd64,linux/arm64 -t you/portal-bridge:1.0.0 --push .`

### Network, firewall, UDP

The Portal reaches the bridge over WebRTC. That media is **UDP between the Portal and the
bridge**, separate from the Telegram call, which ntgcalls handles on its own outbound UDP/TCP.

* `docker-compose.yml` uses **host networking**, so aiortc advertises the server's real addresses.
* Open the ports:
  ```bash
  ufw allow 443/tcp && ufw allow 80/tcp        # Caddy (TLS + certificate)
  ufw allow 40000:40100/udp                    # WebRTC to the Portal (RTC_UDP_PORTS)
  ```
  Leave `PORT` (8080) closed to the outside when Caddy is in front.
* Outbound: allow everything (Telegram's call relays use many UDP ports).
* **VPS with a public IP:** this works as is. Google/Cloudflare STUN is the default.
* **Raspberry Pi behind a home router:** the Portal is usually on the *same* LAN, so host
  candidates connect directly. If the Portal is elsewhere, forward UDP 40000–40100 to the Pi or
  add a TURN server.
* **TURN** (needed on Fly.io, on symmetric NAT or strict networks): run
  [coturn](https://github.com/coturn/coturn) on a small VPS, or use a managed TURN (Cloudflare
  Calls TURN, Twilio, Metered). Then set:
  ```bash
  ICE_SERVERS='[{"urls":["stun:stun.l.google.com:19302"]},{"urls":["turn:turn.example.com:3478?transport=udp"],"username":"u","credential":"p"}]'
  ```
  aiortc uses only the **first** `stun:` and the **first** `turn:` entry. The Portal should get
  the same TURN server in its own ICE configuration.

## 6. Fly.io (optional, not recommended)

`fly.toml` is included. Signaling, contacts, messages and the Telegram call itself work on Fly,
but **Fly machines cannot receive UDP on arbitrary ports**, so the bridge → Portal WebRTC
media needs a **TURN server** (`ICE_SERVERS`). Every call is then relayed through it, which adds
latency and costs bandwidth. A €5 VPS with a public IP is simpler and better.

```bash
fly launch --no-deploy --copy-config
fly volumes create bridge_data --size 1
fly secrets set TG_API_ID=… TG_API_HASH=… TG_SESSION_STRING=… HUB_URL=… BRIDGE_TOKEN=… DEVICE_TOKEN=… \
  ICE_SERVERS='[{"urls":["turn:turn.example.com:3478"],"username":"u","credential":"p"}]'
fly deploy
```

`bridgeUrl` = `wss://<app>.fly.dev/portal`. Keep exactly one machine running: two would
fight over the same Telegram session.

## 7. Configuration

| Env | Default | |
|---|---|---|
| `TG_API_ID`, `TG_API_HASH` | — | required (§2) |
| `TG_SESSION_STRING` | — | required (§4) |
| `HUB_URL`, `BRIDGE_TOKEN` | — | required; the hub's bridge API |
| `DEVICE_TOKEN` | — | required; the Portal authenticates to `/portal?token=` with it |
| `PORT` / `HOST` | `8080` / `0.0.0.0` | HTTP + WS listen address |
| `ICE_SERVERS` | Google + Cloudflare STUN | JSON list of RTCIceServer |
| `RTC_UDP_PORTS` | random (`40000-40100` in compose) | UDP range for WebRTC host candidates |
| `DATA_DIR` | `./data` (`/data` in Docker) | small state file (which contact photos were uploaded) |
| `LOG_LEVEL`, `LOG_FORMAT` | `INFO`, `json` | `text` for humans |
| `TG_REACTION` | off | e.g. `👍`: react to forwarded messages |
| `RING_TIMEOUT` | `45` | outgoing → `no_answer` |
| `INCOMING_UNATTENDED_TIMEOUT` | `30` | incoming while the Portal is offline → declined as missed |
| `INCOMING_RING_TIMEOUT` | `60` | incoming, Portal online but nobody answers |
| `PORTAL_GRACE` | `20` | keep a live call if the Portal connection drops |
| `CONTACTS_SYNC_INTERVAL` | `900` | seconds (also syncs on Telegram contact updates) |
| `VIDEO_MAX_LONG` / `VIDEO_MAX_SHORT` / `VIDEO_MAX_FPS` | `1280` / `720` / `30` | video bounds, both directions |
| `AUDIO_CHANNELS` | `1` | PCM channels exchanged with ntgcalls (48 kHz) |

`python -m bridge.main --check-config` lists every missing or invalid variable and exits with
code 2, or prints a summary and exits with 0.

## 8. Testing end to end with `tools/fake_portal.py`

`fake_portal.py` connects like the Portal: it sends a moving test-pattern video and a beeping
440 Hz tone over WebRTC, prints every bridge message, and reports the audio/video it receives
back from Telegram.

**A. Without Telegram** (checks the WebSocket + WebRTC path; also useful for Portal app work):

```bash
uv run python tools/echo_bridge.py --token devtoken --port 8080         # fake Telegram, echoes media
uv run python tools/fake_portal.py --token devtoken call tg_1 --duration 10   # tg_2 = busy, tg_3 = no answer
# type "i" + Enter in the echo bridge terminal, with:  fake_portal.py --token devtoken answer
```

**B. With real accounts** (bridge logged in as grandpa, a family member's phone nearby):

1. `curl https://bridge.example.com/health` shows `"telegram": true`.
2. `uv run python tools/fake_portal.py --url wss://bridge.example.com/portal --token $DEVICE_TOKEN listen`.
   Edit a contact's name in Telegram or send grandpa a photo: you should see `contacts_changed` /
   `new_message`, and the photo appears in the hub feed.
3. **Outgoing:** `… call tg_<family user id> --duration 60` (the ids are in the hub contacts,
   `tg_<user id>`). The family phone rings; answer it with video. Expected:
   `ringing → connecting → active`, the phone shows colour bars and beeps, and fake_portal prints
   growing `audio … video … WxH` counters. Add `--record out.mp4` to save what the phone sends.
4. **Decline / busy / no answer:** repeat and decline on the phone (`declined`). While the
   phone is in another call you get `busy`. Ignore it to get `no_answer` after 45 s.
5. **Incoming:** `… answer --duration 60`, then call grandpa from the phone. You get
   `incoming_call`, it is answered automatically, then `active`.
6. **Camera toggle:** add `--toggle-video` (camera off/on every 10 s). Turn the phone camera
   off/on and watch for `remote_video`.
7. **Portal offline:** stop fake_portal and call grandpa. After 30 s the phone shows the call
   was not answered, and the hub gets a `missed` call-log.

## 9. Development

```bash
uv sync                    # Python 3.12–3.14
uv run pytest              # 75 tests, ~5 s, no network or Telegram needed
uv run python -m bridge.main --check-config
```

Layout:

```
bridge/config.py         env → Config (validation lists every problem)
bridge/logs.py           JSON / text structured logs
bridge/hub_client.py     hub bridge API with retries + backoff
bridge/contacts_sync.py  mutual contacts → hub (names, photos), every 15 min + on updates
bridge/messages.py       photos/text from contacts → hub feed; read-state used as delivery cursor
bridge/calls.py          call state machine (one call at a time) behind a CallBackend interface
bridge/telegram.py       kurigram client + py-tgcalls/ntgcalls CallBackend
bridge/webrtc.py         aiortc session towards the Portal
bridge/media_bridge.py   PCM/I420 conversion, bounded low-latency tracks and consumers
bridge/udp_ports.py      optional fixed UDP port range for aiortc
bridge/portal_ws.py      /portal websocket + /health
bridge/main.py           wiring, Telegram connect with backoff, shutdown
bridge/login.py          one-time interactive login
tools/fake_portal.py     Portal simulator (test pattern + tone)
tools/echo_bridge.py     bridge with a fake echo Telegram (no account needed)
```

## 10. Limitations (from the research)

* **Not yet tested against real Telegram**: everything Telegram-facing is written to the
  verified library APIs, but the first real call is still to come (list in RESEARCH.md).
* One call at a time. A second incoming call gets "busy" and a `busy` call-log.
* If someone turns the 1:1 call into a **group call**, the bridge ends it.
* The bridge does video coding in software (aiortc). Limit the resolution on a Raspberry Pi.
* The Telegram call engine (ntgcalls) is young. Native crashes were fixed recently, and Docker
  restarts the bridge if one happens. Upgrade versions on purpose (`uv lock --upgrade`), then
  run the §8 tests again.
* Only one bridge instance per Telegram session (no HA).
* On macOS, two aiortc peers on the same machine (fake_portal ↔ echo bridge) sometimes stay in
  ICE "checking". This looks like a timing race inside aioice and disappears with debug logging.
  It does not happen in the in-process test suite. Between separate hosts it is untested. Just rerun.
