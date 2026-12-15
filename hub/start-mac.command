#!/bin/bash
# Double-click this file on macOS to start the AB Jarvis local hub.
cd "$(dirname "$0")/.." || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed yet. It is free."
  echo "Download the LTS version from https://nodejs.org , install it,"
  echo "then double-click this file again. No account, no payment."
  read -r -p "Press Enter to close."
  exit 1
fi
echo "Starting AB Jarvis local hub. Keep this window open while using it."
echo "Stop it anytime with Ctrl+C."
node hub/server.js "$@"
