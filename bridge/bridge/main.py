"""Entry point: ``python -m bridge.main`` (``--check-config`` validates the environment and exits)."""

from __future__ import annotations

import argparse
import asyncio
import binascii
import logging
import signal
import struct
import sys
from typing import Any

from aiohttp import web

from . import __version__
from .config import Config, ConfigError, load_config
from .logs import setup_logging

log = logging.getLogger("bridge.main")

FATAL_AUTH_ERRORS = ("AuthKeyUnregistered", "AuthKeyInvalid", "SessionRevoked", "SessionExpired",
                     "UserDeactivated", "UserDeactivatedBan", "AuthKeyDuplicated")


def check_config(env: dict[str, str] | None = None) -> int:
    try:
        cfg = load_config(env)
    except ConfigError as e:
        print("Configuration errors:", file=sys.stderr)
        for err in e.errors:
            print(f"  - {err}", file=sys.stderr)
        print("See README.md (Configuration) and .env.example.", file=sys.stderr)
        return 2
    print("Configuration OK")
    print(f"  hub:         {cfg.hub_url}")
    print(f"  listen:      {cfg.host}:{cfg.port}")
    print(f"  ice servers: {', '.join(u for s in cfg.ice_servers for u in s.urls)}")
    print(f"  data dir:    {cfg.data_dir}")
    print(f"  udp ports:   {'%d-%d' % cfg.rtc_udp_ports if cfg.rtc_udp_ports else 'random (set RTC_UDP_PORTS)'}")
    print(f"  session:     {len(cfg.tg_session_string)} chars")
    return 0


