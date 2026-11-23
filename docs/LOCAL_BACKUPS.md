# Local production backups

This machine backs up `tillerystreettrail` only. The user timer runs at **2 a.m.
America/Chicago**, with up to five minutes of jitter. A persistent timer catches
up after downtime. Boot and hourly checks retry failures or a missed night;
once a verified backup exists for the current Chicago date, checks skip export.
The computer needs power, internet, a running user service manager and a valid
Firebase CLI login. It cannot back up while powered off. This does not replace
Firestore PITR or a separate off-machine backup.

## Files and daily operations

- Archives: `~/Backups/TilleryStreet/production/*.tsvb` (encrypted gzip JSON).
- Key: `~/.config/tillery-backup/encryption.key` (32 binary bytes, owner-only).
- Configuration: `~/.config/tillery-backup/config.json`.
- Installed tool and recovery guide: `~/.local/lib/tillery-backup/`.
- Latest result: `~/Backups/TilleryStreet/production/status.json` (counts only).
- Scheduler: `~/.config/systemd/user/tillery-backup.{service,timer}`.

Keep an **offline copy of the key and this guide**, plus a copy of encrypted
archives on a different device. Without the key the archives cannot be opened.
Keeping the only key and all archives on this computer does not cover loss of
the computer. Do not paste the key in chat or commit it to source control.

```bash
# Check the next run and inspect recent results.
systemctl --user list-timers tillery-backup.timer
systemctl --user status tillery-backup.service
journalctl --user -u tillery-backup.service -n 50 --no-pager
node ~/.local/lib/tillery-backup/local-backup.mjs status

# Run now (the service locks against overlapping runs).
systemctl --user start tillery-backup.service

# Verify one archive without writing decrypted data.
node ~/.local/lib/tillery-backup/local-backup.mjs verify /absolute/path/to/archive.tsvb
```

`status` exits unsuccessfully if the last attempt failed, the last successful
backup is over 36 hours old, or its encrypted archive cannot be verified.
Failures also request a critical desktop notification; delivery depends on the
desktop notification service. Journald and `status` are the reliable inspection
paths. No email is sent. Hourly checks retry until one backup succeeds that day.
An expired/revoked login must be refreshed interactively with
`npx -y firebase-tools@latest login`. The job reuses the existing Firebase CLI
refresh token in memory and never creates a service-account key. It depends on
the repository's installed `firebase-tools` and `google-auth-library` modules;
removing that checkout or `node_modules` requires repairing the installation.

Thirty successful Chicago dates are retained. A forced second successful backup
on one date replaces that date's older copy. Pruning occurs only after the new
archive has been written, read back, authenticated, decoded and validated.
Failed runs do not prune earlier successful archives. Archive checksums are
stored alongside the files. AES-256-GCM also authenticates the archive itself.
Sensitive payloads are compressed and encrypted in memory, never staged as
plaintext files during normal backup. Memory limits deliberately fail a run if
Storage grows beyond 64 MiB or the JSON bundle exceeds 128 MiB; migrate to a
streaming implementation before those limits are reached.

## What is included

| Source | Captured data | Recovery qualification |
| --- | --- | --- |
| Firestore `(default)` | All discovered documents and nested subcollections, including descendants beneath missing parents; native REST typed values | One consistent, minute-aligned `readTime`, about two minutes before the job starts. Not a managed Firestore import/export artifact. |
| Authentication | Raw paginated account exports, password hashes where available, provider IDs, custom claims, returned MFA fields, and project configuration including password hash parameters | Requires hash export permission. TOTP shared secrets are not guaranteed exportable; plan MFA re-enrollment. Sessions are not backed up. |
| Cloud Storage | Current objects in `tillerystreettrail.firebasestorage.app`, their metadata and pinned generation content | Byte counts, provider MD5 when available, and SHA-256 are verified. Deleted/history generations are excluded. |
| Brevo | All contacts in the connected Brevo account, returned opt-out/block flags, list memberships, lists, folders and attributes | Account-wide contact export; not campaigns/templates/history or every delivery suppression. Never automatically re-enable or subscribe contacts during recovery. |
| Configuration | Database and bucket metadata, Auth project configuration, live Firestore indexes/field policies, and current checkout copies of Firebase config/rules/index files | Local files can differ from deployed rules. This is not a complete project/IAM/secrets/source-code backup. |
| Private documents | Every regular file under `privateDocsDirectory` (`private-docs/` beside the repository): documents deliberately kept out of source control | SHA-256 verified. Symlinks are skipped; the run fails if the folder is empty or over 16 MiB. A day's archive reflects the folder at that day's first successful run. |

Firestore is consistent at its recorded time. Auth, Storage and Brevo are read
sequentially, so there is no transaction across all four sources. Pagination
checks detect some concurrent provider changes, not every same-size update.
Backup requests incur normal reads/downloads; no cloud backup resources,
deployments, sends, subscription changes or data writes are performed.

## Recovery drill and recovery procedure

