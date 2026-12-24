# Family portal — custody record, files on notes and complaints, ideas box («الحالة الاجتماعية والحضانة» · «الأفكار والتواصل»)

The parent already had attendance, leave, complaints, the child's notes («معلومات عن الطالب») and the report card. This adds the things a school
needs to know about a child's family and a place for the parent to speak to the school beyond a complaint:

1. **Family situation and custody deed** — are the parents together, divorced, separated, one deceased; who holds custody or guardianship; the deed
   (صك حضانة / ولاية) as a PDF or JPG; who may collect the child and who may not.
2. **Files on the child's health and food notes** — a medical report or an allergy letter next to the note the parent already writes.
3. **Ideas and contact** — an ideas box (school, transport, cafeteria, activities, communication, other) and a «request contact with the school»,
   answered by Student Affairs on the same screen.
4. **Photos on complaints**, and a new complaint kind **«النقل المدرسي»** (the bus, the driver, the stop).

Financial status was **not** built (it was not selected).

Rules: `lib/family-portal.ts` (pure, tested). Storage helpers: `lib/family-files.ts`, `lib/family-read.ts`. Migration: `drizzle/0059_family_portal.sql`.
Test: `scripts/test-family-portal.mjs`.

## The parent's side

Screens `app/parent/family-status.tsx` (tab «الحالة الاجتماعية والحضانة»), `app/parent/ideas.tsx` (tab «الأفكار والتواصل»),
`app/parent/family-files.tsx` (the file list with attach and remove, used on the deed, on a note and on a complaint). Route:
`app/api/parent/family/route.ts`, files `app/api/parent/family/file/route.ts`.

* **Custody record** — one per child: the parents' situation, who holds custody (both, mother, father, **a guardian**, whose name is then required),
  the deed's details (number, court, date), and the pick-up rule in words. Saving the same thing again changes nothing and keeps the verification;
  any change, and any file added or removed, sends the record back to **«بانتظار مراجعة المدرسة»**. The parent can delete the record (its files go).
* **The deed** — up to **3 files**, each a PDF or a JPG of at most **2 MB**. The type is read from the file's own bytes, not from its name.
* **Notes** (health, food) — the existing screen; each note now takes up to 3 files, labelled «لا يراها المقصف».
* **Complaints** — a photo or PDF can be attached while writing the complaint and later on the open ticket; a closed ticket takes none.
* **Ideas** — an area, a title (3–80 characters) and the words (10–1500). The school's reply and what became of it (*being studied*, *adopted*,
  *declined*) appear on the idea; the parent can **withdraw an idea only while it is still new**.
* **Badge** on the tab: a custody record the school asked to change, and replies to ideas he has not opened.

## Student Affairs' side

Screen `app/family-portal-panel.tsx` (page «الحضانة والأفكار» under *Communication*, with the number waiting on the menu); the student's own page
(`StudentFamilyInfo`) and the notes list show the same record and files. Route: `app/api/family/route.ts`, files `app/api/family/file/route.ts`.

* **Custody** — the records with their files: **«تم التحقق»** or **«طلب تعديل»** (the note saying what is missing is then required, 3–300
  characters). The parent sees the decision and the reason. A new or changed record is counted on the menu until it is read.
* **Ideas** — read, **reply** and set the status. The parent is told on his screen.
* Complaints show the parent's attachments on the ticket.
* A view-only account can read but not decide or reply.

## The school manager

A read-only tab **«الأسر: الحضانة والأفكار»** on the manager dashboard (custody records, ideas, and the health and food notes with their files). Route:
`app/api/manager/family/route.ts` (GET only), files `app/api/manager/family/file/route.ts`. The manager cannot verify, reply or change anything.

## Who sees what

| | Custody record and deed | Files on a note | Complaint photos | Ideas |
| --- | --- | --- | --- | --- |
| The parent who wrote it | yes | yes | yes | yes |
| Student Affairs / the school administrator (own school) | yes | yes | yes | yes, and replies |
| The school manager (own school) | read only | read only | — | read only |
| The cafeteria | **no** | **no** (only the notes the parent ticked for the counter, as before) | no | no |
| The bus driver and escort | **no** | **no** | no | no |
| Another parent, another school | no | no | no | no |

## Files

PDF or JPG, **2 MB** at most, **3** a subject (deed, note, complaint). They are stored in the private bucket under an unguessable key that begins with the
school and the subject, and are opened only through the routes above, which re-check the role, the school and, for a parent, the child. A parent may
attach at most **30 files a day**. The browser shows the name and the size, never the storage key.

## Limits

Custody record saves: **20 a day** per parent. Ideas: **5 a day** per parent and at most **10 still new** per child. Reply: 2–1000 characters.

## Who may add what

Only a signed-in parent, for a child **active in the school**, whose record **carries this parent's own phone number**, in a school linked to the parent;
re-checked on every request. A number that changed hands takes the old parent's rows (record, ideas, files — from storage too) off his lists and
refuses his changes; the new parent's record replaces the old one.

## What is deleted with a student or a school

Deleting a student deletes his custody record, ideas and files (from storage too); deleting a school deletes all of its rows and files
(`lib/parent-data.ts`).

## What this does not do

* **Financial status** (fee difficulty, a payment plan) is not part of it.
* One custody record per child: a parent with several children fills it **for each child**; there is no «apply to all my children» yet.
* The school does not make any legal decision from the record: «تم التحقق» means Student Affairs read the deed and the details match. The record does
  not block a collection at the gate by itself.
* The cafeteria and the driver do not get the pick-up rule; sending it to the gate or to the driver is a separate decision.
* The iPhone app shows the new complaint kind «النقل المدرسي» only; the family and ideas screens are on the website.
* Nothing is sent by push or e-mail for a verification or a reply; the parent sees it on his screen and in the tab badge.
