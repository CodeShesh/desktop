# Releasing the desktop app

A release builds the app, signs the installer and the portable ZIP with the updater key, and publishes both to a Shesh server, which serves the downloads and the updates that installations check for.

Releases run on GitHub Actions, in the [Release workflow](../.github/workflows/release.yml). Nothing is built, signed or published on a personal machine.

## The flow

1. **Open a version pull request.** It changes only the version and the notes:
   - `version` in `src-tauri/tauri.conf.json` and in `src-tauri/Cargo.toml`, to the same number;
   - the `shesh_desktop` entry in `src-tauri/Cargo.lock`, to the same number, because CI builds with `--locked`;
   - `CHANGELOG.md`: rename `## [Unreleased]` to `## [<version>] - <date>`, and add an empty `## [Unreleased]` with `### he` and `### en` above it.
2. **Merge it** once CI is green.
3. **Start the workflow.** Actions, Release, Run workflow, branch `main`, and pick the target: `dev` or `prod`. The target has no default.
4. **The build job** builds the app without signing and keeps the two files as a workflow artifact for one day. It holds no secret. It stops early when the changelog has no `[<version>]` section with lines in both languages, or when the two version numbers differ.
5. **Approve the release job.** It waits for a reviewer of the target's environment. Check that the run's commit is the version commit on `main` and that the target is the one you meant, then approve.
6. **The release job** signs both files, verifies both signatures with minisign against the public key in `tauri.conf.json`, checks the version each was signed for, and publishes. The log names the files and the steps, never a key, a signature or the server's answer.
7. **Check the version** in `/admin/desktop` on the target server. Every publish clears the minimum supported version, so set it there now when this release should be a required update.

Release to `dev` first, install the update from there, and only then dispatch the same commit to `prod`.

## Environments and approval

Each target is a GitHub environment that holds that target's secrets.

| Environment | Reviewer | Branches |
| --- | --- | --- |
| `desktop-release-dev` | `ShlomiPorush` | `main` only |
| `desktop-release-prod` | `ShlomiPorush` | `main` only |
| `desktop-record` | none | `main` only |

Administrators cannot bypass the review. A run from any other branch builds nothing and never reaches the environment.

The jobs use these environments with `deployment: false`, so this public repository keeps no deployment history. GitHub still asks for the review and still gives the secrets.

| Secret | Holds | Comes from |
| --- | --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | The contents of the updater key file | The offline backup of the key, see [signing-key.md](signing-key.md) |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The key's passphrase | The password manager |
| `SHESH_PUBLISH_KEY` | The target server's publish key | `/admin/desktop` on that server, publish key, generate. It is shown once, and a new key replaces the old one |
| `SHESH_SERVER_URL` | The target server's address, `https://` and the host only | The server's own address |

The owner enters secrets in the repository settings, Environments, or with `gh secret set <name> --env <environment>`, which reads the value from a hidden prompt. A secret never passes through a file, a chat or an agent. Each secret reaches only the step that uses it: the signing step gets the key and its passphrase, the publish step gets the publish key and the address.

The publish step refuses an address that is not `https`, that carries a path, a query or a user name, or that is a placeholder or local name, and a publish key that is not in the server's format.

## Where the outcome is recorded

At the end of an attempt, the `record` job adds a deployment to the private repository GlikMedia/Shesh, in the environment `desktop-dev` or `desktop-prod`.
- GitHub labels the record with its ref, the tag `desktop-v<version>`. The first attempt of a version creates that tag in GlikMedia/Shesh, on the head of its `main` at that moment, and later attempts of the same version reuse it. So the commit GitHub shows beside the record is a Shesh commit, not one of this repository. A failed attempt creates the tag too. When the build failed before it read the version, the ref is `main`.
- The record carries the version, this repository's commit and the attempt.
- Its status is `success` when the release was published, and `failure` when the build or the release job failed. A rejected review also counts as a failed release job. The status is `error` when a job was cancelled or skipped. A cancelled publish may still have reached the server, so check `/admin/desktop`.
- Its log link opens that attempt of the run.

