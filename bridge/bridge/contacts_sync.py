"""Sync grandpa's mutual Telegram contacts (names + profile photos) to the hub."""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Awaitable, Callable, Iterable

from .hub_client import HubClient

log = logging.getLogger("bridge.contacts")


def contact_id_for(user_id: int) -> str:
    return f"tg_{user_id}"


def user_id_from_contact_id(contact_id: str) -> int | None:
    if not isinstance(contact_id, str) or not contact_id.startswith("tg_"):
        return None
    try:
        uid = int(contact_id[3:])
    except ValueError:
        return None
    return uid if uid > 0 else None


@dataclass(frozen=True)
class Contact:
    id: str
    user_id: int
    name: str
    photo_unique_id: str | None
    photo_file_id: str | None

    def to_hub(self) -> dict[str, Any]:
        return {"id": self.id, "name": self.name, "relation": None}


def _clean(s: Any) -> str:
    return " ".join(str(s).split()) if s else ""


def map_contacts(users: Iterable[Any], self_id: int | None = None) -> list[Contact]:
    """Pure mapping from Telegram users to hub contacts.

    * mutual contacts only; bots, deleted accounts and self are skipped
    * id = ``tg_<user_id>``
    * name = first name; when two contacts share a first name, last name is appended
      (and if that is still ambiguous, the username).
    """
    keep = []
    for u in users:
        if not getattr(u, "is_mutual_contact", False):
            continue
        if getattr(u, "is_bot", False) or getattr(u, "is_deleted", False):
            continue
        if self_id is not None and getattr(u, "id", None) == self_id:
            continue
        if getattr(u, "is_self", False):
            continue
        keep.append(u)

    def first(u: Any) -> str:
        return _clean(getattr(u, "first_name", None)) or _clean(getattr(u, "last_name", None)) or \
            _clean(getattr(u, "username", None)) or f"Contact {u.id}"

    counts: dict[str, int] = {}
    for u in keep:
        counts[first(u).casefold()] = counts.get(first(u).casefold(), 0) + 1

    names: dict[int, str] = {}
    for u in keep:
        name = first(u)
        if counts[name.casefold()] > 1:
            last = _clean(getattr(u, "last_name", None))
            if last and last.casefold() != name.casefold():
                name = f"{name} {last}"
        names[u.id] = name

    # Still-ambiguous names (same first + last) get the username, else a short id suffix.
    full_counts: dict[str, int] = {}
    for n in names.values():
        full_counts[n.casefold()] = full_counts.get(n.casefold(), 0) + 1
    for u in keep:
        n = names[u.id]
        if full_counts[n.casefold()] > 1:
            uname = _clean(getattr(u, "username", None))
            names[u.id] = f"{n} (@{uname})" if uname else f"{n} ({str(u.id)[-4:]})"

    out = []
    for u in keep:
        photo = getattr(u, "photo", None)
        out.append(
            Contact(
                id=contact_id_for(u.id),
                user_id=u.id,
                name=names[u.id],
                photo_unique_id=getattr(photo, "big_photo_unique_id", None) if photo else None,
                photo_file_id=getattr(photo, "big_file_id", None) if photo else None,
            )
        )
    out.sort(key=lambda c: (c.name.casefold(), c.user_id))
    return out


