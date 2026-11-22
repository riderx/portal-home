"""Optional fixed UDP port range for WebRTC host candidates (``RTC_UDP_PORTS=40000-40100``).

aioice (aiortc's ICE agent) always binds UDP sockets to a random port, which makes firewall rules
and Docker port publishing awkward. When a range is configured we wrap the event loop seen by
``aioice.ice`` so its ``create_datagram_endpoint(local_addr=(addr, 0))`` calls pick a free port
from the range instead. Everything else is delegated untouched.
"""

from __future__ import annotations

import asyncio
import itertools
import logging
import types

log = logging.getLogger("bridge.udp")

_installed: tuple[int, int] | None = None


def parse_range(raw: str | None) -> tuple[int, int] | None:
    if not raw or not raw.strip():
        return None
    lo_s, sep, hi_s = raw.strip().partition("-")
    lo = int(lo_s)
    hi = int(hi_s) if sep else lo
    if not (1024 <= lo <= hi <= 65535):
        raise ValueError("RTC_UDP_PORTS must look like 40000-40100 (ports 1024-65535)")
    return lo, hi


class _LoopProxy:
    def __init__(self, loop: asyncio.AbstractEventLoop, lo: int, hi: int, counter):
        self._loop = loop
        self._lo, self._hi, self._counter = lo, hi, counter

    def __getattr__(self, name):
        return getattr(self._loop, name)

    async def create_datagram_endpoint(self, protocol_factory, local_addr=None, **kw):
        if not local_addr or local_addr[1] != 0:
            return await self._loop.create_datagram_endpoint(protocol_factory, local_addr=local_addr, **kw)
        size = self._hi - self._lo + 1
        last: OSError | None = None
        for _ in range(size):
            port = self._lo + next(self._counter) % size
            try:
                return await self._loop.create_datagram_endpoint(protocol_factory, local_addr=(local_addr[0], port),
                                                                 **kw)
            except OSError as e:
                last = e
        log.warning("UDP port range exhausted, falling back to a random port", extra={"error": str(last)})
        return await self._loop.create_datagram_endpoint(protocol_factory, local_addr=local_addr, **kw)


def install_port_range(lo: int, hi: int) -> None:
    """Make aioice bind host candidates within [lo, hi]. Idempotent."""
    global _installed
    import aioice.ice as ice_mod

    counter = itertools.count()
    real_asyncio = asyncio
    proxy_mod = types.ModuleType("asyncio_portrange_proxy")
    proxy_mod.__dict__.update({k: getattr(real_asyncio, k) for k in dir(real_asyncio) if not k.startswith("__")})
    proxy_mod.get_running_loop = lambda: _LoopProxy(real_asyncio.get_running_loop(), lo, hi, counter)
    proxy_mod.get_event_loop = lambda: _LoopProxy(real_asyncio.get_event_loop(), lo, hi, counter)
    ice_mod.asyncio = proxy_mod
    _installed = (lo, hi)
    log.info("WebRTC UDP port range enabled", extra={"range": f"{lo}-{hi}"})


def uninstall_port_range() -> None:
    global _installed
    import aioice.ice as ice_mod

    ice_mod.asyncio = asyncio
    _installed = None