Each attempt gets its own record, so a re-run of failed jobs adds a second record next to the first. A run that is cancelled while it waits in the queue never reaches the `record` job, so it leaves no record.

Never re-run the `record` job on its own: it would record the earlier jobs' result again under a new attempt number, with a log link to an attempt that only recorded.

`SHESH_DEPLOYMENTS_TOKEN`, in the `desktop-record` environment, is a fine-grained personal access token:
- resource owner GlikMedia;
- the repository Shesh only;
- the permissions Contents, read and write, for the tag, and Deployments, read and write, and nothing else.

When it expires, the record job shows a warning and the release is not affected. Create a new token and replace the secret with `gh secret set SHESH_DEPLOYMENTS_TOKEN --env desktop-record --repo CodeShesh/desktop`.

A warning that a deployment "has no final status" names its id. To add the status by hand, run `gh api repos/GlikMedia/Shesh/deployments/<id>/statuses -f state=<state> -f log_url=<run attempt URL>`.

Never re-run a run of the Release workflow from before `deployment: false`. It would use its own old workflow file and add a deployment to this public repository again.

## When something fails

Before you retry anything that reached the Publish step, open `/admin/desktop` on the target server and look at the version.

| What you see | What to do |
| --- | --- |
| The run failed before Publish | Nothing reached the server. Fix the cause, then re-run the failed job |
| The version is published | The release is done, even when the job failed: the server commits the publish before it answers. Do not re-run |
| The version is archived | Do not re-run. Release a new version |
| A draft of the version | Check its files and its minimum version, then re-run the failed job. The server reuses the draft |
| No such version | Re-run the failed job |

**Re-run or dispatch again.** Re-running the failed `release` job keeps the run's commit and its unsigned files, while the artifact lives. A new dispatch builds whatever `main` holds now, so before dispatching again check that `main` still carries the version you meant. If anything else has merged since, either re-run the old run or make a new version pull request.

**The artifact expired.** The unsigned files live for one day. When the approval comes later, the release job cannot fetch them: dispatch again.

**The answers the publish step names:**

- *HTTP status 401*: the server refused `SHESH_PUBLISH_KEY`. Generate a new key in `/admin/desktop` and replace the secret.
- *HTTP status 409*: the version is already published or archived. Release a new version.
- *HTTP status 413*: the server refused the upload size.
- *HTTP status 429*: too many publish attempts from the runner's address. Wait an hour.
- *HTTP status 0*: no answer. Check `SHESH_SERVER_URL` and that the server is up.

**Signing failed.** The message says which secret to check first: the key, or its passphrase. The signer's own output is withheld because it can quote the key. See the messages in [signing-key.md](signing-key.md).

**Verification failed.** The files were signed with a key that `tauri.conf.json` does not trust, or for another version. Never work around it: installations would reject the update. A key rotation is the one planned case, see [signing-key.md](signing-key.md).

## Concurrency

Runs for one target queue, because two runs would upload into one draft. A third run that is queued for the same target replaces the second one while it waits.

## Running a mode by hand

`scripts/release.ps1` has the four modes the workflow uses: `-Mode Build`, `Sign`, `Verify` and `Publish`, each with `-ArtifactDir`. The workflow is the release path. Running the modes elsewhere is for debugging the scripts, not for releasing.

## Tests

```powershell
pwsh -File scripts/tests/changelog-parse.tests.ps1
pwsh -File scripts/tests/updater-signature.tests.ps1
pwsh -File scripts/tests/release.tests.ps1
pwsh -File scripts/tests/release-verify.tests.ps1 -Minisign <path to minisign.exe>
```

`release.tests.ps1` runs the whole publish sequence against a server on the loopback address. `release-verify.tests.ps1` signs with a one-time key and needs minisign, which `scripts/install-minisign.ps1` downloads and checks. CI runs all four.
