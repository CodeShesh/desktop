<#
.SYNOPSIS
  Tests for the changelog parser/rewriter used by scripts\release.ps1.

.DESCRIPTION
  Plain PowerShell — no Pester, no modules, nothing to install. Runs on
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
Assert-Equal 'Changelog [Unreleased] is empty - add entries or pass -NotesHe/-NotesEn' (Get-ChangelogProblemText -Reason $r.Reason -Path $empty) 'the exact failure sentence'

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
Assert-True  ((Get-ChangelogProblemText -Reason $r.Reason) -match 'add entries or pass -NotesHe/-NotesEn') 'the failure sentence names the fix'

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

Start-Case 'rewrite: [Unreleased] becomes the version, a fresh one is added'
$path = New-TempChangelog -Text $Full
$before = [System.IO.File]::ReadAllText($path)
$res = Update-ChangelogForRelease -Path $path -Version '0.1.7' -Date '2026-07-27'
$after = [System.IO.File]::ReadAllText($path)
Assert-True  $res.Ok 'Ok'
Assert-True  ($after -match '(?m)^## \[0\.1\.7\] - 2026-07-27\r?$')      'the released section is stamped'
Assert-True  ($after -match '(?m)^## \[Unreleased\]\r?\n### he\r?\n### en\r?\n') 'a fresh empty [Unreleased] skeleton is on top'
Assert-True  ($after.IndexOf('## [Unreleased]') -lt $after.IndexOf('## [0.1.7]')) '[Unreleased] comes first'
Assert-True  ($after -match 'תיקון תקלה בהתחברות')                    'the bullets survived'
Assert-True  ($after -match '(?m)^## \[0\.1\.6\] - 2026-07-26\r?$')      'older history untouched'
Assert-Equal ($before.Length + "## [Unreleased]`r`n### he`r`n### en`r`n`r`n".Length + ('## [0.1.7] - 2026-07-27'.Length - '## [Unreleased]'.Length)) $after.Length 'exactly the skeleton + the renamed heading changed'

Start-Case 'rewrite: the released bullets are now readable under the new version'
$rolled = Get-ChangelogNotes -Path $path
Assert-Equal 'empty-both' $rolled.Reason 'the new [Unreleased] is empty'
$stamped = Get-ChangelogNotes -Path $path -Section '0.1.7'
Assert-Equal 2 $stamped.He.Count 'the he bullets moved into [0.1.7]'
Assert-Equal 2 $stamped.En.Count 'the en bullets moved into [0.1.7]'

Start-Case 'rewrite: line endings and BOM survive'
$lfPath = New-TempChangelog -Text $Full -Lf
[void](Update-ChangelogForRelease -Path $lfPath -Version '9.9.9' -Date '2026-01-01')
$lfBytes = [System.IO.File]::ReadAllBytes($lfPath)
Assert-Equal 0 (([regex]::Matches([System.Text.Encoding]::UTF8.GetString($lfBytes), "`r`n")).Count) 'an LF file stays LF'
Assert-True  ($lfBytes[0] -ne 0xEF) 'a file without a BOM does not gain one'

$bomPath = New-TempChangelog -Text $Full -Bom
[void](Update-ChangelogForRelease -Path $bomPath -Version '9.9.9' -Date '2026-01-01')
$bomBytes = [System.IO.File]::ReadAllBytes($bomPath)
Assert-True ($bomBytes[0] -eq 0xEF -and $bomBytes[1] -eq 0xBB -and $bomBytes[2] -eq 0xBF) 'a file with a BOM keeps exactly one'
Assert-Equal 1 (([regex]::Matches([System.Text.Encoding]::UTF8.GetString($bomBytes), [string][char]0xFEFF)).Count) 'no second BOM was introduced'

Start-Case 'rewrite: -WhatIfText does not touch the file'
$dry = New-TempChangelog -Text $Full
$sha = (Get-FileHash -LiteralPath $dry -Algorithm SHA256).Hash
$res = Update-ChangelogForRelease -Path $dry -Version '0.2.0' -Date '2026-08-01' -WhatIfText
Assert-True  $res.Ok 'Ok'
Assert-True  ($res.Text -match '(?m)^## \[0\.2\.0\] - 2026-08-01\r?$') 'the new text is returned'
Assert-Equal $sha (Get-FileHash -LiteralPath $dry -Algorithm SHA256).Hash 'the file on disk is byte-identical'

Start-Case 'rewrite: refuses a file with no [Unreleased]'
$res = Update-ChangelogForRelease -Path $noHeader -Version '1.0.0'
Assert-True  (-not $res.Ok)            'not Ok'
Assert-Equal 'no-section' $res.Reason  'Reason'
$res = Update-ChangelogForRelease -Path (Join-Path $Work 'nope.md') -Version '1.0.0'
Assert-Equal 'file-not-found' $res.Reason 'a missing file is reported, not thrown'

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
