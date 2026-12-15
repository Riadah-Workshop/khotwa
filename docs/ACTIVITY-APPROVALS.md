# Activity approvals — «موافقة الرحلات والأنشطة» (school → Parent Portal)

Until now the agent **printed a paper** for every trip, project or activity, the child carried it home, and the signed paper came back (or
the answer was recorded by hand from WhatsApp). Now the school can **send the trip to the parents** with everything they need to decide —
the **price**, the **place**, the **times**, the **supervisor**, **what to bring** and **how to pay** — and each parent **accepts or declines
for his own child**. A decline says **why**: the price, the kind of activity, or another reason. The answer is written back to the school's
own trip list, so the paper form and the app end in the same place.

Rules: `lib/activity-offers.ts` (pure, tested). School route: `app/api/activity-offers/route.ts`. Parent route:
`app/api/parent/activities/route.ts`. Screens: `app/activity-offer-panel.tsx` (Student Affairs, under the trip on «موافقات الرحلات
والأنشطة») and `app/parent/activities.tsx` (parent, the tab «الرحلات والأنشطة» on every child's page, with the number of offers waiting).
Migration: `drizzle/0050_activity_offers.sql`. Test: `scripts/test-activity-offers.mjs`.

## What Student Affairs does

1. Makes the trip, project or activity as before (title, place, day, meeting / departure / return times, supervisor, details, the children).
2. Opens it in the saved list and, under it, fills **«إرسال لأولياء الأمور للموافقة»**: the **cost in riyals** (0 = free), **how to pay**,
   **what the child brings** and, if she wants, **the day she wants the answers by**. The place, times, supervisor and details are taken
   from the trip itself.
3. **«إرسال لأولياء الأمور»**. Each parent gets a message in his inbox (and a phone push, below). The school is told how many were sent and
   how many children were **left out because their record has no usable parent number**: the paper form stays for them.
4. Watches **who answered**: waiting / approved / declined, and for each decline the reason (price, kind of activity, other, with the
   parent's note). **«تذكير من لم يرد»** reminds the parents who have not answered (once a day). **«إلغاء الإرسال»** takes the offer back.

Rules for the school:

* Only a trip that is **open and not yet carried out**, whose day is **after today**, can be sent. One **open** offer per trip; to change the
  price or the details, **cancel and send again** (parents are told both times).
* The price is **0 to 5000 riyals**, at most two decimals (a slip such as «10000» is refused rather than sent to every family).
* **Cancelling** an offer tells the parents, and the answers that came **through the app** are cleared in the school's list (a paper answer
  recorded by hand is **not** touched). The trip can then be sent again.
* The details a parent sees are **copied when the offer is sent**, so they stay as he saw them if the trip is edited later.
* The family's phone is not in what the school's screen shows.

## What the parent does

* Opens the tab **«الرحلات والأنشطة»** on his child's page (a number on the tab says how many wait for him) and sees the title, day, place,
  meeting / departure / return times, supervisor, **cost**, how to pay, what to bring, the details and the answer day.
* **«موافق»**, or **«غير موافق»** with a **reason**: «السعر غير مناسب», «نوع النشاط غير مناسب» or «سبب آخر» (this one has to be written; the
  others take an optional note).
* **Changes his mind** until **the day before** the activity: the old reason goes away and the school's list follows. On the day itself the
  answers close («جاء يوم النشاط»).
* An offer the school took back stays on his list as «ألغتها المدرسة» for two weeks; a finished one stays a week.
* Sees an offer only for a child **on his own grant** whose record **carries his own phone number**, in a school he is linked to; re-checked on
  every request. A number that changed hands stops seeing the offer.

## Where the answer lands

The parent's answer is written to the school's `school_trip_students` row (`response` approved / declined, `source` **`app`**, the reason in `notes`, `actor` «ولي الأمر (التطبيق)», the row's revision moved), so «موافقات الرحلات والأنشطة», the printed
sheet, the attendance of the activity and the reports all read one place. If the school has already closed the trip the parent is told
«أغلقت المدرسة هذا النشاط» and nothing is saved on either side. Staff can still record or correct an answer by hand («ورقي», «واتساب», «أخرى»);
the three sources the school can type are unchanged (the iPhone app sends the same ones), and `app` is set only by the parent's own answer.
A backup that holds such a row restores it.

## Notifications

One inbox message per child (category `activity`, naming the child, the activity, the day and the price) and **one phone push per parent
phone**: «رحلة أو نشاط — لديك نشاط بانتظار موافقتك». The push names no child and no place (a lock screen must not), and uses the existing
`notice` kind, so every app version already opens the inbox for it. A reminder and a cancellation send the same way. The offer and the
answers are saved whether or not the notification can be delivered.

## What is deleted with a student or a school

Deleting a student deletes his answers; deleting a school deletes its offers and all answers (`lib/parent-data.ts`). The school's own
trip list is unaffected by the offer tables and is deleted with the school as before.

## What this does not do

* **No payment.** The cost and how to pay are information; the school collects the money as before.
* A child whose record has **no usable parent phone**, or whose parent has **no account**, is not reached: he stays on the paper form and
  shows as «بانتظار الرد» until the school records the answer by hand.
* The iPhone app has the parent's side («المتابعة» → «الأنشطة»: approve, or decline with the reason); the school's side (sending, reminding, cancelling) is on the website only.
