"""Local speech-to-text for the Jarvis voice ears. Pluggable, honest.

Engines (all free, all on the main PC, audio never leaves it):
- "vosk": Vosk small English model (pip package `vosk` + a model folder
  downloaded once by get-vosk-model.py). Recommended first setup.
- "whispercpp": a whisper.cpp binary + ggml model AB places locally.
- "none": no transcription. The recording is saved and AB types the
  command in the terminal instead. Nothing is faked.

transcribe() returns the text, or None when no engine is ready; the
caller then falls back to manual typing.
"""

import json
import os
import subprocess
import wave


def _vosk_transcribe(wav_path, model_path):
    try:
        from vosk import KaldiRecognizer, Model, SetLogLevel
    except ImportError:
        print("[stt] Vosk is not installed. Run the setup script again "
              "and accept the optional Vosk install, or set stt to none.")
        return None
    if not model_path or not os.path.isdir(model_path):
        print("[stt] Vosk model folder not found: %r" % model_path)
        print("[stt] Download it once with: python get-vosk-model.py")
        return None
    SetLogLevel(-1)
    model = Model(model_path)
    recognizer = KaldiRecognizer(model, 16000)
    parts = []
    with wave.open(wav_path, "rb") as wav:
        while True:
            frames = wav.readframes(4000)
            if not frames:
                break
            if recognizer.AcceptWaveform(frames):
                parts.append(json.loads(recognizer.Result()).get("text", ""))
    parts.append(json.loads(recognizer.FinalResult()).get("text", ""))
    return " ".join(p for p in parts if p).strip()


def _whispercpp_transcribe(wav_path, binary, model_path):
    if not binary or not os.path.isfile(binary):
        print("[stt] whisper.cpp binary not found: %r" % binary)
        return None
    if not model_path or not os.path.isfile(model_path):
        print("[stt] whisper.cpp model not found: %r" % model_path)
        return None
    # Argument array, no shell. -nt: no timestamps, plain text out.
    proc = subprocess.run(
        [binary, "-m", model_path, "-f", wav_path, "-nt", "-l", "en"],
        capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        print("[stt] whisper.cpp failed: " + (proc.stderr or "")[:300])
        return None
    return " ".join(proc.stdout.split()).strip()


def transcribe(wav_path, config):
    """Transcribe a 16 kHz mono WAV locally. Text or None."""
    engine = str(config.get("stt", "none")).lower()
    if engine == "vosk":
        return _vosk_transcribe(wav_path, config.get("voskModelPath", ""))
    if engine in ("whispercpp", "whisper.cpp", "whisper"):
        return _whispercpp_transcribe(
            wav_path,
            config.get("whisperCppBinary", ""),
            config.get("whisperCppModelPath", ""))
    return None
