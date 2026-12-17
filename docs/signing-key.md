# The desktop updater signing key

The private half of this key is the only root of trust for every Code Shesh
desktop update. Every installation checks for updates on its own and trusts
any update signed with it: a normal update installs once the user accepts it,
and an update becomes required when the installed version is below the
server's minimum. Anyone who copies the file can ship a malicious update to the
whole fleet, which is why the key is passphrase protected, why the passphrase
is never stored next to the key, and why `scripts/release.ps1` refuses to sign
without it.

This is the updater key only. The organization policy key, whose public half
is embedded in `src-tauri/src/policy.rs`, is a different key with a different
job, and the two are never merged.

---

## 1. Where the pieces live

| Piece | Where | Committed? |
| --- | --- | --- |
| Private key | `src-tauri/keys/shesh-updater.key` on the release machine | No. `.gitignore` excludes the whole `keys/` folder |
| Passphrase | The password manager, entry "Code Shesh updater signing key" | No. Never in a file, never in a note beside the key |
| Public key file | `src-tauri/keys/shesh-updater.key.pub` | No, but its one line is embedded twice, below |
| Embedded public key | `src-tauri/tauri.conf.json` at `plugins.updater.pubkey` | Yes |
| Embedded public key | `src-tauri/src/selfupdate.rs` at `UPDATER_PUBKEY_B64` | Yes |

The two embedded copies must be byte identical. `embedded_pubkey_matches_tauri_conf`
in `selfupdate.rs` fails the desktop test job if they ever drift, because the
plugin and the app's own verification would then disagree about what a valid
update is.

Back the private key up offline, in a second place, separate from the
passphrase. Losing the key is not a security
event but it is a product one, since every existing installation only accepts
updates signed by the key it was built with. See section 4.

---

## 2. How the passphrase reaches the release

`scripts/release.ps1` resolves it once per run, in this order:

1. the environment variable `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`;
2. a hidden prompt, when the session is interactive.

If both come back empty the run stops in the preflight, before anything is
built, and prints the same instructions as this section. The value is never
printed, never written to the generated `.bat` files, never put on a command
line and never in the release log; it reaches `cargo tauri` only through the
child process environment block.

Nothing needs to be prepared for an ordinary interactive release: run it and
answer the prompt.

```powershell
.\scripts\release.ps1 -BumpPatch -Publish -Target prod
```

To supply it up front, for example when the run is started from an editor task
that does not give the script a console, set the variable for that session only.
The form below keeps the passphrase off the screen and out of the PowerShell
history file:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host 'Signing passphrase' -AsSecureString)))
```

Close that window when the release is done. Do not add the variable to the
machine or user environment, and do not put it in `release.config.json`.

---

## 3. Generating a passphrase protected key

Verified against `tauri-cli 2.11.4` (`cargo tauri signer generate --help`):

```
-p, --password <PASSWORD>      Set private key password when signing
-w, --write-keys <WRITE_KEYS>  Write private key to a file
-f, --force                    Overwrite private key even if it exists on the specified path
    --ci                       Skip prompting for values [env: CI=]
```

Run this from the repository root, in an interactive PowerShell window:

```powershell
cargo tauri signer generate -w src-tauri\keys\shesh-updater.key
```

The CLI answers `Please enter a password to protect the secret key.` and asks
for it twice. That prompt is the reason the command carries no `-p`: passing
`-p <passphrase>` would write the secret into the shell history and into the
process command line. Never pass `--ci`, and never pass `-p ""`: both mean
"generate an unprotected key", which is exactly the state this document exists
to end. Add `-f` only when deliberately overwriting an existing key file.

Two files are written next to each other:

* `shesh-updater.key` (private, passphrase protected)
* `shesh-updater.key.pub` (public)

Store the passphrase in the password manager before doing anything else. A key
whose passphrase was not written down is lost.

The `.pub` file already holds exactly the string that goes into the two tracked
files: minisign's own key file, base64 encoded, on one line. It is the same
string the generate command prints as `Public: ...`. Copy it verbatim, with no
re-encoding and no trailing newline:

```powershell
(Get-Content -Raw src-tauri\keys\shesh-updater.key.pub).Trim()
```

A key is identified by the id in its comment line, for example the current key
is `CAF17BE0D80EBADB`. Read it out of the base64 with:

```powershell
[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String((Get-Content -Raw src-tauri\keys\shesh-updater.key.pub).Trim()))
```

---

## 4. Rotating the key takes two releases

An installation only accepts an update whose signature matches the public key
that was compiled into it. So a new key cannot be introduced and used in the
same release: an installation running release N-1 has never heard of it and
would reject everything signed with it, which silently ends updates for every
user who has not upgraded yet.

The rotation is therefore always two releases, in this order.

**Release N, signed with the OLD key, carrying the NEW public key.**

1. Generate the new key as in section 3, to a temporary path such as
   `src-tauri\keys\shesh-updater-next.key`, so the old key stays in
   place and keeps signing.
2. Put the new public key, the one line from the `.pub` file, into both tracked
   places:
   * `src-tauri/tauri.conf.json`, `plugins.updater.pubkey`
   * `src-tauri/src/selfupdate.rs`, `UPDATER_PUBKEY_B64`
3. From `src-tauri`, in PowerShell:
   `cargo fmt --check; cargo clippy --locked --all-targets -- -D warnings; cargo test --locked`.
   `embedded_pubkey_matches_tauri_conf` is the test that proves the two copies
   agree.
4. Release normally. The old key is still the signing key, and the passphrase
   prompt still expects the old passphrase, so every existing installation
   accepts this update. What it installs is a binary that trusts the new key.

**Release N+1, signed with the NEW key.**

5. Only once release N is published and the fleet has had time to take it, move
   the new key into place as `src-tauri\keys\shesh-updater.key`, keeping
   a backup of the old one.
6. Release again. The passphrase prompt now expects the new passphrase.
7. Destroy the old private key only after the update statistics show the fleet
   is past release N. Anyone still on N-1 or earlier can no longer be updated
   automatically and has to reinstall from the website; that is the cost of the
   rotation and the reason not to hurry step 7.

Keep both keys and both passphrases in the password manager during the whole
window, labelled by key id and by the release they belong to.

---

## 5. When to rotate

* The private key file was, or may have been, exposed: copied off the release
  machine, backed up to somewhere shared, or on a machine that was compromised.
* The passphrase was exposed, or the key predates the passphrase requirement
  and therefore never had one.
* A planned refresh. There is no expiry, so this is a judgement call, not a
  schedule.

A rotation is not a fix on its own. If the private key leaked, assume an
attacker can sign updates for every installation still on the old key until it
has moved to release N+1, and treat it as an incident: publish, warn, and watch
the download counters in `/admin/desktop`.

---

## 6. What the script will tell you

| Message | Meaning |
| --- | --- |
| `signing key passphrase: supplied (not shown)` | Preflight found it. Nothing to do |
| `signing key passphrase missing` and `STOPPED: ... nothing was signed` | Neither the variable nor the prompt produced a passphrase. Section 2 |
| `signing key missing: ...` | The private key file is not on this machine. Restore it from the backup; do not generate a new one, that is section 4 |
| `Decrypting updater signing key, expect a prompt for password` in the build log | The passphrase did not reach the child process. The run is killed by the timeout, and nothing is signed |
| `Wrong password for that key` in the build log | The passphrase is not the one this key file was generated with. If the key never had one, section 4 |
