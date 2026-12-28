# Account, sign-in and password security

This is what the platform does for personal accounts, sign-in and passwords, measured against **NIST SP 800-63B** (digital identity:
authenticators) and **OWASP ASVS 4.0 V2 / V3** (authentication, sessions) and the OWASP *Forgot Password* cheat sheet.

## What was already right (kept)
| Area | Existing behaviour |
|---|---|
| Storage | PBKDF2-HMAC-SHA-256, 240 000 iterations, 16-byte random salt, constant-time compare (`lib/account-security.ts`) |
| Sign-in throttling | 5 failures in 15 minutes lock that sign-in name for 15 minutes (`khotwa_login_limits`) |
| Sessions | Signed, `HttpOnly; Secure; SameSite=Lax` cookie, 12 hours, and a per-account `session_version` that ends every session when bumped |
| Invitation / e-mail tokens | 256-bit random, only the SHA-256 stored, single use, expiring (48 h invitation, 30 min e-mail change) |
| CSRF | Origin / Fetch-Metadata check on every state-changing sign-in form and account route |

## Gaps found and what changed
| # | Gap | Standard | Change |
|---|---|---|---|
| 1 | No self-service recovery: a forgotten password meant asking the administrator to resend an invitation | NIST 5.1.1.2 · ASVS 2.5 | **Forgot password** (`/forgot-password` → mailed link → `/reset-password`) for Student Affairs agents, school managers and absence officers |
| 2 | Only a length check (12) — «Password12345», «qwertyuiop12» were accepted | NIST 5.1.1.2 (compare against common values) · ASVS 2.1.7 | One shared rule, `lib/password-policy.ts` (see below), used by activation, reset and the account page |
| 3 | Length limits disagreed (128 / 256 / 1024 in different places) | ASVS 2.1.2 | 12 – 128 characters everywhere a password is chosen; sign-in itself accepts up to 1024 |
| 4 | No show/hide, no caps-lock hint on any password box | NIST 5.1.1.2 («SHOULD offer the option to display the secret») | Shared box on sign-in, activation, reset and the account page; pasting is never blocked |
| 5 | Account page was bare: no confirmation field, one «current password» box shared by two forms, no activity | ASVS 2.1.x, 3.3 | Redesigned **حسابي**: profile, change password (current + new + confirm, length bar, exact reasons), change e-mail, last sign-ins, sign out of all devices, tips |
| 6 | Wrong «current password» guesses on the change forms were unlimited | ASVS 2.2.1 | 10 tries per account per 15 minutes (`khotwa_reset_limits`, id `acct:<id>`), HTTP 429 after |
| 7 | No e-mail to the owner when the password changed | OWASP Forgot Password cheat sheet · ASVS 2.5.x | A notice (never containing the password) after a reset or a change |
| 8 | A pending e-mail change survived a password change | OWASP | Reset and change both cancel it |

## The password rule (`lib/password-policy.ts`)
* **Length is the rule**: 12 to 128 characters, spaces allowed.
* **The alphabet is English only (H-11):** English letters, digits, symbols and the space (the printable keys of the English keyboard, `U+0020`–`U+007E`).
  Arabic, Urdu or any other script, Arabic-Indic and Persian digits, accented or full-width letters, emoji, tabs and hidden characters are refused with
  «استخدم الحروف الإنجليزية والأرقام والرموز فقط…». This limits what may be typed; it does **not** require a mix of kinds (see the next line).
  It applies wherever a password is **chosen**: the «حسابي» page, the e-mailed reset page, the first-password page (agents, managers, absence officers
  and cafeteria administrators), the cafeteria staff and parent change forms, and the system administrator's change; the browser's own check
  (`pattern`) and the shared password box say so before sending. **Signing in is not restricted:** an account whose password was set earlier
  (it may contain Arabic letters) still opens, and the rule applies the next time that password is changed. Temporary passwords were already English
  letters and digits. Test: `scripts/test-password-alphabet.mjs`.
