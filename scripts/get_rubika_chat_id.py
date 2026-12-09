#!/usr/bin/env python3
"""Read recent Rubika bot updates locally and print their chat IDs.

The bot token is requested with hidden input and sent only to Rubika's official
Bot API over HTTPS. It is not written to disk or printed.
"""

from getpass import getpass
import json
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def main() -> int:
    token = getpass("Rubika bot token (input hidden): ").strip()
    if not token:
        print("No token entered.", file=sys.stderr)
        return 2

    url = f"https://botapi.rubika.ir/v3/{token}/getUpdates"
    request = Request(
        url,
        data=json.dumps({"limit": 10}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with urlopen(request, timeout=20) as response:
            result = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        print(f"Rubika returned HTTP {error.code}; check the token and try again.", file=sys.stderr)
        return 1
    except (URLError, TimeoutError) as error:
        print(f"Could not reach Rubika: {error.reason if isinstance(error, URLError) else error}", file=sys.stderr)
        return 1
    except (json.JSONDecodeError, UnicodeDecodeError):
        print("Rubika returned an unreadable response.", file=sys.stderr)
        return 1

    updates = result.get("updates", []) if isinstance(result, dict) else []
    if not updates:
        print("No updates found. Open the bot's private chat, press Start/send /start, then run this again.")
        return 0

    found = False
    for update in updates:
        if not isinstance(update, dict):
            continue
        message = update.get("new_message") or {}
        if not isinstance(message, dict):
            message = {}
        chat_id = update.get("chat_id")
        if not chat_id:
            continue
        found = True
        text = str(message.get("text", "")).replace("\n", " ")[:100]
        print(f"chat_id: {chat_id} | message: {text or '(no text)'}")

    if not found:
        print("No message updates with chat_id found. Send /start to the bot and run this again.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
