#!/bin/bash
# Start the Hey Jarvis listener. Pass --pair once, --simulate "text" to test.
set -e
cd "$(dirname "$0")"
[ -x .venv/bin/python ] || { echo "Run setup-linux.sh first."; exit 1; }
.venv/bin/python listener.py "$@"
