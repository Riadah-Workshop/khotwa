// The student report («تقرير الطالب»): the rules of lib/student-report-card.ts with invented rows (no real child's data is in this file).
//   * the shape of Madrasati's report: general numbers, summary, shares, log, notes, attendance and absence, signatures
//   * what replaces Madrasati's points and subject
//   * a parent's copy never carries what staff typed by hand
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  ACTION_EN, CASE, INCIDENT_EN, LATE_REASON_EN, LEAVE_REASON_EN, REPORT_LIMITS, REPORT_RULES, VIOLATION_EN,
  buildStudentReport, formatClock, hijriShort, previousRange, riyadhMoment,
} from '../lib/student-report-card.ts';
import {BEHAVIOR_ACTIONS, CASE_TYPES, INCIDENT_KINDS, LATE_REASONS, LEAVE_REASONS, VIOLATIONS} from '../lib/case-fields.ts';
import {NOTIFIED_NOTE} from '../lib/notified-note.ts';
import {CARD_KINDS, CARD_LIMITS, CARD_PROBLEMS, parseCardPeriod} from '../lib/student-report-query.ts';
import {DEFAULT_REPORT_PERIOD, REPORT_KINDS, periodQuery, periodReady, stepPeriod} from '../app/student-report-period.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

const NOW = new Date('2026-12-20T06:07:00Z'); // 09:07 in Riyadh
const STUDENT = {name: 'طالب تجريبي', grade: 'الرابع', classroom: '1'};
const PERIOD = {kind: 'month', from: '2026-12-01', to: '2026-12-20', label: {ar: 'ديسمبر 2026', en: 'December 2026'}};
const BEFORE = {from: '2026-11-01', to: '2026-11-30', label: {ar: 'نوفمبر 2026', en: 'November 2026'}};
const SIGNATURES = {deputy: 'وكيل تجريبي', principal: 'مدير تجريبي'};
const at = (day, time = '07:15') => new Date(`${day}T${time}:00+03:00`).toISOString();
const extra = (value) => JSON.stringify(value);

let n = 0;
const kase = (type, day, fields = {}) => ({id: `c${++n}`, type, occurredAt: at(day, fields.time), details: fields.details ?? 'تفاصيل سرية', action: fields.action ?? 'إجراء سري', extra: extra(fields.extra ?? {})});
const SECRET = ['تفاصيل سرية', 'إجراء سري'];

const cases = [
  kase(CASE.positive, '2026-12-02', {details: 'ساعد زميله'}),
  kase(CASE.positive, '2026-12-09'),
  kase(CASE.violation, '2026-12-03', {extra: {violation: 'عدم الالتزام بتعليمات المعلم', actionChoice: 'تنبيه شفهي'}}),
  kase(CASE.violation, '2026-12-10', {extra: {violation: 'عدم الالتزام بتعليمات المعلم', actionChoice: 'توجيه وإرشاد'}}),
  kase(CASE.violation, '2026-12-14', {extra: {violation: 'أخرى', customViolation: 'نص مخالفة مكتوب بخط اليد', actionChoice: 'توقيع تعهد'}}),
  kase(CASE.morning, '2026-12-06', {time: '08:12', extra: {reason: 'ازدحام الطريق', arrivalTime: '08:12'}}),
  kase(CASE.morning, '2026-12-13', {extra: {reason: 'أخرى', customReason: 'سبب مكتوب', arrivalTime: '08:20'}}),
  kase(CASE.classLate, '2026-12-08', {extra: {lesson: 'الثانية', reason: 'ظرف', teacherName: 'معلم سري'}}),
  kase(CASE.leave, '2026-12-15', {time: '10:30', extra: {reason: 'موعد', exitTime: '10:30'}}),
  kase(CASE.note, '2026-12-16', {details: 'ملاحظة السجل'}),
  kase(CASE.incident, '2026-12-17', {extra: {incidentKind: 'سقوط'}}),
  kase('التواصل مع ولي الأمر', '2026-12-18'),
  kase('زيارة ولي الأمر', '2026-12-19'),
  kase(CASE.violation, '2026-11-20', {extra: {violation: 'الغش في مهمة أو اختبار'}}), // before the period
  kase(CASE.positive, '2026-11-21'),
  kase(CASE.positive, '2026-11-22'),
  {id: 'bad', type: CASE.positive, occurredAt: 'not a date', extra: '{}'},
];
const row = (date, status, notes = '') => ({date, status, notes});
const attendance = [
  row('2026-12-01', 'present'), row('2026-12-02', 'present'), row('2026-12-03', 'present'), row('2026-12-06', 'late', 'تأخر'),
  row('2026-12-07', 'absent', `${NOTIFIED_NOTE}`), row('2026-12-08', 'present'), row('2026-12-09', 'absent', 'مريض كما أفاد'),
  row('2026-12-10', 'absent'), row('2026-12-13', 'late'), row('2026-12-14', 'present'), row('2026-12-15', 'present'),
  row('2026-12-16', 'present'), row('2026-12-17', 'unmarked'),
  // the month before
  row('2026-11-01', 'present'), row('2026-11-02', 'present'), row('2026-11-03', 'present'), row('2026-11-05', 'present'), row('2026-11-04', 'absent'),
];
const notices = [{from_day: '2026-12-09', to_day: '2026-12-09', kind: 'sick', status: 'active'}, {from_day: '2026-12-10', to_day: '2026-12-11', kind: 'travel', status: 'cancelled'}];
const build = (audience, over = {}) => buildStudentReport({audience, school: 'مدرسة تجريبية', student: STUDENT, period: PERIOD, previous: BEFORE, now: NOW, attendance, cases, notices, signatures: SIGNATURES, ...over});

