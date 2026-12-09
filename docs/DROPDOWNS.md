# Less on the screen: drop-downs, folded panels, shorter text

The agent screens used to show every option at once (a row of tabs, a row of mode buttons, a row of answer buttons, seven big
cards). This change shows **one control that says what is chosen now** and keeps the rest hidden until it is wanted. No data,
route or permission changed; it is the same choices, reached through a list.

## What is now a drop-down

| Where | Before | Now |
|---|---|---|
| The pages of an area (under the top bar) | a row of up to 8 tabs and 1–2 quick buttons | one button with the current page (a badge when something waits in another page); the list ends with the quick actions «تسجيل تأخر صباحي», «تسجيل استئذان», «توثيق تواصل مع ولي الأمر» |
| Attendance page, the seven views (round, lists, follow-up, scan, cards…) | seven coloured buttons | one drop-down |
| Grade, class, reason, relationship, violation, action in the forms | a row of answer buttons (extra ones in a folded list) | a native drop-down (`QuickChoiceField`): keeps required checks, the keyboard and screen readers; nothing is chosen until the person chooses; a stored value that is no longer a choice is kept as its own row |
| Services page, «آخر استخدام» | a row of buttons | a drop-down |
| Services page, the areas | seven large circles with a sentence each | seven slim rows; pressing a row shows its pages (one open at a time) |

## What is folded or removed

* The morning-lateness summary above the case form is folded: its title and today's count show, the rest opens on a press (`.panel-collapsible`, reusable).
* Removed as repetition: the sentence under the page title on the home page and on a student's file, the services page's eyebrow and
  sentence, the two always-visible notes («تفضيلاتك محفوظة…», «يمكن تثبيت ٤ خدمات…»), the "٨ أقسام متكاملة" count (it was wrong, there are 7), the
  slogan in the side block, and the "waiting work" banner on the services page (the «نبض اليوم» strip above it already says it).
* The favourites editor stays folded behind «تخصيص» with one short line.

## The component

`app/ui/choice-menu.tsx` (+ `choice-menu-logic.ts`, `choice-menu.css`). A button showing the chosen row and a chevron; it opens a list of
`menuitemradio` rows (the chosen one marked) and, after a divider, optional action rows (`menuitem`).
Arrow keys, Home/End, a typed letter, Enter/Space, Escape (back to the button) and Tab work; it closes on an outside press, scroll
or resize; it is drawn into `<body>` so a card cannot cut it off, and takes the direction of its button (Arabic or English). A count on a
row is shown on the row, and the sum of the counts in the *other* rows is shown on the closed button and in its label.

## Assumptions

* A drop-down hides sibling pages one press further away; that is what was asked. The area's name stays beside it, and the page
  title and breadcrumb still say where you are.
* The services page's waiting-work banner is dropped because «نبض اليوم» (same data, shown just above) covers it.
* English: the new short lines are in `lib/ui-translations.ts`.

## Not in this change (next, the same pattern)

Option groups inside the reports (period, detailed/brief, comparison kind; chips for grades and classes → a multi-select list), the filters of
messages and leave requests, and the long explanatory paragraphs on the report pages.

## Tests

`scripts/test-choice-menu.mjs` (68 checks) and the updated `test-quick-choice.mjs`, `test-agent-layout.mjs`.
