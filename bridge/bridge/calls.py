"""Call state machine: one Telegram private call at a time, bridged to the Portal.

The Telegram side is abstracted behind :class:`CallBackend` (real implementation:
``bridge.telegram.PyTgCallsBackend``) and the Portal media side behind an RTC session factory
(real implementation: ``bridge.webrtc.RtcSession``). This keeps the state machine testable.

Portal-visible states (``call_state.state``): ringing, connecting, active, ended, declined, busy,
no_answer, failed. Call-log statuses posted to the hub: completed, missed, declined, busy,
no_answer, failed, cancelled.
"""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Protocol

from .contacts_sync import ContactsSync, contact_id_for, user_id_from_contact_id

log = logging.getLogger("bridge.calls")


# ---------------------------------------------------------------------------
# Telegram call backend interface
# ---------------------------------------------------------------------------


class CallError(Exception):
    reason = "failed"


class CallBusyError(CallError):
    reason = "busy"


class CallDeclinedError(CallError):
    reason = "declined"


class NoAnswerError(CallError):
    reason = "no_answer"


class CallFailedError(CallError):
    reason = "failed"


class CallEvents(Protocol):
    async def on_incoming_call(self, user_id: int, video: bool) -> None: ...
    async def on_call_accepted(self, user_id: int) -> None: ...
    async def on_call_discarded(self, user_id: int, reason: str) -> None: ...
    async def on_remote_audio(self, user_id: int, pcm: bytes) -> None: ...
    async def on_remote_video(self, user_id: int, i420: bytes, width: int, height: int, rotation: int) -> None: ...
    async def on_remote_video_state(self, user_id: int, enabled: bool) -> None: ...


class CallBackend(Protocol):
    """What the call manager needs from the Telegram call layer."""

    @property
    def connected(self) -> bool: ...

    def set_listener(self, listener: CallEvents) -> None: ...

    async def place_call(self, user_id: int, video: bool, timeout: float) -> None:
        """Ring ``user_id``; return once media is connected. Raises CallBusyError, CallDeclinedError,
        NoAnswerError (after ``timeout``) or CallFailedError, having already discarded the Telegram
        call. Cancellation must be safe (the manager then calls ``hangup``)."""

    async def accept_call(self, user_id: int, video: bool) -> None:
        """Accept a ringing incoming call; return once media is connected."""

    async def decline_call(self, user_id: int, reason: str = "hangup") -> None:
        """Reject an incoming call. reason: hangup (declined) | busy | missed."""

    async def hangup(self, user_id: int) -> None: ...

    async def set_video(self, user_id: int, enabled: bool) -> None: ...

    async def send_audio(self, user_id: int, pcm: bytes) -> None: ...

    async def send_video(self, user_id: int, i420: bytes, width: int, height: int) -> None: ...


class PortalLink(Protocol):
    @property
    def connected(self) -> bool: ...

    async def send(self, message: dict[str, Any]) -> bool: ...


class RtcSessionLike(Protocol):
    async def handle_offer(self, sdp: str) -> str: ...
    async def add_ice(self, candidate: dict[str, Any] | None) -> None: ...
    def push_audio(self, pcm: bytes) -> None: ...
    def push_video(self, i420: bytes, width: int, height: int, rotation: int = 0) -> None: ...
    def set_send_video(self, enabled: bool) -> None: ...
    async def close(self) -> None: ...


RtcFactory = Callable[["Call", "CallManager"], RtcSessionLike]


# ---------------------------------------------------------------------------
# Call model
# ---------------------------------------------------------------------------

RINGING, CONNECTING, ACTIVE, ENDED = "ringing", "connecting", "active", "ended"


def new_call_id() -> str:
    return "c" + secrets.token_hex(6)


