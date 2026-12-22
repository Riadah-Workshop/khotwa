# School bus («النقل المدرسي»)

Each school has delivery buses. A child shows a QR card (or a camera/reader fixed in the bus reads it), the system keeps **who got on, where and when**, and
the parent gets a notice with the time. Its second purpose is to **protect the driver and the school**: a trip cannot be closed while a child may still be on
the bus, and every row of evidence is kept as it happened, so «was he on the bus?» has a record to answer it. The design follows the practice of school-transport
systems in general: a head-count at each stop, a **walk-through of the bus at the end of the trip** (the sticker the driver must scan at the back), an alert when
a child is unaccounted for, and a log nobody can quietly edit.

Rules (pure, tested): `lib/bus-rules.ts`. Signed codes: `lib/bus-card.ts`. Trip logic: `lib/bus-trips.ts`. Setup: `lib/bus-setup.ts`. Parent notices:
`lib/bus-notify.ts`. Accounts: `lib/bus-staff.ts`, `lib/bus-account.ts`. School side: `lib/bus-school.ts`. Shared HTTP helpers: `lib/bus-http.ts`.
Routes: `app/api/bus` (bus staff), `app/api/bus-device` (readers), `app/api/bus-staff` and `app/api/bus-school` (Student Affairs), `app/api/parent/bus`
(parents). Migrations: `drizzle/0053_school_bus.sql`, `drizzle/0054_login_stamps_bus_staff.sql`.
Website screens: `app/bus/` (home `/bus` for the operator, driver and escort: `operator*.tsx`, `crew-home.tsx`, `trip-panel.tsx`, `bus-scanner.tsx`, `print-sheet.tsx`),
`app/bus-board-panel.tsx` (Student Affairs, «النقل المدرسي»), `app/parent/child-bus.tsx` (parent, «الحافلة»). Pure helpers for the screens (labels, head-counts,
the offline queue): `lib/bus-client.ts`.
Tests: `scripts/test-bus-rules.mjs`, `scripts/test-bus-routes.mjs`, `scripts/test-bus-client.mjs`, plus the role matrix, the read-only check and the tenancy scan.

## The screens

Both the website (`app/bus/`) and the iPhone app (`ios/Khotwa/Features/Bus/`) carry them; the lists below say what each has.

* **Operator** (`/bus`): today's trips and alerts; buses (crew, the rear sticker, readers with the key shown once); routes (ordered stops, riders found by name);
  cards to print (a route, one child, a replacement); the team (create a driver or escort, resend an invitation, switch off).
* **Driver / escort**: the day's routes, **start**, a stop list with the next stop, **arrive** (the stop's place is taken once from the phone, never followed),
  scan a card with the camera or type the code, **add by hand** (with a reason, same parent notice), find a child by name only inside the open trip,
  the log with «take back», and the **close card** that lists what is missing (rear-of-bus sticker, head-count, children not accounted for).
* **Offline**: scans are kept on the phone (150 at most, 24 hours) and sent when the connection is back, with their own time; hand entries need a connection.
* **Student Affairs**: the day's trips, alerts (resolve with a note), one trip's evidence, one child's record, and the bus accounts.
* **Parent**: today's state of the child on the bus, the day's lines, the assignment, and the child's card QR.
**On the iPhone** (`BusStaffHome`): the driver and the escort have the day's routes, start, the trip screen (counts, due reminders, stops with «we arrived», the camera that
stays open from card to card, the sticker behind the bus, add by name, hand entry, «not riding», take back, the close card), and a route's stops and children (add a stop;
put a child on a stop by scanning his card). The operator has «Today» (every route with its trip, a running or closed trip to read) and «Alerts» (handle with a note).
Student Affairs has «School bus» under «More» (alerts, the day's trips, one trip read only, a child's history). A parent has «الحافلة» in the follow-up with the child's
card QR. A scan without a signal is kept on the phone (150, a day) and sent when there is one; the Swift logic is `Core/BusLogic.swift`, tested in `KhotwaTests/BusTests.swift`.

## Who does what

