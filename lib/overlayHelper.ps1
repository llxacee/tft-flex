param(
  [string]$StateFile = ""
)

$ErrorActionPreference = "SilentlyContinue"
$exe = Join-Path $PSScriptRoot "TftHudHelper.exe"
if (Test-Path -LiteralPath $exe) {
  & $exe
}
