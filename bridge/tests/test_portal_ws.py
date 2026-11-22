import asyncio

from aiohttp import WSMsgType

from bridge.portal_ws import REPLACED_CODE, PortalServer, token_ok


def test_token_ok():
    assert token_ok("abc", "abc")
    assert not token_ok("abd", "abc")
    assert not token_ok("", "abc")
    assert not token_ok(None, "abc")
    assert not token_ok("abc", "")


async def make(aiohttp_client, **kw):
    srv = PortalServer("dev-token", telegram_status=lambda: True,
                       health_extra=lambda: {"activeCall": None}, **kw)
    received, events = [], []

    async def on_message(m):
        received.append(m)

    async def on_connect():
        events.append("connect")

    async def on_disconnect():
        events.append("disconnect")

    srv.on_message, srv.on_connect, srv.on_disconnect = on_message, on_connect, on_disconnect
    client = await aiohttp_client(srv.app())
    return srv, client, received, events


async def test_rejects_bad_token(aiohttp_client):
    srv, client, *_ = await make(aiohttp_client)
    r = await client.get("/portal?token=nope")
    assert r.status == 401
    r = await client.get("/portal")
    assert r.status == 401


async def test_hello_ping_and_dispatch(aiohttp_client):
    srv, client, received, events = await make(aiohttp_client)
    ws = await client.ws_connect("/portal?token=dev-token")
    hello = await ws.receive_json(timeout=2)
    assert hello == {"type": "hello", "bridgeVersion": "1.0.0", "telegram": "connected"}
    assert srv.connected and events == ["connect"]

    await ws.send_json({"type": "ping"})
    assert await ws.receive_json(timeout=2) == {"type": "pong"}

    await ws.send_str("not json")
    await ws.send_json(["array"])
    await ws.send_json({"type": "start_call", "contactId": "tg_1", "video": True})
    await ws.send_json({"type": "rtc_offer", "callId": "c1", "sdp": "x"})
    for _ in range(50):
        if len(received) == 2:
            break
        await asyncio.sleep(0.01)
    assert [m["type"] for m in received] == ["start_call", "rtc_offer"]

    assert await srv.send({"type": "contacts_changed"})
    assert await ws.receive_json(timeout=2) == {"type": "contacts_changed"}
    await ws.close()
    for _ in range(50):
        if not srv.connected:
            break
        await asyncio.sleep(0.01)
    assert not srv.connected and events == ["connect", "disconnect"]
    assert await srv.send({"type": "new_message"}) is False


async def test_new_connection_replaces_old(aiohttp_client):
    srv, client, received, events = await make(aiohttp_client)
    ws1 = await client.ws_connect("/portal?token=dev-token")
    await ws1.receive_json(timeout=2)
    ws2 = await client.ws_connect("/portal?token=dev-token")
    await ws2.receive_json(timeout=2)
    msg = await ws1.receive(timeout=2)
    assert msg.type in (WSMsgType.CLOSE, WSMsgType.CLOSED, WSMsgType.CLOSING)
    assert ws1.close_code == REPLACED_CODE
    # the old connection closing must not count as a Portal disconnect
    await asyncio.sleep(0.05)
    assert events == ["connect", "connect"]
    assert srv.connected
    await srv.send({"type": "new_message"})
    assert await ws2.receive_json(timeout=2) == {"type": "new_message"}
    await ws2.close()


async def test_health(aiohttp_client):
    srv, client, *_ = await make(aiohttp_client)
    r = await client.get("/health")
    body = await r.json()
    assert body["ok"] is True and body["telegram"] is True and body["portal"] is False
    assert "activeCall" in body