class Bridge:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.stop_event = asyncio.Event()
        self._tasks: list[asyncio.Task] = []
        self._catchup_task: asyncio.Task | None = None
        self.started_telegram = False

    async def run(self) -> None:
        from pyrogram import filters
        from pyrogram.handlers import MessageHandler, RawUpdateHandler

        from .calls import CallManager
        from .contacts_sync import ContactsSync, is_contact_update
        from .hub_client import HubClient
        from .messages import MessageForwarder
        from .portal_ws import PortalServer
        from .telegram import PyTgCallsBackend, make_client
        from .webrtc import RtcSession

        cfg = self.cfg
        cfg.data_dir.mkdir(parents=True, exist_ok=True)
        if cfg.rtc_udp_ports:
            from .udp_ports import install_port_range

            install_port_range(*cfg.rtc_udp_ports)
        self.hub = HubClient(cfg.hub_url, cfg.bridge_token)
        self.app = make_client(cfg, session_string=cfg.tg_session_string)
        self.backend = PyTgCallsBackend(self.app, audio_channels=cfg.audio_channels,
                                        video_width=cfg.video_max_long, video_height=cfg.video_max_short,
                                        video_fps=cfg.video_max_fps)
        self.portal = PortalServer(cfg.device_token, telegram_status=lambda: self.backend.connected,
                                   health_extra=self._health)
        self.contacts = ContactsSync(self.app, self.hub, notify=lambda: self.portal.send({"type": "contacts_changed"}),
                                     state_path=cfg.data_dir / "state.json", interval=cfg.contacts_sync_interval)
        self.forwarder = MessageForwarder(self.app, self.hub, self.contacts,
                                          notify=lambda: self.portal.send({"type": "new_message"}),
                                          reaction=cfg.reaction)

        def rtc_factory(call, manager):
            return RtcSession(call, manager, cfg.ice_servers, audio_channels=cfg.audio_channels,
                              max_long=cfg.video_max_long, max_short=cfg.video_max_short, max_fps=cfg.video_max_fps)

        self.calls = CallManager(self.backend, self.contacts, self.hub, self.portal, rtc_factory,
                                 ring_timeout=cfg.ring_timeout,
                                 incoming_unattended_timeout=cfg.incoming_unattended_timeout,
                                 incoming_ring_timeout=cfg.incoming_ring_timeout, portal_grace=cfg.portal_grace)
        self.portal.on_message = self.calls.handle_portal_message
        self.portal.on_connect = self.calls.on_portal_connected
        self.portal.on_disconnect = self.calls.on_portal_disconnected
        self.backend.on_connection_change = self._on_tg_connection

        async def on_message(_, message):
            # don't block pyrogram's dispatcher with downloads/uploads
            self._spawn(self.forwarder.handle(message), "forward-message")

        async def on_raw(_, update, users, chats):
            if is_contact_update(update):
                self.contacts.request_sync()

        self.app.add_handler(MessageHandler(on_message, filters.private & filters.incoming))
        self.app.add_handler(RawUpdateHandler(on_raw), group=5)

        # HTTP first so /health answers while Telegram is still connecting.
        runner = web.AppRunner(self.portal.app(), access_log=None)
        await runner.setup()
        site = web.TCPSite(runner, cfg.host, cfg.port)
        await site.start()
        log.info("bridge listening", extra={"host": cfg.host, "port": cfg.port, "version": __version__})

        self._spawn(self._start_telegram(), "telegram-start")
        try:
            await self.stop_event.wait()
        finally:
            log.info("shutting down")
            await self._shutdown(runner)

    def _health(self) -> dict[str, Any]:
        return {"activeCall": self.calls.active_summary() if hasattr(self, "calls") else None}

    def _spawn(self, coro, name: str) -> asyncio.Task:
        t = asyncio.create_task(coro, name=name)
        self._tasks.append(t)
        t.add_done_callback(lambda task: self._tasks.remove(task) if task in self._tasks else None)
        return t

    async def _start_telegram(self) -> None:
        delay = 2.0
        while not self.stop_event.is_set():
            try:
                await self.app.start()
                break
            except asyncio.CancelledError:
                raise
            except Exception as e:
                name = type(e).__name__
                if isinstance(e, (struct.error, binascii.Error)):
                    log.critical("TG_SESSION_STRING is malformed; create one with `python -m bridge.login`",
                                 extra={"error": f"{name}: {e}"})
                    return
                text = str(e).upper()
                if name in FATAL_AUTH_ERRORS or "AUTH_KEY_UNREGISTERED" in text or "SESSION_REVOKED" in text:
                    log.critical("Telegram session is invalid; create a new one with `python -m bridge.login` "
                                 "and update TG_SESSION_STRING", extra={"error": f"{name}: {e}"})
                    return
                log.error("telegram connect failed, retrying", extra={"error": f"{name}: {e}", "retryIn": delay})
                try:
                    await asyncio.wait_for(self.stop_event.wait(), timeout=delay)
                    return
                except asyncio.TimeoutError:
                    pass
                delay = min(delay * 2, 300.0)
        if self.stop_event.is_set():
            return
        await self.backend.start()
        self.started_telegram = True
        me = self.app.me
        self.contacts.self_id = getattr(me, "id", None)
        log.info("telegram ready", extra={"userId": getattr(me, "id", None)})
        await self.portal.send_hello()
        try:
            cfg = await self.hub.get_config()
            log.info("hub reachable", extra={"settingsKeys": sorted((cfg.get("settings") or {}).keys())})
        except Exception as e:
            log.error("hub not reachable yet (will keep retrying per request)", extra={"error": str(e)})
        try:
            await self.contacts.sync_once()
        except Exception as e:
            log.error("initial contacts sync failed", extra={"error": str(e)})
        self.contacts.start()
        await self.forwarder.catch_up()

    async def _on_tg_connection(self, connected: bool) -> None:
        await self.portal.send_hello()
        if connected and self.started_telegram:
            if self._catchup_task is None or self._catchup_task.done():
                async def later():
                    await asyncio.sleep(3)
                    await self.forwarder.catch_up()
                    self.contacts.request_sync()

                self._catchup_task = self._spawn(later(), "catch-up")

    async def _shutdown(self, runner: web.AppRunner) -> None:
        try:
            await asyncio.wait_for(self.calls.shutdown(), timeout=10)
        except Exception as e:
            log.warning("call shutdown incomplete", extra={"error": str(e)})
        await self.contacts.stop()
        for t in list(self._tasks):
            t.cancel()
        if self.started_telegram:
            await self.backend.stop()
        else:
            try:
                if self.app.is_connected:
                    await self.app.stop()
            except Exception:
                pass
        await runner.cleanup()
        await self.hub.close()


async def amain(cfg: Config) -> None:
    bridge = Bridge(cfg)
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, bridge.stop_event.set)
        except NotImplementedError:  # pragma: no cover (Windows)
            pass
    await bridge.run()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m bridge.main", description="Portal Home Telegram bridge")
    parser.add_argument("--check-config", action="store_true", help="validate environment variables and exit")
    parser.add_argument("--version", action="version", version=__version__)
    args = parser.parse_args(argv)
    if args.check_config:
        return check_config()
    try:
        cfg = load_config()
    except ConfigError as e:
        print("Configuration errors:", file=sys.stderr)
        for err in e.errors:
            print(f"  - {err}", file=sys.stderr)
        return 2
    setup_logging(cfg.log_level, cfg.log_format)
    try:
        asyncio.run(amain(cfg))
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
