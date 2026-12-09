// Attendance and absence reports (lib/attendance-stats.ts, app/api/attendance-report, docs/ATTENDANCE-REPORTS.md).
//   1. The rules: days and periods (week, month, term, year, custom), the school calendar, rates, buckets, ranking, comparisons, the query and its SQL
//   2. The route through the real gateway on a real database: the numbers agree with the records, a brief report has no names, schools are kept apart
import assert from 'node:assert/strict';
import {
  ABSENCE_BANDS, compareClasses, currentTerm, ltr, summarizeReport, absenceDistribution, activeCalendar, addDays, briefOnly, bucketDays, bucketUnit, checkCalendar, classKey, compareTotals, defaultCalendar, formatRange, gradeRows, insights,
  isIsoDay, parseReportQuery, previousOptions, rankBy, reportSheets, resolvePeriod, scopeSql, sortClasses, sortStudentRows, spanDays, sumCounts, totalsOf, weekdayOf, weekdayProfile,
} from '../lib/attendance-stats.ts';
import {PASSWORD, createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = (name, fn) => Promise.resolve(fn()).then(() => { checks += 1; }, (error) => { error.message = `${name}: ${error.message}`; throw error; });
const counts = (present, late, absent) => ({present, late, absent});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('days: real dates only, adding days, weekdays and spans', () => {
  for (const good of ['2026-12-09', '2028-02-29', '2026-01-01']) assert.equal(isIsoDay(good), true, good);
  for (const bad of ['2026-02-30', '2026-13-01', '2026-12-9', '26-12-09', '', null, 20261209, '2026-12-09T00:00:00Z', undefined]) assert.equal(isIsoDay(bad), false, String(bad));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(weekdayOf('2026-12-06'), 0, 'a Sunday');
  assert.equal(weekdayOf('2026-12-10'), 4, 'a Thursday');
  assert.equal(spanDays('2026-12-09', '2026-12-09'), 1);
  assert.equal(spanDays('2026-12-01', '2026-12-31'), 31);
  assert.deepEqual(formatRange('2026-12-06', '2026-12-09'), {ar: '6 ديسمبر – 9 ديسمبر 2026', en: '6 December – 9 December 2026'});
  assert.equal(formatRange('2026-12-28', '2027-01-03').ar, '28 ديسمبر 2026 – 3 يناير 2027');
  assert.equal(formatRange('2026-12-09', '2026-12-09').ar, '9 ديسمبر 2026');
});

await check('the default calendar is the school year around today, in three terms that cover it', () => {
  const december = defaultCalendar('2026-12-09');
  assert.deepEqual(december.year, {from: '2026-08-01', to: '2027-07-31'});
  const march = defaultCalendar('2026-03-10');
  assert.deepEqual(march.year, {from: '2025-08-01', to: '2026-07-31'});
  assert.equal(defaultCalendar('2026-08-01').year.from, '2026-08-01');
  assert.equal(defaultCalendar('2026-07-31').year.from, '2025-08-01');
  for (const cal of [december, march]) {
    assert.equal(cal.terms.length, 3);
    assert.equal(cal.terms[0].from, cal.year.from);
    assert.equal(cal.terms[2].to, cal.year.to);
    cal.terms.forEach((term, index) => { if (index) assert.equal(addDays(cal.terms[index - 1].to, 1), term.from, 'no gap and no overlap'); });
    assert.ok('calendar' in checkCalendar(cal), 'the default is itself a valid calendar');
  }
});

await check('a calendar a person typed: good ones are kept, every wrong one is named', () => {
  const good = {year: {from: '2026-08-23', to: '2027-06-17'}, terms: [{from: '2026-08-23', to: '2026-11-26'}, {from: '2026-12-06', to: '2027-03-11'}]};
  assert.deepEqual(checkCalendar(good), {calendar: good});
  assert.ok('calendar' in checkCalendar({...good, terms: [good.terms[0]]}), 'one term is fine');
  const problem = (input) => checkCalendar(input).problem;
  assert.equal(problem(null), 'shape');
  assert.equal(problem('x'), 'shape');
  assert.equal(problem({year: good.year}), 'shape');
  assert.equal(problem({year: good.year, terms: []}), 'shape');
  assert.equal(problem({year: good.year, terms: [good.terms[0], good.terms[1], good.terms[1], good.terms[1], good.terms[1]]}), 'shape');
  assert.equal(problem({year: {from: '2026-02-30', to: '2027-06-17'}, terms: good.terms}), 'shape');
  assert.equal(problem({year: good.year, terms: [{from: 5, to: 6}]}), 'shape');
  assert.equal(problem({year: {from: '2027-06-17', to: '2026-08-23'}, terms: good.terms}), 'dates');
  assert.equal(problem({year: good.year, terms: [{from: '2026-11-26', to: '2026-08-23'}]}), 'dates');
  assert.equal(problem({year: {from: '2026-01-01', to: '2027-12-31'}, terms: [{from: '2026-01-01', to: '2026-02-01'}]}), 'long');
  assert.equal(problem({year: good.year, terms: [{from: '2026-08-01', to: '2026-11-26'}]}), 'outside');
  assert.equal(problem({year: good.year, terms: [{from: '2026-08-23', to: '2027-07-01'}]}), 'outside');
  assert.equal(problem({year: good.year, terms: [{from: '2026-08-23', to: '2026-11-26'}, {from: '2026-11-26', to: '2027-03-11'}]}), 'order', 'overlapping');
  assert.equal(problem({year: good.year, terms: [{from: '2026-12-06', to: '2027-03-11'}, {from: '2026-08-23', to: '2026-11-26'}]}), 'order', 'out of order');
});

await check('the school’s own calendar is used until its year is over, and then the default takes its place with a warning', () => {
  const good = {year: {from: '2026-08-23', to: '2027-06-17'}, terms: [{from: '2026-08-23', to: '2026-12-31'}, {from: '2027-01-01', to: '2027-06-17'}]};
  assert.deepEqual(activeCalendar(JSON.stringify(good), '2026-12-09'), {calendar: good, custom: true, stale: false});
  assert.deepEqual(activeCalendar(good, '2026-12-09'), {calendar: good, custom: true, stale: false});
  assert.deepEqual(activeCalendar(JSON.stringify(good), '2027-06-17').custom, true, 'on the last day it is still the year');
  const over = activeCalendar(JSON.stringify(good), '2027-09-01');
  assert.deepEqual([over.custom, over.stale, over.calendar.year.from], [false, true, '2027-08-01']);
  for (const junk of [null, undefined, '', '{', 'not json', '[]', '{"year":1}', JSON.stringify({year: good.year, terms: []})]) {
    const answer = activeCalendar(junk, '2026-12-09');
    assert.deepEqual([answer.custom, answer.stale], [false, false], String(junk));
    assert.deepEqual(answer.calendar, defaultCalendar('2026-12-09'));
  }
});

await check('periods: a week from Sunday, a month, a term, the year, a custom range; never past today, never the future', () => {
  const today = '2026-12-09'; // a Wednesday
  const cal = defaultCalendar(today);
  const at = (kind, options) => resolvePeriod(kind, today, cal, options);
  assert.deepEqual([at('week').from, at('week').to], ['2026-12-06', '2026-12-09'], 'this week so far');
  assert.deepEqual([at('week', {offset: -1}).from, at('week', {offset: -1}).to], ['2026-11-29', '2026-12-05'], 'last week, whole');
  assert.deepEqual([at('week', {offset: 3}).from, at('week', {offset: 3}).to], ['2026-12-06', '2026-12-09'], 'the future is today’s week');
  assert.deepEqual([at('month').from, at('month').to], ['2026-12-01', '2026-12-09']);
  assert.deepEqual([at('month', {offset: -1}).from, at('month', {offset: -1}).to, at('month', {offset: -1}).label.ar], ['2026-11-01', '2026-11-30', 'نوفمبر 2026']);
  assert.equal(resolvePeriod('month', '2026-01-15', defaultCalendar('2026-01-15'), {offset: -1}).from, '2025-12-01', 'across the new year');
  assert.equal(resolvePeriod('month', '2024-03-31', defaultCalendar('2024-03-31'), {offset: -1}).to, '2024-02-29', 'a leap February');
  assert.deepEqual([at('term', {term: 1}).from, at('term', {term: 1}).to], ['2026-08-01', '2026-11-15']);
  assert.deepEqual([at('term', {term: 2}).from, at('term', {term: 2}).to], ['2026-11-16', '2026-12-09'], 'a term that is running ends today');
  assert.equal(at('term', {term: 3}), null, 'a term that has not begun');
  assert.equal(at('term', {term: 9}), null);
  assert.equal(at('term', {term: 0}), null);
  assert.deepEqual([at('year').from, at('year').to], ['2026-08-01', '2026-12-09']);
  assert.deepEqual([at('custom', {from: '2026-10-01', to: '2026-10-31'}).from, at('custom', {from: '2026-10-01', to: '2026-10-31'}).to], ['2026-10-01', '2026-10-31']);
  assert.equal(at('custom', {from: '2026-12-20', to: '2026-12-31'}), null, 'wholly in the future');
  assert.equal(at('custom', {from: '2026-12-09', to: '2026-12-01'}), null);
  assert.equal(at('custom', {from: '2025-01-01', to: '2026-12-09'}), null, 'longer than 400 days');
  assert.equal(at('custom', {from: 'x', to: '2026-12-09'}), null);
  assert.equal(at('custom', {}), null);
  assert.equal(at('week', {offset: -9999}) !== null, true, 'a silly offset is held to the limit');
  assert.equal(previousOptions('week', {offset: 0}).offset, -1);
  assert.equal(previousOptions('month', {offset: -2}).offset, -3);
  assert.equal(previousOptions('term', {term: 2}).term, 1);
  assert.equal(previousOptions('term', {term: 1}), null);
  assert.equal(previousOptions('year'), null);
  assert.equal(previousOptions('custom'), null);
});

await check('rates: one decimal, a share of what was recorded, and nothing recorded is null, never zero', () => {
  assert.deepEqual(totalsOf(counts(15, 2, 6)), {present: 15, late: 2, absent: 6, recorded: 23, attendanceRate: 73.9, absenceRate: 26.1, lateRate: 8.7});
  const none = totalsOf(counts(0, 0, 0));
  assert.deepEqual([none.recorded, none.attendanceRate, none.absenceRate, none.lateRate], [0, null, null, null]);
  assert.equal(totalsOf(counts(1, 0, 2)).absenceRate, 66.7);
  assert.equal(totalsOf(counts(3, 0, 0)).attendanceRate, 100);
  assert.deepEqual(sumCounts([counts(1, 2, 3), counts(10, 20, 30)]), counts(11, 22, 33));
  assert.deepEqual(sumCounts([]), counts(0, 0, 0));
});

await check('the trend is drawn by day for a short period, by week for a term and by month for a year; empty days are left out', () => {
  assert.equal(bucketUnit('2026-12-01', '2026-12-31'), 'day');
  assert.equal(bucketUnit('2026-11-01', '2026-12-09'), 'week');
  assert.equal(bucketUnit('2026-06-01', '2026-12-09'), 'month');
  const days = [
    {date: '2026-12-06', ...counts(4, 1, 1)}, {date: '2026-12-07', ...counts(3, 1, 2)}, {date: '2026-12-08', ...counts(3, 0, 2)}, {date: '2026-12-09', ...counts(5, 0, 1)},
    {date: '2026-12-10', ...counts(0, 0, 0)}, {date: '2026-11-02', ...counts(3, 0, 3)}, {date: '2027-01-01', ...counts(9, 9, 9)},
  ];
  const daily = bucketDays(days, '2026-12-01', '2026-12-31');
  assert.deepEqual(daily.map((b) => b.key), ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
  assert.deepEqual(daily[0].label, {ar: '6 ديسمبر', en: '6 Dec'});
  const weekly = bucketDays(days, '2026-11-01', '2026-12-09');
  assert.deepEqual(weekly.map((b) => [b.key, b.present, b.late, b.absent]), [['2026-11-01', 3, 0, 3], ['2026-12-06', 15, 2, 6]], 'weeks start on Sunday, the 2nd of November is in the week of the 1st');
  const monthly = bucketDays(days, '2026-06-01', '2026-12-09');
  assert.deepEqual(monthly.map((b) => [b.key, b.absent]), [['2026-11-01', 3], ['2026-12-01', 6]]);
  assert.deepEqual(monthly.map((b) => b.label.ar), ['نوفمبر', 'ديسمبر']);
  assert.deepEqual(bucketDays([], '2026-12-01', '2026-12-09'), []);
});

await check('the weekday profile counts school days per weekday and leaves out the days nobody was recorded', () => {
  const rows = weekdayProfile([
    {date: '2026-12-06', ...counts(4, 1, 1)}, {date: '2026-12-13', ...counts(5, 0, 1)}, {date: '2026-12-07', ...counts(3, 1, 2)}, {date: '2026-12-11', ...counts(0, 0, 0)},
  ]);
  assert.deepEqual(rows.map((r) => [r.weekday, r.days, r.present, r.late, r.absent]), [[0, 2, 9, 1, 2], [1, 1, 3, 1, 2]]);
  assert.equal(rows[0].name.ar, 'الأحد');
});

await check('classes in school order, grades rolled up, ranked from the worst, a class with nobody recorded last', () => {
  const classes = [
    {grade: 'الخامس', classroom: 'أ', students: 30, ...counts(90, 0, 10)},
    {grade: 'الرابع', classroom: 'ب', students: 28, ...counts(80, 10, 10)},
    {grade: 'الرابع', classroom: 'أ', students: 25, ...counts(95, 0, 5)},
    {grade: 'الأول', classroom: 'ج', students: 0, ...counts(0, 0, 0)},
  ];
  assert.deepEqual(sortClasses(classes).map((c) => classKey(c.grade, c.classroom)), ['الأول|ج', 'الرابع|أ', 'الرابع|ب', 'الخامس|أ']);
  assert.deepEqual(gradeRows(classes).map((g) => [g.grade, g.classes, g.students, g.absent]), [['الأول', 1, 0, 0], ['الرابع', 2, 53, 15], ['الخامس', 1, 30, 10]]);
  const ranked = rankBy(classes, 'absenceRate');
  assert.deepEqual(ranked.map((c) => classKey(c.grade, c.classroom)), ['الخامس|أ', 'الرابع|ب', 'الرابع|أ', 'الأول|ج']);
  assert.deepEqual(ranked.map((c) => c.totals.absenceRate), [10, 10, 5, null]);
  const byAttendance = rankBy(classes, 'attendanceRate');
  assert.deepEqual(byAttendance.map((c) => c.totals.attendanceRate), [90, 90, 95, null], 'the lowest attendance first');
  assert.equal(rankBy(classes, 'absent')[0].absent, 10);
  assert.equal(rankBy(classes, 'late')[0].late, 10);
  assert.deepEqual(classes.map((c) => c.present), [90, 80, 95, 0], 'the input is not reordered');
});

await check('how many students have how many days of absence, in bands, as counts only', () => {
  assert.deepEqual(ABSENCE_BANDS.map((b) => b.id), ['0', '1-2', '3-5', '6-9', '10+']);
  const bands = absenceDistribution([0, 0, 1, 2, 2, 3, 5, 6, 9, 10, 30]);
  assert.deepEqual(bands.map((b) => b.count), [2, 3, 2, 2, 2]);
  assert.equal(bands.reduce((n, b) => n + b.count, 0), 11, 'every student is in exactly one band');
  assert.deepEqual(absenceDistribution([]).map((b) => b.count), [0, 0, 0, 0, 0]);
  assert.ok(bands.every((b) => Object.keys(b).sort().join() === 'count,id,label'), 'a band is a label and a number');
});

await check('before against after: fewer absences is better, and a class or a student is compared the same way', () => {
  const nov = compareTotals(counts(3, 0, 3), counts(15, 2, 6));
  assert.equal(nov.direction, 'better');
  assert.deepEqual([nov.before.absenceRate, nov.after.absenceRate, nov.absencePoints, nov.attendancePoints], [50, 26.1, -23.9, 23.9]);
  assert.equal(nov.absentDays, 3);
  assert.equal(compareTotals(counts(95, 0, 5), counts(80, 0, 20)).direction, 'worse');
  assert.equal(compareTotals(counts(95, 0, 5), counts(95, 0, 5)).direction, 'same');
  assert.equal(compareTotals(counts(1000, 0, 100), counts(1000, 0, 100.0)).absencePoints, 0);
  assert.equal(compareTotals(counts(0, 0, 0), counts(5, 0, 5)).direction, 'unknown');
  assert.equal(compareTotals(counts(5, 0, 5), counts(0, 0, 0)).absencePoints, null);
  assert.equal(compareTotals(counts(1000, 0, 100), counts(10000, 0, 1003)).direction, 'same', 'a tenth of a point is steady');
});

await check('the notes under the charts say true things and name no student', () => {
  const classes = [{grade: 'الرابع', classroom: 'أ', students: 25, ...counts(95, 0, 5)}, {grade: 'الرابع', classroom: 'ب', students: 25, ...counts(80, 0, 20)}, {grade: 'صغير', classroom: 'ج', students: 1, ...counts(1, 0, 5)}];
  const days = [{date: '2026-12-06', ...counts(40, 0, 10)}, {date: '2026-12-07', ...counts(46, 0, 4)}];
  const totals = totalsOf(sumCounts(days));
  const bands = absenceDistribution([0, 1, 7, 12]);
  const notes = insights({totals, classes, weekdays: weekdayProfile(days), buckets: bucketDays(days, '2026-12-01', '2026-12-31'), bands});
  const ids = notes.map((n) => n.id);
  assert.deepEqual(ids, ['rate', 'class', 'weekday', 'heavy']);
  assert.equal(notes[0].tone, 'warn', '86% is below 90');
  assert.match(notes[1].text.ar, /الرابع \/ ب/, 'the class with most absence among classes with enough records');
  assert.ok(!notes[1].text.ar.includes('صغير'), 'a class with fewer than 20 records is not ranked');
  assert.match(notes[2].text.ar, /الأحد/);
  assert.match(notes[3].text.ar, /^2 /);
  assert.equal(insights({totals: totalsOf(counts(0, 0, 0)), classes: [], weekdays: [], buckets: [], bands: absenceDistribution([])}).length, 0, 'no records, no notes');
  const good = insights({totals: totalsOf(counts(98, 0, 2)), classes: [], weekdays: [], buckets: [], bands: absenceDistribution([0])});
  assert.deepEqual([good[0].id, good[0].tone], ['rate', 'good']);
  const rising = insights({totals: totalsOf(counts(90, 0, 10)), classes: [], weekdays: [], bands: absenceDistribution([0]), buckets: [0, 1, 2, 3].map((n) => ({key: String(n), from: '', to: '', unit: 'day', label: {ar: '', en: ''}, ...counts(100 - n * 5, 0, n * 5)}))});
  assert.equal(rising.find((n) => n.id === 'trend').tone, 'warn');
  const falling = insights({totals: totalsOf(counts(90, 0, 10)), classes: [], weekdays: [], bands: absenceDistribution([0]), buckets: [3, 2, 1, 0].map((n) => ({key: String(n), from: '', to: '', unit: 'day', label: {ar: '', en: ''}, ...counts(100 - n * 5, 0, n * 5)}))});
  assert.equal(falling.find((n) => n.id === 'trend').tone, 'good');
});

await check('the request: dates, kind and one selection, all checked; a hostile value only ever becomes a bound parameter', () => {
  const today = '2026-12-09';
  const ask = (query) => parseReportQuery(new URLSearchParams(query), today);
  const good = ask('from=2026-12-01&to=2026-12-09');
  assert.deepEqual(good.query, {from: '2026-12-01', to: '2026-12-09', mode: 'detail', grades: [], classes: [], students: []});
  assert.equal(ask('from=2026-12-01&to=2026-12-31').query.to, today, 'never past today');
  assert.equal(ask('from=2026-12-01&to=2026-12-09&mode=brief').query.mode, 'brief');
  assert.equal(ask('from=2026-12-01&to=2026-12-09&mode=full').problem, 'mode');
  for (const bad of ['', 'from=2026-12-01', 'to=2026-12-09', 'from=2026-12-09&to=2026-12-01', 'from=2026-12-20&to=2026-12-30', 'from=2026-02-30&to=2026-12-09', 'from=x&to=y']) assert.equal(ask(bad).problem, 'range', bad);
  assert.equal(ask('from=2025-01-01&to=2026-12-09').problem, 'span');
  const q = ask('from=2026-12-01&to=2026-12-09&grades=الرابع, الخامس,الرابع&classes=الرابع|أ,الخامس|ب');
  assert.deepEqual([q.query.grades, q.query.classes], [['الرابع', 'الخامس'], [{grade: 'الرابع', classroom: 'أ'}, {grade: 'الخامس', classroom: 'ب'}]]);
  assert.equal(ask('from=2026-12-01&to=2026-12-09&classes=الرابع').problem, 'scope', 'a class needs a grade and a name');
  assert.equal(ask('from=2026-12-01&to=2026-12-09&classes=a|b|c').problem, 'scope');
  assert.equal(ask('from=2026-12-01&to=2026-12-09&classes=|b').problem, 'scope');
  assert.equal(ask(`from=2026-12-01&to=2026-12-09&grades=${'x'.repeat(51)}`).problem, 'scope');
  assert.equal(ask(`from=2026-12-01&to=2026-12-09&grades=${Array.from({length: 13}, (_, i) => 'g' + i).join(',')}`).problem, 'scope');
  assert.equal(ask(`from=2026-12-01&to=2026-12-09&students=${Array.from({length: 51}, (_, i) => 's' + i).join(',')}`).problem, 'scope');
  assert.equal(ask("from=2026-12-01&to=2026-12-09&students=a' OR 1=1 --").problem, 'scope', 'an id is letters, digits, - and _');
  assert.equal(ask(`from=2026-12-01&to=2026-12-09&students=${'a'.repeat(65)}`).problem, 'scope');
  assert.deepEqual(ask('from=2026-12-01&to=2026-12-09&students=abc-1,abc_2').query.students, ['abc-1', 'abc_2']);
  assert.equal(ask('from=2026-12-01&to=2026-12-09&mode=brief&students=abc').problem, 'scope', 'a brief report is never about one student');
  // The SQL.
  assert.deepEqual(scopeSql({grades: [], classes: [], students: []}), {sql: '', params: []});
  assert.deepEqual(scopeSql({grades: ['الرابع'], classes: [], students: []}), {sql: ' AND a.grade IN (?)', params: ['الرابع']});
  assert.deepEqual(scopeSql({grades: ['x'], classes: [{grade: 'g', classroom: 'c'}, {grade: 'h', classroom: 'd'}], students: []}), {sql: ' AND ((a.grade = ? AND a.classroom = ?) OR (a.grade = ? AND a.classroom = ?))', params: ['g', 'c', 'h', 'd']}, 'classes before grades');
  assert.deepEqual(scopeSql({grades: ['x'], classes: [{grade: 'g', classroom: 'c'}], students: ['s1', 's2']}), {sql: ' AND a.student_id IN (?,?)', params: ['s1', 's2']}, 'students before classes');
  const hostile = scopeSql({grades: ["'; DROP TABLE attendance; --", '" OR 1=1'], classes: [], students: []});
  assert.ok(!hostile.sql.includes('DROP') && !hostile.sql.includes('1=1'), 'values are never written into the SQL');
  assert.deepEqual(hostile.params, ["'; DROP TABLE attendance; --", '" OR 1=1']);
});

await check('a brief report has no students however it was made, and the sheets follow the mode', () => {
  const full = {range: {from: 'a', to: 'b'}, mode: 'detail', days: [], classes: [{grade: 'الرابع', classroom: 'أ', students: 2, ...counts(5, 1, 2)}], bands: absenceDistribution([0, 2]), students: [{id: 'x', name: 'اسم سري', grade: 'الرابع', classroom: 'أ', ...counts(3, 0, 1)}], truncated: true};
  const brief = briefOnly(full);
  assert.equal(brief.mode, 'brief');
  assert.ok(!('students' in brief) && !('truncated' in brief));
  assert.ok(!JSON.stringify(brief).includes('اسم سري'));
  assert.ok(full.students.length === 1, 'the original is not changed');
  assert.deepEqual(reportSheets(brief, 'ar').map((s) => s.name), ['الفصول']);
  assert.deepEqual(reportSheets({...full, students: undefined}, 'ar').map((s) => s.name), ['الفصول']);
  const sheets = reportSheets(full, 'en');
  assert.deepEqual(sheets.map((s) => s.name), ['Classes', 'Students']);
  assert.deepEqual(sheets[1].rows[1], ['اسم سري', 'الرابع', 'أ', '3', '0', '1', '75', '25']);
  assert.ok(!JSON.stringify(reportSheets(brief, 'en')).includes('اسم سري'));
  const rows = [{id: '1', name: 'ب', grade: 'g', classroom: 'c', ...counts(1, 0, 1)}, {id: '2', name: 'أ', grade: 'g', classroom: 'c', ...counts(1, 3, 1)}, {id: '3', name: 'ج', grade: 'g', classroom: 'c', ...counts(0, 0, 4)}];
  assert.deepEqual(sortStudentRows(rows, 'absent').map((r) => r.id), ['3', '2', '1']);
  assert.deepEqual(sortStudentRows(rows, 'late').map((r) => r.id), ['2', '3', '1']);
  assert.deepEqual(sortStudentRows(rows, 'name').map((r) => r.name), ['أ', 'ب', 'ج']);
});

await check('which term it is, how each class changed between two periods, and one report summed up for the screen', () => {
  const cal = defaultCalendar('2026-12-09');
  assert.equal(currentTerm(cal, '2026-07-01'), 1, 'before the first term');
  assert.equal(currentTerm(cal, '2026-10-01'), 1);
  assert.equal(currentTerm(cal, '2026-11-15'), 1, 'the last day of a term');
  assert.equal(currentTerm(cal, '2026-11-16'), 2);
  assert.equal(currentTerm(cal, '2026-12-09'), 2);
  assert.equal(currentTerm(cal, '2027-03-02'), 3);
  assert.equal(currentTerm(cal, '2027-09-01'), 3, 'after the last term');
  const before = [{grade: 'الرابع', classroom: 'أ', students: 25, ...counts(90, 0, 10)}, {grade: 'الرابع', classroom: 'ب', students: 25, ...counts(95, 0, 5)}, {grade: 'الخامس', classroom: 'أ', students: 20, ...counts(80, 0, 20)}, {grade: 'السادس', classroom: 'أ', students: 20, ...counts(100, 0, 0)}];
  const after = [{grade: 'الرابع', classroom: 'أ', students: 25, ...counts(95, 0, 5)}, {grade: 'الرابع', classroom: 'ب', students: 25, ...counts(90, 0, 10)}, {grade: 'الخامس', classroom: 'أ', students: 20, ...counts(80, 0, 20)}, {grade: 'الأول', classroom: 'ج', students: 20, ...counts(50, 0, 50)}];
  const changes = compareClasses(before, after);
  assert.deepEqual(changes.map((row) => [row.grade + '/' + row.classroom, row.delta.direction]), [['الرابع/ب', 'worse'], ['الخامس/أ', 'same'], ['الرابع/أ', 'better']], 'the class that slipped first; classes in only one period are left out');
  assert.equal(changes[0].delta.absencePoints, 5);
  assert.deepEqual(compareClasses([], after), []);

  const report = {range: {from: '2026-12-06', to: '2026-12-09'}, mode: 'detail', days: [{date: '2026-12-06', ...counts(40, 0, 10)}, {date: '2026-12-07', ...counts(46, 0, 4)}, {date: '2026-12-08', ...counts(0, 0, 0)}], classes: after, bands: absenceDistribution([0, 0, 1, 7])};
  const summary = summarizeReport(report);
  assert.deepEqual([summary.totals.recorded, summary.totals.absent, summary.schoolDays, summary.studentsRecorded, summary.studentsWithAbsence], [100, 14, 2, 4, 2]);
  assert.deepEqual(summary.classes.map((row) => row.grade + '/' + row.classroom), ['الأول/ج', 'الرابع/أ', 'الرابع/ب', 'الخامس/أ']);
  assert.deepEqual(summary.grades.map((row) => row.grade), ['الأول', 'الرابع', 'الخامس']);
  assert.deepEqual(summary.buckets.map((b) => b.key), ['2026-12-06', '2026-12-07']);
  assert.ok(summary.notes.length >= 2);
  const empty = summarizeReport({range: {from: 'a', to: 'b'}, mode: 'brief', days: [], classes: [], bands: absenceDistribution([])});
  assert.deepEqual([empty.totals.recorded, empty.totals.attendanceRate, empty.notes.length, empty.studentsRecorded], [0, null, 0, 0]);
  assert.deepEqual(rankBy([{...counts(90, 5, 5)}, {...counts(90, 10, 0)}], 'lateRate').map((row) => row.late), [10, 5], 'lateness ranked by its rate');
  assert.equal(ltr('12.1%'), '\u206612.1%\u2069', 'a number kept in one piece inside Arabic text');
});

// ---- 2. The route ---------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
const realNow = Date.now.bind(Date);
let skew = 0;
Date.now = () => realNow() + skew;
const setClock = (iso) => { skew = Date.parse(iso) - realNow(); };
try {
  const {serve, gate, login, tenancy, DB, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json: parsed, text};
  };
  const signIn = (email) => login('/login', {email, password: PASSWORD});
  const asSchool = (school, fn) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, fn);
  const exec = (school, sql, ...params) => asSchool(school, () => tenancy.getTenantDb().prepare(sql).bind(...params).run());
  const table = (school, name) => `tenant_${school.id}_${name}`;

  // Six students in school a, one in school b, and what was recorded.
  const kid = {s1: ['rep-1', 'أحمد التقرير', 'الرابع', 'أ'], s2: ['rep-2', 'خالد التقرير', 'الرابع', 'أ'], s3: ['rep-3', 'سعد التقرير', 'الرابع', 'أ'], s4: ['rep-4', 'فهد التقرير', 'الرابع', 'ب'], s5: ['rep-5', 'نواف التقرير', 'الرابع', 'ب'], s6: ['rep-6', 'عمر التقرير', 'الخامس', 'أ']};
  for (const [id, name, grade, classroom] of Object.values(kid)) await exec(A, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)', id, name, grade, classroom, 'ولي أمر سري', '0555550000', 'ملاحظة سرية', '2026-08-20', '2026-08-20');
  await exec(A, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?)', 'rep-old', 'طالب مؤرشف التقرير', 'الرابع', 'أ', '', '', '', '2026-08-20', '2026-08-20');
  await exec(B, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)', 'rep-b1', 'طالب المدرسة الأخرى', 'الرابع', 'أ', '', '', '', '2026-08-20', '2026-08-20');
  // [date, status of s1..s6]; "-" is unmarked.
  const matrix = {
    '2026-10-05': ['present', 'present', 'present', 'present', 'present', 'present'],
    '2026-11-02': ['absent', 'absent', 'absent', 'present', 'present', 'present'],
    '2026-12-06': ['absent', 'present', 'present', 'late', 'present', 'present'],
    '2026-12-07': ['absent', 'present', 'late', 'present', 'absent', 'present'],
    '2026-12-08': ['absent', 'absent', 'present', 'present', 'present', 'unmarked'],
    '2026-12-09': ['present', 'present', 'present', 'absent', 'present', 'present'],
  };
  const seedRound = async (school, date, grade, classroom) => exec(school, 'INSERT OR IGNORE INTO attendance_rounds(id,date,grade,classroom,revision,total,actor,actor_id,saved_at,commit_token) VALUES(?,?,?,?,1,1,?,?,?,?)', JSON.stringify([date, grade, classroom]), date, grade, classroom, 'seed', 'seed', '2026-12-09T00:00:00Z', 'seed-token');
  const seedRow = async (school, date, student, status) => {
    const [id, name, grade, classroom] = student;
    await seedRound(school, date, grade, classroom);
    await exec(school, 'INSERT INTO attendance(id,round_id,student_id,date,name,grade,classroom,status,notes,actor,actor_id,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', `${date}:${id}`, JSON.stringify([date, grade, classroom]), id, date, name, grade, classroom, status, '', 'seed', 'seed', '2026-12-09T00:00:00Z');
  };
  for (const [date, statuses] of Object.entries(matrix)) for (const [index, status] of statuses.entries()) await seedRow(A, date, kid[`s${index + 1}`], status);
  await seedRow(B, '2026-12-08', ['rep-b1', 'طالب المدرسة الأخرى', 'الرابع', 'أ'], 'absent');
  // The numbers the route must agree with, worked out here from the matrix and not from the route.
  const reference = (from, to, include = () => true) => {
    const out = {present: 0, late: 0, absent: 0};
    for (const [date, statuses] of Object.entries(matrix)) if (date >= from && date <= to) statuses.forEach((status, index) => { if (status !== 'unmarked' && include(index + 1)) out[status] += 1; });
    return out;
  };

  setClock('2026-12-09T12:00:00+03:00');
  const deputy = await signIn('deputy-a@example.com');
  const deputyB = await signIn('deputy-b@example.com');
  const manager = await call(await harness.login('/manager-login', {email: 'manager-a@example.com', password: PASSWORD}), '/api/attendance-report?op=setup');
  const report = (query, cookie = deputy) => call(cookie, `/api/attendance-report?${query}`);
  const total = (data) => ({present: data.days.reduce((n, d) => n + d.present, 0), late: data.days.reduce((n, d) => n + d.late, 0), absent: data.days.reduce((n, d) => n + d.absent, 0)});

  await check('setup: today, the calendar (the default, flagged as not the school’s own) and this school’s grades and classes', async () => {
    const answer = await call(deputy, '/api/attendance-report?op=setup');
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.today, '2026-12-09');
    assert.deepEqual([answer.json.custom, answer.json.stale], [false, false]);
    assert.deepEqual(answer.json.calendar, defaultCalendar('2026-12-09'));
    const grades = Object.fromEntries(answer.json.grades.map((g) => [g.grade, g.classes]));
    assert.deepEqual(grades['الرابع'].filter((c) => ['أ', 'ب'].includes(c)), ['أ', 'ب']);
    assert.ok(answer.json.grades.some((g) => g.grade === 'الخامس'));
    assert.ok(!answer.text.includes('طالب المدرسة الأخرى') && !answer.text.includes('rep-'), 'no student is in the setup');
    const other = await call(deputyB, '/api/attendance-report?op=setup');
    assert.equal(other.status, 200);
  });

  await check('the detailed report agrees with the records: counts by day, by class, by student, and the unmarked are not counted', async () => {
    const answer = await report('from=2026-12-01&to=2026-12-09');
    assert.equal(answer.status, 200, answer.text);
    const data = answer.json;
    assert.deepEqual(data.range, {from: '2026-12-01', to: '2026-12-09'});
    assert.equal(data.mode, 'detail');
    assert.deepEqual(total(data), reference('2026-12-01', '2026-12-09'));
    assert.deepEqual(total(data), counts(15, 2, 6), 'the figures worked out by hand');
    assert.deepEqual(data.days.map((d) => d.date), ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
    assert.deepEqual(data.days.find((d) => d.date === '2026-12-08'), {date: '2026-12-08', present: 3, late: 0, absent: 2}, 'the unmarked student is not in the day');
    const byClass = Object.fromEntries(data.classes.map((c) => [classKey(c.grade, c.classroom), c]));
    assert.deepEqual(Object.keys(byClass).sort(), ['الخامس|أ', 'الرابع|أ', 'الرابع|ب'].sort());
    assert.deepEqual(byClass['الرابع|أ'], {grade: 'الرابع', classroom: 'أ', students: 3, present: 7, late: 1, absent: 4});
    assert.deepEqual(byClass['الرابع|ب'], {grade: 'الرابع', classroom: 'ب', students: 2, present: 5, late: 1, absent: 2});
    assert.equal(byClass['الخامس|أ'].students, 1);
    const people = Object.fromEntries(data.students.map((s) => [s.id, s]));
    assert.deepEqual(Object.keys(people).sort(), ['rep-1', 'rep-2', 'rep-3', 'rep-4', 'rep-5', 'rep-6']);
    assert.deepEqual([people['rep-1'].absent, people['rep-1'].present, people['rep-1'].name], [3, 1, 'أحمد التقرير']);
    assert.deepEqual([people['rep-6'].present, people['rep-6'].absent], [3, 0], 'the unmarked day is not a present day');
    assert.deepEqual(data.bands.map((b) => b.count), [2, 3, 1, 0, 0]);
    assert.ok(!answer.text.includes('طالب المدرسة الأخرى') && !answer.text.includes('rep-b1') && !answer.text.includes('طالب مؤرشف'), 'no other school and no archived student');
    for (const secret of ['ولي أمر سري', '0555550000', 'ملاحظة سرية', 'guardian', 'phone']) assert.ok(!answer.text.includes(secret), `the report carries ${secret}`);
  });

  await check('the brief report has the same numbers and no names, and never reads them', async () => {
    const detail = (await report('from=2026-12-01&to=2026-12-09')).json;
    const answer = await report('from=2026-12-01&to=2026-12-09&mode=brief');
    assert.equal(answer.status, 200);
    const data = answer.json;
    assert.equal(data.mode, 'brief');
    assert.ok(!('students' in data) && !('truncated' in data));
    assert.deepEqual(data.days, detail.days);
    assert.deepEqual(data.classes, detail.classes);
    assert.deepEqual(data.bands, detail.bands);
    for (const [, name] of Object.values(kid)) assert.ok(!answer.text.includes(name), `a brief report names ${name}`);
    assert.ok(!/rep-\d/.test(answer.text), 'and carries no student id');
    assert.equal((await report('from=2026-12-01&to=2026-12-09&mode=brief&students=rep-1')).status, 400, 'a brief report is never about one student');
  });

  await check('a period report: a month against the month before, a term, a week, the year', async () => {
    assert.deepEqual(total((await report('from=2026-11-01&to=2026-11-30')).json), counts(3, 0, 3));
    assert.deepEqual(total((await report('from=2026-12-01&to=2026-12-31')).json), counts(15, 2, 6), 'a month still running ends today');
    assert.deepEqual(total((await report('from=2026-12-06&to=2026-12-09')).json), reference('2026-12-06', '2026-12-09'));
    assert.deepEqual(total((await report('from=2026-11-16&to=2026-12-09')).json), reference('2026-11-16', '2026-12-09'));
    const year = (await report('from=2026-08-01&to=2026-12-09')).json;
    assert.deepEqual(total(year), reference('2026-08-01', '2026-12-09'));
    assert.deepEqual(year.days.map((d) => d.date), Object.keys(matrix));
    assert.deepEqual(total((await report('from=2026-12-09&to=2026-12-09')).json), counts(5, 0, 1), 'a single day');
    assert.deepEqual((await report('from=2026-09-01&to=2026-09-30')).json.days, [], 'a month with nothing recorded is empty, not an error');
  });

  await check('the selection: grades, classes, or students; a student of another school is simply not there', async () => {
    assert.deepEqual(total((await report('from=2026-12-01&to=2026-12-09&grades=الرابع')).json), reference('2026-12-01', '2026-12-09', (n) => n <= 5));
    assert.deepEqual(total((await report('from=2026-12-01&to=2026-12-09&grades=الخامس')).json), reference('2026-12-01', '2026-12-09', (n) => n === 6));
    assert.deepEqual(total((await report('from=2026-12-01&to=2026-12-09&classes=' + encodeURIComponent('الرابع|ب'))).json), reference('2026-12-01', '2026-12-09', (n) => n === 4 || n === 5));
    assert.deepEqual(total((await report('from=2026-12-01&to=2026-12-09&classes=' + encodeURIComponent('الرابع|أ,الخامس|أ'))).json), reference('2026-12-01', '2026-12-09', (n) => n === 1 || n === 2 || n === 3 || n === 6));
    const one = (await report('from=2026-12-01&to=2026-12-09&students=rep-1')).json;
    assert.deepEqual(total(one), reference('2026-12-01', '2026-12-09', (n) => n === 1));
    assert.deepEqual(one.students.map((s) => s.id), ['rep-1']);
    assert.deepEqual(total((await report('from=2026-12-01&to=2026-12-09&students=rep-1,rep-2')).json), reference('2026-12-01', '2026-12-09', (n) => n <= 2));
    assert.deepEqual((await report('from=2026-12-01&to=2026-12-09&students=rep-b1')).json.days, [], 'school b’s student, asked by school a');
    assert.deepEqual((await report('from=2026-12-01&to=2026-12-09&grades=' + encodeURIComponent('لا يوجد'))).json.days, []);
    // Student against himself: November and December.
    const before = total((await report('from=2026-11-01&to=2026-11-30&students=rep-1')).json), after = total(one);
    assert.deepEqual([before, after], [counts(0, 0, 1), counts(1, 0, 3)]);
    assert.equal(compareTotals(before, after).direction, 'better');
  });

  await check('school b sees its own record and nothing of school a', async () => {
    const answer = await report('from=2026-12-01&to=2026-12-09', deputyB);
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual(total(answer.json), counts(0, 0, 1));
    assert.deepEqual(answer.json.students.map((s) => s.id), ['rep-b1']);
    assert.ok(!answer.text.includes('التقرير'), 'nothing of school a');
  });

  await check('finding a student by name: letters are matched loosely, only active students of this school, a few at a time', async () => {
    const find = (query, cookie = deputy) => call(cookie, `/api/attendance-report?op=students&q=${encodeURIComponent(query)}`);
    assert.deepEqual((await find('احمد')).json.students.map((s) => s.id), ['rep-1'], 'أ and ا are the same letter');
    assert.deepEqual((await find('أحمد التقرير')).json.students.map((s) => s.id), ['rep-1']);
    assert.equal((await find('التقرير')).json.students.length, 6, 'by a part of the name');
    assert.deepEqual((await find('مؤرشف')).json.students, [], 'an archived student');
    assert.deepEqual((await find('الأخرى')).json.students, [], 'another school’s student');
    assert.deepEqual((await find('ا')).json.students, [], 'one letter is too little');
    assert.deepEqual((await find('x'.repeat(41))).json.students, []);
    assert.deepEqual((await find("' OR 1=1 --")).json.students, []);
    const narrowed = await call(deputy, `/api/attendance-report?op=students&q=${encodeURIComponent('التقرير')}&grade=${encodeURIComponent('الرابع')}&classroom=${encodeURIComponent('ب')}`);
    assert.deepEqual(narrowed.json.students.map((s) => s.id).sort(), ['rep-4', 'rep-5']);
    assert.deepEqual(Object.keys((await find('أحمد')).json.students[0]).sort(), ['classroom', 'grade', 'id', 'name'], 'a name, an id and a class');
    assert.ok(!(await find('طالب')).text.includes('rep-b1'));
  });

  await check('a wrong request is refused with a reason, and hostile values find nothing and break nothing', async () => {
    for (const [query, status] of [['', 400], ['from=2026-12-09&to=2026-12-01', 400], ['from=2025-01-01&to=2026-12-09', 400], ['from=2026-12-01&to=2026-12-09&mode=x', 400], ['from=2026-12-01&to=2026-12-09&classes=a', 400], ['op=nope', 400], ['from=2026-12-20&to=2026-12-30', 400]]) {
      const answer = await report(query);
      assert.equal(answer.status, status, query);
      assert.ok(answer.json.error, query);
    }
    const hostile = await report('from=2026-12-01&to=2026-12-09&grades=' + encodeURIComponent("'; DROP TABLE attendance; --"));
    assert.equal(hostile.status, 200);
    assert.deepEqual(hostile.json.days, []);
    assert.equal((await rows(`SELECT COUNT(*) AS n FROM ${table(A, 'attendance')}`))[0].n > 0, true, 'the table is still there');
    assert.equal((await report('from=2026-12-01&to=2026-12-09&students=' + encodeURIComponent("a' OR 1=1 --"))).status, 400);
  });

  await check('only Student Affairs: the manager and a visitor are refused (the absence officer is checked in the role matrix)', async () => {
    assert.notEqual(manager.status, 200, 'the manager');
    for (const [who, cookie] of Object.entries({anonymous: ''})) {
      assert.notEqual((await report('from=2026-12-01&to=2026-12-09', cookie)).status, 200, who);
      assert.equal((await gate(cookie, '/api/attendance-report')).allowed, false, `${who} at the gateway`);
      assert.notEqual((await call(cookie, '/api/attendance-report', {method: 'POST', body: {op: 'reset-calendar'}})).status, 200, `${who} POST`);
    }
    assert.equal((await gate(deputy, '/api/attendance-report')).allowed, true);
  });

  await check('the school calendar is saved per school, checked, and can be put back', async () => {
    const post = (body, cookie = deputy, headers) => call(cookie, '/api/attendance-report', {method: 'POST', body, headers});
    const calendar = {year: {from: '2026-08-23', to: '2027-06-17'}, terms: [{from: '2026-08-23', to: '2026-12-31'}, {from: '2027-01-01', to: '2027-06-17'}]};
    const saved = await post({op: 'calendar', calendar});
    assert.equal(saved.status, 200, saved.text);
    assert.deepEqual([saved.json.custom, saved.json.calendar], [true, calendar]);
    assert.deepEqual((await call(deputy, '/api/attendance-report?op=setup')).json.calendar, calendar);
    assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table(A, 'settings')} WHERE id = 'academicCalendar'`)).n, 1);
    assert.deepEqual((await call(deputyB, '/api/attendance-report?op=setup')).json.calendar, defaultCalendar('2026-12-09'), 'another school keeps its own');
    assert.equal((await post({op: 'calendar', calendar}, deputy)).status, 200, 'saving again is fine');
    const before = JSON.stringify(await rows(`SELECT * FROM ${table(A, 'settings')} ORDER BY id`));
    for (const bad of [{op: 'calendar'}, {op: 'calendar', calendar: {year: calendar.year, terms: []}}, {op: 'calendar', calendar: {year: {from: '2026-02-30', to: '2027-01-01'}, terms: calendar.terms}}, {op: 'calendar', calendar: {year: calendar.year, terms: [{from: '2026-08-01', to: '2026-12-31'}]}}, {op: 'nope'}, [1, 2]]) {
      assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await post({op: 'calendar', calendar, padding: 'x'.repeat(5000)})).status, 413);
    assert.equal((await post({op: 'calendar', calendar}, deputy, {origin: 'https://evil.example'})).status, 403);
    assert.equal((await call(deputy, '/api/attendance-report', {method: 'POST', headers: {'content-type': 'text/plain'}})).status, 403);
    assert.equal(JSON.stringify(await rows(`SELECT * FROM ${table(A, 'settings')} ORDER BY id`)), before, 'nothing changed by the refused ones');
    const reset = await post({op: 'reset-calendar'});
    assert.deepEqual([reset.status, reset.json.custom], [200, false]);
    assert.deepEqual((await call(deputy, '/api/attendance-report?op=setup')).json.calendar, defaultCalendar('2026-12-09'));
    assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table(A, 'settings')} WHERE id = 'academicCalendar'`)).n, 0);
  });

  await check('a calendar whose school year is over is replaced by the default and the screen is told', async () => {
    const old = {year: {from: '2025-08-23', to: '2026-06-17'}, terms: [{from: '2025-08-23', to: '2026-01-01'}, {from: '2026-01-02', to: '2026-06-17'}]};
    await exec(A, "INSERT INTO settings(id,value) VALUES('academicCalendar', ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value", JSON.stringify(old));
    const answer = (await call(deputy, '/api/attendance-report?op=setup')).json;
    assert.deepEqual([answer.custom, answer.stale], [false, true]);
    assert.deepEqual(answer.calendar, defaultCalendar('2026-12-09'));
    await exec(A, "DELETE FROM settings WHERE id = 'academicCalendar'");
  });

  await check('the legacy school (the data that was here first) is served too', async () => {
    const legacy = await signIn('deputy-default@example.com');
    const setup = await call(legacy, '/api/attendance-report?op=setup');
    assert.equal(setup.status, 200, setup.text);
    const answer = await call(legacy, '/api/attendance-report?from=2026-12-01&to=2026-12-09&mode=brief');
    assert.equal(answer.status, 200, answer.text);
    assert.ok(!answer.text.includes('التقرير'), 'nothing of school a');
  });
} finally {
  Date.now = realNow;
  await harness.close();
}

console.log(`Attendance reports test passed: ${checks} checks (periods and calendar, rates and trend, ranking and comparisons, brief reports without names, selections, schools kept apart, the calendar saved).`);
