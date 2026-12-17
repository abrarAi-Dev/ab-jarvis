#!/usr/bin/env python3
"""Download the free Vosk small English model once (~40 MB).

This is the only network step for speech-to-text, and it happens only
when AB runs this script. After that, transcription is fully local.
Model: vosk-model-small-en-us-0.15 from alphacephei.com (Apache-2.0).
"""

import os
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip"
MODELS_DIR = os.path.join(HERE, "models")
TARGET = os.path.join(MODELS_DIR, "vosk-model-small-en-us-0.15")


def main():
    if os.path.isdir(TARGET):
        print("Already downloaded: " + TARGET)
        return
    os.makedirs(MODELS_DIR, exist_ok=True)
    zip_path = os.path.join(MODELS_DIR, "vosk-model-small-en-us-0.15.zip")
    print("Downloading %s ..." % URL)
    urllib.request.urlretrieve(URL, zip_path)
    print("Unzipping ...")
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(MODELS_DIR)
    os.remove(zip_path)
    if os.path.isdir(TARGET):
        print("Done. Model at " + TARGET)
        print("config.json already points voskModelPath there by default.")
    else:
        print("Download finished but the model folder was not found. "
              "Check " + MODELS_DIR)
        sys.exit(1)


if __name__ == "__main__":
    main()
