# School bus («النقل المدرسي»)

Each school has delivery buses. A child shows a QR card (or a camera/reader fixed in the bus reads it), the system keeps **who got on, where and when**, and
the parent gets a notice with the time. Its second purpose is to **protect the driver and the school**: a trip cannot be closed while a child may still be on
the bus, and every row of evidence is kept as it happened, so «was he on the bus?» has a record to answer it. The design follows the practice of school-transport
systems in general: a head-count at each stop, a **walk-through of the bus at the end of the trip** (the sticker the driver must scan at the back), an alert when
a child is unaccounted for, and a log nobody can quietly edit.

Rules (pure, tested): `lib/bus-rules.ts`. Signed codes: `lib/bus-card.ts`. Trip logic: `lib/bus-trips.ts`. Setup: `lib/bus-setup.ts`. Parent notices:
`lib/bus-notify.ts`. Accounts: `lib/bus-staff.ts`, `lib/bus-account.ts`. School side: `lib/bus-school.ts`. Shared HTTP helpers: `lib/bus-http.ts`.
Routes: `app/api/bus` (bus staff), `app/api/bus-device` (readers), `app/api/bus-staff` and `app/api/bus-school` (Student Affairs), `app/api/parent/bus`
(parents), `app/api/manager/bus` (school manager, read only), `app/api/admin/bus-tracking` (system administrator). Migrations: `drizzle/0053_school_bus.sql`, `drizzle/0054_login_stamps_bus_staff.sql`, `drizzle/0055_school_bus_live.sql`, `drizzle/0056_bus_staff_id_login.sql`, `drizzle/0057_bus_tracking_safety.sql`, `drizzle/0058_bus_operations.sql`.
Website screens: `app/bus/` (home `/bus` for the operator, driver and escort: `operator*.tsx`, `crew-home.tsx`, `trip-panel.tsx`, `bus-scanner.tsx`, `print-sheet.tsx`),
`app/bus/bus-tracker.ts`, `bus-map.tsx`, `absence-list.tsx` (live position, the map, absences), `app/bus/tracking-*.tsx` (tracking and safe driving, below),
`app/bus-board-panel.tsx` (Student Affairs, «النقل المدرسي»), `app/parent/child-bus.tsx`, `bus-live-card.tsx`, `bus-home-card.tsx` (parent, «الحافلة»). Pure helpers for the screens (labels, head-counts,
the offline queue): `lib/bus-client.ts`; for places and positions: `lib/bus-places.ts`.
Tracking and safe driving: `lib/bus-safety.ts` (pure analysis), `lib/bus-tracking.ts` (database).
The fleet, its papers and the route of the day: `lib/bus-fleet.ts` (the lists, the papers' rules, pure), `lib/bus-documents.ts` (papers and their files), `lib/bus-company.ts` (the fee and the school's place), `lib/bus-planner.ts` (the order of the stops, pure), `lib/bus-plan.ts` (a day's plan from the riders, the parents' places and the absences), `lib/bus-absence.ts`, `app/bus-who.ts` (who is asking), `app/api/bus/documents/route.ts`; screens `app/bus/fleet-fields.tsx`, `operator-papers.tsx`, `operator-company.tsx`, `route-plan.tsx`.
Tests: `scripts/test-bus-rules.mjs`, `scripts/test-bus-places.mjs`, `scripts/test-bus-routes.mjs`, `scripts/test-bus-client.mjs`, `scripts/test-bus-safety.mjs`, `scripts/test-bus-tracking.mjs`, `scripts/test-bus-planner.mjs`, `scripts/test-bus-operations.mjs`, `scripts/test-bus-screens.mjs`, plus the role matrix, the read-only check and the tenancy scan.

## The screens

Both the website (`app/bus/`) and the iPhone app (`ios/Khotwa/Features/Bus/`) carry them; the lists below say what each has.

* **Owner and operations manager** (`/bus`): today's trips and alerts, with a warning when papers are expired, end within 30 days or were never uploaded; buses (make, type and seats from lists, plate, crew, the rear sticker, readers with the key shown once); routes (an **automatic** route needs only the children's names; a hand-made one with ordered stops stays); **papers** («المستندات»); cards to print (a route, one child, a replacement); the team (create a driver or escort with a national ID / residence number, give a new password, switch off); **company** («الشركة»: the monthly fee, the school's place, and, for the owner, the operations manager).
* **Driver / escort**: a «الرحلات» tab and a **«المسار» tab** (the day's route on a map with the stops numbered, who is picked up at each, and links that open the phone's own maps for the road), the day's routes, **start**, a stop list with the next stop, **arrive** (the stop's place is taken once from the phone), the phone's position sent while the trip is open (website: keep the page open),
  scan a card with the camera or type the code, **add by hand** (with a reason, same parent notice), find a child by name only inside the open trip,
  the log with «take back», and the **close card** that lists what is missing (rear-of-bus sticker, head-count, children not accounted for).
* **Offline**: scans are kept on the phone (150 at most, 24 hours) and sent when the connection is back, with their own time; hand entries need a connection.
* **Transport manager, Student Affairs, school manager, system administrator**: tracking and safe driving (the section below): now, history with replay, and the drivers. The operator and the drivers also see the children who will not ride today / the next school day.
* **Student Affairs**: the day's trips, alerts (resolve with a note), one trip's evidence, one child's record, and the bus accounts.
* **Parent**: today's state of the child on the bus, the day's lines, the assignment, the child's card QR, where the bus is now (while the child waits for it or is on it), and the child's pick-up place on the map (with consent).
**On the iPhone** (`BusStaffHome`): the driver and the escort have the day's routes, start, the trip screen (counts, due reminders, stops with «we arrived», the camera that
stays open from card to card, the sticker behind the bus, add by name, hand entry, «not riding», take back, the close card), and a route's stops and children (add a stop;
put a child on a stop by scanning his card). The operator has «Today» (every route with its trip, a running or closed trip to read) and «Alerts» (handle with a note).
Student Affairs has «School bus» under «More» (alerts, the day's trips, one trip read only, a child's history). A parent has «الحافلة» in the follow-up with the child's
card QR. A scan without a signal is kept on the phone (150, a day) and sent when there is one; the Swift logic is `Core/BusLogic.swift`, tested in `KhotwaTests/BusTests.swift`.

### Short lines, three dots, and a page for each bus and each driver

Every list in the school-transport screens is **one short line for each item** (its name, a line of details, a badge or two) with a **three-dot menu** (`app/ui/action-menu.tsx`); what edits, deletes or
changes an item is in the menu, never a row of buttons. The name opens the item's own page (`EditorView`, with Back and a «you have not saved» guard). The one place several things are decided at once keeps its form.

* **Buses** («الحافلات»): the line says the make and type, the plate, the seats and who crews it, with a papers badge when a paper is expired, ending soon or missing. The menu: open and edit, the papers, the crew,
  the sticker behind the bus, how the children are read (the driver's phone or fixed readers), **move to another school** (a company's school with another school the person reaches), delete (asks first). **Inside the bus's page** (`app/bus/bus-page.tsx`) are its details, its **papers** (the vehicle registration «استمارة السيارة (رخصة السير)»
  and the periodic inspection: upload or replace the file, change the day, delete), the **crew**, the **sticker** (show to print, renew) and **how the children are read** («قراءة الطلاب»: the driver's phone or
  fixed readers, and, for fixed readers, the readers: list, revoke, add; the key is shown once). One «Save» keeps the details, the way of reading and the crew together; the line says how the bus reads («القراءة: …»). Nothing of the bus is outside its page; only «a new bus» stays on top of the list. A company's school also has the part **«نقل إلى مدرسة أخرى»** at its end
  (`app/bus/move-school.tsx`).
