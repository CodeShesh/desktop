#Requires -Version 7
[CmdletBinding()]
param([Parameter(Mandatory)][string]$Minisign)

$ErrorActionPreference = 'Stop'

$ScriptsDir = Split-Path -Parent $PSScriptRoot
. (Join-Path $ScriptsDir 'lib\updater-signature.ps1')
. (Join-Path $ScriptsDir 'lib\release.ps1')

$Work = Join-Path ([System.IO.Path]::GetTempPath()) ('release-verify-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $Work)
$script:Fail = 0

function Assert-Verify {
    param([AllowNull()][string]$ExpectedError, [Parameter(Mandatory)][string]$File, [Parameter(Mandatory)][string]$Pubkey,
        [Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)][string]$What)
    $message = $null
    try { Test-UpdaterSignature -Minisign $Minisign -File $File -PubkeyBase64 $Pubkey -Version $Version -WorkDir $Work }
    catch { $message = $_.Exception.Message }
    $ok = if ($ExpectedError) { $message -like "*$ExpectedError*" } else { $null -eq $message }
    if ($ok) { Write-Host "  PASS  $What" -ForegroundColor Green }
    else { $script:Fail++; Write-Host "  FAIL  $What ($message)" -ForegroundColor Red }
}

function New-OneTimeKey {
    param([Parameter(Mandatory)][string]$Name)
    $pub = Join-Path $Work "$Name.pub"
    $sec = Join-Path $Work "$Name.key"
    $made = Invoke-HiddenProcess -FilePath $Minisign -Arguments @('-G', '-E', '-W', '-p', $pub, '-s', $sec)
    if ($made.ExitCode -ne 0) { throw "minisign could not generate a test key (exit code $($made.ExitCode))." }
    return [pscustomobject]@{ Secret = $sec; PubkeyBase64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($pub)) }
}

function New-SignedFile {
    param([Parameter(Mandatory)]$Key, [Parameter(Mandatory)][string]$Name, [Parameter(Mandatory)][string]$SignedVersion)
    $file = Join-Path $Work $Name
    [System.IO.File]::WriteAllText($file, "payload of $Name")
    $minisig = Join-Path $Work "$Name.minisig"
    $signed = Invoke-HiddenProcess -FilePath $Minisign -Arguments @('-S', '-s', $Key.Secret, '-x', $minisig,
        '-t', "timestamp:0`tfile:$Name`tversion:$SignedVersion", '-m', $file)
    if ($signed.ExitCode -ne 0) { throw "minisign could not sign a test file (exit code $($signed.ExitCode))." }
    [System.IO.File]::WriteAllText("$file.sig", [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($minisig)))
    return $file
}

try {
    $key = New-OneTimeKey -Name 'trusted'
    $otherKey = New-OneTimeKey -Name 'other'

    $good = New-SignedFile -Key $key -Name 'good.zip' -SignedVersion '1.2.3'
    Assert-Verify $null $good $key.PubkeyBase64 '1.2.3' 'a file signed with the trusted key for this version passes'
    Assert-Verify 'not 1.2.4' $good $key.PubkeyBase64 '1.2.4' 'a signature for another version fails'
    Assert-Verify 'does not verify' $good $otherKey.PubkeyBase64 '1.2.3' 'a file checked against another key fails'

    $devBuild = New-SignedFile -Key $key -Name 'dev.zip' -SignedVersion '0.3.1-dev.47'
    Assert-Verify $null $devBuild $key.PubkeyBase64 '0.3.1-dev.47' 'a dev build signed for its pre-release version passes'
    Assert-Verify 'not 0.3.1' $devBuild $key.PubkeyBase64 '0.3.1' 'a dev build signature does not pass for the release'

    $tampered = New-SignedFile -Key $key -Name 'tampered.zip' -SignedVersion '1.2.3'
    [System.IO.File]::AppendAllText($tampered, 'x')
    Assert-Verify 'does not verify' $tampered $key.PubkeyBase64 '1.2.3' 'a changed file fails'

    $foreign = New-SignedFile -Key $otherKey -Name 'foreign.zip' -SignedVersion '1.2.3'
    Assert-Verify 'does not verify' $foreign $key.PubkeyBase64 '1.2.3' 'a file signed with another key fails'

    $unsigned = New-SignedFile -Key $key -Name 'unsigned.zip' -SignedVersion '1.2.3'
    Remove-Item -LiteralPath "$unsigned.sig"
    Assert-Verify 'unsigned.zip.sig is missing' $unsigned $key.PubkeyBase64 '1.2.3' 'a missing signature fails'

    $garbled = New-SignedFile -Key $key -Name 'garbled.zip' -SignedVersion '1.2.3'
    [System.IO.File]::WriteAllText("$garbled.sig", 'not base64 !!')
    Assert-Verify 'not valid base64' $garbled $key.PubkeyBase64 '1.2.3' 'a garbled signature fails'
}
finally {
    Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue
}

if ($script:Fail -gt 0) { Write-Host "$($script:Fail) FAILED" -ForegroundColor Red; exit 1 }
Write-Host 'ALL GREEN' -ForegroundColor Green
exit 0
