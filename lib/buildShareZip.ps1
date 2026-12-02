$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$projectDir = (Resolve-Path '.').Path
$zipOut = Join-Path $projectDir 'TFT_FLEX_ChiaSe.zip'
$stageBase = Join-Path ([System.IO.Path]::GetTempPath()) ("tft_flex_share_" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$stageRoot = Join-Path $stageBase 'TFT FLEX'

$nodeSrc = Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'
if (-not (Test-Path -LiteralPath $nodeSrc)) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { $nodeSrc = $cmd.Source }
}
if (-not (Test-Path -LiteralPath $nodeSrc)) {
  throw 'Không tìm thấy runtime node.exe để đóng gói kèm.'
}

try {
  New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $stageRoot 'runtime') | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $stageRoot 'data\cdragon') | Out-Null

  foreach ($f in @('server.js', 'TFT FLEX.exe', 'MO_APP.bat', 'MO_APP_TRONG_GAME.bat')) {
    Copy-Item -LiteralPath (Join-Path $projectDir $f) -Destination (Join-Path $stageRoot $f) -Force
  }
  Copy-Item -LiteralPath (Join-Path $projectDir 'public') -Destination (Join-Path $stageRoot 'public') -Recurse -Force
  Copy-Item -LiteralPath (Join-Path $projectDir 'lib') -Destination (Join-Path $stageRoot 'lib') -Recurse -Force
  $builderInStage = Join-Path $stageRoot 'lib\buildShareZip.ps1'
  if (Test-Path -LiteralPath $builderInStage) { Remove-Item -LiteralPath $builderInStage -Force }

  Copy-Item -LiteralPath $nodeSrc -Destination (Join-Path $stageRoot 'runtime\node.exe') -Force

  $gitKeep = Join-Path $stageRoot 'data\.gitkeep'
  Set-Content -LiteralPath $gitKeep -Value '' -Encoding UTF8

  $parsedGd = Join-Path $projectDir 'data\cdragon\parsed_game_data.json'
  if (Test-Path -LiteralPath $parsedGd) {
    Copy-Item -LiteralPath $parsedGd -Destination (Join-Path $stageRoot 'data\cdragon\parsed_game_data.json') -Force
  }

  $itemStats = Join-Path $projectDir 'data\cdragon\item_stats.json'
  if (Test-Path -LiteralPath $itemStats) {
    Copy-Item -LiteralPath $itemStats -Destination (Join-Path $stageRoot 'data\cdragon\item_stats.json') -Force
  }

  $unitStats = Join-Path $projectDir 'data\cdragon\unit_stats.json'
  if (Test-Path -LiteralPath $unitStats) {
    Copy-Item -LiteralPath $unitStats -Destination (Join-Path $stageRoot 'data\cdragon\unit_stats.json') -Force
  }

  $patchRep = Join-Path $projectDir 'data\cdragon\patch_report.json'
  if (Test-Path -LiteralPath $patchRep) {
    $prObj = Get-Content -LiteralPath $patchRep -Raw -Encoding UTF8 | ConvertFrom-Json
    $prObj.aiSummary = $null
    $prObj.aiUpdatedAt = $null
    $prJson = $prObj | ConvertTo-Json -Depth 20
    [System.IO.File]::WriteAllText((Join-Path $stageRoot 'data\cdragon\patch_report.json'), $prJson, (New-Object System.Text.UTF8Encoding($false)))
  }

  $compsFile = Join-Path $projectDir 'data\user_comps.json'
  if (Test-Path -LiteralPath $compsFile) {
    $allComps = Get-Content -LiteralPath $compsFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $metaOnly = @($allComps | Where-Object { $_.isMetaSynced -eq $true })
    if ($metaOnly.Count -gt 0) {
      $compsJson = $metaOnly | ConvertTo-Json -Depth 20
      [System.IO.File]::WriteAllText((Join-Path $stageRoot 'data\user_comps.json'), $compsJson, (New-Object System.Text.UTF8Encoding($false)))
    }
  }

  $readme = @(
    '=== TFT FLEX - SO TAY CHIEN THUAT & MO BANG DTCL ==='
    ''
    '1. CACH MO UNG DUNG:'
    '   - Giai nen toan bo thu muc nay ra mot cho tren may tinh Windows (vi du: ngoai Desktop).'
    '   - Bam dup vao "TFT FLEX" (hoac "MO_APP.bat") de mo ung dung ngay, khong can cai dat them gi.'
    '   - Co the bam chuot phai vao "TFT FLEX" -> Pin to taskbar de ghim xuong thanh duoi man hinh.'
    ''
    '2. DUNG TRONG GAME & DIEN THOAI:'
    '   - Muon mo Cua So Noi trong game (nhan F8 de an/hien nhanh): mo file "MO_APP_TRONG_GAME.bat".'
    '   - Muon xem tren dien thoai / iPad chung Wi-Fi: bam nut "Dung trong game" ben trong ung dung va quet ma QR.'
    ''
    '3. TUY CHON NANG CAO:'
    '   - Tab "Chong Ngu": Co the gan Riot ID + ma ket noi Riot cua rieng ban de tu keo lich su tran.'
    '   - Muc "Cai dat": Dan khoa AI Gemini cua rieng ban neu muon dung AI Coach mo bang & doc ban cap nhat.'
    '   - Toan bo du lieu ca nhan cua ban duoc luu gon trong thu muc "data" ngay ben trong thu muc ung dung.'
  ) -join "`r`n"
  [System.IO.File]::WriteAllText((Join-Path $stageRoot 'HUONG_DAN_NHANH.txt'), $readme, (New-Object System.Text.UTF8Encoding($false)))

  if (Test-Path -LiteralPath $zipOut) { Remove-Item -LiteralPath $zipOut -Force }
  [System.IO.Compression.ZipFile]::CreateFromDirectory($stageBase, $zipOut, [System.IO.Compression.CompressionLevel]::Optimal, $false)

  # Strict privacy & integrity inspection
  $archive = [System.IO.Compression.ZipFile]::OpenRead($zipOut)
  $entries = @($archive.Entries | ForEach-Object { ($_.FullName -replace '\\', '/') })
  $archive.Dispose()

  $forbidden = @('secrets.json', 'user_matches.json', 'user_settings.json', 'user_tiers.json', 'user_mistakes.json', 'screenshots/', 'hud_state.json', '.git/')
  $leaks = @()
  foreach ($pat in $forbidden) {
    $hits = @($entries | Where-Object { $_ -like "*$pat*" })
    if ($hits.Count -gt 0) { $leaks += $hits }
  }
  if ($leaks.Count -gt 0) {
    throw ("Phat hien tep rieng tu trong file nen: " + ($leaks -join ', '))
  }

  $sizeMb = [Math]::Round((Get-Item -LiteralPath $zipOut).Length / 1MB, 2)
  [pscustomobject]@{
    ok = $true
    zipPath = $zipOut
    sizeMB = $sizeMb
    totalFiles = $entries.Count
    hasExe = ($entries -contains 'TFT FLEX/TFT FLEX.exe')
    hasNodeRuntime = ($entries -contains 'TFT FLEX/runtime/node.exe')
    hasGameData = ($entries -contains 'TFT FLEX/data/cdragon/parsed_game_data.json')
    hasComps = ($entries -contains 'TFT FLEX/data/user_comps.json')
    privacyLeaks = 0
  } | ConvertTo-Json
} finally {
  if (Test-Path -LiteralPath $stageBase) {
    Remove-Item -LiteralPath $stageBase -Recurse -Force -ErrorAction SilentlyContinue
  }
}