An offline extraction validates decryption and reconstructs downloaded files.
Use a **new** destination on private storage. It will contain personal data,
password hashes, unsubscribe tokens and sensitive Auth configuration.

```bash
umask 077
node ~/.local/lib/tillery-backup/local-backup.mjs extract \
  /absolute/path/to/archive.tsvb /absolute/path/to/new-private-recovery-directory
```

The destination contains `backup.json`, numbered files under `objects/`,
`objects/index.json` mapping each number to the original bucket path and
metadata, and the private documents under `private-docs/` at their original
relative paths. The tool never writes to Firebase or Brevo. Delete an unneeded drill
directory after checking it. On another machine, install Node 22 or later and
copy the installed script, key and config; adjust the local paths in config.
`verify` and `extract` use Node built-ins and do not need Google credentials or
the original repository dependencies.

For an actual incident:

1. Stop application writes, scheduled sends and reconciliation as appropriate
   before any restore. Record the incident time and select a pre-incident copy.
2. Preserve the current state separately. Prefer Firestore PITR or managed
   backups when their recovery window covers the incident.
3. Verify and extract the selected local archive. Restore into an isolated test
   project first. A full cloud restore has **not** been proven merely by local
   decryption/extraction.
4. For Firestore, a reviewed restoration tool must replay native REST `fields`
   at each document path. Preserve integer strings, timestamps, bytes, geo
   points, references, arrays and maps. Rewrite project references if moving to
   another project. Restore rules and indexes separately. Do not treat this
   bundle as a `gcloud firestore import` artifact or an emulator export.
5. For Auth, use a reviewed Identity Platform batch import or transform the raw
   records to the Firebase CLI import schema; retain UIDs and project hash
   parameters. Validate password sign-in, provider links and custom claims in
   isolation. Confirm MFA recovery or require controlled re-enrollment.
6. Restore Storage bytes to original object names and review custom metadata,
   including download tokens, content type and access policy.
7. Reconcile current opt-outs, erased users and provider suppressions before
   restoring mailing data. A backup is historical evidence, not permission to
   contact someone again. Keep delivery disabled until this is complete.
8. Validate representative user, contact, RSVP, file and admin flows before
   reopening production. Restoring documents can invoke triggers and TTL
   deletion; review these before replaying any writes.

The local install and tests do not establish a complete cloud restore. A
separate isolated recovery exercise is the next operational validation step.

## Installation and removal

From the repository, after reviewing the files:

```bash
node --test scripts/tests/local-backup.test.mjs
node scripts/install-local-backup.mjs
systemctl --user start tillery-backup.service
```

The installer preserves an existing key and refuses a conflicting configuration.
It copies the script so checking out a different branch does not remove the
installed backup program. Re-run the installer to install reviewed updates.
User lingering, when enabled with `loginctl enable-linger`, lets the user service
manager run while logged out; it does not wake a suspended or powered-off machine.

Disable scheduling with `systemctl --user disable --now tillery-backup.timer`.
Preserve archives and the key until a replacement has been verified. Do not
remove an encryption key while retained archives still depend on it.

## Manual Google Drive copies

Drive uploads are manual. The local service performs no Drive uploads,
authorization, retention or cleanup.

1. Sign into Google Drive as TilleryVolunteerAdmin and create a folder named
   **Tillery Street Backups**.
2. Open `~/Backups/TilleryStreet/production/` in the file manager. Select the
   latest timestamped `.tsvb` archive and its matching `.tsvb.sha256` file.
3. Upload both files to the Drive folder. Wait for Drive to show completion.
4. For stronger verification, download the archive to a different local path
   and run the `verify` command above on that downloaded copy.

The archive is already encrypted and includes Auth accounts, Firestore records,
uploaded objects and Brevo contacts. Do not upload an extracted `backup.json`,
OAuth credentials, or the decryption key alongside the archives. Keep a separate
off-machine copy of `~/.config/tillery-backup/encryption.key`; the encrypted
Drive copies cannot be recovered without it.

The intended Drive retention is the latest 30 daily copies, plus long-term
copies from the start and middle of each month (first available after the 1st
and 15th when the computer was off). With manual uploads, maintaining those
copies and removing unwanted older files is manual too. Local retention remains
30 successful daily backups, so upload the monthly copies before local pruning.

At the initial archive size of about 4.3 MB, 30 copies use about 130 MB and the
two long-term copies add about 9 MB per month, before future data growth. Drive
copies use the selected account's Drive quota. No Firebase Storage backup copy
is created by uploading an existing archive through Drive's website.

References: [Firestore PITR](https://firebase.google.com/docs/firestore/pitr),
[Firebase Auth export and password hash parameters](https://firebase.google.com/docs/cli/auth),
[Firestore list documents including missing parents](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/list),
[Brevo contacts API](https://developers.brevo.com/reference/get-contacts),
[rclone Google Drive scopes](https://rclone.org/drive/#scopes),
[Google Drive storage](https://developers.google.com/workspace/drive/api/guides/create-file).
