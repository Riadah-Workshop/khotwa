# Leave requests — "الاستئذان" (Parent Portal → Student Affairs)

A parent asks, from the Parent Portal, for **one child to leave school on a date** and says why. The **Student Affairs Agent** (or the
system administrator, who sees the same screen) **approves or declines** it, and the parent receives a notification with the answer.

Rules: `lib/leave-requests.ts` (pure, tested). Parent route: `app/api/parent/leave/route.ts`. School route: `app/api/leave/route.ts`.
Screens: `app/parent/leave-request.tsx` (parent, one button on every child's card) and `app/leave-requests-panel.tsx` (Student Affairs,
"طلبات الاستئذان" under *Communication*, with the number of waiting requests on the menu). Migration: `drizzle/0039_leave_requests.sql`.
Tests: `scripts/test-leave-requests.mjs`.

## What the parent can do

* Press **استئذان** on a child's card, choose **the date** (today up to 30 days ahead) and write **the reason** (3–500 characters).
* **A request for today is taken until 12 noon, Riyadh time.** From 12:00 until midnight the earliest day is tomorrow (the date field starts there and the form says so); a request for tomorrow or any later day is taken at any hour, and at midnight today opens again. After noon the server answers «لا يمكن طلب استئذان لليوم بعد الساعة 12 ظهرًا. اختر يوم الغد أو ما بعده» (`problem: late`). The list the apps load carries `earliest` and `sameDayUntilHour` so they start the date field on the right day.
* See her own requests with their answer and the school's note; **take back** a request nobody has answered yet.
* Send at most **20 requests a day** (all children and schools together).
* A child has **one open request per day**: a second one for the same day is refused while the first is waiting or approved. After a
  decline or a cancel the day is free again.

A request is accepted only for a child who is **active in the school** and **whose record carries this parent's own phone number**, in
a school the parent is **linked to through the platform's own records** (`parent_grants`). The school and the child are re-checked on the
server; the browser's say-so is never enough.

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
* **30 days ahead**, **20 requests a day** and the **12 noon** same-day hour are fixed in `LEAVE_LIMITS` (`sameDayUntilHour`), the same for every school. The cutoff is for a parent's request only; Student Affairs answering a request is not limited by the hour. The hour is read from the server's clock in Riyadh (UTC+3, no daylight saving).
* Approving a request **does not by itself mark attendance or log an exit**; it is the school's record that the parent asked and the
  school agreed. Marking the child's day stays with the existing attendance and exit screens.
* The migration only **adds** a table; nothing existing is changed or removed.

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
