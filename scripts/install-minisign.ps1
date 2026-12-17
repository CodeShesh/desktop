#Requires -Version 7
<#
.SYNOPSIS
  Downloads the pinned minisign release, checks its SHA-256 and prints the path to minisign.exe.

.DESCRIPTION
  The single place that names the minisign version. A new release is adopted
  only after it has been public for at least seven days. When GITHUB_OUTPUT is
  set, the path is also written there as `path`.
#>
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Destination)

$ErrorActionPreference = 'Stop'

$Version = '2.0.1'
$Sha256 = 'c96dba875b7b8ad9c0e5f1341182ee1854f03f8b0315dfd7faa39a9770297bf9'

if (Test-Path -LiteralPath $Destination) { throw 'The minisign destination already exists.' }
[void](New-Item -ItemType Directory -Path $Destination)
$zip = Join-Path $Destination "minisign-$Version-win64.zip"
Invoke-WebRequest -Uri "https://github.com/jedisct1/minisign/releases/download/$Version/minisign-$Version-win64.zip" -OutFile $zip
$actual = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
if ($actual -ne $Sha256) { throw "minisign-$Version-win64.zip has SHA-256 $actual, expected $Sha256." }

Expand-Archive -LiteralPath $zip -DestinationPath $Destination
$exe = Join-Path $Destination 'minisign-win64\x86_64\minisign.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'minisign.exe is not where the release archive used to put it.' }

if ($env:GITHUB_OUTPUT) { "path=$exe" | Out-File -LiteralPath $env:GITHUB_OUTPUT -Append -Encoding utf8 }
$exe