class ContactsSync:
    """Keeps the hub's telegram contacts in sync and offers a user_id -> Contact lookup."""

    def __init__(
        self,
        tg: Any,
        hub: HubClient,
        *,
        notify: Callable[[], Awaitable[None]] | None = None,
        state_path: Path | None = None,
        interval: float = 15 * 60,
        debounce: float = 5.0,
    ):
        self.tg = tg
        self.hub = hub
        self.notify = notify
        self.state_path = state_path
        self.interval = interval
        self.debounce = debounce
        self.by_user: dict[int, Contact] = {}
        self._last_hub_payload: list[dict[str, Any]] | None = None
        self._uploaded_photos: dict[str, str] = self._load_state()
        self._lock = asyncio.Lock()
        self._trigger = asyncio.Event()
        self._task: asyncio.Task | None = None
        self.self_id: int | None = None

    # ---- state ---------------------------------------------------------------

    def _load_state(self) -> dict[str, str]:
        if not self.state_path:
            return {}
        try:
            data = json.loads(self.state_path.read_text())
            photos = data.get("photos", {})
            return {str(k): str(v) for k, v in photos.items()}
        except FileNotFoundError:
            return {}
        except Exception as e:  # corrupt state should never stop the bridge
            log.warning("could not read contacts state", extra={"error": str(e)})
            return {}

    def _save_state(self) -> None:
        if not self.state_path:
            return
        try:
            self.state_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.state_path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"photos": self._uploaded_photos}))
            tmp.replace(self.state_path)
        except Exception as e:
            log.warning("could not write contacts state", extra={"error": str(e)})

    # ---- lookups -------------------------------------------------------------

    def get(self, user_id: int) -> Contact | None:
        return self.by_user.get(user_id)

    # ---- sync ----------------------------------------------------------------

    async def sync_once(self) -> bool:
        """Run one sync. Returns True if anything visible to the Portal changed."""
        async with self._lock:
            users = await self.tg.get_contacts()
            contacts = map_contacts(users, self.self_id)
            self.by_user = {c.user_id: c for c in contacts}
            payload = [c.to_hub() for c in contacts]
            changed = False
            if payload != self._last_hub_payload:
                await self.hub.put_contacts(payload)
                self._last_hub_payload = payload
                changed = True
                log.info("contacts synced", extra={"count": len(payload)})

            for c in contacts:
                if not c.photo_unique_id or not c.photo_file_id:
                    continue
                if self._uploaded_photos.get(c.id) == c.photo_unique_id:
                    continue
                try:
                    data = await self.tg.download_media(c.photo_file_id, in_memory=True)
                    raw = bytes(data.getbuffer()) if hasattr(data, "getbuffer") else bytes(data)
                    if not raw:
                        continue
                    await self.hub.put_contact_photo(c.id, raw)
                    self._uploaded_photos[c.id] = c.photo_unique_id
                    changed = True
                    log.info("contact photo uploaded", extra={"contactId": c.id, "bytes": len(raw)})
                except asyncio.CancelledError:
                    raise
                except Exception as e:
                    log.warning("contact photo upload failed", extra={"contactId": c.id, "error": str(e)})
            # forget photos of removed contacts so a re-added contact gets its picture again
            known = {c.id for c in contacts}
            for cid in [k for k in self._uploaded_photos if k not in known]:
                self._uploaded_photos.pop(cid, None)
            self._save_state()

        if changed and self.notify:
            await self.notify()
        return changed

    def request_sync(self) -> None:
        """Ask for a (debounced) sync soon, e.g. after a contact update from Telegram."""
        self._trigger.set()

    async def run(self) -> None:
        """Periodic loop: every ``interval`` seconds, or sooner when ``request_sync`` is called."""
        backoff = 5.0
        while True:
            self._trigger.clear()
            try:
                await self.sync_once()
                backoff = 5.0
                wait = self.interval
            except asyncio.CancelledError:
                raise
            except Exception as e:
                log.error("contacts sync failed", extra={"error": str(e), "retryIn": backoff})
                wait = backoff
                backoff = min(backoff * 2, 300.0)
            try:
                await asyncio.wait_for(self._trigger.wait(), timeout=wait)
                await asyncio.sleep(self.debounce)  # coalesce bursts of updates
            except asyncio.TimeoutError:
                pass

    def start(self) -> asyncio.Task:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self.run(), name="contacts-sync")
        return self._task

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass


# Raw MTProto update class names that may mean the contact list or a contact's profile changed.
CONTACT_UPDATE_TYPES = {
    "UpdateUserName",
    "UpdateUser",
    "UpdateUserPhoto",
    "UpdateUserPhone",
    "UpdatePeerSettings",
    "UpdateContactsReset",
    "UpdateContact",
}


def is_contact_update(update: Any) -> bool:
    return type(update).__name__ in CONTACT_UPDATE_TYPES
