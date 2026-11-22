from __future__ import annotations

import asyncio
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from aiohttp import web

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from bridge.hub_client import HubClient  # noqa: E402


# ---------------------------------------------------------------------------
# Mock hub (real aiohttp server)
# ---------------------------------------------------------------------------


class MockHub:
    def __init__(self):
        self.requests: list[dict[str, Any]] = []
        self.fail_next: list[int] = []  # statuses to return before succeeding
        self.token = "bridge-secret"

    def app(self) -> web.Application:
        app = web.Application()
        app.router.add_route("*", "/{tail:.*}", self.handle)
        return app

    async def handle(self, request: web.Request) -> web.Response:
        if request.headers.get("Authorization") != f"Bearer {self.token}":
            return web.json_response({"error": "unauthorized"}, status=401)
        if self.fail_next:
            return web.json_response({"error": "boom"}, status=self.fail_next.pop(0))
        entry: dict[str, Any] = {"method": request.method, "path": request.path,
                                 "content_type": request.content_type}
        if request.content_type == "application/json":
            entry["json"] = await request.json()
        elif request.content_type == "multipart/form-data":
            form = await request.post()
            fields = {}
            for k, v in form.items():
                if hasattr(v, "file"):
                    fields[k] = {"filename": v.filename, "content_type": v.content_type, "data": v.file.read()}
                else:
                    fields[k] = v
            entry["form"] = fields
        else:
            entry["body"] = await request.read()
        self.requests.append(entry)
        if request.path == "/api/bridge/config":
            return web.json_response({"settings": {"grandpaName": "Papy"}})
        return web.json_response({"ok": True})

    def by_path(self, path: str) -> list[dict[str, Any]]:
        return [r for r in self.requests if r["path"] == path]


@pytest.fixture
async def mock_hub(aiohttp_server):
    hub = MockHub()
    server = await aiohttp_server(hub.app())
    client = HubClient(str(server.make_url("")).rstrip("/"), hub.token, attempts=3, base_delay=0.01, max_delay=0.02)
    hub.client = client
    yield hub
    await client.close()


# ---------------------------------------------------------------------------
# Fake Telegram objects
# ---------------------------------------------------------------------------


def user(uid, first, last=None, mutual=True, photo=None, **kw):
    return SimpleNamespace(id=uid, first_name=first, last_name=last, is_mutual_contact=mutual, is_bot=False,
                           is_deleted=False, is_self=False, username=kw.get("username"), photo=photo)


def photo(unique, file_id=None):
    return SimpleNamespace(big_photo_unique_id=unique, big_file_id=file_id or f"file-{unique}")


PRIVATE = SimpleNamespace(name="PRIVATE", value="private")
GROUP = SimpleNamespace(name="GROUP", value="group")


def message(mid, uid, *, text=None, photo=None, caption=None, document=None, chat_type=PRIVATE, outgoing=False,
            date=None, media_group_id=None, sticker=None):
    return SimpleNamespace(
        id=mid, chat=SimpleNamespace(id=uid, type=chat_type), from_user=SimpleNamespace(id=uid),
        outgoing=outgoing, text=text, photo=photo, caption=caption, document=document, sticker=sticker,
        date=date or datetime(2026, 11, 1, 12, 0, tzinfo=timezone.utc), media_group_id=media_group_id,
        service=None,
    )


class FakeTelegram:
    def __init__(self, users=None):
        self.users = users or []
        self.downloads: list[Any] = []
        self.read: list[tuple[int, int]] = []
        self.reactions: list[tuple[int, int, str]] = []
        self.dialogs: list[Any] = []
        self.history: dict[int, list[Any]] = {}

    async def get_contacts(self):
        return list(self.users)

    async def download_media(self, what, in_memory=False):
        self.downloads.append(what)
        return io.BytesIO(b"\xff\xd8JPEGDATA-" + str(getattr(what, "id", what)).encode())

    async def read_chat_history(self, chat_id, max_id=0):
        self.read.append((chat_id, max_id))
        return True

    async def send_reaction(self, chat_id, message_id=None, emoji=None):
        self.reactions.append((chat_id, message_id, emoji))

    async def get_dialogs(self, limit=0):
        for d in self.dialogs:
            yield d

    async def get_chat_history(self, chat_id, limit=0):
        for m in sorted(self.history.get(chat_id, []), key=lambda m: -m.id)[:limit]:
            yield m


# ---------------------------------------------------------------------------
# Fake portal link + call backend
# ---------------------------------------------------------------------------


class FakePortal:
    def __init__(self, connected=True):
        self._connected = connected
        self.sent: list[dict[str, Any]] = []

    @property
    def connected(self):
        return self._connected

    async def send(self, message):
        if not self._connected:
            return False
        self.sent.append(json.loads(json.dumps(message)))
        return True

    def of_type(self, t):
        return [m for m in self.sent if m["type"] == t]

    def states(self):
        return [m["state"] for m in self.sent if m["type"] == "call_state"]


class FakeHubCalls:
    def __init__(self):
        self.logs: list[dict[str, Any]] = []

    async def post_call_log(self, **kw):
        self.logs.append(kw)


async def settle(n: int = 10):
    for _ in range(n):
        await asyncio.sleep(0)
