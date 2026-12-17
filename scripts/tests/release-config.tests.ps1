<#
.SYNOPSIS
  Tests for the release config reader used by scripts\release.ps1 - server
  resolution AND publish-key resolution.

.DESCRIPTION
  Plain PowerShell - no Pester, no modules, nothing to install. Runs on
  Windows PowerShell 5.1 and on PowerShell 7:

      pwsh           -File .\scripts\tests\release-config.tests.ps1
      powershell.exe -File .\scripts\tests\release-config.tests.ps1

  Exit code 0 = all green, 1 = at least one failure.

  Every config used here is written into a scratch directory under $env:TEMP.
  The repository's own scripts\release.config.json is only ever READ, and no
  test ever prints a key value - only its length and where it came from.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$TestsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptsDir = Split-Path -Parent $TestsDir
$RepoRoot = Split-Path -Parent $ScriptsDir
. (Join-Path $ScriptsDir 'lib\release-config.ps1')

function New-TestPublishKey {
    $bytes = New-Object byte[] 24
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return 'sk-' + ([System.BitConverter]::ToString($bytes) -replace '-', '').ToLowerInvariant()
}

$DevKey = New-TestPublishKey
$ProdKey = New-TestPublishKey
$SharedKey = New-TestPublishKey

$Work = Join-Path ([System.IO.Path]::GetTempPath()) ('relcfg-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $Work -Force)

$script:Pass = 0
$script:Fail = 0

function Start-Case {
    param([Parameter(Mandatory)][string]$Name)
    Write-Host ''
    Write-Host "  $Name" -ForegroundColor Cyan
}

function Assert-True {
    param([Parameter(Mandatory)][AllowNull()]$Condition, [Parameter(Mandatory)][string]$What)
    if ($Condition) {
        $script:Pass++
        Write-Host "    PASS  $What" -ForegroundColor Green
    }
    else {
        $script:Fail++
        Write-Host "    FAIL  $What" -ForegroundColor Red
    }
}

function Assert-Equal {
    param([AllowNull()]$Expected, [AllowNull()]$Actual, [Parameter(Mandatory)][string]$What)
    $e = if ($null -eq $Expected) { '<null>' } else { [string]$Expected }
    $a = if ($null -eq $Actual) { '<null>' } else { [string]$Actual }
    if ($e -ceq $a) {
        $script:Pass++
        Write-Host "    PASS  $What" -ForegroundColor Green
    }
    else {
        $script:Fail++
        Write-Host "    FAIL  $What" -ForegroundColor Red
        Write-Host "          expected: [$e]" -ForegroundColor DarkYellow
        Write-Host "          actual  : [$a]" -ForegroundColor DarkYellow
    }
}

function New-TempConfig {
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Text, [switch]$Bom, [string]$Name = '')
    $leaf = if ($Name) { $Name } else { 'release.config.json' }
    $dir = Join-Path $Work ([guid]::NewGuid().ToString('N').Substring(0, 8))
    [void](New-Item -ItemType Directory -Path $dir -Force)
    $path = Join-Path $dir $leaf
    $Text = $Text.Replace('{{DEV_KEY}}', $DevKey).Replace('{{PROD_KEY}}', $ProdKey).Replace('{{SHARED_KEY}}', $SharedKey)
    $enc = New-Object System.Text.UTF8Encoding([bool]$Bom)
    [System.IO.File]::WriteAllText($path, $Text, $enc)
    return $path
}

Start-Case 'string entries: the original shape still works'
$stringCfg = New-TempConfig -Text @'
{
  "servers": {
    "dev": "https://dev.example.test/",
    "prod": "https://shesh.net"
  },
  "defaultTarget": "dev",
  "defaultChannel": "stable",
  "publishKeyFile": "%USERPROFILE%\\.shesh\\publish-key.txt"
}
'@
$c = Get-ReleaseConfig -Path $stringCfg
Assert-True  $c.Ok                                       'Ok'
Assert-Equal 'https://dev.example.test' $c.Servers['dev'] 'dev url, trailing slash trimmed'
Assert-Equal 'https://shesh.net'  $c.Servers['prod']      'prod url'
Assert-Equal 'dev'                $c.DefaultTarget        'defaultTarget'
Assert-Equal 0                    $c.ServerKeys.Count     'no per-server keys'
Assert-Equal ''                   $c.PublishKey           'no top-level key'
Assert-True  ($c.PublishKeyFile -match '\.shesh') 'publishKeyFile expanded and kept'
Assert-Equal $null (Get-ReleasePublishKeyFromConfig -Config $c -Target 'dev') 'no key in a key-less config'

