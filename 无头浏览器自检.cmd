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
echo 正在检查东京样本和三种界面。若没有可用浏览器，首次自检需联网下载。
node.exe preview/verify.mjs >browser-check.log 2>&1
set "result=%errorlevel%"
type browser-check.log
echo.
echo 记录保存在同目录的 browser-check.log 文件中。
pause
popd
exit /b %result%
