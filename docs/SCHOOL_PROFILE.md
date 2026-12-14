# School name, city and stage

Every header that names the school (the workspace top bar and every printed report, permit, letter and sheet that uses
`SchoolIdentity`) shows a second line under the school name: **city • stage**, for example `الخبر • المرحلة الابتدائية`.

- **Where it is edited:** Settings → «هوية المدرسة والتقارير» (system administrator only). The city is free text (up to 80 characters),
  the stage is a list: kindergarten, primary, intermediate, secondary.
- **Where it is stored:** the per-school `settings` table, keys `schoolCity` and `schoolStage`. No migration: a school that has not
  set them simply shows the name alone. An older screen that saves only the name leaves both untouched.
- **How it reaches the headers:** `app/school-profile-context.tsx` is filled once by the workspace from `data.settings`;
  `SchoolIdentity` reads it, so a printed report needs no extra prop. A caller may still pass `city` / `stage` itself.
- **Helpers:** `lib/school-profile.ts` (`placeLine`, `schoolLine`, `schoolProfileFrom`, `normalizeStage`, `cleanCity`).

## The Khotwa picture

The Khotwa/ATS picture (`/ats-logo.jpg`) is no longer drawn anywhere: the side brand, the footer and the report headers show the
name «خطوة» as text only. The school's own emblem stays in `SchoolIdentity`. The Ministry of Education logo and the Saudi national emblem were removed from
the app and from `public/`; the Vision 2030 mark is still shown on headers that pass `national`.
The file itself is left in `public/` because a test uses it as a sample photo.
