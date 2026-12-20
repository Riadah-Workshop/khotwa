# Is the site up? (uptime check)

`.github/workflows/uptime-check.yml` asks the live site every 15 minutes whether it is up and whether its database answers. When it is not, the
run fails and GitHub e-mails a notice. It is **off** until you set one repository variable; until then the job is skipped and nothing is called.

## What it checks

The site's own readiness address, **`/readyz`**. The Worker answers it itself, before the sign-in gateway (`build/sites-worker.ts`):

| Answer | Meaning | The check |
|---|---|---|
| HTTP 200 `{"service":"khotwa","status":"ready"}` | the site runs and the database answers (it asks two tables for one row each and reads nothing private) | passes |
| HTTP 503 `{"service":"khotwa","status":"not-ready"}` | the site runs but the database does not answer | fails |
| anything else (502 from the proxy, a timeout, no connection, a page that is not this answer) | the site is down or something else answers in its place | fails |

It tries three times, 20 seconds apart, and fails only when all three fail, so one dropped packet does not wake anybody up. It is the same address
the container's own Docker health check uses (`scripts/healthcheck-vps.mjs`). `/healthz` also exists but only says the Worker started; it does not
touch the database, so `/readyz` is the one to watch.

The workflow has no permissions, uses no secret, does not check out the repository and runs no outside action: it only calls the address.

## Switching it on

1. GitHub > the repository > **Settings > Secrets and variables > Actions > Variables > New repository variable**.
2. Name `KHOTWA_HEALTH_URL`, value the live site's readiness address, for example `https://khotwa-ksa.com/readyz`.
3. Check it once: **Actions > Uptime check > Run workflow**. The run should be green and say "Khotwa is up and its database answers".

To switch it off, delete the variable (or disable the workflow from the Actions tab).

## Who gets the e-mail

GitHub sends the notice of a failed **scheduled** run to the person who last changed the `cron:` line of the workflow file. If the notices do not reach
you after this file is merged, edit that line yourself once on GitHub (for example change `'*/15 * * * *'` to `'0/15 * * * *'`, which means
the same) so the schedule is yours. Also check **GitHub > Settings (your account) > Notifications > Actions**:
"Send notifications for failed workflows only" should be on, by e-mail.

## Limits, said plainly

* GitHub runs scheduled workflows on a best-effort basis: at busy times a run can start several minutes late or be skipped. It tells you about an
  outage that lasts, not one that lasts a minute.
* In a public repository GitHub switches scheduled workflows off after 60 days without any activity in the repository; it e-mails a warning first.
  Re-enable it from the Actions tab.
* It checks from GitHub's machines (outside Saudi Arabia). A problem only users inside the Kingdom see (a local network or DNS issue) is not caught.
* It does not watch the backups, the disk or the mail relay; it says only whether the site answers and its database works.
* Each run uses a few seconds of GitHub Actions time; public repositories are not charged for it.

Test: `scripts/test-uptime-workflow.mjs` runs the check's own script against a stand-in site (ready, not ready, a proxy error page, no answer).