// ---- 1. Days and clock -----------------------------------------------------------------------------------------------------------------

await check('Hijri dates are written the way Madrasati writes them on this report, with no leading zeros', () => {
  assert.equal(hijriShort('2026-12-15'), '1448/7/6');
  assert.equal(hijriShort('2026-12-20'), '1448/7/11');
  for (const bad of ['', '2026-02-30', 'x', null, undefined]) assert.equal(hijriShort(bad), '', String(bad));
});

await check('a stored moment is a Riyadh day and time; a bare day has no time; nonsense is null', () => {
  assert.deepEqual(riyadhMoment('2026-12-13T21:30:00.000Z'), {day: '2026-12-14', time: '00:30'}, 'after 21:00 UTC it is already the next day in Riyadh');
  assert.deepEqual(riyadhMoment('2026-12-13T04:07:00.000Z'), {day: '2026-12-13', time: '07:07'});
  assert.deepEqual(riyadhMoment('2026-12-13'), {day: '2026-12-13', time: ''});
  for (const bad of ['', 'not a date', '2026-02-30', null, undefined, 5]) assert.equal(riyadhMoment(bad), null, String(bad));
});

await check('the clock is read the way the report prints it: 9:07 ص', () => {
  assert.equal(formatClock('09:07'), '9:07 ص');
  assert.equal(formatClock('00:05'), '12:05 ص');
  assert.equal(formatClock('12:00'), '12:00 م');
  assert.equal(formatClock('19:15'), '7:15 م');
  assert.equal(formatClock('19:15', 'en'), '7:15 PM');
  assert.equal(formatClock('09:07', 'en'), '9:07 AM');
  for (const bad of ['', '9:07', '24:00', 'x']) assert.equal(formatClock(bad), '', bad);
});

await check('the period before a range is the same length straight before it', () => {
  assert.deepEqual(previousRange('2026-12-01', '2026-12-20'), {from: '2026-11-11', to: '2026-11-30'});
  assert.deepEqual(previousRange('2026-12-07', '2026-12-07'), {from: '2026-12-06', to: '2026-12-06'});
});

