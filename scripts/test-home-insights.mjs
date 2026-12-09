import assert from 'node:assert/strict';
import {
  isSchoolDay, addDays, riyadhClock, minutesOf, classesOf, dayTotals, recentDays, classBoard, recordingStreak,
  currentAbsenceRuns, needsAction, staleCases, buildAlerts, dayGoals, absenceMove, greeting, dayLine, presentShare, dayView, topSeverity,
} from '../lib/home-insights.ts';

// Wed 2026-12-09 is "today". Fri 11 and Sat 12 are the weekend, Sun 6 .. Thu 10 are school days.
const TODAY = '2026-12-09';
assert.equal(isSchoolDay('2026-12-09'), true);
assert.equal(isSchoolDay('2026-12-11'), false, 'Friday');
assert.equal(isSchoolDay('2026-12-12'), false, 'Saturday');
assert.equal(isSchoolDay('2026-02-30'), false, 'not a day');
assert.equal(isSchoolDay('hello'), false);
assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(addDays('2026-03-01', -1), '2026-02-28');

// Riyadh is UTC+3: 21:30 UTC on the 9th is 00:30 on the 10th there.
assert.deepEqual(riyadhClock(new Date('2026-12-09T21:30:00Z')), {day: '2026-12-10', minutes: 30});
assert.deepEqual(riyadhClock(new Date('2026-12-09T04:15:00Z')), {day: '2026-12-09', minutes: 7 * 60 + 15});
assert.equal(minutesOf('07:15', 0), 435);
assert.equal(minutesOf('7:05', 0), 425);
assert.equal(minutesOf('25:00', 99), 99);
assert.equal(minutesOf(undefined, 99), 99);

// Two grades, two classes each; one archived student must not count.
const students = [
  {id: 'a1', grade: 'الرابع', classroom: 'أ', active: 1}, {id: 'a2', grade: 'الرابع', classroom: 'أ', active: 1},
  {id: 'b1', grade: 'الرابع', classroom: 'ب', active: 1}, {id: 'b2', grade: 'الرابع', classroom: 'ب', active: 1},
  {id: 'c1', grade: 'الخامس', classroom: 'أ', active: 1}, {id: 'c2', grade: 'الخامس', classroom: 'أ', active: 1},
  {id: 'x1', grade: 'السادس', classroom: 'أ', active: 0},
];
const classes = classesOf(students);
assert.deepEqual(classes.map((c) => `${c.grade}/${c.classroom}/${c.students}`), ['الرابع/أ/2', 'الرابع/ب/2', 'الخامس/أ/2'], 'school order, archived class not listed');

const rounds = [];
const records = [];
let counter = 0;
function round(date, grade, classroom, statuses, completed = 1) {
  const id = JSON.stringify([date, grade, classroom]);
  rounds.push({id, date, grade, classroom, completed});
  const ids = students.filter((s) => s.active && s.grade === grade && s.classroom === classroom).map((s) => s.id);
  ids.forEach((studentId, i) => records.push({studentId, roundId: id, date, status: statuses[i], n: counter++}));
}
// Thu 10 is in the future of "today" for this block; Sun 6, Mon 7, Tue 8 and Wed 9 are the days.
// Sun 6: everything recorded, a2 absent, b1 late.
round('2026-12-06', 'الرابع', 'أ', ['present', 'absent']); round('2026-12-06', 'الرابع', 'ب', ['late', 'present']); round('2026-12-06', 'الخامس', 'أ', ['present', 'present']);
// Mon 7: everything recorded, a2 absent again, c1 absent.
round('2026-12-07', 'الرابع', 'أ', ['present', 'absent']); round('2026-12-07', 'الرابع', 'ب', ['present', 'present']); round('2026-12-07', 'الخامس', 'أ', ['absent', 'present']);
// Tue 8: Fifth A is missing (not recorded), a2 absent a third time.
round('2026-12-08', 'الرابع', 'أ', ['present', 'absent']); round('2026-12-08', 'الرابع', 'ب', ['present', 'present']);
// Wed 9 (today): only Fourth A recorded and approved; Fourth B has a draft round (not completed) that must not count.
round('2026-12-09', 'الرابع', 'أ', ['present', 'absent']); round('2026-12-09', 'الرابع', 'ب', ['absent', 'absent'], 0);

