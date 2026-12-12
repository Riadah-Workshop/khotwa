# A window of the school's data for the phone app (`GET /api/data?days=N`)

## The problem

`GET /api/data` sends the school's data whole: every student, case, contact, follow-up, and **every attendance mark ever saved**
(one row per student per school day). It was called on every refresh, so the answer grew all year. For a school of 1,000 students that is
roughly 180,000 attendance rows after one school year.

## What changed

* **Without `days` nothing changes.** The website and every older caller get exactly the answer they always got.
* **With `?days=N`** (a whole number from 1 to 366; anything else is refused with HTTP 400) the day-by-day tables are cut:

  | Table | What is sent with a window |
  |---|---|
  | `attendance` | the marks of the last N days (Saudi time, today included) **and every older mark that says "absent"** |
  | `attendanceRounds` | the rounds of the last N days and the rounds of those older absent marks |
  | `attendanceAudit`, `caseRevisions`, `deskClosures` | only rows saved in the last N days |
  | everything else (students, cases, contacts, follow-ups, settings, absence follow-ups, absence events) | whole, as before |

* The answer also carries `attendanceCounts` (for each student and status, how many marks were ever saved) and `window` (`days` and
  `since`, the first day inside the window), so a screen can show a student's totals without holding every row.

## Why every older "absent" mark is kept

The repeated-absence rule (the follow-up centre and the list of students who qualify) counts *all* absent days: "accumulated" days and
"consecutive" days. If the window dropped old absences, a student could fall out of the list after N days. Keeping the absent marks, and
the rounds they belong to (the rule only counts marks of approved rounds), makes the app's answer the same as the whole-school one. A student
has one mark per day (unique index `attendance_student_date_unique`), so there is no second mark of an absent day that could be left out.
Absent marks are a small share of all marks.

## The app

`StaffStore.windowDays` (21) is the window both `load()` and `reload()` ask for. The student's attendance tiles (present / late / absent)
show the server's totals (`attendanceTotal`), and the list under them shows the recent days (it showed the latest 14 marks before as well).
If an older server answers without a window, the app counts the rows as before.

## What is not done

* The website still loads the whole school (it needs the history for its own screens). Pointing it at a window means giving its
  attendance history screens a way to ask for older days; that is a separate change.
* The first rows still come in one answer; there is no paging inside the window. A 21-day window is about 15 school days of marks.
* The cases, contacts and follow-ups are not windowed: they do not grow day by day the way attendance does, and the case list needs all of them.
