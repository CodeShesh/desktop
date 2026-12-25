#Requires -Version 7
<#
.SYNOPSIS
  Builds, signs, verifies and publishes a Code Shesh desktop release.

.DESCRIPTION
  The release workflow (.github/workflows/release.yml) runs each mode as its
  own step, and docs/desktop/releasing.md in GlikMedia/Shesh describes the flow. Every mode works on one
  artifact directory that holds the installer, the portable zip and their
  updater signatures.

  Build    Builds the app without signing, into a directory that must not exist yet.
  Sign     Signs both files with tauri-cli. The key and its password come from
           TAURI_SIGNING_PRIVATE_KEY (or TAURI_SIGNING_PRIVATE_KEY_PATH) and
           TAURI_SIGNING_PRIVATE_KEY_PASSWORD.
  Verify   Checks both signatures with minisign against the updater public key
           in tauri.conf.json, and checks the version they were signed for.
  Publish  Verifies again, then uploads both files to the server and publishes
           the version. The publish key comes from SHESH_PUBLISH_KEY.

.EXAMPLE
  pwsh -File scripts/release.ps1 -Mode Publish -Target prod -ArtifactDir $dir -Minisign $exe -Server $env:SHESH_SERVER_URL
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Build', 'Sign', 'Verify', 'Publish')][string]$Mode,
    [Parameter(Mandatory)][string]$ArtifactDir,
    [string]$Minisign,
    [string]$Server,
    [ValidateSet('dev', 'prod')][string]$Target,
    [int]$DevRun,
    [AllowEmptyString()][string]$DevTitle = ''
)

$ErrorActionPreference = 'Stop'

$ScriptsDir = $PSScriptRoot
$RepoRoot = Split-Path -Parent $ScriptsDir
. (Join-Path $ScriptsDir 'lib\changelog.ps1')
. (Join-Path $ScriptsDir 'lib\updater-signature.ps1')
. (Join-Path $ScriptsDir 'lib\release.ps1')

function Get-ReleaseNotes {
    param([Parameter(Mandatory)][string]$Version)

    if ($script:DevBuild) { return Get-DevReleaseNotes -Version $Version -Title $DevTitle }
    $changelog = Join-Path $RepoRoot 'CHANGELOG.md'
    $notes = Get-ChangelogNotes -Path $changelog -Section $Version
    if (-not $notes.Ok) { throw (Get-ChangelogProblemText -Reason $notes.Reason -Path $changelog -Section $Version) }
    return $notes
}

function Set-DevBuildVersion {
    param([Parameter(Mandatory)][string]$Version)

    Set-ReleaseVersion -RepoRoot $RepoRoot -Version $Version
    Push-Location (Join-Path $RepoRoot 'src-tauri')
    try {
        & cargo update --workspace
        if ($LASTEXITCODE -ne 0) { throw "cargo update --workspace failed with exit code $LASTEXITCODE." }
    }
    finally {
        Pop-Location
    }
    Write-Host "Building the dev version $Version"
}

function Invoke-Build {
    param([Parameter(Mandatory)][string]$Version)

    if (Test-Path -LiteralPath $ArtifactDir) { throw 'The artifact directory already exists. Each build needs a fresh one.' }
    [void](Get-ReleaseNotes -Version $Version)
    if ($script:DevBuild) { Set-DevBuildVersion -Version $Version }

    Push-Location $RepoRoot
    try {
        & cargo tauri build --no-sign --ci -- --locked
        if ($LASTEXITCODE -ne 0) { throw "cargo tauri build failed with exit code $LASTEXITCODE." }
    }
    finally {
        Pop-Location
    }

    $setup, $portable = Get-ReleaseArtifacts -ArtifactDir $ArtifactDir -Version $Version
    [void](New-Item -ItemType Directory -Path $ArtifactDir)
    Copy-Item -LiteralPath (Join-Path $RepoRoot "src-tauri\target\release\bundle\nsis\Code Shesh_${Version}_x64-setup.exe") -Destination $setup
    & (Join-Path $ScriptsDir 'package-portable.ps1') -OutDir $ArtifactDir
    Move-Item -LiteralPath (Join-Path $ArtifactDir "CodeShesh-portable-$Version.zip") -Destination $portable
    Write-Host "Built $(Split-Path -Leaf $setup) and $(Split-Path -Leaf $portable)"
}

