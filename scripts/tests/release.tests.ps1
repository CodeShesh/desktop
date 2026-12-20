#Requires -Version 7
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

$ScriptsDir = Split-Path -Parent $PSScriptRoot
$RepoRoot = Split-Path -Parent $ScriptsDir
. (Join-Path $ScriptsDir 'lib\updater-signature.ps1')
. (Join-Path $ScriptsDir 'lib\release.ps1')

$Work = Join-Path ([System.IO.Path]::GetTempPath()) ('release-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void](New-Item -ItemType Directory -Path $Work)
$script:Fail = 0

function Assert-True {
    param([AllowNull()]$Condition, [Parameter(Mandatory)][string]$What)
    if ($Condition) { Write-Host "  PASS  $What" -ForegroundColor Green }
    else { $script:Fail++; Write-Host "  FAIL  $What" -ForegroundColor Red }
}

function Get-ThrownMessage {
    param([Parameter(Mandatory)][scriptblock]$Action)
    try { & $Action; return $null } catch { return $_.Exception.Message }
}

function New-PublishKey {
    $bytes = [byte[]]::new(32)
    [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    return 'shesh_' + [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Get-FreePort {
    $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $probe.Start()
    try { return $probe.LocalEndpoint.Port } finally { $probe.Stop() }
}

function Start-FakeServer {
    param([Parameter(Mandatory)][object[]]$Responses)

    $port = Get-FreePort
    $listener = [System.Net.HttpListener]::new()
    $listener.Prefixes.Add("http://localhost:$port/")
    $listener.Start()
    $requests = [System.Collections.Concurrent.ConcurrentQueue[object]]::new()
    $job = Start-ThreadJob -ArgumentList $listener, $requests, $Responses -ScriptBlock {
        param($listener, $requests, $responses)
        foreach ($response in $responses) {
            try { $context = $listener.GetContext() } catch { return }
            $body = [System.IO.MemoryStream]::new()
            $context.Request.InputStream.CopyTo($body)
            $requests.Enqueue([pscustomobject]@{
                    Path = $context.Request.Url.AbsolutePath
                    Key  = $context.Request.Headers['X-Publish-Key']
                    Body = [System.Text.Encoding]::UTF8.GetString($body.ToArray())
                })
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($response.Body)
            $context.Response.StatusCode = $response.Status
            $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
            $context.Response.Close()
        }
    }
    return [pscustomobject]@{ BaseUrl = "http://localhost:$port"; Listener = $listener; Requests = $requests; Job = $job }
}

function Stop-FakeServer {
    param([Parameter(Mandatory)]$Server)
    $Server.Listener.Stop()
    $Server.Listener.Close()
    [void]($Server.Job | Wait-Job -Timeout 10)
    $Server.Job | Remove-Job -Force
    return @($Server.Requests.ToArray())
}

$Key = New-PublishKey
$Marker = 'SERVER-TEXT-' + [guid]::NewGuid().ToString('N')
$Setup = Join-Path $Work 'Code-Shesh-Setup-9.8.7.exe'
$Portable = Join-Path $Work 'Code-Shesh-Portable-9.8.7.zip'
[System.IO.File]::WriteAllText($Setup, 'setup bytes')
[System.IO.File]::WriteAllText($Portable, 'portable bytes')
[System.IO.File]::WriteAllText("$Setup.sig", 'U0VUVVAtU0lH')
[System.IO.File]::WriteAllText("$Portable.sig", 'UE9SVEFCTEUtU0lH')

$Created = @{ Status = 200; Body = '{"version":{"id":7,"status":"draft"},"reused":false}' }
$Uploaded = @{ Status = 200; Body = '{"id":7,"has_setup_signature":true,"has_portable_signature":true}' }
$Published = @{ Status = 200; Body = '{"id":7,"status":"published"}' }

function Invoke-Sequence {
    param([Parameter(Mandatory)][object[]]$Responses, [string]$BaseUrl)

    $server = Start-FakeServer -Responses $Responses
    $url = if ($BaseUrl) { $BaseUrl } else { $server.BaseUrl }
    $result = $null
    $message = Get-ThrownMessage {
        $script:SequenceResult = Publish-DesktopRelease -BaseUrl $url -PublishKey $Key -Version '9.8.7' `
            -NotesHe "- תיקון`n- שיפור" -NotesEn "- A fix`n- A `"quoted`" \ change" -Setup $Setup -Portable $Portable -WorkDir $Work
    }
    $requests = Stop-FakeServer $server
    $result = $script:SequenceResult
    $script:SequenceResult = $null
    return [pscustomobject]@{ Result = $result; Message = $message; Requests = $requests; Url = $url }
}

function Assert-QuietFailure {
    param([Parameter(Mandatory)]$Run, [Parameter(Mandatory)][string]$What)
    Assert-True ($null -ne $Run.Message) "$What fails"
    Assert-True ($Run.Message -notlike "*$($Run.Url)*" -and $Run.Message -notlike '*localhost*') "$What does not name the server"
    Assert-True ($Run.Message -notlike "*$Key*" -and $Run.Message -cnotlike '*shesh_*') "$What does not show the key"
    Assert-True ($Run.Message -notlike "*$Marker*") "$What does not repeat the server's answer"
}

try {
    Write-Host 'server address'
    Assert-True ((ConvertTo-ReleaseServer 'https://shesh.net/') -ceq 'https://shesh.net') 'a trailing slash is trimmed'
    Assert-True ((ConvertTo-ReleaseServer 'https://Dev.Shesh.net.') -ceq 'https://dev.shesh.net') 'the host is lower-cased and a trailing dot dropped'
    Assert-True ((ConvertTo-ReleaseServer 'https://shesh.net:8443') -ceq 'https://shesh.net:8443') 'a non-default port is kept'
    foreach ($bad in @('', '   ', 'shesh.net', '/api', 'http://secret-marker.net', 'https://user:pw@secret-marker.net',
            'https://secret-marker.net/?a=1', 'https://secret-marker.net/#x', 'https://secret-marker.net/api',
            'https://localhost', 'https://shesh.test', 'https://a.shesh.invalid', 'https://example.com', 'https://dev.example.com',
            'https://server.example')) {
        $message = Get-ThrownMessage { ConvertTo-ReleaseServer $bad }
        Assert-True ($message -and $message -notlike '*secret-marker*' -and $message -notlike '*pw*') "refuses [$bad] without repeating it"
    }

    Write-Host 'publish key format'
    Assert-True (Test-PublishKeyFormat $Key) 'a key in the server''s shape is accepted'
    foreach ($bad in @($null, '', "$Key`n", " $Key", "$Key ", ($Key.Substring(0, $Key.Length - 1)), "${Key}A", $Key.ToUpperInvariant(),
            ('shesh_' + ('x' * 42) + '!'), 'shesh_<paste the key here>', ($Key.Replace('shesh_', 'other_')))) {
        Assert-True (-not (Test-PublishKeyFormat $bad)) 'a key in another shape is refused'
    }

    Write-Host 'curl config values'
    Assert-True ((ConvertTo-CurlConfigValue 'a"b\c') -ceq '"a\"b\\c"') 'quotes and backslashes are escaped'

    Write-Host 'version and artifact names'
    $setupPath, $portablePath = Get-ReleaseArtifacts -ArtifactDir 'D:\out' -Version '1.2.3'
    Assert-True ($setupPath -ceq 'D:\out\Code-Shesh-Setup-1.2.3.exe' -and $portablePath -ceq 'D:\out\Code-Shesh-Portable-1.2.3.zip') 'the artifact names match what the server stores'
    Assert-True ((Get-ReleaseVersion -RepoRoot $RepoRoot) -match '\A\d+\.\d+\.\d+') 'the repository versions agree'
    $fakeRepo = Join-Path $Work 'repo'
    [void](New-Item -ItemType Directory -Path (Join-Path $fakeRepo 'src-tauri'))
    [System.IO.File]::WriteAllText((Join-Path $fakeRepo 'src-tauri\tauri.conf.json'), '{"version":"1.0.0"}')
    [System.IO.File]::WriteAllText((Join-Path $fakeRepo 'src-tauri\Cargo.toml'), "[package]`nname = `"x`"`nversion = `"1.0.1`"`n")
    Assert-True ((Get-ThrownMessage { Get-ReleaseVersion -RepoRoot $fakeRepo }) -like '*1.0.0*1.0.1*') 'a version mismatch stops the release'

    Write-Host 'publish sequence'
    $run = Invoke-Sequence -Responses @($Created, $Uploaded, $Published)
    Assert-True ($null -eq $run.Message) 'a full publish succeeds'
    Assert-True ($run.Result.Id -eq 7 -and $run.Result.Status -ceq 'published') 'the result names the row and its status'
    Assert-True ($run.Requests.Count -eq 3) 'three requests are sent'
    Assert-True (($run.Requests.Path -join ' ') -ceq '/api/v1/desktop/publish/version /api/v1/desktop/publish/version/7/files /api/v1/desktop/publish/version/7/finalize') 'create, files and finalize, in order'
    Assert-True (@($run.Requests | Where-Object { $_.Key -cne $Key }).Count -eq 0) 'every request carries the publish key'
    $create = $run.Requests[0].Body | ConvertFrom-Json
    Assert-True ($create.version -ceq '9.8.7' -and $create.channel -ceq 'stable') 'create names the version on the stable channel'
    Assert-True ($create.min_supported_version -ceq '') 'create clears the minimum supported version explicitly'
    Assert-True ($create.notes_he -ceq "- תיקון`n- שיפור" -and $create.notes_en -ceq "- A fix`n- A `"quoted`" \ change") 'the notes arrive unchanged'
    $files = $run.Requests[1].Body
    foreach ($field in 'setup', 'setup_sig', 'portable', 'portable_sig') {
        Assert-True ($files -like "*name=`"$field`"*") "the upload carries the $field field"
    }
    Assert-True ($files -like '*setup bytes*' -and $files -like '*portable bytes*') 'the upload carries both files'
    Assert-True ($files -like '*U0VUVVAtU0lH*' -and $files -like '*UE9SVEFCTEUtU0lH*') 'the upload carries both signatures'
    $final = $run.Requests[2].Body | ConvertFrom-Json
    Assert-True ($final.publish -eq $true -and $final.min_supported_version -ceq '') 'finalize publishes and clears the minimum supported version'

    $run = Invoke-Sequence -Responses @($Created, @{ Status = 500; Body = "{`"detail`":`"$Marker`"}" }, $Published)
    Assert-QuietFailure $run 'a failed upload'
    Assert-True ($run.Message -like '*Upload the files*HTTP status 500*') 'a failed upload names the step and the status'
    Assert-True ($run.Requests.Count -eq 2) 'a failed upload stops before finalize'

    $run = Invoke-Sequence -Responses @(@{ Status = 200; Body = "<html>$Marker</html>" })
    Assert-QuietFailure $run 'an answer that is not JSON'
    Assert-True ($run.Message -like '*not JSON*') 'an answer that is not JSON is named as such'

    $run = Invoke-Sequence -Responses @($Created, @{ Status = 200; Body = '{"has_setup_signature":true}' }, $Published)
    Assert-QuietFailure $run 'an upload that lost a signature'
    Assert-True ($run.Requests.Count -eq 2) 'an upload that lost a signature stops before finalize'

    $run = Invoke-Sequence -Responses @($Created, $Uploaded, @{ Status = 200; Body = '{"id":7,"status":"draft"}' })
    Assert-QuietFailure $run 'a finalize that did not publish'

    $run = Invoke-Sequence -Responses @(@{ Status = 401; Body = "{`"detail`":`"$Marker`"}" })
    Assert-QuietFailure $run 'a refused key'
    Assert-True ($run.Message -like '*SHESH_PUBLISH_KEY*') 'a refused key points at the key secret'

    $run = Invoke-Sequence -Responses @(@{ Status = 409; Body = "{`"detail`":`"$Marker`"}" })
    Assert-QuietFailure $run 'an existing version'
    Assert-True ($run.Message -like '*docs/desktop/releasing.md*') 'an existing version points at the recovery steps'

    $run = Invoke-Sequence -Responses @(@{ Status = 200; Body = '{"version":{}}' })
    Assert-QuietFailure $run 'a create answer without an id'

    $run = Invoke-Sequence -Responses @($Created) -BaseUrl "http://localhost:$(Get-FreePort)"
    Assert-QuietFailure $run 'a refused connection'
    Assert-True ($run.Message -like '*HTTP status 0*') 'a refused connection reports status 0'

    Write-Host 'signing failures'
    $signerFailures = @(
        @{ Output = "Error incorrect updater private key password: Wrong password for that key $Marker"; Names = 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD does not open'; What = 'a wrong passphrase' }
        @{ Output = "Error incorrect updater private key password: Missing encoded key in secret key $Marker"; Names = 'not of the .key.pub file'; What = 'a key secret that is not a private key' }
        @{ Output = "Error failed to decode base64 secret key: failed to convert base64 to utf8: $Marker"; Names = 'whole line of the .key file'; What = 'a key secret that is not base64 text' }
        @{ Output = "Error Key generation aborted: Unable to find the private key"; Names = 'did not receive TAURI_SIGNING_PRIVATE_KEY'; What = 'a key that never reached the signer' }
        @{ Output = "Error failed to sign file: $Marker"; Names = 'could not read the file'; What = 'a file the signer could not sign' }
        @{ Output = "Error something else: $Marker"; Names = 'both signing secrets'; What = 'an unknown signer error' }
    )
    foreach ($failure in $signerFailures) {
        $hint = Get-SigningFailureHint $failure.Output
        Assert-True ($hint.Contains($failure.Names) -and -not $hint.Contains($Marker)) "$($failure.What) is named without quoting the signer"
    }

    Write-Host 'dev build version'
    Assert-True ((Get-DevVersion -Version '0.3.0' -RunNumber 47) -ceq '0.3.1-dev.47') 'a dev build is the next patch with the run number'
    Assert-True ((Get-DevVersion -Version '1.9.9' -RunNumber 1) -ceq '1.9.10-dev.1') 'the patch number grows past nine'
    foreach ($bad in @('0.3.1-dev.47', '0.3', '0.3.0+5', 'v0.3.0', '0.3.0.1')) {
        Assert-True (Get-ThrownMessage { Get-DevVersion -Version $bad -RunNumber 47 }) "a dev build does not start from [$bad]"
    }
    foreach ($run in @(0, -1)) {
        Assert-True (Get-ThrownMessage { Get-DevVersion -Version '0.3.0' -RunNumber $run }) "a dev build refuses the run number $run"
    }

    Write-Host 'prod guard'
    foreach ($pre in @('0.3.1-dev.47', '1.0.0-rc.1', '1.0.0-rc.1+5')) {
        Assert-True ((Get-ThrownMessage { Assert-ReleaseTarget -Target 'prod' -Version $pre }) -like "*$pre*pre-release*") "prod refuses $pre"
        Assert-True ($null -eq (Get-ThrownMessage { Assert-ReleaseTarget -Target 'dev' -Version $pre })) "dev accepts $pre"
    }
    foreach ($plain in @('0.3.0', '0.3.0+5')) {
        Assert-True ($null -eq (Get-ThrownMessage { Assert-ReleaseTarget -Target 'prod' -Version $plain })) "prod accepts $plain"
    }

    Write-Host 'release gate'
    $sha = 'a' * 40
    function New-Pull {
        param([string]$MergeSha = $sha, [string[]]$Labels = @('release:dev'), [AllowNull()][string]$MergedAt = '2026-12-20T20:00:00Z',
            [string]$Base = 'main', [string]$Title = 'Add a quick filter')
        $pull = @{ title = $Title; merged_at = $MergedAt; merge_commit_sha = $MergeSha; base = @{ ref = $Base }
            labels = @($Labels | ForEach-Object { @{ name = $_ } }) }
        return $pull | ConvertTo-Json -Depth 5 | ConvertFrom-Json
    }
    $dispatch = Get-ReleaseGate -EventName 'workflow_dispatch' -Ref 'refs/heads/main' -Sha $sha
    Assert-True ($dispatch.Build -and $dispatch.Title -ceq '') 'a manual run from main builds'
    Assert-True (-not (Get-ReleaseGate -EventName 'workflow_dispatch' -Ref 'refs/heads/other' -Sha $sha).Build) 'a manual run from another branch builds nothing'
    $labelled = Get-ReleaseGate -EventName 'push' -Ref 'refs/heads/main' -Sha $sha -Pulls @((New-Pull))
    Assert-True ($labelled.Build -and $labelled.Title -ceq 'Add a quick filter') 'a merged pull request labelled release:dev builds, with its title'
    $second = Get-ReleaseGate -EventName 'push' -Ref 'refs/heads/main' -Sha $sha -Pulls @((New-Pull -MergeSha ('c' * 40) -Title 'Other'), (New-Pull))
    Assert-True ($second.Build -and $second.Title -ceq 'Add a quick filter') 'the pull request merged as this commit is the one that counts'
    $flattened = Get-ReleaseGate -EventName 'push' -Ref 'refs/heads/main' -Sha $sha -Pulls @((New-Pull -Title " Two`r`nlines "))
    Assert-True ($flattened.Title -ceq 'Two lines') 'the title becomes one line'
    $notBuilt = @(
        @{ What = 'an unlabelled merge'; Pulls = @((New-Pull -Labels @())) },
        @{ What = 'another label'; Pulls = @((New-Pull -Labels @('release:prod', 'Release:dev'))) },
        @{ What = 'a pull request that was not merged'; Pulls = @((New-Pull -MergedAt $null)) },
        @{ What = 'a pull request merged as another commit'; Pulls = @((New-Pull -MergeSha ('b' * 40))) },
        @{ What = 'a pull request into another branch'; Pulls = @((New-Pull -Base 'next')) },
        @{ What = 'a push with no pull request'; Pulls = @() }
    )
    foreach ($case in $notBuilt) {
        Assert-True (-not (Get-ReleaseGate -EventName 'push' -Ref 'refs/heads/main' -Sha $sha -Pulls $case.Pulls).Build) "$($case.What) builds nothing"
    }
    Assert-True (-not (Get-ReleaseGate -EventName 'push' -Ref 'refs/heads/next' -Sha $sha -Pulls @((New-Pull))).Build) 'a push to another branch builds nothing'
    Assert-True (-not (Get-ReleaseGate -EventName 'schedule' -Ref 'refs/heads/main' -Sha $sha -Pulls @((New-Pull))).Build) 'another event builds nothing'

    Write-Host 'dev build notes'
    $devNotes = Get-DevReleaseNotes -Version '0.3.1-dev.47' -Title ' Add a quick filter '
    Assert-True ($devNotes.Ok -and $devNotes.HeText -ceq 'Dev build 0.3.1-dev.47: Add a quick filter' -and $devNotes.EnText -ceq $devNotes.HeText) 'both languages read the title'
    Assert-True ((Get-DevReleaseNotes -Version '0.3.1-dev.47' -Title '').EnText -ceq 'Dev build 0.3.1-dev.47') 'an empty title leaves the version'
    foreach ($code in @(0x2010, 0x2013, 0x2014, 0x2015, 0x2043, 0x2212, 0xFE58, 0xFE63, 0xFF0D)) {
        $dashed = Get-DevReleaseNotes -Version '0.3.1-dev.47' -Title "Sync $([char]$code) faster"
        Assert-True ($dashed.HeText -ceq 'Dev build 0.3.1-dev.47: Sync - faster' -and $dashed.EnText -ceq $dashed.HeText) ('a title with U+{0:X4} shows a plain hyphen' -f $code)
    }

    Write-Host 'writing a dev version'
    $devRepo = Join-Path $Work 'dev-repo'
    [void](New-Item -ItemType Directory -Path (Join-Path $devRepo 'src-tauri'))
    $confText = "{`r`n  `"productName`": `"X`",`r`n  `"version`": `"0.3.0`",`r`n  `"plugins`": { `"updater`": { `"pubkey`": `"k`" } }`r`n}`r`n"
    $cargoText = "[package]`nname = `"x`"`nversion = `"0.3.0`"`n`n[dependencies.y]`nversion = `"0.3.0`"`n"
    [System.IO.File]::WriteAllText((Join-Path $devRepo 'src-tauri\tauri.conf.json'), $confText)
    [System.IO.File]::WriteAllText((Join-Path $devRepo 'src-tauri\Cargo.toml'), $cargoText)
    Set-ReleaseVersion -RepoRoot $devRepo -Version '0.3.1-dev.47'
    Assert-True ((Get-ReleaseVersion -RepoRoot $devRepo) -ceq '0.3.1-dev.47') 'both files carry the dev version'
    Assert-True ([System.IO.File]::ReadAllText((Join-Path $devRepo 'src-tauri\tauri.conf.json')) -ceq $confText.Replace('"0.3.0"', '"0.3.1-dev.47"')) 'tauri.conf.json changes only its version'
    Assert-True ([System.IO.File]::ReadAllText((Join-Path $devRepo 'src-tauri\Cargo.toml')) -ceq $cargoText.Replace("name = `"x`"`nversion = `"0.3.0`"", "name = `"x`"`nversion = `"0.3.1-dev.47`"")) 'Cargo.toml changes only the package version'

    Write-Host 'script entry'
    $release = Join-Path $ScriptsDir 'release.ps1'
    $output = & pwsh -NoProfile -File $release -Mode Build -ArtifactDir $Work -DevRun 5 -Target prod 2>&1 | Out-String
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*dev only*') 'a dev build cannot target prod'
    $output = & pwsh -NoProfile -File $release -Mode Build -ArtifactDir $Work -DevRun 5 2>&1 | Out-String
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*dev only*') 'a dev build needs the dev target'
    $output = & pwsh -NoProfile -File $release -Mode Build -ArtifactDir $Work -DevRun 0 -Target dev 2>&1 | Out-String
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*positive*') 'a dev build needs a run number'
    $output = & pwsh -NoProfile -File $release -Mode Publish -ArtifactDir $Work -Server 'https://shesh.net' 2>&1 | Out-String
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*-Target*') 'Publish needs a target'
    $output = & pwsh -NoProfile -File $release -Mode Publish -Target prod -ArtifactDir $Work -Server 'http://secret-marker.test' 2>&1 | Out-String
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*https://*' -and $output -notlike '*secret-marker*') 'Publish refuses a plain http server without naming it'
    $output = & pwsh -NoProfile -File $release -Mode Build -ArtifactDir $Work 2>&1 | Out-String
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*already exists*') 'Build refuses an artifact directory that already exists'
    $env:SHESH_PUBLISH_KEY = 'shesh_placeholder'
    $output = & pwsh -NoProfile -File $release -Mode Publish -Target prod -ArtifactDir $Work -Server 'https://shesh.net' 2>&1 | Out-String
    Remove-Item Env:SHESH_PUBLISH_KEY
    Assert-True ($LASTEXITCODE -eq 1 -and $output -like '*not a Shesh publish key*' -and $output -notlike '*placeholder*') 'Publish refuses a placeholder key without showing it'
}
finally {
    Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue
}

if ($script:Fail -gt 0) { Write-Host "$($script:Fail) FAILED" -ForegroundColor Red; exit 1 }
Write-Host 'ALL GREEN' -ForegroundColor Green
exit 0
