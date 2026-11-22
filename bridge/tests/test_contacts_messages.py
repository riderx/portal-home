from types import SimpleNamespace

from conftest import GROUP, FakeTelegram, message, photo, user

from bridge.contacts_sync import ContactsSync, is_contact_update, map_contacts, user_id_from_contact_id
from bridge.messages import MessageForwarder, classify


# ---- contact mapping ---------------------------------------------------------


def test_mapping_mutual_only_and_ids():
    users = [user(1, "Marie"), user(2, "Spam", mutual=False), user(3, "Paul", photo=photo("p3"))]
    bot = user(4, "Bot")
    bot.is_bot = True
    deleted = user(5, "Gone")
    deleted.is_deleted = True
    out = map_contacts(users + [bot, deleted])
    assert [c.id for c in out] == ["tg_1", "tg_3"]
    assert [c.name for c in out] == ["Marie", "Paul"]
    assert out[1].photo_unique_id == "p3"
    assert out[0].to_hub() == {"id": "tg_1", "name": "Marie", "relation": None}


def test_mapping_duplicate_first_names_get_last_name():
    out = map_contacts([user(1, "Marie", "Dupont"), user(2, "marie", "Martin"), user(3, "Luc", "Durand")])
    names = {c.user_id: c.name for c in out}
    assert names == {1: "Marie Dupont", 2: "marie Martin", 3: "Luc"}


def test_mapping_full_duplicates_disambiguated_and_fallbacks():
    out = map_contacts([user(1, "Ana", "B", username="ana1"), user(2, "Ana", "B"), user(3, None, "Solo"),
                        user(4, None, None, username="nick")])
    names = {c.user_id: c.name for c in out}
    assert names[1] == "Ana B (@ana1)"
    assert names[2] == "Ana B (2)"
    assert names[3] == "Solo"
    assert names[4] == "nick"


def test_mapping_skips_self():
    assert map_contacts([user(1, "Me"), user(2, "You")], self_id=1)[0].user_id == 2


def test_contact_id_parsing():
    assert user_id_from_contact_id("tg_123") == 123
    for bad in ("123", "tg_", "tg_x", "tg_-5", None, 5):
        assert user_id_from_contact_id(bad) is None


def test_contact_update_detection():
    assert is_contact_update(type("UpdateUserName", (), {})())
    assert not is_contact_update(type("UpdateNewMessage", (), {})())


# ---- contact sync -----------------------------------------------------------------


async def test_sync_uploads_contacts_and_changed_photos(mock_hub, tmp_path):
    tg = FakeTelegram([user(1, "Marie", photo=photo("a")), user(2, "Paul")])
    notified = []

    async def notify():
        notified.append(1)

    sync = ContactsSync(tg, mock_hub.client, notify=notify, state_path=tmp_path / "state.json")
    assert await sync.sync_once() is True
    assert mock_hub.by_path("/api/bridge/contacts")[0]["json"]["contacts"] == [
        {"id": "tg_1", "name": "Marie", "relation": None}, {"id": "tg_2", "name": "Paul", "relation": None}]
    assert len(mock_hub.by_path("/api/bridge/contacts/tg_1/photo")) == 1
    assert notified == [1]
    assert sync.get(1).name == "Marie"

    # Nothing changed: no upload, no notification
    assert await sync.sync_once() is False
    assert len(mock_hub.requests) == 2 and notified == [1]

    # New photo for Marie -> only the photo is uploaded
    tg.users[0] = user(1, "Marie", photo=photo("b"))
    assert await sync.sync_once() is True
    assert len(mock_hub.by_path("/api/bridge/contacts/tg_1/photo")) == 2
    assert len(mock_hub.by_path("/api/bridge/contacts")) == 1

    # State persisted: a fresh instance does not re-upload the same photo
    sync2 = ContactsSync(tg, mock_hub.client, state_path=tmp_path / "state.json")
    await sync2.sync_once()
    assert len(mock_hub.by_path("/api/bridge/contacts/tg_1/photo")) == 2


async def test_sync_photo_failure_does_not_block(mock_hub):
    class BrokenTg(FakeTelegram):
        async def download_media(self, what, in_memory=False):
            raise RuntimeError("FILE_REFERENCE_EXPIRED")

    sync = ContactsSync(BrokenTg([user(1, "Marie", photo=photo("a"))]), mock_hub.client)
    assert await sync.sync_once() is True
    assert len(mock_hub.by_path("/api/bridge/contacts")) == 1


# ---- message forwarding ----------------------------------------------------------


async def _forwarder(mock_hub, users=None, **kw):
    tg = FakeTelegram(users or [user(1, "Marie"), user(2, "Paul"), user(9, "Stranger", mutual=False)])
    sync = ContactsSync(tg, mock_hub.client)
    await sync.sync_once()
    mock_hub.requests.clear()
    notes = []

    async def notify():
        notes.append(1)

    return tg, MessageForwarder(tg, mock_hub.client, sync, notify=notify, **kw), notes


