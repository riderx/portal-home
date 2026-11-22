import pytest

from bridge.config import ConfigError, load_config, parse_ice_servers
from bridge.hub_client import HubError
from bridge.main import check_config

GOOD = {
    "TG_API_ID": "12345", "TG_API_HASH": "abc", "TG_SESSION_STRING": "sess", "HUB_URL": "https://hub.example.com/",
    "BRIDGE_TOKEN": "b", "DEVICE_TOKEN": "d",
}


def test_missing_env_lists_every_error():
    with pytest.raises(ConfigError) as ei:
        load_config({})
    errs = ei.value.errors
    for key in ("TG_API_ID", "TG_API_HASH", "TG_SESSION_STRING", "HUB_URL", "BRIDGE_TOKEN", "DEVICE_TOKEN"):
        assert any(key in e for e in errs)


def test_good_config_defaults():
    cfg = load_config(GOOD)
    assert cfg.tg_api_id == 12345
    assert cfg.hub_url == "https://hub.example.com"
    assert cfg.port == 8080
    assert cfg.ring_timeout == 45 and cfg.incoming_unattended_timeout == 30
    assert cfg.contacts_sync_interval == 900
    assert [u for s in cfg.ice_servers for u in s.urls][0].startswith("stun:")


def test_bad_values():
    with pytest.raises(ConfigError) as ei:
        load_config({**GOOD, "TG_API_ID": "x", "PORT": "99999", "ICE_SERVERS": "{bad", "HUB_URL": "ftp://x"})
    text = " ".join(ei.value.errors)
    assert "TG_API_ID" in text and "PORT" in text and "ICE_SERVERS" in text and "HUB_URL" in text


def test_ice_servers_parsing():
    s = parse_ice_servers('[{"urls":"turn:t.example.com:3478","username":"u","credential":"p"},'
                          '{"urls":["stun:a","stun:b"]}]')
    assert s[0].urls == ["turn:t.example.com:3478"] and s[0].username == "u" and s[0].credential == "p"
    assert s[1].urls == ["stun:a", "stun:b"]
    assert parse_ice_servers('{"iceServers":[{"urls":"stun:x"}]}')[0].urls == ["stun:x"]


def test_check_config_cli(capsys):
    assert check_config({}) == 2
    err = capsys.readouterr().err
    assert "missing required env TG_SESSION_STRING" in err
    assert check_config(GOOD) == 0


async def test_hub_auth_and_endpoints(mock_hub):
    hub = mock_hub.client
    await hub.put_contacts([{"id": "tg_1", "name": "Marie", "relation": None}])
    await hub.put_contact_photo("tg_1", b"\xff\xd8jpeg")
    await hub.post_photo(b"img", sender="Marie", text="hi", taken_at=1764000000000)
    await hub.post_note(sender="Marie", text="coucou")
    await hub.post_call_log(contact_id="tg_1", direction="incoming", status="missed", duration_sec=0)
    cfg = await hub.get_config()
    assert cfg["settings"]["grandpaName"] == "Papy"

    r = {x["path"]: x for x in mock_hub.requests}
    assert r["/api/bridge/contacts"]["method"] == "PUT"
    assert r["/api/bridge/contacts"]["json"] == {"contacts": [{"id": "tg_1", "name": "Marie", "relation": None}]}
    assert r["/api/bridge/contacts/tg_1/photo"]["body"] == b"\xff\xd8jpeg"
    assert r["/api/bridge/contacts/tg_1/photo"]["content_type"] == "image/jpeg"
    form = r["/api/bridge/photo"]["form"]
    assert form["sender"] == "Marie" and form["text"] == "hi" and form["takenAt"] == "1764000000000"
    assert form["photo"]["data"] == b"img"
    assert r["/api/bridge/note"]["json"] == {"sender": "Marie", "text": "coucou"}
    assert r["/api/bridge/call-log"]["json"] == {"contactId": "tg_1", "direction": "incoming", "status": "missed",
                                                 "durationSec": 0}


async def test_hub_retries_5xx_then_succeeds(mock_hub):
    mock_hub.fail_next = [503, 500]
    await mock_hub.client.post_note(sender="A", text="t")
    assert len(mock_hub.by_path("/api/bridge/note")) == 1


async def test_hub_multipart_rebuilt_on_retry(mock_hub):
    mock_hub.fail_next = [502]
    await mock_hub.client.post_photo(b"img", sender="A", text="", taken_at=1)
    assert mock_hub.by_path("/api/bridge/photo")[0]["form"]["photo"]["data"] == b"img"


async def test_hub_no_retry_on_4xx(mock_hub):
    mock_hub.fail_next = [400, 400, 400]
    with pytest.raises(HubError) as ei:
        await mock_hub.client.post_note(sender="A", text="t")
    assert ei.value.status == 400
    assert mock_hub.fail_next == [400, 400]  # only one attempt was made


async def test_hub_gives_up(mock_hub):
    mock_hub.fail_next = [500, 500, 500]
    with pytest.raises(HubError):
        await mock_hub.client.post_note(sender="A", text="t")


def test_udp_port_range_config():
    assert load_config({**GOOD, "RTC_UDP_PORTS": "40000-40010"}).rtc_udp_ports == (40000, 40010)
    assert load_config(GOOD).rtc_udp_ports is None
    with pytest.raises(ConfigError):
        load_config({**GOOD, "RTC_UDP_PORTS": "10-5"})
    with pytest.raises(ConfigError):
        load_config({**GOOD, "RTC_UDP_PORTS": "abc"})