Start-Case 'object entries: the key lives next to its server'
$objCfg = New-TempConfig -Text @'
{
  "servers": {
    "dev":  { "url": "https://dev.example.test", "publishKey": "{{DEV_KEY}}" },
    "prod": { "url": "https://shesh.net/", "publishKey": "{{PROD_KEY}}" }
  },
  "defaultTarget": "dev"
}
'@
$c = Get-ReleaseConfig -Path $objCfg
Assert-True  $c.Ok                                        'Ok'
Assert-Equal 'https://dev.example.test' $c.Servers['dev']  'dev url out of the object'
Assert-Equal 'https://shesh.net' $c.Servers['prod']        'prod url, trailing slash trimmed'
Assert-Equal 2 $c.ServerKeys.Count                         'both keys were read'
$k = Get-ReleasePublishKeyFromConfig -Config $c -Target 'dev'
Assert-Equal $DevKey $k.Key                          'dev key'
Assert-Equal "release.config.json (server 'dev')" $k.Source 'the source names the file and the server'
$k = Get-ReleasePublishKeyFromConfig -Config $c -Target 'prod'
Assert-Equal $ProdKey $k.Key                         'prod key - dev and prod differ'
Assert-Equal $DevKey (Get-ReleasePublishKeyFromConfig -Config $c -Target 'DEV').Key 'target matching is case-insensitive'

Start-Case 'mixed shapes in one file'
$mixed = New-TempConfig -Text @'
{
  "servers": {
    "dev":  { "url": "https://dev.example.test", "publishKey": "{{DEV_KEY}}" },
    "prod": "https://shesh.net",
    "local": { "url": "http://localhost:8091" }
  },
  "defaultTarget": "local"
}
'@
$c = Get-ReleaseConfig -Path $mixed
Assert-True  $c.Ok                                  'Ok'
Assert-Equal 3 $c.Servers.Count                     'all three servers'
Assert-Equal 1 $c.ServerKeys.Count                  'only dev carries a key'
Assert-Equal 'http://localhost:8091' $c.Servers['local'] 'an object without publishKey is still a server'
Assert-Equal $null (Get-ReleasePublishKeyFromConfig -Config $c -Target 'prod') 'a string entry has no key of its own'

Start-Case 'a per-server key beats the top-level key'
$both = New-TempConfig -Text @'
{
  "servers": {
    "dev":  { "url": "https://dev.example.test", "publishKey": "{{DEV_KEY}}" },
    "prod": "https://shesh.net"
  },
  "publishKey": "{{SHARED_KEY}}",
  "defaultTarget": "dev"
}
'@
$c = Get-ReleaseConfig -Path $both
Assert-Equal $SharedKey $c.PublishKey 'the top-level key was read'
$k = Get-ReleasePublishKeyFromConfig -Config $c -Target 'dev'
Assert-Equal $DevKey $k.Key 'dev uses its own key, not the shared one'
Assert-True  ($k.Source -match "server 'dev'") 'and says so'
$k = Get-ReleasePublishKeyFromConfig -Config $c -Target 'prod'
Assert-Equal $SharedKey $k.Key 'a server without its own key falls back to the top-level one'
Assert-Equal 'release.config.json (top-level publishKey)' $k.Source 'the source names the top-level field'

Start-Case 'the config beats the key file and the environment variable'
$releaseText = [System.IO.File]::ReadAllText((Join-Path $ScriptsDir 'release.ps1'))
$fnStart = $releaseText.IndexOf('function Get-PublishKeyValue')
Assert-True ($fnStart -ge 0) 'release.ps1 still has Get-PublishKeyValue'
$fnEnd = $releaseText.IndexOf('function Get-PublishKeyHints')
$fn = $releaseText.Substring($fnStart, $fnEnd - $fnStart)
$iParam = $fn.IndexOf('$PublishKey.Trim()')
$iConfig = $fn.IndexOf('Get-ReleasePublishKeyFromConfig')
$iFile = $fn.IndexOf('ReadAllText($PublishKeyFile)')
$iEnv = $fn.IndexOf('$env:SHESH_PUBLISH_KEY -and')
Assert-True ($iParam -ge 0 -and $iConfig -ge 0 -and $iFile -ge 0 -and $iEnv -ge 0) 'all four sources are still consulted'
Assert-True ($iParam -lt $iConfig) '-PublishKey is checked before the config'
Assert-True ($iConfig -lt $iFile)  'the config is checked before any key file'
Assert-True ($iFile -lt $iEnv)     'the key files are checked before SHESH_PUBLISH_KEY'
Assert-True ($releaseText -match 'publish key: from \{0\}') 'preflight reports where the key came from'