await check('the closed lists have English and match the lists of the case forms', () => {
  for (const type of Object.values(CASE)) assert.ok(CASE_TYPES.includes(type), type);
  assert.deepEqual(Object.keys(VIOLATION_EN).sort(), [...VIOLATIONS].sort());
  assert.deepEqual(Object.keys(ACTION_EN).sort(), [...BEHAVIOR_ACTIONS].sort());
  assert.deepEqual(Object.keys(LATE_REASON_EN).sort(), [...LATE_REASONS].sort());
  assert.deepEqual(Object.keys(LEAVE_REASON_EN).sort(), [...LEAVE_REASONS].sort());
  assert.deepEqual(Object.keys(INCIDENT_EN).sort(), [...INCIDENT_KINDS].sort());
});

// ---- 2. The report ---------------------------------------------------------------------------------------------------------------------

await check('the report has the parts of the Madrasati report and the issue stamp', () => {
  const card = build('staff');
  assert.equal(card.version, 1);
  assert.equal(card.school, 'مدرسة تجريبية');
  assert.deepEqual(card.student, STUDENT);
  assert.deepEqual(card.issued, {day: '2026-12-20', time: '09:07', hijri: '1448/7/11'}, 'issued in Riyadh time, with the Hijri date');
  assert.equal(card.period.fromHijri, '1448/6/21');
  assert.equal(card.period.toHijri, '1448/7/11');
  assert.deepEqual(card.signatures, SIGNATURES);
  for (const key of ['stats', 'summary', 'indicators', 'log', 'notes', 'attendance', 'previous']) assert.ok(card[key] !== undefined, key);
});

await check('the general numbers count the conduct records of the period and nothing else', () => {
  const {stats} = build('staff');
  assert.deepEqual(stats, {records: 8, positive: 2, negative: 3, warnings: 3, daysWithRecords: 8, leaves: 1, notes: 1});
  // outside the period, contacts with the parent, visits and a row with no date are not counted
});

await check('the shares: positive and negative among the behaviour records, attendance among the recorded days', () => {
  const {indicators, attendance: a} = build('staff');
  assert.equal(indicators.positivePct, 40);
  assert.equal(indicators.negativePct, 60);
  assert.equal(a.recorded, 12, 'present 7 + late 2 + absent 3; the unmarked day is not a school day for him');
  assert.equal(indicators.attendancePct, 75, '(7 present + 2 late) of 12');
});

await check('no behaviour record means no share, never 0 or 100', () => {
  const card = build('staff', {cases: [], attendance: []});
  assert.equal(card.indicators.positivePct, null);
  assert.equal(card.indicators.negativePct, null);
  assert.equal(card.indicators.attendancePct, null);
  assert.equal(card.indicators.lastRecord, null);
  assert.equal(card.indicators.mostFrequent, null);
  assert.equal(card.summary.level, 'none');
  const onlyPositive = build('staff', {cases: [cases[0]], attendance: []});
  assert.equal(onlyPositive.indicators.positivePct, 100);
  assert.equal(onlyPositive.indicators.negativePct, 0);
});

await check('the log groups the records, the most repeated first, each with its dates (oldest first)', () => {
  const {log} = build('staff');
  assert.deepEqual(log.map((r) => [r.key, r.count]), [
    ['violation:عدم الالتزام بتعليمات المعلم', 2], ['late-morning', 2], ['positive', 2], ['violation:أخرى', 1], ['late-class', 1],
  ]);
  assert.deepEqual(log[0].days.map((d) => d.day), ['2026-12-03', '2026-12-10']);
  assert.equal(log[0].days[0].hijri, '1448/6/23');
  assert.equal(log[0].tone, 'bad');
  assert.equal(log[1].tone, 'warn');
  assert.equal(log[2].tone, 'good');
  assert.deepEqual(log[0].label, {ar: 'عدم الالتزام بتعليمات المعلم', en: "Not following the teacher's instructions"});
  assert.equal(log.some((r) => r.key === 'leave' || r.key === 'note' || r.key === 'incident'), false, 'a leave, a note and an incident are not conduct records');
});

await check('the last record and the most frequent one', () => {
  const {indicators} = build('staff');
  assert.deepEqual(indicators.lastRecord, {day: '2026-12-14', hijri: '1448/7/5'});
  assert.deepEqual(indicators.mostFrequent, {label: {ar: 'عدم الالتزام بتعليمات المعلم', en: "Not following the teacher's instructions"}, tone: 'bad', count: 2});
});

