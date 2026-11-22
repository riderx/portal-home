"""Client for the hub's bridge API (``Authorization: Bearer BRIDGE_TOKEN``).

Every call retries with exponential backoff + jitter on network errors, 408/429 and 5xx.
Other 4xx responses are not retried and raise ``HubError`` immediately.
"""

from __future__ import annotations

import asyncio
import logging
import random
from typing import Any, Callable

import aiohttp

log = logging.getLogger("bridge.hub")

RETRY_STATUSES = {408, 425, 429, 500, 502, 503, 504}


class HubError(Exception):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class HubClient:
    def __init__(
        self,
        base_url: str,
        token: str,
        *,
        session: aiohttp.ClientSession | None = None,
        attempts: int = 6,
        base_delay: float = 1.0,
        max_delay: float = 30.0,
        timeout: float = 30.0,
    ):
        self.base_url = base_url.rstrip("/")
        self._token = token
        self._session = session
        self._own_session = session is None
        self.attempts = attempts
        self.base_delay = base_delay
        self.max_delay = max_delay
        self.timeout = aiohttp.ClientTimeout(total=timeout)

    async def _get_session(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            self._session = aiohttp.ClientSession(timeout=self.timeout)
            self._own_session = True
        return self._session

    async def close(self) -> None:
        if self._own_session and self._session and not self._session.closed:
            await self._session.close()

    def _delay(self, attempt: int, retry_after: float | None = None) -> float:
        if retry_after is not None:
            return min(self.max_delay, max(0.0, retry_after))
        d = min(self.max_delay, self.base_delay * (2**attempt))
        return d * (0.5 + random.random() / 2)

    async def request(
        self,
        method: str,
        path: str,
        *,
        json_body: Any = None,
        data_factory: Callable[[], Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        """Send a request; ``data_factory`` rebuilds the body for each attempt (multipart/bytes)."""
        url = f"{self.base_url}{path}"
        hdrs = {"Authorization": f"Bearer {self._token}"}
        if headers:
            hdrs.update(headers)
        last_exc: Exception | None = None
        for attempt in range(self.attempts):
            retry_after: float | None = None
            try:
                session = await self._get_session()
                kwargs: dict[str, Any] = {"headers": hdrs, "timeout": self.timeout}
                if json_body is not None:
                    kwargs["json"] = json_body
                elif data_factory is not None:
                    kwargs["data"] = data_factory()
                async with session.request(method, url, **kwargs) as resp:
                    if resp.status < 300:
                        if resp.content_type == "application/json":
                            return await resp.json()
                        text = await resp.text()
                        return text or None
                    body = (await resp.text())[:300]
                    if resp.status not in RETRY_STATUSES:
                        raise HubError(f"{method} {path} -> {resp.status}: {body}", resp.status)
                    ra = resp.headers.get("Retry-After")
                    if ra:
                        try:
                            retry_after = float(ra)
                        except ValueError:
                            retry_after = None
                    last_exc = HubError(f"{method} {path} -> {resp.status}: {body}", resp.status)
            except HubError:
                raise
            except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as e:
                last_exc = e
            if attempt + 1 < self.attempts:
                delay = self._delay(attempt, retry_after)
                log.warning(
                    "hub request failed, retrying",
                    extra={"method": method, "path": path, "attempt": attempt + 1, "delay": round(delay, 2),
                           "error": str(last_exc)},
                )
                await asyncio.sleep(delay)
        raise HubError(f"{method} {path} failed after {self.attempts} attempts: {last_exc}",
                       getattr(last_exc, "status", None))

    # ---- contract endpoints -------------------------------------------------

    async def put_contacts(self, contacts: list[dict[str, Any]]) -> Any:
        return await self.request("PUT", "/api/bridge/contacts", json_body={"contacts": contacts})

    async def put_contact_photo(self, contact_id: str, jpeg: bytes) -> Any:
        return await self.request(
            "PUT",
            f"/api/bridge/contacts/{contact_id}/photo",
            data_factory=lambda: jpeg,
            headers={"Content-Type": "image/jpeg"},
        )

    async def post_photo(
        self, photo: bytes, *, sender: str, text: str, taken_at: int, filename: str = "photo.jpg",
        content_type: str = "image/jpeg",
    ) -> Any:
        def build() -> aiohttp.FormData:
            form = aiohttp.FormData()
            form.add_field("photo", photo, filename=filename, content_type=content_type)
            form.add_field("sender", sender)
            form.add_field("text", text or "")
            form.add_field("takenAt", str(int(taken_at)))
            return form

        return await self.request("POST", "/api/bridge/photo", data_factory=build)

    async def post_note(self, *, sender: str, text: str) -> Any:
        return await self.request("POST", "/api/bridge/note", json_body={"sender": sender, "text": text})

    async def post_call_log(self, *, contact_id: str, direction: str, status: str, duration_sec: int) -> Any:
        return await self.request(
            "POST",
            "/api/bridge/call-log",
            json_body={"contactId": contact_id, "direction": direction, "status": status,
                       "durationSec": int(duration_sec)},
        )

    async def get_config(self) -> dict[str, Any]:
        res = await self.request("GET", "/api/bridge/config")
        return res if isinstance(res, dict) else {}
