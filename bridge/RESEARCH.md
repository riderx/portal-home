# Feasibility research: private Telegram video calls from a Python bridge

_Researched 2026-11-22 against the packages installed from PyPI that day and read from their source._

## Verdict (read this first)

**Feasible, with the current 3.x stack. Audio and video are both implemented; nothing is faked.**

* Private 1:1 calls (p2p) **with external raw media** work in **py-tgcalls 3.0.1 + ntgcalls 3.0.7**.
  The key-exchange / "stuck in CONNECTING" problems people hit historically were fixed in
  ntgcalls during Aug–Nov 2026 (issues linked below, each confirmed fixed by reporters on real calls).
* Every capability we need exists in the public API, **except two** that we cover ourselves:
  1. *remote camera on/off* is not surfaced by py-tgcalls → we subscribe to ntgcalls'
     `on_remote_source_change` on the binding directly;
  2. *media lost mid-call* (network drop) is handled silently by py-tgcalls → we poll
     `PyTgCalls.calls` every 2 s while a call is up.
* Not tested against real Telegram yet (no account available). See "Untested" at the end.
* Note: the brief said "py-tgcalls latest 2.x". The current release line is **3.x** (2.x is
  obsolete and its p2p support was the problematic one), so the bridge targets 3.x.

Fallback, if real-world tests show video problems: the code already supports audio-only calls
(`start_call` with `video:false`, `set_video:false`), so we can ship audio first without changes.

## Versions used