await check('attendance: present, late, absent, absent with an excuse the parent sent, and leave, each with its days', () => {
  const {attendance: a} = build('staff');
  assert.deepEqual([a.present, a.late, a.absent, a.excused, a.leaves], [7, 2, 1, 2, 1]);
  const group = (status) => a.groups.find((g) => g.status === status);
  assert.deepEqual(group('absent').days.map((d) => d.day), ['2026-12-10'], 'no excuse covers the tenth (that notice was cancelled)');
  assert.deepEqual(group('excused').days.map((d) => d.day), ['2026-12-07', '2026-12-09'], 'the seventh the roll marked so, the ninth an active notice covers');
  assert.deepEqual(group('late').days.map((d) => d.day), ['2026-12-06', '2026-12-13']);
  assert.deepEqual(group('leave').days.map((d) => d.day), ['2026-12-15']);
  assert.deepEqual(group('present').days, [], 'a present day has no dates listed, as in Madrasati');
  assert.deepEqual(a.groups.map((g) => g.status), ['present', 'late', 'absent', 'excused', 'leave']);
});

await check('the day list is newest first and says what each day was', () => {
  const {attendance: a} = build('staff');
  assert.deepEqual(a.detail.map((d) => [d.day, d.status]), [
    ['2026-12-15', 'leave'], ['2026-12-13', 'late'], ['2026-12-10', 'absent'], ['2026-12-09', 'excused'], ['2026-12-07', 'excused'], ['2026-12-06', 'late'],
  ]);
  const byDay = Object.fromEntries(a.detail.map((d) => [d.day, d.note]));
  assert.deepEqual(byDay['2026-12-09'], {ar: 'عذر مقدّم: إجازة مرضية — مريض كما أفاد', en: 'Excuse sent: Sick leave — مريض كما أفاد'}, 'the kind of the notice, and what the roll wrote (staff only)');
  assert.deepEqual(Object.fromEntries(build('parent').attendance.detail.map((d) => [d.day, d.note]))['2026-12-09'], {ar: 'عذر مقدّم: إجازة مرضية', en: 'Excuse sent: Sick leave'}, 'a parent is not shown the roll\'s note');
  assert.deepEqual(byDay['2026-12-07'], {ar: 'عذر مقدّم من ولي الأمر', en: 'Excuse sent by the parent'});
  assert.deepEqual(byDay['2026-12-06'], {ar: 'وصل 8:12 ص', en: 'Arrived 8:12 AM'}, 'the arrival time of the morning lateness that day');
  assert.deepEqual(byDay['2026-12-15'], {ar: 'خرج 10:30 ص • موعد', en: 'Left 10:30 AM • An appointment'});
});

await check('the notes are the school\'s entries, newest first, with their time', () => {
  const {notes} = build('staff');
  assert.deepEqual(notes.map((x) => x.day), ['2026-12-17', '2026-12-16', '2026-12-14', '2026-12-13', '2026-12-10', '2026-12-09', '2026-12-08', '2026-12-06', '2026-12-03', '2026-12-02']);
  assert.equal(notes[0].tone, 'info');
  assert.equal(notes[2].time, '07:15');
  assert.equal(notes[2].hijri, '1448/7/5');
  assert.equal(notes.some((x) => x.label.ar === 'استئذان'), false);
});

await check('the previous period gives the change in attendance and the records of that period', () => {
  const card = build('staff');
  assert.deepEqual(card.previous, {label: BEFORE.label, attendancePct: 80, positive: 2, negative: 1, attendanceChange: -5});
  assert.equal(build('staff', {previous: null}).previous, null);
});

await check('a day recorded twice counts once, the last row winning', () => {
  const card = build('staff', {attendance: [row('2026-12-02', 'absent'), row('2026-12-02', 'present')]});
  assert.equal(card.attendance.recorded, 1);
  assert.equal(card.attendance.present, 1);
  assert.equal(card.attendance.absent, 0);
});

// ---- 3. The summary --------------------------------------------------------------------------------------------------------------------

