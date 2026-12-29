# App Store and Google Play: listing, privacy answers and review notes (draft)

Everything the two stores ask before the apps can go out, in one place, drafted from what the code actually collects and sends. The owner fills
the `[TO FILL]` parts and pastes the rest into App Store Connect and the Play Console. Nothing here changes the apps.

Both apps: iPhone/iPad `ios/` (bundle id `com.riadah.khotwa`, iOS 16 or newer, iPhone and iPad), Android `android/` (application id
`com.riadah.khotwa`, Android 8.0 / API 26 or newer). Privacy policy: `https://khotwa-ksa.com/privacy`; terms: `https://khotwa-ksa.com/terms`
(`lib/legal-pages.ts`; both still carry `[TO FILL]` parts that must be completed first, and the page says "draft" until `LEGAL_DRAFT` is false).

Related: building and uploading (docs/IOS-APP.md «Sending a build to TestFlight», docs/ANDROID-APP.md «Release»), distribution choices
(docs/MOBILE-APP.md «Store distribution: registered schools only»), push (docs/PUSH-NOTIFICATIONS.md), accounts (docs/ACCOUNT-SECURITY.md).

---

## 1. Listing text

### Name and short lines

| Field | Limit | Arabic | English |
|---|---|---|---|
| App name (both stores) | 30 | خطوة - شؤون الطلاب | Khotwa - Student Affairs |
| Subtitle (App Store) | 30 | تواصل المدرسة وولي الأمر | School and parents, together |
| Short description (Google Play) | 80 | متابعة حضور الأبناء وحالاتهم والمقصف، وأعمال شؤون الطلاب للمدارس المسجّلة | Attendance, cases and cafeteria for parents; school tools for registered schools |
| Keywords (App Store, comma separated) | 100 | مدرسة,غياب,حضور,ولي أمر,شؤون الطلاب,مقصف,استئذان,تأخر,وكيل,نور | school,attendance,absence,parents,student affairs,cafeteria,leave,late |
| Promotional text (App Store, can change without review) | 170 | لأولياء الأمور ومنسوبي المدارس المسجّلة في خطوة: الحضور والحالات والاستئذان والمقصف في مكان واحد. | For parents and staff of schools registered with Khotwa: attendance, cases, leave and the cafeteria in one place. |

