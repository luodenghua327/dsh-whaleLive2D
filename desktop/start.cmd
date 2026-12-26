@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Downloading Electron desktop runtime ^(first run only, ~100 MB^)...
  node install-electron.mjs
  if errorlevel 1 exit /b 1
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo Electron runtime is not ready. Check your network and retry.
  exit /b 1
)
start "" "node_modules\electron\dist\electron.exe" "main.mjs"
