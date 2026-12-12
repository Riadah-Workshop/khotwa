# Browser tests

Until now the screens were checked only by type checks, API tests and contract tests; nothing opened a page in a real browser. The folder
`e2e/` holds tests that do, run by the CI job **Browser tests** against the same image Coolify builds.

## What they check

| File | What happens |
|---|---|
| `e2e/tests/01-public-pages.spec.mjs` | Every sign-in address loads in Chromium and shows the user name and password fields; no script error, no missing file, no server error; the page does not scroll sideways (also at phone size); the home page sends a visitor who is not signed in to the sign-in page; a wrong password signs nobody in and school data stays closed; the security headers are present. |
| `e2e/tests/02-admin-and-dashboard.spec.mjs` | The system administrator signs in on the real page and reaches the console; makes a school, switches into it, adds a student; the school's dashboard opens, search finds the student, and **every screen of the dashboard** (the list is read from `app/dashboard.tsx`, so a new screen is covered without editing the test) opens without a script error, a server error, the crash page or an empty page; a parent signs in with the temporary password the school was given, reaches the parent page and cannot read the school's data. |

Everything runs twice: at desktop size (1280×800) and phone size (390×844). A screen that scrolls sideways on the phone is listed in the test's
annotations but does not fail the run (several tables are wide on purpose).

## What they do not check

* The deputy, manager, absence officer and cafeteria accounts: they need an e-mailed activation link, which the throwaway container cannot
  receive. Their screens are covered by the dashboard run (the administrator sees the same screens inside a school) and by the API tests.
* Looks. A page that is ugly but works passes. Nothing compares pictures.
* Safari. Only Chromium runs.

## How CI runs them

1. Builds the image (`docker build`), as the smoke job does.
2. Makes a **random administrator password for this run** (masked in the log), hashes it with `e2e/admin-hash.mjs` and starts the container with it.
3. Installs the tests' own packages (`e2e/package.json`, Playwright pinned to one exact version; kept apart from the site's lockfile) and Chromium.
4. Runs `npm test` in `e2e/`.

The container is thrown away afterwards; no data, password or key from the real site is involved.

## Running them on your own computer

```
docker build --tag khotwa:e2e .
docker run -d --name khotwa-e2e -p 127.0.0.1:3000:3000 \
  -e KHOTWA_ADMIN_EMAIL=e2e@example.invalid \
  -e "KHOTWA_ADMIN_PASSWORD_HASH=$(PASSWORD='choose-a-long-password' node e2e/admin-hash.mjs)" \
  -e KHOTWA_SESSION_SECRET=$(openssl rand -hex 32) \
  -e KHOTWA_PUBLIC_ORIGINS=http://127.0.0.1:3000 khotwa:e2e
cd e2e && npm install && npx playwright install chromium
E2E_ADMIN_EMAIL=e2e@example.invalid E2E_ADMIN_PASSWORD='choose-a-long-password' npm test
```

Do not point them at the real site: they create a school and a student.

## Adding a test

Add a `*.spec.mjs` file in `e2e/tests/`. `support.mjs` has `watch(page)` (collects what a person would call broken), `signIn`, and
`api(page, path, body)` (a request from inside the page, so the browser adds its own cookies and origin).
