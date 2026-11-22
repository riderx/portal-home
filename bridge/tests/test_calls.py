import asyncio

import pytest
from conftest import FakeHubCalls, FakePortal, FakeTelegram, settle, user

from bridge.calls import (
    CallBusyError, CallDeclinedError, CallFailedError, CallManager, NoAnswerError,
)
from bridge.contacts_sync import ContactsSync


class FakeBackend:
    """Stands in for py-tgcalls. Outgoing calls block until the test resolves them."""

    def __init__(self):
        self.connected = True
        self.listener = None
        self.ops: list[tuple] = []
        self.pending: dict[int, asyncio.Future] = {}
        self.audio: list[bytes] = []
        self.video: list[tuple] = []
        self.accept_result: Exception | None = None

    def set_listener(self, listener):
        self.listener = listener

    async def place_call(self, user_id, video, timeout):
        self.ops.append(("place", user_id, video, timeout))
        fut = asyncio.get_running_loop().create_future()
        self.pending[user_id] = fut
        try:
            await asyncio.wait_for(fut, timeout)
        except asyncio.TimeoutError:
            raise NoAnswerError("timeout") from None

    async def accept_call(self, user_id, video):
        self.ops.append(("accept", user_id, video))
        if self.accept_result:
            raise self.accept_result

    async def decline_call(self, user_id, reason="hangup"):
        self.ops.append(("decline", user_id, reason))

    async def hangup(self, user_id):
        self.ops.append(("hangup", user_id))

    async def set_video(self, user_id, enabled):
        self.ops.append(("set_video", user_id, enabled))

    async def send_audio(self, user_id, pcm):
        self.audio.append(pcm)

    async def send_video(self, user_id, data, w, h):
        self.video.append((w, h))

    # test helpers
    def answer(self, uid):
        self.pending[uid].set_result(None)

    def fail(self, uid, exc):
        if not self.pending[uid].done():
            self.pending[uid].set_exception(exc)


class FakeRtc:
    def __init__(self, call, manager):
        self.call, self.manager = call, manager
        self.audio, self.video, self.ice = [], [], []
        self.closed = False
        self.send_video = None

    async def handle_offer(self, sdp):
        return "answer-for-" + sdp

    async def add_ice(self, c):
        self.ice.append(c)

    def push_audio(self, pcm):
        self.audio.append(pcm)

    def push_video(self, data, w, h, rot=0):
        self.video.append((w, h, rot))

    def set_send_video(self, enabled):
        self.send_video = enabled

    async def close(self):
        self.closed = True


@pytest.fixture
async def env():
    tg = FakeTelegram([user(1, "Marie"), user(2, "Paul")])

    class NullHub:
        async def put_contacts(self, c): ...
        async def put_contact_photo(self, *a): ...

    contacts = ContactsSync(tg, NullHub())
    await contacts.sync_once()
    backend = FakeBackend()
    portal = FakePortal()
    hub = FakeHubCalls()
    rtcs = []

    def factory(call, mgr):
        r = FakeRtc(call, mgr)
        rtcs.append(r)
        return r

    mgr = CallManager(backend, contacts, hub, portal, factory, ring_timeout=0.3, incoming_unattended_timeout=0.2,
                      incoming_ring_timeout=0.4, portal_grace=0.2)

    class Env:
        pass

    e = Env()
    e.backend, e.portal, e.hub, e.mgr, e.rtcs = backend, portal, hub, mgr, rtcs
    yield e
    await mgr.shutdown()


async def start(env, contact="tg_1", video=True):
    await env.mgr.handle_portal_message({"type": "start_call", "contactId": contact, "video": video})
    await settle()
    return env.portal.of_type("call_state")[-1]["callId"]


# ---- outgoing -----------------------------------------------------------------


async def test_outgoing_happy_path(env):
    cid = await start(env)
    assert env.portal.states() == ["ringing"]
    assert env.backend.ops[0] == ("place", 1, True, 0.3)

    await env.mgr.handle_portal_message({"type": "rtc_ice", "callId": cid, "candidate": {"candidate": "early"}})
    await env.mgr.handle_portal_message({"type": "rtc_offer", "callId": cid, "sdp": "OFFER"})
    assert env.portal.of_type("rtc_answer")[0] == {"type": "rtc_answer", "callId": cid, "sdp": "answer-for-OFFER"}
    assert env.rtcs[0].ice == [{"candidate": "early"}]  # queued candidate flushed after the answer

    await env.backend.listener.on_call_accepted(1)
    env.backend.answer(1)
    await settle()
    assert env.portal.states() == ["ringing", "connecting", "active"]

    # media both ways
    await env.backend.listener.on_remote_audio(1, b"pcm")
    await env.backend.listener.on_remote_video(1, b"yuv", 640, 360, 90)
    assert env.rtcs[0].audio == [b"pcm"] and env.rtcs[0].video == [(640, 360, 90)]
    assert env.portal.of_type("remote_video") == [{"type": "remote_video", "callId": cid, "enabled": True}]
    call = env.mgr.current
    await env.mgr.portal_audio(call, b"mic")
    await env.mgr.portal_video(call, b"cam", 1280, 720)
    assert env.backend.audio == [b"mic"] and env.backend.video == [(1280, 720)]

    await env.mgr.handle_portal_message({"type": "hangup", "callId": cid})
    await settle()
    assert env.portal.states()[-1] == "ended"
    assert ("hangup", 1) in env.backend.ops
    assert env.rtcs[0].closed
    assert env.mgr.current is None
    assert env.hub.logs == [{"contact_id": "tg_1", "direction": "outgoing", "status": "completed",
                             "duration_sec": 0}]


