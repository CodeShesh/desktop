<#
.SYNOPSIS
  Tests for the changelog parser used by scripts\release.ps1.

.DESCRIPTION
  Plain PowerShell: no Pester, no modules, nothing to install. Runs on
  Windows PowerShell 5.1 and on PowerShell 7:

      pwsh          -File .\scripts\tests\changelog-parse.tests.ps1
      powershell.exe -File .\scripts\tests\changelog-parse.tests.ps1

  Exit code 0 = all green, 1 = at least one failure.

  Everything is done in a scratch directory under $env:TEMP; the repository's
  own changelogs are only ever READ (the last test parses the real
  CHANGELOG.md to make sure the shipped file matches the format).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$TestsDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptsDir = Split-Path -Parent $TestsDir
$RepoRoot = Split-Path -Parent $ScriptsDir
. (Join-Path $ScriptsDir 'lib\changelog.ps1')

$Work = Join-Path ([System.IO.Path]::GetTempPath()) ('changelog-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $Work -Force)

$script:Pass = 0
$script:Fail = 0
$script:Current = ''

function Start-Case {
    param([Parameter(Mandatory)][string]$Name)
    $script:Current = $Name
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

function New-TempChangelog {
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Text, [switch]$Bom, [switch]$Lf)
    $path = Join-Path $Work ('cl-' + [guid]::NewGuid().ToString('N').Substring(0, 8) + '.md')
    $body = if ($Lf) { $Text -replace "`r`n", "`n" } else { $Text -replace "`r?`n", "`r`n" }
    $enc = New-Object System.Text.UTF8Encoding([bool]$Bom)
    [System.IO.File]::WriteAllText($path, $body, $enc)
    return $path
}

$Full = @'
# Changelog - Code Shesh Desktop

<!--
  FORMAT:
      ## [Unreleased]
      ### he
      - DECOY-HE
      ### en
      - DECOY-EN
-->

## [Unreleased]
### he
- תיקון תקלה בהתחברות
- שיפור מהירות
### en
- Fixed a login failure
- Faster startup

## [0.1.6] - 2026-07-26
### he
- שחרור ראשון
### en
- First release
'@

Start-Case 'parses [Unreleased] bullets in both languages'
$path = New-TempChangelog -Text $Full
$notes = Get-ChangelogNotes -Path $path
Assert-True  $notes.Ok                                   'Ok'
Assert-Equal 'ok'                    $notes.Reason       'Reason'
Assert-Equal 2                       $notes.He.Count     'he bullet count'
Assert-Equal 2                       $notes.En.Count     'en bullet count'
Assert-Equal 'תיקון תקלה בהתחברות'   $notes.He[0]        'first he bullet, marker stripped'
Assert-Equal 'Faster startup'        $notes.En[1]        'second en bullet'
Assert-Equal "- Fixed a login failure`n- Faster startup" $notes.EnText 'EnText is a bullet list'

Start-Case 'the documentation comment is never read as content'
Assert-True ($notes.He -notcontains 'DECOY-HE') 'no he bullet from inside <!-- -->'
Assert-True ($notes.En -notcontains 'DECOY-EN') 'no en bullet from inside <!-- -->'

Start-Case 'a released section does not leak into [Unreleased]'
Assert-True ($notes.He -notcontains 'שחרור ראשון') 'the 0.1.6 he bullet stays in 0.1.6'
Assert-True ($notes.En -notcontains 'First release') 'the 0.1.6 en bullet stays in 0.1.6'

Start-Case 'an older section can be read by name'
$old = Get-ChangelogNotes -Path $path -Section '0.1.6'
Assert-True  $old.Ok                        'Ok'
Assert-Equal 'First release' $old.En[0]     'reads the 0.1.6 section'

Start-Case 'edge case: the file does not exist'
$missing = Get-ChangelogNotes -Path (Join-Path $Work 'nope.md')
Assert-True  (-not $missing.Ok)              'not Ok'
Assert-Equal 'file-not-found' $missing.Reason 'Reason'
Assert-Equal 0 $missing.He.Count             'no bullets'

Start-Case 'edge case: no [Unreleased] header at all'
$noHeader = New-TempChangelog -Text @'
# Changelog

## [0.1.0] - 2026-07-26
### he
- ראשון
### en
- First
'@
$r = Get-ChangelogNotes -Path $noHeader
Assert-True  (-not $r.Ok)             'not Ok'
Assert-Equal 'no-section' $r.Reason   'Reason'
Assert-True  ($r.He.Count -eq 0 -and $r.En.Count -eq 0) 'nothing collected from other sections'

Start-Case 'edge case: [Unreleased] present but completely empty'
$empty = New-TempChangelog -Text @'
# Changelog

## [Unreleased]
### he
### en

## [0.1.0] - 2026-07-26
### he
- ראשון
### en
- First
'@
$r = Get-ChangelogNotes -Path $empty
Assert-True  (-not $r.Ok)            'not Ok'
Assert-Equal 'empty-both' $r.Reason  'Reason'
Assert-Equal 'Changelog [Unreleased] is empty. Add he and en bullets in the version PR.' (Get-ChangelogProblemText -Reason $r.Reason -Path $empty) 'the exact failure sentence'

Start-Case 'edge case: he-only (a half-filled release is refused)'
$heOnly = New-TempChangelog -Text @'
## [Unreleased]
### he
- רק עברית
### en
'@
$r = Get-ChangelogNotes -Path $heOnly
Assert-True  (-not $r.Ok)          'not Ok'
Assert-Equal 'empty-en' $r.Reason  'Reason'
Assert-Equal 1 $r.He.Count         'the he bullet was still parsed'
Assert-Equal 'Changelog [0.2.0] has no en bullets. Add them in the version PR.' (Get-ChangelogProblemText -Reason $r.Reason -Section '0.2.0') 'the failure sentence names the section and the fix'

Start-Case 'edge case: en-only'
$enOnly = New-TempChangelog -Text @'
## [Unreleased]
### he
### en
- English only
'@
$r = Get-ChangelogNotes -Path $enOnly
Assert-True  (-not $r.Ok)          'not Ok'
Assert-Equal 'empty-he' $r.Reason  'Reason'

Start-Case 'edge case: prose, blank lines and "*" bullets'
$messy = New-TempChangelog -Text @'
## [Unreleased]

Notes to self that must not be published.

### he

* עם כוכבית

### en

* With an asterisk
  continued prose line
'@
$r = Get-ChangelogNotes -Path $messy
Assert-True  $r.Ok                          'Ok'
Assert-Equal 1 $r.He.Count                  'one he bullet'
Assert-Equal 'With an asterisk' $r.En[0]    '"*" bullets count, prose does not'

Start-Case 'edge case: empty file'
$blank = New-TempChangelog -Text ''
$r = Get-ChangelogNotes -Path $blank
Assert-Equal 'no-section' $r.Reason 'Reason'

Start-Case 'the real repository changelog matches the format'
$r = Get-ChangelogNotes -Path (Join-Path $RepoRoot 'CHANGELOG.md')
Assert-True ($r.Reason -ne 'file-not-found') 'the changelog exists'
Assert-True ($r.Reason -ne 'no-section') 'it has an [Unreleased] section'
Assert-True ($r.He -notcontains 'שורה קצרה אחת לכל שינוי') 'the format comment is not parsed as content'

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
