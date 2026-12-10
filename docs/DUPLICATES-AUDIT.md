# Duplicate code and duplicate features: audit (2026-12-10)

This is the list the owner asked for («list all duplicate functions and what does the same job, so we can remove them»). Every item has
an ID; reply with the IDs to remove and each group becomes its own small pull request.

**Status (2026-12-10):** group **A (A1–A9) was removed** (H-5, PR #54), group **D was moved to `docs/archive/`** (H-6) and group **B was merged where the copies were provably the same** (H-7; the table «What H-7 did» after B lists each item: done, partly done, or left and why). In group C, **C11 was removed** (H-8) and **C1 merged** (H-9); the rest of C needs the owner's choice, with a recommendation for each in «What H-8 did with group C».

## How it was measured (so the numbers can be repeated)

* **Functions:** every function in `app/`, `lib/`, `components/`, `hooks/`, `build/` (2,221 of them) was parsed with the TypeScript
  compiler, its tokens normalised, and compared three ways: *identical text*, *same shape with other names or values*, and *≥ 60 %
  shared token shingles* (near copies). Same names in several files were listed too.
* **Files:** identical files by hash, same-named files by similarity.
* **Dead code:** an import graph from every entry point (`page`, `layout`, `route`, the worker) marks modules nothing reaches; routes are
  matched against every `fetch`/`requestApi` call in the app, the mobile folder and the public folder.
* **Not found by a tool** (read by hand): screens that overlap in purpose. Those are *decisions*, not facts, and are in part C.

Confidence: **A** = nothing imports or calls it (a tool proved it); **B** = the same code is written several times (merge, behaviour unchanged);
**C** = two things do one job; it is a choice which to keep.

---

## A. Safe to delete: nothing uses it (about 7,900 lines): **REMOVED on 2026-12-10 (H-5)**

What the removal changed besides the files themselves (all of it follows from the deleted files):

* **Tests that named a removed file or route** were updated, none was weakened: `test-role-matrix` (4 routes less in the access policy),
  `test-cross-school-routes` (one data route less), `test-action-menu` (one screen less in the list), `test-tenancy-source-scan`
  (the reviewed exception for `lib/core.ts` is gone, as its own message asked), `test-identity-removal` (the three retired identity
  endpoints are now checked as *gone* instead of as «410»; the gateway answers 404), `test-localization` (the English check of the
  removed «activities» screen; the test was already on the known-failing list, its note now says line 67 instead of 73).
* **`scripts/ratchet-baseline.json`**: the entries of the deleted files were removed.
* **`eslint.config.mjs`**: the block that relaxed the rules for the vendored kit was removed. `components.json` (the kit's CLI settings) was removed too.
* **`package.json` and `pnpm-lock.yaml`**: the 14 listed dependencies plus five more that nothing imports (`@shadcn/react`, `next-themes`,
  `@hookform/resolvers`, `date-fns`, `tw-animate-css`) left; the lockfile change is deletion only (2,347 lines out, none in).
* **Left on purpose** (not part of A):
  * the `.evaluation-*` rules in `app/globals.css` and the `.activity-report-*` / `.activity-print-*` rules in `app/school-work.css`: they
    style the removed screens, but they sit inside very long minified lines, so they are better removed in a separate CSS clean-up
    (`.activity-editor-fields` next to them is still used by three other screens);
  * the database rows the evaluation screen stored under the key `student_affairs_evaluation_v1` (a code clean-up never deletes data);
  * the historical lists at the repository root (`ORIGINAL-SOURCE-MANIFEST.json`, `*CHANGED-FILES.txt`): they are group D.

| ID | What | Why it is a duplicate / dead | Lines | Needs |
|---|---|---|---|---|
| A1 | `lib/core.ts` | Older copy of `lib/fushati/core.ts` (same 17 functions: `keyDate`, `moneyMinor`, `hmac`, `readQrToken`, …). Nothing imports it; the cafeteria code imports the `fushati/` one. | 100 | nothing |
| A2 | `lib/categories.ts` | Byte-for-byte the same as `lib/fushati/categories.ts`. Nothing imports it. | 9 | nothing |
| A3 | `lib/identifiers.ts` | Same as `lib/fushati/identifiers.ts` (`normalizeAgentIdentifier`). Nothing imports it. | 10 | nothing |
| A4 | `lib/invitations.ts` | Byte-for-byte the same as `lib/fushati/invitations.ts`. Nothing imports it. | 36 | nothing |
| A5 | `app/activity-center.tsx`, `app/activity-report.tsx` | An older «activities» screen. The menu entries «موافقات أولياء الأمور» and «موافقات الرحلات والأنشطة» both render `trip-consents.tsx`; `activity-center` is never opened and `activity-report` is only used by it. | 30 | nothing |
| A6 | `app/student-evaluation.tsx` (+ route `app/api/student-evaluation`) | A screen with no menu entry and no import; the route is called only by that screen. | 71 + 85 | update `test-role-matrix` and `test-cross-school-routes` (they list the route) |
| A7 | `components/connector-error.tsx`, `lib/connectors.ts` | Leftovers of the original template; nothing imports them. | 51 | nothing |
| A8 | **The whole shadcn kit `components/ui/*` (61 files)**, `lib/utils.ts`, `hooks/use-mobile.ts`, `vendor/shadcn-tailwind-*` | The app uses its own `app/ui/*`. The kit is reachable only from `components/connector-error.tsx` (A7). 364 KB on disk. Also lets 14 dependencies leave `package.json` (`@base-ui/react`, `radix-ui`, `cmdk`, `vaul`, `embla-carousel-react`, `input-otp`, `react-day-picker`, `react-hook-form`, `react-resizable-panels`, `recharts`, `sonner`, `class-variance-authority`, `clsx`, `tailwind-merge`) after a lockfile refresh. | 7,395 | A7 first; one install to refresh the lockfile |
| A9 | `app/api/identity-import`, `app/api/identity-reviews`, `app/api/student-identities` | Three identical 4-line routes that only answer «410 — retired». One catch-all (or nothing) is enough. | 12 | confirm no old bookmark/automation calls them (answer would become 404) |

## B. The same code written several times (merge into one shared helper; behaviour unchanged)

| ID | Same job | Copies (where) | One home |
|---|---|---|---|
| B1 | **Today / date helpers**: `today()` ×10, `day()` ×5, `stamp()` ×12, `addDays` ×4, `isRealDay` ×3 (+`isIsoDay`), `riyadhDay` / `riyadhSchoolToday`, `saudiTime` ×2, `localNow` / `datetimeLocal` | `attendance-panel`, `barcode-tools`, `honor-panel`, `repeated-cases-panel`, `student-medals`, `student-transfer`, `trip-consents`, `dashboard`, `batch-late`, `harvest-panel`, `messages-panel`, `message-print-preview`, `leave-requests-panel`, `parent/leave-request`, `lib/attendance-stats`, `lib/home-insights`, `lib/leave-requests`, `lib/fushati/subscription`, `lib/harvest`, `lib/work-desk`, `lib/improvement`, `app/fushati/*-ui` | `lib/dates.ts` |
| B2 | **Arabic text normalisation**: `normalize` ×6, `normal` ×2 (alef/yeh/diacritics) | `dashboard`, `honor-panel`, `improvement-panel`, `attendance-panel`, `lib/care-report`, `lib/repeated-cases`, `lib/student-file-cards`, `lib/table-file` | the existing `normText` in `lib/student-import.ts` |
| B3 | **CSV and download**: `csvCell` ×4, `csv` / `cell` / `downloadCsv` / `exportCsv` ×6, `download` / `saveFile` ×4 | `absence-student-report`, `manager-logic`, `lib/fushati/reports`, `lib/table-file`, `attendance-panel`, `honor-panel`, `repeated-cases-panel`, `visitors-panel`, `dashboard`, `absence-officer`, `attendance-report-panel`, `student-transfer` | `lib/table-file.ts` + one `downloadFile` |
| B4 | **HTML escaping**: `escapeAuthHtml`, `safeHtml`, `escapeHtml` (identical) and `escape` ×3 | `lib/auth-pages`, `lib/deputy-invites`, `lib/standalone-auth`, `activity-report`, `care-report`, `repeated-notification` | one `escapeHtml` |
| B5 | **API answer helpers**: `json` ×36 (3 variants), `fail` ×10, `refuse` ×4, `staff` ×2, `current` ×5, `err` ×2, `retired` ×3 | almost every `app/api/*/route.ts` | `lib/api-response.ts` |
| B6 | **Encoding and constant-time compare**: `b64` ×4, `hex` ×5, `hmac`, `equal` / `equalSecret` ×2, `encoded` / `decoded` | `lib/account-security`, `lib/standalone-auth`, `lib/hostinger-smtp`, `lib/password-reset`, `lib/account-profile`, `lib/deputy-invites`, `app/api/backup`, `app/api/recovery-export` | `lib/crypto-utils.ts` |
| B7 | **Money**: `money` ×5, `sar` ×2, `formatMoney`, `moneySar` | `app/fushati/*`, `manager-logic`, `parent/*`, `admin/fushati-cleanup` | one `formatMoney` |
| B8 | **Cleaning free text**: `cleanLeaveText` ≈ `cleanText` (76 % same) | `lib/leave-requests`, `lib/notifications` | one `cleanText` |
| B9 | **Cafeteria report helpers in the screen and in the lib**: `num`, `isRealDay`, `rangeProblem`, `t` | `app/fushati/report-ui.ts` and `lib/fushati/reports.ts` (also `saudiTime` in `stock-ui.ts`) | keep the `lib/` one |
| B10 | **Menu pop-up behaviour** (close on outside press, on scroll, trigger keys, placement): `outside`, `away`, `onTriggerKey`, `put` | `app/ui/action-menu.tsx` and `app/ui/choice-menu.tsx` (`onKey` key handlers in `tour`, `kx` and `alert-bell` look alike too; not compared line by line) | a `usePopupMenu` hook |
| B11 | **Admin clean-up screens**: `apply`, `isOn`, `togglePage` (identical bodies); `search`, `remove` (same job) | `admin/student-cleanup.tsx` and `admin/fushati-cleanup.tsx` (+ `lib/student-cleanup`, `lib/fushati-cleanup`) | one selectable-table component |
| B12 | **Message composers**: `withdraw` (90 tokens) and `toggle` identical | `inbox/announcement-composer.tsx` and `inbox/student-composer.tsx` | one composer hook |
| B13 | **Small fetch wrappers**: `post` ×8, `send` ×14, `save` ×16, `reload` ×4, `changeLanguage` ×4, `startTour` ×2 | many screens, although `lib/client-api.ts` (`requestApi`) already exists | use `requestApi` |
| B14 | **Route pairs that are 70–80 % the same file** | `api/messages` ≈ `api/visitors` (83 %), `api/school-work` ≈ `api/student-care` (80 %), `api/platform-papers` ≈ `api/compatibility` (69 %) | a shared handler factory |
| B15 | Chart helper `y()` three times in one file | `app/attendance-report-charts.tsx` | one function |
| B16 | Test helpers `ok` / `eq` re-defined in at least 6 of the 108 test files | `scripts/test-*.mjs` | `scripts/support/assert.mjs` |

### What H-7 did with group B (2026-12-10)

Rule used: **merge only copies that are identical or provably give the same result**, one commit per item, and for each one a test that runs the
old code against the new on thousands of inputs (the old copies are written out in the test). Where the copies only look alike, they were left.
Behaviour is unchanged except the one line noted under B3.

| ID | Result | One home | Left on purpose, and why |
|---|---|---|---|
| B1 | **done (the identical ones)** | `lib/dates.ts` (`riyadhToday`, `riyadhDayOf`, `riyadhDateTimeLocal`, `formatDateTime`, `formatDateTimeShort`, `addDays`; `riyadhDay` stays in `lib/period-reports.ts` and is re-exported) | the stamp that prints only the date (repeated cases), the 24-hour stamp of `lib/message-pdf`, the two `toLocaleString` copies in the leave screens (they do not throw on a bad date), and everything in files that tests load on their own without `require` (`app/fushati/report-ui.ts`, `stock-ui.ts`, `lib/leave-requests.ts`, `lib/school-work.ts`) |
| B2 | **done** | `lib/arabic-text.ts` (`foldArabic`, `searchKey`) | **Correction:** `normText` in `lib/student-import.ts` is *not* the same function (it also does NFKC, digits and control characters), so it was not used. The stricter normalisers (`careName`, `normalizeServiceSearch`, the one in `care-report` and `table-file`) differ on purpose |
| B3 | **done (the identical ones)** | `lib/download.ts` (`downloadBlob`, `downloadText`, `csvQuote`) | `csvCell` of `table-file` (turns CRLF into LF), `csvCell` of `manager-logic` (numbers stay bare) and the writer in `lib/fushati/reports` differ. **One visible change:** two screens (absence officer, manager CSV) used to release the file URL at once, now after 10 seconds like the others |
| B4 | **done** | `lib/html-escape.ts` | **Correction:** the three `escape` functions in `care-report`, `repeated-notification` and `activity-report` are Escape-key handlers, not HTML escaping. `lib/table-file` escapes without the apostrophe, so it stays |
| B5 | **done for `json` (35 routes), `fail` (6 routes) and `refuse` (4 routes)** | `lib/api-response.ts` (`jsonPrivate`, `jsonNoStore`, `jsonNoSniff`, `errorResponder`, `problemResponder`) | the headers of the three kinds stay exactly as each route had them (they were *not* unified, that would change responses). Not merged: `staff` (two one-line copies), `current` (cafeteria routes, they use each route's own sign-in), `err`, `retired`, and the cafeteria routes' own `response`/`fail` |
| B6 | **done** | `lib/crypto-utils.ts` (`hex`, `base64Url`, `fromBase64Url`, `equalSecret`) | `b64` in `lib/hostinger-smtp` is plain chunked base64, not base64url |
| B7 | **left** | – | only two of the five `money` functions are identical (`stock-ui`, `manager-logic`); the others print other formats (with a SAR suffix) or differ on empty and negative input. `stock-ui.ts` and `report-ui.ts` must stay import-free because `test-cafeteria-ui` loads them without `require` |
| B8 | **done** | `lib/plain-text.ts` (`cleanPlainText`; `cleanText` and `cleanLeaveText` are the same function now) | `cleanText` of `lib/app-report.ts` also strips web addresses, so it is different |
| B9 | **left** | – | `app/fushati/report-ui.ts` is import-free for its test and must not import the server-only `lib/fushati/reports.ts`; the shared part (`num`, `isRealDay`) would need a new pure module and a change to that test's loader, for four one-line functions |
| B10 | **left** | – | `outside`, `away`, `onTriggerKey`, `put` close over refs and state of two menus; a hook means changing both menus, and `test-choice-menu` reads the source of `choice-menu.tsx` for exact patterns. Needs a look in a browser first |
| B11 | **partly done** | `lib/id-selection.ts` (`isSelected`, `flipId`, `withIds`) used by both clean-up screens (and the file-cards picker) | the two tables themselves (`search`, `remove`, the layout) are not merged: no test covers the screens and they delete data |
| B12 | **done for the two identical functions** | `app/inbox/use-sent-actions.ts` (`withdraw`, `toggle` and the open row) | the rest of the two composers differs (fields, labels, the parent list) |
| B13 | **left** | – | none of the wrappers is the same as another: different URLs, busy flags and error texts, and `requestApi` adds a timeout, an offline message and a retry that the plain `fetch` ones do not have, so replacing them changes what the user sees on a slow connection |
| B14 | **left** | – | the route pairs share a shape but differ in tables, permissions and tenancy checks; a handler factory for security-sensitive routes should be its own change with its own tests |
| B15 | **done** | `lib/chart-scale.ts` (`scaleY`; used by the three charts and the home page) | – |
| B16 | **done** | `scripts/support/checks.mjs` (`assertions`, `runner`); 29 test scripts use it (18 had their own copy before) and a test fails if a script defines one again | – |

**A finding while merging B1 (not changed):** `app/manager/school-manager-dashboard.tsx` takes «today» from the UTC date, while every other
screen uses the Riyadh date; between 00:00 and 03:00 in Riyadh the manager's dashboard may show yesterday. It is a one-line fix with `riyadhToday()` from
`lib/dates.ts`, left for the owner to decide because it changes what the manager sees. **Fixed in H-9** (the dashboard and its default 30-day range now start on the Riyadh day).

## C. Two things do one job (your decision which to keep)

| ID | Overlap | Evidence | Suggestion |
|---|---|---|---|
| C1 | **«موافقات أولياء الأمور» (`activities`) and «موافقات الرحلات والأنشطة» (`trip-consents`)** — **MERGED in H-9** | both entries rendered the same `TripConsents` component | one entry named «موافقات الرحلات والأنشطة» (`activities`); `#trip-consents` links, saved favourites and the old search words still lead to it |
| C2 | **«البحث عن طالب» (`search`) and «دليل الطلاب» (`students`)** | one table component, two names (H-3 made the search start empty; the directory lists everyone) | keep both on purpose, or merge the directory into the search with a «list everyone» button |
| C3 | **«متكررو الغياب» (`repeated-absence`) and «متكررو الحالات» (`repeated`)** | two repeat lists with their own libs (`repeated-absence`, `repeated-cases`, `repeated-notification`) | one page with a switch |
| C4 | **Attendance and absence reports in three places**: «التقارير» (sections attendance / absence / absence-students / leave / visitors / messages), «تقارير الحضور والغياب» (period reports) and the lists inside the attendance page | same counts, three screens | keep «تقارير الحضور والغياب» for attendance and leave only the case, visitor and message sections in «التقارير» |
| C5 | **Several ways to write to parents**: «رسائل أولياء الأمور», «رسالة جماعية», «إشعارات أولياء الأمور» (and the inbox composers) | each has its own composer and history (not compared line by line; check before merging) | one «التواصل» screen with a recipient picker |
| C6 | **Three lists of cases**: «حالات اليوم», «متابعة الطلاب», «سجل الوقائع» (+ the home page's recent cases) | same `Case` rows with different filters | one list with filter chips (the redesign in this change already prepares one card) |
| C7 | **Two printable student products**: «ملصقات ملفات الطلاب» (`file-cards`) and «بطاقات الباركود» (`barcodes`) | both print one card per student from the same table | one «طباعة» screen with two templates |
| C8 | **Ranking pages**: «مرشحو التكريم», «بطل التحسّن», medals | all rank students by a score | one page with a switch |
| C9 | **Five student-import paths**: the agent's «استيراد وتصدير», `/api/student-import`, `/api/initial-import` (one-time token), `/api/student-care/import`, `emergency-import` | different callers, overlapping parsing | keep `student-import`, retire the rest after checking nothing external calls them |
| C10 | **Routes no screen calls** (only an external caller could): `/api/initial-import`, `/api/parents/service`, `/api/recovery-export`, `/api/student-care/import`, `/api/visitors` (legacy proxy to the outside visitor service; three tests still assert it exists) | no `fetch` anywhere | ask whether any outside tool uses them; if not, delete them with their tests |
| C11 | **Day start / day close**: `lib/desk-close.ts`, `app/day-close-report.tsx`, `/api/desk-close`, the old modes of `work-desk.tsx` — **REMOVED in H-8** | the menu entries were removed in PR #40 and `work-desk.tsx` was only ever opened in its plain mode (`mode="desk"`), so the «start»/«end» screens and the bulk-close button were unreachable | done: see below |
| C12 | **Two language controls in the top bar** | the switch and the language row in the new user menu (H-3) | intentional (the menu is the only control on a phone); drop the row if you prefer |
| C13 | **«نبض اليوم» strip, home alerts, the bell and the notifications page** | same alert list, one hook (`useDayView`), so the numbers always match | keep (by design) |

### What H-8 did with group C (2026-12-10)

**C11 removed.** Files: `lib/desk-close.ts`, `lib/day-summary.ts`, `app/day-close-report.tsx`, `app/api/desk-close/route.ts` and their two tests; the `start`/`end` modes, the bulk-close button and its dialog in `app/work-desk.tsx` (the work desk no longer takes `mode`, `settings` or `readOnly`, and no longer loads the school-work list it only needed for bulk close). Nothing a user could reach was removed: the desk was only opened in its plain mode, and old saved links `#day-start` / `#day-end` still open it. The two family checks that lived in `test-day-summary` moved to `test-student-family`. **Kept:** the `desk_closures` table and its migration (a code clean-up never deletes data), the `.day-close-*` CSS in `app/globals.css` (very long minified lines, separate CSS clean-up), and the deny rule for `/api/desk-close` in `lib/standalone-auth.ts` (harmless for a route that no longer exists).

**The rest of C is the owner's choice** (each is a product decision, not a copy): this is what the code shows and what is recommended.

| ID | Recommendation | Size | What the owner decides |
|---|---|---|---|
| C1 | **Done in H-9:** «موافقات الرحلات والأنشطة» is the one name; the old id stays only as a saved link (`#trip-consents`), a saved favourite and search words | – | – |
| C2 | Keep both: the search page is for finding a student and starting an action, the directory for managing (import, export, add, edit, archive). **Both start empty since H-10** (the owner chose that) | none | – |
| C3 | One page «متكررو الحالات» with a switch for absence; the three libs are not compared line by line, so keep them until that is done | medium | whether the absence list may lose its own menu entry |
| C4 | Keep «التقارير» as the home of every report and turn the other two entries into links to its sections | large | which entries to drop |
| C5 | One «التواصل» area with tabs (parents' messages, group message, notices); the composers stay separate components | large | the tab order and names |
| C6 | One list of cases with filter chips; H-4 already made one card for all three | medium | which of the three names survives |
| C7 | One «طباعة» screen with two templates (file cards, barcodes) | medium | – |
| C8 | One ranking page with a switch (honour candidates, improvement, medals) | small–medium | – |
| C9 | Keep `/api/student-import`; retire `emergency-import` and `/api/initial-import` once nothing outside calls them | medium | confirm no outside caller |
| C10 | Keep `recovery-export`, `parents/service` and `student-care/import` (they use their own keys); decide about the legacy `/api/visitors` proxy (three tests assert it) | small | whether the outside visitor service still uses it |
| C12 | Keep: the menu row is the only language control on a phone | none | – |
| C13 | Keep: one hook feeds all four places so their numbers always match | none | – |

## D. Files at the repository root (not code): **MOVED to `docs/archive/` on 2026-12-10 (H-6)**

Moved with `git mv` (content unchanged, history kept; index in `docs/archive/README.md`). Two corrections to the list below, found while checking who reads the files:
**`VPS-COOLIFY.md` stays at the root**: it is the live «getting started» guide (`README.md` links to it and the admin-login error message in
`lib/standalone-auth.ts` names it), so it was wrongly listed in D5. `README.txt` was renamed `ADMIN-LOGIN-ORIGIN-NULL-FIX-20261122.txt` on the way.
Links in `docs/SECURITY-SECRETS.md` and `VPS-COOLIFY.md` now point to the new paths. The root now holds only `README.md` and `VPS-COOLIFY.md` as documents.

Nothing in the Dockerfile, `package.json` or the scripts reads them (the Docker image copies the whole folder, so they only add size); Git already keeps the history.

| ID | Files | Overlap |
|---|---|---|
| D1 | `README.txt` (it is really the note of the 2026-11-22 admin-login fix, not a readme; `README.md` is the real one) | misnamed |
| D2 | `HOTFIX-INSTRUCTIONS.md` and `HOTFIX-README.txt` | two hotfix notes |
| D3 | `FUSHATI-CHANGED-FILES.txt`, `KHOTWA-EMAIL-INVITATIONS-CHANGED-FILES.txt`, `KHOTWA-FUSHATI-CHANGED-FILES-20261123.txt`, `KHOTWA-HOSTINGER-CHANGED-FILES.txt`, `KHOTWA-MULTISCHOOL-CHANGED-FILES.txt`, `REPLACEMENT-FILES.txt` | file lists of old releases |
| D4 | `ORIGINAL-SOURCE-MANIFEST.json` (40 KB) | a hash list of the first import; only describes itself |
| D5 | `README-AUDIT-20261118.md`, `README-OPTIMIZED-COOLIFY.md`, `README-SITES-ORIGINAL.md`, `COOLIFY-DEPLOYMENT-FIX-20261119.md`, `COOLIFY-RESTART-DIAGNOSIS-20261123.md` (and `VPS-COOLIFY.md`, which was kept: see above) | overlapping deployment notes; `docs/` is the home for current ones |
| D6 | `FUSHATI-RELEASE-20261123.md` and the `KHOTWA-*.md` release and fix notes (about 10 files; some also overlap D5) | release notes of Nov 2026 |

Suggestion: move D1–D6 to `docs/archive/` (one move, no loss) and keep one `README.md`.

## Suggested order (smallest risk first)

1. **A1–A4, A5, A7** (no behaviour can change: nothing reaches them) → then **A8** (the kit and 14 dependencies).
2. **A6, A9, D1–D6**.
3. ~~**B1, B2, B4, B6** (pure helpers, easy to test), then **B3, B5, B7–B9**.~~ Done in H-7 where the copies were the same (see above).
4. **B10, B13, B14** (touch screens or security-sensitive routes; each needs its own check) are still open; B7 and B9 only if a test loader is changed too.
5. **C2–C10** one at a time, after the owner chooses (C1 and C11 are done).

## Assumptions

* «Duplicate functions» was read as: the same code written more than once (B), code that is a copy or is never used (A), and features that
  do the same job (C). Short generic names (`json`, `save`) were counted only when the bodies match.
* Unreachable means *not imported from any entry in this repository*. Something called only from outside (a cron, the mobile app, curl) shows
  up as C10, not A.
* Line counts are lines of source, not of the screen. The scan scripts were run from a scratch folder and are not part of the repository.