| Package | Version | Released | Role |
|---|---|---|---|
| [py-tgcalls](https://pypi.org/project/py-tgcalls/) | 3.0.1 | 2026-11-15 | call API (Python) |
| [ntgcalls](https://pypi.org/project/ntgcalls/) | 3.0.7 | 2026-11-12 | native WebRTC engine (wheels: manylinux_2_28 x86_64 + aarch64, cp310–cp314) |
| [kurigram](https://github.com/kurigram-org/kurigram) | 2.2.27 | 2026-11-09 | MTProto client, maintained Pyrogram fork, `import pyrogram`, layer 233 |
| [aiortc](https://pypi.org/project/aiortc/) | 1.16.0 | 2026-11-06 | WebRTC to the Portal |

On the MTProto client: py-tgcalls' optional `[pyrogram]` extra pulls `pyrogrammod` (last release
2026-07). py-tgcalls only checks that the module is called `pyrogram` (`environment.py`) and that
the raw layer has the phone/conference functions it imports (`mtproto/pyrogram_client.py`).
Kurigram (released more recently) meets both: the import of `pytgcalls.mtproto.pyrogram_client`
succeeds and the test `tests/test_tgcalls_api.py` checks the stream descriptions against it.
`pyrogrammod` would be a drop-in alternative.

## Exact APIs (verified in the installed source)

Docs: <https://pytgcalls.github.io> · code: <https://github.com/pytgcalls/pytgcalls> ·
engine: <https://github.com/pytgcalls/ntgcalls>. Official examples used:
[p2p_example](https://github.com/pytgcalls/pytgcalls/tree/master/example/p2p_example),
[frame_sending](https://github.com/pytgcalls/pytgcalls/tree/master/example/frame_sending),
[external_capture](https://github.com/pytgcalls/pytgcalls/tree/master/example/external_capture),
[bridged_calls](https://github.com/pytgcalls/pytgcalls/tree/master/example/bridged_calls).

### (a) Placing an outgoing private call

```python
await call_py.play(user_id,
    MediaStream(ExternalMedia.AUDIO | ExternalMedia.VIDEO,      # or ExternalMedia.AUDIO only
                AudioParameters(48000, 1), VideoParameters(1280, 720, 30)),
    CallConfig(timeout=45))
```

`methods/stream/play.py` → `methods/internal/connect_call.py`: a positive chat id means p2p.
It runs the DH exchange (`create_p2p_call`, `init_exchange`), sends `phone.requestCall`
(`video=True` when the stream has a camera), **waits up to `CallConfig.timeout` for the callee**
(`wait_data`), then `exchange_keys` / `confirm_call` / `connect_p2p`, and finally waits for the
ntgcalls connection to report CONNECTED. `play()` therefore returns only when media is up.
Raises `CallDeclined`, `CallBusy`, `TimedOutAnswer` (no answer; the library sends
`discardCall(missed)` itself) or `TelegramServerError` (ICE/relay failure, ~10 s).

Gotcha: `play` and `leave_call` share a **per-chat mutex** (`mutex.py`). While a call rings,
`leave_call` blocks until the ring timeout. To cancel a ringing call the bridge cancels the
`play()` task first (the mutex is released by `async with`) and then calls `leave_call`, falling
back to a raw `phone.discardCall` (`bridge/telegram.py::_raw_discard`).

### (b) Receiving / accepting / declining incoming calls

* `UpdatePhoneCall(PhoneCallRequested)` → py-tgcalls stores a pending `CallData` and propagates
  `ChatUpdate(chat_id=user_id, status=ChatUpdate.Status.INCOMING_CALL)`
  (`methods/internal/handle_mtproto_updates.py`). Handler:
  `@call_py.on_update(filters.chat_update(ChatUpdate.Status.INCOMING_CALL))`.
* The video flag of the incoming call is **not** in that update. The bridge reads
  `PhoneCallRequested.video` with its own raw handler registered at group −10000 (before
  py-tgcalls' group −9999 handler).
* Accept: `await call_py.play(user_id, stream)` (same method; it finds the pending incoming
  `CallData` and sends `phone.acceptCall`). Decline: `await call_py.leave_call(user_id)`
  (`discardCall(hangup)` while still waiting).
* "Busy" for a second call and "missed" after the Portal-offline timeout use a raw
  `phone.discardCall` with `PhoneCallDiscardReasonBusy` / `…Missed`, which py-tgcalls does not
  expose.

### (c) Sending raw audio and video

```python
await call_py.send_frame(user_id, Device.MICROPHONE, pcm16le_10ms)                       # 48 kHz
await call_py.send_frame(user_id, Device.CAMERA, i420, Frame.Info(width=w, height=h))
```

`methods/stream/send_frame.py` → `NTgCalls.send_external_frame`. Audio is PCM16LE, 10 ms
chunks (`frame_sending` example). For video, ntgcalls' `VideoStreamer::send_data` takes width
and height from each frame's `FrameData` (falling back to the declared size), so any even
resolution works ([video_streamer.cpp](https://github.com/pytgcalls/ntgcalls/blob/master/ntgcalls/src/media/video_streamer.cpp)).

### (d) Receiving remote audio and video

```python
await call_py.record(user_id, RecordStream(audio=True, audio_parameters=AudioParameters(48000, 1), camera=True))

@call_py.on_update(filters.stream_frame(Direction.INCOMING, Device.MICROPHONE | Device.CAMERA))
async def frames(_, update: StreamFrames): ...   # update.frames: [Frame(ssrc, frame: bytes, info)]
```

Audio arrives as PCM16LE at the requested rate/channels; video as I420 with
`info.width/height/rotation` ("auto resolution", `VideoParameters(-1, -1, 0)` in
`types/stream/record_stream.py`). Phone cameras often send `rotation` 90/270; the bridge rotates
the planes before sending them to the Portal (aiortc has no CVO support).

### (e) Hangup, decline, busy, no answer

| Event | How it surfaces |
|---|---|
| callee declines (outgoing) | `play()` raises `CallDeclined`; also `ChatUpdate(DISCARDED_CALL)` |
| callee busy (outgoing) | `play()` raises `CallBusy`; `ChatUpdate(DISCARDED_CALL \| BUSY_CALL)` |
| no answer (outgoing) | `play()` raises `TimedOutAnswer` after `CallConfig.timeout` |
| remote hangs up (active / ringing incoming) | `ChatUpdate(DISCARDED_CALL)`; exact reason in raw `PhoneCallDiscarded.reason` |
| media lost (network) | **nothing**: `handle_connection_changed.py` discards and clears silently → bridge watchdog polls `call_py.calls` |
| remote camera off/on | **not wrapped**: ntgcalls `on_remote_source_change(chat_id, RemoteSource(device=CAMERA, state=ACTIVE/PAUSED/IDLING))`, emitted from p2p `MediaState` signaling ([p2p_call.cpp](https://github.com/pytgcalls/ntgcalls/blob/master/ntgcalls/src/instances/p2p_call.cpp)) |
| local camera off/on | `play(user_id, new_stream)` while connected re-sets capture sources; ntgcalls recomputes `MediaState.video_stopped` and signals it to the peer (`send_media_state`) |

## Known engine issues (all closed) that mattered for this design

* [ntgcalls #70](https://github.com/pytgcalls/ntgcalls/issues/70) — p2p ExternalMedia calls connected only ~50 % of the time (relay candidate parsing). Fixed, reporter: 10/10 on cellular.
* [ntgcalls #58](https://github.com/pytgcalls/ntgcalls/issues/58) — p2p stuck CONNECTING→TIMEOUT after key exchange (the historical "stuck at key exchange"). Fixed in 3.0.0 betas.
* [ntgcalls #44](https://github.com/pytgcalls/ntgcalls/issues/44) — p2p audio silent (paced sender never started). Fixed.
* [ntgcalls #69](https://github.com/pytgcalls/ntgcalls/issues/69) — SIGSEGV when the remote turns the camera off in a p2p ExternalMedia call. Fixed.
* [ntgcalls #51](https://github.com/pytgcalls/ntgcalls/issues/51), [#84](https://github.com/pytgcalls/ntgcalls/issues/84) — SIGSEGV when the callee answers an outgoing p2p ExternalMedia call. Fixed in 3.0.3+ (no recurrence reported).
* [ntgcalls #78](https://github.com/pytgcalls/ntgcalls/issues/78) — early ICE candidates dropped. Fixed in 3.0.3, 15/15 calls on real devices.
* [ntgcalls #73](https://github.com/pytgcalls/ntgcalls/issues/73) — calls with Telegram Web K dropped after 10 s. Fixed.
* [ntgcalls #71](https://github.com/pytgcalls/ntgcalls/issues/71) / [#75](https://github.com/pytgcalls/ntgcalls/issues/75) — p2p→conference migration bugs. Fixed, but see limitations.
* [ntgcalls #83](https://github.com/pytgcalls/ntgcalls/issues/83) (open) — outgoing Opus is mono ~32 kbps VoIP mode like the official apps. Fine for speech.

These issues are the main evidence of the current p2p status: they are recent, reported by
people running production p2p bridges, and closed with confirmations. They also show the engine
is still young, so **pin versions** (`uv.lock`) and upgrade deliberately.

## Limitations and design consequences

1. **One process crash = call lost.** Several of the bugs above were native SIGSEGVs. Docker
   `restart: unless-stopped` brings the bridge back in a few seconds; the Portal reconnects.
2. **Group/conference upgrade not supported.** If a family member adds a third person, Telegram
   migrates the p2p call to a conference (`PhoneCallDiscardReasonMigrateConferenceCall`).
   py-tgcalls follows the migration internally, but the bridge treats it as the call ending (`failed`).
3. **Private API use.** Two features rely on py-tgcalls internals (`_binding.on_remote_source_change`,
   `_p2p_configs`). They are wrapped in try/except and covered by `tests/test_tgcalls_api.py`, which
   will flag a breaking upgrade.
4. **aiortc side** (bridge ↔ Portal):
   * aiortc does not trickle ICE: all bridge candidates are in the `rtc_answer` SDP; the bridge never
     sends `rtc_ice` (it does accept trickled Portal candidates);
   * only the first `stun:` and the first `turn:` entry of `ICE_SERVERS` are used (aioice limitation);
   * UDP ports are random by default; `RTC_UDP_PORTS` pins a range (small wrapper in `bridge/udp_ports.py`);
   * VP8/H.264 encode and decode run in software in the bridge. 720p30 in both directions is fine on
     an x86 VPS with 2 vCPU. On a Raspberry Pi 4, use `VIDEO_MAX_LONG=640 VIDEO_MAX_SHORT=360`
     (the Pi 5 should manage 960×540).
5. **Latency budget.** About 20 ms per direction for frame conversion and pacing, plus both jitter
   buffers. Buffers are bounded: Telegram→Portal audio keeps ≤120 ms, video keeps only the newest
   frame, and stale Portal frames are skipped.
6. **Echo cancellation** is done on the Portal (WebView `getUserMedia` with AEC). The bridge
   relays PCM untouched.
7. **Account / ToS.** This is a user account driven by a library ("userbot"). Telegram allows
   third-party clients built on the official API ID system. New accounts on VoIP numbers are
   often limited or banned, so use a real SIM (see README).

## Untested (needs a real Telegram account)

All Telegram-facing code paths are written to the APIs above but **have not run against Telegram**:

* login (`python -m bridge.login`), contacts and photo sync, message forwarding with real messages;
* outgoing and incoming calls, busy/declined/no-answer mapping, raw `discardCall` busy/missed;
* the actual audio/video quality and A/V sync through ntgcalls ↔ aiortc;
* frame rotation from Android/iOS cameras (rotation direction assumed clockwise per WebRTC);
* turning the camera off/on mid-call on both sides (`set_video`, `remote_video`);
* the media-loss watchdog and Telegram reconnects;
* the real Portal WebView as a WebRTC peer. The bridge ↔ peer path *is* tested with aiortc on
  both ends (`tests/test_webrtc_loopback.py`, `tools/echo_bridge.py` + `tools/fake_portal.py`).

What *is* verified: protocol handling, the call state machine (22 scenarios with a mocked
backend), hub client and retries, contact mapping and sync, message forwarding, media
conversion and bounded buffering, WebRTC media both ways on localhost, py-tgcalls stream
descriptions and API shapes, and the Docker images on arm64 and amd64.
