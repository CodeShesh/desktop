# AGENTS.md

Orientation for an AI agent working in this repository. Read it before your first edit.

## What this is

The Code Shesh desktop app for Windows: Tauri 2, a Rust core in `src-tauri/`, and a plain HTML, CSS and JavaScript interface in `ui/`. Real users install it and it checks for updates on its own, so assume every change reaches somebody.

The server, the website and the browser extension live in other repositories. This repository is public. Its source is readable by anyone, but it is not open source: see `LICENSE`.

Product boundary: Code Shesh is a two-factor authentication hub. It is not a password manager and does not become one.

## Running things

Run every `cargo` command from PowerShell, never from Git Bash: Git Bash puts its own `link.exe` ahead of the MSVC linker and every Rust binary fails to link.

```powershell
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked

cd ..
node tests-js/password-strength.test.js
node tests-js/brand-colours.test.js
pwsh -File scripts/tests/changelog-parse.tests.ps1
pwsh -File scripts/tests/updater-signature.tests.ps1
pwsh -File scripts/tests/release.tests.ps1
```

`docs/desktop/development.md` in GlikMedia/Shesh has the full setup, including the browser tests in `tests-js/`.

## Hard rules

Breaking one is a defect.

1. **No em dash or other dash-like Unicode character in text a user can see.** Rephrase, or use a plain hyphen. `src-tauri/tests/ui_catalogs.rs` enforces it for the catalogs, the installer text and the portable readme.
2. **No AI attribution anywhere**: not in commit messages, pull request text, code comments or issue comments.
3. **No hardcoded user-facing text.** Every string lives in `ui/i18n/he.json` and `ui/i18n/en.json`, with the same keys and the same placeholders in both. Errors that come from Rust are `snake_case` codes, never sentences, and the interface translates them.
4. **Every change adds its changelog lines.** One short line in Hebrew under `### he` and one in English under `### en`, in the `## [Unreleased]` section of `CHANGELOG.md`, in the same pull request. The release turns that section into the update notes users read.
5. **Test data uses fake domains only**: `example.com`, `.test`, `.invalid`. Never a real person's name, email address, user name, home folder or network address.
6. **No working secret in a tracked file.** A password, PIN or key that a test creates for itself is random for each run (see the `Uuid::new_v4()` passwords in the vault tests, `New-PublishKey` in `scripts/tests/release.tests.ps1` and the one-time updater keys in `src-tauri/tests/support/updater_signing.rs`). The compatibility vectors that prove files written by other programs and older builds still load live in the shared core, CodeShesh/core. Earlier commits here still hold old copies, so `.gitleaks.toml` keeps them allowlisted by exact file, never by folder.
7. **No comments in code.** Make the code explain itself through names, structure and types. Configuration files may explain a setting.

## Public repository rules

- Pull request text, commit messages, issues and comments are in English only. The Hebrew summary that the Shesh monorepo asks for does not apply here.
- Pull request text, commit messages and issues never describe a vulnerability that is not fixed and released. A security fix goes through a private GitHub security advisory and is disclosed after the release.
- Never name internal hosts, private servers or customers. A server address in a test, an example or a document is `https://shesh.net` or an `example.test` name.
- A dependency, a GitHub Action or a toolchain version is adopted only after it has been public for at least seven days. Dependabot's `cooldown` enforces this for version updates, but not for security updates, so a security-update pull request merges only when the new version has been public for seven days.
- Every action in a workflow is pinned to a full commit SHA. A downloaded tool is pinned to a version and checked against its SHA-256.
- Workflows get `permissions: contents: read` and no secrets, unless the owner decides otherwise for a specific workflow. The Release workflow is that exception: its signing and publishing secrets live in two environments that only the owner can approve. A third environment, `desktop-record`, holds only the token that records each release in GlikMedia/Shesh. See `docs/desktop/releasing.md` in GlikMedia/Shesh.
- Documents about this app, such as how to develop, release and sign it, live in `docs/desktop/` of the private repository GlikMedia/Shesh. Add no document here: this repository holds the code, `README.md`, `CHANGELOG.md`, `SECURITY.md`, the licence and the third-party notices.
- Adding a collaborator to this repository is a security decision for the owner.
- The owner merges.

## Things that pair with each other

- The vault, sync, account linking, import parsers, codes and analytics come from the shared core, CodeShesh/core, pinned to one commit in `src-tauri/Cargo.toml`. The app implements only the core's `Http` trait, in `src-tauri/src/http.rs`. Moving the pin is a change of its own: read the core's changelog, and add to `ui/i18n/` every new error code the core can return.
- The updater public key is embedded twice, in `src-tauri/tauri.conf.json` and in `src-tauri/src/selfupdate.rs`. A test fails if they differ. The rotation takes two releases: `docs/desktop/signing-key.md` in GlikMedia/Shesh.
- `rust-toolchain.toml` names the Rust release that CI and the Release workflow build with. `scripts/install-minisign.ps1` names the minisign release, and `.github/workflows/release.yml` and `.github/workflows/ci.yml` the `tauri-cli` version, which follows the minor version of the `tauri` crate in `src-tauri/Cargo.toml`. Move them deliberately, each after seven days.
- The brand icons in `ui/assets/brands/` and the list in `ui/brands.js` must match one for one. Every icon is the icon of the same name in the Simple Icons release named in `THIRD_PARTY_NOTICES.md`, with only the theme `<style>` added, and has no explicit `license` in that release's data. `ui/brand-colours.js` holds one colour for each of those icons, from the same release's data, and `tests-js/brand-colours.test.js` fails when the three differ. `ui/brands.js` also holds two drawings in their own colours, Google and Microsoft; the Google drawing is shown in place of the icon file of that name.
