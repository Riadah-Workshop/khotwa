# Releases and database migrations

## What a redeploy does by itself

1. Coolify builds the image from `main` (the Dockerfile runs the security tests while building).
2. The container starts (`scripts/launch-vps-preview.mjs`) and, **before the site opens**:
   * it makes a **safety copy of the database files** if a migration is waiting and the database already holds data
     (`scripts/pre-migration-snapshot.mjs`): `/data/state/backups/before-migrate-<time>/`, the newest three are kept;
   * it applies **every pending migration** in `drizzle/` (`wrangler d1 migrations apply`). If one fails the container stops with the
     SQL error above the last log line and nothing is served, so code and schema never run apart.
3. The site and the private mail relay start.

So **migrations are not run by hand**: a redeploy brings the schema along with the code. What stays manual is the redeploy itself
(until the optional workflow below is turned on). «Server health» (system administrator) still names any table or column that a
migration should have created, as a second check.

## Going back after a bad migration

1. In Coolify, stop the application (or `docker stop` the container).
2. In the state volume, replace `/data/state/v3/d1` with the `d1` folder inside the newest `/data/state/backups/before-migrate-…` folder
   (its `README.txt` lists the migrations that were pending).
3. Deploy the previous version of the code (the older commit), because the newer code expects the newer schema, and the next start would apply the
   same migrations again.
4. Start the application.

The copy covers the database only. Pictures and receipts (R2) are not touched by migrations. The copies stay inside the same volume, so they
do not replace a backup kept elsewhere (`docs/BACKUP-RESTORE.md`).

## Optional: deploy by itself after CI is green

`.github/workflows/deploy-coolify.yml` asks Coolify to deploy once the CI workflow has passed on a push to `main`. It does nothing until you turn it on.

Set up, once (GitHub: repository Settings, Secrets and variables, Actions):

| Where | Name | Value |
|---|---|---|
| Variable | `COOLIFY_URL` | the address of your Coolify, `https://…` |
| Variable | `COOLIFY_APP_UUID` | the application's id in Coolify (the UUID in its address) |
| Secret | `COOLIFY_API_TOKEN` | a Coolify API token (Coolify: Keys & Tokens, API tokens) that is allowed to deploy |
| Variable | `COOLIFY_AUTO_DEPLOY` | `true` to switch the automatic run on |

* Put the token into GitHub yourself; do not paste it into a chat or a file.
* **Turn off Coolify's own "Auto Deploy" on push** for this application when you use the workflow. Otherwise Coolify deploys on every push,
  before CI has finished.
* An automatic deployment is **held back during school hours** (Sunday to Thursday, 06:00 to 15:00 Saudi time): a restart takes the site
  and the cafeteria tills offline for a few minutes. A held-back deployment is not queued. After school, open the Actions tab,
  choose "Deploy to Coolify", "Run workflow" (branch `main`). Set the variable `COOLIFY_DEPLOY_ANYTIME` to `true` to switch the hold off.
* The workflow can be run by hand at any time without `COOLIFY_AUTO_DEPLOY`.
* A failed deployment shows in Coolify's deployment log; the workflow only reports whether Coolify accepted the request.
* To go back to manual releases: set `COOLIFY_AUTO_DEPLOY` to `false` (or delete it).

Protect `main` (Settings, Branches, "Require a pull request" and the CI checks) so that a push that skipped review cannot start a deployment.
