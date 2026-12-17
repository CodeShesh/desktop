# Releasing the desktop app

A release builds the app, signs it with the updater key, packages the installer and the portable ZIP, and publishes them to the Code Shesh server, which serves the downloads and the updates the app checks for.

`scripts/release.ps1` does all of it in one command on a Windows machine that holds the signing key. This document describes that local path. The output goes to `releases/`, which is build output and is not tracked.

## The one command

```powershell
.\scripts\release.ps1
```

It runs preflight checks, builds the app signed (`cargo tauri build` inside an MSVC environment), checks that the `.sig` files exist, packages the portable ZIP, organises everything into `releases/desktop/<version>/`, optionally publishes it, and prints a summary of every file with its size and SHA-256.

```powershell
.\scripts\release.ps1              # build, sign and organise
.\scripts\release.ps1 -SkipBuild   # no build, only re-organise existing artifacts
.\scripts\release.ps1 -BumpPatch   # 0.1.0 -> 0.1.1, then build
.\scripts\release.ps1 -BumpMinor   # 0.1.0 -> 0.2.0, then build
.\scripts\release.ps1 -Publish     # and upload and publish the release to the server
```

The bump flags change the version in both `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Every external call has a time limit, so the script cannot hang. A missing installer signature stops the run, because without a `.sig` no installation can update.

The build needs `tauri-cli` 2.12 or newer. Quote the version when installing it: `cargo install tauri-cli --version "^2" --locked`. Without the quotes, `cmd` drops the `^` and installs an old exact version that cannot build this repository's NSIS template.

The signing key is passphrase protected. The script takes the passphrase from `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` or from a hidden prompt, and never prints it. See [signing-key.md](signing-key.md).

## Publishing to the server

```powershell
# A new release end to end: server from the config, notes from the changelog
.\scripts\release.ps1 -BumpPatch -Publish

# Production needs the explicit target
.\scripts\release.ps1 -BumpPatch -Publish -Target prod

# A draft on a test server, for review before it goes live
.\scripts\release.ps1 -Draft -Target dev
```

The publish step creates the version on the server, uploads the installer and the portable ZIP with their signatures, and publishes. It ends by printing the download URLs. It changes nothing local: if publishing fails, `releases/` is intact and can be published again or uploaded by hand.

### The config file

`scripts/release.config.json` holds the server addresses and their publish keys, so neither has to be typed again. It is per machine and is not tracked, because it holds live credentials. Start from the tracked template:

```powershell
if (-not (Test-Path scripts\release.config.json)) { Copy-Item scripts\release.config.example.json scripts\release.config.json }
```

```json
{
  "servers": {
    "dev":  { "url": "https://dev.example.test", "publishKey": "<the dev key>" },
    "prod": { "url": "https://shesh.net",        "publishKey": "<the prod key>" }
  },
  "defaultTarget": "dev",
  "defaultChannel": "stable",
  "publishKeyFile": "%USERPROFILE%\\.shesh\\publish-key.txt"
}
```

| Field | Meaning |
| --- | --- |
| `servers` | A map from a name to a server. A value is a URL string or an object with `url` and an optional `publishKey` |
| `servers.<name>.publishKey` | That server's own publish key. Each server has a different key |
| `defaultTarget` | The name used when `-Target` is omitted. It must exist in `servers` |
| `defaultChannel` | `stable` or `beta`, used when `-Channel` is omitted |
| `publishKey` | One key for every server. A per-server key wins over it |
| `publishKeyFile` | A file that holds the key. Environment variables such as `%USERPROFILE%` are expanded |

Precedence: `-Server` wins over `-Target`, which wins over `defaultTarget`. The preflight prints the address and where it came from. With no config file the script uses `https://shesh.net` as its only built-in server and names the template to copy. A config that is not valid JSON stops the run with a message that says what to fix.

**Production is never a default.** Publishing to `prod` always needs an explicit `-Target prod`, even when `defaultTarget` is `prod`. `-Server https://shesh.net` also counts as explicit. A production release reaches every installation and cannot be taken back.

### The publish key

