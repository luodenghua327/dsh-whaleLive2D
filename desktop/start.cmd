@echo off
setlocal
cd /d "%~dp0"
node install-electron.mjs --run main.mjs %*
