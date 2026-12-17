<#
.SYNOPSIS
  Code Shesh: the release command for the desktop app. Builds, signs,
  packages, organises AND publishes it.

.DESCRIPTION
  Run it from the repository root:

      .\scripts\release.ps1                  full release: desktop (signed), organised into releases/
      .\scripts\release.ps1 -SkipBuild       no build, just re-organise the existing artifacts
      .\scripts\release.ps1 -BumpPatch       bump the desktop version (0.1.0 -> 0.1.1), then build
      .\scripts\release.ps1 -BumpMinor       bump the desktop version (0.1.0 -> 0.2.0), then build
      .\scripts\release.ps1 -BumpPatch -Publish
                                             build, sign, organise AND publish it live in one command,
                                             no manual uploads in /admin/desktop

  The script always reports what it is doing and what changed. No step is
  silent, and nothing ever waits unbounded: every external process has a
  timeout.

  The build runs `cargo tauri build` inside an MSVC (vcvars64) environment. It
  needs cargo-tauri 2.12 or newer, and the preflight stops when it is missing,
  older, or reports a version it cannot read.

  SIGNING PASSPHRASE. The updater signing key is passphrase protected, and the
  script refuses to sign without it. The passphrase comes from the environment
  variable TAURI_SIGNING_PRIVATE_KEY_PASSWORD, or from a hidden prompt when the
  session is interactive. It is asked for once, before the build, and it is
  never printed, logged or put on a command line. The runbook, including key
  generation and the two-release rotation, is docs\signing-key.md.

.PARAMETER Desktop
  Accepted so that existing command lines keep working. The desktop app is the
  only product this script releases, with or without it.

.PARAMETER SkipBuild
  Skip the desktop build and only organise the existing artifacts into releases/.

.PARAMETER BumpPatch
  Bump the patch digit of the desktop version before building.

.PARAMETER BumpMinor
  Bump the minor digit of the desktop version before building (patch resets to 0).

.PARAMETER BuildTimeoutMinutes
  Time limit for the Tauri build. Defaults to 60 minutes.

.PARAMETER Publish
  After organising, upload the desktop artifacts to the server and publish them.
  This replaces the whole manual /admin/desktop dance: create version, upload
  setup + signature, upload portable + signature, hit publish.

.PARAMETER Draft
  Same as -Publish, but stops one step short of going live: the version is left
  as a DRAFT on the server so it can be eyeballed in /admin/desktop first, then
  published there with one click. Implies -Publish.

.PARAMETER Target
  Which configured server to publish to, by NAME: dev, prod, or anything else
  listed in release.config.json. With no -Target the config's "defaultTarget"
  applies, so the address never has to be typed again.

  SAFETY: publishing to the "prod" target always requires an explicit
  -Target prod. Even when prod is the defaultTarget, a bare -Publish refuses to
  go to production. Production is never a silent default.

.PARAMETER Config
  Path to the release config. Defaults to scripts\release.config.json, next to
  this script. If it does not exist, built-in defaults apply
  (prod = https://shesh.net) and the script says
  so; copy scripts\release.config.example.json to scripts\release.config.json to
  make it yours.

.PARAMETER Server
  An explicit server URL. This is the escape hatch and it WINS over -Target:
  use it for an address the config does not know, e.g.
  -Server http://localhost:8091. With neither -Server nor -Target, the config
  decides.

.PARAMETER Channel
  stable or beta. Defaults to the config's "defaultChannel" (stable when there
  is no config). Publishing the same version to a different channel is a
  different release row on the server.

.PARAMETER NotesHe
  Release notes in Hebrew. Shown to users in the update dialog.

.PARAMETER NotesEn
  Release notes in English.

  Release notes are resolved in this order:

     1. -NotesHe / -NotesEn      explicit text on the command line
     2. CHANGELOG.md             the "## [Unreleased]" section  <-- the normal path

  The changelog is the intended source: every change lands with a one-line
  bullet under [Unreleased] as it is made, and the release consumes them. Both
  the "### he" and the "### en" lists must have at least one bullet, otherwise
  the run stops. On a real PUBLISH (not -Draft) the [Unreleased] section is
  renamed to [<version>] - <date> and a fresh empty [Unreleased] is written
  above it. -Draft never touches the changelog.

.PARAMETER MinSupported
  Optional. Versions older than this are force-updated (the update dialog
  cannot be dismissed). Leave empty for a normal, skippable update.

.PARAMETER PublishKey
  The server publish key. Prefer NOT to pass it on the command line. The key
  lives in release.config.json, next to the server it belongs to:

      "servers": { "dev": { "url": "https://dev.example.test", "publishKey": "…" } }

  Resolution order, first hit wins:

      1. -PublishKey                              this parameter
      2. release.config.json  servers.<target>.publishKey   <-- the normal path
      3. release.config.json  top-level "publishKey"
      4. the config's "publishKeyFile" (default %USERPROFILE%\.shesh\publish-key.txt)
      5. $env:SHESH_PUBLISH_KEY

  Dev and prod have different keys, which is why the per-server entry wins.
  The key is never printed (only WHERE it came from is), and it is never placed
  on a command line: it travels in a curl config file inside the run's temp
  directory, which is deleted at the end.

.EXAMPLE
  .\scripts\release.ps1

.EXAMPLE
  .\scripts\release.ps1 -BumpPatch

.EXAMPLE
  # The full one-command release to the dev stack, notes taken from
  # CHANGELOG.md [Unreleased]. No -Server, no -Notes*: the config knows.
  .\scripts\release.ps1 -BumpPatch -Publish

.EXAMPLE
  # Production. The explicit -Target prod is mandatory.
  .\scripts\release.ps1 -BumpPatch -Publish -Target prod

.EXAMPLE
  # Dev stack, left as a draft for review; the changelog is read but NOT consumed.
  .\scripts\release.ps1 -SkipBuild -Draft -Target dev
#>
[CmdletBinding()]
param(
    [switch]$Desktop,
    [switch]$SkipBuild,
    [switch]$BumpPatch,
    [switch]$BumpMinor,
    [int]$BuildTimeoutMinutes = 60,
    [switch]$Publish,
    [switch]$Draft,
    [string]$Target = '',
    [string]$Config = '',
    [string]$Server = '',
    [string]$Channel = '',
    [string]$NotesHe = '',
    [string]$NotesEn = '',
    [string]$MinSupported = '',
    [string]$PublishKey = ''
)

$ErrorActionPreference = 'Stop'

try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir

$SrcTauri = Join-Path $RepoRoot 'src-tauri'
$TauriConf = Join-Path $SrcTauri 'tauri.conf.json'
$CargoToml = Join-Path $SrcTauri 'Cargo.toml'
$SigningKey = Join-Path $SrcTauri 'keys\shesh-updater.key'
$BundleDir = Join-Path $SrcTauri 'target\release\bundle'
$NsisDir = Join-Path $BundleDir 'nsis'
$PortableScript = Join-Path $RepoRoot 'scripts\package-portable.ps1'
$PackageReleases = Join-Path $ScriptDir 'package-releases.ps1'
$ReleasesRoot = Join-Path $RepoRoot 'releases'
$DesktopChangelog = Join-Path $RepoRoot 'CHANGELOG.md'

. (Join-Path $ScriptDir 'lib\release-config.ps1')
. (Join-Path $ScriptDir 'lib\changelog.ps1')
. (Join-Path $ScriptDir 'lib\updater-signature.ps1')

$ReleaseConfigLocation = Resolve-ReleaseConfigPath -Explicit $Config
$ReleaseConfigPath = $ReleaseConfigLocation.Path
$ReleaseConfigExample = $ReleaseConfigLocation.Example
$script:RelConfig = Get-ReleaseConfig -Path $ReleaseConfigPath
$PublishKeyFile = $script:RelConfig.PublishKeyFile

