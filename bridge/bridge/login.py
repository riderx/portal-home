"""One-time interactive login: ``python -m bridge.login``.

Asks for the API ID/hash (unless TG_API_ID/TG_API_HASH are set), then the phone number,
the login code Telegram sends, and the 2FA password if enabled. Prints a session string to
store as ``TG_SESSION_STRING``. The session string is a full login: keep it secret.
"""

from __future__ import annotations

import asyncio
import getpass
import os
import sys
from types import SimpleNamespace


def _ask(prompt: str, env_key: str, secret: bool = False) -> str:
    val = os.environ.get(env_key, "").strip()
    if val:
        print(f"{prompt}: (from ${env_key})")
        return val
    while True:
        val = (getpass.getpass if secret else input)(f"{prompt}: ").strip()
        if val:
            return val


async def _login() -> int:
    from .telegram import make_client

    print("Portal bridge — Telegram login for grandpa's account\n"
          "Get API ID and hash at https://my.telegram.org → API development tools.\n")
    api_id_raw = _ask("API ID", "TG_API_ID")
    try:
        api_id = int(api_id_raw)
    except ValueError:
        print("API ID must be a number", file=sys.stderr)
        return 2
    api_hash = _ask("API hash", "TG_API_HASH", secret=True)

    cfg = SimpleNamespace(tg_api_id=api_id, tg_api_hash=api_hash)
    app = make_client(cfg, name="portal-bridge-login")
    # Client.start() runs Pyrogram's interactive authorization: phone number, code, 2FA password.
    await app.start()
    try:
        me = await app.get_me()
        session = await app.export_session_string()
    finally:
        await app.stop()
    name = " ".join(x for x in (me.first_name, me.last_name) if x)
    print(f"\nLogged in as {name} (id {me.id}).")
    print("\nStore this as TG_SESSION_STRING (it is a full login — keep it secret):\n")
    print(session)
    print("\nTip: Telegram → Settings → Devices shows this session as 'Portal Home Bridge'.")
    return 0


def main() -> int:
    try:
        return asyncio.run(_login())
    except KeyboardInterrupt:
        print("\naborted", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