| Who | Account | What they can do |
| --- | --- | --- |
| **Operator** («مشغّل النقل المدرسي») | `bus_staff`, kind `operator`. **One active operator per school.** | Sets everything up: buses, crew, routes, stops, riders, printed cards, the sticker behind each bus, readers. Creates drivers and escorts. Can enter a child by hand, mark «not riding today» and take a wrong row back. **Cannot start, scan or close a trip.** |
| **Driver** («سائق الحافلة») | `bus_staff`, kind `driver` | Runs the trips of the buses he crews: start, press «arrived at the stop», scan cards with the phone camera, enter a child by hand when the card or camera fails (with a reason), scan the sticker at the back, close. Adds stops with their place and puts a child on a stop **only by scanning that child's card**. |
| **Escort** («مرافق الحافلة») | `bus_staff`, kind `escort` | The same as the driver for the bus he crews. |
| **Student Affairs / school administrator** | ordinary | Creates and switches off bus accounts, sees the day's trips and their counts, the alerts, one child's history, and settles an alert in his own words. |
| **Parent** | ordinary | Gets a notice per boarding and leaving, sees where the child rides, today's rows and the child's card (to show on the phone). |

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
5. **A child who is not on the list** is accepted, marked `not_on_route`, and an alert is raised for the school.
6. **Corrections.** A wrong row is taken back by a `void` row (reason `wrong_child`, `double_scan`, `other`); the original stays in the log, marked. A row is
   taken back once; a correction cannot be taken back.
7. **At the school / the end of the route.** Children leave with the card. Then the driver walks to the back and **scans the sticker** fixed there.
8. **Close.** The trip closes only when nobody is on the bus, no child is still «pending» (every one has boarded, left or been marked not riding), and the
   sticker was scanned **after the last change**. Otherwise the answer says why, and the refusal itself is raised to Student Affairs (`left_on_bus`,
   `unaccounted`, `no_rear_check`). A closed trip takes no more rows and is never reopened.

Alerts: `left_on_bus`, `unaccounted`, `unexpected_rider`, `no_rear_check`. A clean close settles the first, second and last by itself; an unexpected rider stays
until a person reads it and writes what was done.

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

## Readers fixed in the bus

A reader or camera needs no account. It sends over the internet:

```
POST /api/bus-device
Authorization: Bearer KD1.<device id>.<secret>
{"code": "<what it read>", "requestId": "<unique per reading, 8–64 chars>", "deviceAt": "<ISO time it was read, optional>"}
```

* The key names the device, the device names its bus and school; the reader sends to the **open trip of its own bus**. It cannot read anything.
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

* An **inbox notice** per boarding and leaving: «صعد أحمد إلى الحافلة (الباص الأول) من محطة الورود الساعة 07:40 ص.» Kind `student`, category `bus`
  (`id` `bus-<event id>`, so a retry never duplicates), sent by `bus_staff`. A correction says which notice it takes back and is `important`.
* A **push** so the phone lights up. It carries **no child name, no bus, no place and no time** (a lock screen is read by anyone holding the phone); the details
  are in the inbox. A push that fails is retried by a sweep (5 attempts over two hours) whenever the app reads a trip.
* A child whose number nobody has signed in with has the notice waiting in the inbox; none is invented.
* The page `/api/parent/bus`: the child's bus and stop (each direction), today's rows in order, and the card to show.

Student Affairs' «sent» list does not show these (they are not messages anybody wrote).

## Privacy and the law

* **Saudi PDPL.** What is kept: a child's name (from the school's own record), the time and place of boarding, who recorded it. No photographs, **no face
  recognition** (biometric data is sensitive under the PDPL; the user chose QR and the driver's phone, and a fixed device that reads cards, not faces).
* A stop's place is captured **once** (when the operator or driver adds the stop from the phone); there is **no live tracking of the bus**.
* The driver's screen shows a child's name, grade and class, never a guardian, a number or a note.
* Nothing is shared between schools: every query carries the school; the role matrix and the isolation check in `test-bus-routes.mjs` try each operation from
  another school's account.

## Limits

Per school: 100 staff accounts; 60 buses; 4 routes to a bus; 40 stops to a route; 100 riders to a route; 3 readers and 6 crew to a bus. Names 2–60 letters.

## What the owner does

1. **Merge, then redeploy** in Coolify: the migrations `0053` and `0054` are applied on the deploy (tables, the immutability trigger, and `bus_staff` in
   `login_stamps`). Nothing is needed in GitHub secrets.
2. Student Affairs opens the new «النقل المدرسي» section, creates the **operator**; the operator creates the
   buses, drivers and escorts. Invitations are e-mailed like the other staff invitations.
3. Print each child's card and each bus's sticker. Fix the sticker at the **back** of the bus.
4. Optional readers: buy the hardware, add each from the operator's screen, and paste the key into the device **once**. The key must never be sent in chat,
   an issue or a pull request.

## Not in this version

* Live map or GPS tracking of the bus.
* Face recognition (deferred on purpose).
* A scheduler: the three-minute check and the retry of notices run when an app reads the trip.
* Manager's read-only summary; «skip with a notice to the parent».
* On the iPhone: the operator's setting-up (buses, routes, cards, stickers, readers, accounts) stays on the website; the camera is used for cards and the rear sticker only, and a stop's place is not taken from the iPhone yet (the website does it).
