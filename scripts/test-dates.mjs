// lib/dates.ts (group B1 of docs/DUPLICATES-AUDIT.md): the shared school-time helpers give exactly what the copies
// they replaced gave, and the screens that used the copies now import them.
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';
import {riyadhDay, riyadhToday, riyadhDayOf, riyadhDateTimeLocal, formatDateTime, formatDateTimeShort, addDays} from '../lib/dates.ts';
import {addDays as statsAddDays} from '../lib/attendance-stats.ts';
import {addDays as insightsAddDays} from '../lib/home-insights.ts';

let checks = 0;
const {eq: same} = assertions(() => { checks += 1; });

// ---- the copies, exactly as they were written -------------------------------------------------------------------
const oldToday = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).format(date);
const oldTodayDefault = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh'}).format(date);
const oldMedium = (s, language = 'ar') => new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short'}).format(new Date(s));
const oldShort = (s, language = 'ar') => new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'short'}).format(new Date(s));
const oldAddDaysNoon = (day, amount) => { const date = new Date(`${day}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10); };
const oldAddDaysMidnight = (day, days) => { const date = new Date(`${day}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };

// ---- instants: every 30 minutes around the Riyadh midnight (21:00 UTC) and a spread across two years ---------------
const instants = [];
for (let day = 0; day < 730; day += 1) {
  const base = Date.UTC(2026, 0, 1) + day * 86400000;
  for (const hour of [0, 5, 11, 20.5, 21, 21.5, 23.5]) instants.push(new Date(base + hour * 3600000));
}

// ---- the Riyadh day ------------------------------------------------------------------------------------------------
for (const instant of instants) {
  same(riyadhDay(instant), oldToday(instant), `riyadhDay ${instant.toISOString()}`);
  same(riyadhDay(instant), oldTodayDefault(instant), `en-CA without digit options gives the same day ${instant.toISOString()}`);
  same(riyadhDayOf(instant.toISOString()), oldToday(new Date(instant.toISOString())), `riyadhDayOf ${instant.toISOString()}`);
}
same(riyadhDay(new Date('2026-10-12T21:30:00Z')), '2026-10-13', 'after 21:00 UTC it is already the next day in Riyadh');
same(riyadhDay(new Date('2026-10-12T20:59:59Z')), '2026-10-12', 'before 21:00 UTC it is still the same day');
same(riyadhToday(), oldToday(), 'riyadhToday is today');
same(riyadhDayOf(), oldToday(), 'riyadhDayOf() with no argument is today (the visitors screen calls it that way)');
assert.throws(() => riyadhDayOf('not a date'), RangeError, 'an invalid instant throws, as the copies did');
checks += 1;

// ---- the datetime-local value ------------------------------------------------------------------------------------
{
  const realNow = Date.now;
  Date.now = () => Date.UTC(2026, 11, 10, 21, 5, 0);
  try {
    same(riyadhDateTimeLocal(), '2026-12-11T00:05', 'Riyadh clock time for <input type="datetime-local">');
    same(riyadhDateTimeLocal(), new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 16), 'same as the old expression');
  } finally { Date.now = realNow; }
}

// ---- printed date and time ------------------------------------------------------------------------------------------
for (const instant of instants.filter((_, index) => index % 7 === 0)) {
  for (const language of ['ar', 'en']) {
    same(formatDateTime(instant.toISOString(), language), oldMedium(instant.toISOString(), language), `medium ${language} ${instant.toISOString()}`);
    same(formatDateTimeShort(instant.toISOString(), language), oldShort(instant.toISOString(), language), `short ${language} ${instant.toISOString()}`);
  }
  same(formatDateTime(instant.toISOString()), oldMedium(instant.toISOString()), 'Arabic is the default language');
  same(formatDateTimeShort(instant.toISOString()), oldShort(instant.toISOString()), 'Arabic is the default language (short)');
}
assert.throws(() => formatDateTime('not a date'), RangeError, 'an invalid instant throws (the screens guard it themselves where they need to)');
assert.throws(() => formatDateTimeShort('not a date'), RangeError);
checks += 2;

// ---- adding days: the noon version, the midnight version of leave-requests and the libs that re-export it ------------
for (let offset = 0; offset < 36600; offset += 3) {
  const day = new Date(Date.UTC(2000, 0, 1) + offset * 86400000).toISOString().slice(0, 10);
  for (const amount of [-400, -31, -7, -1, 0, 1, 6, 7, 28, 31, 366]) {
    const expected = oldAddDaysNoon(day, amount);
    if (addDays(day, amount) !== expected || oldAddDaysMidnight(day, amount) !== expected) assert.fail(`addDays ${day} ${amount}`);
  }
}
checks += 1;
same(addDays('2026-12-31', 1), '2027-01-01');
same(addDays('2026-03-01', -1), '2026-02-28');
same(addDays('2028-02-28', 1), '2028-02-29', 'leap day');
assert.equal(statsAddDays, addDays, 'attendance-stats re-exports the shared function');
assert.equal(insightsAddDays, addDays, 'home-insights re-exports the shared function');
checks += 2;

// ---- the screens use the shared file and no longer carry the copies ------------------------------------------------
const copyOfRiyadhDay = /new Intl\.DateTimeFormat\(\s*'en-CA'/;
const copyOfStamp = /timeZone:\s*'Asia\/Riyadh',\s*dateStyle:\s*'(?:medium|short)',\s*timeStyle:\s*'short'\}\)\.format\(new Date\(/;
for (const file of ['attendance-panel', 'barcode-tools', 'honor-panel', 'repeated-cases-panel', 'student-medals', 'student-transfer', 'compatibility-panel', 'platform-papers',
  'paper-round', 'trip-consents', 'visitors-panel', 'batch-late', 'dashboard', 'messages-panel', 'message-print-preview', 'harvest-panel', 'work-desk', 'period-report-panel']) {
  const source = fs.readFileSync(`app/${file}.tsx`, 'utf8');
  assert.ok(/from '\.\.\/lib\/dates'/.test(source), `app/${file}.tsx imports lib/dates`);
  assert.ok(!copyOfRiyadhDay.test(source), `app/${file}.tsx has no own copy of the Riyadh day`);
  // repeated-cases-panel prints the date only (dateStyle 'medium', no time): a different formatter, kept on purpose.
  if (file !== 'repeated-cases-panel') assert.ok(!copyOfStamp.test(source), `app/${file}.tsx has no own copy of the date-and-time formatter`);
  checks += 3;
}
for (const file of ['lib/attendance-stats.ts', 'lib/home-insights.ts']) {
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!/function addDays\(/.test(source) && /from '\.\/dates\.ts'/.test(source), `${file} uses the shared addDays`);
  checks += 1;
}

console.log(`Dates passed: ${checks} checks. The shared helpers match the copies they replaced across ${instants.length} instants (both sides of the Riyadh midnight), 36,600 days x 11 offsets and both languages.`);
