[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$TestsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptsDir = Split-Path -Parent $TestsDir
$RepoRoot = Split-Path -Parent $ScriptsDir
. (Join-Path $ScriptsDir 'lib\updater-signature.ps1')

$Work = Join-Path ([System.IO.Path]::GetTempPath()) ('sigver-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $Work -Force)
$script:Fail = 0

function Assert-SignedVersion {
    param([AllowNull()]$Expected, [Parameter(Mandatory)][string]$SigPath, [Parameter(Mandatory)][string]$What)
    $actual = Get-SignedVersion -SigPath $SigPath
    if ($actual -ceq $Expected) {
        Write-Host "  PASS  $What" -ForegroundColor Green
    }
    else {
        $script:Fail++
        Write-Host "  FAIL  $What (expected [$Expected], got [$actual])" -ForegroundColor Red
    }
}

function New-Signature {
    param([Parameter(Mandatory)][string]$TrustedComment, [string]$NewLine = "`n")
    $lines = @(
        'untrusted comment: signature from tauri secret key',
        'RUTbug7Y4HvxyjoeBTKwcC61nzHDU6geh',
        "trusted comment: $TrustedComment",
        'lfos/Lp6Sa6PYhaoWUVrI4uR2OrqR6s0'
    )
    $path = Join-Path $Work ([guid]::NewGuid().ToString('N') + '.sig')
    $text = ($lines -join $NewLine) + $NewLine
    [System.IO.File]::WriteAllText($path, [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($text)))
    return $path
}

try {
    $fixture = Join-Path $RepoRoot 'src-tauri\tests\fixtures\signed-artifact.bin.sig'
    Assert-SignedVersion -Expected $null -SigPath $fixture -What 'a signature from an older CLI carries no version'
    Assert-SignedVersion -Expected '0.1.33' -SigPath (New-Signature "timestamp:1795908358`tfile:CodeShesh-portable-0.1.33.zip`tversion:0.1.33") -What 'the version field of the trusted comment is read'
    Assert-SignedVersion -Expected '0.3.0-beta.1' -SigPath (New-Signature "timestamp:1`tfile:a.zip`tversion:0.3.0-beta.1" "`r`n") -What 'a pre-release version survives CRLF line ends'
    Assert-SignedVersion -Expected $null -SigPath (New-Signature "timestamp:1`tfile:version:9.9.9.zip") -What 'a file name that contains version: is not a version field'
    $garbage = Join-Path $Work 'garbage.sig'
    [System.IO.File]::WriteAllText($garbage, 'not base64 !!')
    Assert-SignedVersion -Expected $null -SigPath $garbage -What 'an unreadable signature has no version'
}
finally {
    Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue
}

if ($script:Fail -gt 0) { exit 1 }
exit 0