$script:TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('shesh-release-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $script:TempDir -Force)

$script:Problems = New-Object System.Collections.ArrayList
$script:Notes = New-Object System.Collections.ArrayList
$script:StepNo = 0
$script:StepTotal = 0
$script:Watch = [System.Diagnostics.Stopwatch]::StartNew()

$script:SigningPassphrase = $null

$script:DoPublish = $false
$script:PublishLive = $true
$script:PublishBase = ''
$script:PublishKeyValue = $null
$script:PublishKeySource = ''
$script:PublishNotes = $null
$script:CurlExe = $null
$script:PublishResult = $null
$script:PublishTarget = ''
$script:ServerOrigin = ''
$script:NotesFromChangelog = $false

$script:MinTauriCliMinor = 12

function Write-Rule {
    param([string]$Color = 'DarkGray')
    Write-Host ('-' * 74) -ForegroundColor $Color
}

function Write-Banner {
    param([Parameter(Mandatory)][string]$Text)
    $script:StepNo++
    Write-Host ''
    Write-Host ('=' * 74) -ForegroundColor DarkCyan
    Write-Host ("  [{0}/{1}] {2}" -f $script:StepNo, $script:StepTotal, $Text) -ForegroundColor Cyan
    Write-Host ('=' * 74) -ForegroundColor DarkCyan
}

function Write-Ok { param([string]$Message) Write-Host "   ✓ $Message" -ForegroundColor Green }
function Write-Bad { param([string]$Message) Write-Host "   ✗ $Message" -ForegroundColor Red }
function Write-Info { param([string]$Message) Write-Host "     $Message" -ForegroundColor Gray }
function Write-Act { param([string]$Message) Write-Host "   → $Message" -ForegroundColor White }

function Write-Warn2 {
    param([string]$Message)
    Write-Host "   ! $Message" -ForegroundColor Yellow
    [void]$script:Notes.Add($Message)
}

function Add-Problem {
    param([string]$Message)
    Write-Host "   ✗ $Message" -ForegroundColor Red
    [void]$script:Problems.Add($Message)
}

function Stop-WithMessage {
    param(
        [Parameter(Mandatory)][string]$Message,
        [string]$Detail = '',
        [string[]]$Hints = @()
    )
    Write-Host ''
    Write-Host ('!' * 74) -ForegroundColor Red
    Write-Host "  STOPPED: $Message" -ForegroundColor Red
    if ($Detail) { Write-Host "  $Detail" -ForegroundColor Red }
    foreach ($hint in $Hints) { Write-Host "    - $hint" -ForegroundColor Yellow }
    Write-Host ('!' * 74) -ForegroundColor Red
    Write-Host ''
    Remove-TempDir
    exit 1
}

function Remove-TempDir {
    if ($script:TempDir -and (Test-Path -LiteralPath $script:TempDir)) {
        Remove-Item -LiteralPath $script:TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Format-Size {
    param([Parameter(Mandatory)][long]$Bytes)
    if ($Bytes -ge 1MB) { return ('{0:N2} MB' -f ($Bytes / 1MB)) }
    if ($Bytes -ge 1KB) { return ('{0:N1} KB' -f ($Bytes / 1KB)) }
    return "$Bytes B"
}

function Get-ShortHash {
    param([Parameter(Mandatory)][string]$Path)
    try { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.Substring(0, 12).ToLowerInvariant() }
    catch { return '(n/a)' }
}

function Read-NewText {
    param([string]$Path, [long]$From)

    $empty = @{ Text = ''; Pos = $From }
    if (-not (Test-Path -LiteralPath $Path)) { return $empty }
    $stream = $null
    try {
        $stream = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open,
            [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    }
    catch { return $empty }
    try {
        if ($stream.Length -le $From) { return $empty }
        [void]$stream.Seek($From, [System.IO.SeekOrigin]::Begin)
        $reader = New-Object System.IO.StreamReader($stream)
        $text = $reader.ReadToEnd()
        return @{ Text = $text; Pos = $stream.Length }
    }
    catch { return $empty }
    finally { if ($stream) { $stream.Dispose() } }
}

function Invoke-BoundedProcess {
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$ArgumentList = @(),
        [string]$WorkingDirectory = '',
        [int]$TimeoutSeconds = 300,
        [scriptblock]$LineHandler = $null,
        [int]$HeartbeatSeconds = 0
    )

    $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
    $outFile = Join-Path $script:TempDir "$stamp.out.log"
    $errFile = Join-Path $script:TempDir "$stamp.err.log"
    $inFile = Join-Path $script:TempDir "$stamp.in.txt"
    foreach ($f in @($outFile, $errFile, $inFile)) { [System.IO.File]::WriteAllText($f, '') }

    $startArgs = @{
        FilePath               = $FilePath
        NoNewWindow            = $true
        PassThru               = $true
        RedirectStandardOutput = $outFile
        RedirectStandardError  = $errFile
        RedirectStandardInput  = $inFile
    }
    if ($ArgumentList -and $ArgumentList.Count -gt 0) { $startArgs['ArgumentList'] = $ArgumentList }
    if ($WorkingDirectory) { $startArgs['WorkingDirectory'] = $WorkingDirectory }

    $proc = Start-Process @startArgs

    $lines = New-Object System.Collections.ArrayList
    $pos = @{ $outFile = [long]0; $errFile = [long]0 }
    $timedOut = $false
    $sw = [System.Diagnostics.Stopwatch]::StartNew()

    $state = @{ Last = ''; Beat = [double]0 }
    $drain = {
        foreach ($file in @($outFile, $errFile)) {
            $chunk = Read-NewText -Path $file -From $pos[$file]
            $pos[$file] = $chunk.Pos
            if ($chunk.Text -ne '') {
                foreach ($line in ($chunk.Text -split "`r?`n")) {
                    if ($line -eq '') { continue }
                    [void]$lines.Add($line)
                    $state.Last = $line.Trim()
                    if ($LineHandler) { & $LineHandler $line }
                }
            }
        }
    }

    while (-not $proc.HasExited) {
        Start-Sleep -Milliseconds 1200
        & $drain

        if ($HeartbeatSeconds -gt 0 -and ($sw.Elapsed.TotalSeconds - $state.Beat) -ge $HeartbeatSeconds) {
            $state.Beat = $sw.Elapsed.TotalSeconds
            $tail = $state.Last
            if ($tail.Length -gt 70) { $tail = $tail.Substring(0, 70) + '…' }
            if ($tail -eq '') { $tail = '(no output yet)' }
            Write-Host ("     … running for {0:N1} min, last line: {1}" -f ($sw.Elapsed.TotalMinutes), $tail) -ForegroundColor DarkGray
        }
        if ($sw.Elapsed.TotalSeconds -gt $TimeoutSeconds) {
            $timedOut = $true
            Write-Host ''
            Write-Bad ("Timed out after {0} min, killing the process tree" -f [math]::Round($TimeoutSeconds / 60, 1))
            try { & taskkill.exe /PID $proc.Id /T /F 2>&1 | Out-Null } catch { }
            try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
            break
        }
    }
    if (-not $timedOut) { $proc.WaitForExit() }
    Start-Sleep -Milliseconds 200
    & $drain

    $code = -1
    try { $code = $proc.ExitCode } catch { $code = -1 }

    return [PSCustomObject]@{
        ExitCode = $code
        TimedOut = $timedOut
        Lines    = $lines
        Seconds  = [math]::Round($sw.Elapsed.TotalSeconds, 1)
    }
}

function Invoke-BoundedBatch {
    param(
        [Parameter(Mandatory)][string]$BatchPath,
        [Parameter(Mandatory)][string]$LogPath,
        [int]$TimeoutSeconds = 300,
        [scriptblock]$LineHandler = $null,
        [int]$HeartbeatSeconds = 0,
        [hashtable]$Environment = @{}
    )

    [System.IO.File]::WriteAllText($LogPath, '')

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'cmd.exe'
    $psi.Arguments = '/c "' + $BatchPath + '"'
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardInput = $true
    foreach ($key in $Environment.Keys) {
        $psi.EnvironmentVariables[$key] = [string]$Environment[$key]
    }

    $proc = [System.Diagnostics.Process]::Start($psi)
    try { $proc.StandardInput.Close() } catch { }

    $lines = New-Object System.Collections.ArrayList
    $pos = @{ log = [long]0 }
    $state = @{ Last = ''; Beat = [double]0 }
    $timedOut = $false
    $sw = [System.Diagnostics.Stopwatch]::StartNew()

    $drain = {
        $chunk = Read-NewText -Path $LogPath -From $pos.log
        $pos.log = $chunk.Pos
        if ($chunk.Text -ne '') {
            foreach ($line in ($chunk.Text -split "`r?`n")) {
                if ($line -eq '') { continue }
                [void]$lines.Add($line)
                $state.Last = $line.Trim()
                if ($LineHandler) { & $LineHandler $line }
            }
        }
    }

    while (-not $proc.HasExited) {
        Start-Sleep -Milliseconds 1200
        & $drain

        if ($HeartbeatSeconds -gt 0 -and ($sw.Elapsed.TotalSeconds - $state.Beat) -ge $HeartbeatSeconds) {
            $state.Beat = $sw.Elapsed.TotalSeconds
            $tail = $state.Last
            if ($tail.Length -gt 70) { $tail = $tail.Substring(0, 70) + '…' }
            if ($tail -eq '') { $tail = '(no output yet)' }
            Write-Host ("     … running for {0:N1} min, last line: {1}" -f ($sw.Elapsed.TotalMinutes), $tail) -ForegroundColor DarkGray
        }
        if ($sw.Elapsed.TotalSeconds -gt $TimeoutSeconds) {
            $timedOut = $true
            Write-Host ''
            Write-Bad ("Timed out after {0} min, killing the process tree" -f [math]::Round($TimeoutSeconds / 60, 1))
            try { & taskkill.exe /PID $proc.Id /T /F 2>&1 | Out-Null } catch { }
            try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
            break
        }
    }
    if (-not $timedOut) { [void]$proc.WaitForExit() }
    Start-Sleep -Milliseconds 300
    & $drain

    $code = -1
    try { $code = $proc.ExitCode } catch { $code = -1 }

    return [PSCustomObject]@{
        ExitCode = $code
        TimedOut = $timedOut
        Lines    = $lines
        Seconds  = [math]::Round($sw.Elapsed.TotalSeconds, 1)
    }
}

function Get-FailureHints {
    param([System.Collections.ArrayList]$Lines)

    $text = ($Lines -join "`n")
    $hints = New-Object System.Collections.ArrayList

    if ($text -match 'addplugindir' -or $text -match 'ADDITIONALPLUGINSPATH') {
        [void]$hints.Add('Cause: the installed cargo-tauri is too old for this project''s NSIS template (installer\installer.nsi).')
        [void]$hints.Add('Fix: install the current CLI (keep the quotes around "^2.12.0"; without them cmd eats the ^ and installs exactly 2.12.0):')
        [void]$hints.Add('    cargo install tauri-cli --version "^2.12.0" --locked --force')
    }
    if ($text -match 'linker `link.exe` not found' -or $text -match 'link.exe.*not found') {
        [void]$hints.Add('Cause: the MSVC linker was not found. Check that Visual Studio Build Tools 2022 is installed with "Desktop development with C++".')
    }
    if ($text -match '(?i)expect a prompt for password' -or $text -match '(?i)enter password') {
        [void]$hints.Add('Cause: the CLI asked for the signing key passphrase and then blocked waiting for input.')
        [void]$hints.Add('The passphrase did not reach the child process. Set TAURI_SIGNING_PRIVATE_KEY_PASSWORD, or run the release interactively and answer the hidden prompt.')
        [void]$hints.Add('Note: on Windows, $env:X = "" DELETES the variable. That is why the script passes an explicit environment block to the child process.')
        [void]$hints.Add('Runbook: docs\signing-key.md')
    }
    if ($text -match '(?i)failed to sign' -or $text -match '(?i)invalid.*(private key|secret key)' -or $text -match '(?i)base64') {
        [void]$hints.Add('Cause: the signing key was not read correctly. TAURI_SIGNING_PRIVATE_KEY must hold the file CONTENTS, and TAURI_SIGNING_PRIVATE_KEY_PASSWORD must hold the passphrase of that exact key.')
        [void]$hints.Add('Important: never re-set the signing variables inside cmd, because that corrupts the base64. The script relies on inheritance from PowerShell.')
    }
    if ($text -match 'error(\[E\d+\])?: could not compile' -or $text -match '^error\[E\d+\]') {
        [void]$hints.Add('Cause: a Rust compile error. The lines above point at the exact file and line.')
    }
    if ($text -match '(?i)(failed to (download|fetch)|network|timed out|dns)') {
        [void]$hints.Add('This looks like a network problem while downloading components (NSIS / crates). Try again.')
    }
    if ($hints.Count -eq 0) {
        [void]$hints.Add('Read the last output lines above: the real cause is always there.')
    }
    return $hints
}

function Show-LastLines {
    param([System.Collections.ArrayList]$Lines, [int]$Count = 20)
    Write-Host ''
    Write-Host "   --- last $Count output lines ---" -ForegroundColor Yellow
    $start = [math]::Max(0, $Lines.Count - $Count)
    for ($i = $start; $i -lt $Lines.Count; $i++) {
        Write-Host "   | $($Lines[$i])" -ForegroundColor DarkYellow
    }
    Write-Host ''
}

function Get-CargoPath {
    $cmd = Get-Command cargo -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $fallback = Join-Path $env:USERPROFILE '.cargo\bin\cargo.exe'
    if (Test-Path -LiteralPath $fallback) { return $fallback }
    return $null
}

function Get-CargoTauriPath {
    $cmd = Get-Command cargo-tauri -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $fallback = Join-Path $env:USERPROFILE '.cargo\bin\cargo-tauri.exe'
    if (Test-Path -LiteralPath $fallback) { return $fallback }
    return $null
}

function Get-VcvarsPath {
    $candidates = @()
    foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles)) {
        if (-not $root) { continue }
        foreach ($year in @('2022', '2019')) {
            foreach ($edition in @('BuildTools', 'Community', 'Professional', 'Enterprise')) {
                $candidates += (Join-Path $root "Microsoft Visual Studio\$year\$edition\VC\Auxiliary\Build\vcvars64.bat")
            }
        }
    }
    foreach ($candidate in $candidates) {
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }

    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (Test-Path -LiteralPath $vswhere) {
        $res = Invoke-BoundedProcess -FilePath $vswhere -TimeoutSeconds 30 -ArgumentList @(
            '-latest', '-products', '*',
            '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
            '-property', 'installationPath')
        foreach ($line in $res.Lines) {
            $path = Join-Path $line.Trim() 'VC\Auxiliary\Build\vcvars64.bat'
            if (Test-Path -LiteralPath $path) { return $path }
        }
    }
    return $null
}

function Get-ToolVersion {
    param([Parameter(Mandatory)][string]$Exe, [string[]]$ArgList = @('--version'), [int]$TimeoutSeconds = 45)
    $res = Invoke-BoundedProcess -FilePath $Exe -ArgumentList $ArgList -TimeoutSeconds $TimeoutSeconds
    if ($res.ExitCode -eq 0 -and $res.Lines.Count -gt 0) { return ($res.Lines[0]).Trim() }
    return $null
}

function Get-TauriConfVersion {
    $raw = Get-Content -LiteralPath $TauriConf -Raw -Encoding UTF8
    if ($raw -match '(?m)^\s*"version"\s*:\s*"([^"]+)"') { return $Matches[1] }
    throw 'tauri.conf.json: no "version" field found.'
}

function Get-CargoTomlVersion {
    $raw = Get-Content -LiteralPath $CargoToml -Raw -Encoding UTF8
    if ($raw -match '(?ms)^\[package\].*?^\s*version\s*=\s*"([^"]+)"') { return $Matches[1] }
    throw 'Cargo.toml: no version found in the [package] section.'
}

function Set-FileTextUtf8 {
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Text, [bool]$Bom = $false)
    $encoding = New-Object System.Text.UTF8Encoding($Bom)
    [System.IO.File]::WriteAllText($Path, $Text, $encoding)
}

