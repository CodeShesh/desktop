<#
.SYNOPSIS
  Changelog reader/writer for the Code Shesh release pipeline.

.DESCRIPTION
  Pure PowerShell (5.1 and 7), no external modules. Dot-source it:

      . "$PSScriptRoot\lib\changelog.ps1"

  It understands one machine-parseable dialect of Keep-a-Changelog:

      ## [Unreleased]
      ### he
      - שורה אחת, קצרה
      ### en
      - one short line

      ## [0.1.7] - 2026-07-27
      ### he
      - ...
      ### en
      - ...

  Rules the parser follows, deliberately:
    * `##  [name]` starts a section; the next `## ` line ends it.
    * `### he` / `### en` (case-insensitive) start a language block.
    * Only `- ` / `* ` bullets are collected. Prose, blank lines and headings
      inside a section are ignored, so a file can carry explanatory text.
    * Everything inside an HTML comment (`<!-- … -->`) is skipped entirely.
      This matters: the format documentation at the top of every changelog is a
      comment that CONTAINS a `## [Unreleased]` example, and without this the
      parser would happily read the documentation as the real release notes.

  Nothing here prints. The caller decides how loudly to report.
#>


function ConvertFrom-ChangelogText {
    param(
        [Parameter(Mandatory)][AllowEmptyString()][string]$Text,
        [string]$Section = 'Unreleased'
    )

    $lines = [regex]::Split($Text, "`r`n|`n|`r")

    $result = @{
        Found      = $false
        Reason     = 'no-section'
        He         = @()
        En         = @()
        HeText     = ''
        EnText     = ''
        HeadingIdx = -1
        EndIdx     = -1
        Lines      = $lines
    }

    $he = New-Object System.Collections.ArrayList
    $en = New-Object System.Collections.ArrayList

    $inComment = $false
    $inSection = $false
    $lang = ''

    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]

        if ($inComment) {
            if ($line -match '-->') { $inComment = $false }
            continue
        }
        if ($line -match '<!--') {
            if ($line -notmatch '<!--.*-->') { $inComment = $true }
            continue
        }

        if ($line -match '^\s*##(?!#)\s*\[(?<name>[^\]]+)\]') {
            $name = $Matches['name'].Trim()
            if ($inSection) {
                $result.EndIdx = $i - 1
                break
            }
            if ($name -ieq $Section) {
                $inSection = $true
                $lang = ''
                $result.Found = $true
                $result.HeadingIdx = $i
            }
            continue
        }
        if ($line -match '^\s*##(?!#)\s+\S') {
            if ($inSection) { $result.EndIdx = $i - 1; break }
            continue
        }

        if (-not $inSection) { continue }

        if ($line -match '^\s*###\s*(?<lang>he|en)\s*$') {
            $lang = $Matches['lang'].ToLowerInvariant()
            continue
        }
        if ($line -match '^\s*###\s+\S') {
            $lang = ''
            continue
        }

        if ($lang -and $line -match '^\s*[-*]\s+(?<text>.+?)\s*$') {
            $bullet = $Matches['text'].Trim()
            if ($bullet) {
                if ($lang -eq 'he') { [void]$he.Add($bullet) } else { [void]$en.Add($bullet) }
            }
        }
    }

    if ($result.Found) {
        $result.Reason = 'ok'
        if ($result.EndIdx -lt 0) { $result.EndIdx = $lines.Count - 1 }
    }

    $result.He = @($he.ToArray())
    $result.En = @($en.ToArray())
    $result.HeText = (($result.He | ForEach-Object { "- $_" }) -join "`n")
    $result.EnText = (($result.En | ForEach-Object { "- $_" }) -join "`n")
    return $result
}

function Read-ChangelogFileText {
    param([Parameter(Mandatory)][string]$Path)

    $bytes = [System.IO.File]::ReadAllBytes($Path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $text = [System.Text.Encoding]::UTF8.GetString($bytes)
    if ($bom) { $text = $text.Substring(1) }

    $crlf = ([regex]::Matches($text, "`r`n")).Count
    $lf = ([regex]::Matches($text, "(?<!`r)`n")).Count
    $newline = if ($crlf -ge $lf) { "`r`n" } else { "`n" }

    return @{ Text = $text; Newline = $newline; Bom = $bom }
}

function Get-ChangelogNotes {
    param(
        [Parameter(Mandatory)][string]$Path,
        [string]$Section = 'Unreleased'
    )

    $out = @{
        Ok = $false; Reason = 'file-not-found'; He = @(); En = @()
        HeText = ''; EnText = ''; Path = $Path; Section = $Section
    }
    if (-not (Test-Path -LiteralPath $Path)) { return $out }

    $file = Read-ChangelogFileText -Path $Path
    $parsed = ConvertFrom-ChangelogText -Text $file.Text -Section $Section

    $out.He = $parsed.He
    $out.En = $parsed.En
    $out.HeText = $parsed.HeText
    $out.EnText = $parsed.EnText

    if (-not $parsed.Found) { $out.Reason = 'no-section'; return $out }
    if ($parsed.He.Count -eq 0 -and $parsed.En.Count -eq 0) { $out.Reason = 'empty-both'; return $out }
    if ($parsed.He.Count -eq 0) { $out.Reason = 'empty-he'; return $out }
    if ($parsed.En.Count -eq 0) { $out.Reason = 'empty-en'; return $out }

    $out.Ok = $true
    $out.Reason = 'ok'
    return $out
}

function Update-ChangelogForRelease {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Version,
        [string]$Date = (Get-Date -Format 'yyyy-MM-dd'),
        [string]$Section = 'Unreleased',
        [switch]$WhatIfText
    )

    $out = @{ Ok = $false; Reason = 'file-not-found'; Version = $Version; Date = $Date; Text = '' }
    if (-not (Test-Path -LiteralPath $Path)) { return $out }

    $file = Read-ChangelogFileText -Path $Path
    $parsed = ConvertFrom-ChangelogText -Text $file.Text -Section $Section
    if (-not $parsed.Found) { $out.Reason = 'no-section'; return $out }

    $lines = New-Object System.Collections.ArrayList
    foreach ($l in $parsed.Lines) { [void]$lines.Add($l) }

    $idx = $parsed.HeadingIdx
    $lines[$idx] = "## [$Version] - $Date"
    $skeleton = @("## [$Section]", '### he', '### en', '')
    for ($k = $skeleton.Count - 1; $k -ge 0; $k--) { $lines.Insert($idx, $skeleton[$k]) }

    $text = ($lines.ToArray() -join $file.Newline)

    $out.Text = $text
    $out.Ok = $true
    $out.Reason = 'ok'

    if (-not $WhatIfText) {
        $encoding = New-Object System.Text.UTF8Encoding($file.Bom)
        [System.IO.File]::WriteAllText($Path, $text, $encoding)
    }
    return $out
}

function Get-ChangelogProblemText {
    param([Parameter(Mandatory)][string]$Reason, [string]$Path = '')

    switch ($Reason) {
        'file-not-found' { return "Changelog not found: $Path" }
        'no-section' { return "Changelog has no '## [Unreleased]' section: $Path" }
        'empty-both' { return 'Changelog [Unreleased] is empty - add entries or pass -NotesHe/-NotesEn' }
        'empty-he' { return 'Changelog [Unreleased] is empty - add entries or pass -NotesHe/-NotesEn (the "### he" list has no bullets)' }
        'empty-en' { return 'Changelog [Unreleased] is empty - add entries or pass -NotesHe/-NotesEn (the "### en" list has no bullets)' }
        default { return "Changelog could not be used ($Reason): $Path" }
    }
}
