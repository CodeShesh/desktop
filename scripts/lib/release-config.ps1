<#
.SYNOPSIS
  release.config.json reader for the Code Shesh release pipeline.

.DESCRIPTION
  Pure PowerShell (5.1 and 7). Dot-source it:

      . "$PSScriptRoot\lib\release-config.ps1"

  The config answers two questions the release runner should never have to be
  told twice: "which server am I publishing to?" and "with which key?".

      {
        "servers": {
          "dev":  { "url": "https://dev.example.test", "publishKey": "sk_dev_…" },
          "prod": { "url": "https://shesh.net",        "publishKey": "sk_prod_…" }
        },
        "defaultTarget":  "dev",
        "defaultChannel": "stable",
        "publishKey":     "",
        "publishKeyFile": "%USERPROFILE%\\.shesh\\publish-key.txt"
      }

  A server entry may be EITHER a plain URL string (the original form, still
  fully supported) OR an object with "url" and an optional "publishKey". Each
  server has its own key, which is why the key belongs next to the URL.

  The file is per-machine and NOT tracked in git — it holds live credentials.
  `release.config.example.json` is the tracked template.

  BOTH live in `scripts\`, next to release.ps1, where
  `Resolve-ReleaseConfigPath` finds them.

  Nothing here prints, and nothing here throws for a missing file — a missing
  config is a normal, supported state (built-in defaults are used). Only a
  BROKEN config is an error, and it is returned as a message for the caller to
  render.
#>

$script:ReleaseConfigLibDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$script:ReleaseConfigScriptsDir = Split-Path -Parent $script:ReleaseConfigLibDir

$script:ReleaseKeyPlaceholder = 'paste-your-publish-key-here'

function Resolve-ReleaseConfigPath {
    param([string]$Explicit = '')

    $preferred = Join-Path $script:ReleaseConfigScriptsDir 'release.config.json'
    $out = @{
        Path      = $preferred
        Example   = (Join-Path $script:ReleaseConfigScriptsDir 'release.config.example.json')
        Preferred = $preferred
        Explicit  = $false
    }

    if ($Explicit -and $Explicit.Trim()) {
        $out.Path = $Explicit.Trim()
        $out.Explicit = $true
    }

    return $out
}

function Get-ReleaseConfigDefaults {
    return @{
        Servers        = @{ prod = 'https://shesh.net' }
        ServerKeys     = @{}
        PublishKey     = ''
        DefaultTarget  = 'prod'
        DefaultChannel = 'stable'
        PublishKeyFile = (Join-Path $env:USERPROFILE '.shesh\publish-key.txt')
    }
}

function Get-ReleaseConfig {
    param([Parameter(Mandatory)][string]$Path)

    $defaults = Get-ReleaseConfigDefaults
    $out = @{
        Exists         = $false
        Ok             = $true
        Error          = ''
        Path           = $Path
        Servers        = $defaults.Servers
        ServerKeys     = $defaults.ServerKeys
        PublishKey     = $defaults.PublishKey
        DefaultTarget  = $defaults.DefaultTarget
        DefaultChannel = $defaults.DefaultChannel
        PublishKeyFile = $defaults.PublishKeyFile
        Source         = 'built-in defaults'
    }

    if (-not (Test-Path -LiteralPath $Path)) { return $out }
    $out.Exists = $true
    $out.Source = 'file'

    $raw = ''
    try { $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8) }
    catch {
        $out.Ok = $false
        $out.Error = "could not read $Path - $($_.Exception.Message)"
        return $out
    }
    if (-not $raw.Trim()) {
        $out.Ok = $false
        $out.Error = "$Path is empty - copy release.config.example.json over it"
        return $out
    }
    $raw = $raw.TrimStart([char]0xFEFF)

    $json = $null
    try { $json = $raw | ConvertFrom-Json }
    catch {
        $out.Ok = $false
        $out.Error = "$Path is not valid JSON - $($_.Exception.Message)"
        return $out
    }
    if ($null -eq $json) {
        $out.Ok = $false
        $out.Error = "$Path did not parse into an object"
        return $out
    }

    $names = @($json.PSObject.Properties.Name)

    if ($names -contains 'servers' -and $json.servers) {
        $servers = @{}
        $serverKeys = @{}
        foreach ($prop in $json.servers.PSObject.Properties) {
            $name = $prop.Name.ToLowerInvariant()
            $value = $prop.Value
            if ($null -eq $value) { continue }

            $url = ''
            $key = ''

            if ($value -is [string]) {
                $url = $value.Trim()
            }
            elseif ($value -is [System.Management.Automation.PSCustomObject] -or $value -is [hashtable]) {
                $fields = if ($value -is [hashtable]) { @($value.Keys) } else { @($value.PSObject.Properties.Name) }
                $urlField = @($fields | Where-Object { $_ -ieq 'url' })[0]
                if (-not $urlField) {
                    $out.Ok = $false
                    $out.Error = "$Path : server `"$name`" is an object without a `"url`" field - use { `"url`": `"https://…`", `"publishKey`": `"…`" } or a plain URL string"
                    return $out
                }
                $url = ([string]$value.$urlField).Trim()
                $keyField = @($fields | Where-Object { $_ -ieq 'publishKey' })[0]
                if ($keyField) { $key = ([string]$value.$keyField).Trim() }
            }
            else {
                $out.Ok = $false
                $out.Error = "$Path : server `"$name`" must be a URL string or an object with `"url`" and an optional `"publishKey`" (got $($value.GetType().Name))"
                return $out
            }

            $url = $url.TrimEnd('/')
            if (-not $url) { continue }
            $servers[$name] = $url
            if ($key -and $key -ine $script:ReleaseKeyPlaceholder) { $serverKeys[$name] = $key }
        }
        $out.ServerKeys = $serverKeys
        if ($servers.Count -eq 0) {
            $out.Ok = $false
            $out.Error = "$Path has an empty `"servers`" map - it needs at least one name -> url entry"
            return $out
        }
        foreach ($key in @($servers.Keys)) {
            if ($servers[$key] -notmatch '^https?://') {
                $out.Ok = $false
                $out.Error = "$Path : server `"$key`" is not a full URL (got '$($servers[$key])') - it must start with http:// or https://"
                return $out
            }
        }
        $out.Servers = $servers
    }

    if ($names -contains 'defaultTarget' -and ([string]$json.defaultTarget).Trim()) {
        $target = ([string]$json.defaultTarget).Trim().ToLowerInvariant()
        if (-not $out.Servers.ContainsKey($target)) {
            $out.Ok = $false
            $out.Error = "$Path : defaultTarget '$target' is not one of the configured servers ($((@($out.Servers.Keys) | Sort-Object) -join ', '))"
            return $out
        }
        $out.DefaultTarget = $target
    }
    elseif (-not $out.Servers.ContainsKey($out.DefaultTarget)) {
        $out.DefaultTarget = @($out.Servers.Keys | Sort-Object)[0]
    }

    if ($names -contains 'defaultChannel' -and ([string]$json.defaultChannel).Trim()) {
        $channel = ([string]$json.defaultChannel).Trim().ToLowerInvariant()
        if ($channel -notin @('stable', 'beta')) {
            $out.Ok = $false
            $out.Error = "$Path : defaultChannel must be 'stable' or 'beta' (got '$channel')"
            return $out
        }
        $out.DefaultChannel = $channel
    }

    if ($names -contains 'publishKeyFile' -and ([string]$json.publishKeyFile).Trim()) {
        $out.PublishKeyFile = [System.Environment]::ExpandEnvironmentVariables(([string]$json.publishKeyFile).Trim())
    }

    if ($names -contains 'publishKey' -and ([string]$json.publishKey).Trim()) {
        $topKey = ([string]$json.publishKey).Trim()
        if ($topKey -ine $script:ReleaseKeyPlaceholder) { $out.PublishKey = $topKey }
    }

    return $out
}

function Get-ReleasePublishKeyFromConfig {
    param(
        [Parameter(Mandatory)]$Config,
        [string]$Target = ''
    )

    $file = 'release.config.json'
    if ($Config.Path) { $file = Split-Path -Leaf $Config.Path }

    if ($Target) {
        $key = $Target.Trim().ToLowerInvariant()
        if ($Config.ServerKeys -and $Config.ServerKeys.ContainsKey($key) -and $Config.ServerKeys[$key]) {
            return @{ Key = $Config.ServerKeys[$key]; Source = "$file (server '$key')" }
        }
    }
    if ($Config.PublishKey) {
        return @{ Key = $Config.PublishKey; Source = "$file (top-level publishKey)" }
    }
    return $null
}

function Resolve-ReleaseServer {
    param(
        [Parameter(Mandatory)]$Config,
        [string]$Server = '',
        [string]$Target = ''
    )

    $out = @{ Ok = $true; Error = ''; Url = ''; Target = ''; Origin = ''; Explicit = $false }

    if ($Target) {
        $key = $Target.Trim().ToLowerInvariant()
        if (-not $Config.Servers.ContainsKey($key)) {
            $out.Ok = $false
            $out.Error = "-Target '$Target' is not configured. Known targets: $((@($Config.Servers.Keys) | Sort-Object) -join ', ')"
            return $out
        }
        $out.Target = $key
        $out.Url = $Config.Servers[$key]
        $out.Origin = "config: $key"
        $out.Explicit = $true
    }
    else {
        $key = $Config.DefaultTarget
        if (-not $Config.Servers.ContainsKey($key)) {
            $out.Ok = $false
            $out.Error = "defaultTarget '$key' is not one of the configured servers"
            return $out
        }
        $out.Target = $key
        $out.Url = $Config.Servers[$key]
        $out.Origin = if ($Config.Exists) { "config: $key (defaultTarget)" } else { "built-in default: $key" }
        $out.Explicit = $false
    }

    if ($Server) {
        $url = $Server.Trim().TrimEnd('/')
        $out.Url = $url
        $out.Explicit = $true
        $named = @($Config.Servers.Keys | Where-Object { $Config.Servers[$_] -ieq $url })
        if ($named.Count -gt 0) {
            $out.Target = $named[0]
            $out.Origin = "-Server override (= $($named[0]))"
        }
        else {
            $out.Target = ''
            $out.Origin = '-Server override'
        }
    }

    return $out
}
