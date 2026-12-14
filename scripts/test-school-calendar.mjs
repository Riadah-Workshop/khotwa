// The school calendar (lib/school-calendar.ts, docs/LEAVE-REQUESTS.md): which days are school days, the school's hours, and the window in which a
// parent may send a leave request. Pure rules; the routes that use them are in test-leave-requests.mjs.
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {readFileSync} from 'node:fs';
import {
  DEFAULT_SCHOOL_HOURS, HOURS_KEYS, addDays, cleanHours, clockOf, earliestLeaveDay, firstSchoolDay, holidayOn, holidayRangeProblem, hoursFromSettings, hoursProblem, isClock, isRealDay,
  isSchoolDay, isWeekend, lastLeaveTime, leaveMomentPast, leaveTimeProblem, minutesOf, saudiNow,
} from '../lib/school-calendar.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

await check('Friday and Saturday are the weekend; Sunday to Thursday are not', () => {
  // 2026-12-06 is a Sunday.
  const week = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'];
  assert.deepEqual(week.map(isWeekend), [false, false, false, false, false, true, true]);
  assert.deepEqual(week.map((day) => isSchoolDay(day)), [true, true, true, true, true, false, false]);
  for (const bad of ['2026-02-30', '', 'الجمعة', null, undefined, 5]) { assert.equal(isWeekend(bad), false, String(bad)); assert.equal(isSchoolDay(bad), false, `${bad} is no school day`); }
  assert.equal(addDays('2026-02-27', 2), '2026-03-01');
  assert.equal(isRealDay('2024-02-29'), true);
  assert.equal(isRealDay('2026-02-29'), false);
});

await check('a holiday is its first day, its last day and everything between; two holidays can touch', () => {
  const holidays = [{name: 'أ', start: '2026-12-14', end: '2026-12-16'}, {name: 'ب', start: '2026-12-17', end: '2026-12-17'}];
  assert.equal(holidayOn('2026-12-13', holidays), null);
  for (const day of ['2026-12-14', '2026-12-15', '2026-12-16']) assert.equal(holidayOn(day, holidays)?.name, 'أ', day);
  assert.equal(holidayOn('2026-12-17', holidays)?.name, 'ب', 'a single-day holiday');
  assert.equal(holidayOn('2026-12-18', holidays), null);
  assert.equal(isSchoolDay('2026-12-15', holidays), false);
  assert.equal(isSchoolDay('2026-12-13', holidays), true);
  assert.equal(isSchoolDay('2026-12-20', holidays), true, 'Sunday after the holidays and the weekend');
  assert.equal(firstSchoolDay('2026-12-14', holidays), '2026-12-20', 'the 14th to the 17th are holidays, the 18th and 19th the weekend');
  assert.equal(firstSchoolDay('2026-12-13', holidays), '2026-12-13');
  assert.equal(firstSchoolDay('2026-12-11', []), '2026-12-13', 'Friday → Sunday');
  const allYear = [{name: 'x', start: '2026-01-01', end: '2030-01-01'}];
  assert.equal(firstSchoolDay('2026-12-14', allYear), null, 'a list with no school day within the look-ahead gives none, not a loop');
});

await check('a holiday needs two real days, the second not before the first', () => {
  assert.equal(holidayRangeProblem('2026-12-14', '2026-12-14'), null);
  assert.equal(holidayRangeProblem('2026-12-14', '2026-12-20'), null);
  assert.equal(holidayRangeProblem('2026-12-20', '2026-12-14'), 'order');
  for (const [start, end] of [['2026-02-30', '2026-03-01'], ['2026-12-14', 'غدا'], [undefined, '2026-12-14'], ['2026-12-14', null], [20261214, 20261215]]) assert.equal(holidayRangeProblem(start, end), 'dates', `${start} ${end}`);
});

