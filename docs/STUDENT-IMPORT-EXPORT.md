# Importing and exporting students

Student Affairs (and the system administrator) can **bring a school's students in from the Noor student file** and **take them out** as
Excel, CSV or PDF. Both are on the **Student directory** screen, under **Import and export**. **The import accepts only the Noor
student file** (below); no other layout is accepted.

Rules: `lib/student-import.ts` (pure, tested). Files: `lib/table-file.ts` (`.xls`, `.xlsx` and CSV, no library). PDF layout:
`lib/student-export-pdf.ts`. Route: `app/api/student-import/route.ts`. Screen: `app/student-transfer.tsx`.
Tests: `scripts/test-student-import.mjs` (real files from other programs are in `scripts/fixtures/student-import/`).
Nothing is added to the database structure: the import writes the same `students` table the "Add student" form writes.
The import also remembers, per student, **who imported it and from which file** (so the administrator can later delete a whole import
or everything one user added, see `docs/STUDENT-DELETE.md`). That record is best effort and never stops an import.

## Importing

1. **Download the student file from Noor** (`.xls`) and leave it as it is.
2. **Import → choose the file.** The screen looks for the sheet whose headings are exactly those of the Noor file (**اسم الطالب**,
   **رقم الصف**, **الفصل**, and **الجوال** when there is one) and reads that sheet. A file without them is refused with a message
   saying that only the Noor student file is accepted: there is no template, no column choosing and no other layout.
3. **Preview.** Nothing is saved. Every row gets one verdict: *will be added*, *will be updated*, *already there*,
   *already there (archived)*, *repeated in the file*, *same name in another class* or *not valid*, with the reason, and
   warnings (an invalid mobile number, a grade or class that is new to the school). The row numbers are the numbers in the
   file, so a school can fix row 57 and try again.
4. **Import.** Only the rows that were going to be added or updated are written. The decision is made again on the server, from
   what is in the school at that moment; the preview is never trusted.

### What the import does and does not do

* **A student is the same student** when the name, grade and class match after the usual spelling differences are ignored
  (أ/إ/آ/ا, ى/ي, ة/ه, diacritics, tatweel, Arabic or Western digits, extra spaces). Running the same file twice adds nothing.
* **New students** are added active, with their name, grade, class and mobile. The Noor file has no guardian name or notes, so those are empty.
* **Existing students are not changed** unless **"Update the guardian mobile of students already in the directory"** is
  ticked. Even then only the **mobile** changes, only from a cell that has a value (an empty cell never erases anything), and
  **never** the name, grade, class or notes.
* **Archived students are never touched or brought back.** A file that lists one is reported as "already there (archived)".
* **The same name in another class** is skipped by default (a likely duplicate, for example a student who moved class); there is
  a tick box to add them anyway.
* **Required:** a name of at least two letters, a grade and a class, within the same limits as the "Add student" form (name 150,
  grade 50, class 50, guardian 150). A longer value makes the row *not valid*; nothing is cut silently except notes (3,000).
* **Mobile numbers** are read as the visitor form reads them: Saudi numbers become `05xxxxxxxx` (also when Excel dropped the
  zero, or the number is written `+966…` or with Arabic digits); other countries keep their digits as `+…`. A number that cannot
  be read is a **warning** and is saved empty; it does not stop the student.
* **Limits:** 3,000 students per file, 10 MB, one sheet of a workbook at a time (the sheet whose headings name the student, grade
  and class is chosen for you; the others are listed in the *Sheet* box). Larger schools import in two or more files.
* The date and the counts of the last import are kept in the school's `settings` (`lastStudentImport`) for the records.
* New students appear in **today's attendance rosters** after **Refresh today's attendance lists**, as when one student is
  added by hand.

### The Noor student file (the only file accepted)

The Noor "student guidance" file is an Excel 97-2003 `.xls` with the students on its second sheet (the first holds the school's
name). Its headings are **الجوال, الفصل, رقم الصف, اسم الطالب, رقم الطالب**, and it writes the grade and the class as codes. It is
read as it is. (The same sheet saved by Excel as `.xlsx` or CSV, with the same headings, is the same file and is accepted; any
other layout is not, even one with a name, grade and class in it.)

| In the file | Saved as |
| --- | --- |
| grade `0130` `0230` `0330` `0430` `0530` `0630` (also without the first zero, or in Arabic digits) | الأول, الثاني, الثالث, الرابع, الخامس, السادس |
| class `1` `2` `3` `4` `5` `6` `7` `8` `9` `10` | أ, ب, ج, د, هـ, و, ز, ح, ط, ي |
| mobile `966500000123` | `0500000123` (the same rule as every mobile number on the site) |

* **The spelling follows the school.** If the school's students already have "الصف الرابع" (or "الرابع"), a code becomes that
  spelling, so the new students sit with the old ones and the same student is recognised again; a grade with no students yet
  follows the school's habit. A school with no students yet gets "الرابع", "الخامس"… which is how the rest of the site
  (attendance, honour roll, file cards) orders grades.
