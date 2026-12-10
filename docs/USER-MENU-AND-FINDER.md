# H-3: the user menu, side-by-side pages, and «Find a student» that starts empty

Three changes to the Student Affairs agent screens. No data, route, permission or database change; everything is in the screen.

## 1. One user menu in the top bar

Before: five loose controls (settings, refresh, help, a letter, a «خروج» link) and, on a phone, a three-dot menu next to a letter.

Now, beside the language switch and the alert bell, **one button with the agent's picture (first letter), name and role**
(`app/ui/user-menu.tsx`, `user-menu.css`). Pressing it opens one list (the shared list of `ActionMenu`):

| Row | Notes |
|---|---|
| name, role, e-mail (header, not a row) | the e-mail is always left-to-right |
| الإعدادات والنسخ الاحتياطي | opens the settings page |
| تغيير البريد وكلمة المرور | opens `/account`; hidden for the system administrator and for read-only accounts (they have no account page) |
| تحديث البيانات | reloads the data |
| جولة تعريفية / Tour | replays the guided tour |
| English / العربية | switches the language |
| إدارة المدارس | system administrator only |
| تسجيل الخروج | red, last, set apart |

On a phone the button is only the letter; the full name sits at the top of the list. `ActionMenu` got two optional props
(`trigger`, `header`); without them it is the same three-dot menu as before, so no other screen changed.

## 2. The pages of an area are side by side again

H-1/F-1 had turned the pages of an area (for example «الرئيسية / مساعد الوكيل», «البحث عن طالب / دليل الطلاب / …») into a drop-down.
They are now one soft track of buttons (`app/ui/subnav-tabs.css`): the open page is filled, the others are quiet, a red number
marks a page with work waiting, and the quick actions (late arrival, permission, parent contact) are round buttons beside the track.
On a phone the track scrolls sideways and the quick buttons share a row. An area with a single page shows no track.
Other drop-downs (reports, filters, forms) are unchanged.

## 3. «Find a student» starts empty

`lib/student-finder.ts` (pure, tested in `scripts/test-student-finder.mjs`):

* At the start no student is listed; a hint asks for the grade.
* Pick a **grade**, then a **class** (or «كل فصول الصف» for the whole grade): the students appear, sorted by class then name.
* Typing a name, grade, class or phone also lists the matches, with or without a grade/class (Arabic digits and alef forms match).
* A grade alone lists nobody (the class is asked for next) but still narrows a typed word.
* A pick that no longer exists (class emptied, student archived) counts as no pick, so a stale pick can never list everybody.
* «إظهار المؤرشفين» works as before. A school with no students still sees «أضف أول طالب».
* **«دليل الطلاب» starts empty too (H-10, on the owner's answer).** The directory (import, export, add, edit, archive, file cards, roster sync) uses the same grade → class → typed word rule and the same two pickers and hint. Its buttons are unchanged. Because restoring an archived student is a main job of the directory, «إظهار المؤرشفين» is also offered inside the starting hint (on the search page it appears with the list, as before). A typed text is still matched as one piece over name, grade, class, guardian and mobile; it now uses the finder's normalisation (Arabic and English digits, alef forms, hidden characters), the same as the search page, so some searches that missed before now match.

## Assumptions

* The screenshot that came with the request showed the pages-of-an-area drop-down; «near each other» was read as: those pages side by side.
* «Find a student» means the page «البحث عن طالب»; the directory was left alone at first because it is a management list, and was made to start empty in H-10 when the owner asked for it.
* English strings are in `lib/ui-translations.ts`; the tour steps «صفحات القسم» and «اللغة وقائمة حسابك» were rewritten for the new layout.
