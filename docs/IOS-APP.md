# Khotwa for iOS (native app)

A real iPhone app written in SwiftUI (`ios/`). It is **not** the website in a frame (that is the older Capacitor shell, `docs/MOBILE-APP.md`): it has its own
design, opens a different home for each kind of account, and carries only the part of each role's work that suits a phone. Everything else stays on the
website. Android follows the same plan in a later change; the server side below is already shared by both.

## What each account gets

The person signs in with one box, as on the website (an e-mail, or a mobile number for parents and cafeteria staff, and the password). The server decides
which account opens, and the app opens that account's home:

| Account | Home in the app | Not in the app (use the website) |
|---|---|---|
| **Parent** | **Home**: the chosen child's status today, what needs attention (unread messages, open cases, leave waiting, low cafeteria balance), shortcuts, the wallet, the latest messages. **Follow-up**: attendance as a month calendar with counts, the school's cases, leave requests (send, follow, cancel). **Cafeteria**: the wallet, the daily limit in one tap, adding credit (the cafeteria's bank details with copy, and the picture of the transfer sent as a receipt), the statement with each receipt, spending rules (daily and monthly limits, allowed products, purchases on or off), the child's QR card and cancelling a lost one. **Messages**: every notification, read and unread. **Account**: language, password change | Nothing the website's parent portal does is missing |
| **School manager** | **School**: attendance rate, absences, students, open follow-ups, attendance bars and cases by type; period 7 / 30 / 90 days. **Agent work**: what Student Affairs did in the period, task by task (cases, follow-ups, parents notified, attendance rounds, absence follow-ups, tasks, trips and parent consents, papers, leave requests, absence notices, complaints, family notes) as done out of total with a percentage and the change from the period before. **Trends**: each of the last six months against the month before it (cases, attendance rate, absence rate), and students by grade. **Cafeteria**: the school's cafeterias with sales and purchases. **More**: notifications, the report as CSV or a short text to share, the account. Read-only, like the website's dashboard (`docs/MANAGER-INSIGHTS.md`) | Printing the page (the share sheet is the app's way to hand the report on) |
| **Absence officer** | **Today's roll**: today's classes with progress, each student marked present / late / absent (also from a name search across classes), a filter inside the class, "finish class" (the rest are present), the 10:00 cut-off shown and enforced by the server; the list refreshes by itself every minute and when the app returns to the front. **Report**: the day's absent (and, if asked, late) students in the layout of the Noor student file, as an Excel (.xlsx) file to share; optionally a Noor student file (.xlsx or .csv) fills the student-number column, read on the phone only and never uploaded (the old .xls format cannot be read here). **Account** | Anything else (the officer's role is deliberately narrow: names, grade, class and status only) |
| **Student Affairs Agent** | **Today**: absent and late today, cases today and to follow up, school figures. **Cases**: every case newest first (all, needs follow-up, today; by kind; search), record a case of any of the nine kinds with the website's fields and rules, edit it, update its follow-up, notify the parent through WhatsApp (opened, then confirmed as sent). **Attendance**: the class round (day, grade, class; present, late or absent with a note; approve or save a change, with the website's revision checks, the unsaved-changes question and the «update class lists» step), the absentees of a period with the parent's WhatsApp notice (opened, then confirmed as sent) and the «arrived late» correction, the barcode scan (camera or typed code), and the **repeated-absence follow-up centre** (students with three school days in a row, Sunday to Thursday, or ten absences; filter open / closed / all, search, update the status, contact state and notes, the parent's WhatsApp message with copy, and the action history). **Students**: find a student, attendance, cases, record a case, call the guardian; **add a student**, **edit his details** (name, grade, class, guardian, the guardian's number, notes, with the website's limits and number rule; after a change the class lists of today's rounds are updated, as on the website), **archive** and **restore** him (a question first, every record is kept) and show the archived students in the list. **More**: **leave requests** (waiting first, with the number on the tab; filter by status; approve or decline with an optional note, and the parent is notified), **notify parents** (choose students by name, grade and class; one of the ten kinds with the website's suggested title; an «important» flag; a question before sending to more than one parent; the answer says how many were reached, who has no app account yet and who was skipped and why; the sent list shows who read it, opens the full text and withdraws a notice), **group case entry** (one case written once and recorded for up to 200 students, one record each: any kind but an incident; the date and time, the kind's boxes, the details and action with the plural group wording, and the follow-up; students chosen by grade, class and name, with «select the shown students who are not recorded yet»; for morning lateness the students already recorded that day are marked and cannot be ticked; a review of the whole group before saving; the answer says how many were recorded and who was skipped, and the list can be shared as text; the same request sent again records nobody twice), **group message** (choose students, copy their parents' numbers once per number, as 05… or +966…, with the separator you like, and copy the shared text; nothing is sent from here), **complaints** (parents' complaints about their children: the open ones first with the number on the menu, the whole list, and a thread with the parent: read it, reply and choose what the ticket becomes (answered, investigating or closed), start the investigation or close it without a message, and the school's private notes, which the parent never sees; a closed complaint takes no new message), **absence notices** (what parents told the school about a coming absence: today's and the ones that start later, by class, with the kind, the dates, the parent's note and the attachment (a picture or PDF) opened in the app, marked «read» one by one or all together), **family notes** (what parents wrote about health, allergy, diet and the rest, new first with the number on the menu, marked read, and a child's family file with his emergency contacts, each with a call button, also opened from the student's page), **parents' accounts** (a number from the student directory: activate it or link the children to the account it already has, reset the password, switch the account off, lift a sign-in lock; the accounts list with the children; a new account's temporary password is shown once with the private message to hand over, copied to this device's clipboard only and cleared after two minutes), **absence officers** (add one by name and e-mail so an invitation is sent, switch off or on, send the invitation again, lift a sign-in lock, remove the permission and delete the account after typing his e-mail), **non-interaction papers** (the papers handed to students whose parents have not used the platform: the list with its four counts, search, a status and «not brought back»; record or change a paper with the website's status and signature/return rules, saved with its revision so a change made elsewhere is refused; and the **class round**: a day's hand-over, by grade and class, ✓ or ✕ in front of each student, saved together), **follow-up appointments** (the next step of a student or a case, who does it and by when: all, overdue, today, upcoming and done with their counts, search by task, person or student; add one with an optional student and one of his cases, change an open one; mark it done only with what came of it written, or open it again; nothing is sent from it, as on the website), the **evidence file** (reports, pictures and PDFs by field and day: filter current or archived, by field and period, search; add one with an optional student, case and link and up to 20 pictures or PDFs of 8 MB each, each saved as its own piece of evidence and a failed one retried without a second record; open an attachment in the app; archive and restore, nothing is deleted), **student file stickers** (choose up to 600 students, from different classes; the server's PDF of 16 stickers to an A4 sheet, name and school only, asked for in whole sheets and joined on the phone, to preview, print or save from the share sheet), **barcode cards** (the attendance code of each chosen student drawn as a Code 128 barcode, eight cards to an A4 sheet, made on the phone; nothing is printed while two students share a code), **parents' messages** (what parents wrote through the school's contact form: new, in progress, done and all with their counts, by kind, search; the parent's text and attached picture, the history of each message, the action taken and its status saved on the revision seen, and the reply by WhatsApp with the website's four ready replies and the ones saved on the website, the opening and then your confirmation that it was sent recorded in the history; the contact link to share), **messages** (his own inbox), **trip and activity consents** (the saved trips and activities newest first, each with how many parents approved, declined or have not answered; a new trip or activity with the website's fields and rules: kind, title, date, meeting, departure and return times in the same day, the supervising staff member, notes, and up to 500 students chosen by grade, class and name; on a trip: the answer counts, filter by answer and search by name, the consent forms as one A4 PDF with a page per student to share or print from the phone, the parent's message opened in WhatsApp or copied, and the recording of the answer the school received, with its source, while the trip is open; a saved trip cannot be changed or closed from the app), **admissions and transfers** (new admission, transfer in, transfer out: the list by status with counts, search and a type filter; a request with the student linked from the directory or typed, the other school, date, responsible person, status, the four-step follow-up checklist and notes; a request can only be completed with all four steps; the list or one request can be shared as text; an internal record, it never changes the student in the directory) **attendance and absence reports** (a week, month, term, the school year or any two dates, never past today, with the arrows for earlier weeks and months; the whole school, chosen grades, chosen classes or chosen students; **detailed** with names or **brief** with counts only, and a brief report never receives a name; the attendance and absence rates, days of lateness, students absent at least once and school days recorded; how the days split, absence and lateness over the period by day, week or month, absence by weekday, the students by days of absence, grades and classes ranked by absence, lateness or attendance; the same notes as the website; in a detailed report the students list, most absent first and searchable, each with «against himself»; every chart can be shown as a table; the report is shared as text; **Comparisons**: two to four classes side by side, a period against the one before or any other (the change in absence and in each class, worst first), or a student against himself in two periods; **Excel files** of the classes and, in a detailed report, of the students, shared from the same menu; the **school calendar**: the school year and its terms as dates, saved or put back to the approximate calendar, and the reports use it at once) **school visitors** (the people at the gate and those who registered through the school's QR link: the period from and to, the status chips with their counts and the waiting number on the menu, the list refreshing itself every 15 seconds; **register a visitor** (name, a number if there is one, the reason from the website's eight, who to meet, and the child's name and class when he came about one; the same form sent twice records one visit); confirm entry, mark the meeting, record leaving or cancel a request, moving only forward as on the website; notes and, for a visitor who came about his child, the match with a student of the directory; the visit's history; the **visitors' QR code** shown full size, shared or printed, with turning the link on, giving it a new code or turning it off after a question; the list shared as a CSV file that cannot run a formula), **students by kind of case** (nine lists, one per kind: early leave, morning lateness, lateness to a lesson, behaviour violations, parent contact, parent summons, parent visits, positive behaviour and notes; the students with the most cases of the kind first, filtered by grade, class, name, a period and «at least N»; the website's rules: archived students and deleted cases never count, a routine parent visit is not a summons; the list shared as a CSV file), **parents' approval of an activity** (inside a trip: send it to the parents of its children through the app with the price, how to pay, what to bring and a day to answer by; a question before it goes; the answer says how many were reached and how many have no usable number; a reminder to those who have not answered, once a day; taking it back; the counts, the reasons for declining and each child's answer), **what is on my desk today** (one list of what waits: parents' messages and thanks, open case follow-ups, today's cases and today's absences whose notice has not been confirmed sent, and absence follow-ups, with the day's documented achievements; a task opens where it is done; the counts of the messages show «…» until they are read) and **today's and this week's harvest** (what the team documented: cases, handled messages, closed follow-ups, completed classes, confirmed notices, closed absence follow-ups and carried-out activities, each record behind its number; the week starts on Sunday), both worked out on the phone by the website's own rules, and the account. | Imports, deleting a case, the honour candidates and the improvement list (they need the whole year's attendance, which the app does not download) |
| **Cafeteria administrator / agent** | What the server lets the person do in the chosen cafeteria decides the tabs. **Sell** (`pos`): scan the student's QR card with the camera (or paste the code), see the student, the balance, what is left of today's limit and today's attendance, pick the products the parent allows, confirm; a sale to an absent student is refused, a retry cannot sell twice. **Transfers** (`transfers_review`): the parents' bank transfers with the receipt picture or PDF, approve (adds the credit) or reject with a note. **Menu** (`menu_propose` / `menu_manage` / `inventory_*`): add a product (an agent who may only propose sends it without a price, waiting for approval), edit, price, switch off or remove, scan its barcode, count stock. **Sales** (`sales_view` / `balances_view` / `reports`): today and this month, every student's balance and limit, the month's CSV to share. **Stock desk** (`inventory_view` / `inventory_manage`, from the Menu tab or the administration tab): what is on the shelf, low and out, the stock value at cost, days of cover; receive, return, waste, damage, expiry and a count with a note and a cost, receiving by scanning the barcode (a known barcode receives; an unknown one adds the product once), and the movement log. **Administration** (only the cafeteria's administrator: the server holds «presence_view» for administrators and never for an agent): the staff of the cafeteria (create an agent with a mobile or ID, contact phone, cafeterias and permissions; edit; switch off; remove when there is no history; a **new temporary password** the server makes, shown once on that screen, never saved or logged, copy stays on the phone and leaves the clipboard after two minutes), the cafeteria's short name, **presence** (who is inside now, stays not confirmed with «end the stay», the log of the last 1–31 days, the e-mail alert switch), and the **subscription to read** (state, covered until, payments). **Messages** and **Account** (cafeteria switcher, language, password; a temporary password must be replaced before anything else opens) | Creating cafeterias, their official name and bank account, deleting or stopping a cafeteria, creating and inviting administrators, setting a cafeteria's location, subscription payments and prices (website) |
| **System administrator** | **Schools**: every school with its stage, place, code, students and accounts; add a school (name, stage, region and city, the system makes the code); change a school's name, code, stage and whether it works (a question before switching one off). **Accounts**: the accounts of every school (Student Affairs Agents, school managers, absence officers) by school, with search; add one (an invitation is e-mailed), switch off or on (a question before switching off), send the invitation again or a new password link, lift a sign-in lock. **More**: the **school holidays** (the days besides Friday and Saturday when leave requests are refused: add, change, delete one, with the website's limits), the **change log** (read only: the last day, 7 or 30 days, by role and a search, the status of each change and its channel, more pages on request), lift the sign-in lock of any account by its e-mail, mobile or ID; his own account. His session is twelve hours (never the thirty days of «remember me») and the app keeps none of his details | The destructive tools (deleting a school, an account or a record, restoring a backup, cleaning students and cafeteria data), changing the administrator's own e-mail or password, entering a school as its administrator, and for now diagnostics (the server's health, the app's reports, releases) |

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
(`__Host-khotwa_session`, HttpOnly, Secure, thirty days, because the app asks to stay signed in; it sends `remember:false` to get the website's twelve hours); URLSession keeps it. The app stores **no password and no token**. Signing out calls the website's
`/logout` and deletes the cookies; a 401 from any call returns the person to sign-in.

Safety rules (tested in `scripts/test-app-session.mjs`):

* Only the app may use the sign-in addresses: the request must carry `X-Khotwa-App: ios/<version>` and JSON. A web page on another site cannot add that
  header without a preflight this server never answers, and `Sec-Fetch-Site: cross-site` is refused. The website's own sign-in page is unchanged and still wants a browser origin.
* Wrong password, unknown name and blocked name look the same. The throttle counts app attempts with the web's.
* The administrator's details open his own home in the app (a twelve-hour session, however "remember me" is asked). An older server still answers `unsupported`, and the app then sends him to the website.
* The role walls of the gateway apply to the app exactly as to a browser (a parent's cookie cannot read `/api/data`, the officer reaches only `/api/absence-officer`).
* Writes (leave requests, marks) send `Origin: https://<site>` like a browser, because the routes check where a write comes from.
* Sign-ins and sign-in failures never reach the change log (they leave the gateway before it).

### The sign-in screen and Face ID

The screen asks for two things only: **email, mobile number or Iqama**, and the **password**. It does not describe the accounts or say which page opens
(the server decides, as on the website). On an iPhone with Face ID (or Touch ID) set up there is one more line, a switch **«Save sign-in with Face ID»**
(on by default).

* **Saving.** After the account is really open (after choosing one, if the details open several), the typed email/mobile/Iqama and password are kept in the
  iPhone **Keychain** (`ios/Khotwa/Core/LoginVault.swift`): protected by the *current* face or fingerprint (`biometryCurrentSet`), only while a passcode is set,
  **only on this phone** (`ThisDeviceOnly`: never in iCloud or a backup), never in the plain preferences. If the faces on the phone change, the item stops
  opening and the person types the password again. Switching the line off at the next sign-in, or **«Use another account»**, forgets the saved details.
  The system administrator's details are never saved, even with «save my details» chosen.
* **Using.** When the sign-in screen appears because the session ended or the app was opened again, Face ID is asked for once by itself; a **«Sign in with Face ID»**
  button is also on the screen. Signing out on purpose, or going back from the account list, does **not** open Face ID by itself (it would sign the person straight back in).
* **Safety nets.** If the saved password no longer works (it was changed) the saved copy is dropped and the person is told to type the password. Cancelling the Face ID
  sheet signs nothing in and shows no error.
* The app declares why it uses Face ID (`NSFaceIDUsageDescription`, Arabic and English, in `project.yml`). `ios/KhotwaTests/SavedLoginTests.swift` runs the rules with an in-memory vault.

The routes the app reads and writes are the website's own, unchanged: `GET /api/parent/status`, `GET|POST /api/parent/leave`,
`GET|POST /api/fushati` (a parent's wallet: `bootstrap`, `menu`, `history`, `qr`, `set-daily-limit`, `settings`, `rotate-card`; cafeteria staff: `bootstrap`, `lookup`, `balances`, `export`, `purchase`, `create-menu`, `edit-menu`, `delete-menu`, `stock-adjust`, `review-transfer`, `change-password`), `GET|POST /api/fushati/receipts` (the transfer picture), `GET|POST /api/fushati/topup` (paying the wallet online: the provider's page opens in a sheet, [ONLINE-TOPUP.md](ONLINE-TOPUP.md)), `GET|POST /api/inbox`, `POST /api/parent/password`,
`GET /api/manager/overview?from&to`, `GET|POST /api/absence-officer`, `GET /api/data` (Student Affairs). `scripts/test-ios-app.mjs` checks that every address the
Swift code calls exists, that every field it decodes is one the server sends, that every role has a home, and that the way the app names itself
(`KhotwaApp/<version> (ios)`, `X-Khotwa-App: ios/<version>`) is what the server reads.

## Design

* Native iOS patterns, not the website's layout: a **tab bar** per role, large titles, grouped background, rounded cards, pull to refresh, sheets for forms,
  confirmation dialogs for anything that changes data. SF Symbols for icons.
* The platform's own seven **tones** (docs/DESIGN.md: green good, amber attention, red absent/problem, blue information, violet settings, teal people, slate neutral),
  with light and dark values; the brand green `#13775A` for buttons and the sign-in header; the school's book icon as the app icon.
* **Arabic first, English second**, switched in the app (the first launch follows the phone). Layout flips right to left; digits are Latin in both languages.
  Every call carries `X-Khotwa-App: ios/<version>`; the server's origin check accepts a write without an `Origin` header from a request that names itself the app (the header the app sets does not reach the server), and still refuses a wrong Origin or a cross-site request (`lib/request-origin.ts`).
  Switching the language builds the signed-in home again (it opens on its first tab): the lists inside the tabs keep the old layout direction when it changes under them, and the text came out mirrored. The website answers refusals in Arabic; in English the app shows its own English for the answers it knows (`ios/Khotwa/Core/ServerMessages.swift`, kept in step with the leave rules by `scripts/test-ios-app.mjs`) and the server's own text for any other.
  Dates are Gregorian and in Riyadh time, like the school day on the server.
* Each role's home is its own small program (`Features/Parent`, `Manager`, `Absence`, `Staff`), so a role can change without touching the others. `RoleRouter`
  (`Features/Gateway/RootView.swift`) is the one place that maps a role to a home.

## Layout of `ios/`

```
ios/project.yml                  XcodeGen spec: targets, iOS 16, version, the website host (KHOTWA_HOST)
ios/Khotwa/                      the app (PrivacyInfo.xcprivacy: the privacy declaration Apple requires)
  KhotwaApp.swift                entry point
  Core/                          AppConfig, APIClient (cookies, Origin, errors), SessionStore (the gateway state), LoginVault (Face ID), Models, Theme, Language, DateText
  Features/Gateway/              sign-in, account list, "administrator is on the website" (older servers), RoleRouter
  Features/Parent|Manager|Absence|Staff/   the role homes (a store for the data, the screens)
  Features/Common/               account screen, shared styles, RemoteStore (one place that turns failures into messages)
  Resources/Assets.xcassets      app icon, logo, accent colour
ios/KhotwaTests/                 unit tests: decoding of the server's answers, the sign-in state machine (stubbed network), dates, figures
```

The Xcode project itself is **not** in git: `xcodegen generate` builds `Khotwa.xcodeproj` from `project.yml`, so there is nothing to merge-conflict.

## Building

On a Mac with Xcode 26 and XcodeGen (`brew install xcodegen`):

```
cd ios && xcodegen generate && open Khotwa.xcodeproj
```

Run on a simulator or an iPhone (Xcode 26 is what App Store Connect accepts). To point the app at another site (a staging copy), change `KHOTWA_HOST` in `ios/project.yml`.

GitHub (`.github/workflows/ios.yml`, macOS runner) generates the project, builds the app and runs the unit tests on a simulator for every change under `ios/`.
This is what proves the Swift compiles; no Swift compiler exists on the machine that wrote it.

## Sending a build to TestFlight (no Mac needed)

GitHub's macOS machine builds the app with **Xcode 26** (App Store Connect has only taken builds from Xcode 26 / the iOS 26 SDK since 28 April 2026), signs it with
Apple's *cloud signing* and uploads it. The workflow is `.github/workflows/ios-testflight.yml`; it runs **only by hand** and **only from `main`**, never for a pull
request or a push. The pull-request build (`ios.yml`) uses the same Xcode 26, so a change that breaks the App Store build is caught before it is merged.

**One-time setup (needs the Apple Developer Program, about $99 a year):**

1. **Register the bundle id.** developer.apple.com > Account > Certificates, Identifiers & Profiles > Identifiers > + > App IDs > App. Explicit bundle id
   `com.riadah.khotwa` (`PRODUCT_BUNDLE_IDENTIFIER` in `ios/project.yml`; it cannot change after the first release), no capabilities needed.
2. **Create the app record.** appstoreconnect.apple.com > Apps > + > New App: iOS, primary language Arabic, a name, that bundle id, any SKU.
3. **Create an API key.** App Store Connect > Users and Access > Integrations > App Store Connect API > Team Keys > +. Access: **App Manager** (if a run reports
   «Cloud signing permission error», make the key **Admin**). Download the `.p8` file (Apple shows it once). Note the **Key ID** and the **Issuer ID** at the top of that page.
   Your **Team ID** is under developer.apple.com > Account > Membership details (10 letters and digits).
4. **Add four repository secrets** (GitHub > the repository > Settings > Secrets and variables > Actions > New repository secret):

   | Secret | Value |
   |---|---|
   | `APP_STORE_CONNECT_KEY_ID` | the Key ID |
   | `APP_STORE_CONNECT_ISSUER_ID` | the Issuer ID |
   | `APP_STORE_CONNECT_KEY` | the whole text of the `.p8` file (from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----`). It also works with the line breaks turned into spaces, in base64, or with only the long text between the two lines. A Key ID, an Issuer ID or the file name is not the key (the run says so and shows only lengths) |
   | `APPLE_TEAM_ID` | the Team ID |

**Every build:** GitHub > Actions > **iOS TestFlight** > Run workflow > branch `main`. The build number is the run number (or type one; Apple refuses a number it has
already seen for the same version). About 15 to 25 minutes later the build is at Apple, which processes it for 10 to 30 minutes and emails you. Then App Store Connect >
your app > TestFlight: add testers under **Internal Testing** (people added under Users and Access, no review) or **External Testing** (by e-mail or a public link; the
first build goes through Beta App Review, usually about a day; fill in Test Information with **a demo account**, because the app needs a sign-in).
To raise the version people see, change `MARKETING_VERSION` in `ios/project.yml` in a pull request.

**If a run fails**, the last step lists the errors:

| Message | Meaning |
|---|---|
| `Cloud signing permission error` | the key's role is too low: make it **Admin** |
| `No profiles for 'com.riadah.khotwa' were found` | the bundle id of step 1 is missing, or the key cannot create profiles |
| App not found / `Invalid Pre-Release Train` | the app record of step 2 is missing, or the bundle id differs |
| `bundle version must be higher` | give a higher build number when you run it |
| `Missing repository secrets` | step 4 |
| `APP_STORE_CONNECT_KEY is not an App Store Connect .p8 key` | the secret holds something else (a Key ID, the file name, or a cut-off copy): replace it with the whole text of the `.p8` file; the log shows how long it is (a real key is about 250 to 260 characters) |
| `The job was not acquired by Runner of type hosted` | GitHub had no free Mac for 15 minutes (nothing ran, nothing is lost): run the workflow again |

**About the key.** It is stored as a GitHub secret, written to a temporary file only inside that run, removed at its end (even on failure), never printed and never saved as an
artifact; no other workflow can read it, and a pull request cannot start this one. To cut access, revoke the key in App Store Connect (Users and Access > Integrations).

**App Store review (later, not needed for TestFlight)** also needs a privacy-policy address (`https://khotwa-ksa.com/privacy`, with the terms at `/terms`; both are public pages written in `lib/legal-pages.ts` and linked from the sign-in screen and «My account»), the data-use answers (name, e-mail, mobile number and the school's records,
linked to the person, no tracking; they match `ios/Khotwa/PrivacyInfo.xcprivacy`), iPad screenshots (the app also runs on iPad) and a demo account per role. This app has its own screens,
which is what Apple's guideline 4.2 (minimum functionality) asks for, unlike a framed website. Khutwa has no public sign-up, so it is published to registered
schools only (Unlisted App Distribution or Custom Apps): see [MOBILE-APP.md](MOBILE-APP.md), «Store distribution: registered schools only», for the
options and the review notes with a demo school. The listing text, the privacy label answers and the review notes are drafted in [STORE-LISTING.md](STORE-LISTING.md).

**A parent on a temporary password.** When the school creates a parent's account or resets its password, the parent must choose a new one first
(`lib/parent-password.ts`). The sign-in and `/api/app/me` answers then carry `"mustChangePassword": true`, and the app opens the password change
(`ParentPasswordFirst`) instead of the home; every parent API but `POST /api/parent/password` answers 403 with the code `password_change_required` until then.

## Not in this version

* Face ID unlock, offline cache. (Push notifications for parents are built: `docs/PUSH-NOTIFICATIONS.md`; they start working once the owner adds the Apple key to the server.)
* Cafeteria staff: the detailed reports; creating cafeterias, their bank account, administrators, subscription payments and a cafeteria's map location stay on the website. Student Affairs: printing the group's entry permits, closing a trip, and the other school-work screens (in the app: cases, attendance, today's desk and the harvest, school visitors, parents' approval of activities, students by kind of case, repeated-absence follow-up, leave requests, notices to parents, the group message, group case entry, trip and activity consents, admissions and transfers, the student directory (add, edit, archive, restore) and the attendance reports with their comparisons, Excel files and school calendar); manager reports and exports. (The parent's app is complete; the cafeteria till, transfers, menu and sales are in.) The desk does not read the website's desk closures (only restoring a backup ever writes them), so a task closed that way still shows in the app.
* The Student Affairs screens read the website's whole `/api/data` bundle (the same one the website loads), which is large for a big school; a lighter endpoint is the natural next step.
* Android: the native twin of this app is in `android/` ([ANDROID-APP.md](ANDROID-APP.md)).
* The app has not been run on a device by its author: it compiles and passes its tests on GitHub's macOS runner, and the first TestFlight build is the real check of layout and Arabic wording.

## School data window

The Student Affairs screens read `GET /api/data?days=21`, not the whole school: see `docs/DATA-WINDOW.md`. A student's attendance tiles show the server's totals; the list shows the recent days.
