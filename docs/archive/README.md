# Archive: release and fix notes of November 2026

These files used to sit at the repository root. They were moved here on **2026-12-10** (group D of `docs/DUPLICATES-AUDIT.md`) with `git mv`:
**the content is unchanged** and Git keeps the full history (`git log --follow <file>`). Nothing in the code, the Dockerfile, `package.json` or the
tests reads them; they describe patches that are already part of the code.

Current documents live elsewhere: `README.md` and `VPS-COOLIFY.md` at the root (how to deploy), and the topic guides in `docs/`
(for example `SECURITY-SECRETS.md` for the secrets and e-mail settings, `ACCOUNT-SECURITY.md`, `TESTING.md`).

## Deployment and Coolify

| File | What it is |
|---|---|
| `README-AUDIT-20261118.md` | Deployment and login audit patch (18 Nov). Records that an administrator password and the signing secret were shown in screenshots (see `docs/SECURITY-SECRETS.md`). |
| `README-OPTIMIZED-COOLIFY.md` | Targeted optimisation and Coolify repair (18 Nov). |
| `COOLIFY-DEPLOYMENT-FIX-20261119.md` | Correction of a failed Coolify deployment (19 Nov); how to enter the password hash with `$` characters. |
| `COOLIFY-RESTART-DIAGNOSIS-20261123.md` | Review of runtime restarts under Coolify (23 Nov). |
| `HOTFIX-INSTRUCTIONS.md`, `HOTFIX-README.txt` | Two notes of the 23 Nov hotfix: migration 0027, and the `ERR_MODULE_NOT_FOUND` build failure. |

## Mail and invitations

| File | What it is |
|---|---|
| `KHOTWA-HOSTINGER-MAIL-SETUP.md` | Hostinger mailbox set-up for activation e-mails (19 Nov). |
| `KHOTWA-HOSTINGER-DIAGNOSTICS-20261119.md` | Why invitation e-mails failed and the diagnostics added. |
| `KHOTWA-HOSTINGER-SMTP-CONNECTION-FIX.md`, `KHOTWA-NODE-SMTP-RELAY-FIX-20261119.md` | SMTP connection fixes (19 Nov). |
| `KHOTWA-EMAIL-INVITATIONS-ADMIN-LOGIN-20261119.md` | Deputy e-mail activation and the separate main-administrator login. |
| `ADMIN-LOGIN-ORIGIN-NULL-FIX-20261122.txt` | The `Origin: null` admin-login fix of 22 Nov. It was called `README.txt` at the root, which it is not. |

## Releases

| File | What it is |
|---|---|
| `KHOTWA-MULTI-SCHOOL-DEPLOYMENT.md` | Multi-school administration and the parents' portal (19 Nov). |
| `KHOTWA-FOUR-PORTALS-RELEASE-20261122.md` | Four portals, administrator controls, school-manager reports (22 Nov). |
| `KHOTWA-SAUDI-LOCATIONS-SHARED-PARENTS-20261122.md` | Saudi location selection, identity permissions, shared parent accounts (22 Nov). |
| `FUSHATI-RELEASE-20261123.md`, `KHOTWA-FUSHATI-ENHANCEMENTS-20261123.md` | The cafeteria («فسحتي» / Fushati) integration and its enhancements (23 Nov). |

## File lists of those releases

`FUSHATI-CHANGED-FILES.txt`, `KHOTWA-EMAIL-INVITATIONS-CHANGED-FILES.txt`, `KHOTWA-FUSHATI-CHANGED-FILES-20261123.txt`,
`KHOTWA-HOSTINGER-CHANGED-FILES.txt`, `KHOTWA-MULTISCHOOL-CHANGED-FILES.txt`, `REPLACEMENT-FILES.txt`: the files each patch changed or replaced.

## Provenance of the first import

| File | What it is |
|---|---|
| `ORIGINAL-SOURCE-MANIFEST.json` | Hash list of the source archive the project started from. |
| `README-SITES-ORIGINAL.md` | The readme of the starter the project was created from. |

They are kept as the historical record that the original owner's rights and attribution were not erased (see the note in `VPS-COOLIFY.md`).
