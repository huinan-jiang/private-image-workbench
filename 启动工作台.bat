@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or newer is required. Install Node.js first.
  pause
  exit /b 1
)
if not exist "node_modules\sharp\package.json" (
  call npm install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
  call npm install-scripts approve sharp
  call npm rebuild sharp
  if errorlevel 1 (
    echo Sharp dependency setup failed.
    pause
    exit /b 1
  )
)
set OPEN_BROWSER=1
echo.
if exist ".env" (
  echo 已检测到 .env 配置文件。
) else (
  echo 未检测到 .env，将以离线模式启动。
)
node server.js
pause
