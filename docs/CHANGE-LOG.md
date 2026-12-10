# سجل التغييرات / Change log (H-11)

**Where:** the admin console (`/admin`), section **«سجل التغييرات»** (Change log). System administrator only.

**What it answers:** who changed what, and when. For every successful change a signed-in person makes, one row is kept with:

| Column | Meaning |
|---|---|
| Time | when it happened, shown in Riyadh time; the Saudi day is stored too, for the day filters |
| Who | name, role, e-mail, and school at that moment (so the row stays readable after an account is renamed, switched off or deleted); a parent is shown by a masked mobile, a cafeteria user by the mobile masked the same way; the system administrator by e-mail |
| What | the operation in words («تعديل حالة», «Edit a case»), with the technical code under it (`POST /api/data:case-edit`) |
| IDs | the opaque ids the operation named (student, case, account, school…), or how many items a batch had |
| Source | the website, or the Android / iPhone app with its version |

## What counts as a change

Every `POST`, `PUT`, `PATCH` or `DELETE` under `/api/` made by a signed-in person that the app **answered with a 2xx**. Reads are not logged; a refused or conflicting attempt (4xx, 5xx) is not logged because nothing changed; sign-ins are the sign-in stamp's job (`lib/login-stamps.ts`).

Two kinds of write are left out on purpose: the apps' problem reports (`/api/app/report`, telemetry) and marking a notice as read (`/api/inbox` `read`, `read-all`).

It is recorded in **one place**, the worker (`build/sites-worker.ts`): it keeps a copy of a small JSON body before the app handles the request and, after the app has answered, writes the row with `ctx.waitUntil`. A route added next year is logged without anyone remembering to. A failure to write a row never changes the answer the person gets.

## What is never stored

* **No IP address, no position, no device identifier**, for anyone (the same rule as the sign-in stamps).
* **No content:** never a password, a message, a note, a phone number or a student's name. From a request body only a short allow-list of id-like fields is read (`id`, `studentId`, `caseId`, `schoolId`, `table`, `date`, `status`…), and only when the value is a plain token (letters, digits, `-_.:`, up to 64 characters). Uploads and bodies over 64 KB are logged by route only.
* A parent's mobile is stored masked (`+96651•••5678`). Note: the parent's account id (`parent:` + mobile) is stored as the person key, as it already is for the sign-in stamps.

## Reading it

* **Filters:** period (today / 7 / 30 days / everything kept / two dates, by Saudi day), role, school (or «no school»: system, parents, cafeterias), and a search over name, e-mail, school, action, ids and masked mobile. Clicking a person's name shows only that person's changes.
* **Pages of 50**, newest first, «عرض المزيد» for more; **Export CSV** takes up to 10,000 rows for the current filters (cells starting with `= + - @` are guarded against spreadsheet formulas).
* Read-only: no route edits or deletes a row.

## Keeping it

Rows are kept **365 days**. There is no scheduled job in this deployment, so about one in sixteen new rows removes up to 200 expired ones (`purgeOldChanges`). The table is a platform table (`khotwa_change_log`), not one of a school's tenant tables, so **deleting a school does not delete its history**.

## To apply

Run migration **`drizzle/0042_change_log.sql`** (adds one table and four indexes; nothing existing changes). Until it is applied, writing a row quietly fails and the section shows «تعذر تحميل سجل التغييرات…». Nothing else is affected. **Server health** (Diagnostics) now lists `khotwa_change_log`, so a missing migration is named there too.

## Not done (could be added)

* A school's own manager or Student Affairs agent seeing the log of their school (today: system administrator only).
* The name of the record in the row (for example a student's name). Only ids are kept so that no child's data is copied into a log that cannot be edited; the administrator can look the id up in «السجلات».
* Before/after values of a field.
* Logging sign-ins and failed attempts here (sign-ins are in the sign-in stamps).
