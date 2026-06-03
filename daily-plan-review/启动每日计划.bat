@echo off
setlocal

cd /d "%~dp0"
set "APP_DIR=%~dp0"
set "LOG_FILE=%APP_DIR%startup.log"

where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Please install Node.js first.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo Failed to install dependencies. Check your network or npm config.
    pause
    exit /b 1
  )
)

node -e "fetch('http://localhost:3000/api/today').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>nul
if not errorlevel 1 (
  echo Server is already running. Opening browser...
  start "" "microsoft-edge:http://localhost:3000"
  pause
  exit /b 0
)

echo Starting Daily Plan Review...
echo Started at %date% %time% > "%LOG_FILE%"
start "Daily Plan Review Server" cmd /k "pushd ""%APP_DIR%"" && node server.js >> ""%LOG_FILE%"" 2>&1"

timeout /t 2 /nobreak >nul
start "" "microsoft-edge:http://localhost:3000"

echo Browser opened at http://localhost:3000
echo If it still fails, send me the startup.log file content.
pause
exit /b 0
