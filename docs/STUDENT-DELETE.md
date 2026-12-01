# Deleting students (system administrator)

The **system administrator** can delete students from the **Students** section of the administrator console (`/admin`): **one
student, a group, the last imported file, everything one user added, or everything added at a certain time**, and can **undo a
deletion for 30 days**. Student Affairs and school managers do not have this screen; they can still archive a student from the
Student directory, which keeps everything.

Rules: `lib/student-cleanup.ts` (pure, tested). Route: `app/api/admin/students/route.ts` (main administrator only; `/api/admin/*`
is closed to everyone else at the gateway). Screen: `app/admin/student-cleanup.tsx`. Migration: `drizzle/0038_student_cleanup.sql`.
Tests: `scripts/test-student-cleanup.mjs`.

## Using it

1. **Choose the school.** The tool always works on one school, chosen explicitly. It never reads the school from the administrator's
   own account.
2. **Say who.** Use a shortcut (**Last import file**, **Added today**, **Last hour**, **All students**) or combine any of the filters:
   name or mobile (spelling differences ignored), grade, class, active/archived, **added by** a user, **how it was added**
   (file import / by hand / before records), **import file**, and **added from / until** a date and time.
3. **Pick from the list.** Tick students one by one, tick the page, or use **Select all N matching** (then untick the ones to keep).
   Matching students beyond the page are included; the server finds them again, so a list that went stale cannot delete the wrong ones.
4. **Choose what happens to their records.**
   * **Only students with no records (default, safest).** A student who has cases, attendance, contacts, follow-ups, tasks, evidence,
     care files or anything else is left alone. This is the right choice for students added by a wrong import.
   * **Students together with all their records.** The cases, attendance, contacts, follow-ups, tasks, evidence, care, trips, papers
     and sibling links of the selected students are deleted with them.
5. **Review.** Nothing has been deleted yet. The preview says how many will be deleted, which records go with them, and **which
   students will be left and why**.
6. **Confirm** by typing the school's code. The count that was reviewed must equal what the server is about to delete, otherwise
   nothing happens and the screen asks for a new review. (No browser pop-ups are used.)

## What is never deleted

* A student **linked to a cafeteria (Fushati) account**: that is financial data. Delete the account first under **Cafeterias → Delete
  Fushati data** (`docs/FUSHATI-DELETE.md`), then review again; the preview has a button that opens it.
* A student with **evidence that has an attached file**: files live in R2 and cannot be brought back with the undo copy.
* A student with **more than 2,000 rows of history**: delete such a student from the Records section, or archive them.
* More than **500 students in one run** and more than **20,000 history rows in one run**: the answer says how many are still
  selected; run it again.

## The old MAIN data

Students that belong to the legacy **MAIN** data (from before schools existed) are listed in the same screen: choose **Legacy MAIN
records** in the school list (it shows how many students it holds), or press the button under the list that says how many old MAIN
students there are. The code to type is `MAIN`. The notice that used to say the legacy data was "preserved" and offered to open it
has been removed from the Overview and Schools sections.

## Who added a student

From this release on, every student added by an **import** or by **hand** is recorded in `khotwa_student_origins` (the user, the
file name, the import batch, the time). That is what powers *added by*, *import file* and *Last import file*.

Students added **before** this release have no such record. They are found by **added from / until** (the time they were created),
and by **Unknown (before records)**. The **last import before records** shortcut is rebuilt from the "last import" note the import already
kept: the students that have no record and were created at that import's moment. Recording is best effort: if it fails, the student is
still added and the import still succeeds.

## Undo

A deletion copies each student and **every row that was deleted with them** (as one JSON snapshot per student) into
`khotwa_student_trash`, in the **same database batch** as the deletion: both happen or neither does. The **Recently deleted** list
shows each run for **30 days**; **Restore** puts the students back with their records (existing rows are never overwritten),
re-counts attendance rounds, and marks the copy as restored. After 30 days a copy can no longer be restored and is removed the next
time the screen is opened.

## Safety

* One bound JSON list carries the students into every statement (D1 allows 100 bound values); no SQL is built from user text.
* Every statement is limited to the chosen school's `tenant_<id>_*` tables and its rows in `khotwa_student_*`; another school is
  never touched. Deleting a school also removes its rows in both tables.
* Each deletion and each restore is written to the existing administrator delete audit (`delete-students:<mode>`,
  `restore-students`).
* The request is read strictly: unknown filter values, a backwards time range, more than 500 ids or 1,000 exclusions, or a body over
  120 KB are refused.

## Database

Migration `0038_student_cleanup.sql` adds two **global** tables keyed by `school_id`, so no per-school migration is needed:
`khotwa_student_origins` and `khotwa_student_trash`. Nothing existing is changed. Apply the migration before using the screen
(without it the route answers 503, asking for the database migrations to be applied, and nothing is deleted).
