@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo 请先安装 Node.js 22 或 24，再双击本文件。
  pause
  popd
  exit /b 1
)
node.exe preview/server.mjs --open 2>preview-error.log
set "result=%errorlevel%"
if not "%result%"=="0" (
  type preview-error.log
  echo 请保留本目录里的 preview-error.log 文件。
  pause
)
popd
exit /b %result%
