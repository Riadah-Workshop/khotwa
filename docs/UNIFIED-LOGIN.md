# One sign-in page, and the gateway page

Every person signs in on the same page. It asks for a **username (e-mail) or mobile number** and a **password**, and nothing else: no role names, no links to other sign-in pages. The details typed decide which account opens.

## What a person sees

| Situation | What happens |
|---|---|
| The details fit one account | The account's own page opens (administrator: the console; Student Affairs: the school page; school manager: the manager page; parent: the parent page; cafeteria administrator or agent: the cafeteria page). The page asked for is used instead when that account may open it. |
| The details fit nothing | The page is shown again with "Incorrect credentials or account not activated". A wrong password, an unknown name and an empty box look exactly the same. |
| The details fit **more than one** account (for example a parent who is also cafeteria staff, with the same mobile and password) | Nothing opens yet. The **gateway page** (`/gateway`) lists the accounts by role (and school or name); one tap opens the chosen one. |
| Later, inside the app | A small **Switch page** link in the corner (only for people with more than one account) goes back to the gateway page. No password again. |

The old sign-in addresses (`/admin-login`, `/manager-login`, `/parent-login`, `/fushati-admin-login`, `/fushati-agent-login`, `/signin-with-chatgpt`) still exist, so bookmarks work, and show the same page. The old forms' field names (`email`, `phone`, `identifier`) are still understood by the server.

## What the box accepts

One box, read every way it could be meant: an e-mail (administrator, Student Affairs, school manager, cafeteria administrator), a parent's mobile, a cafeteria agent's mobile or national ID / Iqama. Mobiles may be written `05…`, `+966…`, `966…`, with spaces, or in Arabic digits.

## Safety rules (all in `lib/standalone-auth.ts`)

* **One failure counter per person**, shared by every sign-in address and every way of writing the number (`login:<e-mail or canonical mobile>`). After repeated failures the right password is refused for a while.
* An unknown name still costs one password check, so the time taken does not tell which names exist.
* Same origin only, form posts only, 8,000 characters: unchanged.
* Each kind of account is looked up on its own. A table that is not there yet (a migration not applied) does not stop the other kinds from signing in. Only when every lookup fails does the page answer "unavailable" (503) instead of "wrong password".
* **The gateway list** is a separate signed cookie (`__Host-khotwa_portals`, HttpOnly, Secure, SameSite=Lax, 12 hours). It is **never a session**: a session token is not accepted as a list and a list is not accepted as a session (different shape, different cookie). Choosing an entry re-checks it against the database (password changed, switched off, school switched off, cafeteria user changed) before a session starts; an entry that fails is not offered and cannot be chosen.
* The Switch link reads a plain marker cookie (`khotwa_portals=1`, not HttpOnly). It holds no secret and grants nothing; it only decides whether the link is shown.
* Signing in with a single account removes an old list; signing out removes the session, the list and the marker.
* Each account that is started leaves its normal sign-in stamp (`khotwa_login_stamps`): time, who, school, website or app, nothing about place.
* Absence officers are stamped too. Migration `0043_login_stamps_absence_officer.sql` widens the role list of the stamp table (it was limited to six roles by `0033`, so an officer's stamp was refused and silently dropped). It rebuilds the table and keeps every stored row; a redeploy applies it by itself.

## Assumptions to check

1. "Username" means the e-mail the account was created with (that is what the accounts have today). Cafeteria agents use their mobile or national ID.
2. Two accounts can share details only when they share both the name and the password; then the gateway page asks, and the Switch link appears. Otherwise nothing changes for anybody.
3. The Switch link is a small floating pill in the lower corner (above the bottom bar on phones), hidden when printing, shown on every page for people with more than one account. It can be moved into each page's top bar later.
4. The language switch (العربية / English) stays on the page; it is not a role label.
5. The sign-in pages named a role before; the gateway page names the roles (it has to say what each button opens) but only **after** the password was accepted.

## Code and tests

* `lib/standalone-auth.ts`: `loginPage`, `gatewayPage`, `loginIdentity`, `findPortals`, `verifyClaim`, the `/gateway` handler, `signPortals` / `readPortals`.
* `lib/portal-switch.ts` (marker cookie name and reader), `app/portal-switch.tsx` + `.css` (the link), mounted once in `app/layout.tsx`.
* `scripts/test-unified-login.mjs`: through the real gateway on a real database (the shared school harness). The six addresses show the same page with no role words; every role signs in with one box in several spellings; landing rules (open redirects, pages a role may not open); wrong details look the same; one shared failure counter; a parent who is also an agent gets the gateway page, choosing starts the right session, a wrong or forged or changed list opens nothing, a changed password or switched-off account is not offered, the list goes at sign-out.
* The older sign-in tests (`test-khotwa-auth`, `test-deputy-invitations`, `test-fushati-auth`) now expect the one page.
* No database change.

## The native app

The iPhone app signs in through three JSON addresses that reuse everything above (`POST /api/app/session`, `POST /api/app/session/choose`, `GET /api/app/me`;
they need the `X-Khotwa-App` header; the main administrator may sign in there too, with the website's twelve-hour session and never the thirty-day «remember me»). See `docs/IOS-APP.md`; tests in `scripts/test-app-session.mjs`.
