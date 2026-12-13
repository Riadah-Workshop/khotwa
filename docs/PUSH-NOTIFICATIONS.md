# Push notifications for parents

A parent no longer has to open the app, or wait for a WhatsApp message, to learn that something happened. The phone shows a short alert, and the details are inside the app.

## What sends a push

| What happened | Who is told | What the lock screen says |
| --- | --- | --- |
| Student Affairs sends an in-app notice about a child (any category) | the child's parent | «إشعار من المدرسة» – a new notice is waiting |
| Student Affairs presses **«Send to the app»** in a case's notice dialog (an early leave, a late arrival, a visit…) | the child's parent | the same «إشعار من المدرسة»: the case type decides the notice category inside the app (an early leave is an *exit* notice), the lock screen says no more |
| Student Affairs answers a leave request (Istithan) | the parent who asked | «طلب الاستئذان» – the request was answered |
| The system administrator sends an announcement to parents | every parent in the audience (all, or the chosen schools) | «إعلان جديد» |
| A child is marked **absent today** (by Student Affairs or by the absence officer) | the child's parent | «الحضور والغياب» – one of your children was marked absent today |

Rules that keep it calm and safe:

- **Nothing private on the lock screen.** A push never carries a child's name, the category of a notice, the reason, a date or the text of a notice. It says that something is waiting. Anybody holding the phone sees only that.
- **An absence is announced once per child per day**, however many times the class is saved afterwards, and only for **today**: correcting an earlier day sends nothing. Only children who were *not* absent already are announced, so scanning a card or re-saving a class does not repeat it.
- **Only parents with the app and notifications on are asked about.** A parent with no phone registered costs nothing: no alert marker is stored and the relay is not called.
- **A push never blocks the work it reports.** The notice, the leave answer, the announcement and the attendance are saved first; if the relay or Apple is down the push is dropped and the work stands (the in-app inbox still has it).
- **Dead phones are switched off.** When Apple says a token is gone (app removed, notifications turned off) the device is marked `disabled_at` and never tried again; it comes back when the app registers again.

## How it works

```
app (parent signs in) ──► /api/parent/push  {register, token}      stores the phone for the parent
                                                              (table khotwa_push_devices)
Student Affairs / officer / administrator acts
        │ saved first
        ▼
 lib/push.ts  (the website)  ──► http://127.0.0.1:3765/internal/push   (the private relay, token-protected)
                                        │ scripts/smtp-relay.mjs
                                        ▼
                               scripts/apns-sender.mjs ──► Apple (APNs, HTTP/2)
```

- The **Apple key never reaches the website.** It is read only by the relay process (the same local process that already holds the mail password); the website's variables list does not include it. The website only knows the relay's local address.
- The relay answers per device `sent`, `gone` or `failed`; the website switches off the `gone` ones.
- `khotwa_push_devices` holds one row per phone: the token, the parent's number, `production` or `sandbox`, the app version and the times. A phone belongs to whoever registered it last (a phone handed to another parent moves to her); a parent can only remove her own. A parent keeps her newest 8 phones.
- `khotwa_push_sent` holds the once-a-day absence markers; markers older than two weeks are swept when any phone registers.
- Signing out in the app takes the phone's token back first, so the next person using the phone gets nothing meant for the last one. If the session simply expires, the token stays until the next parent registers it or Apple reports it dead.
- Deleting a parent account in the administrator console deletes her phones too.
- Registering a phone is not written to the change log (it happens on every launch).

## What the owner has to do (once)

None of this can be done from the code; do it in your own accounts. **Never paste the key or its text into a chat, an issue or a pull request.**

1. **Apple Developer → Identifiers → `com.riadah.khotwa`:** make sure **Push Notifications** is enabled. The TestFlight workflow signs automatically with your App Store Connect key and normally switches it on by itself when the new entitlement appears; check it if the next TestFlight run complains about `aps-environment`.
2. **Apple Developer → Keys → (+):** create a key with **Apple Push Notifications service (APNs)**. Download the `.p8` file (Apple lets you do it once), and note the **Key ID** (10 characters). Your **Team ID** (10 characters) is under Membership details. One key serves both the test and the real Apple servers.
3. **Coolify → the Khotwa application → Environment variables** (mark them as secrets), then **redeploy**:
   - `KHOTWA_APNS_KEY_BASE64` – the `.p8` file as one line of base64 (on your computer: `base64 -w0 AuthKey_XXXXXXXXXX.p8`; on a Mac: `base64 -i AuthKey_XXXXXXXXXX.p8`). Alternatively `KHOTWA_APNS_KEY_P8` with the file's text and `\n` for line breaks.
   - `KHOTWA_APNS_KEY_ID` – the Key ID.
   - `KHOTWA_APNS_TEAM_ID` – the Team ID.
   - `KHOTWA_APNS_TOPIC` – only if the bundle id is not `com.riadah.khotwa`.
4. **Ship a new iOS build** (the TestFlight workflow). Parents are asked once for permission after they sign in.
5. **Check it:** sign in as a parent on the TestFlight build, allow notifications, then have Student Affairs send that parent a notice. The phone should buzz within a few seconds.

**For App Store review (later):** the phone's push token is stored against the parent's number, so mention it in the App Store privacy answers about identifiers (check Apple's current wording); it is deleted at sign-out or when the parent account is deleted.

Until step 3 is done the relay answers «not configured», nothing is sent and nothing breaks.

If something does not arrive: the relay logs `khotwa_local_push_relay_failed` (never a token or a message), the website logs `khotwa_push_failed`, and «Server health» in the administrator console lists `khotwa_push_devices` as missing if migration 0044 was not applied.

## In the app

- `ios/Khotwa/Core/PushRegistration.swift`: asks permission (once; a «no» is respected), asks Apple for the token, registers it with the server while a parent is signed in, removes it at sign-out. Staff roles are never asked.
- The `aps-environment` entitlement is declared in `ios/project.yml` (`development` in the project; Xcode signs it as `production` for TestFlight and the App Store). Builds run from Xcode use Apple's test servers (`sandbox`); TestFlight and App Store builds use the real ones.
- A notice that arrives while the app is open is shown as a banner.

## Tests

`scripts/test-push.mjs` (the rules, the Apple sender against a local HTTP/2 server, the relay door, the website's side on SQLite, and that the app, server, image and launcher agree), `scripts/test-push-routes.mjs` (the route and the hooks through the real gateway) and `ios/KhotwaTests/PushRegistrationTests.swift`.

## Not done on purpose

- **Android** – there is no Android app yet.
- **Staff alerts** (for example «a leave request arrived for Student Affairs») – parents only for now; the table and sender are not parent-specific beyond the lookup in `lib/push.ts`.
- **Opening the exact notice from the alert** – tapping the alert opens the app; the push already carries `kind` and `nid` for a later deep link.
- **A per-school switch for the automatic absence alert** – it is on whenever a parent has the app with notifications allowed. If a school should not send it, say so and it can become a school setting.