def test_classify():
    assert classify(message(1, 1, text="hi")) == "text"
    assert classify(message(1, 1, photo=SimpleNamespace(file_id="x"))) == "photo"
    assert classify(message(1, 1, text="  ")) == "ignore"
    assert classify(message(1, 1, sticker=SimpleNamespace())) == "ignore"
    assert classify(message(1, 1, document=SimpleNamespace(mime_type="image/png", file_size=10))) == "image_doc"
    assert classify(message(1, 1, document=SimpleNamespace(mime_type="application/pdf", file_size=10))) == "ignore"


async def test_text_from_contact_becomes_note(mock_hub):
    tg, fw, notes = await _forwarder(mock_hub)
    assert await fw.handle(message(10, 1, text="Bonjour papy")) == "forwarded"
    assert mock_hub.by_path("/api/bridge/note")[0]["json"] == {"sender": "Marie", "text": "Bonjour papy"}
    assert tg.read == [(1, 10)]
    assert notes == [1]


async def test_photo_from_contact(mock_hub):
    tg, fw, _ = await _forwarder(mock_hub)
    m = message(11, 2, photo=SimpleNamespace(file_id="ph"), caption="Au parc")
    assert await fw.handle(m) == "forwarded"
    form = mock_hub.by_path("/api/bridge/photo")[0]["form"]
    assert form["sender"] == "Paul" and form["text"] == "Au parc"
    assert form["takenAt"] == str(int(m.date.timestamp() * 1000))
    assert form["photo"]["data"].startswith(b"\xff\xd8")
    assert form["photo"]["content_type"] == "image/jpeg"


async def test_album_is_forwarded_per_photo(mock_hub):
    tg, fw, _ = await _forwarder(mock_hub)
    for i in range(3):
        await fw.handle(message(20 + i, 1, photo=SimpleNamespace(file_id=f"p{i}"), media_group_id="g1",
                                caption="Album" if i == 0 else None))
    photos = mock_hub.by_path("/api/bridge/photo")
    assert len(photos) == 3
    assert [p["form"]["text"] for p in photos] == ["Album", "", ""]


async def test_ignored_sources(mock_hub):
    tg, fw, notes = await _forwarder(mock_hub)
    assert await fw.handle(message(30, 9, text="buy crypto")) == "skipped"  # non-contact
    assert await fw.handle(message(31, 1, text="group msg", chat_type=GROUP)) == "skipped"
    assert await fw.handle(message(32, 1, text="mine", outgoing=True)) == "skipped"
    assert await fw.handle(message(33, 1, sticker=SimpleNamespace())) == "ignored"
    assert mock_hub.requests == []
    assert notes == []
    assert tg.read == [(1, 33)]  # ignored contact messages are still marked read


async def test_duplicates_not_forwarded_twice(mock_hub):
    tg, fw, _ = await _forwarder(mock_hub)
    m = message(40, 1, text="once")
    assert await fw.handle(m) == "forwarded"
    assert await fw.handle(m) == "duplicate"
    assert len(mock_hub.by_path("/api/bridge/note")) == 1


async def test_hub_failure_keeps_message_unread(mock_hub):
    tg, fw, _ = await _forwarder(mock_hub)
    fw.retry_delay = 3600
    mock_hub.fail_next = [500, 500, 500]
    assert await fw.handle(message(50, 1, text="lost?")) == "failed"
    assert tg.read == []
    # a later message from the same chat must not advance the read cursor past the failed one
    assert await fw.handle(message(51, 1, text="next")) == "forwarded"
    assert tg.read == []
    fw._retry_task.cancel()


async def test_reaction_optional(mock_hub):
    tg, fw, _ = await _forwarder(mock_hub, reaction="👍")
    await fw.handle(message(60, 1, text="hi"))
    assert tg.reactions == [(1, 60, "👍")]


async def test_catch_up_forwards_unread_oldest_first(mock_hub):
    tg, fw, notes = await _forwarder(mock_hub)
    chat = SimpleNamespace(id=1, type=message(0, 1).chat.type)
    tg.dialogs = [SimpleNamespace(chat=chat, unread_messages_count=2),
                  SimpleNamespace(chat=SimpleNamespace(id=9, type=chat.type), unread_messages_count=5)]
    tg.history[1] = [message(70, 1, text="first"), message(71, 1, text="second"), message(69, 1, text="old read")]
    assert await fw.catch_up() == 2
    assert [r["json"]["text"] for r in mock_hub.by_path("/api/bridge/note")] == ["first", "second"]
    assert tg.read[-1] == (1, 71)
    assert notes == [1]  # one notification for the whole catch-up
