#!/bin/bash
# Start the AB Jarvis local hub on Linux: bash hub/start-linux.sh
cd "$(dirname "$0")/.." || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed yet. It is free."
  echo "Download the LTS version from https://nodejs.org , install it,"
  echo "then run this script again. No account, no payment."
  exit 1
fi
echo "Starting AB Jarvis local hub. Keep this window open while using it."
echo "Stop it anytime with Ctrl+C."
exec node hub/server.js "$@"