function Invoke-Sign {
    param([Parameter(Mandatory)][string]$Version)

    if (-not $env:TAURI_SIGNING_PRIVATE_KEY -and -not $env:TAURI_SIGNING_PRIVATE_KEY_PATH) {
        throw 'Set TAURI_SIGNING_PRIVATE_KEY (or TAURI_SIGNING_PRIVATE_KEY_PATH) before signing.'
    }
    if (-not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) { throw 'Set TAURI_SIGNING_PRIVATE_KEY_PASSWORD before signing.' }
    if ($env:TAURI_SIGNING_PRIVATE_KEY) { $env:TAURI_SIGNING_PRIVATE_KEY = $env:TAURI_SIGNING_PRIVATE_KEY.Trim() }

    foreach ($file in Get-ReleaseArtifacts -ArtifactDir $ArtifactDir -Version $Version) {
        $name = Split-Path -Leaf $file
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "$name is missing." }
        Remove-Item -LiteralPath "$file.sig" -Force -ErrorAction SilentlyContinue
        $signed = Invoke-HiddenProcess -FilePath 'cargo' -Arguments @('tauri', 'signer', 'sign', '--app-version', $Version, $file)
        if ($signed.ExitCode -ne 0 -or -not (Test-Path -LiteralPath "$file.sig" -PathType Leaf)) {
            throw "Signing $name failed with exit code $($signed.ExitCode). $(Get-SigningFailureHint ($signed.Output + $signed.Error))"
        }
        Write-Host "Signed $name"
    }
}

function Invoke-Verify {
    param([Parameter(Mandatory)][string]$Version)

    if (-not $Minisign -or -not (Test-Path -LiteralPath $Minisign -PathType Leaf)) { throw 'Pass -Minisign with the path to minisign.exe.' }
    $conf = Get-Content -LiteralPath (Join-Path $RepoRoot 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
    $work = Join-Path ([System.IO.Path]::GetTempPath()) ('desktop-verify-' + [guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $work)
    try {
        foreach ($file in Get-ReleaseArtifacts -ArtifactDir $ArtifactDir -Version $Version) {
            Test-UpdaterSignature -Minisign $Minisign -File $file -PubkeyBase64 $conf.plugins.updater.pubkey -Version $Version -WorkDir $work
            Write-Host "Verified $(Split-Path -Leaf $file)"
        }
    }
    finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Invoke-Publish {
    param([Parameter(Mandatory)][string]$Version)

    if (-not $Target) { throw 'Pass -Target dev or -Target prod to publish.' }
    $baseUrl = ConvertTo-ReleaseServer $Server
    if (-not (Test-PublishKeyFormat $env:SHESH_PUBLISH_KEY)) {
        throw 'SHESH_PUBLISH_KEY is missing or is not a Shesh publish key. Create one in /admin/desktop on the target server.'
    }
    $notes = Get-ReleaseNotes -Version $Version
    Invoke-Verify -Version $Version

    $setup, $portable = Get-ReleaseArtifacts -ArtifactDir $ArtifactDir -Version $Version
    $work = Join-Path ([System.IO.Path]::GetTempPath()) ('desktop-publish-' + [guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $work)
    try {
        $result = Publish-DesktopRelease -BaseUrl $baseUrl -PublishKey $env:SHESH_PUBLISH_KEY -Version $Version `
            -NotesHe $notes.HeText -NotesEn $notes.EnText -Setup $setup -Portable $portable -WorkDir $work
    }
    finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
    Write-Host "Published $Version as version $($result.Id), status $($result.Status)"
}

try {
    $script:DevBuild = $PSBoundParameters.ContainsKey('DevRun')
    $version = Get-ReleaseVersion -RepoRoot $RepoRoot
    if ($script:DevBuild) {
        if ($Target -cne 'dev') { throw 'A dev build is published to dev only. Pass -Target dev with -DevRun.' }
        $version = Get-DevVersion -Version $version -RunNumber $DevRun
    }
    if ($Target) { Assert-ReleaseTarget -Target $Target -Version $version }
    switch ($Mode) {
        'Build' { Invoke-Build -Version $version }
        'Sign' { Invoke-Sign -Version $version }
        'Verify' { Invoke-Verify -Version $version }
        'Publish' { Invoke-Publish -Version $version }
    }
}
catch {
    Write-Host "::error::$($_.Exception.Message)"
    exit 1
}
