# Attendance and absence reports («تقارير الحضور والغياب»)

A page for the Student Affairs Agent (and the system administrator inside a school) with statistics and charts for any period,
a detailed mode with names and a brief mode without, and three kinds of comparison.

Rules: `lib/attendance-stats.ts` (pure, tested). Route: `app/api/attendance-report/route.ts`. Screens:
`app/attendance-report-panel.tsx` (page) and `app/attendance-report-charts.tsx` (charts), styles `app/attendance-report.css`.
Test: `scripts/test-attendance-reports.mjs`. No migration: the school calendar is one row in the school's own `settings` table.

## What it shows

* **Period**: a week (from Sunday), a month, a term, the school year, or any two dates (up to 400 days). A period never reaches past
  today. The arrows go back week by week or month by month.
* **Selection**: the whole school, chosen grades, chosen classes (a grade with no class chosen counts whole), or chosen students.
* **Numbers**: attendance rate, absence rate, days of lateness, how many students were absent at least once, how many school days
  were recorded. Rates are shares of what was *recorded*: `present + late + absent`. A student who is not yet recorded ("unmarked") is
  never counted, and a day nobody was recorded on is not a school day. A rate is shown as «—», never 0, when nothing was recorded.
* **Charts**: how the recorded days split (present / late / absent), absence and lateness over time (by day for a short period, by
  week for a term, by month for a year), absence by weekday, how many students have how many days of absence, grades, and classes
  ranked from the worst. Each chart has a tooltip (also on keyboard focus), a legend, and a «عرض كجدول» switch to the same numbers.
  Printing replaces colours with hatching.
* **Notes** under the numbers, worked out from them and naming no student (the lowest and highest class, the day of the week with
  most absence, how many students missed 6 days or more, whether absence is rising or falling).

## Detailed and brief

* **Detailed**: adds the students table (most absent first, searchable, with a button to compare a student against himself) and
  the «طلاب محددون» selection.
* **Brief**: counts and charts only. **No name or student id is read from the database, put in the answer, or sent to the page.** The
  route does not select the name column, the answer has no `students` key, and `briefOnly()` removes it again at the end whatever
  the route did. A brief report cannot be asked about chosen students (that would be a report about one person).

## Comparisons

1. **Class against class**: two to four classes of the current report, the three rates side by side.
2. **Period against period**: the current period against another (by default the one before), the same selection. A verdict
   (better / steady / worse, fewer absences is better; a tenth of a point is "steady"), a chart, and a table of every class recorded in
   both, the one that slipped first.
3. **A student against himself** (detailed only): one student in two periods.

## Export and print

«تصدير الفصول» (an `.xlsx` of the classes) and, in detailed mode, «تصدير الطلاب». «طباعة» prints the page you are on with the school
heading, the period and the selection.

## The school calendar

The term and year reports need dates. Until the school saves its own in the «التقويم الدراسي» tab, the page uses an
**approximate** calendar: the school year 1 August to 31 July around today, in three terms of about four months. **These dates are an
assumption, not the Ministry's calendar**, and the page says so. Days with nobody recorded never count, so a generous start costs
nothing. A saved calendar needs a year and one to four terms inside it, in order and not overlapping. When the saved school year is over,
the default for the new year is shown with a warning that the saved one is out of date. Saving and resetting are for Student Affairs;
every other role is refused.

## Access and privacy

* Student Affairs and the administrator inside a school only (the gateway's STAFF set). The manager, the absence officer, parents and
  the cafeteria roles are refused. The school is the signed session's, never the request's.
* Every value in the request is checked (dates, one kind of selection, limits on how many grades, classes and students) and every value
  reaches the database as a bound parameter, never written into the SQL.
* A school with more than 3000 students in the chosen selection is asked to choose a grade or class.
* No guardian, phone or note is ever in a report.

## Assumptions to confirm

* Rates are of what was recorded (not of all enrolled students), counted in student-days.
* The default calendar above, until the school saves its own.
* The weekday chart and the trend run left to right (older to newer, Sunday to Thursday) inside the Arabic page.