@dataclass(eq=False)
class Call:
    id: str
    user_id: int
    contact_id: str
    name: str
    direction: str  # "outgoing" | "incoming"
    video: bool  # video requested at setup (incoming: caller's flag)
    state: str = RINGING
    created_at: float = field(default_factory=time.monotonic)
    accepted: bool = False  # remote picked up (outgoing) / we accepted (incoming)
    answered_at: float | None = None  # media became active
    ended: bool = False
    local_video: bool = True  # Portal camera is being sent
    remote_video: bool | None = None
    task: asyncio.Task | None = None
    timer: asyncio.TimerHandle | asyncio.Task | None = None
    timer_kind: str | None = None
    grace: asyncio.Task | None = None
    rtc: RtcSessionLike | None = None
    pending_ice: list[Any] = field(default_factory=list)

    def duration(self) -> int:
        return int(round(time.monotonic() - self.answered_at)) if self.answered_at else 0


# ---------------------------------------------------------------------------
# Manager
# ---------------------------------------------------------------------------


class CallManager:
    def __init__(
        self,
        backend: CallBackend,
        contacts: ContactsSync,
        hub: Any,
        portal: PortalLink,
        rtc_factory: RtcFactory | None = None,
        *,
        ring_timeout: float = 45.0,
        incoming_unattended_timeout: float = 30.0,
        incoming_ring_timeout: float = 60.0,
        portal_grace: float = 20.0,
        tg_op_timeout: float = 15.0,
    ):
        self.backend = backend
        self.contacts = contacts
        self.hub = hub
        self.portal = portal
        self.rtc_factory = rtc_factory
        self.ring_timeout = ring_timeout
        self.incoming_unattended_timeout = incoming_unattended_timeout
        self.incoming_ring_timeout = incoming_ring_timeout
        self.portal_grace = portal_grace
        self.tg_op_timeout = tg_op_timeout
        self.current: Call | None = None
        self._bg: set[asyncio.Task] = set()
        backend.set_listener(self)

    # ---- helpers -------------------------------------------------------------

    def _spawn(self, coro: Awaitable[Any], name: str) -> asyncio.Task:
        t = asyncio.ensure_future(coro)
        t.set_name(name)
        self._bg.add(t)
        t.add_done_callback(self._bg.discard)
        t.add_done_callback(_log_task_error)
        return t

    async def _state(self, call: Call, state: str, reason: str | None = None) -> None:
        msg: dict[str, Any] = {"type": "call_state", "callId": call.id, "state": state}
        if reason:
            msg["reason"] = reason
        await self.portal.send(msg)

    def _cancel_timer(self, call: Call) -> None:
        if call.timer is not None:
            call.timer.cancel()
            call.timer = None
            call.timer_kind = None

    def _set_timer(self, call: Call, delay: float, kind: str, fn: Callable[[], Awaitable[None]]) -> None:
        self._cancel_timer(call)

        async def fire() -> None:
            await asyncio.sleep(max(0.0, delay))
            if not call.ended and call.timer is task:
                call.timer = None
                call.timer_kind = None
                await fn()

        task = asyncio.ensure_future(fire())
        task.add_done_callback(_log_task_error)
        call.timer = task
        call.timer_kind = kind

    def active_summary(self) -> dict[str, Any] | None:
        c = self.current
        if not c:
            return None
        return {"callId": c.id, "contactId": c.contact_id, "direction": c.direction, "state": c.state,
                "video": c.video, "durationSec": c.duration()}

    async def _tg(self, coro: Awaitable[Any], what: str) -> None:
        """Run a Telegram-side cleanup op with a timeout, never raising."""
        try:
            await asyncio.wait_for(coro, timeout=self.tg_op_timeout)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.warning("telegram call op failed", extra={"op": what, "error": f"{type(e).__name__}: {e}"})

    async def _post_log(self, contact_id: str, direction: str, status: str, duration: int) -> None:
        try:
            await self.hub.post_call_log(contact_id=contact_id, direction=direction, status=status,
                                         duration_sec=duration)
        except Exception as e:
            log.error("call-log post failed", extra={"error": str(e), "contactId": contact_id})

    async def _end(
        self,
        call: Call,
        portal_state: str,
        log_status: str,
        *,
        reason: str | None = None,
        tg_action: str | None = None,
    ) -> None:
        """Finish a call exactly once: notify Portal, clean Telegram + WebRTC, post the call log."""
        if call.ended:
            return
        call.ended = True
        call.state = ENDED
        self._cancel_timer(call)
        if call.grace:
            call.grace.cancel()
            call.grace = None
        if self.current is call:
            self.current = None
        duration = call.duration()
        log.info("call ended", extra={"callId": call.id, "contactId": call.contact_id, "direction": call.direction,
                                      "portalState": portal_state, "status": log_status, "reason": reason,
                                      "durationSec": duration})
        await self._state(call, portal_state, reason)

        # Cancel an in-flight place/accept first: py-tgcalls holds a per-chat lock while ringing.
        current_task = asyncio.current_task()
        if call.task and call.task is not current_task and not call.task.done():
            call.task.cancel()
            try:
                await asyncio.wait_for(asyncio.shield(_quiet(call.task)), timeout=5)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                pass
            # An interrupted place/accept may leave a half-open ntgcalls connection: always clean it.
            if tg_action is None:
                tg_action = "hangup"
        if tg_action == "hangup":
            await self._tg(self.backend.hangup(call.user_id), "hangup")
        elif tg_action in ("decline", "busy", "missed"):
            reason_map = {"decline": "hangup", "busy": "busy", "missed": "missed"}
            await self._tg(self.backend.decline_call(call.user_id, reason_map[tg_action]), "decline")
        if call.rtc is not None:
            rtc, call.rtc = call.rtc, None
            try:
                await rtc.close()
            except Exception as e:
                log.debug("rtc close failed", extra={"error": str(e)})
        self._spawn(self._post_log(call.contact_id, call.direction, log_status, duration), "call-log")

    def _match(self, call_id: Any) -> Call | None:
        c = self.current
        if c is not None and isinstance(call_id, str) and c.id == call_id and not c.ended:
            return c
        return None

    # ---- Portal → bridge ------------------------------------------------------

    async def handle_portal_message(self, msg: dict[str, Any]) -> None:
        t = msg.get("type")
        if t == "start_call":
            await self.start_call(msg.get("contactId"), bool(msg.get("video", True)))
        elif t == "answer":
            await self.answer(msg.get("callId"), msg.get("video"))
        elif t == "decline":
            await self.decline(msg.get("callId"))
        elif t == "hangup":
            await self.hangup(msg.get("callId"))
        elif t == "rtc_offer":
            await self.rtc_offer(msg.get("callId"), msg.get("sdp"))
        elif t == "rtc_ice":
            await self.rtc_ice(msg.get("callId"), msg.get("candidate"))
        elif t == "set_video":
            await self.set_video(msg.get("callId"), bool(msg.get("enabled", True)))
        else:
            log.debug("unhandled portal message", extra={"type": t})

    async def start_call(self, contact_id: Any, video: bool) -> Call | None:
        call_id = new_call_id()
        uid = user_id_from_contact_id(contact_id) if isinstance(contact_id, str) else None
        contact = self.contacts.get(uid) if uid else None

        async def fail(reason: str) -> None:
            await self.portal.send({"type": "call_state", "callId": call_id, "state": "failed", "reason": reason})

        if uid is None or contact is None:
            log.warning("start_call for unknown contact", extra={"contactId": contact_id})
            await fail("unknown_contact")
            return None
        if self.current is not None:
            await fail("already_in_call")
            return None
        if not self.backend.connected:
            await fail("telegram_disconnected")
            return None

        call = Call(id=call_id, user_id=uid, contact_id=contact.id, name=contact.name, direction="outgoing",
                    video=video, local_video=video)
        self.current = call
        log.info("outgoing call", extra={"callId": call.id, "contactId": call.contact_id, "video": video})
        await self._state(call, RINGING)
        call.task = self._spawn(self._run_outgoing(call), f"call-out-{call.id}")
        return call

    async def _run_outgoing(self, call: Call) -> None:
        try:
            await asyncio.wait_for(
                self.backend.place_call(call.user_id, call.local_video, self.ring_timeout),
                timeout=self.ring_timeout + 30,
            )
        except asyncio.CancelledError:
            raise
        except CallBusyError:
            await self._end(call, "busy", "busy", reason="busy")
            return
        except CallDeclinedError:
            await self._end(call, "declined", "declined", reason="declined")
            return
        except NoAnswerError:
            await self._end(call, "no_answer", "no_answer", reason="no_answer")
            return
        except asyncio.TimeoutError:
            await self._end(call, "failed", "failed", reason="timeout", tg_action="hangup")
            return
        except Exception as e:
            log.warning("outgoing call failed", extra={"callId": call.id, "error": f"{type(e).__name__}: {e}"})
            await self._end(call, "failed", "failed", reason=_reason(e), tg_action="hangup")
            return
        await self._activate(call)

    async def _activate(self, call: Call) -> None:
        if call.ended:
            return
        call.accepted = True
        call.state = ACTIVE
        call.answered_at = time.monotonic()
        log.info("call active", extra={"callId": call.id, "contactId": call.contact_id})
        await self._state(call, ACTIVE)
        if not self.portal.connected:
            self._start_grace(call)

    async def answer(self, call_id: Any, video: Any = None) -> None:
        call = self._match(call_id)
        if call is None or call.direction != "incoming" or call.state != RINGING:
            log.info("answer ignored", extra={"callId": call_id})
            if call is None and isinstance(call_id, str):
                await self.portal.send({"type": "call_state", "callId": call_id, "state": "ended",
                                        "reason": "unknown_call"})
            return
        self._cancel_timer(call)
        call.state = CONNECTING
        call.accepted = True
        if isinstance(video, bool):
            call.local_video = video
        await self._state(call, CONNECTING)
        call.task = self._spawn(self._run_accept(call), f"call-in-{call.id}")

    async def _run_accept(self, call: Call) -> None:
        try:
            await asyncio.wait_for(self.backend.accept_call(call.user_id, call.local_video), timeout=40)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.warning("accepting call failed", extra={"callId": call.id, "error": f"{type(e).__name__}: {e}"})
            await self._end(call, "failed", "failed", reason=_reason(e), tg_action="hangup")
            return
        await self._activate(call)

    async def decline(self, call_id: Any) -> None:
        call = self._match(call_id)
        if call is None:
            if isinstance(call_id, str):
                await self.portal.send({"type": "call_state", "callId": call_id, "state": "ended",
                                        "reason": "unknown_call"})
            return
        if call.direction == "incoming" and call.state == RINGING:
            await self._end(call, ENDED, "declined", reason="declined", tg_action="decline")
        else:
            await self.hangup(call_id)

    async def hangup(self, call_id: Any) -> None:
        call = self._match(call_id)
        if call is None:
            if isinstance(call_id, str):
                await self.portal.send({"type": "call_state", "callId": call_id, "state": "ended",
                                        "reason": "unknown_call"})
            return
        if call.state == ACTIVE:
            await self._end(call, ENDED, "completed", reason="local_hangup", tg_action="hangup")
        elif call.direction == "incoming" and call.state == RINGING:
            await self._end(call, ENDED, "declined", reason="declined", tg_action="decline")
        elif call.direction == "incoming":
            await self._end(call, ENDED, "declined", reason="local_hangup", tg_action="hangup")
        else:
            await self._end(call, ENDED, "cancelled", reason="local_hangup", tg_action="hangup")

    async def set_video(self, call_id: Any, enabled: bool) -> None:
        call = self._match(call_id)
        if call is None:
            return
        call.local_video = enabled
        if call.rtc is not None:
            call.rtc.set_send_video(enabled)
        if call.state == ACTIVE:
            await self._tg(self.backend.set_video(call.user_id, enabled), "set_video")

    async def rtc_offer(self, call_id: Any, sdp: Any) -> None:
        call = self._match(call_id)
        if call is None or not isinstance(sdp, str) or self.rtc_factory is None:
            log.info("rtc_offer ignored", extra={"callId": call_id})
            return
        if call.rtc is not None:  # Portal reconnected / renegotiates: replace the session
            old, call.rtc = call.rtc, None
            try:
                await old.close()
            except Exception:
                pass
        rtc = self.rtc_factory(call, self)
        call.rtc = rtc
        rtc.set_send_video(call.local_video)
        try:
            answer = await rtc.handle_offer(sdp)
        except Exception as e:
            log.error("webrtc negotiation failed", extra={"callId": call.id, "error": f"{type(e).__name__}: {e}"})
            if call.rtc is rtc:
                call.rtc = None
            try:
                await rtc.close()
            except Exception:
                pass
            await self.portal.send({"type": "call_state", "callId": call.id, "state": call.state,
                                    "reason": "webrtc_failed"})
            return
        if call.ended or call.rtc is not rtc:
            return
        await self.portal.send({"type": "rtc_answer", "callId": call.id, "sdp": answer})
        pending, call.pending_ice = call.pending_ice, []
        for cand in pending:
            await rtc.add_ice(cand)

    async def rtc_ice(self, call_id: Any, candidate: Any) -> None:
        call = self._match(call_id)
        if call is None:
            return
        if call.rtc is None:
            call.pending_ice.append(candidate)
            del call.pending_ice[:-50]
            return
        await call.rtc.add_ice(candidate)

    async def on_rtc_failed(self, call: Call) -> None:
        """WebRTC to the Portal died; wait for a new offer during the grace period."""
        if call.ended or self.current is not call:
            return
        log.warning("portal webrtc connection failed", extra={"callId": call.id})
        self._start_grace(call)

    # ---- Portal connection lifecycle -------------------------------------------

    async def on_portal_connected(self) -> None:
        call = self.current
        if call is None or call.ended:
            return
        if call.grace:
            call.grace.cancel()
            call.grace = None
        if call.direction == "incoming" and call.state == RINGING:
            await self.portal.send({"type": "incoming_call", "callId": call.id, "contactId": call.contact_id,
                                    "name": call.name, "video": call.video})
            if call.timer_kind == "unattended":
                remaining = self.incoming_ring_timeout - (time.monotonic() - call.created_at)
                self._set_timer(call, max(10.0, remaining), "ring", lambda: self._incoming_timeout(call))
        else:
            await self._state(call, call.state)
            if call.remote_video is not None:
                await self.portal.send({"type": "remote_video", "callId": call.id, "enabled": call.remote_video})

    async def on_portal_disconnected(self) -> None:
        call = self.current
        if call is None or call.ended:
            return
        if call.direction == "incoming" and call.state == RINGING:
            return  # keep ringing; the ring timer still applies
        self._start_grace(call)

    def _start_grace(self, call: Call) -> None:
        if call.grace and not call.grace.done():
            return

        async def expire() -> None:
            await asyncio.sleep(self.portal_grace)
            if call.ended:
                return
            call.grace = None
            status = "completed" if call.state == ACTIVE else "cancelled"
            await self._end(call, ENDED, status, reason="portal_lost", tg_action="hangup")

        call.grace = self._spawn(expire(), f"grace-{call.id}")

    # ---- Telegram → bridge (CallEvents) ---------------------------------------

    async def on_incoming_call(self, user_id: int, video: bool) -> None:
        contact = self.contacts.get(user_id)
        if contact is None:
            log.info("incoming call from non-contact declined", extra={"userId": user_id})
            await self._tg(self.backend.decline_call(user_id, "hangup"), "decline")
            return
        if self.current is not None:
            log.info("incoming call while busy", extra={"contactId": contact.id})
            await self._tg(self.backend.decline_call(user_id, "busy"), "busy")
            self._spawn(self._post_log(contact.id, "incoming", "busy", 0), "call-log")
            return
        call = Call(id=new_call_id(), user_id=user_id, contact_id=contact.id, name=contact.name,
                    direction="incoming", video=video, local_video=True)
        self.current = call
        log.info("incoming call", extra={"callId": call.id, "contactId": contact.id, "video": video,
                                         "portalConnected": self.portal.connected})
        if self.portal.connected:
            await self.portal.send({"type": "incoming_call", "callId": call.id, "contactId": call.contact_id,
                                    "name": call.name, "video": video})
            self._set_timer(call, self.incoming_ring_timeout, "ring", lambda: self._incoming_timeout(call))
        else:
            self._set_timer(call, self.incoming_unattended_timeout, "unattended",
                            lambda: self._incoming_timeout(call))

    async def _incoming_timeout(self, call: Call) -> None:
        if call.ended or call.state != RINGING:
            return
        await self._end(call, ENDED, "missed", reason="no_answer", tg_action="missed")

    async def on_call_accepted(self, user_id: int) -> None:
        call = self.current
        if call and call.user_id == user_id and call.direction == "outgoing" and call.state == RINGING:
            call.accepted = True
            call.state = CONNECTING
            await self._state(call, CONNECTING)

    async def on_call_discarded(self, user_id: int, reason: str) -> None:
        call = self.current
        if call is None or call.user_id != user_id or call.ended:
            return
        if call.state == ACTIVE:
            why = "connection_lost" if reason in ("disconnect", "failed") else "remote_hangup"
            await self._end(call, ENDED, "completed", reason=why)
        elif call.direction == "incoming":
            if call.state == RINGING:
                await self._end(call, ENDED, "missed", reason="caller_hung_up")
            else:
                await self._end(call, "failed", "failed", reason="remote_hangup")
        else:  # outgoing, not yet active
            if call.accepted:
                await self._end(call, "failed", "failed", reason=reason or "remote_hangup")
            elif reason == "busy":
                await self._end(call, "busy", "busy", reason="busy")
            elif reason == "missed":
                await self._end(call, "no_answer", "no_answer", reason="no_answer")
            elif reason in ("disconnect", "failed"):
                await self._end(call, "failed", "failed", reason=reason)
            else:
                await self._end(call, "declined", "declined", reason="declined")

    async def on_remote_audio(self, user_id: int, pcm: bytes) -> None:
        call = self.current
        if call and call.user_id == user_id and call.rtc is not None:
            call.rtc.push_audio(pcm)

    async def on_remote_video(self, user_id: int, i420: bytes, width: int, height: int, rotation: int) -> None:
        call = self.current
        if not call or call.user_id != user_id:
            return
        if call.remote_video is not True:
            call.remote_video = True
            await self.portal.send({"type": "remote_video", "callId": call.id, "enabled": True})
        if call.rtc is not None:
            call.rtc.push_video(i420, width, height, rotation)

    async def on_remote_video_state(self, user_id: int, enabled: bool) -> None:
        call = self.current
        if not call or call.user_id != user_id or call.remote_video == enabled:
            return
        call.remote_video = enabled
        await self.portal.send({"type": "remote_video", "callId": call.id, "enabled": enabled})

    # ---- Portal media → Telegram (called by the RTC session) -----------------

    async def portal_audio(self, call: Call, pcm: bytes) -> None:
        if call.state == ACTIVE and not call.ended:
            try:
                await self.backend.send_audio(call.user_id, pcm)
            except Exception as e:
                log.debug("send_audio failed", extra={"error": str(e)})

    async def portal_video(self, call: Call, i420: bytes, width: int, height: int) -> None:
        if call.state == ACTIVE and not call.ended and call.local_video:
            try:
                await self.backend.send_video(call.user_id, i420, width, height)
            except Exception as e:
                log.debug("send_video failed", extra={"error": str(e)})

    async def shutdown(self) -> None:
        call = self.current
        if call is not None:
            status = "completed" if call.state == ACTIVE else ("missed" if call.direction == "incoming"
                                                               else "cancelled")
            action = "missed" if (call.direction == "incoming" and call.state == RINGING) else "hangup"
            await self._end(call, ENDED, status, reason="bridge_shutdown", tg_action=action)
        if self._bg:
            await asyncio.wait(list(self._bg), timeout=5)


def _reason(e: BaseException) -> str:
    r = getattr(e, "reason", None)
    if isinstance(r, str):
        return r
    return type(e).__name__


async def _quiet(task: asyncio.Task) -> None:
    try:
        await task
    except BaseException:
        pass


def _log_task_error(task: asyncio.Task) -> None:
    if task.cancelled():
        return
    exc = task.exception()
    if exc is not None:
        log.error("background task failed", extra={"task": task.get_name(), "error": f"{type(exc).__name__}: {exc}"},
                  exc_info=exc)


__all__ = [
    "Call", "CallManager", "CallBackend", "CallEvents", "CallError", "CallBusyError", "CallDeclinedError",
    "NoAnswerError", "CallFailedError", "contact_id_for",
]
