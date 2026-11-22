"""Forward photos and text messages from contacts (private chats only) to the hub feed.

Read state is used as the delivery cursor: a chat is marked as read only after its messages
were forwarded (or deliberately ignored), so messages that arrive while the bridge or the hub
is down are picked up by ``catch_up()`` at the next start/reconnect.
"""

from __future__ import annotations

import asyncio
import logging
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from .contacts_sync import ContactsSync
from .hub_client import HubClient, HubError

log = logging.getLogger("bridge.messages")

IMAGE_DOC_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
MAX_DOC_BYTES = 20 * 1024 * 1024


def _is_private(chat: Any) -> bool:
    t = getattr(chat, "type", None)
    name = getattr(t, "name", None) or getattr(t, "value", None) or str(t)
    return str(name).lower() in ("private", "chattype.private")


def _epoch_ms(d: Any) -> int:
    if isinstance(d, datetime):
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return int(d.timestamp() * 1000)
    if isinstance(d, (int, float)):
        return int(d * 1000) if d < 10**11 else int(d)
    return int(datetime.now(timezone.utc).timestamp() * 1000)


def classify(message: Any) -> str:
    """Return 'photo', 'image_doc', 'text' or 'ignore'."""
    if getattr(message, "service", None):
        return "ignore"
    if getattr(message, "photo", None) is not None:
        return "photo"
    doc = getattr(message, "document", None)
    if doc is not None:
        mime = (getattr(doc, "mime_type", "") or "").lower()
        size = getattr(doc, "file_size", 0) or 0
        if mime in IMAGE_DOC_TYPES and size <= MAX_DOC_BYTES:
            return "image_doc"
        return "ignore"
    # any other media (stickers, voice, video, polls, ...) is ignored
    for attr in ("sticker", "voice", "video", "video_note", "animation", "audio", "poll", "location",
                 "contact", "dice", "game", "venue", "story"):
        if getattr(message, attr, None):
            return "ignore"
    text = getattr(message, "text", None)
    if text and str(text).strip():
        return "text"
    return "ignore"


