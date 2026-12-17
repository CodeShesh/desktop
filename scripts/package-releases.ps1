<#
.SYNOPSIS
  Collects the Code Shesh distributables into one tidy releases/ tree.

.DESCRIPTION
  Gathers every shippable artifact into releases/desktop/<version>/ with
  clean, predictable file names, so nothing has to be dug out of deep build
  directories again.

    releases/
      desktop/<tauri version>/
        Code-Shesh-Setup-<v>.exe        NSIS installer (regular + portable modes)
        Code-Shesh-Setup-<v>.exe.sig    updater signature, if the build was signed
        Code-Shesh-Portable-<v>.zip     standalone portable build
        Code-Shesh-Portable-<v>.zip.sig updater signature, if present
        SHA256SUMS.txt
        README.txt

  Versions are always read from the source of truth
  (src-tauri/tauri.conf.json) -- never hardcoded here.

  The script is re-runnable and idempotent: it overwrites the output files in
  place. Missing inputs (for example an unsigned build with no .sig files)
  produce a warning, not a failure.

.PARAMETER OutRoot
  Root output directory. Defaults to <repo>/releases.

.EXAMPLE
  pwsh -File scripts/package-releases.ps1
#>
[CmdletBinding()]
param(
    [string]$OutRoot
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir

if (-not $OutRoot -or $OutRoot -eq '') {
    $OutRoot = Join-Path $RepoRoot 'releases'
}

$DesktopTauri = Join-Path $RepoRoot 'src-tauri'
$DesktopBundle = Join-Path $DesktopTauri 'target\release\bundle'
$TauriConf = Join-Path $DesktopTauri 'tauri.conf.json'

$script:Summary = New-Object System.Collections.ArrayList
$script:Warnings = New-Object System.Collections.ArrayList

function Write-Step { param([string]$Message) Write-Host "==> $Message" -ForegroundColor Cyan }
function Write-Ok { param([string]$Message) Write-Host "    OK   $Message" -ForegroundColor Green }

function Write-Warn {
    param([string]$Message)
    Write-Host "    WARN $Message" -ForegroundColor Yellow
    [void]$script:Warnings.Add($Message)
}

function Get-JsonVersion {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Label)

    if (-not (Test-Path -LiteralPath $Path)) {
        throw "$Label not found at '$Path' -- cannot determine version."
    }
    $json = Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json
    $version = $null
    if ($json.PSObject.Properties.Name -contains 'version') { $version = $json.version }
    if (-not $version) {
        throw "$Label at '$Path' has no top-level `"version`" field."
    }
    return [string]$version
}

function New-Dir {
    param([Parameter(Mandatory)][string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) {
        [void](New-Item -ItemType Directory -Path $Path -Force)
    }
    return $Path
}

function Write-TextFile {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Content,
        [bool]$Bom = $true
    )
    $encoding = New-Object System.Text.UTF8Encoding($Bom)
    $normalized = $Content -replace "`r`n", "`n" -replace "`n", "`r`n"
    [System.IO.File]::WriteAllText($Path, $normalized, $encoding)
}

function Copy-Artifact {
    param(
        [Parameter(Mandatory)][string]$Source,
        [Parameter(Mandatory)][string]$Destination,
        [Parameter(Mandatory)][string]$Label,
        [switch]$Optional
    )

    if (-not (Test-Path -LiteralPath $Source)) {
        if ($Optional) {
            Write-Warn "$Label not found -- skipped. (expected: $Source)"
        }
        else {
            Write-Warn "$Label MISSING -- rebuild required. (expected: $Source)"
        }
        return $false
    }

    Copy-Item -LiteralPath $Source -Destination $Destination -Force
    Write-Ok "$Label -> $(Split-Path -Leaf $Destination)"
    return $true
}

function Write-Sha256Sums {
    param([Parameter(Mandatory)][string]$Directory)

    $skip = @('SHA256SUMS.txt', 'README.txt')
    $files = Get-ChildItem -LiteralPath $Directory -File |
        Where-Object { $skip -notcontains $_.Name } |
        Sort-Object Name

    $sumsPath = Join-Path $Directory 'SHA256SUMS.txt'

    if (-not $files -or @($files).Count -eq 0) {
        Write-Warn "no artifacts in '$Directory' -- SHA256SUMS.txt not written."
        if (Test-Path -LiteralPath $sumsPath) { Remove-Item -LiteralPath $sumsPath -Force }
        return @()
    }

    $lines = foreach ($file in $files) {
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $($file.Name)"
    }

    Write-TextFile -Path $sumsPath -Content (($lines -join "`n") + "`n") -Bom $false
    Write-Ok "SHA256SUMS.txt ($(@($files).Count) file(s) hashed)"
    return $files
}

function Add-SummaryRow {
    param(
        [Parameter(Mandatory)][string]$ProductName,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$File,
        [Parameter(Mandatory)][long]$Bytes
    )
    [void]$script:Summary.Add([PSCustomObject]@{
            Product = $ProductName
            Version = $Version
            File    = $File
            Size    = (Format-Size $Bytes)
        })
}

function Format-Size {
    param([Parameter(Mandatory)][long]$Bytes)
    if ($Bytes -ge 1MB) { return ('{0:N2} MB' -f ($Bytes / 1MB)) }
    if ($Bytes -ge 1KB) { return ('{0:N1} KB' -f ($Bytes / 1KB)) }
    return "$Bytes B"
}

function Invoke-DesktopPackaging {
    Write-Step 'Desktop (Tauri)'

    $version = Get-JsonVersion -Path $TauriConf -Label 'tauri.conf.json'
    Write-Host "    version $version (from src-tauri/tauri.conf.json)"

    $outDir = New-Dir (Join-Path (Join-Path $OutRoot 'desktop') $version)

    if (-not (Test-Path -LiteralPath $DesktopBundle)) {
        Write-Warn "bundle directory not found: $DesktopBundle"
        Write-Warn "run the Tauri build first, then re-run this script."
    }

    $setupSrc = Join-Path $DesktopBundle "nsis\Code Shesh_${version}_x64-setup.exe"
    $portableSrc = Join-Path $DesktopBundle "CodeShesh-portable-$version.zip"

    $setupDst = Join-Path $outDir "Code-Shesh-Setup-$version.exe"
    $portableDst = Join-Path $outDir "Code-Shesh-Portable-$version.zip"

    [void](Copy-Artifact -Source $setupSrc -Destination $setupDst -Label 'NSIS setup')
    [void](Copy-Artifact -Source $portableSrc -Destination $portableDst -Label 'portable zip')

    $sigPairs = @(
        @{ Src = "$setupSrc.sig"; Dst = "$setupDst.sig"; Label = 'setup signature (.sig)' },
        @{ Src = "$portableSrc.sig"; Dst = "$portableDst.sig"; Label = 'portable signature (.sig)' }
    )
    foreach ($pair in $sigPairs) {
        [void](Copy-Artifact -Source $pair.Src -Destination $pair.Dst -Label $pair.Label -Optional)
    }

    foreach ($pair in $sigPairs) {
        if (-not (Test-Path -LiteralPath $pair.Src) -and (Test-Path -LiteralPath $pair.Dst)) {
            Remove-Item -LiteralPath $pair.Dst -Force
            Write-Warn "removed stale $(Split-Path -Leaf $pair.Dst) (no matching source signature)."
        }
    }

    Write-DesktopReadme -Directory $outDir -Version $version
    $files = Write-Sha256Sums -Directory $outDir

    foreach ($file in $files) {
        Add-SummaryRow -ProductName 'desktop' -Version $version -File $file.Name -Bytes $file.Length
    }
}

function Write-DesktopReadme {
    param([Parameter(Mandatory)][string]$Directory, [Parameter(Mandatory)][string]$Version)

    $content = @"
Code Shesh - אפליקציית שולחן העבודה - גרסה $Version
====================================================

איזה קובץ להוריד?

  Code-Shesh-Setup-$Version.exe
      תוכנית ההתקנה הרגילה (מומלץ לרוב המשתמשים).
      במהלך ההתקנה תוצג בחירה בין שני מצבים:
        - התקנה רגילה - האפליקציה מותקנת במחשב, נוצרים קיצורי דרך,
          והכספת נשמרת בתיקיית הנתונים של המשתמש.
        - מצב נייד (Portable) - הכל נשמר לצד קובץ ההפעלה, בלי לגעת במחשב.

  Code-Shesh-Portable-$Version.zip
      גרסה ניידת מוכנה, בלי מתקין כלל. מחלצים את ה-ZIP לתיקייה או
      לדיסק און קי ומריצים את קובץ ההפעלה. כל הנתונים נשמרים לצד
      קובץ ההפעלה - שימושי כשאין הרשאות התקנה במחשב.

  קבצי .sig
      חתימות המשמשות את מנגנון העדכון האוטומטי של האפליקציה.
      הן אינן נחוצות להתקנה ידנית, אך חובה להעלות אותן יחד עם
      הקבצים בעת פרסום גרסה חדשה בפאנל הניהול.

  SHA256SUMS.txt
      טביעות אצבע לאימות שהקבצים הורדו במלואם ולא שונו.
      בדיקה ב-PowerShell:
          Get-FileHash .\Code-Shesh-Setup-$Version.exe -Algorithm SHA256

---------------------------------------------------------------------

Code Shesh - Desktop App - version $Version

Which file do I need?

  Code-Shesh-Setup-$Version.exe
      The standard installer (recommended for most users). During setup you
      choose between two modes:
        - Regular install - installs to the machine, creates shortcuts, and
          keeps the vault in the user's data directory.
        - Portable mode - everything is kept next to the executable, leaving
          the machine untouched.

  Code-Shesh-Portable-$Version.zip
      A ready-made portable build with no installer at all. Extract the ZIP to
      a folder or a USB stick and run the executable. All data stays next to
      the executable - useful on machines where you cannot install software.

  .sig files
      Signatures used by the app's auto-update mechanism. They are not needed
      for a manual install, but they must be uploaded together with the
      artifacts when publishing a new version in the admin panel.

  SHA256SUMS.txt
      Checksums to verify the files downloaded completely and were not
      modified. Verify with:
          Get-FileHash .\Code-Shesh-Setup-$Version.exe -Algorithm SHA256

Regenerate this folder with:  pwsh -File scripts/package-releases.ps1
"@

    Write-TextFile -Path (Join-Path $Directory 'README.txt') -Content $content
    Write-Ok 'README.txt'
}

Write-Host ''
Write-Host 'Code Shesh - release packaging' -ForegroundColor White
Write-Host "repo:   $RepoRoot"
Write-Host "output: $OutRoot"
Write-Host ''

[void](New-Dir $OutRoot)

Invoke-DesktopPackaging
Write-Host ''

Write-Host 'Summary' -ForegroundColor White
Write-Host '-------'
if ($script:Summary.Count -gt 0) {
    $script:Summary | Format-Table -AutoSize -Property Product, Version, File, Size | Out-String | Write-Host
}
else {
    Write-Host '  (nothing produced)'
    Write-Host ''
}

if ($script:Warnings.Count -gt 0) {
    Write-Host "Warnings ($($script:Warnings.Count)):" -ForegroundColor Yellow
    foreach ($warning in $script:Warnings) { Write-Host "  - $warning" -ForegroundColor Yellow }
    Write-Host ''
}

Write-Host "Done. Artifacts are in: $OutRoot" -ForegroundColor Green