function Step-VersionBump {
    param([Parameter(Mandatory)][ValidateSet('patch', 'minor')][string]$Kind)

    Write-Banner 'Bump desktop version'

    $confVersion = Get-TauriConfVersion
    $tomlVersion = Get-CargoTomlVersion
    Write-Info "tauri.conf.json = $confVersion"
    Write-Info "Cargo.toml      = $tomlVersion"

    if ($confVersion -ne $tomlVersion) {
        Write-Warn2 "Version mismatch: tauri.conf.json=$confVersion but Cargo.toml=$tomlVersion. Both will be set from tauri.conf.json."
    }
    else {
        Write-Ok 'Both version fields match'
    }

    $parts = [regex]::Match($confVersion, '^(\d+)\.(\d+)\.(\d+)$')
    if (-not $parts.Success) {
        Stop-WithMessage -Message "version '$confVersion' is not in X.Y.Z form, so it cannot be bumped automatically." `
            -Detail 'Set a semver-like version manually, then re-run.'
    }
    $major = [int]$parts.Groups[1].Value; $minor = [int]$parts.Groups[2].Value; $patch = [int]$parts.Groups[3].Value
    if ($Kind -eq 'patch') { $patch++ } else { $minor++; $patch = 0 }
    $newVersion = "$major.$minor.$patch"

    $confRaw = Get-Content -LiteralPath $TauriConf -Raw -Encoding UTF8
    $confRaw = [regex]::Replace($confRaw, '(?m)(^\s*"version"\s*:\s*")[^"]+(")', "`${1}$newVersion`${2}", 1)
    Set-FileTextUtf8 -Path $TauriConf -Text $confRaw

    $tomlRaw = Get-Content -LiteralPath $CargoToml -Raw -Encoding UTF8
    $tomlRaw = [regex]::Replace($tomlRaw, '(?ms)(^\[package\].*?^\s*version\s*=\s*")[^"]+(")', "`${1}$newVersion`${2}", 1)
    Set-FileTextUtf8 -Path $CargoToml -Text $tomlRaw

    Write-Act "version: $confVersion  →  $newVersion"
    Write-Ok  "updated src-tauri/tauri.conf.json"
    Write-Ok  "updated src-tauri/Cargo.toml"
    [void]$script:Notes.Add("Desktop version bumped to $newVersion (tauri.conf.json + Cargo.toml).")
    return $newVersion
}

function Get-CurlPath {
    $cmd = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) { return $cmd.Source }
    $fallback = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (Test-Path -LiteralPath $fallback) { return $fallback }
    return $null
}

function ConvertTo-CurlPath {
    param([Parameter(Mandatory)][string]$Path)
    return ($Path -replace '\\', '/')
}

function ConvertTo-ProcessArg {
    param([Parameter(Mandatory)][string]$Value)
    return '"' + ($Value -replace '"', '\"') + '"'
}

function Get-PublishKeyValue {
    if ($PublishKey -and $PublishKey.Trim()) {
        return @{ Key = $PublishKey.Trim(); Source = '-PublishKey parameter' }
    }

    $fromConfig = Get-ReleasePublishKeyFromConfig -Config $script:RelConfig -Target $script:PublishTarget
    if ($fromConfig) { return $fromConfig }

    if ($PublishKeyFile -and (Test-Path -LiteralPath $PublishKeyFile)) {
        $text = ''
        try { $text = [System.IO.File]::ReadAllText($PublishKeyFile).Trim() } catch { $text = '' }
        if ($text) { return @{ Key = $text; Source = $PublishKeyFile } }
    }

    if ($env:SHESH_PUBLISH_KEY -and $env:SHESH_PUBLISH_KEY.Trim()) {
        return @{ Key = $env:SHESH_PUBLISH_KEY.Trim(); Source = 'SHESH_PUBLISH_KEY environment variable' }
    }
    return $null
}

function Get-PublishKeyHints {
    return @(
        'Generate the key once: open /admin/desktop on the server → "publish key" → generate. It is shown exactly once.',
        "Then put it in the config, next to the server it belongs to, in $($script:RelConfig.Path):",
        '       "servers": { "dev": { "url": "https://dev.example.test", "publishKey": "<key>" } }',
        "   (copy the template if it does not exist yet: if (-not (Test-Path `"$($ReleaseConfigLocation.Preferred)`")) { Copy-Item `"$ReleaseConfigExample`" `"$($ReleaseConfigLocation.Preferred)`" })",
        '   (that file is gitignored and must never be committed - it holds live credentials)',
        "or save it to a file:           $PublishKeyFile",
        '   (New-Item -ItemType Directory -Force "$env:USERPROFILE\.shesh" | Out-Null)',
        'or set it for the session:      $env:SHESH_PUBLISH_KEY = "<key>"',
        'or pass it directly:            -PublishKey "<key>"   (least preferred, it lands in your shell history)'
    )
}

function Get-PublishNotes {
    if ($NotesHe -or $NotesEn) {
        return @{ He = $NotesHe; En = $NotesEn; Source = '-NotesHe/-NotesEn'; FromChangelog = $false }
    }

    $log = Get-ChangelogNotes -Path $DesktopChangelog
    if (-not $log.Ok) {
        Stop-WithMessage -Message (Get-ChangelogProblemText -Reason $log.Reason -Path $DesktopChangelog) `
            -Detail 'Nothing was published; the local artifacts are untouched.' `
            -Hints (Get-ChangelogHints)
    }
    return @{
        He            = $log.HeText
        En            = $log.EnText
        Source        = "$DesktopChangelog [Unreleased]: $($log.He.Count) he / $($log.En.Count) en bullet(s)"
        FromChangelog = $true
    }
}

function Get-ChangelogHints {
    return @(
        'The changelog is the source of release notes. Add one short line per change:',
        "   $DesktopChangelog",
        '',
        '       ## [Unreleased]',
        '       ### he',
        '       - תיאור קצר של השינוי',
        '       ### en',
        '       - one short line describing the change',
        '',
        'Both lists must have at least one bullet.',
        'Or bypass the changelog for this run:  -NotesHe "…" -NotesEn "…"'
    )
}

function New-JsonBodyFile {
    param([Parameter(Mandatory)][hashtable]$Body)
    $path = Join-Path $script:TempDir ('body-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.json')
    Set-FileTextUtf8 -Path $path -Text ($Body | ConvertTo-Json -Depth 5 -Compress)
    return $path
}

function Invoke-PublishApi {
    param(
        [Parameter(Mandatory)][string]$Url,
        [string]$JsonFile = '',
        [string[]]$FormFields = @(),
        [int]$TimeoutSeconds = 900
    )

    $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
    $cfgPath = Join-Path $script:TempDir "curl-$stamp.cfg"
    $outPath = Join-Path $script:TempDir "curl-$stamp.out"

    $cfg = New-Object System.Collections.ArrayList
    [void]$cfg.Add('silent')
    [void]$cfg.Add('show-error')
    [void]$cfg.Add('request = "POST"')
    [void]$cfg.Add('url = "' + $Url + '"')
    [void]$cfg.Add('header = "X-Publish-Key: ' + $script:PublishKeyValue + '"')
    [void]$cfg.Add('header = "Accept: application/json"')
    [void]$cfg.Add('connect-timeout = 20')
    [void]$cfg.Add('max-time = ' + $TimeoutSeconds)
    [void]$cfg.Add('output = "' + (ConvertTo-CurlPath $outPath) + '"')
    [void]$cfg.Add('write-out = "%{http_code}"')
    if ($JsonFile) {
        [void]$cfg.Add('header = "Content-Type: application/json; charset=utf-8"')
        [void]$cfg.Add('data-binary = "@' + (ConvertTo-CurlPath $JsonFile) + '"')
    }
    foreach ($field in $FormFields) { [void]$cfg.Add('form = "' + $field + '"') }
    Set-FileTextUtf8 -Path $cfgPath -Text (($cfg -join "`r`n") + "`r`n")

    $res = Invoke-BoundedProcess -FilePath $script:CurlExe `
        -ArgumentList @('--config', (ConvertTo-ProcessArg $cfgPath)) `
        -TimeoutSeconds ($TimeoutSeconds + 60)

    Remove-Item -LiteralPath $cfgPath -Force -ErrorAction SilentlyContinue

    if ($res.TimedOut) {
        return @{ Status = 0; Body = "the request did not finish within $TimeoutSeconds s"; Json = $null }
    }

    $code = 0
    foreach ($line in $res.Lines) {
        if ($line.Trim() -match '^(\d{3})$') { $code = [int]$Matches[1] }
    }
    $body = ''
    if (Test-Path -LiteralPath $outPath) {
        try { $body = [System.IO.File]::ReadAllText($outPath, [System.Text.Encoding]::UTF8) } catch { $body = '' }
    }
    if ($code -eq 0) {
        $stderr = ($res.Lines | Where-Object { $_.Trim() -ne '' }) -join ' '
        if (-not $stderr) { $stderr = "curl exited with code $($res.ExitCode)" }
        return @{ Status = 0; Body = $stderr; Json = $null }
    }

    $json = $null
    if ($body) { try { $json = $body | ConvertFrom-Json } catch { $json = $null } }
    return @{ Status = $code; Body = $body; Json = $json }
}

function Get-ApiErrorDetail {
    param($Response)
    if ($Response.Json -and $Response.Json.PSObject.Properties.Name -contains 'detail') {
        return [string]$Response.Json.detail
    }
    $body = [string]$Response.Body
    if ($body.Length -gt 300) { $body = $body.Substring(0, 300) + '…' }
    return $body
}

function Test-PublishServer {
    param([Parameter(Mandatory)][string]$Base)

    $url = "$Base/api/health"
    $stamp = [guid]::NewGuid().ToString('N').Substring(0, 8)
    $cfgPath = Join-Path $script:TempDir "probe-$stamp.cfg"
    # Without the parentheses, each concatenation below splits into separate array elements.
    $cfg = @(
        'silent',
        'show-error',
        ('url = "' + $url + '"'),
        'connect-timeout = 15',
        'max-time = 30',
        ('output = "' + (ConvertTo-CurlPath (Join-Path $script:TempDir "probe-$stamp.out")) + '"'),
        'write-out = "%{http_code}"'
    )
    Set-FileTextUtf8 -Path $cfgPath -Text (($cfg -join "`r`n") + "`r`n")
    $res = Invoke-BoundedProcess -FilePath $script:CurlExe `
        -ArgumentList @('--config', (ConvertTo-ProcessArg $cfgPath)) -TimeoutSeconds 60
    Remove-Item -LiteralPath $cfgPath -Force -ErrorAction SilentlyContinue
    foreach ($line in $res.Lines) {
        if ($line.Trim() -match '^(2\d\d)$') { return $true }
    }
    foreach ($line in $res.Lines) {
        $t = $line.Trim()
        if ($t -and $t -notmatch '^\d{3}$') { Write-Info $t }
    }
    return $false
}

