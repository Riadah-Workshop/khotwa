# What the school manager sees: months against the month before, and Student Affairs' work

The manager's dashboard (`/manager`, and the iPhone app's manager home) used to show counts for the chosen period: attendance, cases by type, students
by grade and a column per month with the **number** of cases. A number of cases per month says little on its own, and Student Affairs' own work was not
on the page at all. `GET /api/manager/overview` now adds two things, and keeps every field it had (older apps ignore the new ones):

## `monthly`: each month against the month before it

The last **six calendar months** ending with the month of the period's last day (independent of the period picker, which chooses days). Each row:

| Field | Meaning |
|---|---|
| `cases`, `attendance`, `present`, `late`, `absent` | the month's counts (attendance records = present + late + absent) |
| `attendanceRate`, `absenceRate`, `lateRate` | whole percents of the month's attendance records (`null` when nothing was recorded) |
| `casesChange` | percent change of the cases against the month before (`null` when that month had none: a percent of zero means nothing) |
| `attendancePoints`, `absencePoints` | the change of the rates in **percentage points** (they are percentages already) |
| `inProgress`, `daysIn` | the month still running: its cases are held against the **same days of the month before**, so half a month never looks like a drop |

Screen: a table, newest month first, each figure with `▲ 12%` / `▼ 5%`. The arrow carries the direction; colour says whether it moved the good way
(more cases or more absence is red, more attendance is green). The old per-month column chart is shown only when the server sends no `monthly`.

## `studentAffairs`: what the agent did, task by task

The period chosen, and the period of the **same length that ends the day before it**. For each task: `total`, `done` (what «done» means is in the table),
`rate` (done out of total, a whole percent), `previousTotal`, `previousRate`, `change` (percent change of the volume) and `ratePoints`.

| Task | Counted | «Done» is |
|---|---|---|
| `cases` | cases recorded (by the day they happened) | no «done»: a count only |
| `followups` | cases that need a follow-up | closed |
| `parentNotices` | cases | the parent was notified (a sent contact) |
| `rounds` | attendance rounds | completed |
| `absenceFollowups` | repeated-absence follow-ups touched in the period | closed |
| `tasks` | follow-up tasks due in the period | done |
| `activities` | trips and activities held in the period | carried out |
| `consents` | parents' consents for those trips | the parent answered |
| `papers` | non-participation papers handed out | returned |
| `leave` | leave requests made | answered (approved or declined) |
| `absenceNotices` | absence notices from parents | read by Student Affairs |
| `complaints` | complaints raised | answered or closed |
| `familyNotes` | parents' notes (new or changed) | read by Student Affairs |

Every task is asked on its own: a school whose database lacks a table still gets the other tasks (the failed one is left out, not shown as zero). The
cases are the school's own (the tenant tables); the global ones (`khotwa_leave_requests`, `khotwa_absence_notices`, `khotwa_complaints`,
`khotwa_parent_notes`) are read by `school_id` from the signed session, never from the request.

## Same on the website, the app and the file

* **Website**: the manager's tabs are «نظرة عامة», **«عمل وكيل الشؤون»** (new), «الطلاب والاتجاه» (the months table and the grades) and «مقصف فسحتي». The
  CSV export now also carries the months and the tasks (the manager's print view already shows every tab).
* **iPhone app**: five tabs: School, Agent work, Trends, Cafeteria, More (notifications, the report as CSV or a short text for the share sheet, the account).
  This is everything the website's manager page has. It stays **read-only**, as the website's page is: the manager changes no record.
* Code: `lib/manager-insights.ts` (pure rules, no imports), `lib/manager-insights-queries.ts` (the questions), `app/api/manager/overview/route.ts`,
  `app/manager/manager-insights-view.tsx`, `ios/Khotwa/Core/ManagerInsightsModels.swift`, `ios/Khotwa/Features/Manager/`.
* Tests: `scripts/test-manager-insights.mjs`, `scripts/test-ios-app.mjs` (the app's models against the server, the task list in the same order),
  `ios/KhotwaTests/ManagerInsightsTests.swift`.

## Assumptions to confirm

* «Full permissions as on the website» is read as **the app does everything the website's manager page does** (reports, the period, the CSV, the
  cafeteria summary, notifications). The website's manager page is read-only by design (the role matrix and `test-read-only-access.mjs` pin it); giving
  the manager the power to change records would be a different, larger decision.
* A task's volume is not good or bad by itself (more complaints is not «better»), so its change is grey; only the rates of the months have a good direction.
* Days are cut by the date in the stored time (UTC), as the manager's existing figures are, so a record made between midnight and 03:00 in Riyadh
  counts for the day before.
