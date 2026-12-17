"""Spoken-command parser for the AB Jarvis voice ears.

Mirrors the Agent section parser in app.js exactly, so voice can only
ever ask the hub for the same allowlisted actions: system_status,
open_url (https only), open_routine (defined locally by AB), notify.
Anything else returns None and is never sent anywhere.
"""

PORTFOLIO_URL = "https://abrarai-dev.github.io/"
JARVIS_URL = "https://abrarai-dev.github.io/ab-jarvis/"

STOP_PHRASES = {
    "stop listening",
    "jarvis stop listening",
    "stop",
    "mute",
    "mute jarvis",
    "jarvis mute",
    "go to sleep",
    "jarvis go to sleep",
}


def is_stop_phrase(text):
    """True when AB asked Jarvis to stop listening (mute until Enter)."""
    cleaned = " ".join((text or "").strip().lower().strip(".!?").split())
    return cleaned in STOP_PHRASES


def parse_command(raw):
    """Parse one spoken/typed phrase into a hub agent command or None.

    Returns {"type": ..., "payload": {...}, "label": ...} matching the
    hub API (POST /api/commands), or None when the phrase is not one of
    the safe allowlisted commands.
    """
    text = (raw or "").strip().strip(".!?")
    lower = " ".join(text.lower().split())
    if not lower:
        return None
    # Tolerate a leading "jarvis" / "hey jarvis" left over from speech.
    for prefix in ("hey jarvis ", "jarvis "):
        if lower.startswith(prefix):
            text = text[len(prefix):].strip()
            lower = lower[len(prefix):].strip()
            break
    if lower in ("status", "system status", "main pc status",
                 "how is the main pc", "pc status"):
        return {"type": "system_status", "payload": {},
                "label": "system status"}
    if lower in ("open portfolio", "portfolio", "open my portfolio"):
        return {"type": "open_url", "payload": {"url": PORTFOLIO_URL},
                "label": "open portfolio"}
    if lower in ("open jarvis", "jarvis", "open the jarvis page"):
        return {"type": "open_url", "payload": {"url": JARVIS_URL},
                "label": "open Jarvis"}
    if lower.startswith("open https://"):
        url = text[5:].strip()
        return {"type": "open_url", "payload": {"url": url},
                "label": "open " + url}
    if lower.startswith("routine "):
        name = text[8:].strip()
        if name:
            return {"type": "open_routine", "payload": {"name": name},
                    "label": "routine " + name}
        return None
    if lower.startswith("run routine "):
        name = text[12:].strip()
        if name:
            return {"type": "open_routine", "payload": {"name": name},
                    "label": "routine " + name}
        return None
    if lower.startswith("notify "):
        message = text[7:].strip()
        if message:
            return {"type": "notify", "payload": {"message": message},
                    "label": "notify: " + message}
        return None
    if lower.startswith("note "):
        message = text[5:].strip()
        if message:
            return {"type": "notify", "payload": {"message": message},
                    "label": "notify: " + message}
        return None
    return None


SAFE_COMMANDS_HELP = (
    "I can do these safely: 'system status', 'open portfolio', "
    "'open jarvis', 'open https://...', 'routine <name>', "
    "'notify <message>', or 'stop listening' to mute me."
)
