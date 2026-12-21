# Student report («تقرير الطالب»)

A one- or two-page report of one student for one period, in the layout of the Ministry of Education's **Madrasati** student report, drawn from what Khotwa
already records: attendance rolls, Student Affairs cases and the absence excuses parents send. A parent opens it for her own children; the Student Affairs
Agent opens it for any student and can print a whole class.

The Madrasati sample this was derived from is a real child's report. **It is not stored in the repository and none of its data is used in tests or
docs**: every figure in the tests is invented.

## Madrasati's report against Khotwa's

Madrasati's report is the classroom's (a subject, points for each evaluation). Khotwa is Student Affairs' record: it has no subject and no points. What
replaces them:

| Madrasati | Khotwa |
|---|---|
| School, student, grade and class, subject, issue date (Hijri and time) | School, student, grade / class, **period** (instead of a subject), issue date (Hijri and time, Riyadh) |
| General statistics: points, evaluations, positive, negative, days evaluated, medals | **Records**, **positive behaviour**, **behaviour violations**, **lateness cases**, **days with records**, **leave days** (no points, no medals) |
| Performance banner («يحتاج إلى دعم ومتابعة…») | One line from the rules below, with the reasons that led to it |
| Indicators: positive count, last evaluation, most repeated, negative count | Last record (with its Hijri date) and most repeated record; the counts are in the statistics |
| Three rings: positive %, negative %, attendance % | The same three rings. The behaviour shares are of the **behaviour records only** (lateness is shown apart and is not behaviour); attendance is of the **recorded school days** |
| Evaluation log: type, count, points, dates | **Behaviour log**: positive behaviour, and each violation by the one chosen from the form's list, with how many times and the dates (each with its Hijri date) |
| Teacher notes | **The school's notes**: the notes and incidents of the file (date, time, kind, text) |
| Attendance table: present, absent with dates, excused / permitted with dates | **Attendance and absence**: present, late, absent, **absent with an excuse the parent sent**, **left with permission** («مستأذن» = the «الاستئذان» cases), each with its dates, then the day by day detail |
| Signatures: teacher, principal | **Student Affairs agent** and **school principal** (the names the school saved in its profile) |

What is left out on purpose: contacts with the parent and visits (they are not about the child's conduct).

## What counts as what

* **Positive** = cases of type «السلوك الإيجابي». **Negative** = «المخالفات السلوكية», grouped by the violation chosen from the list («أخرى» when none).
* **Lateness** = «التأخر الصباحي» and «التأخر عن دخول الحصة», shown apart as a warning. It is not in the positive or negative share.
* **Left with permission** = cases «الاستئذان». **Notes** = «الملاحظات» and «الوقائع والإسعافات».
* **Absent with an excuse** = an absent day that an active excuse of the parent covers (`khotwa_absence_notices`), or whose roll note says the parent was
  told («أبلغ ولي الأمر بالغياب»). It is the parent's notice, not the school's acceptance of it.
* Only **finished** rolls count (`attendance_rounds.completed = 1`) and only cases that are not deleted.

## The summary line

The rules are in `REPORT_RULES` (`lib/student-report-card.ts`); they are the school's judgement to tune, not a Ministry rule:

| Level | When |
|---|---|
| none | nothing recorded in the period |
| support («يحتاج إلى دعم ومتابعة») | at least 2 violations and more violations than positive records, or attendance below 85% (with at least 5 recorded days), or 5 or more unexcused absent days |
| watch («يحتاج إلى متابعة») | any violation, attendance below 90%, 3 or more late days, or 3 or more unexcused absent days |
| excellent | no violation, no lateness, no unexcused absence, attendance 95% or more |
| good | everything else |

Attendance is judged only from 5 recorded days: with fewer, its percentage is still shown but does not change the level. A share with nothing to measure shows a dash.

## Periods

The same as the attendance reports (`docs/ATTENDANCE-REPORTS.md`): the **school year** (the default), a **term**, a **month**, a **week** (Sunday to
Saturday) or **two dates**, never past today, taken from the school's own calendar when it saved one (otherwise the website's approximate dates; the
screen says so). Each report is compared with the period before it (the month before, the term before, a custom range with the equal range before it).

