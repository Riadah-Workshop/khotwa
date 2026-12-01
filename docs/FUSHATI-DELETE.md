# Deleting cafeteria (Fushati) data (system administrator)

The **system administrator** can delete cafeteria data from **Cafeterias → Delete Fushati data** in the administrator console
(`/admin`): **a student's cafeteria account** ("students inside Fushati"), **menu items**, **a staff account**, or **a whole
cafeteria** with everything in it. This is how a student who is linked to a cafeteria account becomes deletable by the
student tool (`docs/STUDENT-DELETE.md`), and how a school with a cafeteria becomes deletable.

The cafeteria's own screens still refuse to delete anything that has money records ("deactivate it instead"). This is the one
place that does, on purpose, after a preview and a typed confirmation.

Rules: `lib/fushati-cleanup.ts` (pure, tested). Route: `app/api/admin/fushati/route.ts` (main administrator only; `/api/admin/*` is
closed to everyone else at the gateway). Screen: `app/admin/fushati-cleanup.tsx`. Tests: `scripts/test-fushati-delete.mjs`.
**No migration**: nothing is added to the database.

## Using it

1. Choose **what**: *Students' accounts*, *Menu items*, *Cafeteria staff* or *A whole cafeteria*. For accounts, menu items and a
   whole cafeteria, choose the **cafeteria** (all schools' cafeterias are listed, also those of a disabled school).
2. **Pick.** Accounts: search by student name or mobile (spelling differences ignored), tick accounts, tick the page, or
   **Select all N matching** and untick the ones to keep (500 per run, the answer says how many remain). Menu items: tick them.
   Staff: choose one person. A whole cafeteria: one button.
3. **Review.** Nothing has been deleted yet. The preview lists how many rows go from each table, **the money in the accounts**
   (balances that will be erased, and what parents paid in through approved transfers), how many **bank receipt files** will be
   deleted, and for menu items how many past purchases keep selling those items by name.
4. **Confirm** by typing the school's code (accounts, menu items, cafeteria) or the person's full name (staff), then **Delete
   now**. The number of rows **and the total balance** that were reviewed must still be what the server finds, otherwise nothing
   happens (a parent may have topped up in between).

**Download a backup first** (the link at the top of the screen; it is the existing cafeteria backup). There is **no undo**: money
records and receipt files cannot be brought back from a copy the way deleted students can.

## What each deletion removes

Everything is deleted in **one database batch**, children before the tables they hang on; if anything fails, nothing is deleted.

| Deletes | Removes | Keeps |
|---|---|---|
| **A student's account** | the account, its balance entries, purchases, bank transfers and their receipt files, absence alerts | the student, the cafeteria, the menu, other accounts |
| **A menu item** | the item, its stock level and stock movements | past purchases (they keep the item's name and price they were sold with) |
| **A staff account** | the account, its sign-in history, visits, invitations, cafeteria assignments, subscription status, subscription payments and their receipt files | menu items it created, purchases it recorded, bank transfers it reviewed (they keep its id as text), the audit history |
| **A whole cafeteria** | every account of it (as above), its menu, stock, visits, absence alerts, staff assignments | staff accounts, the school and its students, other cafeterias |

Receipt files are kept outside the database (private storage). They are deleted **after** the rows are gone. If the file store is
not available and receipts exist, nothing is deleted (503). If a single file cannot be deleted, the rows are still gone and the
screen says how many files could not be deleted.

## Safety

* One bound value per statement (a JSON list of ids or one id); no SQL is built from user text. The preview and the deletion
  use the same `WHERE`, so they cannot disagree about what they touch.
* An account is found **through its cafeteria**: an id of another cafeteria's account is not found. The school comes from the
  cafeteria row, never from the request.
* Each deletion is written to the administrator delete audit (`delete-fushati:<kind>`, requested then completed) and to
  `fushati_audit` (`admin-delete-<kind>`, with the counts and the money). A failure to write the history after the deletion does
  not report the deletion as failed.
* The request is read strictly: unknown fields, a wrong kind, both a list and "all" for accounts, more than 500 ids or 1,000
  exclusions, or a body over 120 KB are refused.
* `scripts/test-fushati-delete.mjs` fails when a new `fushati_` table appears that no step deletes and `KEPT_TABLES` does not
  explain, and when a table that references a deleted one would be left behind (the foreign keys refuse that order).

## Related

* A school that has a cafeteria cannot be deleted (money records). Delete the cafeteria here first, then the school.
* The student tool (`docs/STUDENT-DELETE.md`) skips students with a cafeteria account and says so, with a button to open this
  screen; after the accounts are deleted, review again.
