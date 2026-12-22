@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul || set "PATH=%PATH%;%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"
set "SHOP_PORT=8787"
set "url=http://127.0.0.1:8787"
where node.exe >nul 2>nul || (echo Node.js 24+ not found & pause & exit /b 1)
call :ready && goto open
start "Shop - keep running" /min node.exe shop.cjs
for /L %%i in (1,1,10) do (
  call :ready && goto open
  ping -n 2 127.0.0.1 >nul
)
echo Shop failed to start on port 8787.
pause
exit /b 1
:ready
curl.exe --noproxy "*" -fs --max-time 1 "%url%/health" -o NUL
exit /b %errorlevel%
:open
start "" "%url%/admin%~1"