const rep = (count, status) => Array.from({length: count}, () => status);
const roll = (...groups) => groups.flat().map((status, i) => row(new Date(Date.UTC(2026, 9, 1 + i, 12)).toISOString().slice(0, 10), status)); // from 1 October
const TERM = {kind: 'term', from: '2026-09-01', to: '2026-12-20', label: {ar: 'الفصل', en: 'Term'}};
const level = (over) => build('staff', {period: TERM, previous: null, notices: [], ...over}).summary;

await check('«needs support and follow-up»: more violations than positive records, low attendance, or many unexcused absences', () => {
  const worse = level({cases: [cases[2], cases[3], cases[4], cases[0]], attendance: roll(rep(10, 'present'))});
  assert.equal(worse.level, 'support');
  assert.deepEqual(worse.text, {ar: 'يحتاج إلى دعم ومتابعة.', en: 'Needs support and follow-up.'});
  assert.deepEqual(worse.reasons[0], {ar: 'مخالفاته السلوكية (3) أكثر من سلوكه الإيجابي (1).', en: 'His behaviour violations (3) outnumber his positive behaviour (1).'});
  const tie = level({cases: [cases[2], cases[3], cases[0], cases[1]], attendance: roll(rep(10, 'present'))});
  assert.equal(tie.level, 'watch', 'two violations against two positive records is not "worse"');
  const low = level({cases: [], attendance: roll(rep(8, 'present'), rep(2, 'absent'))});
  assert.equal(low.level, 'support', '80% is under 85');
  const many = level({cases: [], attendance: roll(rep(25, 'present'), rep(5, 'absent'))});
  assert.equal(many.level, 'support', 'five days away with no excuse, even at 83%');
  assert.equal(REPORT_RULES.lowAttendance, 85);
});

await check('the attendance share is judged only once enough days are recorded', () => {
  const few = level({cases: [], attendance: roll(['absent'], rep(3, 'present'))});
  assert.equal(few.level, 'good', 'four recorded days (one absent) say too little to judge: 75% is not read as a problem');
  assert.equal(REPORT_RULES.minDaysForRate, 5);
  const enough = level({cases: [], attendance: roll(rep(2, 'absent'), rep(3, 'present'))});
  assert.equal(enough.level, 'support', 'five recorded days: 60%');
  assert.ok(enough.reasons.some((r) => r.ar === 'نسبة حضوره 60٪.'));
});

await check('«needs a little follow-up»: a violation, attendance under 90, three late days, three unexcused absences', () => {
  const one = level({cases: [cases[2]], attendance: roll(rep(10, 'present'))});
  assert.equal(one.level, 'watch');
  assert.deepEqual(one.text, {ar: 'يحتاج إلى متابعة بسيطة.', en: 'Needs a little follow-up.'});
  assert.deepEqual(one.reasons, [{ar: 'سُجّلت عليه 1 مخالفة سلوكية.', en: '1 behaviour violation(s) were recorded.'}]);
  assert.equal(level({cases: [], attendance: roll(rep(7, 'present'), ['absent'])}).level, 'watch', '7 of 8 is 88%: under 90, not under 85');
  assert.equal(level({cases: [], attendance: roll(rep(9, 'present'), ['absent'])}).level, 'good', '90% is not under 90');
});

await check('good and excellent', () => {
  const clean = level({cases: [cases[0]], attendance: roll(rep(10, 'present'))});
  assert.equal(clean.level, 'excellent');
  assert.deepEqual(clean.text, {ar: 'مستواه ممتاز: لا مخالفات والحضور منتظم.', en: 'Excellent: no violations and regular attendance.'});
  const withLate = level({cases: [], attendance: roll(rep(9, 'present'), ['late'])});
  assert.equal(withLate.level, 'good', 'a single late day keeps him good, not excellent');
  assert.deepEqual(withLate.text, {ar: 'مستواه جيد.', en: 'Doing well.'});
  assert.equal(level({cases: [], attendance: roll(rep(9, 'present'), ['absent'])}).level, 'good');
});

