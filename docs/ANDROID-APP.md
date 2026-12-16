# Khotwa for Android (native app)

The native Android app in `android/` is the twin of the native iPhone app in `ios/` ([IOS-APP.md](IOS-APP.md)): the same screens for every account, the same
server routes, the same Arabic and English wording, the same account rules. It is written in Kotlin with Jetpack Compose, mirroring `ios/Khotwa` file by file
(`Features/Staff/CasesScreen.swift` → `features/staff/CasesScreen.kt`), so a change to one app has an obvious place in the other.

It replaces, for Android, the older app in `mobile/` that shows the website inside a frame ([MOBILE-APP.md](MOBILE-APP.md)), which is retired. The native app
owns the application id `com.riadah.khotwa` on Google Play; the shell now defaults to `com.riadah.khotwa.web`, so the two can never be confused. Anyone who
installed the shell's test file (`mobile-v1.0.0`, same id, debug key) uninstalls it before installing from Google Play.

## What each account gets

The same as on the iPhone (see the table in IOS-APP.md):

| Account | Home |
|---|---|
| Parent | Home, follow-up, cafeteria (balance, limits, menu, online top-up, receipts), messages, my account. A parent on the school's temporary password changes it first. |
| School manager | The school's figures, my account. |
| Absence officer | The day's roll by class, and the Noor absence report (Excel). |
| Student Affairs agent | Today, cases, attendance (rounds, card scan, absentees, follow-up centre), students (add, edit, archive), and under More: leave requests, notices to parents, group case entry, the group message, inbox, trips and consents (PDF), admissions and transfers, attendance reports with comparisons, Excel and the school calendar. |
| Cafeteria manager / agent | Sell (with product and student-card scanning), transfers, menu, sales, messages, my account. |
| System administrator | Not opened in the app, as on the iPhone: the console stays on the website. |

**Account rules** (the same server checks as the iPhone and the website): sign-in only, with one box for an e-mail, a mobile number or an Iqama; no sign-up and no
self-deletion in the app (the school creates and switches off accounts); «Download my data» and «Name, e-mail and password» open the website.

## Differences from the iPhone app

* **Saved sign-in uses the fingerprint (or face unlock where the phone has a strong one)** instead of Face ID / Touch ID. The details are encrypted with a key
  in the phone's Android Keystore that only opens after a strong biometric check, and the key is invalidated when a new fingerprint is added.
