# Absence excuses and notices — «تقديم عذر غياب» (Parent Portal → school)

A parent sends the school an **absence excuse** for a child, in the same steps as Madrasati's «تقديم عذر غياب» (the picture the owner sent on 20 Dec 2026):

1. choose the child from the list of her children (**اسم الطالب \***);
2. choose the **kind of absence** (**نوع الغياب \***), for example «إجازة مرضية»;
3. choose the **start and end date** (**تاريخ البداية \***, **تاريخ النهاية \***), each shown with its Hijri date;
4. **attach the report** (one PDF or JPG up to 2 MB, with a ✕ to take it off before saving) and write the **reason** — the reason is optional (**سبب الغياب (اختياري)**);
5. press **حفظ**: the request is saved together with its report and is «**قيد المراجعة**» (under review) until Student Affairs has read it.

Two rules from the picture: **a past absence can be excused within 5 school days of the day of absence, and a future absence can be announced.**
Student Affairs sees the requests **in the morning**, the **absence officer's class list** already shows those children absent, and **nobody has to phone the family**.

This is not the leave request («استئذان», `docs/LEAVE-REQUESTS.md`): a leave asks for a child to **leave during** the school day and waits for an answer.
An absence excuse **informs**; the school reads it, and that reading is the review the parent sees (there is no accept / decline).