await check('three late days or three unexcused absences are named', () => {
  const late = level({cases: [], attendance: roll(rep(7, 'present'), rep(3, 'late'))});
  assert.equal(late.level, 'watch');
  assert.deepEqual(late.reasons, [{ar: 'تأخر 3 مرات.', en: 'He was late 3 times.'}]);
  const away = level({cases: [], attendance: roll(rep(27, 'present'), rep(3, 'absent'))});
  assert.equal(away.level, 'watch');
  assert.ok(away.reasons.some((r) => r.ar === 'غاب 3 أيام دون عذر مقدّم.'));
  const covered = level({cases: [], attendance: roll(rep(27, 'present'), rep(3, 'absent')), notices: [{from_day: '2026-10-28', to_day: '2026-10-30', kind: 'sick', status: 'active'}]});
  assert.equal(covered.reasons.some((r) => r.ar.includes('دون عذر')), false, 'absences covered by an excuse are not "without an excuse"');
});

// ---- 4. Who sees what ------------------------------------------------------------------------------------------------------------------

await check('Student Affairs sees the details, the action and what was typed by hand', () => {
  const text = JSON.stringify(build('staff'));
  for (const secret of [...SECRET, 'نص مخالفة مكتوب بخط اليد', 'ملاحظة السجل', 'مريض كما أفاد']) assert.ok(text.includes(secret), secret);
  const notes = build('staff').notes;
  assert.equal(notes.find((x) => x.day === '2026-12-14').text.ar, 'نص مخالفة مكتوب بخط اليد — تفاصيل سرية — الإجراء: إجراء سري');
});

await check('a parent\'s copy has none of the free text staff wrote', () => {
  const card = build('parent');
  const text = JSON.stringify(card);
  for (const secret of [...SECRET, 'نص مخالفة مكتوب بخط اليد', 'ملاحظة السجل', 'ساعد زميله', 'سبب مكتوب', 'معلم سري', 'مريض كما أفاد', 'تأخر\"']) assert.equal(text.includes(secret), false, secret);
  assert.equal(card.audience, 'parent');
  // what he does see comes from the closed lists
  const byDay = Object.fromEntries(card.notes.map((x) => [x.day, x.text]));
  assert.deepEqual(byDay['2026-12-10'], {ar: 'الإجراء: توجيه وإرشاد', en: 'Action: Guidance and counselling'});
  assert.deepEqual(byDay['2026-12-06'], {ar: 'السبب: ازدحام الطريق • وصل 8:12 ص', en: 'Reason: Traffic • Arrived 8:12 AM'});
  assert.deepEqual(byDay['2026-12-17'], {ar: 'سقوط', en: 'A fall'});
  assert.equal(byDay['2026-12-02'], null, 'a positive record has no text for a parent');
  assert.equal(byDay['2026-12-16'], null);
  // the numbers, the log and the days are the same as Student Affairs'
  const staff = build('staff');
  assert.deepEqual(card.stats, staff.stats);
  assert.deepEqual(card.log, staff.log);
  assert.deepEqual(card.indicators, staff.indicators);
  assert.deepEqual(card.summary, staff.summary);
  assert.deepEqual(card.attendance.groups, staff.attendance.groups);
  assert.deepEqual(card.attendance.detail.map((d) => [d.day, d.status]), staff.attendance.detail.map((d) => [d.day, d.status]));
});

await check('a violation typed as «other» is one line in the log, whoever reads it', () => {
  const {log} = build('parent');
  const other = log.find((r) => r.key === 'violation:أخرى');
  assert.deepEqual(other.label, {ar: 'مخالفة سلوكية أخرى', en: 'Another behaviour violation'});
});

// ---- 5. Limits -------------------------------------------------------------------------------------------------------------------------

