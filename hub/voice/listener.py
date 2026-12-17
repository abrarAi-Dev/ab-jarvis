#!/usr/bin/env python3
"""Hey Jarvis wake-word listener for AB's main PC (the voice ears).

Say "Hey Jarvis" into the Meta glasses / Bluetooth headset / any mic
selected as the system input. Wake detection (openWakeWord hey_jarvis)
runs fully offline on this PC. After the wake word, Jarvis answers
"Yes, AB?", records one command, transcribes it locally, and sends
only the parsed allowlisted command to the local hub agent API.

Privacy: no audio leaves this PC, ever. The log records events and
command labels, never audio. Recordings are deleted after use unless
config keepRecordings is true or no speech engine is set up.

Usage:
  python listener.py              listen for "Hey Jarvis"
  python listener.py --simulate "system status"   test without a mic
  python listener.py --simulate "open portfolio" --dry-run
  python listener.py --list-devices
  python listener.py --pair       pair with the hub PIN, save config

Mute: say "Jarvis stop listening" (press Enter here to resume),
set "enabled": false in config.json, or Ctrl+C to quit.
"""

import argparse
import json
import os
import platform
import subprocess
import sys
import threading
import time
import wave
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from commands import SAFE_COMMANDS_HELP, is_stop_phrase, parse_command
import hub_client
import stt

CONFIG_PATH = os.path.join(HERE, "config.json")
EXAMPLE_PATH = os.path.join(HERE, "config.example.json")
LOG_DIR = os.path.join(HERE, "logs")
RECORDINGS_DIR = os.path.join(HERE, "recordings")
SAMPLE_RATE = 16000
CHUNK = 1280  # 80 ms at 16 kHz, openWakeWord's expected frame


def load_config():
    path = CONFIG_PATH if os.path.isfile(CONFIG_PATH) else EXAMPLE_PATH
    with open(path, "r", encoding="utf-8") as fh:
        config = json.load(fh)
    # Relative model paths are relative to this folder, wherever the
    # listener was launched from.
    for key in ("voskModelPath", "whisperCppBinary", "whisperCppModelPath"):
        value = config.get(key, "")
        if value and not os.path.isabs(value):
            config[key] = os.path.join(HERE, value)
    return config


def save_config(config):
    with open(CONFIG_PATH, "w", encoding="utf-8") as fh:
        json.dump(config, fh, indent=2)
        fh.write("\n")


def log_event(message):
    line = "%s %s" % (datetime.now().isoformat(timespec="seconds"), message)
    print(line, flush=True)
    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        with open(os.path.join(LOG_DIR, "voice.log"), "a",
                  encoding="utf-8") as fh:
            fh.write(line + "\n")
    except OSError:
        pass


def speak(text, config):
    """Spoken reply through the glasses/headset, print as fallback."""
    print("Jarvis: " + text, flush=True)
    if not config.get("speakReplies", True):
        return
    system = platform.system()
    try:
        if system == "Darwin":
            subprocess.run(["say", text], timeout=30)
        elif system == "Windows":
            script = ("Add-Type -AssemblyName System.Speech; "
                      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                      "$s.Speak($args[0])")
            subprocess.run(
                ["powershell", "-NoProfile", "-Command", script, text],
                timeout=30)
        else:
            subprocess.run(["espeak-ng", text], timeout=30)
    except Exception:
        pass  # Printed line above is the honest fallback.


def handle_phrase(text, config, dry_run=False):
    """One heard/typed phrase -> hub command. Returns 'stop' to mute."""
    text = (text or "").strip()
    if not text:
        speak("I did not catch that.", config)
        return None
    log_event("heard: %r" % text)
    if is_stop_phrase(text):
        return "stop"
    parsed = parse_command(text)
    if not parsed:
        speak("Sorry AB, I cannot do that one yet. " + SAFE_COMMANDS_HELP,
              config)
        return None
    if dry_run:
        log_event("dry-run would send: %s" % json.dumps(parsed))
        speak("Dry run. I would send: " + parsed["label"] + ".", config)
        return None
    token = config.get("token", "")
    if not token:
        speak("I am not paired with the hub yet. Run the pairing step "
              "once: python listener.py --pair", config)
        return None
    try:
        command = hub_client.send_command(
            config.get("hubUrl", "http://127.0.0.1:8787"), token, parsed)
    except hub_client.HubError as err:
        log_event("hub error: %s" % err)
        speak("The hub did not answer. " + str(err)[:160], config)
        return None
    log_event("sent: %s -> %s" % (parsed["label"], command.get("status")))
    speak(hub_client.result_sentence(command), config)
    return None