class MessageForwarder:
    def __init__(
        self,
        tg: Any,
        hub: HubClient,
        contacts: ContactsSync,
        *,
        notify: Callable[[], Awaitable[None]] | None = None,
        reaction: str = "",
        mark_read: bool = True,
    ):
        self.tg = tg
        self.hub = hub
        self.contacts = contacts
        self.notify = notify
        self.reaction = reaction
        self.mark_read = mark_read
        self._seen: OrderedDict[tuple[int, int], None] = OrderedDict()
        self._chat_locks: dict[int, asyncio.Lock] = {}
        # chats with a message that could not be forwarded: don't advance their read cursor
        self._failed_chats: set[int] = set()
        self._retry_task: asyncio.Task | None = None
        self.retry_delay = 60.0

    def _remember(self, key: tuple[int, int]) -> None:
        self._seen[key] = None
        while len(self._seen) > 2000:
            self._seen.popitem(last=False)

    def _sender(self, message: Any) -> tuple[int, str] | None:
        """(user_id, name) if the message is an incoming private message from a contact."""
        if getattr(message, "outgoing", False):
            return None
        chat = getattr(message, "chat", None)
        if chat is None or not _is_private(chat):
            return None
        user = getattr(message, "from_user", None)
        uid = getattr(user, "id", None) or getattr(chat, "id", None)
        if uid is None:
            return None
        contact = self.contacts.get(uid)
        if contact is None:
            return None
        return uid, contact.name

    async def handle(self, message: Any, *, notify: bool = True, mark_read: bool = True) -> str:
        """Process one message. Returns what happened: forwarded/ignored/skipped/failed/duplicate."""
        try:
            who = self._sender(message)
            if who is None:
                return "skipped"
            uid, name = who
            key = (uid, int(message.id))
            mark_read = mark_read and uid not in self._failed_chats
            lock = self._chat_locks.setdefault(uid, asyncio.Lock())
            async with lock:
                if key in self._seen:
                    if mark_read:
                        await self._read(uid, message.id)
                    return "duplicate"
                kind = classify(message)
                if kind == "ignore":
                    self._remember(key)
                    if mark_read:
                        await self._read(uid, message.id)
                    return "ignored"
                await self._forward(kind, message, name)
                self._remember(key)
                if mark_read:
                    await self._read(uid, message.id)
                await self._react(uid, message.id)
            log.info("message forwarded", extra={"kind": kind, "contactId": f"tg_{uid}", "messageId": message.id})
            if notify and self.notify:
                await self.notify()
            return "forwarded"
        except asyncio.CancelledError:
            raise
        except Exception as e:
            if isinstance(e, HubError):
                log.error("forwarding to hub failed; message stays unread for catch-up",
                          extra={"error": str(e), "messageId": getattr(message, "id", None)})
            else:
                log.exception("message handling failed",
                              extra={"error": str(e), "messageId": getattr(message, "id", None)})
            who = self._sender(message)
            if who is not None:
                self._failed_chats.add(who[0])
            self._schedule_retry()
            return "failed"

    def _schedule_retry(self) -> None:
        if self._retry_task and not self._retry_task.done():
            return

        async def retry() -> None:
            await asyncio.sleep(self.retry_delay)
            self._retry_task = None  # allow catch_up() failures to schedule the next retry
            await self.catch_up()

        self._retry_task = asyncio.create_task(retry(), name="messages-retry")

    async def _forward(self, kind: str, message: Any, name: str) -> None:
        taken_at = _epoch_ms(getattr(message, "date", None))
        if kind in ("photo", "image_doc"):
            data = await self.tg.download_media(message, in_memory=True)
            raw = bytes(data.getbuffer()) if hasattr(data, "getbuffer") else bytes(data)
            if kind == "photo":
                ctype, ext = "image/jpeg", "jpg"
            else:
                ctype = (message.document.mime_type or "image/jpeg").lower()
                ext = IMAGE_DOC_TYPES.get(ctype, "jpg")
            await self.hub.post_photo(
                raw, sender=name, text=(getattr(message, "caption", None) or "").strip(), taken_at=taken_at,
                filename=f"tg_{message.id}.{ext}", content_type=ctype,
            )
        elif kind == "text":
            await self.hub.post_note(sender=name, text=str(message.text).strip())

    async def _read(self, chat_id: int, max_id: int) -> None:
        if not self.mark_read:
            return
        try:
            await self.tg.read_chat_history(chat_id, max_id=max_id)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.debug("mark as read failed", extra={"error": str(e)})

    async def _react(self, chat_id: int, message_id: int) -> None:
        if not self.reaction:
            return
        try:
            await self.tg.send_reaction(chat_id, message_id=message_id, emoji=self.reaction)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.debug("reaction failed", extra={"error": str(e)})

    async def catch_up(self, max_dialogs: int = 100, max_per_chat: int = 50) -> int:
        """Forward unread messages from contacts (oldest first). Returns forwarded count."""
        forwarded = 0
        failed_before = set(self._failed_chats)
        self._failed_chats.clear()
        try:
            async for dialog in self.tg.get_dialogs(limit=max_dialogs):
                chat = dialog.chat
                unread = getattr(dialog, "unread_messages_count", 0) or 0
                if unread <= 0 or not _is_private(chat) or self.contacts.get(chat.id) is None:
                    continue
                msgs = []
                async for m in self.tg.get_chat_history(chat.id, limit=min(unread, max_per_chat)):
                    msgs.append(m)
                for m in reversed(msgs):
                    res = await self.handle(m, notify=False)
                    if res == "forwarded":
                        forwarded += 1
                    elif res == "failed":
                        break  # keep the rest unread, retry at the next catch-up
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.warning("catch-up failed", extra={"error": str(e)})
            self._failed_chats |= failed_before
            self._schedule_retry()
        if forwarded and self.notify:
            await self.notify()
        if forwarded:
            log.info("catch-up forwarded messages", extra={"count": forwarded})
        return forwarded
