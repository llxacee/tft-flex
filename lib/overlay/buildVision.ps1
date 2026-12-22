$ErrorActionPreference = 'Stop'
$overlayDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$libDir = Split-Path -Parent $overlayDir
$src = Join-Path $libDir 'TftVisionEngine.cs'
$outExe = Join-Path $libDir 'TftVisionEngine.exe'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path -LiteralPath $csc)) {
  throw "Khong tim thay csc.exe tai $csc"
}

& $csc /nologo /target:exe /platform:x64 /optimize+ /unsafe "/out:$outExe" `
  /r:System.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll $src

if ($LASTEXITCODE -ne 0) {
  throw "Bien dich TftVisionEngine.exe that bai (exit=$LASTEXITCODE)"
}

Get-Item -LiteralPath $outExe | Select-Object FullName, Length
