@echo off
chcp 65001 >nul
setlocal

echo ========================================================
echo    TFT FLEX - TAT / BAT LICH TU DONG CAP NHAT WINDOWS
echo ========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$taskName = 'TFT_FLEX_AutoUpdate';" ^
  "$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue;" ^
  "if (-not $task) { Write-Host 'Hien tai chua co lich tu dong cap nhat nao dang bat.' -ForegroundColor Yellow; exit 0 }" ^
  "if ($task.State -eq 'Disabled') {" ^
  "  Write-Host 'Lich tu dong cap nhat hien dang TAM TAT.' -ForegroundColor Yellow;" ^
  "  $ans = Read-Host 'Ban co muon BAT LAI lich chay 2 ngay/lan luc 10:00 sang khong? (Ghi Y de bat lai, Enter de giu nguyen tat)';" ^
  "  if ($ans -match '^[Yy]') {" ^
  "    Enable-ScheduledTask -TaskName $taskName | Out-Null;" ^
  "    Write-Host '[DA BAT LAI] Lich tu dong cap nhat 2 ngay/lan luc 10:00 sang da hoat dong tro lai!' -ForegroundColor Green;" ^
  "  } else {" ^
  "    Write-Host 'Giu nguyen trang thai TAM TAT.' -ForegroundColor Cyan;" ^
  "  }" ^
  "} else {" ^
  "  Disable-ScheduledTask -TaskName $taskName | Out-Null;" ^
  "  Write-Host '[DA TAT] Da tam tat lich tu dong cap nhat TFT FLEX tren Windows.' -ForegroundColor Green;" ^
  "  Write-Host 'Ban co the yen tam sua tinh nang lon ma khong lo app tu day ban moi.' -ForegroundColor Gray;" ^
  "  Write-Host '(Khi nao muon bat lai, chi can bam dup vao file nay them 1 lan nua!)' -ForegroundColor Gray;" ^
  "}"

echo.
pause
endlocal
