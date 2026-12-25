$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$projectDir = (Resolve-Path '.').Path
$releaseDir = Join-Path $projectDir 'release'
New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
$fullZipOut = Join-Path $releaseDir 'TFT_FLEX_Full.zip'
$patchZipOut = Join-Path $releaseDir 'TFT_FLEX_Patch.zip'

$runId = [Guid]::NewGuid().ToString('N').Substring(0, 8)
$stageFullBase = Join-Path ([System.IO.Path]::GetTempPath()) ("tft_flex_full_" + $runId)
$stageFullRoot = Join-Path $stageFullBase 'TFT FLEX'
$stagePatchRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("tft_flex_patch_" + $runId)

$nodeSrc = Join-Path $projectDir 'runtime\node.exe'
if (-not (Test-Path -LiteralPath $nodeSrc)) {
  $nodeSrc = Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'
}
if (-not (Test-Path -LiteralPath $nodeSrc)) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $nodeSrc = $cmd.Source }
}
if (-not (Test-Path -LiteralPath $nodeSrc)) {
  throw 'Khong tim thay runtime node.exe de dong goi ban Full.'
}

function Copy-AppCoreFiles {
  param([string]$DestRoot)
  New-Item -ItemType Directory -Force -Path $DestRoot | Out-Null

  foreach ($f in @('server.js', 'version.json', 'TFT FLEX.exe', 'MO_APP.bat', 'MO_APP_TRONG_GAME.bat')) {
    $src = Join-Path $projectDir $f
    if (Test-Path -LiteralPath $src) {
      Copy-Item -LiteralPath $src -Destination (Join-Path $DestRoot $f) -Force
    }
  }

  Copy-Item -LiteralPath (Join-Path $projectDir 'public') -Destination (Join-Path $DestRoot 'public') -Recurse -Force
  Copy-Item -LiteralPath (Join-Path $projectDir 'lib') -Destination (Join-Path $DestRoot 'lib') -Recurse -Force

  # Remove local packaging & auto-release scripts and dev-only files from release packages
  foreach ($excluded in @('buildReleaseZips.ps1', 'overlay\buildOverlay.ps1', 'overlay\buildVision.ps1')) {
    $p = Join-Path $DestRoot ("lib\" + $excluded)
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force }
  }
  $overlayDirDest = Join-Path $DestRoot 'lib\overlay'
  if (Test-Path -LiteralPath $overlayDirDest) {
    Get-ChildItem -LiteralPath $overlayDirDest -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in @('.pdb', '.xml') } | Remove-Item -Force
    foreach ($dropDir in @('runtimes\win-x86','runtimes\win-arm64')) {
      $dp = Join-Path $overlayDirDest ("deps\" + $dropDir)
      if (Test-Path -LiteralPath $dp) { Remove-Item -LiteralPath $dp -Recurse -Force }
    }
    $wpfDll = Join-Path $overlayDirDest 'deps\Microsoft.Web.WebView2.Wpf.dll'
    if (Test-Path -LiteralPath $wpfDll) { Remove-Item -LiteralPath $wpfDll -Force }
  }
}

function Assert-ZipClean {
  param(
    [string]$ZipPath,
    [string[]]$ForbiddenPatterns
  )
  $archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    $entries = @($archive.Entries | ForEach-Object { ($_.FullName -replace '\\', '/') })
    $leaks = @()
    foreach ($pat in $ForbiddenPatterns) {
      if ($pat.StartsWith('^')) {
        $rx = $pat
        $hits = @($entries | Where-Object { $_ -match $rx })
      } else {
        $hits = @($entries | Where-Object { $_ -like "*$pat*" })
      }
      if ($hits.Count -gt 0) { $leaks += $hits }
    }
    if ($leaks.Count -gt 0) {
      throw ("Phat hien tep cam trong " + (Split-Path $ZipPath -Leaf) + ": " + ($leaks -join ', '))
    }

    # Check text files for accidental API key leaks
    foreach ($entry in $archive.Entries) {
      if ($entry.FullName -match '\.(js|json|html|css|txt|bat|ps1|cs)$' -and $entry.Length -gt 0 -and $entry.Length -lt 2MB) {
        $stream = $entry.Open()
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
        $content = $reader.ReadToEnd()
        $reader.Dispose()
        $stream.Dispose()
        if ($content -match 'AIza[0-9A-Za-z\-_]{20,}' -or $content -match 'RGAPI-[0-9a-fA-F\-]{20,}') {
          throw ("Phat hien API Key trong tep " + $entry.FullName + " cua " + (Split-Path $ZipPath -Leaf))
        }
      }
    }
    return $entries
  } finally {
    $archive.Dispose()
  }
}

