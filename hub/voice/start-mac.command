#!/bin/bash
# Start the Hey Jarvis listener. Pass --pair once, --simulate "text" to test.
set -e
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Voice ears are not set up yet. Run setup-mac.command first."
  read -r -p "Press Enter to close."
  exit 1
fi
.venv/bin/python listener.py "$@"
