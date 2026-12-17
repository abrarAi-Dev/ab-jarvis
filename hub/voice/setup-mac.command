#!/bin/bash
# AB Jarvis voice ears setup (macOS). Free tools only.
# Creates a local Python venv, installs the offline wake-word stack,
# downloads the hey_jarvis model once, and offers local Vosk speech.
set -e
cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 was not found. Install the free Python 3 from https://www.python.org"
  echo "then run this setup again."
  read -r -p "Press Enter to close."
  exit 1
fi

echo "Creating local venv..."
python3 -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
echo "Downloading the hey_jarvis wake model once..."
python -c "import openwakeword.utils; openwakeword.utils.download_models()"

read -r -p "Install free local speech-to-text (Vosk, recommended)? [Y/n] " WANTVOSK
if [ "$WANTVOSK" != "n" ] && [ "$WANTVOSK" != "N" ]; then
  python -m pip install -r requirements-optional.txt
  python get-vosk-model.py
fi

[ -f config.json ] || cp config.example.json config.json
echo
echo "Setup done. Next steps:"
echo "  1. Start the hub (hub/start-mac.command) and note the PIN."
echo "  2. Run: ./start-mac.command --pair   and type the PIN once."
echo "  3. Set your Meta glasses / headset as default mic + speakers."
echo "  4. Run ./start-mac.command and say: Hey Jarvis"
echo "macOS will ask for microphone permission for Terminal the first time."
read -r -p "Press Enter to close."
