# Notifications and announcements

Every signed-in account has an **inbox**. Two kinds of message arrive there:

* **A notice about a student**, written by Student Affairs to the parents of chosen students, in one of ten categories
  (attendance, lateness, early exit, behaviour, academic level, health and safety, invitation to the school, activities and
  trips, praise, general).
* **An announcement**, written by the system administrator to every account or to chosen kinds of account and schools, in
  one of five categories (announcement, important alert, event, update, promotion).

Delivery is **inside the app and the website** only. The list shows the title and a short preview; opening one shows the
full text and marks it read. Nothing is e-mailed. Phone push notifications (a banner while the app is closed) need the
owner's Firebase and Apple set-up and are not part of this; the inbox is where they will point.

Rules: `lib/notifications.ts` (pure, tested). Route: `app/api/inbox/route.ts`. Tables: migration `0036_notifications.sql`.
Screens: `app/inbox/` (inbox, the two composers, the Student Affairs page). Tests: `scripts/test-notifications.mjs`.

## Who can do what

| Account | Reads an inbox | Writes to parents | Writes announcements | Withdraws |
|---|---|---|---|---|
| Parent | yes (own notices, announcements for parents) | no | no | no |
| School manager (view only) | yes (announcements) | no | no | no |
| Student Affairs | yes (announcements) | yes, own school's students only | no | own school's notices |
| Cafeteria administrator and agent | yes (announcements) | no | no | no |
| System administrator | no (announcements are not sent to him) | yes, inside a school | yes | any announcement, any school's notice he is switched into |

The only write a view-only account has is marking its own notices read. Everything else is checked inside the route, and
the gateway (`lib/standalone-auth.ts`) lets every signed-in role reach `/api/inbox` and nobody else.

## How a notice reaches a parent

1. Student Affairs picks students (search, grade, class, "select shown"), a category, a title and a text, and sends.
2. The route reads the students from **the school's own database**, keeps the active ones that have a valid parent mobile
   number (`parentPhone`, the same normalisation the parent login uses) and stores one notice per student addressed to
   `parent:<phone>`. A parent with children in two schools gets both, each labelled with its school.
3. The parent sees it in the bell of the parent portal (a number on the button and a banner when something is unread).
4. Student Affairs sees, per notice, **read / unread / no app account / withdrawn**, and can withdraw one (it disappears
   from the parent's inbox).

What cannot be delivered is **reported, never dropped silently**: students without a valid number, inactive students, ids
that are not in this school, and the same notice sent a moment ago. A parent without an app account still gets the notice
stored; the agent is told so he can also use the group message.

Limits: 150 students per send, 600 notices per sender per day, title 3–120 characters, text 3–4000 characters, plain text
only (never rendered as HTML). The same notice to the same student within two minutes is sent once (a double tap).
Several students at once always go through an "are you sure" button in the page; pressing Enter in a field never sends.

## How an announcement reaches accounts

An announcement stores **who it is for** (roles, and optionally schools, optionally an end day), not a copy per account.
When an inbox is opened the announcements whose audience includes that account are added to it. A school list narrows
parents (by the schools their children are in), school managers and Student Affairs; it never excludes cafeteria
accounts, which belong to no school. After its last day an announcement disappears from inboxes. The sender sees how many
accounts it reaches before sending and how many opened it afterwards. At most 30 announcements a day.

## What was deliberately left out

* E-mail and SMS (the owner chose app and website only).
* Phone push: needs Firebase (Android) and Apple push set-up on the owner's side.
* Replies: this is one-way, like a notice board. Parents still reach the school through messages and visits.
* Attachments and links in a notice.