await check('the school’s hours are two clock times, the end after the start; unusable settings fall back to 8:00 to 12:30', () => {
  assert.deepEqual(DEFAULT_SCHOOL_HOURS, {start: '08:00', end: '12:30'});
  assert.deepEqual(HOURS_KEYS, {start: 'schoolHoursStart', end: 'schoolHoursEnd'});
  for (const good of ['00:00', '07:15', '08:00', '12:30', '23:59']) assert.equal(isClock(good), true, good);
  for (const bad of ['8:00', '24:00', '12:60', '12:30:00', '12.30', ' 12:30', '1230', '', null, 1230, undefined]) assert.equal(isClock(bad), false, String(bad));
  assert.equal(minutesOf('08:00'), 480);
  assert.equal(minutesOf('12:30'), 750);
  assert.equal(hoursProblem('08:00', '12:30'), null);
  assert.equal(hoursProblem('07:00', '07:01'), null);
  assert.equal(hoursProblem('8:00', '12:30'), 'format');
  assert.equal(hoursProblem('08:00', undefined), 'format');
  assert.equal(hoursProblem('12:30', '08:00'), 'order');
  assert.equal(hoursProblem('08:00', '08:00'), 'order');
  assert.deepEqual(cleanHours('07:00', '11:00'), {start: '07:00', end: '11:00'});
  assert.deepEqual(cleanHours('07:00', undefined), DEFAULT_SCHOOL_HOURS, 'one usable time is not enough');
  assert.deepEqual(cleanHours('13:00', '09:00'), DEFAULT_SCHOOL_HOURS, 'an end before the start');
  assert.deepEqual(cleanHours('abc', '11:00'), DEFAULT_SCHOOL_HOURS);
  assert.deepEqual(hoursFromSettings([]), DEFAULT_SCHOOL_HOURS);
  assert.deepEqual(hoursFromSettings([{id: HOURS_KEYS.start, value: '07:30'}, {id: HOURS_KEYS.end, value: '12:00'}, {id: 'schoolStartTime', value: '07:15'}]), {start: '07:30', end: '12:00'});
  assert.deepEqual(hoursFromSettings([{id: HOURS_KEYS.start, value: '07:30'}]), DEFAULT_SCHOOL_HOURS);
});

await check('Riyadh’s day and minute come from the UTC time plus three hours, all year', () => {
  assert.deepEqual(saudiNow(new Date('2026-12-07T05:00:00Z')), {day: '2026-12-07', minutes: 480});
  assert.deepEqual(saudiNow(new Date('2026-12-07T09:30:00Z')), {day: '2026-12-07', minutes: 750});
  assert.deepEqual(saudiNow(new Date('2026-12-07T20:59:59Z')), {day: '2026-12-07', minutes: 23 * 60 + 59});
  assert.deepEqual(saudiNow(new Date('2026-12-07T21:00:00Z')), {day: '2026-12-08', minutes: 0}, 'midnight in Riyadh');
  assert.deepEqual(saudiNow(new Date('2026-07-07T05:00:00Z')), {day: '2026-07-07', minutes: 480}, 'no daylight saving in summer');
});

await check('the time a child leaves is inside the school day: from its first minute up to, not including, its end', () => {
  const hours = DEFAULT_SCHOOL_HOURS;
  for (const good of ['08:00', '08:01', '10:30', '11:00', '12:29']) assert.equal(leaveTimeProblem(good, hours), null, good);
  for (const bad of ['07:59', '00:00', '12:30', '12:31', '14:00', '20:00', '23:59']) assert.equal(leaveTimeProblem(bad, hours), 'out_of_hours', bad);
  for (const bad of ['8:00', '25:00', '12:60', '10:30:00', '', 'ظهرا', null, undefined, 1030, {}]) assert.equal(leaveTimeProblem(bad, hours), 'time', String(bad));
  // the school's own hours
  const early = {start: '07:00', end: '11:00'};
  assert.equal(leaveTimeProblem('06:59', early), 'out_of_hours');
  assert.equal(leaveTimeProblem('07:00', early), null);
  assert.equal(leaveTimeProblem('10:59', early), null);
  assert.equal(leaveTimeProblem('11:00', early), 'out_of_hours');
  assert.equal(leaveTimeProblem('12:00', early), 'out_of_hours', 'what is fine at one school is not at another');
  assert.equal(clockOf(510), '08:30');
  assert.equal(clockOf(0), '00:00');
  assert.equal(lastLeaveTime(hours), '12:29');
  assert.equal(lastLeaveTime(early), '10:59');
  for (const minutes of [0, 59, 60, 510, 750, 1439]) assert.equal(minutesOf(clockOf(minutes)), minutes);
});

await check('a leave time for today has to be after the present minute; another day is never gone', () => {
  const now = {day: '2026-12-07', minutes: minutesOf('10:00')};
  assert.equal(leaveMomentPast('2026-12-07', '09:59', now), true);
  assert.equal(leaveMomentPast('2026-12-07', '10:00', now), true, 'the present minute is gone');
  assert.equal(leaveMomentPast('2026-12-07', '10:01', now), false);
  assert.equal(leaveMomentPast('2026-12-08', '08:00', now), false);
  assert.equal(leaveMomentPast('2026-12-09', '08:00', {day: '2026-12-09', minutes: minutesOf('08:00')}), true);
});

