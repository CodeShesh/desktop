<#
.SYNOPSIS
  Builds the Code Shesh PORTABLE ZIP distribution artifact.

.DESCRIPTION
  Packages the already-built release executable together with an empty
  `portable` marker file (which forces the app to keep its vault beside the
  exe, as src-tauri/src/paths.rs explains) and a short bilingual README.txt into
  CodeShesh-portable-<version>.zip.

  scripts/release.ps1 runs it on every desktop release, and the portable
  self-update in src-tauri/src/selfupdate.rs depends on the layout it builds.
  It is re-runnable: it stages into a fresh temp folder each time and
  overwrites the output zip.

  Run AFTER `tauri build` has produced target/release/shesh_desktop.exe.

.PARAMETER OutDir
  Directory to write the zip into. Defaults to the bundle folder next to the
  NSIS installer (src-tauri/target/release/bundle).

.EXAMPLE
  pwsh -File scripts/package-portable.ps1
#>
[CmdletBinding()]
param(
  [string]$OutDir
)

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DesktopDir = Split-Path -Parent $ScriptDir
$SrcTauri = Join-Path $DesktopDir 'src-tauri'
$Exe = Join-Path $SrcTauri 'target\release\shesh_desktop.exe'
$ConfPath = Join-Path $SrcTauri 'tauri.conf.json'

if (-not (Test-Path $Exe)) {
  throw "Release exe not found at '$Exe'. Run `tauri build` first."
}

$conf = Get-Content $ConfPath -Raw | ConvertFrom-Json
$version = $conf.version
if ([string]::IsNullOrWhiteSpace($version)) { $version = '0.0.0' }

if (-not $OutDir) { $OutDir = Join-Path $SrcTauri 'target\release\bundle' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$zipName = "CodeShesh-portable-$version.zip"
$zipPath = Join-Path $OutDir $zipName

$stage = Join-Path ([System.IO.Path]::GetTempPath()) ("codeshesh-portable-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $stage | Out-Null

try {
  Copy-Item $Exe (Join-Path $stage 'shesh_desktop.exe') -Force

  New-Item -ItemType File -Path (Join-Path $stage 'portable') -Force | Out-Null

  $readme = @"
Code Shesh: גרסה ניידת / Portable edition
=========================================

עברית
-----
זוהי הגרסה הניידת של Code Shesh. אין צורך בהתקנה.

הפעלה:
  1. חלצו את כל הקבצים לתיקייה כלשהי, למשל לכונן USB.
  2. הקפידו שקובץ בשם "portable" נמצא לצד shesh_desktop.exe (הוא כלול כאן).
  3. הריצו את shesh_desktop.exe.

כל הנתונים (הכספת המוצפנת shesh.vault) נשמרים באותה תיקייה, לצד קובץ ההפעלה,
ולא במחשב. אפשר להעביר את התיקייה כולה בין מחשבים או להריץ ישירות מכונן USB.

English
-------
This is the portable edition of Code Shesh. No installation required.

To run:
  1. Extract all files to any folder, for example onto a USB drive.
  2. Make sure a file named "portable" sits next to shesh_desktop.exe
     (it is already included in this zip).
  3. Run shesh_desktop.exe.

All data (the encrypted vault, shesh.vault) is stored in that same folder,
right next to the executable, never on the host PC. You can move the whole
folder between computers or run it straight from a USB drive.

Version: $version
"@
  $utf8Bom = New-Object System.Text.UTF8Encoding($true)
  [System.IO.File]::WriteAllText((Join-Path $stage 'README.txt'), $readme, $utf8Bom)

  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipPath -Force

  $size = (Get-Item $zipPath).Length
  Write-Host "Portable ZIP written:" -ForegroundColor Green
  Write-Host "  $zipPath"
  Write-Host ("  size: {0:N0} bytes ({1:N1} MB)" -f $size, ($size / 1MB))
}
finally {
  if (Test-Path $stage) { Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue }
}