const t6 = dayTotals(records, rounds, '2026-12-06');
assert.deepEqual([t6.present, t6.late, t6.absent, t6.recorded, t6.classes], [4, 1, 1, 6, 3]);
assert.equal(t6.attendanceRate, 83.3);
assert.equal(t6.absenceRate, 16.7);
const t9 = dayTotals(records, rounds, '2026-12-09');
assert.deepEqual([t9.present, t9.late, t9.absent, t9.recorded, t9.classes], [1, 0, 1, 2, 1], 'the draft round of Fourth B is not counted');
const none = dayTotals(records, rounds, '2026-12-10');
assert.deepEqual([none.recorded, none.attendanceRate, none.absenceRate], [0, null, null], 'a day with nothing is a dash, never 0');

const days = recentDays(records, rounds, TODAY, 7);
assert.deepEqual(days.map((d) => d.date), ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']);
assert.deepEqual(days.map((d) => d.recorded), [6, 6, 4, 2]);
assert.equal(recentDays(records, rounds, TODAY, 2).length, 2, 'the newest two');
assert.deepEqual(recentDays(records, rounds, '2026-12-07', 7).map((d) => d.date), ['2026-12-06', '2026-12-07'], 'nothing after "today"');
// A recorded Friday is ignored: it is not a school day.
round('2026-12-04', 'الرابع', 'أ', ['present', 'present']);
assert.ok(!recentDays(records, rounds, TODAY, 9).some((d) => d.date === '2026-12-04'));

const board = classBoard(students, records, rounds, TODAY);
assert.deepEqual(board.map((c) => [c.classroom, c.recorded, c.present, c.absent]), [['أ', true, 1, 1], ['ب', false, 0, 0], ['أ', false, 0, 0]], 'only the finished round of Fourth A');
const boardTue = classBoard(students, records, rounds, '2026-12-08');
assert.deepEqual(boardTue.map((c) => c.recorded), [true, true, false]);

// Streak: today is incomplete (not held against the agent); Tue is incomplete (breaks).
assert.equal(recordingStreak(students, rounds, TODAY), 0, 'Tuesday is missing a class, so the run before today is 0');
// Fill Tuesday's missing class: Mon, Tue, Sun complete, Wed in progress => 3; then Thursday before Sunday... the Thursday before is nobody-recorded (holiday) so skipped.
round('2026-12-08', 'الخامس', 'أ', ['present', 'present']);
assert.equal(recordingStreak(students, rounds, TODAY), 3);
// Finish today: 4.
// The draft of Fourth B is replaced by its finished round: one record per student per day, so the draft's marks go.
for (let i = records.length - 1; i >= 0; i--) if (records[i].roundId === JSON.stringify(['2026-12-09', 'الرابع', 'ب'])) records.splice(i, 1);
round('2026-12-09', 'الرابع', 'ب', ['present', 'present']);
rounds.splice(rounds.findIndex((r) => r.id === JSON.stringify(['2026-12-09', 'الرابع', 'ب']) && !r.completed), 1);
round('2026-12-09', 'الخامس', 'أ', ['present', 'present']);
assert.equal(recordingStreak(students, rounds, TODAY), 4);
assert.equal(recordingStreak([], rounds, TODAY), 0, 'no classes, no run');
// A day with some but not all classes recorded breaks the run even far back.
round('2026-12-03', 'الرابع', 'أ', ['present', 'present']); // Thursday 3 Dec: only one class
assert.equal(recordingStreak(students, rounds, TODAY), 4, 'the run stops at the incomplete Thursday');

// Absence runs: a2 was absent Sun, Mon, Tue and Wed (4 recorded days in a row); c1 once.
const runs = currentAbsenceRuns(students, records, rounds, TODAY);
assert.deepEqual(runs.map((r) => [r.studentId, r.run, r.since]), [['a2', 4, '2026-12-06']]);
assert.equal(runs[0].last, '2026-12-09');
assert.equal(currentAbsenceRuns(students, records, rounds, TODAY, 5).length, 0);
assert.deepEqual(currentAbsenceRuns(students, records, rounds, TODAY, 1).map((r) => r.studentId), ['a2'], 'c1 was absent on Monday but present since, so he has no run');
// Present on a recorded day ends the run; a student missing from a recorded day (not marked) does not end it.
const r2 = currentAbsenceRuns(students, records.filter((r) => !(r.studentId === 'a2' && r.date === '2026-12-08')), rounds, TODAY);
assert.deepEqual(r2.map((r) => [r.studentId, r.run]), [['a2', 3]], 'a day without a mark for the student is skipped, not a present day');
const r3 = currentAbsenceRuns(students, records.map((r) => (r.studentId === 'a2' && r.date === '2026-12-08' ? {...r, status: 'present'} : r)), rounds, TODAY);
assert.deepEqual(r3.map((r) => r.studentId), [], 'present on Tuesday ends the run: only Wednesday is left');
// Archived students are never in a run.
assert.equal(currentAbsenceRuns([{...students[1], active: 0}], records, rounds, TODAY).length, 0);

// A run needs action until contact starts or the follow-up is done.
assert.equal(needsAction(runs[0], []), true);
assert.equal(needsAction(runs[0], [{studentId: 'a2', status: 'open', contactStatus: 'none'}]), true);
assert.equal(needsAction(runs[0], [{studentId: 'a2', status: 'open', contactStatus: 'sent'}]), false);
assert.equal(needsAction(runs[0], [{studentId: 'a2', status: 'done', contactStatus: 'none'}]), false);
assert.equal(needsAction(runs[0], [{studentId: 'zz', status: 'open', contactStatus: 'none'}]), true, 'another student is not him');

// Old open cases: more than 3 days before today in Riyadh time.
const cases = [
  {occurredAt: '2026-12-05T09:00:00Z', followStatus: 'open'},            // 4 days: stale
  {occurredAt: '2026-12-06T09:00:00Z', followStatus: 'open'},            // exactly 3 days: stale (<= limit)
  {occurredAt: '2026-12-07T09:00:00Z', followStatus: 'open'},            // 2 days: not yet
  {occurredAt: '2026-12-01T09:00:00Z', followStatus: 'closed'},          // closed
  {occurredAt: '2026-12-01T09:00:00Z', followStatus: 'open', deletedAt: '2026-12-02T09:00:00Z'}, // deleted
];
assert.equal(staleCases(cases, TODAY), 2);
assert.equal(staleCases(cases, TODAY, 5), 0, 'the same cases with a wider window');
// 21:30 UTC on the 5th is already the 6th in Riyadh.
assert.equal(staleCases([{occurredAt: '2026-12-05T21:30:00Z', followStatus: 'open'}], '2026-12-09', 3), 1);

// Alerts. At 08:00 (school starts 07:15) two classes are missing => urgent after 08:45? 08:00 is 45 minutes in => attention.
const boardNow = classBoard(students, records, rounds.filter((r) => r.date !== '2026-12-09' || r.grade === 'الرابع' && r.classroom === 'أ'), TODAY);
const base = {day: TODAY, minutes: 8 * 60, schoolStart: 435, board: boardNow, actionRuns: [], staleOpenCases: 0, leavePending: 0, messages: 0, visitors: 0};
const first = buildAlerts(base);
assert.equal(first.length, 1);
assert.equal(first[0].id, 'classes-missing');
assert.equal(first[0].severity, 'attention');
assert.equal(first[0].count, 2);
assert.match(first[0].detail.ar, /الرابع \/ ب، الخامس \/ أ/);
assert.equal(first[0].title.en, '2 classes waiting for attendance');
assert.equal(buildAlerts({...base, minutes: 7 * 60})[0].severity, 'info', 'before school starts it is only a note');
assert.equal(buildAlerts({...base, minutes: 9 * 60})[0].severity, 'urgent', 'an hour and a half after the start it is urgent');
assert.equal(buildAlerts({...base, minutes: 435 + 89})[0].severity, 'attention');
assert.equal(buildAlerts({...base, minutes: 435 + 90})[0].severity, 'urgent');
// A weekend has no class alerts.
const fri = buildAlerts({...base, day: '2026-12-11'});
assert.deepEqual(fri.map((a) => a.id), ['all-good']);
assert.equal(fri[0].title.ar, 'عطلة نهاية الأسبوع');
// Order: urgent first, then attention in working order (long absences, requests, cases), then info.
const busy = buildAlerts({...base, minutes: 9 * 60, actionRuns: runs, leavePending: 3, staleOpenCases: 1, messages: 5, visitors: 1});
assert.deepEqual(busy.map((a) => a.id), ['classes-missing', 'absence-runs', 'leave', 'stale-cases', 'messages', 'visitors']);
assert.deepEqual(busy.map((a) => a.severity), ['urgent', 'attention', 'attention', 'attention', 'info', 'info']);
assert.equal(busy[1].severity, 'attention', 'a 4-day run is attention; 5 or more is urgent');
assert.equal(buildAlerts({...base, actionRuns: [{studentId: 'q', run: 5, since: '', last: ''}]}).find((a) => a.id === 'absence-runs').severity, 'urgent');
assert.equal(busy.find((a) => a.id === 'leave').title.ar, '3 طلبات استئذان بانتظار ردك');
assert.equal(buildAlerts({...base, leavePending: 1}).find((a) => a.id === 'leave').title.ar, '1 طلب استئذان بانتظار ردك');
// Pages exist in the menu.
assert.deepEqual([...new Set(busy.map((a) => a.page))].sort(), ['attendance', 'follow', 'leave-requests', 'messages', 'repeated-absence', 'visitors']);
// All recorded and nothing waiting => the positive note.
const calm = buildAlerts({...base, board: boardNow.map((c) => ({...c, recorded: true}))});
assert.deepEqual(calm.map((a) => [a.id, a.severity]), [['all-good', 'good']]);
// A text for every language on every alert.
for (const a of [...busy, ...calm, ...fri]) for (const k of ['title', 'detail', 'action']) { assert.ok(a[k].ar && a[k].en, `${a.id}.${k}`); }

// Goals: classes count by share, the others are done or not.
const g1 = dayGoals({day: TODAY, board: boardNow, leavePending: 0, actionRuns: 0, staleOpenCases: 0});
assert.deepEqual(g1.goals.map((g) => [g.id, g.done]), [['classes', false], ['leave', true], ['absence', true], ['cases', true]]);
assert.equal(g1.percent, Math.round(((1 / 3 + 1 + 1 + 1) / 4) * 100), '1 of 3 classes counts a third of the first goal');
assert.equal(g1.goals[0].progress.ar, '1 من 3');
const g2 = dayGoals({day: TODAY, board: boardNow.map((c) => ({...c, recorded: true})), leavePending: 0, actionRuns: 0, staleOpenCases: 0});
assert.equal(g2.percent, 100);
const g3 = dayGoals({day: TODAY, board: boardNow.map((c) => ({...c, recorded: true})), leavePending: 2, actionRuns: 1, staleOpenCases: 0});
assert.equal(g3.percent, 50);
const gw = dayGoals({day: '2026-12-11', board: boardNow, leavePending: 0, actionRuns: 0, staleOpenCases: 0});
assert.ok(!gw.goals.some((g) => g.id === 'classes'), 'no class goal at the weekend');
assert.equal(gw.percent, 100);
const gn = dayGoals({day: TODAY, board: [], leavePending: 0, actionRuns: 0, staleOpenCases: 0});
assert.ok(!gn.goals.some((g) => g.id === 'classes'), 'no classes, no class goal');

// Absence move: lower is better; a tenth of a point is steady.
assert.deepEqual(absenceMove([]), {points: null, direction: 'unknown'});
assert.deepEqual(absenceMove([days[0]]), {points: null, direction: 'unknown'});
assert.deepEqual(absenceMove(days.slice(0, 2)), {points: 16.6, direction: 'worse'}, 'Sunday 1 of 6 absent (16.7), Monday 2 of 6 (33.3)');
assert.deepEqual(absenceMove([days[1], days[0]]), {points: -16.6, direction: 'better'}, 'the same two days the other way round');
const worse = absenceMove([{absenceRate: 5}, {absenceRate: 8.2}]);
assert.deepEqual(worse, {points: 3.2, direction: 'worse'});
assert.deepEqual(absenceMove([{absenceRate: 8}, {absenceRate: 5.5}]), {points: -2.5, direction: 'better'});
assert.deepEqual(absenceMove([{absenceRate: 8}, {absenceRate: 8.1}]), {points: 0.1, direction: 'steady'});
assert.deepEqual(absenceMove([{absenceRate: null}, {absenceRate: 8}]), {points: null, direction: 'unknown'});

// Greeting and the sentence at the top.
assert.equal(greeting(7 * 60, 'عايض عوض سعيد', 'ar'), 'صباح الخير، عايض');
assert.equal(greeting(12 * 60, 'عايض عوض سعيد', 'ar'), 'مساء الخير، عايض');
assert.equal(greeting(11 * 60 + 59, 'Ayed Awad', 'en'), 'Good morning, Ayed');
assert.equal(greeting(9 * 60, '   ', 'ar'), 'صباح الخير');
assert.equal(dayLine({day: TODAY, board: boardNow, alerts: first}, 'ar'), '1 أمر تحتاج انتباهك، وتم حصر 1 من 3 فصلًا.');
assert.equal(dayLine({day: TODAY, board: boardNow, alerts: first}, 'en'), '1 thing needs your attention, and 1 of 3 classes are recorded.');
assert.equal(dayLine({day: TODAY, board: boardNow.map((c) => ({...c, recorded: true})), alerts: calm}, 'ar'), 'تم حصر جميع الفصول ولا شيء ينتظرك. عمل رائع.');
assert.equal(dayLine({day: '2026-12-11', board: boardNow, alerts: fri}, 'en'), 'It is the weekend. Enjoy the time off.');
assert.equal(dayLine({day: TODAY, board: [], alerts: calm}, 'ar'), 'أضف الطلاب لتبدأ متابعة الحضور.');
assert.equal(dayLine({day: TODAY, board: boardNow, alerts: []}, 'ar'), 'تم حصر 1 من 3 فصلًا حتى الآن.');

// dayView gathers the same numbers for the home page and the landing strip: the two read one object, so they cannot disagree.
const view = dayView({students, attendance: records, rounds, follows: [], cases, day: TODAY, minutes: 9 * 60, schoolStart: 435, leave: 3, messages: 0, visitors: 0});
assert.deepEqual([view.recorded, view.enrolled, view.board.length], [3, 6, 3]);
assert.deepEqual([view.today.recorded, view.today.absent, view.today.classes], [6, 1, 3]);
assert.equal(view.days.length, 5, 'Thursday 3rd, then Sunday to Wednesday; the recorded Friday is not a school day');
assert.deepEqual(view.runs.map((r) => [r.studentId, r.run]), [['a2', 4]]);
assert.equal(view.stale, 2);
assert.equal(view.streak, 4);
assert.deepEqual(view.alerts.map((a) => a.id), ['absence-runs', 'leave', 'stale-cases']);
assert.equal(view.goals.percent, 25, 'only the classes goal is done');
assert.deepEqual(view.move, {points: 0, direction: 'steady'});
const quiet = dayView({students, attendance: records, rounds, follows: [{studentId: 'a2', status: 'open', contactStatus: 'sent'}], cases: [], day: TODAY, minutes: 9 * 60, schoolStart: 435, leave: 0, messages: 0, visitors: 0});
assert.deepEqual(quiet.alerts.map((a) => a.id), ['all-good'], 'contact has started, nothing waits');
assert.equal(quiet.goals.percent, 100);

// The bell takes the most serious level of what waits; an empty list is "good".
assert.equal(topSeverity([]), 'good');
assert.equal(topSeverity(['info', 'attention']), 'attention');
assert.equal(topSeverity(['info', 'urgent', 'attention']), 'urgent');
assert.equal(topSeverity(['good', 'info']), 'info');
assert.equal(topSeverity(view.alerts.map((a) => a.severity)), 'attention');

// The share present in a class (the meter on the attendance page): late students are present, an empty class has no share.
assert.equal(presentShare(18, 1), 94.4);
assert.equal(presentShare(18, 0), 100);
assert.equal(presentShare(18, 18), 0);
assert.equal(presentShare(3, 1), 66.7);
assert.equal(presentShare(0, 0), null);

console.log('Home insights test passed: 114 checks (school days and Riyadh time, class board, daily totals and trend, recording streak, current absence runs, alerts and their order, daily goals, the move since yesterday, greeting).');