* **Nothing else is accepted in those two columns:** a grade that is not one of the six codes (`0731`, a grade written in words,
  `4`) or a class that is not a number from 1 to 10 (`12`, a letter) makes that row *not valid* with the reason, and it is left out.
  A code is never guessed.
* **Only the name, grade, class and mobile are read.** The student number column (**رقم الطالب**) is not imported and is never
  taken for the name: the platform keeps no ID number for students (that service was retired).
* **The preview lists how many students go to each grade and class** ("الرابع / أ — 33"), so the counts can be checked against
  the file before anything is saved.
* The rule lives in `findNoor` (the headings) and `cleanRow` / `classify` with `noor: true` (the codes), both in
  `lib/student-import.ts`. The screen always asks for it; the server reads the rows it is sent with the same rules.

### Files that cannot be read

| File | What the screen says |
| --- | --- |
| PDF | PDFs are not read |
| a very old `.xls` (Excel 5 / 95), an Excel "web page" (HTML saved as `.xls`) | cannot be read: open it in Excel and save it as xlsx, which keeps the Noor columns |
| Word, PowerPoint and other Office files | not supported |
| OpenDocument `.ods` | not supported |
| any file that is readable but is not the Noor student file | "This is not a Noor student file" |
| password protected, damaged or truncated Excel (`.xlsx` or `.xls`) | named as such |
| larger than 10 MB, or more than 5,000 rows | too big: split the file |

An Excel file is read by the site itself (`lib/table-file.ts`; for `.xls` it reads the OLE2 container and the BIFF8 records: text, numbers,
yes/no and the stored result of formulas, hidden sheets and rows left out), so nothing about the school is sent anywhere. A file that claims
to be tiny but unpacks to gigabytes ("zip bomb") is stopped at 40 MB. A damaged file is never read as different data: a
listed sheet that is missing is an error, not a reason to read the next sheet.

CSV is read as UTF-8 (with or without a BOM), UTF-16 or Windows-1256 (what Arabic Excel writes), with a comma, semicolon or tab.

## Exporting

**Export** takes the students the screen already has, filtered by **grade**, **class**, and **include archived** (adds a status
column), optionally with **notes** (they can hold sensitive information, and the screen says so). Sorted as a school roll:
by grade in school order (first, second… primary before intermediate before secondary, not alphabetically), then class, then name.

* **Excel (`.xlsx`)**: right-to-left sheet in Arabic, bold frozen heading, filter on, mobile numbers kept as text (the leading
  zero stays).
* **CSV**: UTF-8 with a BOM, so Excel opens Arabic correctly. A cell that starts with `=`, `+`, `-` or `@` is written with a
  leading apostrophe so a spreadsheet cannot run it as a formula. (Excel opens a CSV by double click as numbers, so it drops
  the zero of `05…`; use the Excel file when the zero matters to the eye.)
* **PDF**: an A4 table (landscape when notes are included) with the school name, scope, date, count, a repeated heading, and
  "page 1 of 3". Names and values that do not fit shrink a little and then end in "…". It uses the same jsPDF and Arabic font
  as the student file cards. The PDF is for printing and reading, **not for import**.
* **An exported file is for reading, not for importing back**: the import accepts only the Noor student file, and an export of this
  site has other headings (the tests check that it is refused).

The export is made in the browser from data the person is already allowed to see, so it adds no route and no new access.

## Who can use it

The import route accepts only the **Student Affairs agent and the system administrator** of that school, through the same
gateway, origin check and read-only guard as the other school write routes. The school always comes from the signed session; the
file never names a school. The school manager (read-only), parents and cafeteria accounts are refused before the body is read.
Export is part of the Student directory screen, so it is available to whoever can open it.

## Testing

`node scripts/test-student-import.mjs` (also part of `pnpm test`): files from four different spreadsheet programs, `.xls` from
LibreOffice and from a small builder (`scripts/support/xls-builder.mjs`) that puts a string exactly where a record ends, hides
a sheet or protects the file, every encoding and separator of CSV, hostile and damaged files; that only the Noor layout is accepted (every other fixture and the site's own export and template are refused) and
the Noor codes; the column and row rules; the export (Excel and CSV read back exactly,
the PDF layout drawn on a recorder); and, on a real database through the real gateway, that a preview writes nothing, a second
run adds nothing, "update" touches only the guardian and mobile (in the generic rules; for a Noor file, the mobile), archived students and other schools are untouched, 1,500
students import in one request, and only the right roles get in. The check of `/api/data` after an import runs where the
database library is installed.

The PDF is checked for layout on a recorder, and the real jsPDF with the Arabic font is the same path the file cards use;
a first real print on the school's computer is still worth a look.