await check('the first day a leave can be asked for: today while the school day has a minute to give, otherwise the next school day', () => {
  const at = (day, time) => ({day, minutes: minutesOf(time)});
  const first = (day, time, holidays = [], hours = DEFAULT_SCHOOL_HOURS) => earliestLeaveDay(at(day, time), hours, holidays);
  assert.equal(first('2026-12-07', '00:00'), '2026-12-07', 'before school');
  assert.equal(first('2026-12-07', '10:00'), '2026-12-07', 'during school');
  assert.equal(first('2026-12-07', '12:28'), '2026-12-07', 'the minute before the last is still ahead');
  assert.equal(first('2026-12-07', '12:29'), '2026-12-08', 'no minute is left inside the hours');
  assert.equal(first('2026-12-07', '12:30'), '2026-12-08');
  assert.equal(first('2026-12-07', '20:00'), '2026-12-08', 'a parent who sends at 8 PM starts at tomorrow');
  assert.equal(first('2026-12-10', '13:00'), '2026-12-13', 'Thursday afternoon: Friday and Saturday are skipped');
  assert.equal(first('2026-12-11', '10:00'), '2026-12-13', 'Friday');
  assert.equal(first('2026-12-12', '23:00'), '2026-12-13', 'Saturday');
  const holidays = [{name: 'إجازة', start: '2026-12-14', end: '2026-12-16'}];
  assert.equal(first('2026-12-15', '09:00', holidays), '2026-12-17', 'inside a holiday');
  assert.equal(first('2026-12-13', '20:00', holidays), '2026-12-17', 'the evening before a holiday');
  assert.equal(first('2026-12-07', '10:00', [], {start: '07:00', end: '11:00'}), '2026-12-07');
  assert.equal(first('2026-12-07', '10:59', [], {start: '07:00', end: '11:00'}), '2026-12-08', 'a school that ends at 11:00');
  assert.equal(earliestLeaveDay(at('2026-12-07', '10:00'), DEFAULT_SCHOOL_HOURS, [{name: 'x', start: '2026-01-01', end: '2030-01-01'}]), null, 'no school day in reach: none, not a loop');
});

await check('the migration carries the Ministry’s 1448 calendar, and the system can read it', () => {
  const sql = readFileSync(new URL('../drizzle/0047_school_holidays.sql', import.meta.url), 'utf8');
  const rows = [...sql.matchAll(/\('(moe-1448-[a-z-]+)',\s*'([^']*)',\s*'([^']*)',\s*'(\d{4}-\d\d-\d\d)',\s*'(\d{4}-\d\d-\d\d)'/g)].map((match) => ({id: match[1], name: match[2], nameEn: match[3], start: match[4], end: match[5]}));
  assert.equal(rows.length, 7);
  const holidays = rows.map(({name, nameEn, start, end}) => ({name, nameEn, start, end}));
  for (const row of rows) { assert.ok(row.name && row.nameEn, row.id); assert.equal(holidayRangeProblem(row.start, row.end), null, row.id); }
  assert.deepEqual(rows.map((row) => row.start), rows.map((row) => row.start).sort(), 'in date order');
  // spot checks: National Day, the mid-year break (classes resume on Sunday 17 January), the Eids
  assert.equal(isSchoolDay('2026-09-22', holidays), true, 'the day before National Day');
  assert.equal(isSchoolDay('2026-09-23', holidays), false);
  assert.equal(isSchoolDay('2026-09-27', holidays), true, 'Sunday after National Day');
  assert.equal(isSchoolDay('2027-01-11', holidays), false, 'mid-year break');
  assert.equal(isSchoolDay('2027-01-17', holidays), true, 'classes resume');
  assert.equal(isSchoolDay('2027-03-14', holidays), true, 'the Sunday after Eid al-Fitr');
  assert.equal(isSchoolDay('2027-05-12', holidays), false, 'Eid al-Adha break');
  assert.equal(isSchoolDay('2026-12-14', holidays), true, 'an ordinary December Monday');
  assert.ok(/CHECK/.test(sql) && /INSERT OR IGNORE/.test(sql), 'the table checks its dates and the seed can be run again');
});

console.log(`School calendar test passed: ${checks} checks (weekend, holidays, hours, Riyadh time, the leave time, the first day to ask for, the seeded 1448 calendar).`);
