function Get-SignedVersion {
    param([Parameter(Mandatory)][string]$SigPath)

    try {
        $encoded = [System.IO.File]::ReadAllText($SigPath).Trim()
        $text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($encoded))
    }
    catch {
        return $null
    }

    $prefix = 'trusted comment: '
    $comment = $text -split "`n" | Where-Object { $_.StartsWith($prefix) } | Select-Object -First 1
    if (-not $comment) { return $null }

    $field = $comment.Substring($prefix.Length).TrimEnd("`r") -split "`t" |
        Where-Object { $_.StartsWith('version:') } | Select-Object -First 1
    if (-not $field) { return $null }
    return $field.Substring('version:'.Length)
}
