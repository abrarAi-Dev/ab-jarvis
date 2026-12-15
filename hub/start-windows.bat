@echo off
rem Double-click this file on Windows to start the AB Jarvis local hub.
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed yet. It is free.
  echo Download the LTS version from https://nodejs.org , install it,
  echo then double-click this file again. No account, no payment.
  pause
  exit /b 1
)
echo Starting AB Jarvis local hub. Keep this window open while using it.
echo If Windows Firewall asks, allow Node.js on Private networks only.
echo Stop it anytime with Ctrl+C.
node hub\server.js %*
pause
