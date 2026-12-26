@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo 正在安装 Electron 桌面组件（仅首次需要）...
  call npm install --no-fund --no-audit
  if errorlevel 1 exit /b 1
  if not exist "node_modules\electron\dist\electron.exe" node node_modules\electron\install.js
  if not exist "node_modules\electron\dist\electron.exe" (
    echo Electron 可执行文件未就绪，请检查网络后重试。
    exit /b 1
  )
)
start "" "node_modules\electron\dist\electron.exe" "main.mjs"