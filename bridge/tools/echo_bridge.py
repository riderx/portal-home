#!/usr/bin/env python3
"""Echo bridge: the real Portal WebSocket + WebRTC stack with a *fake* Telegram that loops
the Portal's own audio/video back to it after the call is "answered".

Lets you test the Portal app (or tools/fake_portal.py) without a Telegram account or hub:

    python tools/echo_bridge.py --token devtoken --port 8080
    python tools/fake_portal.py --url ws://127.0.0.1:8080/portal --token devtoken call tg_1 --duration 10

Contacts: tg_1 "Echo" (answers after 2 s), tg_2 "Busy" (busy), tg_3 "Nobody" (never answers).
Type ``i`` + Enter in the terminal to simulate an incoming call from tg_1.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from pathlib import Path
from types import SimpleNamespace

from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bridge.calls import CallBusyError, CallManager, NoAnswerError  # noqa: E402
from bridge.config import parse_ice_servers  # noqa: E402
from bridge.contacts_sync import ContactsSync  # noqa: E402
from bridge.logs import setup_logging  # noqa: E402
from bridge.portal_ws import PortalServer  # noqa: E402
from bridge.webrtc import RtcSession  # noqa: E402


class EchoBackend:
    connected = True

    def __init__(self):
        self.listener = None
        self.live: set[int] = set()

    def set_listener(self, listener):
        self.listener = listener

    async def place_call(self, user_id, video, timeout):
        if user_id == 2:
            await asyncio.sleep(1)
            raise CallBusyError("busy")
        if user_id == 3:
            await asyncio.sleep(timeout)
            raise NoAnswerError("no answer")
        await asyncio.sleep(1)
        await self.listener.on_call_accepted(user_id)
        await asyncio.sleep(1)
        self.live.add(user_id)

    async def accept_call(self, user_id, video):
        await asyncio.sleep(0.5)
        self.live.add(user_id)

    async def decline_call(self, user_id, reason="hangup"):
        self.live.discard(user_id)

    async def hangup(self, user_id):
        self.live.discard(user_id)

    async def set_video(self, user_id, enabled):
        await self.listener.on_remote_video_state(user_id, enabled)

    async def send_audio(self, user_id, pcm):
        if user_id in self.live:
            await self.listener.on_remote_audio(user_id, pcm)

    async def send_video(self, user_id, data, w, h):
        if user_id in self.live:
            await self.listener.on_remote_video(user_id, data, w, h, 0)


class NullHub:
    async def put_contacts(self, contacts):
        return None

    async def put_contact_photo(self, *a):
        return None

    async def post_call_log(self, **kw):
        logging.getLogger("echo").info("call-log", extra=kw)


class FakeTg:
    async def get_contacts(self):
        mk = lambda i, n: SimpleNamespace(id=i, first_name=n, last_name=None, is_mutual_contact=True,  # noqa: E731
                                          is_bot=False, is_deleted=False, username=None, photo=None)
        return [mk(1, "Echo"), mk(2, "Busy"), mk(3, "Nobody")]


async def amain(args) -> None:
    setup_logging("INFO", "text")
    logging.getLogger("bridge").setLevel(logging.INFO)
    ice = parse_ice_servers(args.ice)
    backend = EchoBackend()
    portal = PortalServer(args.token, telegram_status=lambda: True)
    contacts = ContactsSync(FakeTg(), NullHub())
    await contacts.sync_once()
    mgr = CallManager(backend, contacts, NullHub(), portal,
                      lambda call, m: RtcSession(call, m, ice), ring_timeout=15)
    portal.on_message = mgr.handle_portal_message
    portal.on_connect = mgr.on_portal_connected
    portal.on_disconnect = mgr.on_portal_disconnected
    portal.health_extra = lambda: {"activeCall": mgr.active_summary(), "mode": "echo"}
    runner = web.AppRunner(portal.app())
    await runner.setup()
    await web.TCPSite(runner, args.host, args.port).start()
    print(f"echo bridge on ws://{args.host}:{args.port}/portal?token={args.token}  (type 'i' + Enter = incoming call)")

    loop = asyncio.get_running_loop()
    reader = asyncio.StreamReader()
    try:
        await loop.connect_read_pipe(lambda: asyncio.StreamReaderProtocol(reader), sys.stdin)
    except (ValueError, OSError):
        await asyncio.Event().wait()
    while True:
        line = await reader.readline()
        if not line:
            await asyncio.Event().wait()
        if line.strip() == b"i":
            await mgr.on_incoming_call(1, True)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--token", default="devtoken")
    p.add_argument("--host", default="0.0.0.0")
    p.add_argument("--port", type=int, default=8080)
    p.add_argument("--ice", default=None, help="ICE_SERVERS JSON")
    try:
        asyncio.run(amain(p.parse_args()))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
