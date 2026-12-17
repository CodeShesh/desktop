# The desktop updater signing key

The private half of this key is the only root of trust for every Code Shesh
desktop update. Every installation checks for updates on its own and trusts
any update signed with it: a normal update installs once the user accepts it,
and an update becomes required when the installed version is below the
server's minimum. Anyone who holds the key and its passphrase can ship a
malicious update to the whole fleet.

This is the updater key only. The organization policy key, whose public half
is embedded in `src-tauri/src/policy.rs`, is a different key with a different
job, and the two are never merged.

---

## 1. Where the pieces live

| Piece | Where | Committed? |
| --- | --- | --- |
| Private key | The `TAURI_SIGNING_PRIVATE_KEY` secret of both release environments, and an offline backup of the key file | No |
| Passphrase | The `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secret of both release environments, and the password manager entry "Code Shesh updater signing key" | No. Never beside the key backup |
| Embedded public key | `src-tauri/tauri.conf.json` at `plugins.updater.pubkey` | Yes |
| Embedded public key | `src-tauri/src/selfupdate.rs` at `UPDATER_PUBKEY_B64` | Yes |

The two embedded copies must be byte identical. `embedded_pubkey_matches_tauri_conf`
in `selfupdate.rs` fails the desktop test job if they ever drift, because the
plugin and the app's own verification would then disagree about what a valid
update is.

`TAURI_SIGNING_PRIVATE_KEY` holds the whole text of the key file as
`cargo tauri signer generate` wrote it. Keep the offline backup in a second
place, separate from the passphrase. Losing the key is not a security event but
it is a product one, since every existing installation only accepts updates
signed by the key it was built with. See section 4.

`.gitignore` still excludes `src-tauri/keys/` and `*.key`, so a key file left
in a checkout cannot be committed by accident.

---

## 2. Who can reach the key

- GitHub never shows a secret again after it is saved. A repository
  administrator can replace it, not read it.
- Only the `release` job of the Release workflow reads the secrets, and only
  after the environment's reviewer approved that run. The environments accept
  runs from `main` only, and administrators cannot bypass the review.
- Within that job only the signing step receives the key and its passphrase,
  through its environment. `tauri-cli` reads them from there
  (`cargo tauri signer sign`). `scripts/release.ps1` only trims spaces and line
  breaks from the ends of the key, in memory, and never prints or stores either.
- The signer's output is never printed, on success or on failure: a decoding
  error can quote part of the key, and a printed signature would be valid for a
  file that is still downloadable.
- The workflow runs on GitHub's hosted runners. Nothing is signed on a personal
  machine.
- Changing the workflow takes a pull request into `main`, which the owner
  merges. The binding gate is the environment approval: every release run waits
  for the owner, who sees the run's commit before the secrets are released to it.

---

## 3. Generating a passphrase protected key

Verified against `tauri-cli 2.12.6` (`cargo tauri signer generate --help`):

```
-p, --password <PASSWORD>      Set private key password when signing
-w, --write-keys <WRITE_KEYS>  Write private key to a file
-f, --force                    Overwrite private key even if it exists on the specified path
    --ci                       Skip prompting for values [env: CI=]
```

Generate a new key only for a rotation, on a trusted machine, in an
interactive PowerShell window:

```powershell
cargo tauri signer generate -w <offline folder>\shesh-updater.key
```

The CLI answers `Please enter a password to protect the secret key.` and asks
for it twice. That prompt is the reason the command carries no `-p`: passing
`-p <passphrase>` would write the secret into the shell history and into the
process command line. Never pass `--ci`, and never pass `-p ""`: both mean
"generate an unprotected key".

Two files are written next to each other:

* `shesh-updater.key` (private, passphrase protected)
* `shesh-updater.key.pub` (public)

Store the passphrase in the password manager before doing anything else. A key
whose passphrase was not written down is lost.

The `.pub` file already holds exactly the string that goes into the two tracked
files: minisign's own key file, base64 encoded, on one line. Copy it verbatim,
with no re-encoding and no trailing newline.

A key is identified by the id in its comment line; the current key is
`CAF17BE0D80EBADB`. Read it out of the base64 with:

```powershell
[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String((Get-Content -Raw <offline folder>\shesh-updater.key.pub).Trim()))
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

1. Generate the new key as in section 3. The old key stays in the environment
   secrets and keeps signing.
2. Put the new public key into both tracked places:
   `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` and
   `UPDATER_PUBKEY_B64` in `src-tauri/src/selfupdate.rs`.
   `embedded_pubkey_matches_tauri_conf` proves the two copies agree.
3. The Verify step checks signatures against the public key in
   `tauri.conf.json`, which release N has already changed to the new key. As it
   stands, release N stops at Verify, before anything is published. Release N
   therefore needs its own reviewed change to the workflow that verifies that
   one release against the old public key. Make that change in the same pull
   request as step 2, and undo it in the pull request for release N+1.
4. Release normally. Every existing installation accepts this update. What it
   installs is a binary that trusts the new key.

**Release N+1, signed with the NEW key.**

5. Only once release N is published and the fleet has had time to take it,
   replace `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
   in both environments with the new key and its passphrase.
6. Release again.
7. Destroy the old private key only after the update statistics show the fleet
   is past release N. Anyone still on N-1 or earlier can no longer be updated
   automatically and has to reinstall from the website; that is the cost of the
   rotation and the reason not to hurry step 7.

During the whole window keep both key files in the offline backup and both
passphrases in the password manager, each labelled by key id and by the release
it belongs to. A key and its passphrase never share a place.

---

## 5. When to rotate

* The key or its passphrase was, or may have been, exposed: a copy outside the
  environment secrets and the offline backup, a backup kept somewhere shared, a
  log that showed part of it, or a machine that held it and was compromised.
* The key predates the passphrase requirement and therefore never had one.
* A planned refresh. There is no expiry, so this is a judgement call, not a
  schedule.

A rotation is not a fix on its own. If the private key leaked, assume an
attacker can sign updates for every installation still on the old key until it
has moved to release N+1, and treat it as an incident: publish, warn, and watch
the download counters in `/admin/desktop`.

---

## 6. What the release job tells you

| Message | Meaning |
| --- | --- |
| `Set TAURI_SIGNING_PRIVATE_KEY ... before signing` | The environment has no key secret, or the run did not get it |
| `Set TAURI_SIGNING_PRIVATE_KEY_PASSWORD before signing` | The environment has no passphrase secret |
| `Signing <file> failed ... TAURI_SIGNING_PRIVATE_KEY_PASSWORD does not open the key` | The key decrypted with this passphrase fails its checksum. Most often the passphrase is wrong, so check it first against the password manager. If it is right, compare the key secret with the offline backup |
| `Signing <file> failed ... TAURI_SIGNING_PRIVATE_KEY is not the text of a private key file` | The key secret is cut short, holds extra characters, or holds the `.key.pub` file. Enter the whole line of the `.key` file again |
| `Signing <file> failed ... The signer did not receive TAURI_SIGNING_PRIVATE_KEY` | The Sign step of the workflow does not pass the key secret |
| `Signing <file> failed ... the signer could not read the file or write its signature` | The secrets are fine. The unsigned file is missing or unreadable, or the runner could not write the signature |
| `Signing <file> failed ... Check that both signing secrets` | The signer failed for another reason. Compare both secrets with the backup and the password manager |
| `<file> does not verify against the updater public key in tauri.conf.json` | The file was signed with another key. During a rotation, see section 4. Otherwise stop and find out which key signed it |
| `<file>.sig is signed for version [x], not y` | The signature belongs to another version. Release again from the version commit |
