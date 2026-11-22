"""Configuration loaded from environment variables (see docs/CONTRACT.md §2)."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping

DEFAULT_ICE_SERVERS: list[dict[str, Any]] = [
    {"urls": ["stun:stun.l.google.com:19302"]},
    {"urls": ["stun:stun.cloudflare.com:3478"]},
]


class ConfigError(Exception):
    def __init__(self, errors: list[str]):
        super().__init__("; ".join(errors))
        self.errors = errors


@dataclass(frozen=True)
class IceServer:
    urls: list[str]
    username: str | None = None
    credential: str | None = None


@dataclass(frozen=True)
class Config:
    tg_api_id: int
    tg_api_hash: str
    tg_session_string: str
    hub_url: str
    bridge_token: str
    device_token: str
    port: int = 8080
    host: str = "0.0.0.0"
    ice_servers: list[IceServer] = field(default_factory=list)
    data_dir: Path = Path("./data")
    log_level: str = "INFO"
    log_format: str = "json"  # "json" | "text"
    # Behaviour (contract defaults; overridable for tests or tuning)
    contacts_sync_interval: float = 15 * 60
    ring_timeout: float = 45.0  # outgoing: no answer after this
    incoming_unattended_timeout: float = 30.0  # incoming while Portal offline: decline after this
    incoming_ring_timeout: float = 60.0  # incoming while Portal online but not answering
    portal_grace: float = 20.0  # keep a live call this long if the Portal websocket drops
    reaction: str = ""  # optional reaction sent on forwarded messages, e.g. "👍"
    video_max_long: int = 1280  # max long edge of video we send (both directions)
    video_max_short: int = 720
    video_max_fps: int = 30
    audio_channels: int = 1  # PCM channel count exchanged with ntgcalls (48 kHz)
    rtc_udp_ports: tuple[int, int] | None = None  # e.g. (40000, 40100); None = random ports

    @property
    def audio_rate(self) -> int:
        return 48000


def parse_ice_servers(raw: str | None) -> list[IceServer]:
    """Parse ICE_SERVERS JSON: a list of RTCIceServer-like dicts ("urls" string or list)."""
    if not raw or not raw.strip():
        return [IceServer(urls=list(s["urls"])) for s in DEFAULT_ICE_SERVERS]
    data = json.loads(raw)
    if isinstance(data, dict):
        data = data.get("iceServers", [data])
    if not isinstance(data, list):
        raise ValueError("ICE_SERVERS must be a JSON list")
    servers: list[IceServer] = []
    for item in data:
        if not isinstance(item, dict) or "urls" not in item:
            raise ValueError("each ICE server needs a 'urls' field")
        urls = item["urls"]
        if isinstance(urls, str):
            urls = [urls]
        if not isinstance(urls, list) or not all(isinstance(u, str) for u in urls):
            raise ValueError("'urls' must be a string or a list of strings")
        servers.append(IceServer(urls=urls, username=item.get("username"), credential=item.get("credential")))
    return servers


REQUIRED = ["TG_API_ID", "TG_API_HASH", "TG_SESSION_STRING", "HUB_URL", "BRIDGE_TOKEN", "DEVICE_TOKEN"]


def _float(env: Mapping[str, str], key: str, default: float, errors: list[str]) -> float:
    raw = env.get(key)
    if raw is None or raw == "":
        return default
    try:
        return float(raw)
    except ValueError:
        errors.append(f"{key} must be a number")
        return default


def _int(env: Mapping[str, str], key: str, default: int, errors: list[str]) -> int:
    raw = env.get(key)
    if raw is None or raw == "":
        return default
    try:
        return int(raw)
    except ValueError:
        errors.append(f"{key} must be an integer")
        return default


def load_config(env: Mapping[str, str] | None = None) -> Config:
    """Build a Config from the environment. Raises ConfigError listing *all* problems."""
    env = os.environ if env is None else env
    errors: list[str] = []
    for key in REQUIRED:
        if not env.get(key, "").strip():
            errors.append(f"missing required env {key}")

    api_id = 0
    if env.get("TG_API_ID", "").strip():
        try:
            api_id = int(env["TG_API_ID"])
        except ValueError:
            errors.append("TG_API_ID must be an integer (from my.telegram.org)")

    hub_url = env.get("HUB_URL", "").strip().rstrip("/")
    if hub_url and not hub_url.startswith(("http://", "https://")):
        errors.append("HUB_URL must start with http:// or https://")

    port = _int(env, "PORT", 8080, errors)
    if not (0 < port < 65536):
        errors.append("PORT must be between 1 and 65535")

    try:
        ice = parse_ice_servers(env.get("ICE_SERVERS"))
    except (ValueError, json.JSONDecodeError) as e:
        errors.append(f"ICE_SERVERS invalid: {e}")
        ice = []

    log_format = env.get("LOG_FORMAT", "json").strip().lower() or "json"
    if log_format not in ("json", "text"):
        errors.append("LOG_FORMAT must be 'json' or 'text'")

    audio_channels = _int(env, "AUDIO_CHANNELS", 1, errors)
    if audio_channels not in (1, 2):
        errors.append("AUDIO_CHANNELS must be 1 or 2")

    rtc_udp_ports = None
    try:
        from .udp_ports import parse_range

        rtc_udp_ports = parse_range(env.get("RTC_UDP_PORTS"))
    except ValueError as e:
        errors.append(str(e) if "RTC_UDP_PORTS" in str(e) else f"RTC_UDP_PORTS invalid: {e}")

    cfg = Config(
        tg_api_id=api_id,
        tg_api_hash=env.get("TG_API_HASH", "").strip(),
        tg_session_string=env.get("TG_SESSION_STRING", "").strip(),
        hub_url=hub_url,
        bridge_token=env.get("BRIDGE_TOKEN", "").strip(),
        device_token=env.get("DEVICE_TOKEN", "").strip(),
        port=port,
        host=env.get("HOST", "0.0.0.0").strip() or "0.0.0.0",
        ice_servers=ice,
        data_dir=Path(env.get("DATA_DIR", "./data")),
        log_level=env.get("LOG_LEVEL", "INFO").strip().upper() or "INFO",
        log_format=log_format,
        contacts_sync_interval=_float(env, "CONTACTS_SYNC_INTERVAL", 15 * 60, errors),
        ring_timeout=_float(env, "RING_TIMEOUT", 45.0, errors),
        incoming_unattended_timeout=_float(env, "INCOMING_UNATTENDED_TIMEOUT", 30.0, errors),
        incoming_ring_timeout=_float(env, "INCOMING_RING_TIMEOUT", 60.0, errors),
        portal_grace=_float(env, "PORTAL_GRACE", 20.0, errors),
        reaction=env.get("TG_REACTION", "").strip(),
        video_max_long=_int(env, "VIDEO_MAX_LONG", 1280, errors),
        video_max_short=_int(env, "VIDEO_MAX_SHORT", 720, errors),
        video_max_fps=_int(env, "VIDEO_MAX_FPS", 30, errors),
        audio_channels=audio_channels,
        rtc_udp_ports=rtc_udp_ports,
    )
    if errors:
        raise ConfigError(errors)
    return cfg