* **No composition rules** («one capital, one symbol») and **no forced expiry** — NIST says SHALL NOT.
* **Refused**: one or two characters repeated; a keyboard or counting run (Latin, Arabic keyboard, Arabic-Indic digits); a common word with digits or symbols
  around it (`Password12345`, `خطوة١٢٣٤٥٦`), including the product's own name; anything that is little more than the person's e-mail or name.
* **A bar** (weak → strong) is guidance only; the server enforces the rules.
* The common-word list is small and built in (no network call). Checking against the full breached-password corpus (k-anonymity range API) is a
  possible next step; it needs outbound network from the server.

## Forgot password (`lib/password-reset.ts`, pages in `lib/auth-pages.ts`)
1. The person gives an e-mail. The reply is **always the same page** (no account enumeration); a mail is sent only when the address belongs to an active,
   activated account in an active school.
2. The link holds a **256-bit random token**; only its **SHA-256** is stored (`khotwa_password_resets`). It lasts **30 minutes** and works **once**.
   A new request replaces the older link.
3. **Opening the link changes nothing** (mail scanners open links). Only the form's POST spends it.
4. Requests are limited to **3 per e-mail** and **20 per network source** per hour (`khotwa_reset_limits`); over the limit the page looks the same but no mail is sent.
5. A new password goes through the shared rule, then **every session of the account ends**, a pending e-mail change is cancelled, the sign-in lock is lifted
   and the owner is told by e-mail.
6. The page's Content-Security-Policy allows exactly one script, named by SHA-256 hash (show/hide, caps lock, length bar). `scripts/test-account-security.mjs`
   recomputes the hash, so editing the script without the hash fails the test.

### Deployment needs
* `KHOTWA_APP_URL` (exact public HTTPS origin), `KHOTWA_FROM_EMAIL` and the SMTP (or Resend) settings already used for invitations. If mail cannot be sent the
  person still sees the normal page; the server log shows `khotwa_password_reset_failed` (a safe code only: no address, token or SMTP detail).

### When the mail does not arrive
The page says the same thing whether the mail left or not, so a failure is invisible to the person. It is kept for the system administrator instead:
* **Diagnostics tab → problems**: one counted line «Password reset e-mail was not sent: <code>» (kind `api`, route `/forgot-password`, role `system`) with a short
  Arabic hint of what to check. The code is the one invitations use (`SMTP AUTH FAILED` = the mailbox refused the user name or password; `SMTP SENDER MISMATCH` =
  `KHOTWA_FROM_EMAIL` is not the SMTP user; `SMTP STAGE CONNECT` = the private mail relay or the mail server cannot be reached; `EMAIL SENDER MISSING`,
  `SMTP CREDENTIALS INCOMPLETE`, `EMAIL PROVIDER NOT CONFIGURED` = a setting is missing; `APP URL INVALID` = `KHOTWA_APP_URL` is not an exact https origin). Codes are
  written with spaces because the report cleaner replaces any 28-character word with «token». Never an address, link, token or server reply.
* Only a **real, active account** leaves a line: an unknown or malformed address, a switched-off account and a used-up allowance leave nothing.
* A mail that could not leave **does not use up the person's three tries** in the hour (the request is given back), and the link that was made is withdrawn;
  so once the setting is fixed the next try sends the mail at once.
* Who this page serves: Student Affairs, school managers, absence officers and the transport manager (`khotwa_accounts` with an e-mail), the cafeteria administrator
  and the system administrator (below), and a **parent who added and confirmed an e-mail** (below). A **driver**, an **escort** (they sign in with an ID number), a
  **cafeteria employee** (agent, a mobile number or an ID) and a **parent who added none** have no mail reset; the page says so under its title and tells them to
  ask the person who manages their account.
* Test: `scripts/test-reset-mail-failure.mjs` (36 checks).