Category: **Education** (secondary: Productivity). Price: free. Contains ads: no. In-app purchases: none (cafeteria top-ups are paid on the payment
provider's page and go to the school cafeteria, not to the app).

### Full description (Arabic)

```
خطوة نظام لإدارة شؤون الطلاب في المدارس السعودية. التطبيق مخصّص للمدارس المسجّلة في خطوة فقط: لا يوجد تسجيل عام، وتنشئ المدرسة حسابات منسوبيها وأولياء أمور طلابها.

لولي الأمر:
• حضور الابن وغيابه وتأخره يومًا بيوم في تقويم شهري.
• حالات الابن في المدرسة (التأخر والاستئذان والسلوك) ومتابعتها.
• طلب استئذان وخروج مبكر ومتابعة ردّ المدرسة.
• إبلاغ المدرسة بغياب قادم مع السبب ومرفق اختياري.
• الموافقة على الرحلات والأنشطة أو الاعتذار عنها.
• جهات الاتصال للطوارئ وملاحظات صحية وغذائية، مع اختيار ما يراه المقصف منها.
• رفع شكوى ومتابعة ردّ المدرسة عليها.
• مقصف فسحتي: الرصيد والحد اليومي والأصناف المسموحة وشحن المحفظة وبطاقة الابن.
• إشعارات المدرسة على الجوال، دون ذكر اسم الطالب على شاشة القفل.

لمنسوبي المدرسة:
• وكيل شؤون الطلاب: الحالات والحضور وجولات الفصول ومسح بطاقة الطالب، ومتابعة الغياب المتكرر، والاستئذانات، وإشعارات أولياء الأمور، والرحلات والموافقات، والتقارير.
• مدير المدرسة: مؤشرات المدرسة وعمل وكيل شؤون الطلاب ومقارنة الأشهر (اطّلاع فقط).
• مسؤول الغياب: تحضير الصباح لكل فصل وتقرير الغياب بصيغة ملف نور.
• المقصف: البيع بمسح بطاقة الطالب، والتحويلات، والقائمة والمخزون، والمبيعات.

الدخول بالبريد الإلكتروني أو رقم الجوال، مع إمكانية الفتح ببصمة الوجه أو الإصبع. البيانات محمية ومنفصلة لكل مدرسة، ولا إعلانات ولا تتبّع.
```

### Full description (English)

```
Khotwa is a student affairs system for Saudi schools. The app is only for schools registered with Khotwa: there is no public sign-up, and the school creates the accounts of its staff and of its students' parents.

For parents:
• Your child's attendance, absence and lateness day by day, in a monthly calendar.
• Your child's cases at school (lateness, leave, behaviour) and their follow-up.
• Ask for early leave and follow the school's answer.
• Tell the school about a coming absence, with the reason and an optional attachment.
• Accept or decline trips and activities.
• Emergency contacts and health or diet notes, and choose which notes the cafeteria sees.
• Raise a complaint and follow the school's reply.
• Fushati cafeteria: balance, daily limit, allowed items, wallet top-up and your child's card.
• School notifications on your phone that never name a child on the lock screen.

For school staff:
• Student Affairs: cases, attendance and class rounds, student card scanning, repeated-absence follow-up, leave requests, notices to parents, trips and consents, and reports.
• School manager: the school's figures, Student Affairs' work and month-on-month trends (read only).
• Absence officer: the morning roll for each class and the absence report in the Noor file layout.
• Cafeteria: selling by scanning the student's card, transfers, menu and stock, and sales.

Sign in with an e-mail or a mobile number, and open the app with Face ID or a fingerprint. Each school's data is kept apart. No ads and no tracking.
```

**Before pasting:** the Android app does not yet have every parent and staff screen listed (today it has no absence notices, activity approvals,
emergency contacts and notes, complaints, or the newer Student Affairs and manager screens; see docs/ANDROID-APP.md). For Google Play, remove the
lines it does not have yet, or wait for those screens. Apple and Google both reject a description that promises features the build lacks.

### Graphics

* Icon: `ios/Khotwa/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png` (App Store 1024 x 1024; Play 512 x 512 from the same file).
* Screenshots from the demo school only, never a real one: App Store needs 6.9" iPhone and 13" iPad sets (the app runs on iPad); Play needs at least
  2 phone screenshots and a 1024 x 500 feature graphic. `[TO FILL: screenshots]`
* Support URL (App Store, required): `[TO FILL: support page or contact address]`. Marketing URL (optional): `https://khotwa-ksa.com`.

---

## 2. App Store privacy label («App Privacy» in App Store Connect)

Answer **"Yes, we collect data from this app"**. For every type below: **Linked to the user: Yes. Used for tracking: No. Purpose: App
Functionality** (plus the extra purpose where shown). "Collected" means the app sends it to Khotwa's server, which keeps it longer than the request.
These answers must match `ios/Khotwa/PrivacyInfo.xcprivacy`, which declares the same types (PR #124): keep the two in step, or Apple's upload check
reports the mismatch.

| Apple data type | Collected | Why (what the code does) |
|---|---|---|
| Contact Info > Name | Yes | staff names; the guardian's name and children's names in school records; names of emergency contacts a parent adds |
| Contact Info > Email Address | Yes | staff sign in with an e-mail |
| Contact Info > Phone Number | Yes | parents and cafeteria staff sign in with a mobile number; guardians' and emergency contacts' numbers |
| Contact Info > Physical Address | No | |
| Health & Fitness > Health | Yes | parents' health, allergy and diet notes; the reason of an absence notice (hospital, illness); first-aid cases (a medical report attached to an absence notice is added on the website, not in the app) |
| Financial Info > Payment Info | No | card details are typed on the payment provider's page and never reach Khotwa |
| Financial Info > Other Financial Info | Yes | the cafeteria wallet balance and limits, the picture of a bank transfer receipt |
| Purchases > Purchase History | Yes | the child's cafeteria purchases and top-ups |
| Location > Precise Location | Yes | the school bus driver's phone records the bus's place second by second during an open trip only, even when the app is closed (the «Always» permission), and a parent may mark a child's pick-up place; linked to the account, never used for tracking. Update the App Store Connect label to match |
| Sensitive Info | Yes | parents' notes may describe a disability or a mental or learning need; the school's care file holds family and health notes |
| Contacts | No | emergency contacts are typed in by the parent; the app never reads the phone's address book |
| User Content > Photos or Videos | Yes | transfer receipt pictures, evidence pictures uploaded by staff (absence-notice attachments are added on the website only) |
| User Content > Other User Content | Yes | complaints and their conversation, leave requests, notes, cases written by staff |
| User Content > Customer Support | No | |
| Browsing / Search History | No | |
| Identifiers > User ID | Yes | the account id the server keeps for each account, and the sign-in identifier (a cafeteria agent may sign in with a residence or national ID number) |
| Identifiers > Device ID | Yes (conservative) | the push token for notifications. Apple does not clearly class an APNs token as a device ID; declaring it costs nothing, leaving it out risks a rejection `[TO CONFIRM]` |
| Usage Data > Product Interaction | Yes, also *Analytics: No* | the sign-in record (time, role, website or app, app version) and the change log (who changed which record, when); purpose App Functionality |
| Diagnostics (crash data, performance) | No | the native app sends no error reports (the website's error reports do not come from this app) |

Tracking: **No**. The app has no advertising SDK and does not link data with other companies' data. App Tracking Transparency is not needed.

**Age rating questionnaire:** no violence, sexual content, gambling, contests, horror or drugs. Unrestricted web access: no. Messaging / user-generated
content: yes, limited: parents and school staff write to each other (complaints, notes), moderated by the school `[TO CONFIRM answer in the current
questionnaire]`. **Made for Kids: No** (the users are adults: staff and parents; students have no accounts).

---

## 3. Google Play Data safety

**Does the app collect or share any of the required user data types? Yes. Is all collected data encrypted in transit? Yes** (HTTPS only).
**Do you provide a way for users to request that their data is deleted? Yes**: accounts are created and removed by the school; erasure requests go
to the school or to the privacy contact on `/privacy` (`[TO FILL: privacy contact]` there first). Play's in-app account deletion rule is for apps where
people create their own accounts; Khotwa has none, so say so.

**Shared: No** for every type: the parties that receive data (the e-mail provider, Google Firebase Cloud Messaging, Moyasar, the host) act for Khotwa
as service providers, which Play does not count as sharing. **Processed ephemerally: No.** Purposes: **App functionality** and **Account management**;
add **Fraud prevention, security, and compliance** where shown.

| Play category > type | Collected | Required or optional | Purposes | Today in the Android app |
|---|---|---|---|---|
| Personal info > Name | Yes | Required | App functionality, Account management | yes |
| Personal info > Email address | Yes | Required (staff) | Account management | yes |
| Personal info > Phone number | Yes | Required (parents, cafeteria staff) | Account management | yes |
| Personal info > User IDs | Yes | Required | Account management, Security | yes |
| Personal info > Other info | Yes | Required | App functionality (students' school records: grade, class, attendance, cases) | yes |
| Financial info > Purchase history | Yes | Optional (cafeteria schools) | App functionality | yes |
| Financial info > Other financial info | Yes | Optional | App functionality (wallet balance, transfer receipts) | yes |
| Health and fitness > Health info | Yes | Optional | App functionality | not yet (parents' notes and absence notices come with those screens) |
| Messages > Other in-app messages | Yes | Optional | App functionality (complaints and their conversation, leave requests) | leave requests yes; complaints not yet |
| Photos and videos > Photos | Yes | Optional | App functionality (receipt pictures) | yes |
| Files and docs | Yes | Optional | App functionality (PDF receipts, attachments) | yes |
| App activity > App interactions | Yes | Required | Security, compliance (sign-in record, change log) | yes |
| App activity > Crash logs / Diagnostics | No | | | |
| Device or other IDs | Yes | Optional (only if notifications are allowed) | App functionality (Firebase Cloud Messaging token) | yes |
| Location | No | | the Android app has no location permission | |
| Contacts, Calendar, Audio, Web browsing | No | | | |

Update the Data safety form when the Android app gains the screens marked "not yet". Google's ML Kit barcode library runs on the phone; check
Google's own Data safety guidance for ML Kit and add what it lists `[TO CONFIRM]` (the privacy page has the same open point).

**App content declarations in the Play Console:** Ads: no. Target audience: 18 and over (staff and parents; not designed for children). Content rating:
IARC questionnaire, category Reference/Education, users can communicate: yes (with the school only). News app: no. Government app: no. Financial
features: none `[TO CONFIRM: the cafeteria wallet is the school's, the app moves no money itself]`. Health apps declaration: no health features.

---

## 4. Review notes and test accounts

### App Store Connect > App Review Information

* **Sign-in required: Yes.** User name / password: `[TO FILL: demo parent account]` (one account in the field; the others in the notes).
* **Notes** (paste and fill):

```
Khotwa is a private student affairs system for registered Saudi schools. There is no public sign-up: each school creates the accounts of its own staff and of its students' parents, so the app is only useful to people a school has registered. We have requested Unlisted App Distribution for this reason.

All review accounts belong to a demo school with invented data ([TO FILL: demo school name]):
- Parent with two linked children: [TO FILL: mobile number] / [TO FILL: password]
- Student Affairs agent: [TO FILL: e-mail] / [TO FILL: password]
- School manager (read only): [TO FILL: e-mail] / [TO FILL: password]
- Absence officer: [TO FILL: e-mail] / [TO FILL: password]
- Cafeteria agent: [TO FILL: mobile number] / [TO FILL: password]

The camera is used to scan a student's card or attendance barcode and product barcodes at the cafeteria. Face ID is optional and only unlocks the saved sign-in on this device. Notifications are for parents and never show a child's name on the lock screen. Card payments for cafeteria top-ups happen on the payment provider's page (Moyasar), not in the app; there are no in-app purchases.

Accounts are created and removed by the school; erasure requests are handled by the school or through the contact in the privacy policy (https://khotwa-ksa.com/privacy).
```

* Contact information: `[TO FILL: name, phone, e-mail of the person Apple can call]`.

Make the demo parent's password one that was **already changed** (a temporary password opens the password change first). Switch the demo
accounts off after the review, or keep them for the next update's review.

**Camera permission text:** `NSCameraUsageDescription` in `ios/project.yml` names both uses, the student card scan that records attendance in
Student Affairs and the card and product barcodes at the cafeteria (PR #124). Apple rejects purpose strings that do not describe every use
(guideline 5.1.1), so make sure the review build includes that change.

### Google Play > App content > App access

"All or some functionality is restricted": give the same demo accounts with the same instructions (the parent first). Say that accounts are created
by schools and there is no sign-up.

---

## 5. What the owner does, in order

### Apple (App Store Connect)

1. Finish the privacy policy and terms (`lib/legal-pages.ts`: every `[TO FILL]`, then `LEGAL_DRAFT = false`) and deploy, so the public pages are final.
2. Create the demo school and its accounts on the live site (invented names only).
3. App Store Connect > Apps > your app (created with the first TestFlight upload, docs/IOS-APP.md) > **App Information**: name, subtitle, category
   Education, content rights (no third-party content), age rating questionnaire (section 2).
4. **App Privacy**: privacy policy URL, then the data types of section 2.
5. **Pricing and Availability**: free; availability `[TO FILL: Saudi Arabia only, or more countries]`.
6. The version page (1.0): description, keywords, promotional text, support URL, screenshots (iPhone and iPad), the build from TestFlight,
   **App Review Information** (section 4), release "manually".
7. Ask for **Unlisted App Distribution** with Apple's unlisted app request form (Apple Developer > Support > Unlisted App Distribution), naming the
   app and explaining that it is for registered schools only. Apple answers by e-mail; once approved, the app is reached only through its direct link.
8. **Submit for Review**. After approval, release and share the unlisted link with schools (not publicly).

### Google (Play Console)

1. The same first two steps as Apple.
2. Create the app (docs/ANDROID-APP.md, «Release», steps 5 and 6): Arabic default, app, free; upload the signed `.aab` to **Internal testing** first.
3. **Main store listing**: name, short and full description (Android lines only, see the note in section 1), icon, feature graphic, screenshots.
4. **App content**: privacy policy, app access (section 4), ads, content rating, target audience, data safety (section 3), the other declarations.
5. If the Play developer account is a **personal** account created after November 2023, Google requires a closed test with at least 12 testers for
   14 days before production access; an organisation account does not. `[TO CONFIRM which kind the account is]`
6. Choose who can install it (docs/MOBILE-APP.md): a normal listing (anyone can install, only school accounts can use it) or Managed Google Play
   for organisations. Then send the release for review.
