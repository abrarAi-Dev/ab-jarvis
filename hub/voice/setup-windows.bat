@echo off
rem AB Jarvis voice ears setup (Windows). Free tools only.
rem Creates a local Python venv, installs the offline wake-word stack,
rem downloads the hey_jarvis model once, and offers local Vosk speech.
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (set "PY=py -3") else (
  where python >nul 2>nul
  if %errorlevel%==0 (set "PY=python") else (
    echo Python was not found. Install the free Python 3 from https://www.python.org
    echo Tick "Add python.exe to PATH" in the installer, then run this again.
    pause
    exit /b 1
  )
)

echo Creating local venv...
%PY% -m venv .venv
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
echo Downloading the hey_jarvis wake model once...
python -c "import openwakeword.utils; openwakeword.utils.download_models()"

set /p WANTVOSK=Install free local speech-to-text (Vosk, recommended)? [Y/n]
if /i not "%WANTVOSK%"=="n" (
  python -m pip install -r requirements-optional.txt
  python get-vosk-model.py
)

if not exist config.json copy config.example.json config.json >nul
echo.
echo Setup done. Next steps:
echo   1. Start the hub (hub\start-windows.bat) and note the PIN.
echo   2. Run: start-windows.bat --pair   and type the PIN once.
echo   3. Set your Meta glasses / headset as default mic + speakers.
echo   4. Run start-windows.bat and say: Hey Jarvis
pause