Rules: `lib/absence-notices.ts` (pure, tested). Parent routes: `app/api/parent/absence/route.ts` (the request and its report in one call) and `…/file/route.ts`
(open the report; add one to a saved request). School route: `app/api/absence-notices/route.ts`. Screens: `app/parent/absence-notice.tsx` (parent, a tab on every
child's page and a button on his card), `app/parent/excuse-file.ts` (the report is checked, and a big JPG shrunk, in the browser) and `app/absence-notices-panel.tsx`
(Student Affairs, «إبلاغات الغياب» under *Communication*, with the number of unread notices on the menu). Migration: `drizzle/0049_absence_notices.sql` (unchanged:
no new column was needed). Tests: `scripts/test-absence-notices.mjs`, `scripts/test-ios-app.mjs`.

## What the parent can do

* Pick **the child**, the **kind of absence** (hospital or clinic appointment, **sick leave**, travel, family matter, another reason), **the first and the last day** (the
  same day for one day) and optionally **one report** and **the reason** (up to 500 characters; **never required**, for any kind). The form shows the Hijri date
  (Umm al-Qura, «1448/07/06») under each date.
* The report is **one PDF or one JPG up to 2 MB**, the type read from the file's own bytes (a PNG, a WebP or a page renamed «.jpg» is refused). On the website a JPG over 2 MB is
  shrunk in the browser (longest side 1800 px) before it goes; the iPhone app does the same and also turns a photo from the camera roll into a JPG. A PDF over 2 MB is refused.
  The report is sent **in the same request** as the days, so a saved request never waits for a file that did not arrive, and a refused request leaves no file in storage.
* The days must be **school days** (Sunday to Thursday, no official holiday) at both ends, from the **earliest day that can still be excused** up to the **30th school day**
  after today. Friday, Saturday and holidays do not count against the limits, so a long holiday does not shorten what a parent can plan. A Thursday to a Sunday is two
  school days (the weekend between is inside).
  * **Past absence:** the earliest day is the day from which **five school days or fewer** have passed (the absence day itself does not count, today counts when it is a school day).
    An absence on Sunday 13 Dec can be excused until Sunday 20 Dec; one on Thursday 10 Dec only until Thursday 17 Dec. A holiday in between does not use up the five days.
  * **Future absence:** up to the 30th school day (the owner's earlier rule, kept).
  * A request may start in the past and run on into today or later.
* **Save** puts the request **«قيد المراجعة»**. When Student Affairs has read it the parent sees **«تمت المراجعة»**; a request she took back reads **«ملغى»**.
* **Take a request back** until its last day: before its first day the whole request is cancelled (and its report deleted); once it has **started** the button becomes «إنهاء الغياب»:
  the days still to come are taken back and the days already gone **stay on record**. A request for days that are all gone has nothing left to take back.
* See her own requests (all her children, with the child's name) and those that ended in the last week or within the five-school-day window, with the kind, the days with their
  Hijri dates, the reason, the report and the state.
* Send at most **20 requests a day** (all children together). A child has **one request for a day**: an overlapping one is refused («عدّل الإبلاغ الموجود أو ألغه»).

The server still understands moving a request to other days (`update`), adding a report to a saved request and taking it off (`remove_file`); **the screens no longer offer them**
(they are not in the picture), so a wrong request is taken back and sent again. They can be removed from the route in a later clean-up if the owner agrees.

A request is accepted only for a child who is **active in the school** and **whose record carries this parent's own phone number**, in a school the parent is linked to through the
platform's own records. Re-checked on the server on every request.

## What Student Affairs sees and does

* **«اليوم»**: the notices that cover today (or another day, `?day=`), by class and name, unread first, with the kind, the reason and the report (opens in a new tab, as a download).
* **«السابقة»** (`?scope=past`): the **excuses for days already gone** that a parent may still send (the last five school days), unread first and newest first. Without it an excuse
  for a day gone would be in no list. The number on the tab counts the unread ones; **the number on the menu counts them together with today's** (`?count=1` answers
  `{today, unseen, past}`: `unseen` is today's unread and the past excuses' unread together, `past` is how many of those are past excuses).
* **«القادمة»**: the notices that start later.
* **«قرأته»** / **«تعليم الكل كمقروء»**: marks notices as read; the first reader's name is kept and the parent sees «تمت المراجعة».
* The family's phone is not in the list (the student's own record has it); a child who is no longer an active student drops out.
* A view-only account (the school manager's look at Student Affairs) can read but not mark.
* The same three lists are in the iPhone app («More» → «إبلاغات الغياب»).

## How it removes the phone call

* **Attendance round (Student Affairs).** A child with a notice for the date starts the round **absent**, with the tag «أبلغ ولي الأمر».
  What was already saved for the child is never overridden.
* **Absence officer** (`docs/ABSENCE-OFFICER.md`). His class list shows the child **absent** with a flag (and nothing about the reason: no kind,
  no note, no phone). **The officer's first write to the class saves them** as absent with the note «أبلغ ولي الأمر بالغياب», and
  **closing the class keeps them absent** instead of turning every unmarked child into «present». If the child came after all, the officer marks
  him present and that wins. The parent is **not** sent the «your child was marked absent» push for a child the parent had announced.
* **Absentee list / notices to families.** A record carrying that note reads **«ولي الأمر أبلغ المدرسة — لا حاجة للتواصل»** and is **not
  counted as waiting for a notification**. A confirmed message still shows as sent.

## What is deleted with a student or a school

Deleting a student (administrator tool) deletes his notices and their attachments; deleting a school deletes all of its notices and
attachments (`lib/parent-data.ts`, which the next parent features join). Attachments live in R2 under
`absence-notices/<school>/<notice>/<random>` and are served only to the parent who owns the notice and to that school's own staff.

## Rolling out

Apply migration **0049** (done by the redeploy; **this change adds no migration**). Until it is applied the parent and staff screens answer an error and the absence officer's
list is unchanged (a missing table counts as «nobody is notified»). Server health names `khotwa_absence_notices` if it is missing.
Reports saved before this change (PDF, PNG, JPEG, WebP up to 8 MB) stay as they are and can still be opened; the new limit applies to new reports only.

## Assumptions to confirm

* **«Within 5 school days of the day of absence»** is read as: the absence day does not count, today counts when it is a school day, so an absence on a Sunday can be excused until
  the Sunday after. If Madrasati counts the absence day as the first of the five, change `ABSENCE_LIMITS.pastSchoolDays` to 4.
* **«قيد المراجعة» ends when Student Affairs reads the request.** There is no accept or decline, and the excuse does **not** change the attendance record: a child already marked absent
  stays absent (with the parent's request beside it), because the site has no «excused» status and every report would have to learn it. An accept / decline step is a possible next step.
* **The reasons of absence** stay the five of the first version (hospital or clinic appointment, sick leave, travel, family matter, another reason); «sick leave» is the name of the picture's
  example. Madrasati's own list of kinds is not in the picture; if it differs, the five names are one table (`KIND_LABELS`) but the database allows only these five.
* «Up to 30 school days» ahead and 20 requests a day are kept from the first version (the picture does not forbid them).
* The Hijri date is **shown** under each date; the date is still picked as a normal (Gregorian) date and stored as such.
* The school manager does not see the notices (Student Affairs and the administrator inside a school do).
* A past absence is excused for days the attendance round may already have recorded; nothing in the round changes.
