# «مركز اليوم» — the redesigned Student Affairs home page (first step of the redesign)

The top of the home page of the Student Affairs agent. It answers three questions the moment the page opens: *how is today going*,
*what needs me next*, and *am I on track*. The older shortcuts, counters, follow-up list and recent cases stay below it, unchanged.

Rules and numbers: `lib/home-insights.ts` (pure, tested). Screen: `app/home-command.tsx`. Styles: `app/home-command.css`.
Tests: `scripts/test-home-insights.mjs` (114 checks) and `scripts/test-home-contrast.mjs` (WCAG pairs). No migration, no new route:
everything is worked out in the page from the records it already loads.

## What is on the page

* **Hero**: a greeting by time of day with the agent's first name, today's date (Gregorian and Hijri, Riyadh time), one sentence on how the
  day stands, the **recording streak**, and a **progress ring** with the day's goals.
* **Four numbers**: attendance today (with a sparkline of the last school days and the change against the school day before), absent today,
  late today, and classes recorded (a bar). Each opens the attendance page.
* **Smart alerts**, most important first, each with a word for how serious it is (*عاجل / يحتاج انتباهك / للعلم / ممتاز*), a line of detail
  and a button that goes straight to the work.
* **Recent school days**: absence and lateness as a share of what was recorded, one axis, two lines told apart by dash and marker shape,
  a tooltip on hover **and on keyboard focus**, a legend, and «عرض كجدول» for the same numbers as a table.
* **Class board**: every class with a word on whether its attendance is recorded and how many were absent.

## How the numbers are worked out

* **Recorded** means a *finished* (approved) round. A draft round and a student not yet marked are never counted. A rate is a share of
  what was recorded, shown as «—» (never 0) when nothing was.
* **School days** are Sunday to Thursday. A day nobody recorded is not a school day for the trend.
* **Streak**: school days in a row on which *every* class with active students was recorded, counted back from today. Today is never held
  against the agent while it is still in progress. A school day nobody recorded at all is taken to be a holiday and skipped, so a public
  holiday does not end the run; a day with only some classes recorded does.
* **Long absences**: a student absent on every recorded school day up to the latest one, three days or more. A day with no mark for him is
  skipped, a present or late day ends the run. Only runs whose follow-up has not started (no follow-up, or open with no contact yet) are
  an alert.
* **Alert levels**: classes still waiting are a note before school starts, *needs attention* until 90 minutes after the start time in the
  school's settings (default 07:15), then *urgent*. A long absence of five days or more is urgent. Open cases older than three days,
  waiting leave requests, parent messages and visitors follow. A quiet day shows one positive note instead of an empty list.
* **Day goals** (each worth the same): all classes recorded (a share of classes), no leave request waiting, no long absence waiting for
  contact, no open case older than three days. The ring is their average. At the weekend the class goal is left out.

## Identity

An original look in the spirit of the Saudi educational platforms, not a copy of any: deep Saudi green, a desert-gold accent, white cards, a
quiet eight-point-star lattice in the hero (plain geometry), generous rounded cards and one calm motion language (a rise on entry, the ring
drawing, the lines revealing). **No ministry, Noor or Madrasati emblem, logo or wordmark is used or imitated.** Text keeps the existing Naskh
face; swapping to another family later is one variable.

## Accessibility and motion

* Colour never carries a meaning alone: every state has a word or an icon; the two chart lines differ by dash and marker shape.
* Every chart value is in the tooltip, the legend and the table view; the SVGs have titles that read the numbers aloud.
* Animations stop under «reduce motion»; forced-colours mode keeps borders and the ring.
* `scripts/test-home-contrast.mjs` fails if a text pair on the hero, the alerts or the chips drops under 4.5:1. The chart colours were checked with
  the data-visualisation palette validator (the absence rose is 2.99:1 on white, which the validator flags; it is the one mark allowed under 3:1
  because the legend, the tooltip and the table view give every value in words).

## Assumptions to confirm

* The streak treats a school day with no recording at all as a holiday (it is skipped, not a break).
* The progress ring weights the four goals equally.
* "Urgent" starts 90 minutes after the school start time, and an old open case is one older than three days.
* The trend runs left to right (older to newer) inside the Arabic page, as in the attendance reports.
* Colours and the greeting follow the existing text-size setting; the greeting uses only the first word of the signed-in name.

## The landing strip («نبض اليوم»)

On the first screen the agent sees («بماذا نبدأ اليوم؟») a slim strip sits above the search: the progress ring, the greeting and the day's sentence,
up to three of the most pressing alerts as buttons (each goes straight to the work) and a button into «مركز اليوم». It shares every number with
the home page through `dayView` in `lib/home-insights.ts`, so the two never disagree. `TodayPulse` in `app/home-command.tsx`.

## The attendance page in the same look

`app/attendance-meter.tsx` and `app/attendance-identity.css`. Nothing in the roster's logic changed; the panel only renders one extra component and
the stylesheet restyles what it already drew.

* **Class meter** above the counts: the share present (late students are present) as a large number, one bar split into on time / late / absent
  (three shapes in the legend, and the bar has a text equivalent), and a «حضور كامل» badge when nobody is absent.
* **Count pills** for the students, present, late and absent (each with its word), and the draft/saved state.
* **Compact student cards**: an initial, the name and the state in a row with an accent edge, so a class of 25 fits on about two screens instead of
  six; one column on a phone. A card's state is told by its edge, its initial colour *and* its word.
* Printing is untouched (the meter is screen only).

## The bell in the top bar («التنبيهات والإشعارات»)

`app/alert-bell.tsx`. A bell next to the language switch on every page, on a phone too. Its badge is the number of things waiting (the alerts of the day
other than the positive note, plus one for unread notifications), its colour is the most serious level among them (`topSeverity`), and the level is also
in its label for screen readers. It opens a panel with the same alert cards as «مركز اليوم» (each with a button to the work), the unread-notifications
row (opens the notifications page) and a button into «مركز اليوم». Escape or a press outside closes it, and Escape puts focus back on the bell. An urgent
level makes the bell swing now and then (not under reduced motion). On a phone the panel is a sheet under the top bar.

The home page, the landing strip and the bell share one hook, `useDayView`, which ticks once a minute and calls `dayView`; the dashboard passes the
records themselves (not copies), so the numbers are recomputed only when the data or the minute changes.

## What comes next (not in this change)

The same look for the follow-up list and the students list (both already clean in the agent shell). The phone already has its bottom bar. Each is its own change.