function Show-NotesPreflight {
    param([bool]$Publishing)

    Write-Host ''
    Write-Host '   Release notes:' -ForegroundColor White

    if ($NotesHe -or $NotesEn) {
        Write-Ok 'source: -NotesHe/-NotesEn (explicit, the changelog is not read)'
        if ($NotesHe) { Write-Info ("he: {0}" -f (Get-NotesPreview $NotesHe)) }
        if ($NotesEn) { Write-Info ("en: {0}" -f (Get-NotesPreview $NotesEn)) }
        return $false
    }

    $log = Get-ChangelogNotes -Path $DesktopChangelog
    if (-not $log.Ok) {
        $message = Get-ChangelogProblemText -Reason $log.Reason -Path $DesktopChangelog
        if ($Publishing) { Write-Bad $message } else { Write-Warn2 $message }
        return $Publishing
    }

    Write-Ok ("source: CHANGELOG.md [Unreleased], {0} he / {1} en bullet(s)" -f $log.He.Count, $log.En.Count)
    foreach ($bullet in $log.He) { Write-Info "he: - $bullet" }
    foreach ($bullet in $log.En) { Write-Info "en: - $bullet" }
    if ($Publishing -and $script:PublishLive) {
        Write-Info 'on a successful publish these become [<version>] - <date> and a fresh [Unreleased] is written above'
    }
    return $false
}

function Step-Preflight {
    param([bool]$NeedBuildTools)

    Write-Banner 'Preflight'

    $fatal = New-Object System.Collections.ArrayList

    $layoutOk = (Test-Path -LiteralPath $TauriConf) -and (Test-Path -LiteralPath $PackageReleases)
    if ($layoutOk) { Write-Ok "repo root: $RepoRoot" }
    else {
        Write-Bad "not a recognised repo root: $RepoRoot"
        [void]$fatal.Add('repo-layout')
    }

    $desktopVersion = $null
    if (Test-Path -LiteralPath $TauriConf) {
        $desktopVersion = Get-TauriConfVersion
        $tomlVersion = Get-CargoTomlVersion
        if ($desktopVersion -eq $tomlVersion) {
            Write-Ok "desktop version: $desktopVersion (tauri.conf.json = Cargo.toml)"
        }
        else {
            Write-Warn2 "Version mismatch: tauri.conf.json=$desktopVersion, Cargo.toml=$tomlVersion. Worth syncing (-BumpPatch syncs them automatically)."
        }
    }

    $cargoPath = $null
    $vcvars = $null
    $cargoTauri = $null

    if ($NeedBuildTools) {
        $cargoPath = Get-CargoPath
        if ($cargoPath) {
            $cargoVersion = Get-ToolVersion -Exe $cargoPath
            if (-not $cargoVersion) { $cargoVersion = '(version unknown)' }
            Write-Ok "cargo: $cargoVersion"
            Write-Info $cargoPath
        }
        else {
            Write-Bad 'cargo not found'
            [void]$fatal.Add('cargo')
        }

        $vcvars = Get-VcvarsPath
        if ($vcvars) {
            Write-Ok 'MSVC environment (vcvars64.bat) found'
            Write-Info $vcvars
        }
        else {
            Write-Bad 'vcvars64.bat not found: MSVC build tools missing'
            [void]$fatal.Add('msvc')
        }

        if (Test-Path -LiteralPath $SigningKey) {
            $keyLen = (Get-Item -LiteralPath $SigningKey).Length
            if ($keyLen -gt 0) { Write-Ok "signing key: $keyLen bytes" ; Write-Info $SigningKey }
            else {
                Write-Bad "signing key is empty (0 bytes): $SigningKey"
                [void]$fatal.Add('key')
            }
        }
        else {
            Write-Bad "signing key missing: $SigningKey"
            [void]$fatal.Add('key')
        }

        if ($fatal -notcontains 'key') {
            if (Resolve-SigningPassphrase -AllowPrompt) { Write-Ok 'signing key passphrase: supplied (not shown)' }
            else {
                Write-Bad 'signing key passphrase missing'
                [void]$fatal.Add('key-password')
            }
        }

        $cargoTauri = Get-CargoTauriPath
        if (-not $cargoTauri) {
            Write-Bad 'cargo-tauri not found'
            [void]$fatal.Add('tauri-cli')
        }
        else {
            $tauriVersion = [string](Get-ToolVersion -Exe $cargoTauri -ArgList @('tauri', '--version'))
            $verMatch = [regex]::Match($tauriVersion, '(\d+)\.(\d+)\.(\d+)')
            if (-not $verMatch.Success) {
                Write-Bad "cargo-tauri reports no readable version: '$tauriVersion'"
                [void]$fatal.Add('tauri-cli')
            }
            elseif ([int]$verMatch.Groups[1].Value -lt 2 -or ([int]$verMatch.Groups[1].Value -eq 2 -and [int]$verMatch.Groups[2].Value -lt $script:MinTauriCliMinor)) {
                Write-Bad ("cargo-tauri {0} is older than 2.{1}, so installed apps would refuse the update because its signature carries no version" -f $tauriVersion, $script:MinTauriCliMinor)
                [void]$fatal.Add('tauri-cli')
            }
            else {
                Write-Ok "cargo-tauri: $tauriVersion"
            }
            Write-Info $cargoTauri
        }
    }
    else {
        Write-Info 'Build tools not required for this run (-SkipBuild)'
    }

    Write-Host ''
    Write-Host '   Release config:' -ForegroundColor White
    if ($script:RelConfig.Exists) { Write-Ok ("config: {0}" -f $script:RelConfig.Path) }
    else {
        Write-Info ("config: {0} not found, using built-in defaults" -f $script:RelConfig.Path)
        Write-Info ("hint: copy {0} to {1} and the address never has to be typed again" -f $ReleaseConfigExample, $ReleaseConfigLocation.Preferred)
    }
    Write-Ok ("server: {0} ({1})" -f $script:PublishBase, $script:ServerOrigin)
    Write-Info ("channel: {0}" -f $Channel)
    if (-not $script:DoPublish) {
        Write-Info 'this run does not publish (-Publish / -Draft not given), so the server is shown for reference only'
    }

    $notesFatal = Show-NotesPreflight -Publishing ([bool]$script:DoPublish)
    if ($notesFatal) { [void]$fatal.Add('notes') }

    if ($script:DoPublish) {
        Write-Host ''
        Write-Host '   Publishing:' -ForegroundColor White

        $script:CurlExe = Get-CurlPath
        if ($script:CurlExe) { Write-Ok "HTTP client: curl.exe" ; Write-Info $script:CurlExe }
        else {
            Write-Bad 'curl.exe not found.'
            [void]$fatal.Add('http-client')
        }

        Write-Info ("desktop mode: {0}" -f $(if ($script:PublishLive) { 'publish live' } else { 'draft only (-Draft), and the changelog is NOT consumed' }))

        $keyInfo = Get-PublishKeyValue
        if ($keyInfo) {
            $script:PublishKeyValue = $keyInfo.Key
            $script:PublishKeySource = $keyInfo.Source
            Write-Ok ("publish key: from {0}, {1} characters, never printed" -f $keyInfo.Source, $keyInfo.Key.Length)
        }
        else {
            Write-Bad 'publish key not found'
            [void]$fatal.Add('publish-key')
        }

        if ($fatal.Count -eq 0) {
            Write-Act "Checking that $($script:PublishBase) is reachable…"
            if (Test-PublishServer -Base $script:PublishBase) {
                Write-Ok 'server is reachable (GET /api/health)'
            }
            else {
                Write-Bad "cannot reach $($script:PublishBase)/api/health"
                [void]$fatal.Add('server')
            }
        }

    }

    if ($fatal.Count -gt 0) {
        $hints = @()
        if ($fatal -contains 'repo-layout') { $hints += 'Run the script from inside the repo: .\scripts\release.ps1' }
        if ($fatal -contains 'cargo') { $hints += 'Install Rust: https://rustup.rs  (then open a fresh PowerShell)' }
        if ($fatal -contains 'msvc') { $hints += 'Install "Visual Studio Build Tools 2022" with the "Desktop development with C++" workload' }
        if ($fatal -contains 'tauri-cli') {
            $hints += 'Install or update the Tauri CLI: cargo install tauri-cli --version "^2.12.0" --locked --force'
            $hints += 'Keep the quotes: without them cmd eats the ^ and installs exactly 2.12.0.'
        }
        if ($fatal -contains 'key') {
            $hints += 'Signing key missing. Without it no .sig files are produced and auto-updates will not work.'
            $hints += 'Generating a new key is a two-release rotation, not a one-liner: read docs\signing-key.md first.'
            $hints += 'The command there asks for a passphrase twice and writes the key to src-tauri\keys\shesh-updater.key:'
            $hints += '    cargo tauri signer generate -w src-tauri\keys\shesh-updater.key'
        }
        if ($fatal -contains 'key-password') { $hints += (Get-SigningPassphraseHints) }
        if ($fatal -contains 'http-client') {
            $hints += 'curl.exe ships with Windows 10 build 1803 and later. Look for C:\Windows\System32\curl.exe'
        }
        if ($fatal -contains 'publish-key') { $hints += (Get-PublishKeyHints) }
        if ($fatal -contains 'server') {
            $hints += "Check the address: $($script:PublishBase) ($($script:ServerOrigin))"
            $hints += ("Configured targets: {0}" -f ((@($script:RelConfig.Servers.Keys) | Sort-Object | ForEach-Object { "$_ = $($script:RelConfig.Servers[$_])" }) -join '   '))
            $hints += "Pick one with -Target <name>, or override with -Server <url>. Config: $($script:RelConfig.Path)"
            $hints += 'Check your network / VPN, and that the server is up.'
        }
        if ($fatal -contains 'notes') { $hints += (Get-ChangelogHints) }
        Stop-WithMessage -Message 'Preflight failed. Nothing was built.' -Hints $hints
    }

    Write-Host ''
    Write-Ok 'Preflight passed'

    return [PSCustomObject]@{
        CargoPath      = $cargoPath
        Vcvars         = $vcvars
        DesktopVersion = $desktopVersion
    }
}