async def test_outgoing_no_answer(env):
    await start(env)
    await asyncio.sleep(0.45)
    await settle()
    assert env.portal.states() == ["ringing", "no_answer"]
    assert env.hub.logs[0]["status"] == "no_answer"
    assert env.mgr.current is None


@pytest.mark.parametrize("exc,state", [(CallDeclinedError("x"), "declined"), (CallBusyError("x"), "busy"),
                                       (CallFailedError("x"), "failed")])
async def test_outgoing_rejections(env, exc, state):
    await start(env)
    env.backend.fail(1, exc)
    await settle()
    assert env.portal.states() == ["ringing", state]
    assert env.hub.logs[0]["status"] == state


async def test_outgoing_remote_discard_event_is_idempotent(env):
    await start(env)
    await env.backend.listener.on_call_discarded(1, "busy")
    env.backend.fail(1, CallBusyError("x"))  # library raises too; must not produce a 2nd state
    await settle()
    assert env.portal.states() == ["ringing", "busy"]
    assert len(env.hub.logs) == 1


async def test_cancel_while_ringing(env):
    cid = await start(env)
    await env.mgr.handle_portal_message({"type": "hangup", "callId": cid})
    await settle()
    assert env.portal.states() == ["ringing", "ended"]
    assert ("hangup", 1) in env.backend.ops
    assert env.hub.logs[0]["status"] == "cancelled"


async def test_remote_hangup_when_active(env):
    cid = await start(env)
    env.backend.answer(1)
    await settle()
    await env.backend.listener.on_call_discarded(1, "hangup")
    await settle()
    last = env.portal.of_type("call_state")[-1]
    assert last == {"type": "call_state", "callId": cid, "state": "ended", "reason": "remote_hangup"}
    assert env.hub.logs[0]["status"] == "completed"
    assert ("hangup", 1) not in env.backend.ops  # nothing left to hang up on Telegram


async def test_start_call_rejections(env):
    await env.mgr.handle_portal_message({"type": "start_call", "contactId": "tg_999"})
    assert env.portal.sent[-1]["state"] == "failed" and env.portal.sent[-1]["reason"] == "unknown_contact"
    env.backend.connected = False
    await env.mgr.handle_portal_message({"type": "start_call", "contactId": "tg_1"})
    assert env.portal.sent[-1]["reason"] == "telegram_disconnected"
    env.backend.connected = True
    await start(env)
    await env.mgr.handle_portal_message({"type": "start_call", "contactId": "tg_2"})
    assert env.portal.sent[-1]["reason"] == "already_in_call"
    assert env.mgr.current.contact_id == "tg_1"


async def test_set_video(env):
    cid = await start(env)
    await env.mgr.handle_portal_message({"type": "rtc_offer", "callId": cid, "sdp": "O"})
    env.backend.answer(1)
    await settle()
    await env.mgr.handle_portal_message({"type": "set_video", "callId": cid, "enabled": False})
    assert ("set_video", 1, False) in env.backend.ops
    assert env.rtcs[0].send_video is False
    await env.mgr.portal_video(env.mgr.current, b"cam", 640, 480)
    assert env.backend.video == []  # camera frames are not forwarded while video is off
    await env.backend.listener.on_remote_video_state(1, False)
    assert env.portal.of_type("remote_video")[-1]["enabled"] is False


# ---- incoming -----------------------------------------------------------------


async def test_incoming_answer(env):
    await env.backend.listener.on_incoming_call(2, True)
    inc = env.portal.of_type("incoming_call")
    assert inc == [{"type": "incoming_call", "callId": inc[0]["callId"], "contactId": "tg_2", "name": "Paul",
                    "video": True}]
    cid = inc[0]["callId"]
    await env.mgr.handle_portal_message({"type": "answer", "callId": cid})
    await settle()
    assert env.portal.states() == ["connecting", "active"]
    assert ("accept", 2, True) in env.backend.ops
    await env.mgr.handle_portal_message({"type": "hangup", "callId": cid})
    await settle()
    assert env.hub.logs[0] == {"contact_id": "tg_2", "direction": "incoming", "status": "completed",
                               "duration_sec": 0}


