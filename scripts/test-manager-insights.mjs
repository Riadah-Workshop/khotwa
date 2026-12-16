// What the school manager reads beside the counts (lib/manager-insights.ts, lib/manager-insights-queries.ts, app/api/manager/overview, docs/MANAGER-INSIGHTS.md):
//   1. The rules: months against the month before, a running month against the same days, the tasks as done-out-of-total with a change
//   2. The route, through the real gateway on a real database: the months and tasks come with the plain figures, a manager reads only his own school
// The clock is a Monday morning in Riyadh (2026-12-07), so the running month is December and does not depend on when the test runs.
import './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {buildMonthly, buildTasks, changeText, monthsEnding, percentChange, percentOf, previousPeriod, taskRow, TASK_LABELS, TASK_ORDER} from '../lib/manager-insights.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('months run in order and end with the month of the day given, across a year', () => {
  assert.deepEqual(monthsEnding('2026-12-15', 3), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(monthsEnding('2026-02-10', 4), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(monthsEnding('2026-12-15', 1), ['2026-12']);
  assert.deepEqual(monthsEnding('nonsense', 3), []);
  assert.deepEqual(monthsEnding('2026-12-15', 0), []);
  assert.equal(monthsEnding('2026-12-15', 500).length, 24, 'never more than two years');
});

await check('a change is a whole percent of the month before, and nothing is made up when that month had none', () => {
  assert.equal(percentChange(12, 10), 20);
  assert.equal(percentChange(5, 10), -50);
  assert.equal(percentChange(10, 10), 0);
  assert.equal(percentChange(0, 5), -100);
  assert.equal(percentChange(0, 0), 0, 'nothing then and nothing now is no change');
  assert.equal(percentChange(3, 0), null, 'a percent of zero means nothing');
  assert.equal(percentChange(Number.NaN, 5), null);
  assert.equal(percentOf(1, 3), 33);
  assert.equal(percentOf(2, 3), 67);
  assert.equal(percentOf(0, 0), null);
  assert.equal(percentOf(5, 0), null);
});

await check('the months of the school: each against the month before, the rates in points, the running month against the same days', () => {
  const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
  const cases = {'2026-09': 10, '2026-10': 5, '2026-11': 6, '2026-12': 3};
  const attendance = {'2026-10': {present: 90, late: 5, absent: 5}, '2026-11': {present: 80, late: 10, absent: 10}};
  const rows = buildMonthly(months, cases, attendance, '2026-12-07', 2);
  assert.deepEqual(rows.map((r) => r.month), ['2026-10', '2026-11', '2026-12'], 'the first month is only the base');
  const [oct, nov, dec] = rows;
  assert.deepEqual([oct.cases, oct.casesChange, oct.attendance, oct.attendanceRate, oct.absenceRate, oct.lateRate, oct.attendancePoints, oct.inProgress], [5, -50, 100, 95, 5, 5, null, false]);
  assert.deepEqual([nov.cases, nov.casesChange, nov.attendanceRate, nov.attendancePoints, nov.absenceRate, nov.absencePoints], [6, 20, 90, -5, 10, 5]);
  assert.deepEqual([dec.cases, dec.casesChange, dec.inProgress, dec.daysIn, dec.attendance, dec.attendanceRate, dec.attendancePoints], [3, 50, true, 7, 0, null, null], 'December has run 7 days: 3 cases against the 2 November had by the 7th');
  assert.equal(buildMonthly(months, cases, attendance, '2026-12-07', null)[2].casesChange, -50, 'without the same-days count it is compared with the whole month before');
  assert.equal(buildMonthly(months, cases, attendance, '2027-01-03', 2)[2].inProgress, false, 'a month that is over is compared with the whole month before');
  assert.equal(buildMonthly(months, cases, attendance, '2027-01-03', 2)[2].casesChange, -50);
  assert.deepEqual(buildMonthly(['2026-12'], {}, {}, '2026-12-07', null), [], 'one month alone has nothing to compare with');
  assert.deepEqual(buildMonthly(['2026-11', 'bad', '2026-12'], {'2026-11': 1, '2026-12': 2}, {}, '2026-12-07', null).map((r) => r.month), ['2026-12']);
  assert.equal(buildMonthly(['2026-10', '2026-11'], {'2026-10': 0, '2026-11': 4}, {}, '2026-12-07', null)[0].casesChange, null, 'four cases after none: no percent');
});

await check('the period before is the same length and ends the day before', () => {
  assert.deepEqual(previousPeriod('2026-11-08', '2026-12-07'), {from: '2026-10-09', to: '2026-11-07'});
  assert.deepEqual(previousPeriod('2026-12-07', '2026-12-07'), {from: '2026-12-06', to: '2026-12-06'});
  assert.deepEqual(previousPeriod('2026-12-01', '2026-12-07'), {from: '2026-11-24', to: '2026-11-30'});
  assert.deepEqual(previousPeriod('2027-01-01', '2027-01-10'), {from: '2026-12-22', to: '2026-12-31'}, 'across a year');
});

await check('a task is done out of total with a percentage, the change in volume and the change of the rate in points', () => {
  const row = taskRow({key: 'leave', total: 10, done: 8}, {key: 'leave', total: 5, done: 2});
  assert.deepEqual([row.total, row.done, row.rate, row.previousTotal, row.previousRate, row.change, row.ratePoints], [10, 8, 80, 5, 40, 100, 40]);
  const noBefore = taskRow({key: 'leave', total: 4, done: 1}, {key: 'leave', total: 0, done: 0});
  assert.deepEqual([noBefore.rate, noBefore.previousRate, noBefore.change, noBefore.ratePoints], [25, null, null, null], 'a period with nothing has no rate and no percent to compare with');
  const plain = taskRow({key: 'cases', total: 7, done: null}, {key: 'cases', total: 14, done: null});
  assert.deepEqual([plain.done, plain.rate, plain.change, plain.ratePoints], [null, null, -50, null], 'the cases recorded have a count and no «done»');
  const first = taskRow({key: 'tasks', total: 3, done: 3}, null);
  assert.deepEqual([first.previousTotal, first.change, first.rate], [0, null, 100]);
});

await check('the tasks keep the screen’s order, leave out one that could not be asked, and every task has words in both languages', () => {
  const rows = buildTasks(
    [{key: 'complaints', total: 2, done: 1}, {key: 'cases', total: 9, done: null}, {key: 'leave', total: 4, done: 4}],
    [{key: 'cases', total: 3, done: null}],
  );
  assert.deepEqual(rows.map((r) => r.key), ['cases', 'leave', 'complaints']);
  assert.equal(rows[0].change, 200);
  assert.equal(rows[1].change, null, 'no figures for the period before: nothing to compare with');
  assert.equal(new Set(TASK_ORDER).size, TASK_ORDER.length);
  for (const key of TASK_ORDER) {
    assert.ok(TASK_LABELS[key].ar && TASK_LABELS[key].en, key);
    if (key !== 'cases') assert.ok(TASK_LABELS[key].doneAr && TASK_LABELS[key].doneEn, `${key} says what «done» means`);
  }
});

await check('a change is shown with an arrow so colour is never the only sign', () => {
  assert.equal(changeText(12), '▲ 12%');
  assert.equal(changeText(-5), '▼ 5%');
  assert.equal(changeText(0), '= 0%');
  assert.equal(changeText(null), '—');
  assert.equal(changeText(-3, ' pts'), '▼ 3 pts');
});

// ---- 2. The route ---------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, DB, seeded, schoolByKey, tenancy} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const overview = async (who, query = '?from=2026-11-08&to=2026-12-07') => {
    const response = await serve(sessions.manager[who], `/api/manager/overview${query}`);
    const text = await response.text();
    return {status: response.status, json: JSON.parse(text), text};
  };
  const inSchool = (school, work) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, async () => work(tenancy.getTenantDb()));
  const addCase = (school, id, occurredAt, followStatus = 'none') => inSchool(school, (db) => db.prepare(
    "INSERT INTO cases (id,student_id,type,occurred_at,details,action,extra,actor,actor_id,follow_status,created_at,outcome,revision,updated_at,updated_by,deleted_at,deleted_by) VALUES(?,?,'التأخر الصباحي',?,'','x','{}','t','t',?,?,'',1,'','','','')",
  ).bind(id, seeded[school.id].students.id, occurredAt, followStatus, occurredAt).run());
  let leaveDay = 8; // one request per child per day
  const addLeave = (school, id, createdAt, status) => DB.prepare(
    "INSERT INTO khotwa_leave_requests(id,school_id,student_id,student_name,parent_phone,leave_date,reason,status,created_at) VALUES(?,?,?,'اسم','0555550000',?,'سبب',?,?)",
  ).bind(id, school.id, seeded[school.id].students.id, `2026-12-${String(leaveDay++).padStart(2, '0')}`, status, createdAt).run();
  const task = (json, key) => json.studentAffairs.tasks.find((t) => t.key === key);

  let before;
  await check('the overview keeps its plain figures and adds six months and the Student Affairs tasks', async () => {
    before = await overview('a');
    assert.equal(before.status, 200, before.text);
    for (const key of ['schoolName', 'students', 'openFollowups', 'grades', 'attendance', 'categories', 'trend']) assert.ok(key in before.json, `${key} is still there`);
    assert.deepEqual(before.json.monthly.map((m) => m.month), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    const december = before.json.monthly[5];
    assert.deepEqual([december.inProgress, december.daysIn], [true, 7], 'the running month, seven days in');
    assert.ok(!before.json.monthly.slice(0, 5).some((m) => m.inProgress));
    assert.deepEqual(before.json.studentAffairs.period, {from: '2026-11-08', to: '2026-12-07'});
    assert.deepEqual(before.json.studentAffairs.previous, {from: '2026-10-09', to: '2026-11-07'});
    assert.deepEqual(before.json.studentAffairs.tasks.map((t) => t.key), TASK_ORDER, 'every task is asked, in the screen’s order');
  });

  await check('cases of a month show in that month, and the running month is held against the same days of the month before', async () => {
    const was = (key) => before.json.monthly.find((m) => m.month === key).cases;
    for (const [id, at] of [['mi-1', '2026-11-03T05:00:00.000Z'], ['mi-2', '2026-11-04T05:00:00.000Z'], ['mi-3', '2026-11-20T05:00:00.000Z'], ['mi-4', '2026-12-03T05:00:00.000Z']]) await addCase(A, id, at, id === 'mi-1' ? 'open' : 'none');
    const after = await overview('a');
    const november = after.json.monthly.find((m) => m.month === '2026-11');
    const december = after.json.monthly.find((m) => m.month === '2026-12');
    assert.equal(november.cases, was('2026-11') + 3);
    assert.equal(december.cases, was('2026-12') + 1);
    // Two of November's three new cases fall on the 3rd and 4th: by the 7th November had at least those two, so December is held against them.
    assert.ok(december.casesChange === null || Number.isInteger(december.casesChange));
    // The period is 8 Nov to 7 Dec: the cases of the 20th November and the 3rd December are in it, the two of the 3rd and 4th November are in the period before.
    assert.equal(task(after.json, 'cases').total, task(before.json, 'cases').total + 2);
    assert.equal(task(after.json, 'cases').previousTotal, task(before.json, 'cases').previousTotal + 2);
    assert.equal(task(after.json, 'cases').done, null, 'the cases recorded have no «done»');
    assert.equal(task(after.json, 'followups').total, task(before.json, 'followups').total, 'the case that needs a follow-up is in the period before');
    assert.equal(task(after.json, 'followups').previousTotal, task(before.json, 'followups').previousTotal + 1, 'only it counts as a follow-up');
    assert.equal(task(after.json, 'followups').previousRate === null || Number.isInteger(task(after.json, 'followups').previousRate), true);
  });

  await check('leave requests: answered ones are done, and the period before is counted apart', async () => {
    const was = task(before.json, 'leave');
    await addLeave(A, 'lv-1', '2026-11-10T05:00:00.000Z', 'approved');
    await addLeave(A, 'lv-2', '2026-11-11T05:00:00.000Z', 'declined');
    await addLeave(A, 'lv-3', '2026-11-12T05:00:00.000Z', 'pending');
    await addLeave(A, 'lv-4', '2026-10-20T05:00:00.000Z', 'approved');
    await addLeave(A, 'lv-5', '2026-10-21T05:00:00.000Z', 'pending');
    const now = task((await overview('a')).json, 'leave');
    assert.deepEqual([now.total, now.done], [was.total + 3, was.done + 2]);
    assert.equal(now.previousTotal, was.previousTotal + 2, 'the two of October belong to the period before');
    assert.equal(now.rate, Math.round((now.done / now.total) * 100));
    assert.ok(now.change === null || Number.isInteger(now.change));
  });

  await check('a manager reads only his own school’s work', async () => {
    const own = task((await overview('a')).json, 'leave').total;
    await addLeave(B, 'lv-b', '2026-11-15T05:00:00.000Z', 'approved');
    assert.equal(task((await overview('a')).json, 'leave').total, own, 'school B’s request is not school A’s');
    assert.equal(task((await overview('b')).json, 'leave').total >= 1, true);
  });

  await check('a bad period is refused and the other roles are as before', async () => {
    assert.equal((await serve(sessions.manager.a, '/api/manager/overview?from=2026-12-07&to=2026-11-08')).status, 400);
    assert.equal((await serve(sessions.deputy.a, '/api/manager/overview')).status, 403);
    assert.equal((await serve(sessions.manager.a, '/api/manager/overview', {method: 'POST', body: {}})).status >= 400, true, 'a manager only reads');
  });
} finally {
  await harness.close();
}

console.log(`Manager insights: ${checks} checks passed`);