Start-Case 'an explicit -Server URL that matches a configured server uses its key'
$c = Get-ReleaseConfig -Path $objCfg
$r = Resolve-ReleaseServer -Config $c -Server 'https://dev.example.test/'
Assert-True  $r.Ok                     'Ok'
Assert-Equal 'dev' $r.Target           'the URL was recognised as the dev server'
Assert-Equal $DevKey (Get-ReleasePublishKeyFromConfig -Config $c -Target $r.Target).Key 'so the dev key applies'

Start-Case 'an explicit -Server URL nobody configured skips the per-server key'
$r = Resolve-ReleaseServer -Config $c -Server 'http://localhost:8091'
Assert-Equal ''   $r.Target                                  'no target name'
Assert-Equal $null (Get-ReleasePublishKeyFromConfig -Config $c -Target $r.Target) 'no per-server key, and no wrong key either'
$c2 = Get-ReleaseConfig -Path $both
$r2 = Resolve-ReleaseServer -Config $c2 -Server 'http://localhost:8091'
Assert-Equal $SharedKey (Get-ReleasePublishKeyFromConfig -Config $c2 -Target $r2.Target).Key 'but a top-level key still applies'

Start-Case 'the example template placeholder is not a key'
$placeholder = New-TempConfig -Text @'
{
  "servers": { "dev": { "url": "https://dev.example.test", "publishKey": "paste-your-publish-key-here" } },
  "publishKey": "",
  "defaultTarget": "dev"
}
'@
$c = Get-ReleaseConfig -Path $placeholder
Assert-True  $c.Ok                  'Ok'
Assert-Equal 0 $c.ServerKeys.Count  'the placeholder is ignored'
Assert-Equal $null (Get-ReleasePublishKeyFromConfig -Config $c -Target 'dev') 'a half-filled template resolves to no key'

Start-Case 'broken: an object server without a "url"'
$noUrl = New-TempConfig -Text @'
{
  "servers": { "dev": { "publishKey": "{{DEV_KEY}}" } },
  "defaultTarget": "dev"
}
'@
$c = Get-ReleaseConfig -Path $noUrl
Assert-True  (-not $c.Ok)                       'not Ok'
Assert-True  ($c.Error -match 'server "dev"')   'the failing server is named'
Assert-True  ($c.Error -match 'without a "url" field') 'the reason is spelled out'
Assert-True  ($c.Error -match 'plain URL string') 'and the fix is offered'

Start-Case 'broken: a server that is neither a string nor an object'
$badType = New-TempConfig -Text @'
{ "servers": { "dev": 42 } }
'@
$c = Get-ReleaseConfig -Path $badType
Assert-True  (-not $c.Ok)                      'not Ok'
Assert-True  ($c.Error -match 'must be a URL string or an object') 'the message says what is accepted'

Start-Case 'broken: an object whose url is not a URL'
$badUrl = New-TempConfig -Text @'
{ "servers": { "dev": { "url": "dev.example.test", "publishKey": "{{DEV_KEY}}" } } }
'@
$c = Get-ReleaseConfig -Path $badUrl
Assert-True  (-not $c.Ok)                            'not Ok'
Assert-True  ($c.Error -match 'is not a full URL')   'the URL check still applies inside objects'

Start-Case 'broken: invalid JSON and an empty file are reported, never thrown'
$c = Get-ReleaseConfig -Path (New-TempConfig -Text '{ nope }')
Assert-True  (-not $c.Ok)                     'invalid JSON is not Ok'
Assert-True  ($c.Error -match 'not valid JSON') 'and says so'
$c = Get-ReleaseConfig -Path (New-TempConfig -Text '   ')
Assert-True  ($c.Error -match 'is empty')     'an empty file says so'