### The system administrator (`khotwa_admin_resets`, migration 0062)
Until now a forgotten administrator password had no way back except a new hash in the server settings (and, once the console had saved a password in the
database, a database recovery). The same page now serves him, with the same rules as every account (same page for everyone, 256-bit token stored as a hash,
30 minutes, once, opening changes nothing, 3 per e-mail and 20 per source per hour, a mail that cannot leave leaves its Diagnostics line and is not counted):
* The mail goes **only to the administrator's own e-mail** (`KHOTWA_ADMIN_EMAIL`, or the one saved by the console). A school account with the same address is served first.
* The link is **tied to the credentials he has now** (`credential_version` = his `session_version`). Any later change of them, in the console or by another reset,
  makes an older link worthless, and asking again replaces the older link.
* A new password goes through the shared rule, is saved in `khotwa_admin_credentials` (which the sign-in reads before the server settings, so the old hash in the
  settings stops mattering), **ends every administrator session** (`session_version + 1`), lifts a sign-in lock and tells him by e-mail (no password, no link in it).
* What changes in the risk: whoever controls the administrator's mailbox can now take the account (as for every other account). The mailbox, not the server
  settings, is its recovery key; keep it protected (a strong password and two-step sign-in on that mailbox). The sign-in alert and the «password changed» notice go to it as well.
* **Off switch for the owner:** `KHOTWA_ADMIN_EMAIL_RESET=off` (also `0`, `false`, `no`, `disabled`) in Coolify turns only this reset off; links made before stop working.
  Everything else (the school accounts) is unchanged.
* Test: `scripts/test-admin-password-reset.mjs` (92 checks).

### The cafeteria administrator (`fushati_password_resets`, migration 0063) and who is left out
The cafeteria (Fushati) administrator signs in with an e-mail (`fushati_users`, role `fushati_admin`, active and activated). He is served with the same rules:
same page for everyone, 256-bit token kept as a hash, 30 minutes, once, opening the link changes nothing, 3 per e-mail / 20 per source per hour, a mail that cannot
leave leaves its Diagnostics line and is not counted. The link is tied to his `session_version`: a password change, «sign out everywhere» or another reset makes an
older link worthless; a deleted user takes his links with him (`ON DELETE CASCADE`). A new password goes through the shared rule, **ends every session of his**,
clears «must change password» (he has just chosen it), lifts the sign-in lock and tells him by e-mail.
* **Order when one address belongs to several:** a school account first, then the cafeteria administrator, then the system administrator.
* **Left out on purpose** (asked by the owner): the **driver** and the **escort** (`khotwa_bus_accounts.kind` driver/escort: excluded in the lookup even if an address
  were ever put on the account; they sign in with an ID number and have only the stand-in «bus:<number>»), and the **cafeteria employee** (role `fushati_agent`).
  They ask the person who manages their account. A **parent** is served only through the optional, confirmed e-mail below.
* Test: `scripts/test-cafeteria-password-reset.mjs` (87 checks).