1. On the server, open `/admin/desktop`, choose **publish key**, and generate one. It is shown once; the server keeps only a hash. Generating a new key invalidates the old one.
2. Put it in `scripts/release.config.json`, next to the server it belongs to.

The script looks for the key in this order and uses the first it finds:

1. `-PublishKey "<key>"`. Least preferred: it lands in the shell history.
2. `servers.<target>.publishKey` in the config. The normal path.
3. The top-level `publishKey` in the config.
4. The file named by `publishKeyFile`.
5. `$env:SHESH_PUBLISH_KEY`.

A `-Server` URL that the config does not list never gets a per-server key. The key is never printed and never appears on a child process's command line. It grants access to the three publish endpoints only.

### Release notes and the changelog

Notes come from the `## [Unreleased]` section of `CHANGELOG.md`, unless `-NotesHe` and `-NotesEn` are given. Every change adds one short line in each language as it is made:

```markdown
## [Unreleased]
### he
- תיאור קצר של השינוי
### en
- One short line describing the change
```

Both lists must have at least one line, or the publish stops: this text is what users read in the update dialog. A successful `-Publish` closes `[Unreleased]` into `[<version>] - <date>` and opens a new empty `[Unreleased]` above it. `-Draft` and a failed publish leave the file untouched. Notes given on the command line bypass the changelog, and that run does not close `[Unreleased]`.

### What stops a publish

- **The version is already published.** The server answers 409. A shipped release is never overwritten, because installations already trust its signature. Bump the version.
- **The installer has no `.sig`.** The run stops before anything is uploaded.
- **A missing or wrong key.** The server answers 401, and the script explains how to generate and store a key.
- **An unreachable server.** The preflight checks the address before the build.

Running again after a failure is safe: the server reuses the existing draft of the same version. Before a re-run, open the version in `/admin/desktop`. If it is already published, do nothing. If it is a leftover draft, check its files and its minimum version first, because a reused draft keeps the values it had.

### Flags

| Flag | Meaning |
| --- | --- |
| `-Publish` | Upload and publish |
| `-Draft` | Upload and leave the version as a draft to approve in `/admin/desktop`. Implies `-Publish`, and never closes the changelog |
| `-Target <name>` | A server from the config by name |
| `-Config <path>` | Another config file. The default is `scripts\release.config.json` |
| `-Server <url>` | An explicit address. Wins over `-Target` |
| `-Channel stable\|beta` | The release channel |
| `-NotesHe`, `-NotesEn` | Notes per language. Win over the changelog |
| `-MinSupported <version>` | Installations below this version get a required update. Each can postpone it up to three times for that version, and is then blocked until it updates |
| `-PublishKey <key>` | Avoid; see above |

## Organising only

```powershell
pwsh -File scripts/package-releases.ps1
```

It copies the installer, the portable ZIP and their signatures from the build folders into `releases/desktop/<version>/`, with a `README.txt` and `SHA256SUMS.txt`. It reads the version from `src-tauri/tauri.conf.json`. Run `cargo tauri build` and `scripts/package-portable.ps1` first.

```
releases/
  desktop/<version>/
    Code-Shesh-Setup-<version>.exe          installer, regular or portable mode
    Code-Shesh-Setup-<version>.exe.sig      updater signature
    Code-Shesh-Portable-<version>.zip       portable build, no installer
    Code-Shesh-Portable-<version>.zip.sig   updater signature
    SHA256SUMS.txt
    README.txt
```

## Publishing by hand

When no publish key is available:

1. Open `/admin/desktop` on the server and create a version with the number from `tauri.conf.json` and the notes.
2. Upload `Code-Shesh-Setup-<version>.exe` and `Code-Shesh-Portable-<version>.zip` from `releases/desktop/<version>/`, each with its `.sig`.
3. Set the version to published. Only then can users download it and update to it.

Without the `.sig` files the admin page shows a warning, and installations cannot verify the update.

## Tests

```powershell
pwsh -File scripts/tests/changelog-parse.tests.ps1
pwsh -File scripts/tests/release-config.tests.ps1
pwsh -File scripts/tests/updater-signature.tests.ps1
```
