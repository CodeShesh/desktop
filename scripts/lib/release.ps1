$script:PlaceholderHostSuffixes = @('localhost', 'test', 'invalid', 'example', 'example.com', 'example.org', 'example.net')

function Get-ReleaseVersion {
    param([Parameter(Mandatory)][string]$RepoRoot)

    $conf = Get-Content -LiteralPath (Join-Path $RepoRoot 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
    $cargo = Get-Content -LiteralPath (Join-Path $RepoRoot 'src-tauri\Cargo.toml') -Raw
    if ($cargo -notmatch '(?m)^version\s*=\s*"(?<v>[^"]+)"') {
        throw 'src-tauri\Cargo.toml has no package version.'
    }
    if ($conf.version -cne $Matches['v']) {
        throw "tauri.conf.json says $($conf.version) but Cargo.toml says $($Matches['v']). Bump both in the version PR."
    }
    return [string]$conf.version
}

function Get-DevVersion {
    param([Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)][int]$RunNumber)

    if ($Version -notmatch '\A(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)\z') {
        throw "A dev build starts from a released version such as 0.3.0, and the repository says $Version."
    }
    if ($RunNumber -lt 1) { throw 'The dev build number must be a positive whole number.' }
    return '{0}.{1}.{2}-dev.{3}' -f $Matches['major'], $Matches['minor'], ([long]$Matches['patch'] + 1), $RunNumber
}

function Test-PreReleaseVersion {
    param([Parameter(Mandatory)][string]$Version)
    return ($Version -split '\+', 2)[0].Contains('-')
}

function Assert-ReleaseTarget {
    param([Parameter(Mandatory)][string]$Target, [Parameter(Mandatory)][string]$Version)

    if ($Target -cne 'dev' -and (Test-PreReleaseVersion $Version)) {
        throw "$Version is a pre-release version, and a pre-release version is never published to $Target."
    }
}

function Set-ReleaseVersion {
    param([Parameter(Mandatory)][string]$RepoRoot, [Parameter(Mandatory)][string]$Version)

    [void](Get-ReleaseVersion -RepoRoot $RepoRoot)
    $edits = @(
        @{ Path = Join-Path $RepoRoot 'src-tauri\tauri.conf.json'; Pattern = '(?m)^(\s*"version"\s*:\s*")[^"]*(")' },
        @{ Path = Join-Path $RepoRoot 'src-tauri\Cargo.toml'; Pattern = '(?m)^(version\s*=\s*")[^"]*(")' }
    )
    foreach ($edit in $edits) {
        $text = [System.IO.File]::ReadAllText($edit.Path)
        $updated = [regex]::new($edit.Pattern).Replace($text, "`${1}$Version`${2}", 1)
        [System.IO.File]::WriteAllText($edit.Path, $updated)
    }
    $written = Get-ReleaseVersion -RepoRoot $RepoRoot
    if ($written -cne $Version) { throw "Writing the version $Version left the repository at $written." }
}

function Get-ReleaseGate {
    param(
        [Parameter(Mandatory)][string]$EventName,
        [Parameter(Mandatory)][string]$Ref,
        [Parameter(Mandatory)][string]$Sha,
        [AllowEmptyCollection()][object[]]$Pulls = @()
    )

    $none = [pscustomobject]@{ Build = $false; Title = '' }
    if ($Ref -cne 'refs/heads/main') { return $none }
    if ($EventName -ceq 'workflow_dispatch') { return [pscustomobject]@{ Build = $true; Title = '' } }
    if ($EventName -cne 'push') { return $none }

    foreach ($pull in $Pulls) {
        $labels = @($pull.labels | ForEach-Object { $_.name })
        if ($pull.merged_at -and $pull.merge_commit_sha -ceq $Sha -and $pull.base.ref -ceq 'main' -and $labels -ccontains 'release:dev') {
            return [pscustomobject]@{ Build = $true; Title = ([string]$pull.title -replace '[\r\n]+', ' ').Trim() }
        }
    }
    return $none
}

function Get-DevReleaseNotes {
    param([Parameter(Mandatory)][string]$Version, [AllowEmptyString()][string]$Title = '')

    $plainTitle = ($Title -replace '[\u2010-\u2015\u2043\u2212\uFE58\uFE63\uFF0D]', '-').Trim()
    $text = if ($plainTitle) { "Dev build ${Version}: $plainTitle" } else { "Dev build $Version" }
    return [pscustomobject]@{ Ok = $true; HeText = $text; EnText = $text }
}

function Get-ReleaseArtifacts {
    param([Parameter(Mandatory)][string]$ArtifactDir, [Parameter(Mandatory)][string]$Version)

    return @(
        [System.IO.Path]::Combine($ArtifactDir, "Code-Shesh-Setup-$Version.exe"),
        [System.IO.Path]::Combine($ArtifactDir, "Code-Shesh-Portable-$Version.zip")
    )
}

