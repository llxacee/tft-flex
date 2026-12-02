@echo off
chcp 65001 >nul
setlocal
set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"

set "NODE_EXE="
if exist "%APP_DIR%\runtime\node.exe" set "NODE_EXE=%APP_DIR%\runtime\node.exe"
if not defined NODE_EXE (
  where node >nul 2>nul
  if %errorlevel%==0 (
    for /f "delims=" %%I in ('where node') do if not defined NODE_EXE set "NODE_EXE=%%I"
  )
)
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE if exist "C:\Program Files\nodejs\node.exe" set "NODE_EXE=C:\Program Files\nodejs\node.exe"

if not defined NODE_EXE (
  echo Khong tim thay moi truong chay ung dung. Vui long mo lai tro ly de tu dong cai dat.
  pause
  exit /b 1
)

powershell -NoProfile -Command ^
  "$url='http://127.0.0.1:3847/api/health'; " ^
  "$up=$false; try { $r=Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { $up=$true } } catch {}; " ^
  "if (-not $up) { " ^
  "  Start-Process -FilePath $env:NODE_EXE -ArgumentList 'server.js' -WorkingDirectory $env:APP_DIR -WindowStyle Hidden; " ^
  "  for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 300; try { $r=Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 1; if ($r.StatusCode -eq 200) { break } } catch {} } " ^
  "}"

set "EDGE_EXE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE_EXE%" set "EDGE_EXE=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_EXE%" set "CHROME_EXE=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_EXE%" set "CHROME_EXE=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"

if exist "%EDGE_EXE%" (
  start "" "%EDGE_EXE%" --app=http://127.0.0.1:3847
) else if exist "%CHROME_EXE%" (
  start "" "%CHROME_EXE%" --app=http://127.0.0.1:3847
) else (
  start "" "http://127.0.0.1:3847"
)
exit /b 0
