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
* Apply migration `0041_password_resets.sql` (two small tables). **Server health** names `khotwa_password_resets` / `khotwa_reset_limits` if they are missing.

## Who can use what
| Role | Sign in | Forgot password | Account page | Download my data / delete account |
|---|---|---|---|---|
| Student Affairs agent | e-mail + password | yes | yes (**حسابي**) | yes |
| School manager | e-mail + password | yes | yes (**حسابي**, from the manager's top bar) | yes |
| Absence officer | e-mail + password | yes | yes (**حسابي**, from the officer's top bar) | yes |
| System administrator | e-mail + password held in the server settings | **no** (change `KHOTWA_ADMIN_PASSWORD_HASH` on the server) | — | no (managed in the server settings) |
| Parent | mobile + password | no (the school administrator re-issues access) | change password (portal menu) | yes (portal menu) |
| Cafeteria administrator / agent | own sign-in | no (invitation re-issue) | change password (Security tab) | yes (Security tab) |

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

## Deleting an account and your data (`lib/account-lifecycle.ts`, `drizzle/0046_account_deletion_requests.sql`)
Apple (App Store guideline 5.1.1(v)) and Google Play require that an app which has accounts lets people start deleting their account inside the
app, and Google Play also asks for a web address where it can be done. The Saudi PDPL gives a right of access and of erasure. Accounts here are
made by the school, so Khotwa follows what Google Classroom, Seesaw and PowerSchool do for school-managed accounts: the person asks, the
administrator acts.

| # | Gap | Change |
|---|---|---|
| 16 | No way, in the app or on the web, to ask for an account to be deleted | **`/account/delete`** for every role except the system administrator: what is deleted and what the school keeps, the current password, an «I understand» box, an optional reason. One open request per account (a unique index); it can be cancelled while open. The person (when they have an e-mail) and `KHOTWA_ADMIN_EMAIL` are mailed. Wrong passwords spend the same 10-per-15-minutes allowance as the account's own password form. A visitor who is not signed in is sent to sign in and brought back, so this is the address to give the stores. |
| 17 | No copy of one's own data | **`/account/data`**: a JSON file with the account (name, e-mail or mobile, schools, dates), its sign-ins, a pending e-mail change, a parent's notification devices (no token), its deletion requests, and the changes it made (time and action). Never a password hash. The school's records about students are the school's to give and are not in it. |
| 18 | The administrator had no list of such requests | **Users › طلبات حذف الحسابات** in the administrator console (`app/admin/account-requests-panel.tsx`, `GET/POST /api/admin/account-requests`): open requests first, with how many days they have waited; *Mark done* or *Decline* with a note, which mails the person. Deleting the account with the existing tools (school account, a parent's last school, a cafeteria user) closes its request by itself. |
| 19 | The school manager and the absence officer had no account page, and nobody could correct their own name | **حسابي** now serves all three school staff roles (gateway and route), with **name editing** (3–150 characters; the school's Student Affairs / principal signature name follows, an absence officer's does not). The manager stays read-only everywhere else. The manager can confirm a new e-mail too. |
| 20 | The apps had no link to any of this | The iPhone app's **حسابي** opens «الاسم والبريد وكلمة المرور» (school staff), «تنزيل بياناتي» and «حذف الحساب» on the website in the app's language; the parent portal menu, the cafeteria Security tab and the manager's and officer's top bars link to them. |

Test: `scripts/test-account-lifecycle.mjs` (real SQLite database with every migration, the real gateway, no network).

**Owner steps.** Migration `0046` is applied with the others on the next deploy. `KHOTWA_ADMIN_EMAIL` and the existing mail settings are
used for the mails. Give `https://<your site>/account/delete` to Google Play (Data safety › account deletion URL) and in App Store Connect review
notes. Answer requests within 30 days.

## Known limits (said plainly)
* Timing: when an address is registered the server also sends a mail, so a very careful observer could measure a slightly longer reply. The page and status never differ.
* The sign-in lock is per sign-in name, as before, so someone can lock a known name for 15 minutes; the reset flow lifts it.
* Multi-factor sign-in is not part of this change.
* A deletion request is acted on by the system administrator; nothing is deleted automatically, because the school may have to keep records.
* «تذكرني» on the web keeps a cookie for 30 days; a browser-wide sign-out on a shared computer still needs «تسجيل الخروج».
