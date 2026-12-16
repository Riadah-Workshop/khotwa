# Off-site backup of the database and the uploaded files

Until now every copy of the data lived on the same server, in the same Docker volume (`khotwa-preview-state`): the safety copies made before a
migration (`<state>/backups/before-migrate-*`, the database only) and the backup file a person downloads by hand (`docs/BACKUP-RESTORE.md`, which
holds no evidence files, no cafeteria data and no accounts). If the volume or the server is lost, all of it is lost together.

`scripts/offsite-backup.mjs` now sends, once a day, a copy of **everything the container keeps** (the D1 database, the uploaded files and their index)
to a bucket on another provider, **encrypted on the server** with a passphrase only you hold. It is **off** until its settings are present, and a
failure never stops the site.

## What it does

1. At the hour you choose (default 02:00 Riyadh time) it copies `<state>/v3/d1` and `<state>/v3/r2`. Each SQLite file is copied with SQLite's own
   `VACUUM INTO`, which reads one consistent moment of the database while the site runs, and the copy must pass `PRAGMA integrity_check`. The
   uploaded files (evidence, receipts, absence-notice attachments) are copied as they are; they never change once written.
2. It packs the copy into one `.tar.gz` with a small manifest (`KHOTWA-BACKUP.json`: when, how many files), encrypts it with AES-256-GCM under a key
   made from your passphrase (scrypt), and uploads it with one signed request: `<prefix>khotwa-<UTC time>.tar.gz.enc`.
3. It writes the result to `<state>/backups/offsite-last.json` and one line in the container log (`[khotwa-backup] Off-site backup sent: ...`).
   A failure is logged as a `WARNING`, tried again after 30 and 90 minutes, then the next day.

The settings stay in the backup process: they are not given to the website's Worker. No value is ever printed.

## Setting it up (about 15 minutes)

1. **Choose where the copies go.** Any S3-compatible storage works: Cloudflare R2, Amazon S3, Backblaze B2, Wasabi, or MinIO on another server.
   The copies hold children's records, so choose a provider and region that meet your obligations under the Personal Data Protection Law, and name
   it in the privacy policy (`lib/legal-pages.ts`, «Where it is stored» and «How long it is kept») before you switch this on.
2. **Create a private bucket**, for example `khotwa-backups`. Leave public access off.
3. **Create an access key for that bucket only.** On R2: R2 > Manage API tokens > Create token, permission *Object Read & Write*, limited to the
   bucket. On S3: an IAM user whose policy allows only `s3:PutObject` on `arn:aws:s3:::khotwa-backups/*` (it cannot then read or delete old copies,
   which protects them if the server is broken into).
4. **Add an expiry rule** on the bucket so old copies are removed: for example delete objects under `khotwa/` after 35 days (R2: bucket >
   Settings > Object lifecycle rules; S3: Management > Lifecycle rules). The script never deletes anything itself.
