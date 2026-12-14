# Leave requests — "الاستئذان" (Parent Portal → Student Affairs)

A parent asks, from the Parent Portal, for **one child to leave school on a date** and says why. The **Student Affairs Agent** (or the
system administrator, who sees the same screen) **approves or declines** it, and the parent receives a notification with the answer.

Rules: `lib/leave-requests.ts` and the school calendar `lib/school-calendar.ts` (pure, tested). Parent route: `app/api/parent/leave/route.ts`. School route: `app/api/leave/route.ts`.
Screens: `app/parent/leave-request.tsx` (parent, one button on every child's card) and `app/leave-requests-panel.tsx` (Student Affairs,
"طلبات الاستئذان" under *Communication*, with the number of waiting requests on the menu). Migrations: `drizzle/0039_leave_requests.sql`, `drizzle/0048_leave_time.sql` (the time of the leave).
Holidays: `drizzle/0047_school_holidays.sql`, `app/api/admin/holidays/route.ts`, `app/admin/holidays-panel.tsx`.
Tests: `scripts/test-leave-requests.mjs` (routes, on a fixed school-day clock), `scripts/test-school-calendar.mjs` (the rules).

## What the parent can do

* Press **استئذان** on a child's card, choose **the day** (today or a later **school day**, up to 30 days ahead), **the time the child leaves**
  and write **the reason** (3–500 characters).
* **The request can be sent at any hour** (8 PM the evening before is fine). What the school judges is **the leave itself**: its time must be
  **inside the school's hours, 08:00 up to, but not including, 12:30 Riyadh time** (the school can set other hours, below). Tomorrow 11:00 is
  taken; tomorrow 14:00 is refused («وقت الاستئذان يجب أن يكون أثناء الدوام المدرسي», `out_of_hours`). A leave at the closing minute is no leave.
* **A leave for today must still be to come**: the time has to be after the present minute (`time_past`). Late in the school day, when no minute is
  left inside the hours, the first day to ask for is the next school day.
* **The day must be a school day.** Friday, Saturday and the official holidays are refused («لا يمكن طلب استئذان ليوم عطلة…», `school_day`), and the date field starts on the first day a leave can still be asked for.
* A request without a time, or with something that is not a time («HH:MM»), is refused (`time`). Requests made before this column existed show no time.
* See her own requests with their answer and the school's note; **take back** a request nobody has answered yet.
* Send at most **20 requests a day** (all children and schools together).
* A child has **one open request per day**: a second one for the same day is refused while the first is waiting or approved. After a
  decline or a cancel the day is free again.

A request is accepted only for a child who is **active in the school** and **whose record carries this parent's own phone number**, in
a school the parent is **linked to through the platform's own records** (`parent_grants`). The school and the child are re-checked on the
server; the browser's say-so is never enough.

## School days, hours and holidays

* **School days** are Sunday to Thursday. **Friday and Saturday** are the weekend (`WEEKEND_DAYS` in `lib/school-calendar.ts`).
* **Holidays** are the other days off (National Day, the breaks, the Eids): a first and a last day, listed in the platform table
  `khotwa_holidays`. The **system administrator** keeps them in **الإدارة ← الإجازات** (add, change, remove; at most 200 rows). The parent's
  list carries the coming ones, so the apps can warn before a holiday is picked; the server checks again.
* **Hours** are a setting of each school: `schoolHoursStart` and `schoolHoursEnd` in the school's own settings (default **08:00 – 12:30**),
  edited by Student Affairs or the administrator inside the school with `POST /api/leave {op: 'hours', start, end}` (`HH:MM`, the end after the
  start). A missing or unusable value falls back to the default instead of closing the form for good. They are separate from `schoolStartTime`,
  the lateness cut-off used by the attendance screens. Changing them affects new requests only.
* `GET /api/parent/leave` answers with `now` (the apps use the server's clock, not the phone's), the coming `holidays`, and for each school the
  parent is linked to its `start`, `end` and `earliest` (the first day a leave can still be asked for there).
* Order of refusals on a send: a date that is not a date, past, too far, or **not a school day**; then the reason; then the child; then the
  **time** (not a time, outside the hours, or already gone today).

### The holiday list that comes with the system

Migration `0047` loads the Ministry of Education's calendar for the 1448 AH school year (2026–2027) with `INSERT OR IGNORE`, so running it again
changes nothing and an administrator's edits are kept: National Day **23–26 Sep 2026**; the autumn break **20–28 Nov 2026**; the mid-year break
**8–16 Jan 2027** (classes resume Sunday 17 Jan); Founding Day **19–22 Feb 2027**; Eid al-Fitr **26 Feb – 13 Mar 2027**; Eid al-Adha **7–22 May 2027**;
and the summer break **25 Jun – 21 Aug 2027** (the next year is expected to start on 22 Aug 2027; this end date is the least certain).