* **Push notifications go through Firebase Cloud Messaging** (Apple's service on the iPhone). The app asks for the notification permission once, after a
  parent signs in. See [PUSH-NOTIFICATIONS.md](PUSH-NOTIFICATIONS.md) for the server side.
* Android's own controls stand in for iOS ones: the system back button and back arrow, Material date pickers, the share sheet, Chrome Custom Tabs for web pages.
* Files the app makes (Excel reports, trip consent PDFs) are offered through the share sheet; the consent PDF also opens in the phone's PDF viewer for printing.

## Layout of `android/`

```
android/
  app/build.gradle.kts         version, application id, KHOTWA_HOST (the school site), signing from environment variables
  app/src/main/java/com/riadah/khotwa/
    core/                      server client, session, language, saved sign-in (Keystore), push, dates, models
    ui/                        colours, text styles, shared pieces, navigation, camera scanner
    features/gateway/          launch, sign-in, choose an account
    features/common/           my account, password change
    features/parent|cafeteria|inbox|manager|absence|staff|cafestaff/
  app/src/test/                unit tests (ported from ios/KhotwaTests)
```

## Building

With Android Studio (or the Android SDK and JDK 17): open `android/` and run, or `cd android && ./gradlew assembleDebug`. To point the app at another site (a
staging copy), set `KHOTWA_HOST` when building.

GitHub (`.github/workflows/android.yml`) builds the app, runs the unit tests and Android lint, and builds an unsigned release bundle for every change under
`android/`. Each run keeps a **test APK** (`khotwa-android-test-apk`, under the run's Artifacts): unzip it and install it on any Android phone that allows installing
apps from outside the store. It talks to the live site and installs beside a store copy (its id ends in `.debug`). This workflow is what proves the Kotlin
compiles; there was no Android SDK on the machine that wrote it.

## Publishing on Google Play (owner's steps)

Nothing is uploaded to Google Play by the repository; these steps need the owner's Google account.

1. **Developer account.** play.google.com/console, one-time fee of 25 US dollars. An **organisation** account (needs the company's D-U-N-S number) is the better
   fit for a school product. A **personal** account created after November 2023 must first run a closed test with at least 12 testers for 14 days before it
   can publish to production.
2. **Upload key** (it signs every build; Google Play then re-signs with its own app signing key). On any computer with Java:
   `keytool -genkeypair -v -keystore khotwa-upload.jks -alias khotwa -keyalg RSA -keysize 4096 -validity 10000`. Keep the file and both passwords
   somewhere safe outside the repository. If it is ever lost, Play support can reset the upload key; the app keeps its id.
3. **Repository secrets** (GitHub > Settings > Secrets and variables > Actions):

   | Secret | Value |
   |---|---|
   | `KHOTWA_UPLOAD_KEYSTORE_BASE64` | the `.jks` file as base64 (`base64 -w0 khotwa-upload.jks`) |
   | `KHOTWA_UPLOAD_STORE_PASSWORD` | the keystore password |
   | `KHOTWA_UPLOAD_KEY_ALIAS` | `khotwa` (the alias you chose) |
   | `KHOTWA_UPLOAD_KEY_PASSWORD` | the key password |
   | `KHOTWA_GOOGLE_SERVICES_JSON_BASE64` | optional, for push: the `google-services.json` from Firebase (step 4) as base64 |

4. **Push notifications (optional but expected by parents).** In console.firebase.google.com create a project, add an Android app with package
   `com.riadah.khotwa`, download `google-services.json` (secret above) and give the server a service-account key as described in PUSH-NOTIFICATIONS.md.
   Without them the app works with push off.
5. **Build the bundle.** GitHub > Actions > **Android release bundle** > Run workflow > branch `main`. The signed `.aab` is kept on the run
   (`khotwa-android-release-aab`). Each upload needs a bigger version code: by default it is 1000 + the run number.
6. **Create the app in the Play Console**: default language Arabic, app (not game), free. Upload the `.aab` to **Internal testing** first and add testers by e-mail
   (no review wait), then Closed testing / Production.
7. **Store listing and policies** (drafted, with the Data safety answers, in [STORE-LISTING.md](STORE-LISTING.md)): short and full description, the icon (512 × 512, from `ios/Khotwa/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png`), a feature
   graphic (1024 × 500), phone screenshots, the privacy policy `https://khotwa-ksa.com/privacy`, content rating questionnaire, target audience (adults: staff and
   parents; the app is not designed for children), and **Data safety**: name, e-mail, phone number and the school's records about students are collected, linked
   to the person, encrypted in transit, not shared with third parties, not used for ads. Play's account-deletion requirement is for apps where people create their own
   accounts; Khutwa's accounts are created and switched off by the school, so say so in the form (and give the school's contact page if Play asks for a link).
8. **App access**: Khutwa has no public sign-up, so give reviewers a demo school with one demo account per role and its passwords (a parent whose password was already
   changed), as for Apple (MOBILE-APP.md, «App Review notes»).
9. **Who can install it.** Google Play has no «unlisted» listing like Apple's. The choices are a normal public listing (anyone can install it, but only people with
   an account the school created can use it, which reviewers accept for login-only apps), closed testing tracks limited to e-mail lists, or a private app through
   **Managed Google Play** for organisations that run it (school-owned devices; parents' own phones would need a work profile).

## Not in this version

* The same items as the iPhone app (IOS-APP.md, «Not in this version»).
* The older shell's cafeteria arrival and leaving tracking in the background and its in-app update button are not part of the native apps (neither on iPhone nor Android).
* The app has not been run on a phone by its author: it compiles and passes its tests on GitHub, and the first install of the test APK is the real check of layout,
  the camera scanner, the fingerprint sign-in and the Arabic wording.