function New-BuildBatch {
    param(
        [Parameter(Mandatory)][string]$Vcvars,
        [Parameter(Mandatory)][string]$WorkDir,
        [Parameter(Mandatory)][string]$Command,
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$LogPath
    )
    $bat = Join-Path $script:TempDir "$Name.bat"
    $content = @"
@echo off
call "$Vcvars" >nul 2>&1
if errorlevel 1 (
  echo [release.ps1] vcvars64.bat failed>>"$LogPath"
  exit /b 90
)
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
cd /d "$WorkDir"
$Command >>"$LogPath" 2>&1
exit /b %ERRORLEVEL%
"@
    Set-FileTextUtf8 -Path $bat -Text (($content -replace "`r`n", "`n") -replace "`n", "`r`n")
    return $bat
}

function Test-InteractiveSession {
    if ($env:CI) { return $false }
    try { if ([Console]::IsInputRedirected) { return $false } } catch { }
    try { return [Environment]::UserInteractive } catch { return $false }
}

function Get-SigningPassphraseHints {
    return @(
        'The updater signing key is passphrase protected and the passphrase was not supplied.',
        'Set it for this session, without letting it reach the screen or the history file:',
        '    $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host "Signing passphrase" -AsSecureString)))',
        'Or run the release from an interactive PowerShell window and answer the hidden prompt.',
        'The passphrase lives in the password manager, never in the repo and never in a file next to the key.',
        'Runbook, including how to generate a new key and how to rotate it: docs\signing-key.md'
    )
}

function Resolve-SigningPassphrase {
    param([switch]$AllowPrompt)

    if ($null -ne $script:SigningPassphrase) { return $script:SigningPassphrase }

    $fromEnv = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
    if (-not [string]::IsNullOrEmpty($fromEnv)) {
        $script:SigningPassphrase = $fromEnv
        return $script:SigningPassphrase
    }

    if ($AllowPrompt -and (Test-InteractiveSession)) {
        Write-Host ''
        Write-Info 'The updater signing key is passphrase protected. Typing stays hidden and the value is never printed or written to disk.'
        $secure = Read-Host '   Signing key passphrase' -AsSecureString
        $plain = ''
        if ($secure -and $secure.Length -gt 0) {
            $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
            try { $plain = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
            finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
        }
        if (-not [string]::IsNullOrEmpty($plain)) {
            $script:SigningPassphrase = $plain
            return $script:SigningPassphrase
        }
    }

    return ''
}

function Get-RequiredSigningPassphrase {
    $passphrase = Resolve-SigningPassphrase -AllowPrompt
    if (-not [string]::IsNullOrEmpty($passphrase)) { return $passphrase }

    Stop-WithMessage -Message 'No passphrase for the updater signing key, so nothing was signed.' `
        -Hints (Get-SigningPassphraseHints)
}

function Get-SigningEnvironment {
    $signEnv = Get-SigningEnvironmentQuiet
    $keyText = $signEnv.TAURI_SIGNING_PRIVATE_KEY
    Write-Ok ("Signing key loaded ({0} chars, starts with '{1}…')" -f $keyText.Length, $keyText.Substring(0, 12))
    Write-Ok 'Signing passphrase available (never printed)'
    return $signEnv
}

function Get-SigningEnvironmentQuiet {
    return @{
        TAURI_SIGNING_PRIVATE_KEY          = [System.IO.File]::ReadAllText($SigningKey).Trim()
        TAURI_SIGNING_PRIVATE_KEY_PASSWORD = Get-RequiredSigningPassphrase
    }
}

function Step-BuildDesktop {
    param([Parameter(Mandatory)]$Tools, [Parameter(Mandatory)][string]$Version)

    Write-Banner "Building desktop app (signed): v$Version"

    $staleSetupSig = Join-Path $NsisDir "Code Shesh_${Version}_x64-setup.exe.sig"
    if (Test-Path -LiteralPath $staleSetupSig) { Remove-Item -LiteralPath $staleSetupSig -Force -ErrorAction Stop }

    $signEnv = Get-SigningEnvironment

    $buildCommand = 'cargo tauri build'
    Write-Act 'Running: cargo tauri build (inside the MSVC environment)'
    Write-Info "Working directory: $RepoRoot"
    Write-Info ("Timeout: {0} min" -f $BuildTimeoutMinutes)
    Write-Host ''

    $log = Join-Path $script:TempDir 'build-desktop.log'
    $bat = New-BuildBatch -Vcvars $Tools.Vcvars -WorkDir $RepoRoot -Command $buildCommand -Name 'build-desktop' -LogPath $log

    $script:CompileCount = 0
    $handler = {
        param($line)
        $trimmed = $line.Trim()
        if ($trimmed -match '^Compiling\s+(\S+)') {
            $script:CompileCount++
            if ($script:CompileCount -eq 1 -or $script:CompileCount % 10 -eq 0) {
                Write-Host ("     … compiling: {0} crates (last: {1})" -f $script:CompileCount, $Matches[1]) -ForegroundColor DarkGray
            }
            return
        }
        if ($trimmed -match '^(Finished|Building|Bundling|Built|Running|Info|Warn|Downloaded)\b' -or
            $trimmed -match '^\s*(warning|error)\s*(\[|:)' -or
            $trimmed -match 'error(\[E\d+\])?:' -or
            $trimmed -match '(?i)(signature|signing|updater|nsis|makensis)' -or
            $trimmed -match '(?i)finished .* bundles at') {
            Write-Host "     $trimmed" -ForegroundColor DarkGray
        }
    }

    $result = Invoke-BoundedBatch -BatchPath $bat -LogPath $log -Environment $signEnv `
        -TimeoutSeconds ($BuildTimeoutMinutes * 60) -LineHandler $handler -HeartbeatSeconds 30

    Write-Host ''
    Write-Info ("{0} crates compiled" -f $script:CompileCount)
    Write-Info ("Build time: {0:N1} min" -f ($result.Seconds / 60))

    if ($result.TimedOut) {
        Show-LastLines -Lines $result.Lines -Count 20
        Stop-WithMessage -Message "The build exceeded $BuildTimeoutMinutes min and was killed." `
            -Hints @('Allow more time: .\scripts\release.ps1 -BuildTimeoutMinutes 120',
            'Check that no antivirus is scanning target\ and slowing the build down')
    }
    if ($result.ExitCode -ne 0) {
        Show-LastLines -Lines $result.Lines -Count 20
        Stop-WithMessage -Message "Build failed with exit code $($result.ExitCode). Full output is above." `
            -Hints (Get-FailureHints -Lines $result.Lines)
    }

    Write-Ok 'Build finished successfully'
    return $result
}

function Step-VerifySignatures {
    param([Parameter(Mandatory)][string]$Version)

    Write-Banner 'Verify updater signatures'

    $setup = Join-Path $NsisDir "Code Shesh_${Version}_x64-setup.exe"
    $setupSig = "$setup.sig"

    if (-not (Test-Path -LiteralPath $setup)) {
        Stop-WithMessage -Message "NSIS setup not found after the build: $setup" `
            -Hints @('The build may have ended with an undetected error. Re-run and read the output.')
    }
    $setupInfo = Get-Item -LiteralPath $setup
    Write-Ok ("setup: {0} ({1})" -f $setupInfo.Name, (Format-Size $setupInfo.Length))

    if (-not (Test-Path -LiteralPath $setupSig)) {
        Stop-WithMessage -Message 'No updater signature (.sig) for the installer. Without it auto-updates cannot work at all.' `
            -Hints @(
            'Check that bundle.createUpdaterArtifacts = true in tauri.conf.json',
            'Check that TAURI_SIGNING_PRIVATE_KEY holds the file contents (not a path)',
            'Check that TAURI_SIGNING_PRIVATE_KEY_PASSWORD carries the key passphrase',
            'Never re-set the signing variables inside cmd, because that corrupts the base64',
            "Sign by hand (the CLI asks for the passphrase, input hidden): cargo tauri signer sign -f `"$SigningKey`" --app-version $Version `"$setup`"")
    }
    $sigInfo = Get-Item -LiteralPath $setupSig
    Write-Ok ("signature: {0} ({1} bytes)" -f $sigInfo.Name, $sigInfo.Length)
    if ($sigInfo.Length -lt 32) {
        Add-Problem "Signature file $($sigInfo.Name) is suspiciously small ($($sigInfo.Length) bytes). Check it."
    }

    Write-Host ''
    Write-Info 'Note: in Tauri v2 the NSIS installer is also the update artifact, and its signature is what verifies the update.'
    return $setup
}

function Invoke-SignFile {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)]$Tools,
        [string]$Label = 'the file'
    )

    $sigPath = "$Path.sig"

    Write-Act "Signing $Label…"
    $stamp = [guid]::NewGuid().ToString('N').Substring(0, 6)
    $command = "cargo tauri signer sign --app-version `"$Version`" `"$Path`""
    $log = Join-Path $script:TempDir "sign-$stamp.log"
    $bat = New-BuildBatch -Vcvars $Tools.Vcvars -WorkDir $SrcTauri -Command $command -Name "sign-$stamp" -LogPath $log
    $res = Invoke-BoundedBatch -BatchPath $bat -LogPath $log -Environment (Get-SigningEnvironmentQuiet) -TimeoutSeconds 120

    if ($res.TimedOut) {
        Write-Warn2 "Signing $Label hung and was killed after 2 min."
        return $null
    }

    if ($res.ExitCode -ne 0) {
        Show-LastLines -Lines $res.Lines -Count 12
        Write-Warn2 "Signing $Label failed (exit code $($res.ExitCode))."
        return $null
    }

    if (Test-Path -LiteralPath $sigPath) {
        $info = Get-Item -LiteralPath $sigPath
        Write-Ok ("signature: {0} ({1} bytes)" -f $info.Name, $info.Length)
        return $sigPath
    }
    Write-Warn2 "No .sig file was produced for $Label."
    return $null
}

