// The school manager's dashboard starts on the Riyadh day (it used the UTC date, which is still yesterday between 00:00 and 03:00
// in Riyadh). The default range «last 30 days up to today» is checked against an independent Riyadh calendar.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertions} from './support/checks.mjs';
import {addDays, riyadhDayOf, riyadhToday} from '../lib/dates.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks += 1; });

// An independent way to get the Riyadh calendar day of an instant (no helper of ours).
const riyadhCalendar = (ms) => new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
const oldUtcToday = (ms) => new Date(ms).toISOString().slice(0, 10);
const oldDaysAgo = (ms, n) => new Date(ms - n * 86400000).toISOString().slice(0, 10);

let differs = 0;
for (let ms = Date.UTC(2026, 0, 1); ms < Date.UTC(2027, 0, 1); ms += 37 * 60000) {
  const day = riyadhDayOf(new Date(ms).toISOString());
  eq(day, riyadhCalendar(ms), `today at ${new Date(ms).toISOString()}`);
  for (const n of [0, 1, 6, 29, 30]) eq(addDays(day, -n), riyadhCalendar(ms - n * 86400000), `${n} days ago at ${new Date(ms).toISOString()}`);
  if (oldUtcToday(ms) !== day) differs += 1;
}
ok(differs > 1500 && differs < 2100, 'the old UTC date was wrong for 3 hours of every 24 (an eighth of the instants)');
eq(oldDaysAgo(Date.UTC(2026, 11, 10, 22, 30), 29), '2026-11-11', 'the old range at 01:30 on 11 December in Riyadh started on 11 November');
eq(addDays(riyadhDayOf('2026-12-10T22:30:00Z'), -29), '2026-11-12', 'the new range starts on 12 November, 29 days before 11 December');
ok(/^\d{4}-\d{2}-\d{2}$/.test(riyadhToday()), 'riyadhToday gives a day');

const source = readFileSync('app/manager/school-manager-dashboard.tsx', 'utf8');
ok(!/toISOString\(\)\.slice\(0, ?10\)/.test(source), 'the dashboard takes no date from the UTC clock');
ok(/const today = \(\) => riyadhToday\(\);/.test(source) && /const daysAgo = \(n: number\) => addDays\(riyadhToday\(\), -n\);/.test(source), 'today and daysAgo use lib/dates.ts');
console.log(`ok: manager dashboard day (${checks} checks)`);
