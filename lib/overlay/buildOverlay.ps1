$ErrorActionPreference = 'Stop'
$overlayDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$libDir = Split-Path -Parent $overlayDir
$depsDir = Join-Path $overlayDir 'deps'
$outExe = Join-Path $libDir 'TftOverlayHost.exe'
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path -LiteralPath $csc)) {
  throw "Khong tim thay csc.exe tai $csc"
}
$coreDll = Join-Path $depsDir 'Microsoft.Web.WebView2.Core.dll'
$winFormsDll = Join-Path $depsDir 'Microsoft.Web.WebView2.WinForms.dll'
if (-not (Test-Path -LiteralPath $coreDll) -or -not (Test-Path -LiteralPath $winFormsDll)) {
  throw "Thieu WebView2 DLL trong $depsDir"
}

$sources = @(
  (Join-Path $overlayDir 'GameWindowTracker.cs'),
  (Join-Path $overlayDir 'SseClient.cs'),
  (Join-Path $overlayDir 'TftOverlayCanvas.cs'),
  (Join-Path $overlayDir 'TftWidgetWindow.cs'),
  (Join-Path $overlayDir 'TftOverlayHost.cs')
)

& $csc /nologo /target:winexe /platform:x64 /optimize+ "/out:$outExe" `
  /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll `
  "/r:$coreDll" "/r:$winFormsDll" $sources

if ($LASTEXITCODE -ne 0) {
  throw "Bien dich TftOverlayHost.exe that bai (exit=$LASTEXITCODE)"
}

Get-Item -LiteralPath $outExe | Select-Object FullName, Length
