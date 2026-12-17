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
            if ($inSection) { break }
            if ($name -ieq $Section) {
                $inSection = $true
                $lang = ''
                $result.Found = $true
            }
            continue
        }
        if ($line -match '^\s*##(?!#)\s+\S') {
            if ($inSection) { break }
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

    if ($result.Found) { $result.Reason = 'ok' }

    $result.He = @($he.ToArray())
    $result.En = @($en.ToArray())
    $result.HeText = (($result.He | ForEach-Object { "- $_" }) -join "`n")
    $result.EnText = (($result.En | ForEach-Object { "- $_" }) -join "`n")
    return $result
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

    $parsed = ConvertFrom-ChangelogText -Text ([System.IO.File]::ReadAllText($Path)) -Section $Section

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

function Get-ChangelogProblemText {
    param([Parameter(Mandatory)][string]$Reason, [string]$Path = '', [string]$Section = 'Unreleased')

    switch ($Reason) {
        'file-not-found' { return "Changelog not found: $Path" }
        'no-section' { return "Changelog has no '## [$Section]' section: $Path" }
        'empty-both' { return "Changelog [$Section] is empty. Add he and en bullets in the version PR." }
        'empty-he' { return "Changelog [$Section] has no he bullets. Add them in the version PR." }
        'empty-en' { return "Changelog [$Section] has no en bullets. Add them in the version PR." }
        default { return "Changelog could not be used ($Reason): $Path" }
    }
}
