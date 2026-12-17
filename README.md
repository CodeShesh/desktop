# Code Shesh for Windows

Your two-factor codes on your computer: encrypted, offline, and in sync with your Code Shesh account.

![The Code Shesh desktop app showing a list of codes](tests-js/render-shots/desktop-codes-en.png)

Code Shesh is a two-factor authentication (2FA) manager. The desktop app keeps your one-time codes (TOTP) in an encrypted vault on your own computer and works without a network connection. When you connect it to your Code Shesh account, it keeps the codes in sync with the website, the browser extension and your phones.

Code Shesh is a 2FA hub, not a password manager: it stores the second factor, never your passwords.

## Main features

- **Encrypted local vault.** One vault password protects all codes with Argon2id and AES-256-GCM. The vault locks itself after a period you choose.
- **Works offline.** Codes are generated on your computer, so they work with no network and no account.
- **Account sync.** Connect to your Code Shesh account to sync codes and folders, see the codes your organization shares with you, and choose which phone numbers hear a code on an incoming call.
- **Quick access.** A global shortcut (Ctrl+Shift+6 by default) opens a search palette that copies a code or types it into the app you were using.
- **Add codes your way.** Scan a QR code shown anywhere on your screen, paste an `otpauth://` link, or type the details.
- **Import and export.** Bring codes from Google Authenticator, Aegis, Ente Auth, 2FAS, andOTP, Bitwarden, Raivo OTP, LastPass Authenticator or a plain list, and export them again in several formats, including an encrypted Aegis file.
- **Folders and search** to keep a long list in order.
- **Hebrew and English**, with right-to-left layout, and light, dark and system themes.
- **Installed or portable.** Install it normally, or run it from a folder or a USB stick with everything kept next to the program.
- **Signed updates.** The app checks for updates on its own and installs a new version once you accept it. It installs only updates that carry a valid signature.

## Installation

1. Download the installer from the [Code Shesh website](https://shesh.net).
2. Run `Code-Shesh-Setup-<version>.exe` and choose **Regular install** or **Portable mode**.
3. On first start, create a vault password. Keep it safe: nobody can recover it for you.

The app runs on Windows 10 and Windows 11 (64-bit), and uses the Microsoft Edge WebView2 runtime that Windows already includes.

To build from source, see [docs/development.md](docs/development.md).

## Common questions

**Where are my codes stored?**
In an encrypted file named `shesh.vault`. An installed app keeps it in `%APPDATA%\CodeShesh`; a portable copy keeps it next to the program.

**Do I need an account?**
No. The app works fully offline. An account adds sync with your other devices and your organization.

**What happens if I forget my vault password?**
The vault cannot be opened without it, and nobody can reset it. Codes you synced to your account stay in the account.

**Is this a password manager?**
No. Code Shesh stores two-factor codes only.

**How do I report a bug or get help?**
Contact us through the form at <https://shesh.net/contact>. To report a security vulnerability, follow [SECURITY.md](SECURITY.md).

## Documents

- [Development](docs/development.md): build, run and test the app.
- [Releasing](docs/releasing.md): how a version is built, signed and published.
- [The updater signing key](docs/signing-key.md): where the key lives and how to rotate it.
- [Changelog](CHANGELOG.md)
- [Security policy](SECURITY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

<details>
<summary>Stack</summary>

- [Tauri 2](https://tauri.app) with a Rust core (`src-tauri/`): vault, TOTP, sync, import and export, updates.
- A plain HTML, CSS and JavaScript interface with no framework (`ui/`).
- An NSIS installer with regular and portable modes (`src-tauri/installer/`).
- PowerShell release scripts (`scripts/`).
- Tests: `cargo test` for the Rust core, Node scripts in `tests-js/` for import compatibility and the interface, and plain PowerShell tests in `scripts/tests/`.

</details>

## Licence and credits

Copyright (c) Code Shesh. All rights reserved. The source is published so that it can be read; no licence is granted beyond viewing and forking on GitHub. See [LICENSE](LICENSE).

Brand icons, fonts, the installer template and Rust crates come from third parties and keep their own terms: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