def pair_flow(config):
    hub_url = config.get("hubUrl", "http://127.0.0.1:8787")
    entered = input("Hub address [%s]: " % hub_url).strip()
    if entered:
        hub_url = entered
    pin = input("6-digit PIN from the hub window: ").strip()
    result = hub_client.pair(hub_url, pin)
    config["hubUrl"] = hub_url
    config["token"] = result["token"]
    config["deviceId"] = result.get("deviceId", "")
    save_config(config)
    print("Paired as '%s'. Token saved in config.json (gitignored, "
          "never share it)." % result.get("deviceName", "voice ears"))


def record_command(config):
    """Record one utterance after the wake word. Returns WAV path."""
    import numpy as np
    import sounddevice as sd

    max_seconds = float(config.get("maxCommandSeconds", 8))
    silence_seconds = float(config.get("silenceSeconds", 1.2))
    frames = []
    silent_for = 0.0
    heard_voice = False
    started = time.time()
    with sd.InputStream(samplerate=SAMPLE_RATE, channels=1,
                        dtype="int16", blocksize=CHUNK) as stream:
        while time.time() - started < max_seconds:
            block, _ = stream.read(CHUNK)
            frames.append(block.copy())
            level = float(np.abs(block.astype(np.float32)).mean())
            if level > 350:  # rough voice energy gate
                heard_voice = True
                silent_for = 0.0
            elif heard_voice:
                silent_for += CHUNK / SAMPLE_RATE
                if silent_for >= silence_seconds:
                    break
    os.makedirs(RECORDINGS_DIR, exist_ok=True)
    path = os.path.join(
        RECORDINGS_DIR,
        "command-%s.wav" % datetime.now().strftime("%Y%m%d-%H%M%S"))
    audio = np.concatenate(frames) if frames else np.zeros((0, 1), "int16")
    with wave.open(path, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(SAMPLE_RATE)
        wav.writeframes(audio.tobytes())
    return path


def listen(config):
    if not config.get("enabled", True):
        print("MUTED: config.json has \"enabled\": false. "
              "Set it to true to listen.")
        return
    try:
        import numpy as np
        import sounddevice as sd
        from openwakeword.model import Model
    except ImportError as err:
        print("Missing package: %s" % err)
        print("Run the setup script first (setup-windows.bat or "
              "setup-mac.command), then the start script.")
        return
    threshold = float(config.get("wakeThreshold", 0.5))
    model = Model(wakeword_models=["hey_jarvis"],
                  inference_framework="onnx")
    token = config.get("token", "")
    if token:
        try:
            hub_client.heartbeat(
                config.get("hubUrl", "http://127.0.0.1:8787"), token)
        except hub_client.HubError as err:
            log_event("heartbeat failed (continuing): %s" % err)
    log_event("LISTENING for 'Hey Jarvis' on the default input device. "
              "Ctrl+C quits. Say 'Jarvis stop listening' to mute.")
    muted = {"on": False}

    def wait_for_enter():
        input()
        muted["on"] = False
        log_event("LISTENING again.")

    try:
        with sd.InputStream(samplerate=SAMPLE_RATE, channels=1,
                            dtype="int16", blocksize=CHUNK) as stream:
            while True:
                block, _ = stream.read(CHUNK)
                if muted["on"]:
                    continue
                scores = model.predict(block.flatten())
                score = float(scores.get("hey_jarvis", 0.0))
                if score < threshold:
                    continue
                log_event("wake word heard (score %.2f)" % score)
                speak(config.get("greeting", "Yes, AB?"), config)
                wav_path = record_command(config)
                text = stt.transcribe(wav_path, config)
                if text is None:
                    print("No local speech engine ready. Recording kept "
                          "at %s" % wav_path)
                    text = input("Type the command instead: ").strip()
                elif not config.get("keepRecordings", False):
                    try:
                        os.remove(wav_path)
                    except OSError:
                        pass
                if handle_phrase(text, config) == "stop":
                    muted["on"] = True
                    speak("Muted. Press Enter in this window when you "
                          "want me listening again.", config)
                    log_event("MUTED by voice. Press Enter to resume.")
                    threading.Thread(target=wait_for_enter,
                                     daemon=True).start()
                model.reset()
    except KeyboardInterrupt:
        log_event("Stopped by Ctrl+C. Jarvis ears off.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--simulate", metavar="TEXT",
                        help="parse and send one phrase without a mic")
    parser.add_argument("--dry-run", action="store_true",
                        help="with --simulate: print, do not send")
    parser.add_argument("--pair", action="store_true",
                        help="pair with the hub PIN and save the token")
    parser.add_argument("--list-devices", action="store_true",
                        help="list microphone input devices")
    args = parser.parse_args()
    config = load_config()
    if args.list_devices:
        import sounddevice as sd
        print(sd.query_devices())
        print("\nJarvis uses the system default input. Set the Meta "
              "glasses / headset as default input + output so replies "
              "land in your ears.")
        return
    if args.pair:
        pair_flow(config)
        return
    if args.simulate is not None:
        handle_phrase(args.simulate, config, dry_run=args.dry_run)
        return
    listen(config)


if __name__ == "__main__":
    main()