function ConvertTo-ReleaseServer {
    param([AllowEmptyString()][AllowNull()][string]$Value)

    $uri = $null
    if ([string]::IsNullOrWhiteSpace($Value) -or
        -not [Uri]::TryCreate($Value.Trim(), [UriKind]::Absolute, [ref]$uri)) {
        throw 'The server address is missing or is not an absolute address.'
    }
    if ($uri.Scheme -cne 'https') { throw 'The server address must start with https://.' }
    if ($uri.UserInfo) { throw 'The server address must not carry a user name or password.' }
    if ($uri.Query -or $uri.Fragment) { throw 'The server address must not carry a query or a fragment.' }
    if ($uri.AbsolutePath -ne '/') { throw 'The server address must be the bare site address, with no path.' }

    $hostName = $uri.IdnHost.TrimEnd('.').ToLowerInvariant()
    foreach ($suffix in $script:PlaceholderHostSuffixes) {
        if ($hostName -eq $suffix -or $hostName.EndsWith(".$suffix")) {
            throw 'The server address is a placeholder or a local name, not a Shesh server.'
        }
    }

    $authority = if ($uri.IsDefaultPort) { $hostName } else { "${hostName}:$($uri.Port)" }
    return "https://$authority"
}

function Test-PublishKeyFormat {
    param([AllowEmptyString()][AllowNull()][string]$Value)
    return [bool]($Value -cmatch '\Ashesh_[A-Za-z0-9_-]{43}\z')
}

function ConvertTo-CurlConfigValue {
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Value)
    return '"' + $Value.Replace('\', '\\').Replace('"', '\"') + '"'
}

function Invoke-HiddenProcess {
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [Parameter(Mandatory)][string[]]$Arguments,
        [AllowEmptyString()][string]$StandardInput = ''
    )

    $info = [System.Diagnostics.ProcessStartInfo]::new($FilePath)
    foreach ($argument in $Arguments) { $info.ArgumentList.Add($argument) }
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardInputEncoding = [System.Text.UTF8Encoding]::new($false)

    $process = [System.Diagnostics.Process]::Start($info)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $process.StandardInput.Write($StandardInput)
        $process.StandardInput.Close()
        $process.WaitForExit()
        return [pscustomobject]@{ ExitCode = $process.ExitCode; Output = $stdout.Result; Error = $stderr.Result }
    }
    finally {
        $process.Dispose()
    }
}

function Get-SigningFailureHint {
    param([AllowEmptyString()][string]$SignerOutput)

    if ($SignerOutput.Contains('Wrong password for that key')) {
        return 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD does not open the key. Check the passphrase first, then that the key secret is the right .key file.'
    }
    if ($SignerOutput.Contains('incorrect updater private key password') -or $SignerOutput.Contains('failed to decode base64')) {
        return 'TAURI_SIGNING_PRIVATE_KEY is not the text of a private key file. Enter the whole line of the .key file again, not of the .key.pub file.'
    }
    if ($SignerOutput.Contains('Unable to find the private key')) {
        return 'The signer did not receive TAURI_SIGNING_PRIVATE_KEY. Check that the Sign step passes it.'
    }
    if ($SignerOutput.Contains('failed to sign file')) {
        return 'The key opened, but the signer could not read the file or write its signature.'
    }
    return 'Check that both signing secrets hold the updater key and its passphrase.'
}

function Get-PublishFailureHint {
    param([int]$Status)

    switch ($Status) {
        0 { return 'No answer from the server. Check that SHESH_SERVER_URL points at a running Shesh server.' }
        401 { return 'The server refused the publish key. Check SHESH_PUBLISH_KEY for this environment.' }
        409 { return 'This version is already published or archived on the server. Follow the recovery steps in docs/desktop/releasing.md in GlikMedia/Shesh.' }
        413 { return 'The server refused the upload as too large.' }
        429 { return 'Too many publish attempts from this address. Wait an hour and run the release job again.' }
        default { return 'See the server log for the reason.' }
    }
}