await check('long periods stay bounded: the day list, the notes, the dates of one line, and a long text', () => {
  const many = Array.from({length: 300}, (_, i) => row(`2027-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, 'late'));
  const card = build('staff', {period: {kind: 'year', from: '2027-01-01', to: '2027-12-31', label: {ar: 'x', en: 'x'}}, previous: null, attendance: many, cases: Array.from({length: 200}, (_, i) => kase(CASE.positive, `2027-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, {details: 'ك'.repeat(900)})), notices: []});
  assert.equal(card.attendance.detail.length, REPORT_LIMITS.detailRows);
  assert.equal(card.attendance.late, 300, 'the count is the real one');
  assert.equal(card.attendance.groups.find((g) => g.status === 'late').days.length, REPORT_LIMITS.groupDays);
  assert.equal(card.notes.length, REPORT_LIMITS.noteRows);
  assert.equal(card.stats.positive, 200);
  assert.equal(card.log[0].count, 200);
  assert.equal(card.log[0].days.length, REPORT_LIMITS.groupDays);
  const [details] = card.notes[0].text.ar.split(' — ');
  assert.ok(details.length <= REPORT_LIMITS.text, 'a long text is cut');
  assert.ok(details.endsWith('…'));
});

await check('a row that is not what the database gives (no extra, bad json) is read as empty, not as a crash', () => {
  const card = build('staff', {cases: [{id: 'x', type: CASE.violation, occurredAt: at('2026-12-02'), extra: '{not json'}, {id: 'y', type: CASE.morning, occurredAt: at('2026-12-03'), extra: null}, {id: 'z', type: CASE.violation, occurredAt: at('2026-12-04'), extra: {violation: 7}}]});
  assert.equal(card.stats.negative, 2);
  assert.equal(card.stats.warnings, 1);
  assert.deepEqual(card.log.map((r) => r.key).sort(), ['late-morning', 'violation:أخرى']);
});

// ---- 6. The period -----------------------------------------------------------------------------------------------------------------------

const ask = (query, today = '2026-12-20', saved = null) => parseCardPeriod(new URLSearchParams(query), today, saved);

await check('the period is the school year by default, and a month, a term or two dates on request', () => {
  const year = ask('');
  assert.equal(year.period.kind, 'year');
  assert.deepEqual([year.period.from, year.period.to], ['2026-08-01', '2026-12-20'], 'the year never reaches past today');
  assert.equal(year.previous, null);
  assert.equal(year.custom, false, 'the calendar is the assumed one until the school saves its own');
  const month = ask('kind=month');
  assert.deepEqual([month.period.from, month.period.to, month.period.label.ar], ['2026-12-01', '2026-12-20', 'ديسمبر 2026']);
  assert.deepEqual(month.previous.label, {ar: 'نوفمبر 2026', en: 'November 2026'});
  assert.equal(month.previous.from, '2026-11-01');
  assert.deepEqual([ask('kind=month&offset=-1').period.from, ask('kind=month&offset=-1').period.to], ['2026-11-01', '2026-11-30']);
  const term = ask('kind=term');
  assert.equal(term.period.label.ar, 'الفصل الدراسي 2', 'the current term when none is named: 20 December is in the second term');
  assert.equal(term.previous.label.ar, 'الفصل الدراسي 1');
  assert.equal(ask('kind=term&term=1').previous, null, 'the first term has no term before it');
  const week = ask('kind=week');
  assert.equal(week.period.from, '2026-12-20', '20 December 2026 is a Sunday: the week starts today');
  const custom = ask('kind=custom&from=2026-12-01&to=2026-12-10');
  assert.deepEqual(custom.previous, {from: '2026-11-21', to: '2026-11-30', label: custom.previous.label});
  assert.ok(custom.previous.label.ar);
  assert.deepEqual(CARD_KINDS, ['week', 'month', 'term', 'year', 'custom']);
});

await check('the school\'s saved calendar is used while it lasts, and the assumed one after it', () => {
  const calendar = JSON.stringify({year: {from: '2026-12-01', to: '2027-06-30'}, terms: [{from: '2026-12-01', to: '2027-02-28'}, {from: '2027-03-01', to: '2027-06-30'}]});
  const saved = ask('kind=year', '2026-12-20', calendar);
  assert.equal(saved.custom, true);
  assert.equal(saved.period.from, '2026-12-01');
  assert.equal(ask('kind=term&term=3', '2026-12-20', calendar).problem, 'period', 'this school has two terms');
  assert.equal(ask('kind=year', '2027-09-01', calendar).custom, false, 'a calendar of a year that is over is not used');
  assert.equal(ask('kind=year', '2026-12-20', '{not json').custom, false);
});

