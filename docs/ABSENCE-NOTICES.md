# Absence notices — «إبلاغ غياب» (Parent Portal → school)

A parent tells the school that a child **will be away** for a day or a run of school days and says **why**: a hospital or clinic
appointment, illness, travel, a family matter, or another reason (which has to be written). A medical report or a ticket can be
**attached**. Student Affairs sees the notices **in the morning**, the **absence officer's class list** already shows those children
absent, and **nobody has to phone the family**.

This is not the leave request («استئذان», `docs/LEAVE-REQUESTS.md`): a leave asks for a child to **leave during** the school day and waits
for an answer. An absence notice **informs**; there is nothing to approve.

Rules: `lib/absence-notices.ts` (pure, tested). Parent routes: `app/api/parent/absence/route.ts` and `…/file/route.ts` (the attachment).
School route: `app/api/absence-notices/route.ts`. Screens: `app/parent/absence-notice.tsx` (parent, a tab on every child's page and a button
on his card) and `app/absence-notices-panel.tsx` (Student Affairs, «إبلاغات الغياب» under *Communication*, with the number of unread
notices for today on the menu). Migration: `drizzle/0049_absence_notices.sql`. Test: `scripts/test-absence-notices.mjs`.

## What the parent can do

* Pick **the first and the last day** (the same day for one day), the **reason**, an optional **note** (up to 500 characters; required for
  «سبب آخر») and an optional **attachment** (PDF, PNG, JPEG or WebP, up to **8 MB**; the type is read from the file's own bytes).
* The days must be **school days** (Sunday to Thursday, no official holiday) at both ends, from **today** up to the **30th school day**
  after today. Friday, Saturday and holidays do not count against the 30, so a long holiday does not shorten what a parent can plan. A
  Thursday to a Sunday is two school days (the weekend between is inside).
* A notice may be made **on the same morning** (today) at any hour.
* **Change** (other days, another reason, a new note, a new attachment) **until the first day starts**. A changed notice is new to
  Student Affairs again.
* **Cancel** until the last day. Before its first day the whole notice is cancelled (and its attachment deleted). Once it has **started**
  the button becomes «إنهاء الغياب»: the days still to come are taken back and the days already gone **stay on record**.
* **Add, replace or remove the attachment** at any time while the notice is not finished.
* See her own notices (and those that ended in the last 7 days) with what each button may do and whether the school has read it.
* Send at most **20 notices a day** (all children together). A child has **one notice for a day**: an overlapping one is refused
  («عدّل الإبلاغ الموجود أو ألغه»).

A notice is accepted only for a child who is **active in the school** and **whose record carries this parent's own phone number**, in a school
the parent is linked to through the platform's own records. Re-checked on the server on every request.

## What Student Affairs sees and does

* **«اليوم»**: the notices that cover today (or another day, `?day=`), by class and name, unread first, with the reason, the note and
  the attachment (opens in a new tab, as a download). **«القادمة»**: the notices that start later.
* **«قرأته»** / **«تعليم الكل كمقروء»**: marks notices as read; the first reader's name is kept and the parent sees «اطلعت عليه المدرسة».
* The family's phone is not in the list (the student's own record has it); a child who is no longer an active student drops out.
* A view-only account (the school manager's look at Student Affairs) can read but not mark.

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

Apply migration **0049** (done by the redeploy). Until it is applied the parent and staff screens answer an error and the absence officer's
list is unchanged (a missing table counts as «nobody is notified»). Server health names `khotwa_absence_notices` if it is missing.

## Assumptions to confirm

* «Up to 30 school days» is read as: a notice may reach the **30th school day after today**.
* A notice for **today** may be made at any hour; once its day has started it can be taken back but not moved.
* The reasons are the five above; «سبب آخر» needs words.
* An absence the parent announced is still an **absence** in the reports (status absent), marked with the note; it is not turned into an
  «excused» status, because the site has none and every report would have to learn it.
* Only one attachment per notice.
* The school manager does not see the notices (Student Affairs and the administrator inside a school do).
* The iPhone app has the parent's side («المتابعة» → «إبلاغ غياب»: tell the school, see the notices, cancel one). The attachment and moving a notice to other days are on the website only.
