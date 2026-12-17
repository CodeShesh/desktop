# Development

## Requirements

- Windows 10 or 11, 64-bit.
- Rust from [rustup](https://rustup.rs), stable channel, toolchain `x86_64-pc-windows-msvc`. The crate needs Rust 1.88 or newer.
- Visual Studio Build Tools with the "Desktop development with C++" workload, for the MSVC linker.
- Node.js 24, for the tests in `tests-js/`.
- The Tauri CLI, for running and bundling the app: `cargo install tauri-cli --version "^2" --locked`.

Run every `cargo` command from PowerShell, never from Git Bash. Git Bash puts its own `link.exe` ahead of the MSVC linker on `PATH`, and every Rust binary then fails to link. If the MSVC tools are not on `PATH`, load them first:

```powershell
cmd /c '"C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul 2>&1 && cargo build'
```

## Layout

| Path | What it holds |
| --- | --- |
| `ui/` | The interface: `index.html`, `styles.css`, `app.js`, the quick palette, and the `he` and `en` text catalogs in `ui/i18n/` |
| `src-tauri/src/` | The Rust core and the Tauri commands: `vault.rs` (encrypted vault), `totp.rs`, `sync.rs`, `portable.rs` (import and export), `updater.rs` and `selfupdate.rs`, `paths.rs` (installed or portable data folder) |
| `src-tauri/tests/` | Integration tests and fixed test vectors |
| `tests-js/` | Node tests for the import parsers and the interface |
| `scripts/` | Release, packaging and installer-art scripts, with their tests in `scripts/tests/` |

## Run the app

```powershell
cargo tauri dev
```

The window opens with the interface from `ui/`. The vault is `shesh.vault` in `%APPDATA%\CodeShesh`, or next to the program when a file named `portable` or `portable.txt` sits beside it.

## Checks

The same checks run in CI. From `src-tauri`:

```powershell
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

`cargo test --no-default-features` builds only the core (vault, TOTP, paths) without Tauri.

From the repository root:

```powershell
node tests-js/run.js
node tests-js/password-strength.test.js
```

`run.js` runs the website's import parsers, mirrored in `tests-js/site-parsers.js`, over the fixtures in `tests-js/fixtures/`, and compares the result with `tests-js/expected-site.json`. `src-tauri/src/portable.rs` checks the Rust parsers against the same snapshot, so a change to one side must be matched on the other.

The release scripts have plain PowerShell tests, with nothing to install:

```powershell
pwsh -File scripts/tests/changelog-parse.tests.ps1
pwsh -File scripts/tests/release-config.tests.ps1
pwsh -File scripts/tests/updater-signature.tests.ps1
```

### Interface tests in a browser

`tests-js/add-form-link.test.js`, `tests-js/phone-ids.test.js` and `tests-js/render-desktop-cards.js` load the interface in a headless Chrome. They need the packages in `tests-js/package.json` and a Chrome or Chrome for Testing binary:

```powershell
cd tests-js
npm ci
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node add-form-link.test.js
node phone-ids.test.js
node render-desktop-cards.js
```

`render-desktop-cards.js` also writes the screenshots in `tests-js/render-shots/`.

## Changelog

Every change adds one short line in Hebrew and one in English under `## [Unreleased]` in `CHANGELOG.md`, in the same pull request. The release turns that section into the version's notes. See [releasing.md](releasing.md).
