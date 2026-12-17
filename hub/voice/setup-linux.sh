#!/bin/bash
# AB Jarvis voice ears setup (Linux). Free tools only.
set -e
cd "$(dirname "$0")"
command -v python3 >/dev/null 2>&1 || { echo "Install free Python 3 first."; exit 1; }
python3 -m venv .venv
# shellcheck disable=SC1091
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -c "import openwakeword.utils; openwakeword.utils.download_models()"
read -r -p "Install free local speech-to-text (Vosk, recommended)? [Y/n] " WANTVOSK
if [ "$WANTVOSK" != "n" ] && [ "$WANTVOSK" != "N" ]; then
  python -m pip install -r requirements-optional.txt
  python get-vosk-model.py
fi
[ -f config.json ] || cp config.example.json config.json
echo "Setup done. Pair once: ./start-linux.sh --pair, then ./start-linux.sh"
