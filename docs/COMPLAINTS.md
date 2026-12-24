# Complaints — «الشكاوى» (Parent Portal → Student Affairs, one ticket, one conversation)

A parent tells Student Affairs that something happened to his child: **the child was hit**, **someone said bad words to him**, bullying or
repeated harassment, belongings taken or damaged, a safety worry, anything else. The agent **investigates and replies on the same ticket**; the
parent can answer back; either side can close it. Nothing is printed, and nobody has to phone.

Rules: `lib/complaints.ts` (pure, tested). Parent route: `app/api/parent/complaints/route.ts`. School route: `app/api/complaints/route.ts`.
Screens: `app/parent/complaints.tsx` (a tab «الشكاوى» on every child's page, with a badge for a reply he has not opened) and
`app/complaints-panel.tsx` (the page «الشكاوى» under *Communication*, with the number of tickets waiting for the school on the menu). Migration:
`drizzle/0052_complaints.sql`. Test: `scripts/test-complaints.mjs`.

## The parent's side

* **New complaint**: what happened (hit, bad words or verbal abuse, bullying, belongings, safety, **school transport** — the bus, the driver, the stop —, other), the explanation (10 to 2000
  characters), and optionally the day it happened (a real day, not in the future), the place and who was involved as the child knows them.
* **The ticket**: status, the conversation (his own messages and the school's replies), a box to write back, and **«تم حل المشكلة — إغلاق»**.
* He is told about a reply in the app's inbox and by a push on his phone. The push names no child and says nothing about what happened; the
  inbox entry names the child and says that the school replied, started the investigation or closed the ticket, never what it found.

## Student Affairs' side

* A new ticket, or one the parent wrote on again, is **«جديدة»** and counted on the menu. Opening it marks it read.
* **«بدء التحقيق وإبلاغ ولي الأمر»** sets the ticket to *being investigated* and tells the parent.
* **The reply** is written on the ticket; the agent chooses what the ticket becomes: *answered* (the parent can write back; this is the default),
  *still investigating*, or *closed*. The parent is told.
* **Private notes** («ملاحظة داخلية»): what the agent did (spoke to the students, the break supervisor…). The parent **never** sees them, they
  do not change the status, the count or the unread marks. Up to 50 a ticket.
* **«إغلاق دون رد»** closes the ticket after a question in the page's own bar.
* The school's reply asks the agent not to name other students; the parent's «who was involved» is visible to Student Affairs only.

## Statuses

`open` (waiting for the school) → `investigating` → `answered` → `closed`.
A reply of the parent on an *answered* ticket puts it back to **open**; on an *investigating* one nothing changes. A **closed** ticket takes no more
messages from either side: the parent opens a new one.

## Limits

* A parent opens at most **5 tickets a day** and writes at most **40 messages a day**; a child has at most **5 tickets not closed** at once; a
  ticket holds at most **200 messages** (the parent's and the school's) and **50 private notes**.

## Who may do what

Only a signed-in parent, only for a child who is **active in the school**, whose parent grant names him and whose record **carries this parent's own
phone number**, in a school linked to the parent; re-checked on every request, so a number that changed hands takes the old parent's tickets off his
list and refuses his changes. Student Affairs and the administrator (inside a school) see only their own school's tickets; the school manager, the
absence officers and the cafeteria's people reach neither route. A view-only account cannot write.

## What is deleted with a student or a school

Deleting a student deletes his tickets and their messages; deleting a school deletes all of its rows (`lib/parent-data.ts`).

## What this does not do

* A ticket can carry **photo or PDF attachments** (up to 3 files, each at most 2 MB) added by the parent; Student Affairs opens them from the ticket. The
  school's reply has no attachment. See `docs/FAMILY-PORTAL.md`.
* The iPhone app has the parent's side («المتابعة» → «الشكاوى»: open a complaint, read the replies, write back, close it). The school's side (the complaints page, replies and private notes) is on the website only.
* A complaint about a **staff member** is not a separate kind: a parent writes it as «شكوى أخرى», and it reaches the Student Affairs Agent like
  any other. If the school wants those to go to the manager instead, that is a separate decision.