Things to confirm and change in the screen if they differ: some published calendars list a **winter break of 20 Dec 2026 – 9 Jan 2027**
instead of the mid-year break above (most sources, and the semester-1 exam dates, support 8–16 Jan, so that is what is loaded); the
**regional** extra days off (for example in Qassim) and any day the Ministry adds during the year are **not** loaded; and the Makkah, Madinah,
Jeddah and Taif regions started a week later than the rest. The administrator adds a holiday for them the same way.

## What Student Affairs can do

* See the waiting requests, **soonest leave date first**, with the child, class, parent's phone and reason; filter by *waiting /
  approved / declined / cancelled / all*.
* **Approve or decline** with an optional note (up to 300 characters). A request is answered **once**: a second answer, or an answer to a
  request the parent took back, is refused with 409.
* The answer is written **before** the notice. If the notice cannot be written the answer stands and the screen says the parent was not
  notified (`notified: false`) instead of failing the whole action.

## The parent's notification

A notice in the existing inbox, category **الاستئذان والانصراف** (`exit`), addressed to `parent:<phone>`, with the child's name, the
date and the school's note. It reaches the parent's inbox exactly like every other notice; a phone banner depends on the push set-up described in `docs/NOTIFICATIONS.md`.

## Privacy and isolation

* One global table `khotwa_leave_requests` keyed by `school_id`, like the visitor and notification tables. Every school query binds
  `school_id` from the **signed session**, never from the request; a request of another school is "not found" (404).
* The parent is shown **only her own** requests, the school's name and its note — **never** another parent's phone, the account that
  answered or its name. Student Affairs sees the parent's phone and who answered.
* **Deleting a school** deletes its leave requests; **deleting students** in the administrator's tool deletes theirs; nobody else's.
* Roles: `/api/parent/leave` is for a signed-in parent only; `/api/leave` is for Student Affairs and the system administrator only.
  The read-only school manager, the cafeteria roles and visitors are turned away at the gateway (`test-role-matrix.mjs`).

## Assumptions (stated so they can be changed)

* The request is for **a whole day**, not a time of day; the reason is free text. A time field can be added later without a migration
  change to the existing columns.
* **30 days ahead** (calendar days) and **20 requests a day** are fixed in `LEAVE_LIMITS`, the same for every school. The school day and its hours
  judge the leave a parent asks for; Student Affairs answering a request is not limited by them, and requests already sent stay as they are if a
  holiday is added or the hours change later. Time is read from the server's clock in Riyadh (UTC+3, no daylight saving).
* One request per child per day: two leaves for the same child on the same day (at different times) are not allowed while the first is open.
* The hours are one pair for the whole school (not per grade or per day); the weekend is always Friday and Saturday.
* Approving a request **does not by itself mark attendance or log an exit**; it is the school's record that the parent asked and the
  school agreed. Marking the child's day stays with the existing attendance and exit screens.
* The migrations only **add** (the `khotwa_leave_requests` and `khotwa_holidays` tables, the `leave_time` column); nothing existing is changed or removed.
* Replaces the interim «12 noon» rule and the short-lived «send only 8:00–12:30» rule: a request is sent at any hour and the leave's own time decides.
* **An app that does not send a time cannot make a request**: the website is updated with the server, but the iPhone build already in use (build 11
  and earlier) has no time field, so its leave form is refused with «اختر وقت خروج الابن» until the new TestFlight build is installed.

## When the server says «طلب غير مسموح (reason)»

The parent route refuses a write that fails the website's origin check or does not send JSON. The answer now ends with the reason in brackets
(`origin_not_allowed`: the address the request came from is not in `KHOTWA_PUBLIC_ORIGINS`; `no_origin`: no Origin header; `cross_site`: the
request was marked cross-site; `bad_origin`; `content_type`), and the server log has a `khotwa_leave_refused` line with the same word. The rule is
the same as before (`lib/request-origin.ts`, `originRefusal`); only the explanation is new.

The iOS app's writes reach the server **without** the `Origin` header the app sets (the same write from a browser carries it), which showed as
`no_origin` on every route that insists on an Origin (leave, push registration, the cafeteria, the inbox, ...). The origin check therefore also
accepts a write with no Origin when it names itself the app in `X-Khotwa-App` (`ios/1.0.0`, `android/...`, read by `nativeAppClient`, the same
reading sign-in uses). A browser cannot forge that: it always sends an Origin on a cross-site write, and cannot add this header cross-site without a
preflight this server never answers. An Origin that is sent is still judged, and a cross-site request is still refused, app header or not.
