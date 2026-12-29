# Presentation and simulations («تقديمي» and «المحاكاة»)

Public pages on the website that show Khotwa and Fushati to people who have no account: a **presentation** (the slides of the Khotwa and Fushati deck),
five **simulations** (phones side by side, driven by the visitor) and **the school-transport solution** (`/bus-solution`: one simulation of the whole trip and a
deck beside it). They open for everybody, signed in or not, in Arabic (default) and English (`?lang=en`), and each page keeps the same address when its content changes.

| Address | What it shows |
|---|---|
| `/presentation` | The 51 slides, one at a time, scaled to the window. Jump list by section, previous/next, presenter notes (`N`), full screen (`F`), arrow keys (the direction follows the language), swipe, a link to one slide (`#bus-live`), print to PDF (one slide per page). |
| `/simulation` | «How the simulation works»: what it is, how to use it, what is real and what is sample, privacy, and a card for each simulation. |
| `/simulation/fushati` | Fushati: the parent and the cafeteria employee (sign in, top-up, QR card, allowed items, scan, verification, sale, parent update). |
| `/simulation/fushati-admin` | Fushati: the cafeteria manager and the employee: adding a product by barcode (known barcode asks only for the quantity; a new barcode asks for the name once and waits at price 0 for the manager), pricing and approval, permissions, stock, sales and reports. |
| `/simulation/agent` | The Student Affairs agent's day with the parent: the round, the repeated-absence follow-up and WhatsApp notice, the absence excuse («قيد المراجعة» → «تمت المراجعة»), leave, a complaint, an activity approval. |
| `/simulation/bus` | The school bus: transport manager set-up, the parent's pick-up place with consent and absence excuse, the driver's trip (start, arrive, the 3-minute check, scan, hand entry with a reason, «all students counted»), the rear sticker, and the close that is refused until it is done. |
| `/simulation/tracking` | Live tracking, history and safe driving on one trip: the driver's phone sends a position, the transport manager sees the bus live with its driver and a running score, the school manager sees only his school's buses, and the administrator sees every school. The buttons drive the bus (speed up, brake hard, stop 5 minutes) and the same rules as the platform count the findings (over the limit, sudden change of speed, long stop away from a stop); closing saves the score, and the history replays the trip on the map. |
| `/bus-solution` | **The school transport from end to end, as one simulation with five roles on one morning trip** (school management with Student Affairs, the school manager and the system administrator; the transport company manager; the operations manager; the drivers and escorts; the parent). What one role does the others see, and a log at the side says **who is told** of each step. It shows: the company with its people and the switch for each action (a switched-off action is refused wherever it is tried, `cap_off`), moving a bus or a driver between the company's schools (`trip_open` refusal), the fleet from lists, the driver's digital papers (once only, `doc_locked`, `expiry_old`), the way the children are read (the driver's phone or fixed readers, `phone_scan_off`, `reader_scan_off`, `phone_mode`), the automatic route, the driver's trip (sign in by ID, scan, hand entry, «not riding», taking a row back, the wrong bus, a breakdown, scans waiting without signal), the close that is refused (`left_on_bus`, `unaccounted`, `no_rear_check`), the parent's notices (near, 30 seconds, here, boarded, at school, late, breakdown) with the app open, closed or the phone off (the time to live decides what arrives), the pick-up place with consent and the absence excuse, tracking (now, history with filters, replay 1×–60×) and the safe-driving score for the offices. A closing note says what is **not built** so it is not shown. |
| `/bus-solution/presentation` | **The deck of that solution**: 21 slides (cover, why, the five roles, the company, moving a bus or driver, fleet and crew, the automatic route, papers, the driver, reading the children, the trip in eight steps, safety, the parent's notices, push with the app closed, the live position and the absence excuse, tracking and replay, the safe-driving score, school management, privacy, what is built / ready with the owner's keys / not built, and the closing slide with the address of the simulation). Same viewer as `/presentation`. |

`/simulation/`, `/presentation/`, `/bus-solution/` and `/bus-solution/presentation/` (one trailing slash) are accepted. Any other address under them is not public and goes to the sign-in as before.

## What the simulations are

Every simulation is a small program that runs **inside the visitor's browser** with made-up names, amounts and times. It sends nothing, stores nothing and reads
nothing from the platform; reloading starts again. The **rules** come from the real platform (limits, times, permissions, statuses, the order of steps); the
sample data does not. A step strip at the top shows what is done and what is next, «Play full demo» runs every step, «Reset» starts again.

The same code feeds two places: these pages and the «Khotwa and Fushati lab» (an interactive page kept on Claude with the same simulations plus the impact
calculator and the revenue model).

## How it is built

```
showcase/sim/            the simulations: core.js (the framework), m-*.js (one module each), core.css; the school-transport solution is m-busall.js
                         (the module), m-busall-words.js (its words) and busall.css (its few styles), and reuses the words of m-bus.js and m-track.js
showcase/site/site.css   the few styles of the shell around a simulation
showcase/presentation/   ar/ and en/ (one .html per slide, deck.json = order and sections, deck.css), icons.json, viewer.js, viewer.css;
                         bus/ar and bus/en: the same for the school-transport deck (/bus-solution/presentation)
showcase/lab/            the lab only: impact-rev.js + .html and build-lab.py (assembles the single-file lab)
scripts/build-showcase.mjs   builds lib/showcase-pages.generated.ts from the above
lib/showcase.ts          the addresses, the headers and the response (loads the generated file on first use)
lib/standalone-auth.ts   serves them before any sign-in, next to the privacy policy and the terms
scripts/test-showcase.mjs
```

* **Change a simulation or a slide**: edit the source, run `node scripts/build-showcase.mjs`, commit the regenerated `lib/showcase-pages.generated.ts`.
  `scripts/test-showcase.mjs` fails when the generated file is not what the sources produce.
* **A deck** is an entry of `DECK_PAGES` in the build script (address, folder, the simulation its bar links to), so a second deck needs only its folder and one entry
  (plus the address in `lib/showcase.ts`). The `bus/` slides were written for the website (no narration badge to drop) with the deck's classes.
* **Words** of a simulation are `Sim.D({key: [English, Arabic]})` in its module. A key a module uses that has no text, or a text in the wrong language, fails the test.
* **Slides** are copies of the deck's slides. The site drops the narration badge (`<img data-video …>`), turns the link to the lab into `/simulation`, and
  reads the notes (`<aside>`) for the notes panel. Slides use the same classes as the deck (`deck.css`); fragments (`data-fragment-index`) appear one click at a time.
* **Security**: a page is one HTML document with one inline `<style>` and one inline `<script>`. Its Content-Security-Policy names the SHA-256 of exactly those two
  (`script-src`, `style-src`), allows style attributes (the slides use them), and closes everything else (`default-src 'none'`, `connect-src 'none'`,
  `form-action 'none'`, `frame-ancestors 'none'`). No external font, script, image or address is loaded; no web address appears in a page. Pages carry
  `X-Robots-Tag: noindex` and `Cache-Control: public, max-age=300` (so a deployed change shows within five minutes).
* The lab on Claude is built with `python3 showcase/lab/build-lab.py OUT.html`.

## What the pages say about the platform

A simulation shows a feature as **built** (green), **ready to activate** (amber: needs a setting or a key, such as online payment or push alerts) or
**planned** (red: not built). Do not show a feature as built that is not; every simulation ends with a note saying what the real platform has.
School bus phase 2 (route with traffic, AI advice, redrawing the route, the driver's route map) is shown as waiting for the owner's Google Maps and AI keys.
`/bus-solution` shows **only what exists**: alerts with the app closed are marked ready with the owner's Apple and Firebase keys, and a driver's own view of his score,
hard-braking and sharp-turn alerts, a school switcher and company screens in the iPhone app, sending positions from the website with the screen locked and an Android app
are named as not built and are not offered as actions. The keys are the owner's to place (GitHub, Coolify, the relay); no page, slide or chat carries one.

## Privacy of the presentation

The presentation holds the business slides of the deck (market, pricing, scenarios, benefits) as well as the product slides, and it is public like the
simulations. If the business slides should not be public, either remove those slides from `showcase/presentation/*/deck.json` and their files (and rebuild),
or stop serving `/presentation` from the gateway (a two-line change in `lib/showcase.ts` and the list of addresses in `scripts/test-showcase.mjs`).