await check('a period that is not one is a problem, not an empty report', () => {
  for (const bad of ['kind=bogus', 'kind=term&term=9', 'kind=term&term=0', 'kind=term&term=1.5', 'kind=term&term=x', 'kind=custom', 'kind=custom&from=2026-12-08', 'kind=custom&from=2026-12-21&to=2026-12-25',
    'kind=custom&from=2026-12-05&to=2026-12-01', 'kind=custom&from=2020-01-01&to=2026-12-01', 'kind=month&offset=1', 'kind=month&offset=x', 'kind=month&offset=-9999', 'kind=custom&from=2026-02-30&to=2026-03-01']) {
    assert.equal(ask(bad).problem, 'period', bad);
  }
  assert.equal(ask('kind=term&term=1', '2026-07-20').problem, undefined);
  assert.ok(CARD_PROBLEMS.period && CARD_PROBLEMS.not_found && CARD_PROBLEMS.class && CARD_PROBLEMS.many && CARD_PROBLEMS.busy);
  assert.equal(CARD_LIMITS.classStudents, 80);
});

await check('the screen\'s period becomes the query the route reads, and its arrows stay inside what the route allows', () => {
  assert.deepEqual([...REPORT_KINDS], ['year', 'term', 'month', 'week', 'custom']);
  assert.equal(periodQuery(DEFAULT_REPORT_PERIOD), 'kind=year');
  assert.equal(periodQuery({...DEFAULT_REPORT_PERIOD, kind: 'term', term: 2}), 'kind=term&term=2');
  assert.equal(periodQuery({...DEFAULT_REPORT_PERIOD, kind: 'term', term: 0}), 'kind=term', 'no term chosen: the server takes the current one');
  assert.equal(periodQuery({...DEFAULT_REPORT_PERIOD, kind: 'month', offset: -2}), 'kind=month&offset=-2');
  assert.equal(periodQuery({...DEFAULT_REPORT_PERIOD, kind: 'week', offset: 0}), 'kind=week');
  assert.equal(periodQuery({...DEFAULT_REPORT_PERIOD, kind: 'custom', from: '2026-12-01', to: '2026-12-10'}), 'kind=custom&from=2026-12-01&to=2026-12-10');
  assert.equal(periodReady({...DEFAULT_REPORT_PERIOD, kind: 'custom'}), false, 'two dates are needed');
  assert.equal(periodReady({...DEFAULT_REPORT_PERIOD, kind: 'custom', from: '2026-12-10', to: '2026-12-01'}), false, 'in order');
  assert.equal(periodReady({...DEFAULT_REPORT_PERIOD, kind: 'custom', from: '2026-12-01', to: '2026-12-10'}), true);
  assert.equal(periodReady(DEFAULT_REPORT_PERIOD), true);
  const month = {...DEFAULT_REPORT_PERIOD, kind: 'month'};
  assert.equal(stepPeriod(month, 1).offset, 0, 'never past the present month');
  assert.equal(stepPeriod(stepPeriod(month, -1), -1).offset, -2);
  assert.equal(stepPeriod({...month, offset: -24}, -1).offset, -24, 'and not more than two years back');
  assert.equal(stepPeriod(DEFAULT_REPORT_PERIOD, -1), DEFAULT_REPORT_PERIOD, 'a year has no arrows');
  // what the screen asks, the route accepts
  for (const state of [DEFAULT_REPORT_PERIOD, {...DEFAULT_REPORT_PERIOD, kind: 'term', term: 2}, {...month, offset: -3}, {...DEFAULT_REPORT_PERIOD, kind: 'week', offset: -5}, {...DEFAULT_REPORT_PERIOD, kind: 'custom', from: '2026-12-01', to: '2026-12-10'}]) {
    assert.equal(ask(periodQuery(state)).problem, undefined, periodQuery(state));
  }
});

console.log(`Student report test passed: ${checks} checks (Hijri and clock, the numbers, the shares, the log, attendance with excuses and leave, the summary rules, a parent's copy without staff's free text, limits).`);