function Step-PortableZip {
    param([Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)]$Tools)

    Write-Banner 'Package portable ZIP'

    if (-not (Test-Path -LiteralPath $PortableScript)) {
        Write-Warn2 "Script not found: $PortableScript. Skipping."
        return
    }

    $zipPath = Join-Path $BundleDir "CodeShesh-portable-$Version.zip"

    if (Test-Path -LiteralPath "$zipPath.sig") { Remove-Item -LiteralPath "$zipPath.sig" -Force -ErrorAction Stop }
    Write-Act 'Running scripts\package-portable.ps1…'
    & $PortableScript | ForEach-Object { Write-Info $_ }

    if (-not (Test-Path -LiteralPath $zipPath)) {
        Write-Warn2 "The portable ZIP was not created: $zipPath"
        return
    }
    $info = Get-Item -LiteralPath $zipPath
    Write-Ok ("{0} ({1})" -f $info.Name, (Format-Size $info.Length))

    [void](Invoke-SignFile -Path $zipPath -Version $Version -Tools $Tools -Label 'the portable ZIP')
}

function Step-Organize {
    Write-Banner 'Organise artifacts into releases\'

    Write-Act 'Running scripts\package-releases.ps1…'

    try {
        & $PackageReleases | ForEach-Object { Write-Host "     $_" -ForegroundColor DarkGray }
    }
    catch {
        if ($script:DoPublish) {
            Stop-WithMessage -Message 'package-releases.ps1 failed, so the files in releases may still be from an earlier build. Nothing was published.' `
                -Detail $_.Exception.Message
        }
        Add-Problem "package-releases.ps1 failed: $($_.Exception.Message)"
    }
}

function Step-Publish {
    param([Parameter(Mandatory)][string]$Version)

    Write-Banner ("Publish to {0}: v{1} ({2})" -f $script:PublishBase, $Version, $Channel)

    $dir = Join-Path (Join-Path $ReleasesRoot 'desktop') $Version
    $setup = Join-Path $dir "Code-Shesh-Setup-$Version.exe"
    $setupSig = "$setup.sig"
    $portable = Join-Path $dir "Code-Shesh-Portable-$Version.zip"
    $portableSig = "$portable.sig"

    if (-not (Test-Path -LiteralPath $setup)) {
        Stop-WithMessage -Message "Nothing to publish: the installer is missing." `
            -Detail $setup `
            -Hints @('Build first (drop -SkipBuild), or check that the version number matches the files in releases\desktop\.')
    }
    if (-not (Test-Path -LiteralPath $setupSig)) {
        Stop-WithMessage -Message 'Refusing to publish an installer without its updater signature.' `
            -Detail $setupSig `
            -Hints @('Without the .sig no existing user can auto-update to this release.',
            'Re-run the build with the signing key present, then publish.')
    }
    $setupInfo = Get-Item -LiteralPath $setup
    Write-Ok ("installer : {0} ({1})" -f $setupInfo.Name, (Format-Size $setupInfo.Length))

    $hasPortable = (Test-Path -LiteralPath $portable) -and (Test-Path -LiteralPath $portableSig)
    if ($hasPortable) {
        $portableInfo = Get-Item -LiteralPath $portable
        Write-Ok ("portable  : {0} ({1})" -f $portableInfo.Name, (Format-Size $portableInfo.Length))
    }
    elseif (Test-Path -LiteralPath $portable) {
        Write-Warn2 'The portable ZIP has no .sig, so it will NOT be uploaded (an unsigned artifact cannot be verified).'
    }
    else {
        Write-Warn2 'No portable ZIP for this version. Publishing the installer only.'
    }

    $uploadedSigs = @($setupSig)
    if ($hasPortable) { $uploadedSigs += $portableSig }
    foreach ($sig in $uploadedSigs) {
        $signed = Get-SignedVersion -SigPath $sig
        if ($signed -cne $Version) {
            Stop-WithMessage -Message "This signature does not carry version $Version, so installed apps would refuse the update." `
                -Detail ("{0}: {1}" -f $sig, $(if ($signed) { "signed as $signed" } else { 'no signed version' })) `
                -Hints @('Install cargo-tauri 2.12.0 or later: cargo install tauri-cli --version "^2.12.0" --locked --force',
                'Then build again, or sign the file again with --app-version.')
        }
    }

    $notes = Get-PublishNotes
    $script:PublishNotes = $notes
    $script:NotesFromChangelog = [bool]$notes.FromChangelog
    Write-Ok ("release notes: {0}" -f $notes.Source)
    if ($notes.He) { foreach ($line in ($notes.He -split "`r?`n")) { Write-Info "he: $line" } }
    else { Write-Warn2 'No Hebrew release notes. Hebrew users will see the English text.' }
    if ($notes.En) { foreach ($line in ($notes.En -split "`r?`n")) { Write-Info "en: $line" } }
    else { Write-Warn2 'No English release notes. English users will see the Hebrew text.' }

    Write-Host ''
    Write-Act "Creating the release on the server…"
    $createBody = @{ version = $Version; channel = $Channel }
    $createFile = New-JsonBodyFile -Body $createBody
    $create = Invoke-PublishApi -Url "$($script:PublishBase)/api/v1/desktop/publish/version" -JsonFile $createFile -TimeoutSeconds 60

    if ($create.Status -eq 409) {
        Stop-WithMessage -Message "Version $Version ($Channel) is already published on $($script:PublishBase)." `
            -Detail 'A shipped release is never overwritten, because installed clients already trust its signature.' `
            -Hints @('Bump and cut a new one:  .\scripts\release.ps1 -BumpPatch -Publish',
            "The local files in releases\desktop\$Version were not touched.")
    }
    Assert-PublishOk -Response $create -What 'create the release'

    $row = $create.Json.version
    $versionId = [int]$row.id
    if ($create.Json.reused) {
        Write-Ok "Re-used the existing draft (id $versionId). A previous attempt had already created it."
    }
    else {
        Write-Ok "Draft created (id $versionId)"
    }

    Write-Host ''
    $uploadMb = [math]::Round($setupInfo.Length / 1MB, 1)
    if ($hasPortable) { $uploadMb += [math]::Round((Get-Item -LiteralPath $portable).Length / 1MB, 1) }
    Write-Act ("Uploading artifacts ({0:N1} MB)… this is the slow part." -f $uploadMb)

    $fields = New-Object System.Collections.ArrayList
    [void]$fields.Add('setup=@' + (ConvertTo-CurlPath $setup))
    [void]$fields.Add('setup_sig=' + ([System.IO.File]::ReadAllText($setupSig).Trim()))
    if ($hasPortable) {
        [void]$fields.Add('portable=@' + (ConvertTo-CurlPath $portable))
        [void]$fields.Add('portable_sig=' + ([System.IO.File]::ReadAllText($portableSig).Trim()))
    }

    $upload = Invoke-PublishApi -Url "$($script:PublishBase)/api/v1/desktop/publish/version/$versionId/files" `
        -FormFields $fields.ToArray() -TimeoutSeconds 1800
    Assert-PublishOk -Response $upload -What 'upload the artifacts'

    $uploaded = $upload.Json
    if ($uploaded.portable_url -and -not $hasPortable) {
        Stop-WithMessage -Message 'The draft still holds a portable ZIP from an earlier attempt, which this run did not replace.' `
            -Detail $uploaded.portable_url `
            -Hints @('Delete the draft in the admin page and publish again, or build the portable ZIP so this run replaces it.')
    }
    Write-Ok ("installer stored: {0}" -f $uploaded.setup_url)
    Write-Ok ("installer signature accepted: {0}" -f $(if ($uploaded.has_setup_signature) { 'yes' } else { 'NO' }))
    if ($uploaded.portable_url) {
        Write-Ok ("portable stored: {0}" -f $uploaded.portable_url)
        Write-Ok ("portable signature accepted: {0}" -f $(if ($uploaded.has_portable_signature) { 'yes' } else { 'NO' }))
    }
    if (-not $uploaded.has_setup_signature) {
        Stop-WithMessage -Message 'The server did not accept the installer signature.' `
            -Detail 'Publishing now would ship a release no client can verify.' `
            -Hints @("Check that $setupSig holds the base64 signature produced by the build.")
    }

    Write-Host ''
    $finalBody = @{ notes_he = $notes.He; notes_en = $notes.En; publish = $script:PublishLive }
    if ($MinSupported) {
        $finalBody['min_supported_version'] = $MinSupported
        Write-Info "min_supported_version = $MinSupported (older versions will be force-updated)"
    }
    $finalFile = New-JsonBodyFile -Body $finalBody
    if ($script:PublishLive) { Write-Act 'Publishing…' } else { Write-Act 'Saving as a draft (-Draft)…' }

    $final = Invoke-PublishApi -Url "$($script:PublishBase)/api/v1/desktop/publish/version/$versionId/finalize" `
        -JsonFile $finalFile -TimeoutSeconds 120
    if ($final.Status -eq 409) {
        Stop-WithMessage -Message "Version $Version ($Channel) was published by someone else while this run was uploading." `
            -Hints @('Check /admin/desktop on the server before re-running.')
    }
    Assert-PublishOk -Response $final -What 'publish the release'

    $done = $final.Json
    $urls = @{
        Setup    = "$($script:PublishBase)/api/v1/desktop/download/$versionId`?kind=setup"
        Portable = $(if ($done.portable_url) { "$($script:PublishBase)/api/v1/desktop/download/$versionId`?kind=portable" } else { '' })
    }
    $script:PublishResult = @{
        Id       = $versionId
        Version  = [string]$done.version
        Channel  = [string]$done.channel
        Status   = [string]$done.status
        Live     = ($done.status -eq 'published')
        Reused   = [bool]$create.Json.reused
        Urls     = $urls
        Server   = $script:PublishBase
    }

    if ($script:PublishResult.Live) {
        Write-Ok ("Published: version {0} ({1}) is live, server status '{2}'" -f $done.version, $done.channel, $done.status)
    }
    else {
        Write-Ok ("Saved: version {0} ({1}), server status '{2}'" -f $done.version, $done.channel, $done.status)
        Write-Warn2 "Version $($done.version) is a DRAFT on $($script:PublishBase). No user can see it until it is published in /admin/desktop."
    }

    Write-Host ''
    Update-ChangelogAfterPublish -Version $Version
}

function Update-ChangelogAfterPublish {
    param([Parameter(Mandatory)][string]$Version)

    if (-not $script:PublishResult -or -not $script:PublishResult.Live) {
        if ($script:NotesFromChangelog) {
            Write-Info 'changelog: left untouched, because this was a draft, not a publish.'
        }
        return
    }
    if (-not $script:NotesFromChangelog) {
        if (Test-Path -LiteralPath $DesktopChangelog) {
            $log = Get-ChangelogNotes -Path $DesktopChangelog
            if ($log.He.Count -gt 0 -or $log.En.Count -gt 0) {
                Write-Warn2 'CHANGELOG.md [Unreleased] has entries but the notes came from elsewhere. It was NOT consumed, and those entries now belong to the next release.'
            }
        }
        return
    }

    $date = Get-Date -Format 'yyyy-MM-dd'
    $result = Update-ChangelogForRelease -Path $DesktopChangelog -Version $Version -Date $date
    if ($result.Ok) {
        Write-Ok ("changelog: [Unreleased] -> [{0}] - {1}, fresh [Unreleased] added above" -f $Version, $date)
        Write-Info $DesktopChangelog
        [void]$script:Notes.Add("CHANGELOG.md rolled over to [$Version] - $date.")
    }
    else {
        Write-Warn2 ("changelog was NOT updated ({0}). Rename [Unreleased] to [{1}] - {2} by hand." -f $result.Reason, $Version, $date)
    }
}

function Get-NotesPreview {
    param([string]$Text)
    $one = ($Text -replace '\s+', ' ').Trim()
    if ($one.Length -gt 60) { return $one.Substring(0, 60) + '…' }
    return $one
}

function Assert-PublishOk {
    param([Parameter(Mandatory)]$Response, [Parameter(Mandatory)][string]$What)

    $status = [int]$Response.Status
    if ($status -ge 200 -and $status -lt 300 -and $Response.Json) { return }

    $detail = Get-ApiErrorDetail -Response $Response

    if ($status -eq 0) {
        Stop-WithMessage -Message "Could not reach $($script:PublishBase) to $What." -Detail $detail `
            -Hints @('Check the network and that the server is up, then re-run. A half-finished release is re-runnable: the draft is re-used, not duplicated.')
    }
    if ($status -eq 401) {
        Stop-WithMessage -Message "The server rejected the publish key ($detail)." `
            -Detail "Key source: $($script:PublishKeySource)" `
            -Hints (Get-PublishKeyHints)
    }
    if ($status -eq 429) {
        Stop-WithMessage -Message 'Rate limited by the server (30 publish requests per hour per IP).' `
            -Hints @('Wait an hour, or publish from a different network.')
    }
    if ($status -eq 404) {
        Stop-WithMessage -Message "The publish API was not found on $($script:PublishBase)." `
            -Detail $detail `
            -Hints @('Check -Server. Production is https://shesh.net.',
            'If the address is right, the server may be older than the publish API.')
    }
    if ($status -eq 413) {
        Stop-WithMessage -Message 'The server refused the upload: the artifact is too large.' -Detail $detail
    }
    Stop-WithMessage -Message ("Failed to $What. The server answered HTTP $status ($detail).") `
        -Hints @("Nothing local changed; the files in releases\ are intact and can be re-published or uploaded by hand in /admin/desktop.")
}

function Step-Summary {
    Write-Banner 'Summary'

    $rows = New-Object System.Collections.ArrayList
    $sigMissingRequired = New-Object System.Collections.ArrayList
    $sigMissingOptional = New-Object System.Collections.ArrayList
    $sigFound = New-Object System.Collections.ArrayList
    $folders = New-Object System.Collections.ArrayList

    $version = Get-TauriConfVersion
    $dir = Join-Path (Join-Path $ReleasesRoot 'desktop') $version
    [void]$folders.Add($dir)
    if (-not (Test-Path -LiteralPath $dir)) {
        Add-Problem "Folder was not created: $dir"
    }
    else {
        foreach ($file in (Get-ChildItem -LiteralPath $dir -File | Sort-Object Name)) {
            [void]$rows.Add([PSCustomObject]@{
                    Product = 'desktop'
                    Version = $version
                    File    = $file.Name
                    Size    = (Format-Size $file.Length)
                    SHA256  = (Get-ShortHash -Path $file.FullName)
                })
        }
        $setupSig = Join-Path $dir "Code-Shesh-Setup-$version.exe.sig"
        $portableSig = Join-Path $dir "Code-Shesh-Portable-$version.zip.sig"
        if (Test-Path -LiteralPath $setupSig) { [void]$sigFound.Add((Get-Item -LiteralPath $setupSig)) }
        else { [void]$sigMissingRequired.Add((Split-Path -Leaf $setupSig)) }
        if (Test-Path -LiteralPath $portableSig) { [void]$sigFound.Add((Get-Item -LiteralPath $portableSig)) }
        else { [void]$sigMissingOptional.Add((Split-Path -Leaf $portableSig)) }
    }

    Write-Host '   Every distributable:' -ForegroundColor White
    if ($rows.Count -gt 0) {
        $rows | Format-Table -AutoSize | Out-String -Width 200 | Write-Host
    }
    else {
        Write-Warn2 'No files found in releases\. Something went wrong.'
    }

    Write-Host '   Files are in:' -ForegroundColor White
    foreach ($f in $folders) { Write-Host "     $f" -ForegroundColor Cyan }

    Write-Host ''
    Write-Host '   Updater signatures:' -ForegroundColor White
    foreach ($sig in $sigFound) {
        Write-Host ("     ✓ {0}  ({1} bytes)" -f $sig.Name, $sig.Length) -ForegroundColor Green
    }
    if ($sigMissingRequired.Count -gt 0) {
        Write-Host ''
        Write-Host ('*' * 74) -ForegroundColor Red
        Write-Host '   WARNING! The installer updater signature is missing:' -ForegroundColor Red
        foreach ($m in $sigMissingRequired) { Write-Host "     ✗ $m" -ForegroundColor Red }
        Write-Host '   Without this file the auto-updater cannot verify the release and no user will be updated.' -ForegroundColor Red
        Write-Host ('*' * 74) -ForegroundColor Red
        [void]$script:Problems.Add("Missing signature: $($sigMissingRequired -join ', ')")
    }
    foreach ($m in $sigMissingOptional) {
        Write-Host "     ! $m missing. The portable build still works as a manual download, but not as an auto-update target." -ForegroundColor Yellow
    }
    if ($sigMissingRequired.Count -eq 0 -and $sigMissingOptional.Count -eq 0) {
        Write-Host '   ✓ All updater signatures present, so auto-updates will work.' -ForegroundColor Green
    }

    if ($script:PublishResult) {
        $pr = $script:PublishResult
        Write-Host ''
        Write-Host '   Publishing:' -ForegroundColor White
        $where = if ($script:PublishTarget) { "$($pr.Server) [$($script:PublishTarget)]" } else { $pr.Server }
        if ($pr.Live) {
            Write-Host ("     ✓ Published to {0}: version {1} ({2})" -f $where, $pr.Version, $pr.Channel) -ForegroundColor Green
        }
        else {
            Write-Host ("     ! Saved to {0} as a DRAFT: version {1} ({2}), not visible to users yet" -f $where, $pr.Version, $pr.Channel) -ForegroundColor Yellow
            Write-Host '       CHANGELOG.md was left untouched, because a draft never consumes [Unreleased].' -ForegroundColor Gray
        }
        Write-Host '   Public download URLs:' -ForegroundColor White
        Write-Host ("     setup    {0}" -f $pr.Urls.Setup) -ForegroundColor Cyan
        if ($pr.Urls.Portable) { Write-Host ("     portable {0}" -f $pr.Urls.Portable) -ForegroundColor Cyan }
        else { Write-Host '     portable (not published for this version)' -ForegroundColor DarkGray }
    }

    Write-Host ''
    Write-Rule
    Write-Host '   NEXT STEPS' -ForegroundColor White
    Write-Rule
    Write-Host '   Desktop app:' -ForegroundColor Cyan
    if ($script:PublishResult -and $script:PublishResult.Live) {
        Write-Host '     Nothing to do. The release is live and existing installs will update themselves.' -ForegroundColor White
        Write-Host ("     Review it at {0}/admin/desktop" -f $script:PublishResult.Server) -ForegroundColor Gray
    }
    elseif ($script:PublishResult) {
        Write-Host ("     Open {0}/admin/desktop and publish the draft when it looks right." -f $script:PublishResult.Server) -ForegroundColor White
    }
    else {
        Write-Host '     Publish it in one command:  .\scripts\release.ps1 -SkipBuild -Publish' -ForegroundColor White
        Write-Host ("     (notes come from CHANGELOG.md [Unreleased]; the server comes from {0}; add -Target prod for production)" -f (Split-Path -Leaf $script:RelConfig.Path)) -ForegroundColor Gray
        Write-Host '     Or by hand: /admin/desktop → create a new version → upload the version files → publish' -ForegroundColor Gray
        Write-Host '     (upload the .sig files too, without them there are no auto-updates)' -ForegroundColor Gray
    }

    if ($script:Notes.Count -gt 0) {
        Write-Host ''
        Write-Host '   Notes:' -ForegroundColor Yellow
        foreach ($n in $script:Notes) { Write-Host "     - $n" -ForegroundColor Yellow }
    }

    Write-Host ''
    Write-Rule
    if ($script:Problems.Count -gt 0) {
        Write-Host ("   Finished with {0} problem(s)" -f $script:Problems.Count) -ForegroundColor Red
        foreach ($p in $script:Problems) { Write-Host "     ✗ $p" -ForegroundColor Red }
    }
    else {
        Write-Host '   ✓ All good' -ForegroundColor Green
    }
    Write-Host ("   Total run time: {0:N1} min" -f ($script:Watch.Elapsed.TotalMinutes)) -ForegroundColor Gray
    Write-Rule
    Write-Host ''
}

try {
    if ($BumpPatch -and $BumpMinor) {
        Stop-WithMessage -Message '-BumpPatch and -BumpMinor cannot be combined. Pick one.'
    }

    if (-not $script:RelConfig.Ok) {
        Stop-WithMessage -Message 'The release config could not be read.' `
            -Detail $script:RelConfig.Error `
            -Hints @("Fix the JSON in $($script:RelConfig.Path), or delete the file to fall back to built-in defaults.",
            "A known-good template is committed at $ReleaseConfigExample")
    }

    $resolved = Resolve-ReleaseServer -Config $script:RelConfig -Server $Server -Target $Target
    if (-not $resolved.Ok) {
        Stop-WithMessage -Message $resolved.Error `
            -Hints @("Config: $($script:RelConfig.Path)",
            ("Known targets: {0}" -f ((@($script:RelConfig.Servers.Keys) | Sort-Object | ForEach-Object { "$_ = $($script:RelConfig.Servers[$_])" }) -join '   ')),
                'Or bypass the config entirely with -Server <url>.')
    }
    $script:PublishBase = $resolved.Url
    $script:PublishTarget = $resolved.Target
    $script:ServerOrigin = $resolved.Origin

    if ($Channel) {
        $Channel = $Channel.Trim().ToLowerInvariant()
        if ($Channel -ne 'stable' -and $Channel -ne 'beta') {
            Stop-WithMessage -Message "-Channel must be 'stable' or 'beta' (got '$Channel')."
        }
    }
    else {
        $Channel = $script:RelConfig.DefaultChannel
    }

    $script:PublishLive = (-not $Draft)
    $script:DoPublish = ($Publish -or $Draft)

    if ($script:DoPublish) {
        if ($script:PublishBase -notmatch '^https?://') {
            Stop-WithMessage -Message "The target server must be a full URL starting with http:// or https:// (got '$($script:PublishBase)')." `
                -Detail "Source: $($script:ServerOrigin)" `
                -Hints @('By name:  -Target dev   /   -Target prod',
                'By URL:   -Server http://localhost:8091',
                "Config:   $($script:RelConfig.Path)")
        }

        if ($script:PublishTarget -eq 'prod' -and -not $resolved.Explicit) {
            Stop-WithMessage -Message 'Refusing to publish to production without being told to.' `
                -Detail "The resolved server is $($script:PublishBase) ($($script:ServerOrigin)), which is the 'prod' target." `
                -Hints @('Say it out loud:            -Target prod',
                'Or publish to the dev stack: -Target dev',
                'This guard exists because a production release reaches every installed client and can never be taken back.')
        }

        if ($script:PublishBase -match '^http://' -and $script:PublishBase -notmatch '^http://(localhost|127\.0\.0\.1)') {
            Write-Host ''
            Write-Host '   ! The target uses plain http://, so the publish key will travel unencrypted.' -ForegroundColor Yellow
        }
    }

    $buildDesktop = -not $SkipBuild
    $bumpKind = ''
    if ($BumpPatch) { $bumpKind = 'patch' }
    if ($BumpMinor) { $bumpKind = 'minor' }
    if ($bumpKind -and -not $buildDesktop) {
        Write-Host ''
        Write-Host '   ! -Bump* ignored: this run does not build the desktop app.' -ForegroundColor Yellow
        $bumpKind = ''
    }

    $script:StepTotal = 1
    if ($bumpKind) { $script:StepTotal++ }
    if ($buildDesktop) { $script:StepTotal += 3 }
    $script:StepTotal += 1
    if ($script:DoPublish) { $script:StepTotal++ }
    $script:StepTotal += 1

    Write-Host ''
    Write-Host '###########################################################################' -ForegroundColor Magenta
    Write-Host '#   Code Shesh: one-command release                                       #' -ForegroundColor Magenta
    Write-Host '###########################################################################' -ForegroundColor Magenta
    Write-Host ("   repo    : {0}" -f $RepoRoot) -ForegroundColor Gray
    Write-Host ("   mode    : desktop{0}{1}" -f $(if ($SkipBuild) { ' (no build)' } else { '' }), $(if ($bumpKind) { " (+bump $bumpKind)" } else { '' })) -ForegroundColor Gray
    if ($script:DoPublish) {
        Write-Host ("   publish : {0} ({1})  channel {2}  ({3})" -f $script:PublishBase, $script:ServerOrigin, $Channel, $(if ($script:PublishLive) { 'live' } else { 'draft only' })) -ForegroundColor Gray
    }
    Write-Host ("   started : {0}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) -ForegroundColor Gray

    $tools = Step-Preflight -NeedBuildTools $buildDesktop

    if ($bumpKind) { [void](Step-VersionBump -Kind $bumpKind) }

    $desktopVersion = Get-TauriConfVersion

    if ($buildDesktop) {
        [void](Step-BuildDesktop -Tools $tools -Version $desktopVersion)
        [void](Step-VerifySignatures -Version $desktopVersion)
        Step-PortableZip -Version $desktopVersion -Tools $tools
    }
    else {
        Write-Host ''
        Write-Host '   ! -SkipBuild: skipping the build, only organising the existing artifacts.' -ForegroundColor Yellow
    }

    Step-Organize

    if ($script:DoPublish) { Step-Publish -Version $desktopVersion }

    Step-Summary

    $debugDir = Join-Path $RepoRoot 'src-tauri\target\debug'
    if (Test-Path $debugDir) {
        try {
            $debugBytes = (Get-ChildItem $debugDir -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
            Remove-Item $debugDir -Recurse -Force -ErrorAction Stop
            Write-Host ("   ✓ cleaned cargo debug artifacts: {0:N1} GB freed (src-tauri\target\debug)" -f ($debugBytes / 1GB)) -ForegroundColor Green
        }
        catch {
            Write-Host "   ! could not fully clean target\debug (a file may be in use) - harmless, will retry next release" -ForegroundColor Yellow
        }
    }

    Remove-TempDir
    if ($script:Problems.Count -gt 0) { exit 1 }
    exit 0
}
catch {
    Write-Host ''
    Write-Host ('!' * 74) -ForegroundColor Red
    Write-Host "   Unexpected error:" -ForegroundColor Red
    Write-Host "   $($_.Exception.Message)" -ForegroundColor Red
    if ($_.ScriptStackTrace) {
        foreach ($line in ($_.ScriptStackTrace -split "`n")) { Write-Host "   $line" -ForegroundColor DarkYellow }
    }
    Write-Host ('!' * 74) -ForegroundColor Red
    Write-Host ''
    Remove-TempDir
    exit 1
}
