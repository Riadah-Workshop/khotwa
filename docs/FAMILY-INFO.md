# Emergency contacts and parent notes — «الطوارئ والملاحظات» (Parent Portal → school and cafeteria)

A parent tells the school **who to call** about his child (the mother, the father, other family members) and **what the school should
know** (a health condition, an allergy, a diet, a mental or learning need, a social or family circumstance). **Student Affairs reads
all of it** in the student's file. The **cafeteria (Fushati) agent** reads **only the notes the parent chose to share with the
cafeteria**, at the counter, when the child's card is scanned.

Rules: `lib/family-info.ts` (pure, tested). Parent route: `app/api/parent/child-info/route.ts`. School route:
`app/api/child-info/route.ts`. Cafeteria: the `lookup` answer of `app/api/fushati/route.ts` (`parentNotes`) and the box in
`app/fushati/fushati-dashboard.tsx`. Screens: `app/parent/child-info.tsx` (a tab on every child's page), `app/family-info-panel.tsx`
(the page «ملاحظات الأسر» under *Communication* with the number of unread notes on the menu, and the panel «ما أضافه ولي الأمر» in the
student's file). Migration: `drizzle/0051_family_info.sql`. Test: `scripts/test-family-info.mjs`.

## Emergency contacts

* A **name**, a **relation** (father, mother, brother, sister, grandfather, grandmother, uncle or aunt, driver, or «قريب آخر» with the
  relation written) and a **phone number**: 8 to 15 digits, Arabic-Indic digits are read, `+` or `00` for a number from abroad.
* **Up to six** a child; the same number is not added twice for the same child.
* **«أضفها أيضًا لأبنائي الآخرين»**: one contact can be added for several of the parent's children at once (up to ten, any school he is
  linked to). Every child named has to be his own, or nothing is added; a child who already has the number, or whose six are full, is
  skipped and the parent is told how many.
* Student Affairs sees them in the student's file with a **tap-to-call** number. The parent's own account phone is never in the lists.

## Notes

* A **kind** (health, allergy, diet, mental, learning, social, family, other) and **words** (3 to 1000 characters). **Up to 20** a child.
* **«مشاركة هذه الملاحظة مع المقصف»**: the parent's own tick, **per note**. It starts ticked for **allergy** and **diet** (what a food counter
  needs) and unticked for everything else; the parent can change it for any note, and unticking removes the note from the counter at once.
* **Student Affairs** sees every note, with the new and changed ones first («جديدة», a number on the menu). **«قرأتها»** marks them read; the
  first reader's name is kept and the parent sees «اطلعت عليها المدرسة». Changing a note makes it new again. The school manager does not see
  the notes; a view-only account can read but not mark.
* The parent can **change or delete** his notes and contacts at any time.

## Files on a note

A note can carry up to **3 files** (a medical report, an allergy letter), PDF or JPG up to 2 MB each. They are kept privately, shown to Student Affairs
and the school manager with the note, and are **never shown to the cafeteria**: the counter box still shows only the kind and the words of the notes the
parent ticked to share. Deleting a note deletes its files. See `docs/FAMILY-PORTAL.md`.

## What the cafeteria sees

At the counter, after the agent scans a child's card, the screen shows a box **«ملاحظات ولي الأمر للمقصف»** with the **kind and the words** of the
notes that child's parent shared, and nothing else: no other note, no emergency contact, no phone, no school record. The same holds for the
cafeteria administrator. A cafeteria person cannot read the school's or the parent's routes.

## Who may add what

Only a signed-in parent, only for a child who is **active in the school**, whose parent grant names him and whose record **carries this parent's own
phone number**, in a school the parent is linked to; re-checked on every request. A number that changed hands takes the old parent's rows off his
list and refuses his changes. At most **60 additions a day** over all children.

## What is deleted with a student or a school

Deleting a student deletes his contacts and notes; deleting a school deletes all of its rows (`lib/parent-data.ts`).

## What this does not do

* The notes are the parent's words, not the school's record: they are **not merged** into the school's own care notes
  («الرعاية والتواصل للطوارئ», which Student Affairs writes and imports) and do not change them.
* Nothing is sent to the parent when Student Affairs reads a note beyond «اطلعت عليها المدرسة» on his screen.
* The iPhone app has the parent's side («المتابعة» → «الطوارئ والملاحظات»: add and delete for the chosen child). Changing an item, and adding one to several children at once, are on the website only; the school's list and the cafeteria's counter box are not in the app.