* **Team** («الفريق»): the line says the role, the last four digits of the sign-in number and the buses he crews. The menu: open and edit, papers, his buses, a new password, **move to another school** (a driver of a company's school), switch off or on, delete (asks first).
  **Inside the driver's page** (`app/bus/staff-page.tsx`): his **name**, his **sign-in number** (a wrong one is changed here; every session ends and the password stays), whether the account is on, a **new password**, his
  **papers** (driving licence and residence permit: upload, replace, change the day, ask him to scan again, delete; a driver only), and the **buses he crews**. A person of a transport company who works here from
  his own school (a link) has a line but no menu and no page: he is managed from his own account («الشركة»).
* **Papers** («المستندات») is the overview: one line for each bus and driver with the state of each of its papers; the menu opens the bus's or the driver's page at its papers (`app/bus/subject-papers.tsx` is the one
  piece that shows, adds and changes a subject's papers).
* **Other lists** with several actions per line use the same menu: a route's stops (up, down, delete), the children on a route (take off), a child's card (print, replace), the operations manager (invite again, switch off), the
  company's people («شركتي»: open the schools and actions, new password or a new invitation, switch off), a child on the trip (directions, board or leave by hand, not riding today), Student Affairs' bus accounts,
  and the system administrator's companies.

The steps behind a driver's page are in `/api/bus` (`lib/bus-staff.ts`), all under the **`team`** switch of the company (`lib/bus-capabilities.ts`) and only for drivers and escorts, never the owner or the operations manager:
`rename-staff` (a new name), `set-staff-login` (a new sign-in number: ten digits, one account per number; the old number stops at once and its lock is lifted), `delete-staff` (the account, his place on every bus, his papers
and their files, and his links in the company's other schools; the trips and events he recorded stay as they were, as when the administrator deletes an account; without file storage an account that has papers is not deleted).
A linked person is refused with `linked`. Tests: `scripts/test-bus-staff-manage.mjs`, and `scripts/test-bus-screens.mjs` draws the lists and the pages.

## Who does what

| Who | Account | What they can do |
| --- | --- | --- |
| **Owner** («صاحب النقل المدرسي») | `bus_staff`, kind `owner`. **One active owner per school**, made by the system administrator. | Sets the **monthly fee per child**, puts the **operations manager** in charge (and switches him off), and does everything the operations manager does. Sees nothing of another school. |
| **Operations manager** («مدير العمليات», kind `operator`) | `bus_staff`, kind `operator`. **One active per school.** (The name «operator» stays in the code and the older sections below.) | Sets everything up: buses, crew, routes, stops, riders, printed cards, the sticker behind each bus, readers. Creates drivers and escorts. Can enter a child by hand, mark «not riding today» and take a wrong row back. **Cannot start, scan or close a trip.** |
| **Driver** («سائق الحافلة») | `bus_staff`, kind `driver` | Runs the trips of the buses he crews: start, press «arrived at the stop», scan cards with the phone camera, enter a child by hand when the card or camera fails (with a reason), scan the sticker at the back, close. Adds stops with their place and puts a child on a stop **only by scanning that child's card**. |
| **Escort** («مرافق الحافلة») | `bus_staff`, kind `escort` | The same as the driver for the bus he crews. |
| **Student Affairs / school administrator** | ordinary | Creates and switches off bus accounts, sees the day's trips and their counts, the alerts, one child's history, and settles an alert in his own words. Sees the tracking and the safe-driving scores of the school's buses (read only). |
| **School manager** («مدير المدرسة») | `manager` (read only) | A «النقل المدرسي» tab in the manager's report: the same tracking and scores for **his school's buses only**, nothing to change. |
| **System administrator** («مدير النظام») | main admin | The **«النقل المدرسي» tab** of the admin console (below): makes, lists, switches off and deletes the bus accounts of any school, and enters a school's transport as its manager. The **«مواقع المدارس» box** at the top of the same tab: every school with its place on the map, or none, and a search to set it (see «Where the school is»). The **«تتبع الباصات» tab**: every open trip of every school on one map, each school's scores, the drivers who need a look, and any school's own tracking screens. |
| **Parent** | ordinary | Gets a notice per boarding and leaving, sees where the child rides, today's rows and the child's card (to show on the phone). |

### Drivers and escorts sign in with their ID, not an e-mail

A driver or an escort has **no e-mail address** (migration `0056_bus_staff_id_login.sql`). Whoever makes the account (Student Affairs, the operator, the system administrator) types the person's
**national ID** (ten digits, starts with 1) or **residence number** (ten digits, starts with 2) and a **password**; the person signs in with that number in the «اسم المستخدم» box, on the website or in
the iPhone app, and that password. The transport manager (operator) keeps the e-mail and the invitation.

* **The password** is chosen by the maker (12 characters or more, English letters, digits and marks, none of the usual weak ones, never containing the number). Left empty, the system makes one
  (`temporaryPassword`) and the maker's screen shows it **once** next to the number, with «نسخ» and «تم التسليم»; it is never kept in clear and never written to a log. There is **no forced change** on the
  first sign-in: the maker sets it, and the person may change it from «حسابي» with the current one.
* **A new password** («كلمة سر جديدة» beside the account, in the three screens): `set-staff-password` (`/api/bus`, the operator for his own drivers and escorts), `set-password` (`/api/bus-staff`,
  Student Affairs, any kind with a number), `set-bus-account-password` (`/api/admin`). It ends every session of the account and lifts the sign-in lock of the number. There is no «forgot password» e-mail for these accounts.
* **Where the number lives.** `khotwa_bus_accounts.login_identifier` holds `iqama:<10 digits>` (unique across all schools, so a number belongs to one account), empty for accounts with an e-mail. The
  account's `email` column holds the stand-in `bus:<10 digits>`: not an address (no «@»), so the new-sign-in e-mail, the password-reset e-mail and the invitation are never sent to it
  (`lib/bus-rules.ts`: `busLoginIdentifier`, `busLoginEmail`, `isBusLoginEmail`). The sign-in (`lib/standalone-auth.ts`, `findPortals`) finds the account by that number, requires it active in an active
  school, and opens it as an ordinary `bus_staff` session; the sign-in lock is on the number (`staffLockKeys` knows the stand-in).
* **What people see.** Lists show only the last four digits (`maskBusLogin`); «حسابي» shows the same, has no e-mail section and refuses an e-mail change; the change log, the data export and
  the admin list never hold the whole number except the admin console, which shows it (it deletes an account by typing the number, as it types the e-mail for the others).
* **Older accounts and the e-mail way.** Accounts made before this keep their e-mail and their invitation (resend still works for them). The API still accepts an e-mail for a driver or an
  escort (`createBusAccount` without `identifier`); no screen offers it any more.

Tests: `scripts/test-bus-staff-id-login.mjs`.

### The system administrator's tab and his way in

`app/admin/bus-accounts-panel.tsx`, in the admin console (`/admin`, tab «النقل المدرسي», next to Users). For the school chosen at the top it shows the counts (manager, drivers,
escorts), the accounts with their invitation / password / first-login state, and a form that makes any kind, the transport manager («مدير النقل المدرسي», the operator) included.

| Operation (`POST /api/admin`) | What it does |
| --- | --- |
| `create-bus-account` `{schoolId, kind, fullName, email}` or `{schoolId, kind: driver\|escort, fullName, identifier, password?}` | `createBusAccount` with maker `school` and maker name «مدير النظام»: the same rules as Student Affairs' route (one active manager per school, 100 accounts, no duplicate e-mail or number, never the administrator's own address, never the legacy MAIN section). The manager gets the invitation; a driver or an escort has no e-mail and is made with the number and a password (answered once as `generatedPassword` when the system makes it). |
| `set-bus-account-password` `{id, schoolId, password?}` | `setBusStaffPassword`: a new password for a driver or an escort (see above). |
| `set-bus-account-active` `{id, schoolId, active}` | `setBusStaffActive`: off ends the session at once and takes the account off every bus; on is refused while another manager is active. (The Users tab uses it for bus accounts too, instead of `edit-account`.) |
| `resend-account`, `delete-account`, `unlock-signin` | the console's existing operations (`resend-account` is refused for a driver or an escort: no e-mail; `delete-account` is confirmed by typing their number); deleting a bus account also removes its crew and bus rows, and what it recorded (events, trips) stays. |

`GET /api/admin` marks each bus account with `busKind` (`operator` / `driver` / `escort`).

**Entering.** «الدخول كمدير النقل المدرسي» opens the school (`switch-school`, as «فتح» does) and goes to `/bus`. The gateway lets `main_admin` reach `/bus` and `/api/bus` **only when he has
opened a real school** (`sid` is not `default`); in `app/api/bus/route.ts` he is then the operator of that school: every set-up right of the operator (buses, routes, stops, riders, cards,
readers, team, alerts), plus making and switching the manager itself from the team calls. His name in the log is «مدير النظام» and his id is the administrator's; he has no school account row. The
operator's limits are his too: **he does not start, scan or close a trip** (403), so a trip always has the crew's name on it. The page's bar shows «لوحة مدير النظام» instead of «حسابي»; the Student
Affairs «النقل المدرسي» board and `/api/bus-staff` still work for him inside a school as before.

Tests: `scripts/test-admin-bus.mjs` (the tab's operations, the way in and what stays shut), `scripts/test-role-matrix.mjs` (`/bus`, `/api/bus`: bus staff and the administrator inside a school).

Bus staff use the **same Khotwa app** (the website and the iPhone app) with their own role. The gateway confines them to `/bus` and `/api/bus`: no student
lists, no phone numbers, no inbox. Switching an account off ends its session at once and takes it off every bus. A driver cannot browse the school's children:
`find` works only inside an open trip (at least three letters, eight results), and only the operator searches the whole school, by name; a child's name, grade
and class are all anyone on a bus ever sees of him.

## A trip

1. **Start.** The driver chooses the route. The trip keeps its **own copy** of the stops and riders at that moment (later changes to the route do not rewrite
   a trip that already ran). A bus has one open trip at a time; a route runs once a day in each direction.
2. **Arrive at a stop.** One press stamps the time. **Three minutes later** (`DWELL_MINUTES`) every child of that stop who has not used the card is listed on the
   driver's screen («نبّه الطالب ليمسح بطاقته»). On the way home the check is the other way: whoever is still on the bus at his stop.
   There is no scheduler in the platform, so the check is worked out whenever the app reads the trip (it polls while a trip is open).
3. **Scan.** The phone reads the child's card, or a reader fixed in the bus sends it. The same request id is one row (a phone that did not hear the answer sends
   it again safely). The same card shown again **within a minute** is the same showing, not a leaving: the middle reader (one for both) cannot tell, so any
   recent row counts there; a reader that only boards, or only leaves, never swallows a row that is the other way.
4. **When the camera or card fails.** The driver enters the child by hand with a reason: `card_forgotten`, `card_damaged`, `device_down`, or `other` with a few
   words. «Not riding today» (`absent`, `with_parent`, `other`) takes the child's place so the trip can close. The parent gets the **same notice** either way.
5. **A child who is not on the list** is accepted, marked `not_on_route`, and an alert is raised for the school. He is a stranger unless he is on **this route now** (a child put on
   the route after the trip started is not). See «The wrong bus» below.
6. **Corrections.** A wrong row is taken back by a `void` row (reason `wrong_child`, `double_scan`, `wrong_bus`, `other`); the original stays in the log, marked. A row is
   taken back once; a correction cannot be taken back.
7. **At the school / the end of the route.** Children leave with the card. Then the driver walks to the back and **scans the sticker** fixed there.
8. **Close.** The trip closes only when nobody is on the bus, no child is still «pending» (every one has boarded, left or been marked not riding), and the
   sticker was scanned **after the last change**. Otherwise the answer says why, and the refusal itself is raised to Student Affairs (`left_on_bus`,
   `unaccounted`, `no_rear_check`). A closed trip takes no more rows and is never reopened.

Alerts: `left_on_bus`, `unaccounted`, `unexpected_rider`, `no_rear_check`, `breakdown`, `off_school`. A clean close settles the first, second and fourth by itself; an unexpected rider and a
breakdown stay until a person reads them and writes what was done.

### The wrong bus

Every child is tied to a route and so to a bus. When a child's card is read on a bus that is **not his** (he is neither on the trip's list nor on the route now), three things
happen at once, from the one scan:

* **The driver's screen** is answered with `wrongBus` (the child, and the bus and route he does ride, those of this trip's direction first) and shows a red banner **«هذا الطالب ليس من
  مسارك»** with his name and his own bus and route, and the phone buzzes three times. The trip view (`trip.wrong`) lists every such child who is still on the bus, so the escort's phone, a
  fixed reader's scan and the operator's screen show him too, whichever way he was read. The driver chooses **«أنزلته»** (a `void` with the reason `wrong_bus`, which the parent is told) or
  **«سيبقى معي»** (this screen forgets him; the school's alert stays). A fixed reader's answer carries only `wrong: true` (it hangs in a bus full of other children, so no route is sent to it).
* **The school**: the `unexpected_rider` alert, now saying which bus he was on and which he belongs to («الباص الأول / ذهاب الورود • باصه: الباص الثاني / ذهاب الشمال», or «لا مسار مسجّل له»).
  The transport manager's page asks for the alerts alone every 30 seconds while it is open (`GET /api/bus?alerts=1`), reloads itself only when the list changed, and shows a red banner for
  an alert that came after the page was opened.
* **The parent**: an `important` inbox notice **instead of** «صعد»: «حاول X ركوب حافلة (…) ليست حافلته الساعة …، وتم تنبيه السائق لإنزاله قبل انطلاقها.» When the driver takes him off with
  the reason `wrong_bus`, a follow-up: «أُنزل X من الحافلة (…) التي ليست حافلته.» Any other reason for taking the row back sends the ordinary correction. The push says «حاول أحد أبنائك
  ركوب حافلة ليست حافلته» and names nobody. The parent's page shows the row in red and the state «على حافلة غير حافلته» until he is taken off.

The child stays recorded as having boarded (the school must know where he is); only the words about him change.

### A late bus and its expected time

Each stop of a trip keeps its **usual time** (`khotwa_bus_trip_stops.planned_at`), written when the trip starts: a hand-drawn route's time on the stop, or an automatic route's start time plus
the minutes the day's plan gives the stop (`lib/bus-late.ts plannedAt`, Riyadh time). A stop with no time, and the «no place» and «absent» stops, are never called late.

The expected arrival is **approximate**: from the bus's newest position (no older than 120 seconds) through the stops it has not reached, the straight line made 1.35 times longer for the road, at 25 km/h, with 45
seconds at each stop on the way — the same constants as the route planner. It is worked out again for every position and every look at the parent's page (`live.expectedInMin`, `live.lateByMin`), so the
screen follows the bus (the parent's page asks every 10 seconds while his trip is open).

The parent is **notified** (`lib/bus-late-run.ts`) only when all of these hold: the bus is late for his child's stop by **10 minutes or more** (`BUS_LATE.thresholdMin`; either the usual time has passed
without the bus arriving, or the way still to go ends 10 minutes after it); there is a **recent position**; the child is still **waiting** (to school: not yet boarded; home: on the bus and his stop not reached); the delay is
not above two hours (a trip started at the wrong time tells nobody); and no breakdown was reported. The notice is «حافلة X (الباص) متأخرة عن موعدها المعتاد، والوصول المتوقع بعد N دقيقة تقريبًا.» A child is told **at most
twice on one trip**, the second time only when the delay has grown by 15 minutes since the first. The rows in `khotwa_bus_trip_notices` (trip, child, kind, number) are what stop a notice being sent twice and what the next check reads.

There is no scheduler in the platform, so the check runs when something already happens: after each kept position of the driver's phone and when a crew or office screen reads the open trip, and at most
once a minute for a trip (one `UPDATE` of `late_checked_at` claims it). **A trip that was never started, or whose phone sends no position, is not detected.**

### The parent's journey

The parent of a child on the bus is told, in this order, **in the morning**: the bus is in the neighbourhood, about thirty seconds away, the card was read (he boarded), and — at the school — that he got off **and the system checked
that the bus was at the school**; **in the afternoon**: the card was read when he boarded at school, the bus is in the neighbourhood, about thirty seconds from his stop, and he got off **at his own stop** (confirmed the same way).
Every notice is an inbox notice (`bus-<kind>-<trip>-<child>-1`, so a retry never duplicates) with a push that names nobody; each is told **once per child and trip** (the claim row in `khotwa_bus_trip_notices`: kinds
`near`, `door` and `here`).

* **«In the neighbourhood»** (`near`, `lib/bus-near.ts`): the bus is within **1 km in a straight line** (`BUS_NEAR.neighbourhoodM`) of the child's stop **and that stop is one of the next two stops the bus has not reached that still
  have a child to tell** (to school: a child who has not boarded; home: a child on the bus). A bus that passes near a stop it will reach much later tells nobody. The notice says about how many minutes it will be at the stop.
* **«About thirty seconds away»** (`door`, `important`): only for the **first** of those stops, when the expected time is **30 seconds or less**: the straight line made 1.35 times longer for the road (the planner's factor) at the
  bus's own speed held between **15 and 50 km/h** (25 when the phone reports none). A bus that reaches this without ever having told the neighbourhood notice does **not** send it afterwards (the row is written as `skipped`): the
  parent gets the one that matters. The check runs on every kept position of the driver's phone (about every 11 seconds, `lib/bus-near-run.ts`), so the notice arrives **between about 19 and 30 seconds** before the bus, not at exactly 30. It
  uses the position the server kept (no older than 120 seconds); with no recent position — the phone is not sending — nobody is told. After the **breakdown** button nobody is told the bus is near.
* **«The bus has arrived»** (`here`, `important`): when the bus is within **75 m** (`BUS_NEAR.hereM`) of the child's stop — the first of the stops it is heading to — the parent is told «وصلت حافلة X إلى نقطة صعوده/نزوله الآن». It is told **once**; a child who never got the two earlier
  notices (a bus that came fast) gets only this one (the two are written as `skipped`). The push is short-lived (see «Alerts when the phone is off» below). `live.nearBy` for the page and the iPhone stays `none`, `neighbourhood` or `door`.
* **The card was read**: the boarding and leaving notices now say how — «بمسح بطاقته (الباركود)» when the card was read by the driver's phone or a reader in the bus, «(سجّله السائق يدويًا)» when the driver wrote it by hand.
* **Getting off at the school** (to school): when a leaving is recorded, the server compares the bus's newest position (no older than 120 seconds, and the row no more than 120 seconds from now) with the school's place
  (`khotwa_bus_settings`; the administrator's «مواقع المدارس» box or the owner's «مكان المدرسة»). Within **400 m** the row gets the flag `at_school` and the notice says «وصل X إلى مدرسته (اسم المدرسة) ونزل من الحافلة … تأكّد النظام من أن الحافلة كانت عند المدرسة وقت النزول» (and the push says he arrived at school). **More than 1 km away**
  the row gets `off_school`, the parent gets an **`important`** notice «… بينما الحافلة ليست عند المدرسة. إن لم يكن هذا متوقعًا فتواصل مع المدرسة فورًا», and the school gets the alert **`off_school`** («طالب سُجّل نزوله والباص بعيد عن المدرسة», with how far). Between 400 m and 1 km **nothing is claimed** (the plain notice goes out).
  With no place saved for the school, no recent position, or a row written long before now (a phone that was offline), nothing is claimed either and the notice is the plain one — **the confirmation is never invented**.
* **Getting off at his own stop** (home): within **300 m** of his stop the row gets `at_stop` and the notice adds «وتأكّد النظام من أن الحافلة كانت عند نقطة نزوله». Nothing else is claimed, and no alert is raised for the afternoon.
* **The bus on the parent's page** is shown while the child is waiting or on the bus and stops when he is off (`/api/parent/bus`, `live`); `live.nearBy` is `none`, `neighbourhood` or `door` and the page and the iPhone say «الحافلة في حيّكم» / «ستصل بعد نحو 30 ثانية»; each line of today's rows says whether the card was read (`byCard`) and what the system found (`placeCheck`: `school`, `stop` or `far`).
* The flags are written on the row itself, so a notice that failed and is sent again by the sweep has the same words. There is **no phone push for the transport manager** (he sees the `off_school` alert on his page, which refreshes itself).

**Limits.** The distances are straight lines and the position is a phone's: a bus in a tall-building canyon may be off by tens of metres, which is why the bands are wide and the middle one claims nothing. A parent whose child was
not in a stop's «next two» (a bus that skipped stops) may be told the neighbourhood late or only the thirty-second notice. A school with no saved place gets the plain leaving notice in the morning.

### A bus that broke down

The **«تعطّل الباص»** button (the crew of the bus or the operations manager; the website asks first, the iPhone confirms) writes `breakdown_at` and `breakdown_by_name` on the trip (once), raises a `breakdown` alert for the
school, and tells the parent of **every child who is still waiting or still on the bus** (not one who got off, not one who is not riding): «تعطّلت حافلة X (…)، وجارٍ إرسال حافلة بديلة.», and for a child already on board «… و X على
متنها مع طاقمها …». The notice is `important`, one per child and trip (`bus-breakdown-<trip>-<child>-1`); a notice that failed is sent again while somebody has the trip open. After it nobody is told «late», and the
parent's page shows «تعطّلت الحافلة» in place of an arrival time. There is **no automatic «the bus is moving again»** notice.

There is no phone push for the transport manager (the push is for parents' phones): he sees the alerts on his page, which refreshes itself.

### The evidence

`khotwa_bus_events` is **append-only**: a trigger refuses any `UPDATE` (`BUS_EVENT_IS_EVIDENCE`). Each row holds the kind, child, stop, how (`qr`, `device`,
`manual`), the reason, **who made it** (account or reader, with the name as it was), the time it happened and the time the server received it, and flags:
`late_upload` (a reader sent it more than five minutes after reading it), `clock_skew` (a phone's clock was in the future or more than a day old, so the
server's time was used), `no_board_record`, `not_on_route`, `wrong_stop`. A time a phone or reader says is believed when it is sensible, so an offline reader
keeps the real order of events.

## Codes

All signed with HMAC-SHA256 (`KHOTWA_SESSION_SECRET`), carrying **no name and no number a person could use**:

* **Child's card** `KB1.<school>.<student>.<nonce>.<mac>` — printed from the operator's screen or shown from the parent's phone. A lost card is **replaced**: the
  old code stops working at once. A student who has left the school, or a card of another school, is refused with a reason.
* **Sticker behind the bus** `KR1.<school>.<bus>.<version>.<mac>` — renewing it (operator, while no trip is open) invalidates the old sticker.
* **Reader key** `KD1.<device>.<48 hex>` — shown **once** when the operator adds the reader; only a hash is kept.

## Ways to read a child

Whatever the way, the answer is the same: the server decides who the child is and what the scan means (`lib/bus-http.ts` `resolveCard`, `lib/bus-rules.ts`
`scanDecision`). Nothing about the child is decided on the phone.

**What can be read**

* **The bus card** (`KB1.…`, above) — always. Signed, replaceable when lost.
* **The school barcode** — the 16-digit Code 128 printed in «بطاقات الباركود» (the one attendance reads), so a school that already printed it needs no second card.
  It is an **option, off by default**: the operations manager switches it on under *Cards → What the buses read* (`op: 'set-scan-options'`, column
  `khotwa_bus_settings.school_barcode`, migration 0064). The number is the first 12 hex digits of the student's id written as 16 decimal digits
  (`barcodeForStudent`, `lib/attendance.ts`); it is **not signed and cannot be replaced** when lost, which is why it is not on unless the school asks for it.
  Arabic-Indic and Persian digits typed by a keyboard are accepted. The number must match **exactly one active student of this school**: a number nobody owns,
  a child of another school, a child who left, or two children that share a number all answer «no such student» and write nothing.
  With the option off, the same text answers «bad code» as before.

**How it is read**

Each bus uses **one** of two sources, chosen for it by the operations manager (**Who reads the children**, below): the driver's phone (the camera, an external reader joined to the phone, or typing) or the readers fixed in the bus.

* **The driver's phone camera** (default). One camera reads both the QR and the linear barcode (`BrowserMultiFormatReader`).
* **An external reader (Bluetooth or USB)** that types the code and presses Enter: the driver picks *External reader* on the scan card; the phone stops the camera,
  keeps the cursor in the box between readings and does not raise the on-screen keyboard. The choice is remembered on that phone (`khotwa:bus-reader`).
* **A reader fixed in the bus** (below), which sends to `/api/bus-device`; it reads the same codes, with the same option. Only a bus set to «fixed readers» takes what a reader sends.
* **Typing the code** in the box, which is also how a keyboard-wedge reader works.

**In, then out, in turn**

The scan card has three kinds: *Automatic* (the default), *Boarding only*, *Leaving only*. **Automatic** is what a morning looks like: the first reading of a
child puts him on the bus (in), the next takes him off (out), the next puts him on again, and so on for every child separately. The same card shown again
within a minute is the same showing, not a second one (`DOUBLE_SCAN_SECONDS`). The kind chosen is remembered on that phone (`khotwa:bus-scan-wish`).
A reading made with no signal waits on the phone and is sent when the signal returns, with its own time, exactly as for the QR.

**Not in this version:** placing a child on a route (`set-rider`) still takes the bus card only; the native iOS app's scanner was not changed here and may still read
only the QR (it has not been tried on a device).

## Who reads the children

Every bus reads its children with **one** of two things, and the operations manager chooses which, bus by bus, inside the bus's page («قراءة الطلاب», two buttons: **جوال السائق** / **أجهزة قراءة ثابتة**; saved with the page's
«Save»). It is `khotwa_buses.read_by` (`'phone'` or `'readers'`, migration 0068; `lib/bus-rules.ts` `READ_BY`), sent to the office in `buses[].readBy` and to the crew in the trip (`trip.readBy`).

* **The driver's phone** (a new bus starts here). The driver or the escort reads each card with the phone's camera or an external reader joined to it, as in «Ways to read a child». No device is needed in the bus.
  A fixed reader still hanging in the bus is **refused** (`reader_scan_off`, 403) and writes nothing; its readers are kept, stopped, and work again if the choice comes back to fixed readers.
* **Fixed readers.** The readers of the bus (below) read the children. A child scanned with the phone is **refused** (`phone_scan_off`, 403, and so is a scan the phone kept offline and sends later) and nothing is
  written. What stays on the phone: **the hand entry** (when a reader breaks), the **sticker behind the bus**, putting a child on a stop (`set-rider`) and the other steps of the trip. The driver's screen follows the
  setting at once, even in a trip that is running: the camera card becomes «the sticker behind the bus» and the kind-of-scan buttons go (the iPhone app does the same with `readBy`).
* **Adding a fixed reader** needs the bus to be set to fixed readers first (`phone_mode`, 409); the page shows the readers and the form only then (after the «Save» that sets it).
* **The buses that existed before.** The migration gives a bus that already had a live reader `readers`, so nothing stops working the day it arrives; every other bus reads with the phone, as it did. A bus with no
  reader set to `readers` records nobody by phone, which is why the page tells the operator to add a reader (and the hand entry is there meanwhile).
* Only the operator saves it (`save-bus` with `readBy`; `fleet` switch); a value that is neither is `bad_input`; a save that does not mention it leaves it as it was; another school's operator reaches nothing.

Tests: `scripts/test-bus-read-source.mjs` (the default, who may change it, both refusals writing nothing, the hand entry and the sticker on fixed readers, the trip following the setting, the migration, another
school), and `scripts/test-bus-screens.mjs` for the page.

## Readers fixed in the bus

A reader or camera needs no account. It sends over the internet:

```
POST /api/bus-device
Authorization: Bearer KD1.<device id>.<secret>
{"code": "<what it read>", "requestId": "<unique per reading, 8–64 chars>", "deviceAt": "<ISO time it was read, optional>"}
```

* The key names the device, the device names its bus and school; the reader sends to the **open trip of its own bus**, and only while the bus is set to «fixed readers» (otherwise `reader_scan_off`). It cannot read anything.
* Mode (`entry`, `exit`, `toggle`) is set by the operator when adding it: an entry reader only boards, an exit reader only leaves, one in the middle toggles.
  Up to three readers to a bus (a front door, a back door, a middle one).
* The answer holds only `ok`, `kind` (`board`/`alight`), `name` (the child's **first name**, to show on the reader's screen), `at`, `duplicate`.
* A wrong, copied, revoked or unknown key all get the same `401`. An offline reader stores readings and sends them later with `deviceAt`; the same
  `requestId` is never written twice.
* Rate limit: 90 rows a minute per reader or person.
* The path is the only one the gateway lets through without a session (the key is checked in the route).

The hardware itself (a QR reader or a camera with a small controller that can make HTTPS requests) is bought and installed by the school. Nothing in the
platform depends on one make.

## What the parent gets

* An **inbox notice** per boarding and leaving: «صعد أحمد إلى الحافلة (الباص الأول) من محطة الورود الساعة 07:40 ص بمسح بطاقته (الباركود).» Kind `student`, category `bus`
  (`id` `bus-<event id>`, so a retry never duplicates), sent by `bus_staff`. A correction says which notice it takes back and is `important`.
* A **push** so the phone lights up. It carries **no child name, no bus, no place and no time** (a lock screen is read by anyone holding the phone); the details
  are in the inbox. A push that fails is retried by a sweep (5 attempts over two hours) whenever the app reads a trip.
* A child whose number nobody has signed in with has the notice waiting in the inbox; none is invented.
* The page `/api/parent/bus`: the child's bus and stop (each direction), today's rows in order (a boarding on the wrong bus is marked), the card to show, and, while his trip is open and he is waiting for the bus
  or on it, the bus on the map with **the expected arrival**, the delay, and «the bus broke down».
* Notices about the way: «the bus is in your neighbourhood», «about thirty seconds away» (`important`) and, when the system could check where the bus was, «he reached his school and got off» (or the `important` «the bus is not at the school») — see «The parent's journey». Three more notices, all `important` except the late one: the wrong bus, a late bus and a breakdown (see above). Their pushes say «حاول أحد أبنائك ركوب حافلة ليست حافلته»، «حافلة أحد أبنائك متأخرة عن موعدها»، «تعطّلت حافلة أحد أبنائك» and name nobody.

Student Affairs' «sent» list does not show these (they are not messages anybody wrote).

## Privacy and the law

* **Saudi PDPL.** What is kept: a child's name (from the school's own record), the time and place of boarding, who recorded it. No photographs, **no face
  recognition** (biometric data is sensitive under the PDPL; the user chose QR and the driver's phone, and a fixed device that reads cards, not faces).
* A stop's place is captured **once** (when the operator or driver adds the stop from the phone).
* The place of the **school** is not personal data. Looking it up by name sends the typed words to OpenStreetMap's public search from the server, never a child's, a parent's or an account's data.
* **Live position of the bus** (see «Live position, pick-up places and absences»): only while a trip is open, only the bus's own phone, shown to the school, the
  bus operator and the parents of the children on that bus; the current point is deleted when the trip closes, the trail of a trip is deleted after **30 days**.
* **A child's pick-up place** is the parent's, with his consent in so many words; only the operator and the crew of the child's own bus read it; removing it
  deletes the row.
* The driver's screen shows a child's name, grade and class, never a guardian, a number or a note.
* Nothing is shared between schools: every query carries the school; the role matrix and the isolation check in `test-bus-routes.mjs` try each operation from
  another school's account.

## Live position, pick-up places and absences

*(Migration `0055`; code in `lib/bus-live.ts`, `lib/bus-homes.ts`, `lib/bus-places.ts`, `lib/bus-trips.ts` `syncAbsences`.)*

**Live position.** While a trip is open the crew's phone sends its position about every 10 seconds (`POST /api/bus {op: 'position'}`): the website asks the phone
for it and keeps the screen awake while it does; the iPhone app sends it too. The server keeps **one current row per open trip** (`khotwa_bus_live`) and a **trail**
point at most every 10 seconds (`khotwa_bus_pings`). Rules: the trip must be open and the school's; a point sooner than 4 seconds after the last, vaguer than 300 m
or older than 5 minutes is dropped without an error; a position more than 2 minutes old is shown as «لا يتحدّث» (not updating), and a trip with no point yet says so,
so the office learns the same minute that a phone is not sending. Closing the trip deletes the live row; trail points older than 30 days are deleted whenever a trip
closes. A bus phone with the screen locked stops sending on the website (a browser limit); the iPhone app keeps sending (`BusTracker`: the `location` background mode with iOS's blue bar, and the «Always» permission so the system can wake the app again after ending it), and it stops when the server says the trip is closed. Since the second-by-second path (see «The path, second by second» below) both the website and the iPhone send a point a second in batches (`op: 'track'`), not one `position` every 10 seconds; `position` is still accepted.

* Who sees it: the operator (all buses) and the crew (their own) on `GET /api/bus?live=1`, Student Affairs / main admin on `GET /api/bus-school?live=1`, and the parent
  only while **his own child is waiting for or on that open trip** (`ParentBusOut.live`): not after the child got off, not for a child who is not riding, and
  never the driver's name or number. The trail is `?trail=<trip>` (operator, crew of that bus, Student Affairs).

**Pick-up places.** The parent puts a pin on the map in his page («مكان صعود ابني»), uses the phone's position, or pastes a map link (`parsePlaceText`: coordinates,
Google / OpenStreetMap / Apple links; a short `goo.gl` link cannot be read without opening it, so the screen says so). He must tick the consent («أوافق على حفظ
موقع ركوب ابني ومشاركته مع مشغّل النقل المدرسي وسائق حافلته فقط، ويمكنني حذفه في أي وقت»); the server refuses a save without `consent: true` and records when, the
phone number and the wording's version (`CONSENT_VERSION`). The place is rounded to 5 decimals (about a metre), must be inside the Kingdom's box, and the parent's
ownership of the child is checked in the school he is linked to. The driver's trip screen shows the places of children **not yet picked up** on the map with a
«الاتجاهات» link to the phone's maps app. Student Affairs does not see the places.

**Absences.** An absence excuse that covers a day (`khotwa_absence_notices`, status `active`) becomes a **«not riding» row** for the child on every open trip that day
(`syncAbsences`: a system `skip` event «عذر غياب من ولي الأمر», method `system`), when the trip starts and whenever an excuse is sent, changed, cancelled or ends; when an
excuse stops covering the day the system row is voided, and a skip the driver wrote himself is never touched. The operator, the drivers and Student Affairs see a list «لن يركبوا
اليوم / غدًا» (the next school day, holidays skipped): **names, bus, stop and days only, never the kind or the parent's words**.

**On the iPhone** (`ios/Khotwa/Features/Bus/`): the driver's trip screen has `BusTracker` (CoreLocation; only the crew's own store follows a trip, never the operator's or Student Affairs'),
the green «every child is accounted for» line with one short vibration, the trip map (`BusMapView`, Apple Maps: stops, the places of children still to be picked up, «you are here») and a
«directions to his pick-up place» action; the operator has a «الخريطة» tab (`BusLiveSection`) and the day's absences; Student Affairs has the live list and absences on its bus screen; a parent
has the live bus card while his child waits or rides, and «مكان صعود ابني» (`BusHomeSheet`: a pin in the middle of the map, «use my position», the same consent words as the website, removal). The
permission texts are in `ios/project.yml` (`NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, `UIBackgroundModes: [location]`).

**«تم حصر جميع الطلاب».** `TripOut.allAccounted` is true when the trip is open, has riders and no child is still waiting; the driver's screen shows a banner.

**Staff are not pushed.** The platform's push goes to parents' phones only; the absence list, the live map and the banner are **in-app** until staff push exists.

## Tracking, history and safe driving

*(Migration `0057`; code in `lib/bus-safety.ts` (pure), `lib/bus-tracking.ts`, screens in `app/bus/tracking-*.tsx`, `app/admin/bus-fleet-panel.tsx`.)*

Everything is made from what the crew's phone already sends (the position with the phone's speed: every 10 seconds before the second-by-second path, now the newest point of each batch; the score still reads the thinned trail, «Live position» above). Nothing new is asked of the driver beyond the «Always» location permission.

**What the system looks at in a trip.** `analyseTrip` reads the points of one trip and finds, in time order:

| What | When it is found | Costs the score |
| --- | --- | --- |
| **Speeding** («سرعة فوق الحد») | a continuous stretch above the school's limit (default **80 km/h**; the transport manager sets 30–120). Two points or more, or one point at least 25 over (a single point is a GPS jump otherwise). Minor up to 10 over, moderate up to 25, severe beyond. | −3 / −8 / −15, at most 50 |
| **Sudden change of speed** («تباطؤ/تسارع مفاجئ») | between two consecutive points at most 20 s apart: a change of at least 35 km/h and at least 1.8 m/s². | −4 each, at most 30 |
| **Long stop away from the route** («توقف طويل») | still (under 3 km/h, within 40 m) for 5 minutes or more, farther than 150 m from every stop and every «arrived» place of the trip; waiting at the very start or end is not a stop. When the route's stops have no places, it is listed «for information» and costs nothing. | −5 each, at most 15 |
| **Gap in the tracking** («انقطاع التتبع») | more than 2 minutes without a point while the trip is open (also before the first and after the last point of a closed trip). | −2 each, at most 10 |

The score is **100 minus the costs**, from 0 to 100: **90 and over excellent, 75–89 good, 60–74 needs follow-up, under 60 at risk**. A trip with fewer than 6 points or less than 2 minutes followed gets **no score**
(«لا تكفي البيانات»): nothing fair can be said, and it is not counted for or against anyone. A speed the phone did not give is worked out from the move between two points; a jump over 200 km/h is a GPS error and is ignored.
The screens show the same numbers (`ScoreHelp` reads them from `SAFETY`), so the page and the server cannot disagree.

**What it cannot see, said plainly on every screen.** The position arrives about every 10 seconds, so a split-second brake is not seen: a «sudden change» is a flag worth a look, not proof. It is for follow-up and coaching, not for
a decision on its own. The phone's own motion sensor (a real harsh-braking measure) is not used in this version.

**Who is the driver of a trip.** The driver who started it; when the escort (or the operator) started it, the bus's **one** assigned driver; with no driver or two drivers on the bus, nobody, and the trip belongs to the bus only
(it is in the bus ranking and the history, not in any driver's record). A trip is never put on a driver by guessing between two.

**What is kept.** When a trip closes the server keeps one row of figures (`khotwa_bus_trip_scores`: score, distance, top speed, counts, the limit it was judged by, the driver) for **180 days**; a failure here never undoes the close.
The trail itself (the points) stays **30 days** as before, so the replay of a trip is available for 30 days and its score for 180. Changing the speed limit applies to the trips that close afterwards; a saved score is never rewritten and its replay says the limit it was judged by.

**Who sees what** (every query names the school of the signed session; nothing here writes except the speed limit):

| Office | Where | What |
| --- | --- | --- |
| **Transport manager** (operator; the system administrator inside the school) | `GET /api/bus?track=…`, tab «التتبع والقيادة» | Every bus, driver, trip, history, replay and ranking of his school; **sets the speed limit** (`set-speed-limit`). A driver or an escort is refused. |
| **Student Affairs** (and the administrator inside the school) | `GET /api/bus-school?track=…`, same tab | The same, read only. |
| **School manager** | `GET /api/manager/bus?track=…`, tab «النقل المدرسي» of his report | The same, read only, **his school's buses only**. The manager role cannot write. |
| **System administrator** | `GET /api/admin/bus-school-place` (every school with its place), `?q=` (search a place), `POST {schoolId, lat, lng}` (save it); `GET /api/admin/bus-tracking` (every school) and `?school=<id>&track=…` (one school), tab «تتبع الباصات» | All schools: every open trip on one map, each school's mean score, the drivers below «good», and any school's own screens. |
| Parents, absence officer, cafeteria roles, drivers and escorts | none | Never. A parent still sees only the live bus of his own child during his child's trip (above), without any driver's name or score. |

`track` is `live` (open trips with the driver, the speed and the score so far), `history` (`from`, `to`, optionally `bus`; at most 92 days, never later than today), `replay` (`trip`) or `ranking` (`from`, `to`).

**The screens.** *Now*: the open trips on the map with the driver, the speed (red when over the limit), the score so far and what was found; select a trip to see its path and markers. *History and replay*: the trips of a period (today, 7, 30, 92 days, a date; one bus or all) with score and findings; open one to play it on the map with a slider and a play button (now second by second: see the next section), with markers for each finding (orange; red when severe) and a list that jumps to each. *Drivers*: the school's mean, who needs a look first,
each driver's mean score, counts and distance, and the buses. The «how is the score worked out» note is on every screen.

**Privacy.** A driver's score and route are about an employee: only the offices above see them, nothing is sent to parents, and the scores are deleted after 180 days. The thinned trail is the same location data the school already keeps for 30 days; the second-by-second path is kept 90 days (see the next section).


## The path, second by second, and alerts when the phone is off

**Why.** The office needs to know exactly where a bus went, not only roughly: a point **every second** is kept for each trip, shown on the map, played back at any speed, followed live, and found again by date.

**Who records it.** The **driver's phone, only while his trip is open** (morning and afternoon alike). The iPhone app (`ios/Khotwa/Features/Bus/BusTracker.swift`) asks for «Always» location permission, records a point a second, keeps the points on the phone when there is no signal and sends
them in batches of up to 400 about every five seconds (`op: "track"`); it keeps sending with the screen locked, in the background, and is woken again after the system stopped it (significant-location-change) for as long as the trip is open. It never records outside an open trip, and stops when the trip closes
(points not yet sent are still accepted for **2 hours** after the close). Honest limits: a phone that is **switched off**, a **force-quit** app (iOS does not relaunch it until the driver opens it) or **no signal** cannot send; the points of a stretch without signal arrive when the phone is back, and the replay says where the signal was lost.
The web page of the crew (Android, a browser) does the same while the page is open and the screen on (`app/bus/bus-tracker.ts`: a point a second, a batch every five seconds, up to two hours of points held when offline); a browser cannot record with the screen off.

**What the iPhone keeps.** Points that could not be sent (no signal) are kept **on the phone only** — a file in the app's private storage (`BusTrackQueue`, `BusTrackStore`; not backed up) with at most **two hours** of points — and sent when there is a signal, even after the trip was closed (the server takes them for two hours). The file is deleted when everything was sent, when the person signs out, and when the server refuses the trip. The phone shows the driver a line when the permission is not «Always» (the path would stop if the system ended the app) and when there is no signal. The App Store privacy label and `PrivacyInfo.xcprivacy` declare **precise location**, linked to the account, used for the app's function only.

**What the server keeps** (`lib/bus-track.ts`, table `khotwa_bus_track`, migration 0069). A point is `[time in ms, latitude, longitude, speed, heading, accuracy]`. A batch is accepted only from the crew of that trip, for an open trip of the school (or for 2 hours after it closed), and is cleaned: a point less sure than **150 m**, in the future by more than 60 s, before the trip began by more than 2 minutes,
or closer than 0.8 s to another is left out; the batch's points merge with those already kept in time order (a late batch, a second phone and a repeated batch add nothing twice). Points are stored **packed** (about 9 bytes each, about 40 KB for an hour) in chunks of 300, not a row each. Every query names the school of the signed-in session. The path is kept **90 days**
and swept whenever a trip closes. The older **thinned** trail (a point every 10 s, `khotwa_bus_pings`, 30 days) and the live row are still fed, from the newest point of each batch, and the **safe-driving score reads the thinned trail exactly as before**: nothing about scoring changed.

**Reading it.** `track=samples&trip=ID[&after=ms]` on the four tracking endpoints (`/api/bus`, `/api/bus-school`, `/api/manager/bus`, `/api/admin/bus-tracking?school=`) returns the points (`[time, lat, lng, km/h, heading]`, up to 40 000 a read, `more` when there are more) — all of them, or only those after a time (the live follow). `track=history` also takes
`driver` and `direction` (`to_school` for the morning, `from_school` for the afternoon); a trip that has the second-by-second path says `detailed`.

**The screens** (transport manager, Student Affairs, school manager, system administrator): *Now* — select a trip to follow it: the path is drawn second by second and the bus moves with each new point (asked again every 3 seconds). *History* — the period (today, yesterday, 7, 30 or 92 days, **one date**, or **from–to dates**), a bus, a driver and the morning or the afternoon run;
a trip with the fine path says «مسار بالثانية». *Replay* — play and pause, **1× 2× 4× 8× 16× 32× 60×**, from the start, ±10 seconds, a slider by time, and at each moment the time (with seconds), speed, heading and whether there was a signal. A trip recorded before this existed plays from its thinned trail (a point about every 10 s) and says so.

**Alerts when the phone is off or the app is closed.** Every parent notice is an inbox notice **and a push** through Apple (APNs) and Firebase, which show on the lock screen with the app closed. A phone that is **switched off** cannot show anything until it is on again; Apple and Google keep the newest alert and hand it over then, for as long as its **time to live**:
12 hours by default (he boarded, he got off, a breakdown, a wrong bus, a correction), but only **30 minutes** for «the bus is in the neighbourhood» and **5 minutes** for «30 seconds away» and «the bus has arrived» — an hour later they are only noise (`BUS_PUSH_TTL_SEC`, passed as `ttlSec` through the relay). The private relay holds the Apple and Google keys; they are set by the owner in the host's variables, never in the website or in chat.

## The owner, the operations manager and who makes whom

Each school has its own transport, and nothing is shared between schools. The school's transport has an **owner** («صاحب النقل المدرسي») and, under him, an **operations manager** («مدير العمليات»; `operator` in the code). One of each is active at a time; to put another in the place, switch the active one off first. Who may make and manage which account (`MAY_MAKE` / `MAY_MANAGE` in `lib/bus-staff.ts`):

| Made by | Owner | Operations manager | Driver | Escort |
| --- | --- | --- | --- | --- |
| System administrator | yes | yes | yes | yes |
| Student Affairs | no | yes | yes | yes |
| Owner | no | yes | yes | yes |
| Operations manager | no | no | yes | yes |

The owner and the operations manager have an e-mail and the invitation; drivers and escorts sign in with their ID or residence number and a password. Student Affairs keeps the power it had (making the operations manager) so no school is left without one. The system administrator, inside a school, acts with the owner's powers.

**The monthly fee** per child, in whole riyals (0 to 20000), is set by the owner (or the administrator) in «الشركة» and read by the operations manager. It is the number the cost figures are worked out from; nothing is charged by this system. **The school's place** (on a map, or «I am at the school now») is saved by the office: the morning route ends there and the afternoon route starts from it.

## The transport company («شركة النقل»)

A transport company can serve **several schools** (migration `0067`, `lib/bus-companies.ts`). The system administrator makes the company in the school bus tab of the admin console (`/api/admin/bus-companies`): its **name** and its **schools** (a school belongs to one company at most). A school that is in no company works exactly as before.

**One person, one login, several schools.** Every account still belongs to one school (the e-mail is unique and a session is bound to a school), so a company's person is made in his *home school* as usual: that is his own account, with his one password, his invitation, «حسابي» and the forgotten-password e-mail. In each other school he works in he has a **link**: a second, ordinary school account (`khotwa_accounts` + `khotwa_bus_accounts` with `linked_to` = his own account) that has no password and cannot be signed in to (its address, `bus-link:…`, is not an address, and nothing verifies its password). He reaches it by **switching school** from inside his own session (`switch-school` in `/api/bus`; the school list is in the bar of the bus page): the server issues the session of that school's account, and from then on he is, for that school, an ordinary account of that school, so every trip, crew row, paper and log line of the school belongs to an account of that school and the rest of the system did not have to learn about companies. A session of a link is good only while his own account is on and its version is the one the session carries: switching him off, a new password or «sign out everywhere» ends his session in every school at once, and taking a school away from him closes it at once.

| Person | Linked to | Who chooses |
| --- | --- | --- |
| Owner | every school of the company, always | the administrator (the company's schools) |
| Operations manager | every school of the company by default, also a school added later (`scope = all`) | the owner may narrow it to some schools (`scope = some`), and give all back |
| Driver | the schools the owner gives him (`scope = some`; his home school is always one) | the owner |
| Escort | none: an escort belongs to his school | |

**Joining.** The owner and the operations manager of a company school are the company's: only the system administrator or the company's owner makes them (Student Affairs of one school cannot give a person the buses of the other schools), and they are linked at once. A driver Student Affairs or the operations manager makes in a company school belongs to the company, and the owner may give him more schools. Existing accounts are joined by the administrator (`attach`, from a list of the accounts that belong to no company yet) and taken out the same way (`detach`: his links go, his account stays). One active owner and one active operations manager for the **whole** company. A school where a seat is held by an account from outside the company is left alone and reported (`school_busy`): the administrator switches that account off and links again. A school cannot leave the company while one of its people has his own account there (`home_school`). Putting the company away deletes every link; everybody keeps his own account in his school, as before companies.

**The owner's page («شركتي»).** In «الشركة» the owner sees the company's name and schools, and for each operations manager and driver: which schools he works in, which actions are switched off, switching on and off, a new password for a driver and a new invitation for an operations manager, in whichever school the person was made (`/api/bus/company`). The accounts of those people in the other schools are marked «from the transport company» in the team lists and cannot be changed there (`linked`): they are managed from the person's own account; the administrator cannot delete a link either, only the person with his links.

**Actions the owner can switch off.** On by default, as before; the owner and the administrator never have any switched off.

| Action | Operations manager | Driver |
| --- | --- | --- |
| `fleet`: buses, crew, routes, riders, cards, readers, the speed limit, the school's place | yes | |
| `team`: making accounts, switching them off, passwords | yes | |
| `papers`: uploading and changing papers, asking for a new scan | yes | his own papers |
| `alerts`: closing alerts | yes | |
| `hand_entry`: entering a child by hand, «not riding today», taking a row back | yes | yes |
| `stops`: adding a stop and putting a child on it by scanning his card | | yes |

They are checked in one place for every step (`capabilityOf` in `/api/bus`; the papers routes check `papers`) and answered `cap_off` (403). The list is copied to the person's links so every school reads it without a join, and the page tells the person what was switched off.

**What a company does not share.** Records stay per school: a child, a bus, a trip, a boarding belongs to one school and is seen only from an account of that school. The system administrator's way in is unchanged. **Not in this version:** the iPhone app has no school switcher and no company screens (the person switches on the website; the iPhone keeps working in the school it signed in to); a driver's own papers (his iqama, his licence) are kept per school, so he scans them once in each school he works in; escorts are not part of a company; one tracking or report view across all of a company's schools.

### Moving a bus or a driver to another school

The owner, an operations manager who works in both schools and the system administrator (inside the school's transport) can **move a bus, and a driver, from one school of the company to another** (`lib/bus-move.ts`,
`/api/bus` steps `move-bus` and `move-driver`, no migration). After the move it appears under **one school only**, the new one, and the person who runs it from there controls it there. The page offers it in the
bus's and the driver's three-dot menu and at the end of their pages («نقل إلى مدرسة أخرى», `app/bus/move-school.tsx`), with the schools the server lists in `home.moveTo` (the other active schools of the same active company
that the person reaches; none for a school with no company). It asks once and says what will happen; unsaved changes on the page must be saved first.

* **Only inside one company.** Both schools are active schools of the same active company and the person reaches both (the owner and the administrator reach every one; an operations manager the schools the owner gave
  him). Anything else is refused: `not_allowed` (403), `not_company` (a driver who is not the company's), `same_school`, `bad_input`. A person whose `fleet` (bus) or `team` (driver) action is switched off is refused `cap_off`.
* **A bus keeps its id**, its name, make, type, plate and seats. It must not have an open trip (`trip_open`, 409) and the new school must not have a bus of the same name (`duplicate`) or be full (`limit`). Its **papers**
  (the registration and the inspection) and its **fixed readers** move with it (the readers keep their keys); the way it reads its children (the driver's phone or fixed readers) stays as it was set. Its **crew** is dropped. Its **routes, their stops and the
  children on them stay in the old school, switched off**, with their trips and history: a child of the old school is never shown in the other one, and the parents no longer see the bus. If the bus is moved back, the
  routes are there again, still off, for the operations manager to switch on. The **rear sticker is printed again** (it carries the school), and the page says so.
* **With its drivers.** The option «انقل سائقيها معها» moves the company's drivers who crew the bus as well (each by the driver rule below) and keeps them on it; an escort cannot move (he belongs to his school) and
  anyone who is not the company's driver leaves the crew; the answer says how many were dropped.
* **A driver** moves by leaving the old school and joining the new one; his other schools stay as they are. If the old school is his **home school**, his own account is re-homed to the new one (the e-mail-less sign-in
  by ID, the password and the papers stay; his sessions end, so he signs in again; a link he already had in the new school is folded into his own account). If he only worked there from his home school (a link), the
  link is taken away and a link is made in the new school (unless that is his home school, or he is already there). He leaves the old school's buses either way. He cannot be moved during an open trip, nor when the new
  school has no room for another driver (`limit`). An escort, an operations manager and an owner are not moved here (`not_found`); neither is an account of another school.
* **Papers and files:** only the school of a bus's or a driver's papers changes; the files in the bucket keep their keys, and a paper of a kind the driver lacks in the new school is moved while a doubled one is deleted with its file.
* **Logged** in the change log as «نقل حافلة إلى مدرسة أخرى» and «نقل سائق إلى مدرسة أخرى». Tests: `scripts/test-bus-move-school.mjs` (the rules, the isolation of both schools, the refusals) and
  `scripts/test-bus-screens.mjs` (the parts of the pages). **Not in this version:** the iPhone app has no move screen (the office pages are in the web app).

## The fleet and its papers

A bus is made from lists, not typed (`lib/bus-fleet.ts`): the **make** (Toyota, Hyundai, Isuzu, Mitsubishi, Nissan, Mercedes-Benz, Ford, other), the **type** (Hiace, Coaster, large bus) and the **seats** that type is sold with (Hiace 12, 14, 15; Coaster 18, 22, 26, 30; large bus 40, 45, 50, 55, 60), then the plate (three characters at least). A bus made before the lists existed keeps its own seat number until its make and type are picked.

**Papers** (`lib/bus-documents.ts`; added inside the bus's or the driver's own page, overview in the tab «المستندات»): the bus licence and the periodic inspection of each bus, the driving licence and the residence permit (iqama) of each driver, each with the day it ends. A paper is one PDF or JPG of at most 2 MB (the type is read from the file's own first bytes, not its name); a new one of the same kind replaces the old, and its file is deleted. Where each stands: *valid*, *ending soon* (30 days or less), *expired*, *missing*. The papers **warn and never stop a trip**: the count shows on «Today» and on the tab. They are in the private bucket under a key nobody can guess and leave only through `/api/bus/documents`, to the owner, the operations manager and the administrator inside the school; a driver or an escort cannot list or download them there (a driver reaches his own papers through his own page, below). A bus's papers go with the bus, a driver's with his account, all with the school. There are no papers for escorts in this version. The bus licence is worded **«استمارة السيارة (رخصة السير)»** / *Vehicle registration (bus licence)*, the word drivers use.

### The driver's digital papers («مستنداتي الرقمية»)

A driver keeps his own papers himself, from the **«مستنداتي الرقمية»** tab of his page (`app/bus/crew-papers.tsx`, `/api/bus/my-documents`, `lib/bus-documents.ts`). The papers are the same rows as the office's tab (`khotwa_bus_documents`: one current paper of each kind for each bus and each driver), so the office sees what the driver scanned at once, with the driver's name and the time.

* **What is on his page.** The **periodic inspection** and the **vehicle registration** of every bus he crews now, and his own **residence permit** and **driving licence**. Nothing of another bus or another driver. An escort has no such tab, and the API refuses an escort, the office and every other role (the office has `/api/bus/documents`).
* **Scanning.** He types the day the paper ends first, then taps **«مسح بالكاميرا»** (the phone's camera) or **«اختيار ملف»** (a PDF or a JPG). A phone photo over 2 MB is shrunk on the phone before it goes up (the same helper as the parent's absence excuse); the server still reads the real first bytes and refuses anything but a PDF or a JPG of at most 2 MB. A bar asks him to look at the file name and the day before it is saved, because the paper is **fixed** afterwards.
* **Once only.** A paper that is there cannot be replaced by the driver, with any day or file (`doc_locked`, 409). The lock is in the statement that writes the row, so two scans at the same moment keep one and the file of the other is taken back out of the bucket. He can scan it again in two cases only:
  1. **It has ended** (its last valid day was yesterday or earlier): the new day must be **later** than the old one (`expiry_old`), so updating the dates is the only thing a renewal can do.
  2. **The office asked** («طلب إعادة المسح من السائق» on the paper in the office's «المستندات» tab; «إلغاء طلب المسح» takes it back). Any valid day is accepted then (a blurred photo may keep its day). The request is cleared by the new scan, by the driver or by the office (`rescan_requested_at`, `rescan_requested_by_name`, migration 0066).
  A paper that *ends soon* is still fixed: he waits for it to end or for the office's request.
* **Taken off a bus, put on another.** The old bus leaves his page and he can no longer scan or open its papers (`not_crew`). The new bus shows its own papers: the ones that are **missing** he scans (so a bus with no papers gets them from its driver), the ones already there are the bus's and are fixed for him.
* **The office is never locked out.** It can replace, change the day of or delete any paper in its own tab, and ask for a new scan; a replacement by the office clears an open request.
* **Warnings.** On his «Trips» tab a notice says how many papers wait for a scan (missing, ended or asked for again), and the same number sits on the tab. Papers still only warn and never stop a trip.
* **Scan means a photo, not reading.** The day is typed by the driver; nothing reads the picture (there is no OCR), so the office's tab, which shows the file, is where a wrong day is seen.
* The iPhone app has no screen for this yet: the driver uses the website page.

## Where the school is

The route of the day (below) ends the morning at the school and starts the afternoon from it, so every school needs **its place** (`khotwa_bus_settings.school_lat/school_lng`, one pair per school). Without it the stops are ordered from the middle of the children's homes, which is not the shortest road.
Two people can set it:

* The **owner** or the **operations manager**, from inside the school («الشركة» ← «مكان المدرسة»): tap the map, or «I am at the school now».
* The **system administrator**, for any school from one list: the **«مواقع المدارس»** box at the top of the admin console's «النقل المدرسي» tab (`app/admin/school-places-panel.tsx`, `/api/admin/bus-school-place`). One box per school (not the legacy MAIN section) shows
  whether the place is set, how many buses the school runs and the coordinates; a warning names every school that runs buses and has no place yet. «تحديد المكان» / «تعديل المكان» opens the school's map with a search:
  coordinates («24.7136, 46.6753») or a **long** map link from Google Maps, Apple Maps or OpenStreetMap are read on the server and nothing leaves it (a shortened `maps.app.goo.gl` link cannot be read without opening it);
  a **name** is looked up on OpenStreetMap's public search (Nominatim), Saudi Arabia only, at most one lookup a second, giving up after six seconds. The administrator picks one of up to six answers or taps the map, looks at the pin, and saves.
  A lookup that fails is only «unavailable»: the link, the coordinates and the map keep working.

What leaves the server is **only the words the administrator typed** (a school's name), with a program name in the request as the service asks; no child, no account, no school record. The browser itself still loads nothing from a third party except the map tiles. A place is accepted
only inside the region box (`PLACE_BOX`, latitude 15–33, longitude 34–56), so a swapped pair or (0, 0) is refused; it is rounded to about a metre. Saving changes only the place: the monthly fee and the speed limit of the same row are kept. The change is in the change log («مكان المدرسة للنقل»).

## The route of the day

Nobody adds stops or draws the road. An **automatic** route (`plan_mode = 'auto'`) holds only its children; each child's **pick-up place comes from his parent** (the map in the parent's app, with consent). When a trip is started (`lib/bus-plan.ts`, `lib/bus-planner.ts`):

1. the riders of the route are taken, the children whose parent sent an absence excuse for the day are left out, and the pick-up places within 60 m of each other become one stop;
2. the stops are ordered from the school outwards (nearest first, then improved with a 2-opt pass); in the morning the bus visits them in the reverse order and ends at the school, in the afternoon it starts from the school;
3. the stops of the trip are written («نقطة 1»، «نقطة 2» …) with the children at each, so the driver's screen, the head-counts and the parents' notices work as for any trip. Children with no pick-up place yet go to a last stop «بلا موقع محدد»; children excused go to «غائبون اليوم»;
4. the trip keeps the distance and time of its plan and who worked the order out.

The operations manager sees the plan for today or the next school day under each automatic route, on a map, with who has no place and who is away. The driver's **«المسار» tab** shows the same with links that open the phone's own maps application with the stops in order (no key; a long route is cut into legs). A route made by hand with fixed stops keeps working as before.

**How good is the order?** Distances are straight lines times 1.35 for the road, at 25 km/h with 45 seconds a stop; the order is within about 15% of the best order in the tests. It does not know one-way streets or traffic. The order is worked out through a small interface (`RouteProvider`), so a road network with traffic (Google) can be put in its place once the owner adds the key in Coolify; nothing else changes.

## Limits

Per school: 100 staff accounts; 60 buses; 4 routes to a bus; 40 stops to a route (a hand-made one); 100 riders to a route; 3 readers and 6 crew to a bus. Names 2–60 letters. Papers: PDF or JPG, 2 MB.

## What the owner does

0. For the parent's journey (migration `0061`): merge, redeploy, and that is all; it rebuilds `khotwa_bus_alerts` (the kind `off_school`) and `khotwa_bus_trip_notices` (the kinds `near` and `door`, the status `skipped`, the distance and seconds) and keeps every row; until it is applied the diagnostics page lists `khotwa_bus_trip_notices.distance_m` as missing and the new notices are not sent. **The confirmation «he got off at his school» needs the school's place saved** (the administrator's «مواقع المدارس» box in the «النقل المدرسي» tab, or the owner's «مكان المدرسة»); without it parents get the plain leaving notice.
0. For the wrong-bus, late-bus and breakdown notices (migration `0060`): merge, redeploy, and that is all. It adds columns with empty defaults and the table `khotwa_bus_trip_notices`, and rebuilds `khotwa_bus_alerts` to allow the kind `breakdown`; until it is applied the diagnostics page lists `khotwa_bus_trip_notices`, `khotwa_bus_trip_stops.planned_at` and the three new trip columns as missing. A trip that started before the migration has no usual times, so it is never called late.
0. For the transport companies (migration `0067`): merge, redeploy, and that is all. It adds the tables `khotwa_bus_companies` and `khotwa_bus_company_schools` and four columns with defaults to `khotwa_bus_accounts` (`company_id`, `linked_to`, `scope`, `denied`); every account keeps working as before. Until it is applied the diagnostics page lists them as missing and the new screens say the database is not ready. Then: the administrator makes the company, picks its schools and joins its owner and operations manager (school bus tab).
1. **Merge, then redeploy** in Coolify: the migration `0058` (the owner kind, the fleet's make and type, the automatic routes, the papers, the fee and the school's place) is applied with the others; it rebuilds `khotwa_bus_accounts` to allow the new kind and keeps every row. Until it is applied the diagnostics page lists `khotwa_bus_documents` and the new columns as missing. The migrations `0053`, `0054`, `0055` (live position, trails, pick-up places), `0056` (the sign-in number of drivers and escorts) and `0057` (the speed limit and the safe-driving score of each trip) are applied on the deploy (tables, the immutability trigger, and `bus_staff` in
   `login_stamps`). Nothing is needed in GitHub secrets. Until `0056` is applied the diagnostics page lists `khotwa_bus_accounts.login_identifier` as missing and a number sign-in finds no account; until `0057` is applied it lists `khotwa_bus_settings` and `khotwa_bus_trip_scores`, and the tracking screens show their error line (the trip still closes: scoring is best effort).
2. The system administrator makes the school's **owner** (or Student Affairs makes the operations manager); the owner sets the monthly fee, the school's place and the operations manager; the operations manager creates the
   buses, drivers and escorts, uploads their papers, and puts the children on the routes (an automatic route needs the names only; the parents put the pick-up places). The operator is invited by e-mail like the other staff; a driver or an escort is made with the national ID or residence number and a password, handed over by the person who made the account.
3. Print each child's card and each bus's sticker. Fix the sticker at the **back** of the bus.
4. Optional readers: buy the hardware, add each from the operator's screen, and paste the key into the device **once**. The key must never be sent in chat,
   an issue or a pull request.

## Not in this version

* **Tracking and safe driving on the iPhone**: the staff screens (transport manager, Student Affairs, school manager, administrator) are on the website in this version; the iPhone keeps the map of the open trips it had. A driver's own view of his score is not built (a coaching decision for the owner).
* **Measured braking and cornering** from the phone's motion sensor, and a per-school list of speed zones (a school street at 30): the limit is one number per school.
* **A transport company that serves several schools** is built (see «The transport company»); not yet: a school switcher and company screens in the iPhone app, one report across all of a company's schools, and papers shared between a driver's schools.
* **Not yet built from the same request:** alerts to the driver for speeding, hard braking, hard acceleration and sharp turns (they need the phone's motion sensor) and a speed limit per street; the driver's own view of his points; one printable card for the cafeteria and the transport; the school manager's charts (buses per city, children served, the cost from the fee, monthly figures, the trend of riders); the iPhone versions of the new screens.
* **Phase 2, waiting for the owner's keys:** the best order of pick-ups and the best way (with live traffic) from the school and back, the AI's Arabic advice to the
  operations manager on the website, and a draggable Google pin for parents. (The route is already drawn again each day for the children who ride that day; the driver's map is on the website, not yet in the iPhone app.) The route and the
  times are computed by a routing service with traffic data (Google Maps); the AI model only writes the advice in words. The Google Maps and AI keys are put into Coolify by
  the owner, never in chat, an issue or a pull request.
* A bus phone sending with the screen off on the website (a browser limit). The iPhone app keeps sending with the screen locked (see below); there is no Android app.
* Face recognition (deferred on purpose).
* A scheduler: the three-minute check and the retry of notices run when an app reads the trip.
* Manager's read-only summary; «skip with a notice to the parent».
* On the iPhone: the operator's setting-up (buses, routes, cards, stickers, readers, accounts) stays on the website; the camera is used for cards and the rear sticker only, and a stop's place is not taken from the iPhone yet (the website does it).