Start-Case 'a missing config file is a normal state'
$c = Get-ReleaseConfig -Path (Join-Path $Work 'does-not-exist.json')
Assert-True  $c.Ok                     'Ok'
Assert-True  (-not $c.Exists)          'Exists is false'
Assert-Equal 'built-in defaults' $c.Source 'Source'
Assert-Equal 0 $c.ServerKeys.Count     'no keys'
Assert-Equal $null (Get-ReleasePublishKeyFromConfig -Config $c -Target 'dev') 'and no key resolution'

Start-Case 'a UTF-8 BOM does not break the reader'
$c = Get-ReleaseConfig -Path (New-TempConfig -Bom -Text @'
{ "servers": { "dev": { "url": "https://dev.example.test", "publishKey": "{{DEV_KEY}}" } }, "defaultTarget": "dev" }
'@)
Assert-True  $c.Ok 'Ok'
Assert-Equal $DevKey (Get-ReleasePublishKeyFromConfig -Config $c -Target 'dev').Key 'the key survives the BOM'

Start-Case 'the config is looked for in scripts\, not in the current directory'
$here = Get-Location
try {
    Set-Location ([System.IO.Path]::GetTempPath())
    $loc = Resolve-ReleaseConfigPath
}
finally { Set-Location $here }
Assert-Equal (Join-Path $ScriptsDir 'release.config.json') $loc.Path 'default path is scripts\release.config.json'
Assert-Equal (Join-Path $ScriptsDir 'release.config.json') $loc.Preferred 'Preferred names the same file'
Assert-Equal (Join-Path $ScriptsDir 'release.config.example.json') $loc.Example 'the template is in scripts\ too'
Assert-True  (-not $loc.Explicit) 'not an explicit -Config'

Start-Case '-Config wins over everything and is used verbatim'
$loc = Resolve-ReleaseConfigPath -Explicit 'D:\somewhere\else.json'
Assert-Equal 'D:\somewhere\else.json' $loc.Path 'the given path is used as-is'
Assert-True  $loc.Explicit   'Explicit is set'

Start-Case 'release.ps1 resolves through the library'
$releaseText2 = [System.IO.File]::ReadAllText((Join-Path $ScriptsDir 'release.ps1'))
Assert-True ($releaseText2 -match 'Resolve-ReleaseConfigPath -Explicit \$Config') 'release.ps1 asks the library for the path'
Assert-True ($releaseText2 -notmatch "Join-Path \`$RepoRoot 'release\.config") 'it no longer builds the path from the repo root'

Start-Case 'the committed template carries no real key'
$example = Join-Path $ScriptsDir 'release.config.example.json'
$c = Get-ReleaseConfig -Path $example
Assert-True  $c.Ok                  'release.config.example.json parses'
Assert-True  ($c.Servers.Count -ge 2) 'it lists dev and prod'
Assert-Equal 0 $c.ServerKeys.Count  'no real per-server key is committed'
Assert-Equal '' $c.PublishKey       'no real top-level key is committed'
Assert-True  ([System.IO.File]::ReadAllText($example) -match 'NEVER be committed') 'it warns that the copy holds a live credential'

Start-Case 'the machine config on this machine (read-only, never printed)'
$mine = Join-Path $ScriptsDir 'release.config.json'
if (Test-Path -LiteralPath $mine) {
    $c = Get-ReleaseConfig -Path $mine
    Assert-True $c.Ok "release.config.json parses ($($c.Error))"
    $k = Get-ReleasePublishKeyFromConfig -Config $c -Target $c.DefaultTarget
    Assert-True ($null -ne $k) "a key resolves for defaultTarget '$($c.DefaultTarget)'"
    if ($k) { Write-Host ("          source: {0}, {1} characters (value never printed)" -f $k.Source, $k.Key.Length) -ForegroundColor DarkGray }
}
else {
    Write-Host '    SKIP  no scripts\release.config.json on this machine' -ForegroundColor DarkGray
}

Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ''
Write-Host ('-' * 60) -ForegroundColor DarkGray
if ($script:Fail -eq 0) {
    Write-Host ("  ALL GREEN - {0} assertions passed" -f $script:Pass) -ForegroundColor Green
    Write-Host ('-' * 60) -ForegroundColor DarkGray
    exit 0
}
Write-Host ("  {0} passed, {1} FAILED" -f $script:Pass, $script:Fail) -ForegroundColor Red
Write-Host ('-' * 60) -ForegroundColor DarkGray
exit 1
