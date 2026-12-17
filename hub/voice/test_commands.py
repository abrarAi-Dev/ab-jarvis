#!/usr/bin/env python3
"""Parser checks for the voice ears. Run: python test_commands.py"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commands import is_stop_phrase, parse_command

CASES = [
    ("system status", "system_status"),
    ("Status", "system_status"),
    ("main pc status", "system_status"),
    ("open portfolio", "open_url"),
    ("open my portfolio", "open_url"),
    ("open jarvis", "open_url"),
    ("open https://example.com/page", "open_url"),
    ("routine morning-start", "open_routine"),
    ("run routine say-hello", "open_routine"),
    ("notify buy milk", "notify"),
    ("note call mom", "notify"),
    ("hey jarvis system status", "system_status"),
    # Must stay unparsed: never sent to the hub.
    ("delete all my files", None),
    ("open http://example.com", None),
    ("run rm -rf /", None),
    ("send an email to my boss", None),
    ("", None),
    ("routine", None),
    ("notify", None),
]


def main():
    failures = 0
    for phrase, expected in CASES:
        parsed = parse_command(phrase)
        got = parsed["type"] if parsed else None
        ok = got == expected
        failures += 0 if ok else 1
        print("%s %-34r -> %s (expected %s)"
              % ("PASS" if ok else "FAIL", phrase, got, expected))
    for phrase, expected in [("jarvis stop listening", True),
                             ("stop listening", True),
                             ("mute", True),
                             ("system status", False)]:
        got = is_stop_phrase(phrase)
        ok = got == expected
        failures += 0 if ok else 1
        print("%s stop? %-24r -> %s (expected %s)"
              % ("PASS" if ok else "FAIL", phrase, got, expected))
    print("\n%d failure(s)" % failures)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