5. **Make a passphrase** of at least 20 characters (a password manager's generator is ideal) and **save it in your password manager**. Without
   it no backup can be opened, by you or by anyone else; there is no recovery.
6. In **Coolify > Khotwa > Environment Variables** add, as secrets where Coolify offers it:

   | Name | Value |
   |---|---|
   | `KHOTWA_BACKUP_S3_ENDPOINT` | R2: `https://<account id>.r2.cloudflarestorage.com`; S3: `https://s3.<region>.amazonaws.com`. The service address only, no bucket |
   | `KHOTWA_BACKUP_S3_BUCKET` | `khotwa-backups` |
   | `KHOTWA_BACKUP_S3_ACCESS_KEY_ID` | the key id |
   | `KHOTWA_BACKUP_S3_SECRET_ACCESS_KEY` | the secret |
   | `KHOTWA_BACKUP_PASSPHRASE` | the passphrase |
   | `KHOTWA_BACKUP_S3_REGION` | optional: `auto` (default, right for R2) or the bucket's region for S3 |
   | `KHOTWA_BACKUP_S3_PREFIX` | optional: default `khotwa/` |
   | `KHOTWA_BACKUP_HOUR` | optional: the hour in Riyadh time, `0` to `23`, default `2` |

7. **Redeploy**, after school hours. The log should say `Off-site backup is on: every day at 02:00 Riyadh time`. If it says `OFF: missing ...`, a
   setting is missing or misspelt (only names are shown).
8. **Make the first copy now** instead of waiting for the night: Coolify > the app > Terminal (or `docker exec -it <container> sh` on the VPS), then
   `node scripts/offsite-backup.mjs once`. Check that the object is in the bucket.
9. **Do the restore drill below once.** A backup that has never been opened is not yet a backup.

## Restore drill (do it once now, then every term)

You need a computer with Docker and Node.js 22 or newer, and a copy of this repository. Nothing here touches the live site.

1. **Download** the newest `khotwa-*.tar.gz.enc` from the bucket (the provider's web console is enough).
2. **Check it opens** (type the passphrase when asked; it is not saved in the shell history):

   ```sh
   read -rs KHOTWA_BACKUP_PASSPHRASE && export KHOTWA_BACKUP_PASSPHRASE
   node scripts/offsite-backup.mjs check khotwa-20261216T230000Z.tar.gz.enc
   ```

   It prints each database with `integrity ok`, the number of tables and students and the last migration, then
   `The backup opens and every database in it is sound.`
3. **Decrypt and unpack it into a scratch volume**:

   ```sh
   node scripts/offsite-backup.mjs decrypt khotwa-20261216T230000Z.tar.gz.enc backup.tar.gz
   docker volume create khotwa-drill
   docker run --rm -v khotwa-drill:/data/state -v "$PWD":/restore debian:bookworm-slim \
     sh -c 'tar -xzf /restore/backup.tar.gz -C /data/state ./v3 && chown -R 1000:1000 /data/state'
   ```

4. **Start the site on it**, on this computer only, with a throwaway administrator (the same way CI does, `.github/workflows/ci.yml`):

   ```sh
   docker build -t khotwa:drill .
   secret=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
   hash=$(node -e "const c=require('crypto'),b=n=>c.randomBytes(n).toString('base64url');console.log('pbkdf2-sha256\$100000\$'+b(16)+'\$'+b(32))")
   docker run --rm -d --name khotwa-drill -p 127.0.0.1:3000:3000 -v khotwa-drill:/data/state \
     -e KHOTWA_ADMIN_EMAIL=drill@example.invalid -e "KHOTWA_ADMIN_PASSWORD_HASH=$hash" -e "KHOTWA_SESSION_SECRET=$secret" \
     -e KHOTWA_PUBLIC_ORIGINS=http://127.0.0.1:3000 khotwa:drill
   ```

   Wait for `curl http://127.0.0.1:3000/readyz` to answer `"status":"ready"`. To look inside, make a real administrator hash with
   `node scripts/create-admin-credentials.mjs` instead of the random one. Open a student with evidence and check the file opens.
5. **Clean up**: `docker stop khotwa-drill && docker volume rm khotwa-drill`, and delete `backup.tar.gz` and the downloaded file. They hold real
   children's records.

## Restoring for real (the server or the volume was lost)

1. In Coolify, **stop** the application.
2. On the VPS, find the volume: `docker volume ls | grep khotwa-preview-state`.
3. Copy `backup.tar.gz` (decrypted as in the drill) to the VPS, then move the current data aside and unpack the backup in its place:

   ```sh
   docker run --rm -v <the volume>:/data/state -v "$PWD":/restore debian:bookworm-slim sh -c '
     set -e; aside=/data/state/backups/before-restore-$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$aside"
     [ -d /data/state/v3 ] && mv /data/state/v3 "$aside"/
     tar -xzf /restore/backup.tar.gz -C /data/state ./v3 && chown -R 1000:1000 /data/state'
   ```

4. **Start** the application. If the backup is older than the code, the container applies the pending migrations at start (after its own safety
   copy). Everything written after the backup's time is lost; tell the schools which day the data goes back to.

## Limits, said plainly

* One upload is at most 5 GiB (a single S3 PUT). A school's database is a few megabytes; the uploaded files are what grows. A bigger copy is
  refused with a plain message in the log, and would then need a multipart upload.
* It is a full copy every day, not an increment: storage use is about (size of one copy) x (days kept).
* The copy is taken from a running site. `VACUUM INTO` reads a consistent moment through SQLite's own locking, and every copy is checked, but the
  hour is set in the night so that nothing is being written. A copy that fails its check is not sent and the failure is logged.
* It follows the current container layout (Wrangler's local state under `/data/state/v3`). If the site moves to real Cloudflare Workers (D1 has its own
  point-in-time restore and R2 its own storage) or to a Node server with another database, this step changes with it.
* Nothing alerts you when a backup fails except the container log and `offsite-last.json`. Look at them when you do the drill.

Code: `scripts/offsite-backup.mjs` (started by `scripts/launch-vps-preview.mjs`). Test: `scripts/test-offsite-backup.mjs` (a live database in WAL
mode, the uploaded files, a stand-in S3 server, Amazon's published signature example, the restore drill's own steps; no network).
