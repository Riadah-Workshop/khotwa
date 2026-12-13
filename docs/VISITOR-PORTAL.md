# Visitor portal (QR code)

Each school has its own **visitor portal**. Student Affairs prints a QR code and puts it at the gate. A visitor scans it with
the phone camera, fills in a short form with no account, and the request appears in that school's **Visitors** screen, where
Student Affairs confirms entry, records the meeting and the exit, and can match a parent's child with a student of the school.

The portal is part of Khotwa. It does not use the outside visitor service (`VISITOR_PORTAL_URL`) any more; see "What changed"
below.

Rules: `lib/visits.ts` (pure, tested). Public route: `app/api/visit/route.ts`. Staff route: `app/api/visits/route.ts`.
Public page: `app/visit/`. Screen: `app/visitors-panel.tsx`. Tables: migration `0037_visitor_portal.sql`.
Tests: `scripts/test-visitor-portal.mjs`.

## For the school

1. Open **Visitors** and press **Turn the portal on** in the portal row (once). The row then shows the school's link, the
   **Print the QR code** button and **Open the form**.
2. Print the sheet and put it at the gate. Visitors scan it, choose a reason and send.
3. Requests arrive in the Visitors screen as one card each, marked **waiting**; the chips at the top filter by state and show
   the counts. Each card has one main button for the next step: **Confirm entry** when the person is at the gate and has
   shown an ID, then **met**, then **left**. The three-dot menu of the card holds the rest (view and notes, guidance card /
   WhatsApp, leave straight from inside, and **cancel the request** while it still waits, which asks yes / no first). Nothing is ever
   allowed or refused by the form itself: the sheet and the form both say that registering is not permission to enter or to
   take a student out.
4. **Renew the code** (portal row, three dots) if the printed sheet leaks or is vandalised: the old QR stops working at once and the screen shows the
   new one. **Turn the portal off** (same menu) to close the form completely (the visits already registered stay). Turning it on again
   brings the same link back.
5. **Register a visitor at the gate** still works for somebody who walks up to Student Affairs (a phone number is optional
   there). Those visits are marked "registered at the gate", the others "registered by QR".

The reasons a visitor can choose are the eight the screen already had. **Taking a student out of school** needs the student's
name; Student Affairs matches it with the school's directory (only a student of that school can be chosen).

## What the public can and cannot do

The public page is `/visit?k=<link>` and its route is `/api/visit`. They are the only paths the gateway opens without a
session, and only for `GET` (page, form data) and `POST` (send a request).

* The link carries a **secret token** (16 random bytes, 22 characters), never the school's id. A wrong, replaced or switched-off
  link, and the link of a school that is deactivated, all get the same "not found" answer.
* A request is accepted only from the school's own page (**browser origin check**; a request that names no origin is
  refused), as **JSON**, up to 6,000 characters.
* The public route returns **only the school's name and the list of reasons**, and after a request only a six-character
  reference. It never reads students, parents, accounts or other visitors.
* **Limits**, so nobody can flood a school: 6 requests and 60 page loads per visitor address per 10 minutes; 80 requests per
  school per 10 minutes; a school with 300 requests still waiting (from the last 24 hours) or 1,500 requests today asks
  visitors to come to the gate. The visitor address is only kept as a short one-way hash.
* A hidden field (`website`) that a person never sees: a robot that fills it in gets a normal "registered" answer and nothing
  is stored.
* The same phone asking for the same reason while the first request still waits (30 minutes) is **one request**, so a double tap
  or a nervous second scan does not fill the screen.
* Text is plain: control and direction-override characters are removed, lengths are cut (name 120, who to meet 200,
  student 120, class 50, details 300) and nothing is ever rendered as HTML.
* The page is `noindex`, and it is sent with `referrer: no-referrer` so the secret link is not passed on to other sites.

## What Student Affairs sees

`GET /api/visits` (Student Affairs and the system administrator inside a school; nobody else, the view-only manager included):
the day range (Saudi time, up to 1,000 visits, with a "more than shown" notice), the badge count (`?count=1`, waiting requests of
the last 24 hours), one visit's history (`?events=<id>`), the complete backup (`?backup=1`) and the visitors report
(`?report=1`, in pages that belong to one moment so a visit that arrives while the report loads cannot move them). Updates carry
the **revision** the screen read: if somebody else changed the visit first the second save is refused with "changed from another
device, refresh" instead of overwriting. Every step is written to the visit's history with who did it.

## Data and privacy

Three global tables (`khotwa_visitor_portals`, `khotwa_visits`, `khotwa_visit_events`) keyed by `school_id`, like the cafeteria
tables, so schools that already exist need no per-school table. The school always comes from the signed session, never from the
request. A school's visitors are **never shown to another school**, and **deleting a school deletes its link, its visits and
their history** (names and mobile numbers are personal data). A small table, `khotwa_visit_limits`, holds the rate-limit counters
and is tidied from time to time.

## What changed in existing code

* The Visitors screen, the visitors count on the Student Affairs home and the period visitors report now call `/api/visits`
  (the school's own data) instead of `/api/visitors`. **`/api/visitors` is untouched and still there** for the other tools and
  tests that use it; it is the proxy to the outside visitor service and is wired to the default school only.
* Visits that were registered in the outside service **stay there**. They are not copied: they are the default school's and the
  service was never part of this repository. If you need them, keep `VISITOR_PORTAL_URL` and use the service's own tools.
* The gateway opens `/visit` and `/api/visit` without a session (one line in `lib/standalone-auth.ts`). Nothing else changed.
* `lib/ui-translations.ts` has English for the new controls; the Visitors screen has the portal buttons and shows the details
  a visitor wrote.

## Settings

The link is built from `KHOTWA_APP_URL`, or the first `KHOTWA_PUBLIC_ORIGINS` when that is not set; if neither is set the
screen uses the address it is open on. `KHOTWA_PUBLIC_ORIGINS` is also what the origin check trusts behind the Coolify proxy.
No new setting is needed.