try {
  # 1. Build TFT_FLEX_Full.zip (Full first-time package with runtime/node.exe)
  Copy-AppCoreFiles -DestRoot $stageFullRoot
  New-Item -ItemType Directory -Force -Path (Join-Path $stageFullRoot 'runtime') | Out-Null
  Copy-Item -LiteralPath $nodeSrc -Destination (Join-Path $stageFullRoot 'runtime\node.exe') -Force

  $readme = @(
    '=== TFT RACE - TRO LY CHIEN THUAT & OVERLAY DTCL ==='
    ''
    '1. CACH MO UNG DUNG LAN DAU:'
    '   - Giai nen toan bo thu muc nay ra mot cho tren may tinh Windows (vi du: ngoai Desktop).'
    '   - Bam dup vao "TFT FLEX" (hoac "MO_APP.bat") de mo ung dung ngay, khong can cai dat them gi.'
    '   - Luu y: Lan dau mo app tren Windows, neu hien bang xanh bao ve (Windows Defender), hay bam "More info" -> "Run anyway".'
    ''
    '2. LIVE OVERLAY & MINI HUD PHIM F8:'
    '   - Muon mo Live Overlay & Cua So Noi trong game (nhan F8 de an/hien nhanh): mo file "MO_APP_TRONG_GAME.bat" hoac bam nut "Trong game (F8)" ben trong app.'
    '   - Che do man hinh TFT khuyen dung: Khong Vien (Borderless) hoac Cua So (Windowed).'
    ''
    '3. DU LIEU CA NHAN AN TOAN & TU DONG CAP NHAT:'
    '   - Toan bo giao an ca nhan, Watchlist va cai dat cua ban duoc luu rieng tai %APPDATA%\TFT-FLEX\data.'
    '   - Tab Thach Dau su dung du lieu cong khai tu dong cap nhat hang ngay, khong can Riot API Key.'
    '   - Khi co phien ban moi, app se tu thong bao va tai goi cap nhat sieu nhe (duoi 2 MB), giu nguyen 100% du lieu ca nhan.'
  ) -join "`r`n"
  [System.IO.File]::WriteAllText((Join-Path $stageFullRoot 'HUONG_DAN_NHANH.txt'), $readme, (New-Object System.Text.UTF8Encoding($false)))

  if (Test-Path -LiteralPath $fullZipOut) { Remove-Item -LiteralPath $fullZipOut -Force }
  [System.IO.Compression.ZipFile]::CreateFromDirectory($stageFullBase, $fullZipOut, [System.IO.Compression.CompressionLevel]::Optimal, $false)

  $fullForbidden = @('secrets.json', 'user_matches.json', 'user_settings.json', 'user_tiers.json', 'user_mistakes.json', 'user_comps.json', 'screenshots/', 'hud_state.json', '.git/', '.vercel/', '.wrangler/')
  $fullEntries = Assert-ZipClean -ZipPath $fullZipOut -ForbiddenPatterns $fullForbidden

  # 2. Build TFT_FLEX_Patch.zip (Lightweight patch package - NO runtime/, NO data/, NO API keys, < 2 MB)
  Copy-AppCoreFiles -DestRoot $stagePatchRoot

  if (Test-Path -LiteralPath $patchZipOut) { Remove-Item -LiteralPath $patchZipOut -Force }
  [System.IO.Compression.ZipFile]::CreateFromDirectory($stagePatchRoot, $patchZipOut, [System.IO.Compression.CompressionLevel]::Optimal, $false)

  $patchForbidden = @('^runtime/', 'node.exe', '^data/', 'secrets.json', 'user_matches.json', 'user_settings.json', 'user_tiers.json', 'user_mistakes.json', 'user_comps.json', 'screenshots/', 'hud_state.json', '.git/', '.vercel/', '.wrangler/')
  $patchEntries = Assert-ZipClean -ZipPath $patchZipOut -ForbiddenPatterns $patchForbidden

  $fullSizeMb = [Math]::Round((Get-Item -LiteralPath $fullZipOut).Length / 1MB, 2)
  $patchSizeBytes = (Get-Item -LiteralPath $patchZipOut).Length
  $patchSizeMb = [Math]::Round($patchSizeBytes / 1MB, 2)
  $patchSizeKb = [Math]::Round($patchSizeBytes / 1KB, 1)

  if ($patchSizeBytes -ge (2 * 1024 * 1024)) {
    throw ("Goi cap nhat nhe TFT_FLEX_Patch.zip vuot qua 2 MB (" + $patchSizeMb + " MB)!")
  }

  [pscustomobject]@{
    ok = $true
    fullZip = [pscustomobject]@{
      path = $fullZipOut
      sizeMB = $fullSizeMb
      totalFiles = $fullEntries.Count
      hasNodeRuntime = ($fullEntries -contains 'TFT FLEX/runtime/node.exe')
      hasExe = ($fullEntries -contains 'TFT FLEX/TFT FLEX.exe')
    }
    patchZip = [pscustomobject]@{
      path = $patchZipOut
      sizeKB = $patchSizeKb
      sizeMB = $patchSizeMb
      under2MB = ($patchSizeBytes -lt (2 * 1024 * 1024))
      totalFiles = $patchEntries.Count
      hasNodeRuntime = (($patchEntries | Where-Object { $_ -like '*node.exe*' }).Count -gt 0)
      hasData = (($patchEntries | Where-Object { $_ -like '*data/*' -and $_ -notlike '*fallback-data/*' }).Count -gt 0)
    }
  } | ConvertTo-Json -Depth 5
} finally {
  if (Test-Path -LiteralPath $stageFullBase) {
    Remove-Item -LiteralPath $stageFullBase -Recurse -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $stagePatchRoot) {
    Remove-Item -LiteralPath $stagePatchRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