### A parent's optional e-mail (`khotwa_parent_identities.email`, migration 0065)
A parent is known by a mobile number, so a forgotten password used to mean asking the school. A parent may now add **an e-mail of his own, used only to recover
the password and for security notices** (no advertising; school staff never see it; the privacy policy says so). From the portal's «More» menu › **E-mail**
(`app/parent/account-email.tsx`, `/api/parent/email`, `lib/parent-email.ts`):
* **Adding** asks for the current password (wrong guesses count with the password change's: ten in a quarter of an hour). The link goes to the **new** address only,
  256-bit token kept as a SHA-256, **30 minutes, once** (`khotwa_parent_email_changes`). Opening the page (`/account/verify-parent-email`) changes nothing (mail scanners
  open links); only its button, a POST, keeps the address. Nothing is stored on the account until then, so nobody can attach somebody else's mailbox.
* **The same answer whatever the address:** an address that belongs to a school account, the cafeteria administrator, the system administrator or another parent gets
  no mail and no row, and the screen says «a link was sent if the address can be used». An address still waiting is not shown anywhere (screen, data file), because it
  would say which addresses cannot be used. The unique index (`khotwa_parent_identities_email_idx`) also refuses a second holder at the moment of confirming.
* **Limits:** five requests an hour per parent, three mails an hour to one address. A mail that cannot leave is told to the parent (he is present), withdrawn, not
  counted, and kept as one line in Server health (route `/api/parent/email`).
* **Changing** tells the address he had (a masked new one) twice, when asked and when confirmed; **removing** (asks the password too) tells it once. Either way a reset link
  mailed to the old address stops working.
* **«Forgot password»** (`/forgot-password`) then serves him last in the order (school account, cafeteria administrator, system administrator, parent), only for a
  **confirmed** address and only while the number still has a school. The link (`khotwa_parent_resets`) is tied to his `session_version` and to the address, so a password
  change, a reset by the school, «sign out everywhere» or a change of the address makes it worthless. A new password goes through the shared rule (his mobile number
  and the address's name are refused), **ends every session of his**, clears «must change the temporary password», lifts the sign-in lock and is mailed to him as a notice.
* **Deleting** the parent's last school (`app/api/admin` delete-parent) deletes the address and both kinds of link; **«Download my data»** lists the confirmed address.
* The school's own parent screen (`app/api/parents`) never reads or returns it; resetting a parent's password there still gives a temporary password and ends sessions.
* Test: `scripts/test-parent-email.mjs` (169 checks).

* Apply migration `0041_password_resets.sql` (two small tables) and, for the system administrator and the cafeteria administrator, `0062_admin_password_resets.sql` and `0063_cafeteria_password_resets.sql` (one small table each). **Server health** names `khotwa_password_resets` / `khotwa_reset_limits` / `khotwa_admin_resets` / `fushati_password_resets` if they are missing.

## Who can use what
| Role | Sign in | Forgot password | Account page | Download my data |
|---|---|---|---|---|
| Student Affairs agent | e-mail + password | yes | yes (**حسابي**) | yes |
| School manager | e-mail + password | yes | yes (**حسابي**, from the manager's top bar) | yes |
| Absence officer | e-mail + password | yes | yes (**حسابي**, from the officer's top bar) | yes |
| System administrator | e-mail + password held in the server settings (or saved by the console) | yes, a mailed link to his own e-mail (migration 0062; `KHOTWA_ADMIN_EMAIL_RESET=off` turns it off; otherwise change `KHOTWA_ADMIN_PASSWORD_HASH` on the server) | — | no (managed in the server settings) |
| Parent | mobile + password | no (the school administrator re-issues access) | change password (portal menu) | yes (portal menu) |
| Cafeteria administrator | e-mail + password | yes, a mailed link (migration 0063) | change password (Security tab) | yes (Security tab) |
| Cafeteria agent (employee) | mobile number or ID + password | no (the cafeteria administrator re-issues access) | change password (Security tab) | yes (Security tab) |
| Driver / escort (school bus) | ID number + password | no (the transport manager re-issues access) | — | — |

No role can delete its own account (see «Your data; no self-service deletion» below).

## Sessions and notices (`lib/signin-alerts.ts`, `lib/standalone-auth.ts`, `lib/account-profile.ts`)
Measured against what Google Classroom, ClassDojo, Seesaw and PowerSchool do: they keep a phone signed in, offer «stay signed in» on the web,
mail the owner about a new sign-in and about an e-mail change, and say plainly when a session has ended.

| # | Gap | Change |
|---|---|---|
| 9 | Every session ended after 12 hours, on the web and in the app | **«تذكرني على هذا الجهاز»** (unticked by default, for shared school computers): the session lasts **30 days**. The app stays signed in for 30 days unless it sends `remember:false`. The **system administrator** stays at 12 hours whatever is ticked. The choice is a field of the signed token (`rm`), so a token cannot claim 30 days without it, and the gateway page keeps it. Signing out, «الخروج من كل الأجهزة», a password or e-mail change and switching an account off still end it at once (`session_version`). |
| 10 | A session that ran out sent the person to a bare sign-in page | The page says «انتهت جلستك. سجّل الدخول من جديد» (`/login?…&reason=expired`) and the stale cookie is removed. API calls still answer 401. |
| 11 | No mail when an account was opened from a new browser or phone | **New sign-in notice** in Arabic and English: when (Riyadh time) and through what (website, iPhone app, Android app), never an IP address or a place, with the way to change the password and sign out everywhere. Which browsers know which accounts is kept in the browser (`__Host-khotwa_device`, HttpOnly, Secure, SameSite=Lax, 400 days: up to 12 HMAC tags that name no account); the server stores nothing. The tags are written on every sign-in from now on, but **mail is sent only when `KHOTWA_SIGNIN_ALERTS=on`**, so switching it on later does not mail everybody about the devices they already use. Parents (no e-mail) get none. |
| 12 | An e-mail change told only the new address | The **old address** is told when a change is asked for (new address masked, nothing changes until it is confirmed) and again when it is done. |
| 13 | Parent and cafeteria password changes checked only length and alphabet, and wrong current passwords were not counted | Both now use the shared rule (`checkPassword`), refuse the current password as the new one, and count wrong current passwords (10 per 15 minutes, as on «حسابي»). |
| 14 | The iPhone app's «forgot password» opened the sign-in page | It opens `/forgot-password`. |
| 15 | The cafeteria password forms did not tell password managers what each box holds, so the browser or iCloud Keychain could not save or fill them | `autocomplete="current-password"` / `"new-password"` and a name on every box; a test checks every password box on the screens. |

Test: `scripts/test-account-sessions.mjs` (real SQLite database with every migration, the real gateway, no network).

## Your data; no self-service deletion (`lib/account-data.ts`)
Khotwa is used for audit: what each account recorded for the school (cases, attendance, sales, the change log) has to stay attributable to it.
So **nobody can delete their own account**, in the app or on the web. Accounts are created, switched off and, where the records allow it,
deleted by the school administration with the tools that already exist (administrator console › **Users** › an account's **Actions**:
«إيقاف» *Disable* / «حذف» *Delete*; **Records** › «حذف حساب ولي أمر» *Delete a parent account*; the cafeteria administration's user list,
where a user with financial history can only be switched off). A request to erase personal data goes to the school or the system
administrator by e-mail, as the privacy policy says (`lib/legal-pages.ts`, section 8 «Your rights and how to ask»), and is handled there.

| # | Gap | Change |
|---|---|---|
| 16 | No copy of one's own data | **`/account/data`**: a JSON file with the account (name, e-mail or mobile, schools, dates), its sign-ins, a pending e-mail change, a parent's notification devices (no token), and the changes it made (time and action). Never a password hash (it is not even read). The school's records about students are the school's to give and are not in it. Every role except the system administrator; a visitor who is not signed in is sent to sign in and brought back. |
| 17 | The school manager and the absence officer had no account page, and nobody could correct their own name | **حسابي** now serves all three school staff roles (gateway and route), with **name editing** (3–150 characters; the school's Student Affairs / principal signature name follows, an absence officer's does not). The manager stays read-only everywhere else. The manager can confirm a new e-mail too. |
| 18 | The apps had no link to any of this | The iPhone app's **حسابي** opens «الاسم والبريد وكلمة المرور» (school staff) and «تنزيل بياناتي» on the website in the app's language; the parent portal menu, the cafeteria Security tab and the manager's and officer's top bars link to them. |

Test: `scripts/test-account-data.mjs` (real SQLite database with every migration, the real gateway, no network). It also checks that there is
no `/account/delete`, no deletion-request table, API or panel, and no «حذف الحساب» link on any own-account screen.

**Owner note.** Google Play and the App Store ask apps with accounts about account deletion. Khotwa's accounts are made and managed by the
school, so the answer to give is that accounts are created and removed by the school administration, with the privacy policy's contact for
erasure requests (it still has a «[TO FILL]» for that contact).

## Known limits (said plainly)
* Timing: when an address is registered the server also sends a mail, so a very careful observer could measure a slightly longer reply. The page and status never differ.
* The sign-in lock is per sign-in name, as before, so someone can lock a known name for 15 minutes; the reset flow lifts it.
* Multi-factor sign-in is not part of this change.
* There is no self-service account deletion: the records are kept for audit, and erasure requests are handled by the school or the system administrator.
* «تذكرني» on the web keeps a cookie for 30 days; a browser-wide sign-out on a shared computer still needs «تسجيل الخروج».