## Who sees what

| | Parent's copy | Staff's copy |
|---|---|---|
| Who | a signed-in parent, for a child on her own grant whose record carries her number | the Student Affairs Agent, and the system administrator inside a school |
| Numbers, shares, log, attendance, signatures | yes | yes |
| What staff typed by hand (case details, the action, a violation typed in «أخرى», roll notes, the notes' text) | **never**: not even read from the database (`'' AS details`) | yes |
| Notes | the date, time and kind only | with the text |
| Detail of an absence | the kind of excuse the parent sent | and the roll note |

The parent's copy is built from the closed lists the forms offer (the violation, the action, the reason, the kind of incident) so it says what happened
without who else was there. A school that wants parents to see more can relax this in `lib/student-report-data.ts`; it is a policy choice, not a limit.

The gateway keeps the **school manager**, the **absence officer** and the **cafeteria** accounts out (`/api/student-report` is Agent-only; `/api/parent/report`
is parents-only). The manager sees the school's reports in the dashboard, not a child's file.

## Routes

| Address | For | Answer |
|---|---|---|
| `GET /api/parent/report?schoolId&studentId[&kind&offset&term&from&to]` | parent | `{card, today, custom, calendar}`; `404` if the school is not one she is linked to or the child is not hers |
| `GET /api/student-report?studentId[&kind…]` | Agent | `{cards:[card], today, custom, calendar}` (an archived student too) |
| `GET /api/student-report?grade&classroom[&kind…]` | Agent | the active students of one class in class-list order, at most **80** (`413` above); for printing together |

`kind` is `week|month|term|year|custom`; `offset` goes back for a week or a month (0, -1, …), `term` is 1 to 4, `from`/`to` are for `custom`. A period that is
not one is `400`, never an empty report. Neither route writes anything, so neither is in the change log.

## Where it is

* **Website, parent**: the tab «تقرير الطالب» in the parent's portal; period controls, print (A4) from the same screen.
* **Website, Agent**: «تقرير الطالب» in the student's profile banner and in the student list's menu; «تقارير الفصل» in the students tab prints a class (A4,
  one student to a page).
* **iPhone, parent**: the chip «تقرير الطالب» in «المتابعة»; the report on screen, and a PDF to print or share.
* **iPhone, Agent**: on a student's page, «تقرير الطالب» and «تقارير الفصل» (the class of an active student), with the same PDF.
* The report is **one card of plain data** (`StudentReportCard`, version 1) that the server builds once (`lib/student-report-card.ts`); the website's
  sheet (`app/student-report-sheet.tsx`) and the phone draw it and work nothing out themselves.

## Tests

* `scripts/test-student-report-card.mjs`: the Hijri dates and clock, the counts, the shares, the log, attendance with excuses and leave, every summary rule, a
  parent's copy without staff's text, the limits, the period parser and the screen's period helper (invented data only).
* `scripts/test-student-report-routes.mjs`: each role at each route, a parent's own children only, finished rolls and undeleted cases, the excuse the parent
  sent, the parent copy carrying none of the secrets (and the SQL that proves it), archived students, bad periods, the school's own calendar, the class print
  and the isolation between schools.
* `scripts/test-ios-app.mjs`: every Swift struct names exactly the fields a real card has, the period words the app sends are the ones the routes read.
* `ios/KhotwaTests/StudentReportTests.swift`: the card, the words, the period query, the store, the PDF's pages.

## Assumptions and choices

* No points, subjects or medals; record counts replace them.
* Lateness is shown apart and is not in the positive or negative share.
* The thresholds above are tunable in `REPORT_RULES`.
* The default period is the school year, from the approximate calendar until the school saves its own.
* The parent's copy hides all staff free text.
* The school manager and the absence officer do not get the report (a possible next step, with their own rules).
* A class print is one class of at most 80 students.
