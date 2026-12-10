# H-4: case cards and the «تحتاج إلى متابعة» list

Screen-only change (no data, route, permission or database change). Files: `app/ui/case-list.css`, `caseCard` and the home follow-up list in
`app/dashboard.tsx`. Test: `scripts/test-case-list.mjs`. The duplicate-code audit that came with it is `docs/DUPLICATES-AUDIT.md` (nothing was deleted).

## What the owner asked

«Redesign the recent cases layout more professionally … overall more professional, modern and nice to view.»

## What it looks like now

One card per case (home «آخر الحالات», «حالات اليوم», «متابعة الطلاب», a student's file):

* A **colour per kind of case** (late, permission, behaviour, positive, notes, parent contact, parent visit, class late, incident): an icon tile, a bar on the
  start edge, the kind chip and the action note all use the same pair. Every text/colour pair is checked at ≥ 4.5:1 by the test.
* The student's name (opens the file), grade and class, and the time on one line; the kind and the state («قيد المتابعة», «تمت المتابعة», «تم إشعار ولي الأمر») as chips.
* The text is kept to 3 lines (2 on the home page); «عرض» opens all of it. The action («الإجراء») and the outcome are quiet notes.
* One row of buttons: «متابعة» filled, «عرض» and «إشعار واتساب» outlined, the three-dot menu. On a phone the row fits one line and WhatsApp is its icon (it keeps its name for screen readers).
* **Short form on the home page** (`caseCard(c, true)`): no action note, no registrar line, no extra fields; WhatsApp is a row of the three-dot menu instead of a button. Every other list uses the full card.
* «تحتاج إلى متابعة»: one line per case, a dot and a chip in the case's colour, a small «متابعة» button; the list stays in view beside the longer one on a desktop.

## Assumptions

* «Recent cases» was read as the home page list «آخر الحالات»; the same card is used wherever cases are listed so the app looks the same everywhere.
* The wider «modern look» was limited to what the screens showed as weakest (the case cards and the follow-up list). The rest of the shell already carries the
  design of E-1…H-3 and was left as it is.
* Nothing was removed from the card: view, follow-up, WhatsApp, edit, evidence, schedule, print, delete and the contact history are all still there.
