# Absence officer («مسؤول الغياب»)

A school account that sees **absence and nothing else**. It exists for the person who walks the classes in the morning, or
phones the families, and needs to record who is absent without being handed the rest of Student Affairs: no phone numbers, no
guardians, no notes, no reports, no messages.

Rules: `lib/absence-officer.ts` (pure, tested). Routes: `app/api/absence-officer/route.ts` (the officer's own lists and
writes) and `app/api/absence-officers/route.ts` (Student Affairs gives, switches off and takes away the permission).
Screens: `app/absence/` (the officer), `app/absence-officers-panel.tsx` («مسؤولو الغياب» in Student Affairs).
Migration: `drizzle/0040_absence_officers.sql`. Test: `scripts/test-absence-officer.mjs`, plus the role matrix.

## What the officer can do

* See **today's class lists**: a student is an id, a name and a status. Nothing else leaves the server.
* Mark a student **absent**, **present** or **«حضر متأخراً للفصول»** (the school's existing *late* status), and change it again.
* **Close the class** («اعتماد الفصل»): every student still unmarked becomes present and the round is completed. This matters:
  the repeated-absence rule counts completed rounds only.
* **Take the absence list in Noor's shape**: an `.xlsx` of the absent students (and, if asked, the late ones) with
  *student number, name, grade code (e.g. 0430), class number, grade, class, status, date*.

The officer writes the **same attendance records** the Student Affairs agent writes, in the same single batch (claim by
revision, per-student upserts, finish, follow-up sync, audit). So the agent's screens, the repeated-absence follow-ups and
the reports show his work at once, and the audit says who saved it: `<name> (مسؤول الغياب)`.

## Children whose parents told the school

When a parent has sent an **absence notice** for today (`docs/ABSENCE-NOTICES.md`), the child is listed **absent** with a flag
(`notified: true`, shown as «أبلغ ولي الأمر»). The officer is shown only the flag: no reason, no note, no phone. His **first write to the class**
saves those children as absent (note «أبلغ ولي الأمر بالغياب»), and **closing the class keeps them absent** rather than present. If the child
came after all, marking him present wins. The parent does not get the «marked absent» push for a child the parent announced.

## The 10:00 lock

The officer may change statuses **today only, until 10:00 Riyadh time** (UTC+3). After that every write is refused
(403, `locked`) and only Student Affairs edits. He can still read the lists and take the Noor file. At midnight Riyadh time
a new day begins and every list starts from nothing. The day is Riyadh's, not UTC's.

## Who gives the permission

Both of these, and nobody else:

* **Student Affairs** (and the system administrator inside a school): «مسؤولو الغياب» page. Add (name + e-mail, an invitation
  is sent like the manager's), switch off / on, resend the invitation, remove (type the e-mail to confirm). Up to **10 per
  school**. A school's own agent can never touch an agent, a manager or another school's officer.
* **The system administrator**: the accounts form in the admin console, kind «مسؤول الغياب» (`create-absence-officer`).

An account is an officer when it has a row in `khotwa_absence_officer_accounts`. Like the manager, the account row keeps
`role = 'deputy'`; the mapping table decides. The school's *signature names* (the `deputy` setting) are never read or written
for an officer. Switching off or deleting an officer cannot erase the Student Affairs agent's name.

## The wall

At the gateway (`lib/standalone-auth.ts`) the officer reaches **`/absence`, `/api/absence-officer`, and the shared
problem report** (`/api/app/report`). Everything else (every page, every other API, the inbox, the account page) is refused,
and `/` sends him to `/absence`. In the other direction, `/absence` and `/api/absence-officer` are for officers only.
The session is checked against the database on every request: a switched-off account, a switched-off school, a reset
password, or an account whose kind changed after sign-in is signed out at once.

`isReadOnlyRole` is true for the officer, so every route guarded by `denyReadOnlyWrite()` already refuses him. The officer
route does not use that guard, since it is the one write he has, and it is listed with its reason in
`scripts/test-read-only-access.mjs`.

## What he is not given

* No phone, guardian, notes, national ID or student number: the system deliberately stores no student numbers. The Noor file's
  *student number* column is filled **only** when the officer opens his own Noor student file; it is read **in his browser**,
  matched by name + grade + class, left blank when two students share the same key, and never uploaded.
* No inbox and no announcements: the reach count of Student Affairs messages excludes officers.
* No password change of his own: `/api/account/*` is for Student Affairs. He gets a new one by being sent a new invitation.
* No sign-in stamps.

## Rolling out

Apply migration **0040** before using the role. Until it is applied nothing breaks: a missing table is treated as "nobody is
an officer", so agents and managers keep signing in. Any other database error fails closed (nobody is signed in on guesswork).

## Assumptions to confirm

* «حضر متأخراً للفصول» is the existing `late` status.
* After 10:00 only Student Affairs edits; the officer cannot be given more time.
* The Noor file is an Excel list in Noor's column shape, not an import Noor accepts: Noor has no public bulk-absence import,
  absence is entered on Noor's own screen.
