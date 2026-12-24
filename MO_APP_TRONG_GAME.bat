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

if exist "%APP_DIR%\lib\TftOverlayHost.exe" (
  "%APP_DIR%\lib\TftOverlayHost.exe" --check >nul 2>nul
  if %errorlevel%==0 (
    start "" "%APP_DIR%\lib\TftOverlayHost.exe" --show-hud
    if exist "%APP_DIR%\lib\TftVisionEngine.exe" start "" "%APP_DIR%\lib\TftVisionEngine.exe"
    exit /b 0
  )
)

set "HUD_URL=http://127.0.0.1:3847/?hud=1"
set "HUD_PROFILE=%LOCALAPPDATA%\TFT_Tryhard_HUD_Profile"
set "EDGE_EXE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE_EXE%" set "EDGE_EXE=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
set "CHROME_EXE=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_EXE%" set "CHROME_EXE=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_EXE%" set "CHROME_EXE=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"

set "REUSED_HUD=0"
if exist "%APP_DIR%\lib\TftHudHelper.exe" (
  "%APP_DIR%\lib\TftHudHelper.exe" --show-existing >nul 2>nul
  if %errorlevel%==0 set "REUSED_HUD=1"
)

if "%REUSED_HUD%"=="0" (
  if exist "%EDGE_EXE%" (
    start "" "%EDGE_EXE%" --app=%HUD_URL% --user-data-dir="%HUD_PROFILE%" --window-size=1080,640
  ) else if exist "%CHROME_EXE%" (
    start "" "%CHROME_EXE%" --app=%HUD_URL% --user-data-dir="%HUD_PROFILE%" --window-size=1080,640
  ) else (
    start "" "%HUD_URL%"
  )
)

if exist "%APP_DIR%\lib\TftHudHelper.exe" (
  start "" "%APP_DIR%\lib\TftHudHelper.exe"
) else (
  start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%APP_DIR%\lib\overlayHelper.ps1" -StateFile "%APPDATA%\TFT-FLEX\data\hud_state.json"
)
exit /b 0