function Invoke-PublishRequest {
    param(
        [Parameter(Mandatory)][string]$Step,
        [Parameter(Mandatory)][string]$Url,
        [Parameter(Mandatory)][string]$PublishKey,
        [Parameter(Mandatory)][string]$WorkDir,
        [hashtable]$Json,
        [string[]]$Files = @(),
        [string[]]$Strings = @(),
        [int]$MaxSeconds = 120
    )

    $responsePath = Join-Path $WorkDir ([guid]::NewGuid().ToString('N') + '.json')
    $config = [System.Collections.Generic.List[string]]::new()
    $config.Add('url = ' + (ConvertTo-CurlConfigValue $Url))
    $config.Add('request = "POST"')
    $config.Add('header = ' + (ConvertTo-CurlConfigValue "X-Publish-Key: $PublishKey"))
    $config.Add('silent')
    $config.Add('connect-timeout = 30')
    $config.Add("max-time = $MaxSeconds")
    $config.Add('output = ' + (ConvertTo-CurlConfigValue $responsePath))
    $config.Add('write-out = "%{http_code}"')
    if ($Json) {
        $body = $Json | ConvertTo-Json -Compress -EscapeHandling EscapeNonAscii
        $config.Add('header = "Content-Type: application/json"')
        $config.Add('data-binary = ' + (ConvertTo-CurlConfigValue $body))
    }
    foreach ($field in $Files) {
        $name, $path = $field -split '=', 2
        $config.Add('form = ' + (ConvertTo-CurlConfigValue ("$name=@`"" + $path.Replace('\', '/') + '"')))
    }
    foreach ($field in $Strings) {
        $config.Add('form-string = ' + (ConvertTo-CurlConfigValue $field))
    }

    try {
        $result = Invoke-HiddenProcess -FilePath 'curl.exe' -Arguments @('--disable', '--config', '-') -StandardInput (($config -join "`n") + "`n")
        $status = 0
        [void][int]::TryParse($result.Output.Trim(), [ref]$status)
        if ($result.ExitCode -ne 0 -or $status -lt 200 -or $status -ge 300) {
            throw "$Step failed: curl exit code $($result.ExitCode), HTTP status $status. $(Get-PublishFailureHint $status)"
        }
        try {
            return Get-Content -LiteralPath $responsePath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
        }
        catch {
            throw "$Step failed: the server answered HTTP $status with something that is not JSON."
        }
    }
    finally {
        Remove-Item -LiteralPath $responsePath -Force -ErrorAction SilentlyContinue
    }
}

function Publish-DesktopRelease {
    param(
        [Parameter(Mandatory)][string]$BaseUrl,
        [Parameter(Mandatory)][string]$PublishKey,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$NotesHe,
        [Parameter(Mandatory)][string]$NotesEn,
        [Parameter(Mandatory)][string]$Setup,
        [Parameter(Mandatory)][string]$Portable,
        [Parameter(Mandatory)][string]$WorkDir
    )

    $api = "$BaseUrl/api/v1/desktop/publish/version"
    $common = @{ PublishKey = $PublishKey; WorkDir = $WorkDir }

    $created = Invoke-PublishRequest @common -Step 'Create the draft' -Url $api -Json @{
        version               = $Version
        channel               = 'stable'
        notes_he              = $NotesHe
        notes_en              = $NotesEn
        min_supported_version = ''
    }
    $id = $created.version.id
    if ($null -eq $id -or "$id" -notmatch '\A\d+\z') { throw 'Create the draft failed: the answer carried no version id.' }

    $uploaded = Invoke-PublishRequest @common -Step 'Upload the files' -Url "$api/$id/files" -MaxSeconds 1800 `
        -Files @("setup=$Setup", "portable=$Portable") `
        -Strings @(
        ('setup_sig=' + [System.IO.File]::ReadAllText("$Setup.sig").Trim()),
        ('portable_sig=' + [System.IO.File]::ReadAllText("$Portable.sig").Trim())
    )
    if ($uploaded.has_setup_signature -ne $true -or $uploaded.has_portable_signature -ne $true) {
        throw 'Upload the files failed: the server did not keep both signatures. The version stays a draft.'
    }

    $final = Invoke-PublishRequest @common -Step 'Publish' -Url "$api/$id/finalize" -Json @{
        notes_he              = $NotesHe
        notes_en              = $NotesEn
        min_supported_version = ''
        publish               = $true
    }
    if ($final.status -cne 'published') {
        throw 'Publish failed: the server did not report the version as published. Check it in /admin/desktop.'
    }
    return [pscustomobject]@{ Id = [int]$id; Status = $final.status }
}

function Test-UpdaterSignature {
    param(
        [Parameter(Mandatory)][string]$Minisign,
        [Parameter(Mandatory)][string]$File,
        [Parameter(Mandatory)][string]$PubkeyBase64,
        [Parameter(Mandatory)][string]$Version,
        [Parameter(Mandatory)][string]$WorkDir
    )

    $name = Split-Path -Leaf $File
    $sigPath = "$File.sig"
    if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { throw "$name is missing." }
    if (-not (Test-Path -LiteralPath $sigPath -PathType Leaf)) { throw "$name.sig is missing." }

    $folder = Join-Path $WorkDir ([guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $folder)
    try {
        $pub = Join-Path $folder 'updater.pub'
        $sig = Join-Path $folder 'artifact.minisig'
        try {
            [System.IO.File]::WriteAllBytes($pub, [Convert]::FromBase64String($PubkeyBase64.Trim()))
            [System.IO.File]::WriteAllBytes($sig, [Convert]::FromBase64String([System.IO.File]::ReadAllText($sigPath).Trim()))
        }
        catch {
            throw "$name.sig or the updater public key is not valid base64."
        }

        $check = Invoke-HiddenProcess -FilePath $Minisign -Arguments @('-V', '-H', '-q', '-x', $sig, '-p', $pub, '-m', $File)
        if ($check.ExitCode -ne 0) {
            throw "$name does not verify against the updater public key in tauri.conf.json (minisign exit code $($check.ExitCode))."
        }
    }
    finally {
        Remove-Item -LiteralPath $folder -Recurse -Force -ErrorAction SilentlyContinue
    }

    $signed = Get-SignedVersion -SigPath $sigPath
    if ($signed -cne $Version) {
        throw "$name.sig is signed for version [$signed], not $Version."
    }
}
