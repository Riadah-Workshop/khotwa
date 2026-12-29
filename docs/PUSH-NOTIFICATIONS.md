# Push notifications for parents

A parent no longer has to open the app, or wait for a WhatsApp message, to learn that something happened. The phone shows a short alert, and the details are inside the app. iPhones are reached through Apple (APNs), Android phones through Firebase Cloud Messaging (FCM); both get exactly the same alerts.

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
- **A push never blocks the work it reports.** The notice, the leave answer, the announcement and the attendance are saved first; if the relay, Apple or Firebase is down the push is dropped and the work stands (the in-app inbox still has it).
- **Dead phones are switched off.** When Apple says a token is gone (app removed, notifications turned off: `Unregistered`, `BadDeviceToken`…), or Firebase does (HTTP 404 / `UNREGISTERED`, or 400 `INVALID_ARGUMENT` about the registration token itself), the device is marked `disabled_at` and never tried again; it comes back when the app registers again. Any other refusal (a quota, a server error, a payload Firebase does not like, a `SENDER_ID_MISMATCH` from a wrong service account) only counts as "failed", so a mistake in the setup can never switch off every phone.

## How it works

```
app (parent signs in) ──► /api/parent/push  {register, token, platform}   stores the phone for the parent
                                                                     (table khotwa_push_devices)
Student Affairs / officer / administrator acts
        │ saved first
        ▼
 lib/push.ts  (the website)  ──► http://127.0.0.1:3765/internal/push   (the private relay, token-protected)
                                        │ scripts/smtp-relay.mjs  (sorts the devices by platform)
                                        ├──► scripts/apns-sender.mjs ──► Apple (APNs, HTTP/2)                       iPhones
                                        └──► scripts/fcm-sender.mjs  ──► Google (FCM HTTP v1, messages:send)         Android phones
```