async def test_incoming_decline(env):
    await env.backend.listener.on_incoming_call(2, False)
    cid = env.portal.of_type("incoming_call")[0]["callId"]
    await env.mgr.handle_portal_message({"type": "decline", "callId": cid})
    await settle()
    assert ("decline", 2, "hangup") in env.backend.ops
    assert env.portal.of_type("call_state")[-1]["reason"] == "declined"
    assert env.hub.logs[0]["status"] == "declined"


async def test_incoming_portal_offline_declined_after_timeout(env):
    env.portal._connected = False
    await env.backend.listener.on_incoming_call(1, True)
    assert env.mgr.current is not None
    await asyncio.sleep(0.3)
    await settle()
    assert ("decline", 1, "missed") in env.backend.ops
    assert env.hub.logs == [{"contact_id": "tg_1", "direction": "incoming", "status": "missed", "duration_sec": 0}]
    assert env.mgr.current is None


async def test_incoming_portal_reconnects_while_ringing(env):
    env.portal._connected = False
    await env.backend.listener.on_incoming_call(1, True)
    env.portal._connected = True
    await env.mgr.on_portal_connected()
    assert len(env.portal.of_type("incoming_call")) == 1
    await asyncio.sleep(0.25)  # past the unattended timeout, before the ring timeout (+10s floor)
    assert env.mgr.current is not None and ("decline", 1, "missed") not in env.backend.ops


async def test_incoming_ring_timeout_when_portal_ignores(env):
    await env.backend.listener.on_incoming_call(1, True)
    await asyncio.sleep(0.5)
    await settle()
    assert ("decline", 1, "missed") in env.backend.ops
    assert env.hub.logs[0]["status"] == "missed"


async def test_incoming_caller_hangs_up(env):
    await env.backend.listener.on_incoming_call(1, True)
    await env.backend.listener.on_call_discarded(1, "hangup")
    await settle()
    assert env.portal.of_type("call_state")[-1]["reason"] == "caller_hung_up"
    assert env.hub.logs[0]["status"] == "missed"


async def test_second_call_gets_busy(env):
    await env.backend.listener.on_incoming_call(1, True)
    await env.backend.listener.on_incoming_call(2, True)
    await settle()
    assert ("decline", 2, "busy") in env.backend.ops
    assert env.mgr.current.user_id == 1
    assert {"contact_id": "tg_2", "direction": "incoming", "status": "busy", "duration_sec": 0} in env.hub.logs


async def test_incoming_from_non_contact_declined(env):
    await env.backend.listener.on_incoming_call(777, False)
    assert ("decline", 777, "hangup") in env.backend.ops
    assert env.portal.of_type("incoming_call") == [] and env.mgr.current is None


async def test_accept_failure(env):
    env.backend.accept_result = CallFailedError("ice")
    await env.backend.listener.on_incoming_call(1, True)
    cid = env.portal.of_type("incoming_call")[0]["callId"]
    await env.mgr.handle_portal_message({"type": "answer", "callId": cid})
    await settle()
    assert env.portal.states() == ["connecting", "failed"]
    assert env.hub.logs[0]["status"] == "failed"


# ---- portal connection ----------------------------------------------------------


async def test_portal_drop_during_call_hangs_up_after_grace(env):
    await start(env)
    env.backend.answer(1)
    await settle()
    env.portal._connected = False
    await env.mgr.on_portal_disconnected()
    await asyncio.sleep(0.3)
    await settle()
    assert ("hangup", 1) in env.backend.ops
    assert env.hub.logs[0]["status"] == "completed"


async def test_portal_reconnect_within_grace_keeps_call(env):
    cid = await start(env)
    env.backend.answer(1)
    await settle()
    env.portal._connected = False
    await env.mgr.on_portal_disconnected()
    env.portal._connected = True
    await env.mgr.on_portal_connected()
    await asyncio.sleep(0.3)
    assert env.mgr.current is not None
    assert env.portal.of_type("call_state")[-1] == {"type": "call_state", "callId": cid, "state": "active"}
    # a new offer replaces the media session
    await env.mgr.handle_portal_message({"type": "rtc_offer", "callId": cid, "sdp": "A"})
    await env.mgr.handle_portal_message({"type": "rtc_offer", "callId": cid, "sdp": "B"})
    assert env.rtcs[0].closed and not env.rtcs[1].closed


async def test_stale_call_ids(env):
    await env.mgr.handle_portal_message({"type": "hangup", "callId": "cdeadbeef"})
    assert env.portal.sent[-1] == {"type": "call_state", "callId": "cdeadbeef", "state": "ended",
                                   "reason": "unknown_call"}
    await env.mgr.handle_portal_message({"type": "rtc_offer", "callId": "cnope", "sdp": "x"})
    assert env.rtcs == []
