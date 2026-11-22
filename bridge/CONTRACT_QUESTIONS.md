# Contract questions and decisions (bridge)

Things `docs/CONTRACT.md` does not pin down. For each one the bridge made a choice (marked
**Decision**). Hub and app owners: please confirm or tell us what to change.

## For the hub (`backend/`)

1. **`POST /api/bridge/call-log` values.** Not specified.
   **Decision:** `direction` ∈ `incoming` | `outgoing`; `status` ∈
   `completed` (talked; `durationSec` > 0 possible), `missed` (incoming not answered: caller hung up,
   ring timeout, or Portal offline 30 s), `declined` (grandpa declined an incoming call, or the
   remote declined an outgoing one), `busy` (outgoing: remote busy; incoming: rejected because
   grandpa was already in a call), `no_answer` (outgoing, 45 s), `cancelled` (grandpa hung up
   before the remote answered), `failed` (technical failure). `durationSec` counts from media active.
2. **Photo content type.** `POST /api/bridge/photo` sends `photo` as `image/jpeg` for normal
   Telegram photos. Images sent "as a file" are also forwarded with their original type
   (`image/png`, `image/webp`). Is that OK for the hub/R2, or should the bridge convert them to JPEG?
3. **`takenAt`** = Telegram message date in epoch ms. EXIF is stripped by Telegram for photos.
4. **Captions.** The caption goes into `text`. In an album only the first photo has a caption,
   so the others get `text=""`.
5. **Contacts `relation`** is always `null` from the bridge (the hub keeps admin edits). The
   contacts list is pushed only when it changed. The photo is re-uploaded only when the Telegram
   profile photo changes (tracked in `DATA_DIR/state.json`). Contacts without a profile photo get
   no photo call; the hub keeps a missing or old photo as is. Should a removed photo be cleared?
6. **`GET /api/bridge/config`** is only called at startup as a connectivity/token check. No
   setting is used yet. Bridge settings could go there later (reaction emoji, video size).
7. **Hub down.** Every request retries 6 times with backoff (about 1 minute). Messages that still
   fail stay *unread* in Telegram and are forwarded by the catch-up, which runs 60 s later, after
   a reconnect and at every start. Call logs that fail are dropped (and logged).

## For the Portal app (`app/`)

8. **No outbound `rtc_ice`.** aiortc puts all of its candidates in the `rtc_answer` SDP. The
   Portal must not wait for bridge candidates. Trickled Portal → bridge `rtc_ice` is supported,
   and an empty candidate (end-of-candidates) is ignored.
9. **When to send `rtc_offer`.** For an outgoing call, send it after the first `call_state`
   (which carries the new `callId`). For an incoming call, send it right after `answer`. Offers
   for an unknown `callId` are ignored. A new offer for the same call replaces the session (use it
   after a reconnect).
10. **`answer` may carry `"video": true|false`** (optional extension). Default: video on.
    Grandpa's camera is sent even when the caller started an audio call, so the family sees him.
    The Portal can send `set_video` at any time.
11. **Declining an incoming call** gives `call_state {state:"ended", reason:"declined"}`. The
    state `"declined"` is used only when the *remote* side declines an outgoing call.
12. **`start_call` failures** give `call_state {state:"failed", reason}` with a fresh `callId`:
    `unknown_contact`, `already_in_call` (one call at a time), `telegram_disconnected`.
13. **`call_state.reason` values** (informational): `local_hangup`, `remote_hangup`,
    `connection_lost`, `caller_hung_up`, `declined`, `busy`, `no_answer`, `timeout`,
    `portal_lost`, `webrtc_failed`, `unknown_call`, `bridge_shutdown`, plus exception names for
    `failed`.
14. **`hangup`/`decline`/`answer` for an unknown or finished `callId`** gives
    `call_state {state:"ended", reason:"unknown_call"}`, so a stale UI can reset itself.
15. **Reconnects.** If the Portal websocket (or its WebRTC) drops during a call, the bridge keeps
    the Telegram call for 20 s (`PORTAL_GRACE`). When the Portal reconnects it receives `hello`,
    then the current `call_state` (and `remote_video`), or `incoming_call` again if it is still
    ringing. It must then send a new `rtc_offer`.
16. **`hello` is re-sent** whenever the Telegram connection changes (`telegram:
    connected|disconnected`). Treat any `hello` as a status update.
17. **`remote_video`** is sent on the first remote video frame (`enabled:true`) and when the
    remote camera state changes.
18. **Ringing on an incoming call.** The bridge rings for 60 s while the Portal is connected
    (`INCOMING_RING_TIMEOUT`), then declines as missed. While the Portal is offline it declines
    after 30 s, as the contract says.
19. **WSS.** The bridge serves plain HTTP/WS on `PORT`. `bridgeUrl` must point to a TLS front
    (Caddy profile in `docker-compose.yml`, or Fly's HTTPS). The path stays `/portal`.
20. **Single connection.** A second connection with the right token replaces the first. The old
    one is closed with code **4000** ("replaced"). The Portal should not reconnect-loop on 4000
    if it knows another instance took over (normally there is only one Portal).

## Telegram behaviour

21. **Calls from non-contacts** are declined at once (as a hangup), with no Portal event and
    no call-log (there is no contact id). Grandpa's Telegram privacy setting should also be
    "Calls: My contacts".
22. **Reaction.** The contract mentions an optional ✅ reaction. ✅ is not in Telegram's
    default free reaction set, so the reaction is configurable (`TG_REACTION`, e.g. `👍`) and
    **off by default**.
23. **Ignored message types:** stickers, voice notes, videos, GIFs, polls, locations, contacts,
    service messages, edits. These are still marked read. Should voice notes or videos go to the
    feed later?
24. **Read receipts.** Forwarded messages are marked read, so the family sees ✓✓ when a photo
    reached the frame. Tell us if that is not wanted.
