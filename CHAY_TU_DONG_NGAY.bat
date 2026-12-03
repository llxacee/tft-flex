@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ========================================================
echo    TFT FLEX - CHAY TU DONG CAP NHAT & PHAT HANH NGAY
echo ========================================================
echo.
echo Dang kiem tra du lieu game moi, chay kiem tra an toan
echo va chi phat hanh neu that su co thay doi moi...
echo (Ban vui long cho khoang 15-40 giay)
echo.

set "NODE_EXE=%~dp0runtime\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"

"%NODE_EXE%" "%~dp0lib\autoRelease.js"
set "EXIT_CODE=%ERRORLEVEL%"

echo.
echo ========================================================
if "%EXIT_CODE%"=="0" (
  echo [XONG] Da hoan tat luot kiem tra / tu cap nhat!
) else (
  echo [DA HUY] Luot cap nhat gap van de va da duoc dung an toan.
)
echo Xem chi tiet tai file: lich-su-tu-cap-nhat.txt
echo ========================================================
echo.
pause
endlocal
