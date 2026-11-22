"""Telegram side: the MTProto client (Kurigram = maintained Pyrogram fork) and the private-call
backend built on py-tgcalls 3.x / ntgcalls 3.x external media.

Verified APIs (py-tgcalls 3.0.1, ntgcalls 3.0.7 — see RESEARCH.md):

* outgoing: ``PyTgCalls.play(user_id, MediaStream(ExternalMedia.AUDIO | VIDEO, ...), CallConfig(timeout))``
  rings and blocks until the callee answered *and* media connected; raises ``CallDeclined``,
  ``CallBusy`` or ``TimedOutAnswer``.
* incoming: update ``ChatUpdate(INCOMING_CALL)`` (filter ``filters.chat_update``); accept with
  ``play(user_id, stream)``; decline with ``leave_call(user_id)``.
* send media: ``send_frame(user_id, Device.MICROPHONE | CAMERA, data, Frame.Info(...))``.
* receive media: ``record(user_id, RecordStream(audio=True, camera=True))`` then
  ``filters.stream_frame(Direction.INCOMING, Device.MICROPHONE | CAMERA)`` updates.
* remote hangup: ``ChatUpdate(DISCARDED_CALL [| BUSY_CALL])``; we additionally watch the raw
  ``UpdatePhoneCall(PhoneCallDiscarded)`` to know the exact discard reason.
* remote camera on/off: ntgcalls ``on_remote_source_change`` (not wrapped by py-tgcalls, so we
  register it on the binding directly).
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from .calls import CallBusyError, CallDeclinedError, CallEvents, CallFailedError, NoAnswerError

log = logging.getLogger("bridge.telegram")

DEVICE_MODEL = "Portal Home Bridge"
APP_VERSION = "1.0"
SYSTEM_VERSION = "Linux"


def make_client(cfg: Any, *, session_string: str | None = None, name: str = "portal-bridge"):
    from pyrogram import Client

    kwargs: dict[str, Any] = dict(
        name=name,
        api_id=cfg.tg_api_id,
        api_hash=cfg.tg_api_hash,
        device_model=DEVICE_MODEL,
        app_version=APP_VERSION,
        system_version=SYSTEM_VERSION,
        sleep_threshold=30,
    )
    if session_string is not None:
        kwargs["session_string"] = session_string
    else:
        kwargs["in_memory"] = True
    return Client(**kwargs)


class PyTgCallsBackend:
    """``calls.CallBackend`` implemented with py-tgcalls.

    Must be constructed inside the running event loop (PyTgCalls captures the loop).
    """

    def __init__(self, app: Any, *, audio_channels: int = 1, video_width: int = 1280, video_height: int = 720,
                 video_fps: int = 30):
        from pytgcalls import PyTgCalls

        self.app = app
        self.tg = PyTgCalls(app)
        self.audio_channels = audio_channels
        self.video_width, self.video_height, self.video_fps = video_width, video_height, video_fps
        self._listener: CallEvents | None = None
        self._telegram_connected = False
        self.on_connection_change: Any = None  # async callable(bool)
        self._incoming_video: dict[int, bool] = {}
        self._call_ids: dict[int, int] = {}  # phone_call.id -> user_id
        self._input_calls: dict[int, tuple[int, int]] = {}  # user_id -> (id, access_hash)
        self._outgoing: set[int] = set()
        self._media_users: set[int] = set()  # users whose call media is up
        self._watchdog: asyncio.Task | None = None
        self._loop = asyncio.get_running_loop()

    # ---- lifecycle -------------------------------------------------------------

    @property
    def connected(self) -> bool:
        return self._telegram_connected

    def set_listener(self, listener: CallEvents) -> None:
        self._listener = listener

    async def start(self) -> None:
        from pyrogram.handlers import ConnectHandler, DisconnectHandler, RawUpdateHandler
        from pytgcalls import filters as fl
        from pytgcalls.types import ChatUpdate, Device, Direction

        # Must run before py-tgcalls' own raw handler (group -9999) so the video flag of an
        # incoming call is known when INCOMING_CALL is propagated.
        self.app.add_handler(RawUpdateHandler(self._on_raw_update), group=-10000)
        self.app.add_handler(ConnectHandler(self._on_connect))
        self.app.add_handler(DisconnectHandler(self._on_disconnect))

        @self.tg.on_update(fl.chat_update(ChatUpdate.Status.INCOMING_CALL))
        async def _incoming(_, update: ChatUpdate):
            if update.chat_id > 0:
                video = self._incoming_video.get(update.chat_id, False)
                self._spawn(self._emit("on_incoming_call", update.chat_id, video))

        @self.tg.on_update(fl.chat_update(ChatUpdate.Status.DISCARDED_CALL))
        async def _discarded(_, update: ChatUpdate):
            if update.chat_id > 0:
                busy = bool(update.status & ChatUpdate.Status.BUSY_CALL)
                self._media_users.discard(update.chat_id)
                self._spawn(self._emit("on_call_discarded", update.chat_id, "busy" if busy else "hangup"))

        @self.tg.on_update(fl.stream_frame(Direction.INCOMING, Device.MICROPHONE))
        async def _audio(_, update):
            frames = update.frames
            if not frames:
                return
            pcm = frames[0].frame if len(frames) == 1 else _mix_pcm16([f.frame for f in frames])
            await self._emit("on_remote_audio", update.chat_id, pcm)

        @self.tg.on_update(fl.stream_frame(Direction.INCOMING, Device.CAMERA))
        async def _video(_, update):
            for f in update.frames[-1:]:  # only the newest frame matters
                info = f.info
                rot = int(getattr(getattr(info, "rotation", 0), "value", getattr(info, "rotation", 0)) or 0)
                await self._emit("on_remote_video", update.chat_id, f.frame, int(info.width), int(info.height), rot)

        await self.tg.start()  # starts the pyrogram client too
        self._telegram_connected = True
        # Remote camera on/off (MediaState signaling) — py-tgcalls does not subscribe to it.
        try:
            self.tg._binding.on_remote_source_change(
                lambda chat_id, src: asyncio.run_coroutine_threadsafe(self._remote_source(chat_id, src), self._loop)
            )
        except Exception as e:  # pragma: no cover - depends on ntgcalls internals
            log.warning("cannot subscribe to remote source changes", extra={"error": str(e)})
        self._watchdog = asyncio.create_task(self._watch_calls(), name="tg-call-watchdog")

    async def stop(self) -> None:
        if self._watchdog:
            self._watchdog.cancel()
        for uid in list(self._media_users):
            try:
                await asyncio.wait_for(self.tg.leave_call(uid), 5)
            except Exception:
                pass
        try:
            await self.app.stop()
        except Exception:
            pass

    def _spawn(self, coro) -> None:
        t = asyncio.ensure_future(coro)
        t.add_done_callback(lambda task: task.cancelled() or task.exception() and log.error(
            "telegram event handler failed", extra={"error": repr(task.exception())}))

    async def _emit(self, name: str, *args) -> None:
        if self._listener is None:
            return
        try:
            await getattr(self._listener, name)(*args)
        except Exception:
            log.exception("call event handler failed", extra={"event": name})

    async def _on_connect(self, client, session) -> None:
        if session is not getattr(client, "session", session):
            return
        if not self._telegram_connected:
            self._telegram_connected = True
            log.info("telegram connected")
            if self.on_connection_change:
                await self.on_connection_change(True)

    async def _on_disconnect(self, client, session) -> None:
        if session is not getattr(client, "session", session):
            return
        if self._telegram_connected:
            self._telegram_connected = False
            log.warning("telegram disconnected (client will reconnect)")
            if self.on_connection_change:
                await self.on_connection_change(False)

    async def _remote_source(self, chat_id: int, src: Any) -> None:
        from ntgcalls import StreamDevice, StreamStatus

        if chat_id <= 0 or src.device != StreamDevice.CAMERA:
            return
        await self._emit("on_remote_video_state", chat_id, src.state == StreamStatus.ACTIVE)

    async def _on_raw_update(self, client, update, users, chats) -> None:
        from pyrogram.raw.types import (
            PhoneCall, PhoneCallAccepted, PhoneCallDiscarded, PhoneCallDiscardReasonBusy,
            PhoneCallDiscardReasonHangup, PhoneCallDiscardReasonMissed, PhoneCallRequested, PhoneCallWaiting,
            UpdatePhoneCall,
        )

        if not isinstance(update, UpdatePhoneCall):
            return
        pc = update.phone_call
        my_id = getattr(getattr(client, "me", None), "id", None)

        def other(c) -> int:
            if my_id is not None and c.admin_id == my_id:
                return c.participant_id
            if my_id is not None and c.participant_id == my_id:
                return c.admin_id
            return c.admin_id if isinstance(c, PhoneCallRequested) else c.participant_id

        if isinstance(pc, (PhoneCallRequested, PhoneCallWaiting, PhoneCallAccepted, PhoneCall)):
            uid = other(pc)
            self._call_ids[pc.id] = uid
            self._input_calls[uid] = (pc.id, pc.access_hash)
            if isinstance(pc, PhoneCallRequested):
                self._incoming_video[uid] = bool(getattr(pc, "video", False))
            if isinstance(pc, PhoneCallAccepted) and uid in self._outgoing:
                self._spawn(self._emit("on_call_accepted", uid))
        elif isinstance(pc, PhoneCallDiscarded):
            uid = self._call_ids.pop(pc.id, None)
            if uid is None:
                return
            self._input_calls.pop(uid, None)
            self._incoming_video.pop(uid, None)
            self._media_users.discard(uid)
            r = pc.reason
            if isinstance(r, PhoneCallDiscardReasonBusy):
                reason = "busy"
            elif isinstance(r, PhoneCallDiscardReasonMissed):
                reason = "missed"
            elif isinstance(r, PhoneCallDiscardReasonHangup) or r is None:
                reason = "hangup"
            elif type(r).__name__ == "PhoneCallDiscardReasonMigrateConferenceCall":
                log.warning("call migrated to a conference call (not supported by the bridge)")
                reason = "failed"
            else:
                reason = "disconnect"
            self._spawn(self._emit("on_call_discarded", uid, reason))

    async def _watch_calls(self) -> None:
        """ntgcalls drops a p2p call silently on network failure; detect it here."""
        while True:
            await asyncio.sleep(2)
            if not self._media_users:
                continue
            try:
                live = set((await self.tg.calls).keys())
            except Exception:
                continue
            for uid in list(self._media_users):
                if uid not in live:
                    self._media_users.discard(uid)
                    log.warning("telegram call media disappeared", extra={"userId": uid})
                    await self._emit("on_call_discarded", uid, "disconnect")

    # ---- streams ---------------------------------------------------------------

    def _capture_stream(self, video: bool):
        from pytgcalls.types import ExternalMedia, MediaStream
        from pytgcalls.types.raw import AudioParameters, VideoParameters

        media = ExternalMedia.AUDIO | ExternalMedia.VIDEO if video else ExternalMedia.AUDIO
        return MediaStream(
            media,
            AudioParameters(bitrate=48000, channels=self.audio_channels),
            VideoParameters(width=self.video_width, height=self.video_height, frame_rate=self.video_fps,
                            adjust_by_height=False),
            video_flags=MediaStream.Flags.AUTO_DETECT if video else MediaStream.Flags.IGNORE,
        )

    def _playback_stream(self):
        from pytgcalls.types import RecordStream
        from pytgcalls.types.raw import AudioParameters

        return RecordStream(audio=True, audio_parameters=AudioParameters(bitrate=48000, channels=self.audio_channels),
                            camera=True)

    async def _after_connect(self, user_id: int) -> None:
        self._media_users.add(user_id)
        await self.tg.record(user_id, self._playback_stream())

    # ---- CallBackend -----------------------------------------------------------

    async def place_call(self, user_id: int, video: bool, timeout: float) -> None:
        from pytgcalls.exceptions import CallBusy, CallDeclined, CallDiscarded, TimedOutAnswer
        from pytgcalls.types import CallConfig

        self._outgoing.add(user_id)
        try:
            await self.tg.play(user_id, self._capture_stream(video), CallConfig(timeout=int(timeout)))
            await self._after_connect(user_id)
        except CallBusy as e:
            raise CallBusyError(str(e)) from e
        except CallDeclined as e:
            raise CallDeclinedError(str(e)) from e
        except CallDiscarded as e:
            raise CallDeclinedError(str(e)) from e
        except TimedOutAnswer as e:
            raise NoAnswerError(str(e)) from e
        except asyncio.CancelledError:
            raise
        except Exception as e:
            await self._quiet_leave(user_id)
            raise CallFailedError(f"{type(e).__name__}: {e}") from e
        finally:
            self._outgoing.discard(user_id)

    async def accept_call(self, user_id: int, video: bool) -> None:
        try:
            await self.tg.play(user_id, self._capture_stream(video))
            await self._after_connect(user_id)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            await self._quiet_leave(user_id)
            raise CallFailedError(f"{type(e).__name__}: {e}") from e

    async def decline_call(self, user_id: int, reason: str = "hangup") -> None:
        if reason in ("busy", "missed") and await self._raw_discard(user_id, reason):
            # also drop py-tgcalls' pending key-exchange state for this user
            try:
                self.tg._p2p_configs.pop(user_id, None)
            except Exception:
                pass
            return
        await self._quiet_leave(user_id)

    async def hangup(self, user_id: int) -> None:
        self._media_users.discard(user_id)
        await self._quiet_leave(user_id)

    async def _quiet_leave(self, user_id: int) -> None:
        from pytgcalls.exceptions import NotInCallError

        try:
            await asyncio.wait_for(self.tg.leave_call(user_id), timeout=10)
            return
        except NotInCallError:
            pass
        except Exception as e:
            log.debug("leave_call failed", extra={"error": f"{type(e).__name__}: {e}"})
        await self._raw_discard(user_id, "hangup")

    async def _raw_discard(self, user_id: int, reason: str) -> bool:
        """Discard a Telegram call directly (exact reason), bypassing py-tgcalls' per-chat lock."""
        from pyrogram.raw.functions.phone import DiscardCall
        from pyrogram.raw.types import (
            InputPhoneCall, PhoneCallDiscardReasonBusy, PhoneCallDiscardReasonHangup, PhoneCallDiscardReasonMissed,
        )

        ids = self._input_calls.get(user_id)
        if ids is None:
            return False
        r = {"busy": PhoneCallDiscardReasonBusy, "missed": PhoneCallDiscardReasonMissed}.get(
            reason, PhoneCallDiscardReasonHangup)()
        try:
            await self.app.invoke(DiscardCall(peer=InputPhoneCall(id=ids[0], access_hash=ids[1]), duration=0,
                                              reason=r, connection_id=0, video=False))
            return True
        except Exception as e:
            log.debug("raw DiscardCall failed", extra={"error": f"{type(e).__name__}: {e}"})
            return False

    async def set_video(self, user_id: int, enabled: bool) -> None:
        # Re-setting the capture sources adds/removes the camera; ntgcalls then signals the new
        # MediaState (video active/inactive) to the other side.
        await self.tg.play(user_id, self._capture_stream(enabled))

    async def send_audio(self, user_id: int, pcm: bytes) -> None:
        from pytgcalls.types import Device

        await self.tg.send_frame(user_id, Device.MICROPHONE, pcm)

    async def send_video(self, user_id: int, i420: bytes, width: int, height: int) -> None:
        from pytgcalls.types import Device, Frame

        await self.tg.send_frame(user_id, Device.CAMERA, i420, Frame.Info(width=width, height=height))


def _mix_pcm16(chunks: list[bytes]) -> bytes:
    import numpy as np

    n = min(len(c) for c in chunks) // 2
    acc = np.zeros(n, dtype=np.int32)
    for c in chunks:
        acc += np.frombuffer(c, dtype=np.int16, count=n)
    return np.clip(acc, -32768, 32767).astype(np.int16).tobytes()