- The **Apple key and the Google service account never reach the website.** They are read only by the relay process (the same local process that already holds the mail password); the website's variables list does not include them. The website only knows the relay's local address.
- The relay answers per device `sent`, `gone` or `failed`; the website switches off the `gone` ones. A platform whose settings are missing is skipped quietly: its phones get no answer, so they are neither sent to nor switched off.
- **Registering.** The iPhone app sends `{op: "register", token, environment, appVersion}` (no platform means `ios`); the Android app sends `{op: "register", token, platform: "android", environment: "production", appVersion}`. Any other `platform` is refused (`نوع الجهاز غير صحيح`). The token is checked by platform: an Apple token is 64–200 hex characters and stored lower-case; a Firebase token is 32–1024 letters, digits, `-`, `_` and `:` and is stored exactly as sent (it is case-sensitive). Signing out (`{op: "unregister", token}`) may leave out the platform, as the Android app does; the token is then accepted in either form, and a parent can still only remove her own.
- **What Android is sent.** The same title and body as an iPhone, `android.notification.channel_id` `school` (the channel the app creates), `android.priority` `high`, a time to live of 12 hours (Apple's alerts expire after the same time), and the same data keys as on iOS: `kind` and `nid`.
- **How long an alert waits for a phone that is off.** Apple and Firebase keep the newest alert for a phone they cannot reach (switched off, no signal) and hand it over when it is back, until its expiry: 12 hours by default. A message may carry `ttlSec` (30 seconds to a day; the relay refuses anything else): the bus alerts about where the bus is now — «in the neighbourhood» 30 minutes, «30 seconds away» and «the bus has arrived» 5 minutes — expire sooner, because an old one is noise (`BUS_PUSH_TTL_SEC` in `lib/push.ts`; `timeToLive` in both senders). Nothing is shown on a phone that is off; the alert is shown when it is on again.
- **How the relay signs for Google.** It signs a short JWT (RS256, scope `https://www.googleapis.com/auth/firebase.messaging`, audience `https://oauth2.googleapis.com/token`) with the service account's private key using Node's own `crypto`, trades it for an access token, and keeps that token until five minutes before it expires (a refused token is dropped at once). No npm package is involved.
- `khotwa_push_devices` holds one row per phone: the token, the parent's number, the platform (`ios` or `android`, migration 0047 widened it), `production` or `sandbox`, the app version and the times. A phone belongs to whoever registered it last (a phone handed to another parent moves to her); a parent can only remove her own. A parent keeps her newest 8 phones.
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

### Android (Firebase Cloud Messaging)

1. **Firebase console → Add project** (or use an existing Google Cloud project). Google Analytics is not needed.
2. **Project settings → General → Add app → Android**, with the package name **`com.riadah.khotwa`**. Download **`google-services.json`** and give it to the Android build (it goes at `android/app/google-services.json`, which git ignores, or into the build's secret store if the build pipeline writes it there; `android/app/build.gradle.kts` applies the Google services plugin only when the file is present). This file only identifies the Firebase project to the app; it is not the server key. Without it the app simply never asks for a token and nothing breaks.
3. **Google Cloud console → APIs & Services → Library**: make sure the **Firebase Cloud Messaging API** (the HTTP v1 one) is **enabled** for the project. The old "legacy" server key is not used.
4. **Project settings → Service accounts → Generate new private key.** This downloads a JSON key file for a service account allowed to send messages (the default *firebase-adminsdk* account is; a narrower account needs the *Firebase Cloud Messaging API Admin* role). Keep the file safe and delete it from your computer once it is stored.
5. **Coolify → the Khotwa application → Environment variables** (mark it as a secret), then **redeploy**:
   - `KHOTWA_FCM_SERVICE_ACCOUNT_BASE64` – the JSON key file as one line of base64 (on your computer: `base64 -w0 your-key-file.json`; on a Mac: `base64 -i your-key-file.json`). Alternatively `KHOTWA_FCM_SERVICE_ACCOUNT` with the file's JSON text on one line.
   - `KHOTWA_FCM_PROJECT_ID` – only if the project to send through is not the `project_id` written in the key file.
6. **Ship a new Android build** that includes `google-services.json`. Parents are asked once for permission after they sign in (Android 13 and later ask; older versions allow it by default).
7. **Check it:** sign in as a parent on the Android build, allow notifications, then have Student Affairs send that parent a notice.

Until step 5 is done the relay skips Android phones quietly; iPhones keep working.

**For App Store review (later):** the phone's push token is stored against the parent's number, so mention it in the App Store privacy answers about identifiers (check Apple's current wording); it is deleted at sign-out or when the parent account is deleted. The same goes for Google Play's Data safety form (a device identifier, collected for app functionality).

Until step 3 (iPhones) or step 5 of the Android part is done the relay answers «not configured» for that platform, nothing is sent to it and nothing breaks.

If something does not arrive: the relay logs `khotwa_local_push_relay_failed` (never a token or a message), the website logs `khotwa_push_failed`, and «Server health» in the administrator console lists `khotwa_push_devices` as missing if migration 0044 was not applied. If Android phones are refused with «تعذر حفظ الجهاز» (503), migration 0047 (which lets the `android` platform into the table) has not been applied yet.

## In the app

- `ios/Khotwa/Core/PushRegistration.swift`: asks permission (once; a «no» is respected), asks Apple for the token, registers it with the server while a parent is signed in, removes it at sign-out. Staff roles are never asked.
- The `aps-environment` entitlement is declared in `ios/project.yml` (`development` in the project; Xcode signs it as `production` for TestFlight and the App Store). Builds run from Xcode use Apple's test servers (`sandbox`); TestFlight and App Store builds use the real ones.
- A notice that arrives while the app is open is shown as a banner.
- Android: `android/app/src/main/java/com/riadah/khotwa/core/PushRegistration.kt` does the same (asks once, gets the Firebase token, registers it with `platform: "android"`, takes it back at sign-out) and `KhotwaMessagingService.kt` creates the `school` channel, shows a notice that arrives while the app is open, and registers a token Firebase renews.

## Tests

`scripts/test-push.mjs` (the rules, the Apple sender against a local HTTP/2 server, the Firebase sender with `fetch` replaced (the JWT, the access token cache, the message, which answers switch a phone off), the relay door and how it splits iPhones from Android phones, migration 0047, the website's side on SQLite, and that the apps, server, image and launcher agree), `scripts/test-push-routes.mjs` (the route, including the platform and the Firebase token rules, and the hooks through the real gateway) and `ios/KhotwaTests/PushRegistrationTests.swift`. Run them with `node scripts/run-tests.mjs --only test-push`.

## Not done on purpose

- **Staff alerts** (for example «a leave request arrived for Student Affairs») – parents only for now; the table and sender are not parent-specific beyond the lookup in `lib/push.ts`.
- **Opening the exact notice from the alert** – tapping the alert opens the app; the push already carries `kind` and `nid` for a later deep link.
- **A per-school switch for the automatic absence alert** – it is on whenever a parent has the app with notifications allowed. If a school should not send it, say so and it can become a school setting.
