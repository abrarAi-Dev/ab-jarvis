@echo off
rem Start the Hey Jarvis listener. Pass --pair once, --simulate "text" to test.
setlocal
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Voice ears are not set up yet. Run setup-windows.bat first.
  pause
  exit /b 1
)
.venv\Scripts\python.exe listener.py %*
pause
