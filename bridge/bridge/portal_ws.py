"""HTTP server: the Portal WebSocket (``/portal?token=DEVICE_TOKEN``) and ``/health``."""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
from typing import Any, Awaitable, Callable

from aiohttp import WSCloseCode, WSMsgType, web

from . import __version__

log = logging.getLogger("bridge.portal")

MessageHandler = Callable[[dict[str, Any]], Awaitable[None]]
# Messages whose handling may take seconds (ICE gathering) run concurrently so a hangup is never
# stuck behind them.
CONCURRENT_TYPES = {"rtc_offer", "rtc_ice"}
REPLACED_CODE = 4000


def token_ok(given: str | None, expected: str) -> bool:
    if not given or not expected:
        return False
    return hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8"))


class PortalServer:
    """Owns the single Portal connection. Implements ``calls.PortalLink``."""

    def __init__(
        self,
        device_token: str,
        *,
        telegram_status: Callable[[], bool] = lambda: False,
        health_extra: Callable[[], dict[str, Any]] = lambda: {},
        heartbeat: float = 25.0,
    ):
        self.device_token = device_token
        self.telegram_status = telegram_status
        self.health_extra = health_extra
        self.heartbeat = heartbeat
        self.on_message: MessageHandler | None = None
        self.on_connect: Callable[[], Awaitable[None]] | None = None
        self.on_disconnect: Callable[[], Awaitable[None]] | None = None
        self._ws: web.WebSocketResponse | None = None
        self._send_lock = asyncio.Lock()
        self._tasks: set[asyncio.Task] = set()

    # ---- PortalLink ----------------------------------------------------------

    @property
    def connected(self) -> bool:
        return self._ws is not None and not self._ws.closed

    async def send(self, message: dict[str, Any]) -> bool:
        ws = self._ws
        if ws is None or ws.closed:
            return False
        try:
            async with self._send_lock:
                await ws.send_str(json.dumps(message, separators=(",", ":"), ensure_ascii=False))
            if message.get("type") not in ("pong",):
                log.debug("-> portal", extra={"type": message.get("type"), "callId": message.get("callId")})
            return True
        except (ConnectionResetError, RuntimeError) as e:
            log.info("send to portal failed", extra={"error": str(e)})
            return False

    async def send_hello(self) -> None:
        await self.send({"type": "hello", "bridgeVersion": __version__,
                         "telegram": "connected" if self.telegram_status() else "disconnected"})

    # ---- HTTP handlers -------------------------------------------------------

    def app(self) -> web.Application:
        app = web.Application()
        app.router.add_get("/portal", self.handle_ws)
        app.router.add_get("/health", self.handle_health)
        app.router.add_get("/", self.handle_root)
        app.on_shutdown.append(self._on_shutdown)
        return app

    async def handle_root(self, request: web.Request) -> web.Response:
        return web.json_response({"service": "portal-bridge", "version": __version__})

    async def handle_health(self, request: web.Request) -> web.Response:
        body = {
            "ok": True,
            "version": __version__,
            "telegram": bool(self.telegram_status()),
            "portal": self.connected,
        }
        body.update(self.health_extra())
        return web.json_response(body)

    async def handle_ws(self, request: web.Request) -> web.StreamResponse:
        if not token_ok(request.query.get("token"), self.device_token):
            log.warning("portal connection rejected (bad token)", extra={"remote": request.remote})
            return web.json_response({"error": "unauthorized"}, status=401)

        ws = web.WebSocketResponse(heartbeat=self.heartbeat, max_msg_size=1 << 20)
        await ws.prepare(request)
        old, self._ws = self._ws, ws
        if old is not None and not old.closed:
            log.info("portal connection replaced by a new one")
            await old.close(code=REPLACED_CODE, message=b"replaced")
        log.info("portal connected", extra={"remote": request.remote})
        await self.send_hello()
        if self.on_connect:
            await self._safe(self.on_connect(), "on_connect")

        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    await self._dispatch(ws, msg.data)
                elif msg.type == WSMsgType.ERROR:
                    log.info("portal websocket error", extra={"error": str(ws.exception())})
        finally:
            if self._ws is ws:
                self._ws = None
                log.info("portal disconnected", extra={"code": ws.close_code})
                if self.on_disconnect:
                    await self._safe(self.on_disconnect(), "on_disconnect")
        return ws

    async def _dispatch(self, ws: web.WebSocketResponse, raw: str) -> None:
        try:
            msg = json.loads(raw)
        except (ValueError, TypeError):
            log.info("ignoring non-JSON portal message")
            return
        if not isinstance(msg, dict) or not isinstance(msg.get("type"), str):
            log.info("ignoring malformed portal message")
            return
        if self._ws is not ws:
            return  # stale connection
        t = msg["type"]
        if t == "ping":
            await self.send({"type": "pong"})
            return
        log.debug("<- portal", extra={"type": t, "callId": msg.get("callId")})
        if self.on_message is None:
            return
        if t in CONCURRENT_TYPES:
            task = asyncio.create_task(self._safe(self.on_message(msg), t))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)
        else:
            await self._safe(self.on_message(msg), t)

    async def _safe(self, coro: Awaitable[Any], what: str) -> None:
        try:
            await coro
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("portal handler failed", extra={"handler": what})

    async def _on_shutdown(self, app: web.Application) -> None:
        ws = self._ws
        if ws is not None and not ws.closed:
            await ws.close(code=WSCloseCode.GOING_AWAY, message=b"bridge shutting down")
        for t in list(self._tasks):
            t.cancel()
