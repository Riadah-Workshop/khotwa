# Khotwa for iOS (native app)

A real iPhone app written in SwiftUI (`ios/`). It is **not** the website in a frame (that is the older Capacitor shell, `docs/MOBILE-APP.md`): it has its own
design, opens a different home for each kind of account, and carries only the part of each role's work that suits a phone. Everything else stays on the
website. Android follows the same plan in a later change; the server side below is already shared by both.

## What each account gets

The person signs in with one box, as on the website (an e-mail, or a mobile number for parents and cafeteria staff, and the password). The server decides
which account opens, and the app opens that account's home:

| Account | Home in the app | Not in the app (use the website) |
|---|---|---|
| **Parent** | **My children**: every child across the city's schools, today's status, attendance counts, recent days, cases. **Leave**: send, follow and cancel leave requests, with the school's answer. **Account** | Cafeteria wallet and purchases, notifications page, password change |
| **School manager** | **School**: attendance rate, absences, students, open follow-ups, attendance bars, cases by type, students by grade, cases by month; period 7 / 30 / 90 days. **Account** | Reports, exports, printing |
| **Absence officer** | **Today's roll**: today's classes with progress, each student marked present / late / absent, "finish class" (the rest are present), the 10:00 cut-off shown and enforced by the server. **Account** | Anything else (the officer's role is only this) |
| **Student Affairs Agent** | **Today**: absent and late today, school figures. **Students**: find a student, attendance, cases, call the guardian. **Account** | Recording cases, attendance rounds, contacts, messages, imports, reports (read-only in the app) |
| **Cafeteria manager / staff** | **Account** with a note that the Fushati tools are on the website for now | Till, reports, stock (planned) |
| **System administrator** | A screen that sends them to the website. **The app never starts an administrator session** | The whole console |

If one set of details opens several accounts, the app shows a list of them (name, role, school) and the person picks one, like the website's `/gateway`.

## How sign-in works

The website's sign-in page and gateway answer with HTML and redirects; the app needs JSON. `lib/standalone-auth.ts` therefore has three small additions
(nothing existing changed). They call the **same** `findPortals`, the same throttle (`login:<identifier>`, four wrong tries block fifteen minutes), the same
signed cookies and the same sign-in stamp (the account page shows "app" as the channel):

| Address | Does |
|---|---|
| `POST /api/app/session` `{identifier, password}` | `{status:"ready", account}` with the session cookie; `{status:"choose", accounts:[…]}` with the signed portals cookie; `{status:"unsupported", role:"main_admin"}` with no cookie; `401 {code:"invalid_credentials"}` for a wrong or blocked name (same answer for both); `503` when every lookup failed |
| `POST /api/app/session/choose` `{index}` | Re-checks every entry of the portals cookie and starts the chosen one; `401 {code:"expired"}` when the list is gone |
| `GET /api/app/me` | `{status:"ready", account}` for any signed-in role (read from the verified session); `401` when nobody is signed in. The app calls it at launch |

`account` is `{role, name, school, phoneTail}` (a parent's number is only its last three digits). The cookie is the website's own
(`__Host-khotwa_session`, HttpOnly, Secure, twelve hours); URLSession keeps it. The app stores **no password and no token**. Signing out calls the website's
`/logout` and deletes the cookies; a 401 from any call returns the person to sign-in.

Safety rules (tested in `scripts/test-app-session.mjs`):

* Only the app may use the sign-in addresses: the request must carry `X-Khotwa-App: ios/<version>` and JSON. A web page on another site cannot add that
  header without a preflight this server never answers, and `Sec-Fetch-Site: cross-site` is refused. The website's own sign-in page is unchanged and still wants a browser origin.
* Wrong password, unknown name and blocked name look the same. The throttle counts app attempts with the web's.
* The administrator's password opens nothing in the app (`unsupported`), whether typed alone or among several matches.
* The role walls of the gateway apply to the app exactly as to a browser (a parent's cookie cannot read `/api/data`, the officer reaches only `/api/absence-officer`).
* Writes (leave requests, marks) send `Origin: https://<site>` like a browser, because the routes check where a write comes from.
* Sign-ins and sign-in failures never reach the change log (they leave the gateway before it).

The routes the app reads and writes are the website's own, unchanged: `GET /api/parent/status`, `GET|POST /api/parent/leave`,
`GET /api/manager/overview?from&to`, `GET|POST /api/absence-officer`, `GET /api/data` (Student Affairs). `scripts/test-ios-app.mjs` checks that every address the
Swift code calls exists, that every field it decodes is one the server sends, that every role has a home, and that the way the app names itself
(`KhotwaApp/<version> (ios)`, `X-Khotwa-App: ios/<version>`) is what the server reads.

## Design

* Native iOS patterns, not the website's layout: a **tab bar** per role, large titles, grouped background, rounded cards, pull to refresh, sheets for forms,
  confirmation dialogs for anything that changes data. SF Symbols for icons.
* The platform's own seven **tones** (docs/DESIGN.md: green good, amber attention, red absent/problem, blue information, violet settings, teal people, slate neutral),
  with light and dark values; the brand green `#13775A` for buttons and the sign-in header; the school's book icon as the app icon.
* **Arabic first, English second**, switched in the app (the first launch follows the phone). Layout flips right to left; digits are Latin in both languages.
  Dates are Gregorian and in Riyadh time, like the school day on the server.
* Each role's home is its own small program (`Features/Parent`, `Manager`, `Absence`, `Staff`), so a role can change without touching the others. `RoleRouter`
  (`Features/Gateway/RootView.swift`) is the one place that maps a role to a home.

## Layout of `ios/`

```
ios/project.yml                  XcodeGen spec: targets, iOS 16, version, the website host (KHOTWA_HOST)
ios/Khotwa/                      the app
  KhotwaApp.swift                entry point
  Core/                          AppConfig, APIClient (cookies, Origin, errors), SessionStore (the gateway state), Models, Theme, Language, DateText
  Features/Gateway/              sign-in, account list, "administrator is on the website", RoleRouter
  Features/Parent|Manager|Absence|Staff/   the role homes (a store for the data, the screens)
  Features/Common/               account screen, shared styles, RemoteStore (one place that turns failures into messages)
  Resources/Assets.xcassets      app icon, logo, accent colour
ios/KhotwaTests/                 unit tests: decoding of the server's answers, the sign-in state machine (stubbed network), dates, figures
```

The Xcode project itself is **not** in git: `xcodegen generate` builds `Khotwa.xcodeproj` from `project.yml`, so there is nothing to merge-conflict.

## Building

On a Mac with Xcode 16 and XcodeGen (`brew install xcodegen`):

```
cd ios && xcodegen generate && open Khotwa.xcodeproj
```

Run on a simulator or an iPhone. To point the app at another site (a staging copy), change `KHOTWA_HOST` in `ios/project.yml`.

GitHub (`.github/workflows/ios.yml`, macOS runner) generates the project, builds the app and runs the unit tests on a simulator for every change under `ios/`.
This is what proves the Swift compiles; no Swift compiler exists on the machine that wrote it.

## What the owner has to do (an Apple account is needed)

1. **Apple Developer Program** membership (paid, yearly) and an App Store Connect record. Choose the bundle id **before the first release**: it is permanent. The default
   is `com.riadah.khotwa` (`PRODUCT_BUNDLE_IDENTIFIER` in `ios/project.yml`; keep it the same as `KHOTWA_APP_ID` of the Android shell if both should match).
2. In Xcode set the signing team (or add `DEVELOPMENT_TEAM` to `project.yml`), then Product > Archive > Distribute to **TestFlight** for the first testers.
3. App Store review needs: a privacy policy address, the data-use answers (name, mobile number, school records of children, linked to the person; no tracking),
   and **a demo account per role** in the review notes (the reviewers cannot sign in otherwise). This app is a native app with its own screens, which is what Apple's
   guideline 4.2 (minimum functionality) asks for, unlike a framed website.
4. Raise `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in `project.yml` for every upload, and set the same version in Diagnostics > Releases so the website's
   "update available" notice matches (the app announces its version in `X-Khotwa-App` and the user agent).

## Not in this version

* Push notifications (needs APNs keys from the Apple account and a sender on the server), Face ID unlock, offline cache.
* Cafeteria (Fushati) tools; Student Affairs writing (cases, rounds, contacts); a parent's password change and notifications page; manager reports and exports.
* The Student Affairs screens read the website's whole `/api/data` bundle (the same one the website loads), which is large for a big school; a lighter endpoint is the natural next step.
* Android (same API; a Kotlin/Compose app or a shared plan can follow).
* The app has not been run on a device by its author: it compiles and passes its tests on GitHub's macOS runner, and the first TestFlight build is the real check of layout and Arabic wording.
