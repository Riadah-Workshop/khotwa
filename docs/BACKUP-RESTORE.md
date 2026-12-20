# Restoring a backup file (system administrator)

The **system administrator** can bring a backup file back into a school from the **Restore backup** section of the administrator
console (`/admin`). The file is the one the site's own backup download writes (`app/api/backup/route.ts`, format
`shuoon-independent-v1`, file name `sijillati-backup.json`). Student Affairs and school managers do not have this screen.

Rules: `lib/backup-restore.ts` (pure, tested). Route: `app/api/admin/restore/route.ts` (main administrator only; `/api/admin/*` is
closed to everyone else at the gateway). Screen: `app/admin/backup-restore.tsx`. Tests: `scripts/test-backup-restore.mjs`. No migration.

For a copy of the **whole server** (the database with every school, the cafeteria data, the accounts and the uploaded files), sent off the
server every night, see [OFFSITE-BACKUP.md](OFFSITE-BACKUP.md). This page is about the per-school backup file.

## What it promises

* **Exact.** Every record is written with its own id and every column as the file has it (times, text with quotes, line breaks and
  emoji, empty values, numbers). Nothing is renamed, re-dated, re-numbered or "cleaned".
* **Checked before and after.** The whole file is read and checked in the browser, then compared with the school record by record
  *before* anything is written, and compared again record by record *after*. The screen says "restored and verified" only when every
  record of the file is in the school exactly as the file says.
* **Additive.** A record the school already has is never replaced, changed or deleted. Settings the school already has are kept.
* **All or nothing per part.** The file is sent in about 40 small parts (an attendance part is a few hundred rows). A part is written in
  one database statement, so it is written whole or not at all. A failure stops the restore; **Continue** picks up at the next part, and
  what was written is never written twice (everything is keyed by id).
* **One school.** The school is chosen explicitly on the screen and checked on the server. Another school is never read or written.

## Using it

1. **Choose the school**, then **the file**. The file is read and checked at once. A file that is not a backup of this system, has a
   section this tool does not know, has two records with one id, a record that points at a record that is not in the file, or any
   value that is not text or a number, is refused with the reason. Nothing is guessed or dropped.
2. **Check the file against the school.** Nothing is written. The table says, for every section: how many records are in the file,
   how many the school already holds exactly, how many will be added, and how many **cannot** be written exactly.
3. If nothing is left in the "cannot" column, **confirm by typing the school's code**, then **Start the restore**. (No browser
   pop-ups are used.) If something cannot be written exactly the restore does not start: the screen lists it and says why.
4. **Watch the progress.** **Stop** is safe at any time; **Continue the restore** resumes.
5. **Read the verification.** After the last part, every record is compared with the file again. Green means all of them are
   identical; red lists what is missing or different.

## A school that already has students

Use an empty school when you can: the file is then copied exactly, students included, with the same ids.

When the school already has students (for example an import from Noor), the students of the file are **matched** by name, grade and
class (spelling differences such as أ/ا, ة/ه, diacritics and digits are ignored):

* **Exactly one** school student matches and no other student in the file has the same name, grade and class → the file's student is
  **not added**; all of that student's records (cases, attendance, contacts, follow-ups, care, tasks, evidence, ...) are written
  against **the school's own student**. The school's student row is not changed.
* **Nobody** matches → the student is added with the file's id, with all their records.
* The match is **not clear** (two school students, or two students of the file, with the same name, grade and class) → the student is
  **added as a new student** with their own records, and listed on the screen for you to review. No record is ever put on a child it
  might not belong to. If it turns out to be the same child, the duplicate can be removed with the student delete tool
  (`docs/STUDENT-DELETE.md`, "together with all their records" keeps a 30-day copy).
* Students with the **same name in another grade or class** at the school are listed too, as possible duplicates. They are added, not matched.

Archived (inactive) students and records marked deleted in the file are restored as they are.

## What stops a restore from starting

A record that cannot be written exactly in this school is never written (and never replaces the school's own). The check lists, with the
record's id and the columns:

* the school has a record with the **same id but different content**;
* the school has **another record with the same unique value** (the same student on the same day in attendance, the same care source
  key, the same desk-closure version);
* a **required value is empty** in the file, or the file has a **column the school's tables do not have** (a file from a newer version
  of the site).

Choose an empty school, or deal with those records first, then check again.

## What a backup file does not contain

* **Evidence files.** The backup holds the evidence *records* (title, date, file name and size, the file's storage key) but not the files
  themselves. The check asks the file storage whether each file is there and says how many are and are not. A record whose file is
  not in storage is restored, but opening its file will not work until the file is uploaded again.
* **Cafeteria (Fushati) data, accounts and sign-ins, parent links, platform papers, announcements.** They are not in the backup
  download; this tool does not touch them.
* The care files and care intake are only in a backup made by someone allowed to see them. They are restored like everything else and
  are shown as counts only, never as text.

## What the server decides

The screen only cuts the file into parts and sends them; the server decides everything again for each part: that the sender is the
main administrator, the origin is trusted, the school exists and the typed code matches, that the part's rows have exactly the school
tables' columns, that required values are present, which rows exist, which would break a unique rule, and which students are matched.
A restore is opened with the typed code (`begin`) and every write needs that open restore, from the same administrator, for the same
school, started within the last 12 hours (`apply`). Each restore is one row in the administrator audit table
(`khotwa_admin_delete_audit`, operation `restore-backup`: who, which school, which file, started, completed). A restore that stopped
half way stays "requested" there.

Limits (`RESTORE_LIMITS`): a file up to 12 MB and 150,000 records; a part up to 1,000 rows or 250 KB; at most 50 students with the same
name, grade and class in one file.

## Undo

There is no one-click undo. Rows that a restore added can be removed with the student delete tool for students and their records, and
from **Records** for single tables. Before restoring into a school that is in use, download a backup of it first.

## Trying a real file

`KHOTWA_REAL_BACKUP=/path/to/file.json node scripts/test-backup-restore.mjs` runs the same steps on a copy of the schema in the test
database and compares every record, column by column. Do not commit backup files: they hold real children's names.
