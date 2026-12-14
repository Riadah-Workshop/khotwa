// Leave requests ("Istithan") from the Parent Portal (lib/leave-requests.ts, app/api/parent/leave, app/api/leave, docs/LEAVE-REQUESTS.md).
//   1. The rules: dates (school days only), reasons, the parent's notice, what each side is shown
//   2. The routes, through the real gateway on a real database: a parent asks, cancels and sees the answer; Student Affairs answers; the
//      parent is notified; one school and one parent never see another's; the refusals; and what is deleted with a student or a school
// The clock is moved to a Monday morning in Riyadh (a school day inside school hours) so the answers do not depend on when the test runs.
import {setClock} from './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  LEAVE_LIMITS, LEAVE_PROBLEMS, STATUS_LABELS, addDays, cleanLeaveText, decisionNotice, isLeaveDecision, isLeaveStatus, isRealDay, leaveDateProblem, leaveReason, parentLeaveView, staffLeaveView,
} from '../lib/leave-requests.ts';
import {isSchoolDay} from '../lib/school-calendar.ts';
import {saudiDay} from '../lib/notifications.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

const TODAY = '2026-12-09'; // a Wednesday
await check('a leave date is a real school day, from today to thirty days ahead', () => {
  assert.equal(leaveDateProblem(TODAY, TODAY), null);
  assert.equal(leaveDateProblem('2026-12-10', TODAY), null);
  assert.equal(leaveDateProblem('2027-01-07', TODAY), null, 'the last school day inside thirty days (the thirtieth day itself is a Friday)');
  assert.equal(leaveDateProblem(addDays(TODAY, 30), TODAY), 'school_day');
  assert.equal(leaveDateProblem(addDays(TODAY, 31), TODAY), 'far');
  assert.equal(leaveDateProblem('2026-12-08', TODAY), 'past');
  for (const bad of ['2026-02-30', '2026-13-01', '26-12-09', '2026/12/09', '', 'غدا', 20261209, null, undefined, {}]) assert.equal(leaveDateProblem(bad, TODAY), 'format', String(bad));
  assert.equal(isRealDay('2028-02-29'), true);
  assert.equal(isRealDay('2027-02-29'), false);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

await check('Friday, Saturday and a holiday are no days for a leave request; the next school day is', () => {
  assert.equal(leaveDateProblem('2026-12-11', TODAY), 'school_day', 'Friday');
  assert.equal(leaveDateProblem('2026-12-12', TODAY), 'school_day', 'Saturday');
  assert.equal(leaveDateProblem('2026-12-13', TODAY), null, 'Sunday is a school day');
  assert.equal(leaveDateProblem('2026-12-17', TODAY), null, 'Thursday is a school day');
  const holidays = [{name: 'إجازة اختبار', start: '2026-12-14', end: '2026-12-16'}];
  assert.equal(leaveDateProblem('2026-12-14', TODAY, holidays), 'school_day', 'first day of a holiday');
  assert.equal(leaveDateProblem('2026-12-15', TODAY, holidays), 'school_day', 'inside');
  assert.equal(leaveDateProblem('2026-12-16', TODAY, holidays), 'school_day', 'last day');
  assert.equal(leaveDateProblem('2026-12-17', TODAY, holidays), null, 'the day after');
  assert.equal(leaveDateProblem('2026-12-15', TODAY), null, 'without a list only the weekend counts');
  assert.equal(leaveDateProblem('2026-12-08', TODAY, holidays), 'past', 'a day gone is «past»');
  assert.equal(leaveDateProblem('2027-02-01', TODAY, holidays), 'far');
  assert.ok(LEAVE_PROBLEMS.school_day.includes('الجمعة والسبت') && LEAVE_PROBLEMS.out_of_hours.includes('الدوام المدرسي') && LEAVE_PROBLEMS.time_past.includes('مضى') && LEAVE_PROBLEMS.time.includes('10:30'), 'the refusals say what is wrong');
  assert.equal(LEAVE_PROBLEMS.closed, undefined, 'there is no send window any more: a request can be sent at any hour');
});

await check('a reason is plain text of three to five hundred characters', () => {
  assert.deepEqual(leaveReason('  موعد في المستشفى  '), {ok: true, text: 'موعد في المستشفى'});
  assert.equal(leaveReason('ab').ok, false);
  assert.equal(leaveReason('').ok, false);
  assert.equal(leaveReason(null).ok, false);
  assert.equal(leaveReason('س'.repeat(500)).ok, true);
  assert.equal(leaveReason('س'.repeat(501)).ok, false);
  assert.equal(leaveReason('   \n\n  ').ok, false);
  // control characters and direction marks are removed, line breaks stay, blank runs collapse
  assert.equal(leaveReason('سبب\u0000 أول‮\n\n\n\nسبب ثان').text, 'سبب أول\n\nسبب ثان');
  assert.equal(cleanLeaveText('x'.repeat(50), 10), 'x'.repeat(10));
});

await check('statuses and decisions are a closed list', () => {
  for (const status of ['pending', 'approved', 'declined', 'cancelled']) { assert.equal(isLeaveStatus(status), true); assert.ok(STATUS_LABELS[status].ar && STATUS_LABELS[status].en); }
  for (const bad of ['all', 'Pending', '', null, 1]) assert.equal(isLeaveStatus(bad), false);
  assert.equal(isLeaveDecision('approved'), true);
  assert.equal(isLeaveDecision('declined'), true);
  assert.equal(isLeaveDecision('pending'), false);
  assert.equal(isLeaveDecision('cancelled'), false);
});

await check('the parent is told the answer with the child, the date and the school’s note', () => {
  const yes = decisionNotice({decision: 'approved', studentName: 'أحمد خالد', date: '2026-12-10', note: 'الاستلام من البوابة'});
  assert.match(yes.title, /تمت الموافقة/);
  assert.match(yes.title, /أحمد خالد/);
  assert.match(yes.body, /2026-12-10/);
  assert.match(yes.body, /الاستلام من البوابة/);
  const no = decisionNotice({decision: 'declined', studentName: 'أحمد خالد', date: '2026-12-10'});
  assert.match(no.title, /لم تتم الموافقة/);
  assert.doesNotMatch(no.body, /ملاحظة/);
  assert.ok(yes.title.length <= 120 && yes.body.length <= 4000, 'fits the notification limits');
  // the time the child leaves is in the notice; a request made before the time existed has the date alone
  const timed = decisionNotice({decision: 'approved', studentName: 'أحمد خالد', date: '2026-12-10', time: '10:30'});
  assert.match(timed.body, /2026-12-10 الساعة 10:30/);
  assert.doesNotMatch(yes.body, /الساعة/);
  assert.match(decisionNotice({decision: 'declined', studentName: 'أحمد خالد', date: '2026-12-10', time: '10:30'}).body, /الساعة 10:30/);
});

await check('the parent and the school are each shown only what they need', () => {
  const row = {id: 'r1', school_id: 's', student_id: 'st', student_name: 'اسم', grade: 'الرابع', classroom: 'أ', parent_phone: '0501234567', leave_date: '2026-12-10', leave_time: '10:30', reason: 'سبب', status: 'approved',
    created_at: '2026-12-09T05:00:00.000Z', decided_at: '2026-12-09T06:00:00.000Z', decided_by: 'account-1', decided_by_name: 'الوكيل', decision_note: 'تم'};
  const parent = parentLeaveView({...row, school_name: 'مدرسة'});
  assert.equal(parent.note, 'تم');
  assert.equal(parent.schoolName, 'مدرسة');
  assert.equal(parent.time, '10:30');
  const text = JSON.stringify(parent);
  for (const secret of ['0501234567', 'account-1', 'الوكيل', 'parent_phone', 'decided_by']) assert.ok(!text.includes(secret), `the parent is not shown ${secret}`);
  const staff = staffLeaveView(row);
  assert.equal(staff.phone, '0501234567');
  assert.equal(staff.time, '10:30');
  assert.equal(parentLeaveView({...row, leave_time: undefined}).time, '', 'a row without a time shows an empty one');
  assert.equal(staff.decidedBy, 'الوكيل');
  assert.ok(!JSON.stringify(staff).includes('account-1'), 'the account id stays inside');
});

// ---- 2. The routes --------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, gate, DB, seeded, sharedChildren, phones, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const today = saudiDay();
  assert.equal(today, '2026-12-07', 'the clock is fixed on a Monday');
  // The n-th school day after today (today is 0) for a request that must succeed; a day gone or too far is a plain count of days.
  const schoolDay = (n) => { let found = today; for (let left = n; left > 0;) { found = addDays(found, 1); if (isSchoolDay(found)) left -= 1; } return found; };
  const day = (n) => (n < 0 || n > LEAVE_LIMITS.daysAhead ? addDays(today, n) : schoolDay(n));
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const parentGet = (who) => call(sessions.parent[who], '/api/parent/leave');
  const ask = (who, data, init) => call(sessions.parent[who], '/api/parent/leave', {method: 'POST', body: {op: 'create', time: '10:30', ...data}, ...init});
  const list = (cookie, status = 'pending') => call(cookie, `/api/leave?status=${status}`);
  const decide = (cookie, id, decision, note) => call(cookie, '/api/leave', {method: 'POST', body: {op: 'decide', id, decision, note}});
  const childA = seeded[A.id].students; // school a's own student; the parent with school a's phone is linked to him
  const childAB_A = sharedChildren[A.id], childAB_B = sharedChildren[B.id]; // the two children of the parent who has children in both schools
  const pending = async (school) => (await rows("SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE school_id=? AND status='pending'", school.id))[0].n;

  await check('only a signed-in parent reaches the parent’s route; every other role and a stranger are turned away', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/parent/leave')).allowed, false, `${who} GET`);
      assert.equal((await gate(cookie, '/api/parent/leave', {method: 'POST'})).allowed, false, `${who} POST`);
    }
    assert.equal((await gate(sessions.parent.a, '/api/parent/leave')).allowed, true);
    assert.equal((await gate(sessions.parent.a, '/api/parent/leave', {method: 'POST'})).allowed, true);
  });

  await check('a parent asks for a child to leave, and the request is stored whole', async () => {
    const answer = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(1), reason: '  موعد في المستشفى  '});
    assert.equal(answer.status, 200, answer.text);
    const row = await one('SELECT * FROM khotwa_leave_requests WHERE id=?', answer.json.id);
    assert.deepEqual(
      {school: row.school_id, student: row.student_id, name: row.student_name, grade: row.grade, classroom: row.classroom, phone: row.parent_phone, date: row.leave_date, time: row.leave_time, reason: row.reason, status: row.status, decidedAt: row.decided_at},
      {school: A.id, student: childA.id, name: childA.name, grade: childA.grade, classroom: childA.classroom, phone: phones.a, date: day(1), time: '10:30', reason: 'موعد في المستشفى', status: 'pending', decidedAt: ''},
    );
    assert.ok(Math.abs(Date.parse(row.created_at) - Date.now()) < 60_000);
  });

  await check('the same child cannot have two open requests for one day, but another day is fine', async () => {
    const again = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(1), reason: 'سبب آخر'});
    assert.equal(again.status, 409);
    assert.equal(again.json.problem, 'duplicate');
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: day(2), reason: 'سبب ليوم آخر'})).status, 200);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE student_id=?', childA.id))[0].n, 2);
  });

  await check('a request is refused when the date, the reason or the child is wrong, and nothing is stored', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n;
    const wrong = [
      ['yesterday', {date: day(-1)}, 'past'], ['too far', {date: day(31)}, 'far'], ['a Friday', {date: '2026-12-11'}, 'school_day'], ['a Saturday', {date: '2026-12-12'}, 'school_day'], ['no time', {time: undefined}, 'time'], ['time after school', {time: '14:00'}, 'out_of_hours'], ['bad date', {date: '2026-02-30'}, 'format'], ['no date', {date: undefined}, 'format'],
      ['short reason', {reason: 'ab'}, 'reason'], ['no reason', {reason: undefined}, 'reason'], ['long reason', {reason: 'س'.repeat(501)}, 'reason'],
      ['no child', {studentId: undefined}, 'child'], ['empty child', {studentId: ''}, 'child'], ['unknown child', {studentId: 'nobody'}, 'child'],
      ['no school', {schoolId: undefined}, 'child'], ['unknown school', {schoolId: 'ffffffffffff'}, 'child'],
      // a school the parent is not linked to, and a child of another family in her own school
      ['another school', {schoolId: B.id}, 'child'], ['someone else’s child', {studentId: childAB_A.id}, 'child'],
    ];
    for (const [label, change, problem] of wrong) {
      const answer = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(3), reason: 'سبب صحيح', ...change});
      assert.equal(answer.status, 400, `${label}: ${answer.text}`);
      assert.equal(answer.json.problem, problem, label);
    }
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n, before);
  });

  await check('a child who is no longer an active student cannot be asked for, and nor can one whose record carries another number', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`UPDATE ${table} SET active=0 WHERE id=?`).bind(childA.id).run();
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: day(5), reason: 'سبب صحيح'})).status, 400);
    await DB.prepare(`UPDATE ${table} SET active=1, phone='0500000000' WHERE id=?`).bind(childA.id).run();
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: day(5), reason: 'سبب صحيح'})).status, 400);
    await DB.prepare(`UPDATE ${table} SET phone=? WHERE id=?`).bind(childA.phone, childA.id).run();
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: day(5), reason: 'سبب صحيح'})).status, 200);
  });

  await check('a parent with children in two schools asks in each, and every request lands in the right school', async () => {
    const one1 = await ask('ab', {schoolId: A.id, studentId: childAB_A.id, date: day(1), reason: 'سفر عائلي'});
    const one2 = await ask('ab', {schoolId: B.id, studentId: childAB_B.id, date: day(1), reason: 'سفر عائلي'});
    assert.equal(one1.status, 200, one1.text);
    assert.equal(one2.status, 200, one2.text);
    assert.equal((await one('SELECT school_id FROM khotwa_leave_requests WHERE id=?', one1.json.id)).school_id, A.id);
    assert.equal((await one('SELECT school_id FROM khotwa_leave_requests WHERE id=?', one2.json.id)).school_id, B.id);
    // her child of school a cannot be sent as a child of school b
    assert.equal((await ask('ab', {schoolId: B.id, studentId: childAB_A.id, date: day(2), reason: 'سفر عائلي'})).status, 400);
  });

  await check('a parent sees her own requests only, with the school’s name and no one else’s details', async () => {
    const mine = await parentGet('a');
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.json.today, today);
    assert.equal(typeof mine.json.now, 'string');
    assert.equal(mine.json.daysAhead, LEAVE_LIMITS.daysAhead);
    // Her school's hours for a leave and the first day one can be asked for (Monday 10:00 in Riyadh, default hours 8:00 to 12:30: today); only the schools she is linked to.
    assert.deepEqual(mine.json.schools, {[A.id]: {start: '08:00', end: '12:30', earliest: today}});
    assert.ok(mine.json.requests.every((r) => typeof r.time === 'string'), 'every request carries its time');
    assert.ok(Array.isArray(mine.json.holidays) && mine.json.holidays.every((h) => h.name && h.start && h.end >= h.start && h.end >= today), 'only holidays still to come');
    assert.ok(mine.json.requests.length >= 2);
    assert.ok(mine.json.requests.every((r) => r.studentId === childA.id), 'only her child');
    const text = mine.text;
    for (const secret of [phones.ab, phones.a, 'decidedBy', 'parent_phone', childAB_A.id, childAB_B.id]) assert.ok(!text.includes(secret), `the answer holds ${secret}`);
    const both = await parentGet('ab');
    assert.deepEqual(both.json.requests.map((r) => r.studentId).sort(), [childAB_A.id, childAB_B.id].sort());
    assert.deepEqual(Object.keys(both.json.schools).sort(), [A.id, B.id].sort(), 'a parent with children in two schools gets both windows');
    assert.ok(both.json.requests.every((r) => r.schoolName && r.reason === 'سفر عائلي'));
    assert.deepEqual((await parentGet('b')).json.requests, [], 'a parent who asked for nothing sees nothing');
  });

  await check('the cross-site and wrong-format requests are refused', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n;
    const data = {schoolId: A.id, studentId: childA.id, date: day(6), reason: 'سبب صحيح'};
    assert.equal((await ask('a', data, {headers: {origin: 'https://evil.example'}})).status, 403);
    assert.equal((await ask('a', data, {headers: {'sec-fetch-site': 'cross-site'}})).status, 403);
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', headers: {'content-type': 'text/plain'}, body: undefined})).status, 403);
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'explode'}})).status, 400);
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: [1, 2]})).status, 400);
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'create', reason: 'س'.repeat(5000)}})).status, 413);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n, before);
  });

  await check('a parent can take back a request nobody has answered, once, and only her own', async () => {
    const made = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(7), reason: 'سبب سيُلغى'});
    assert.equal((await call(sessions.parent.ab, '/api/parent/leave', {method: 'POST', body: {op: 'cancel', id: made.json.id}})).status, 404, 'not hers');
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'cancel', id: made.json.id}})).status, 200);
    assert.equal((await one('SELECT status, decided_by FROM khotwa_leave_requests WHERE id=?', made.json.id)).status, 'cancelled');
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'cancel', id: made.json.id}})).status, 409, 'already closed');
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'cancel', id: 'nothing'}})).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'cancel'}})).status, 404);
    // the day is free again once the request is cancelled
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: day(7), reason: 'سبب جديد'})).status, 200);
  });

  await check('a parent may send twenty requests a day and no more', async () => {
    const phone = phones.b;
    const now = new Date().toISOString();
    for (let n = 0; n < LEAVE_LIMITS.perParentPerDay; n++) {
      await DB.prepare("INSERT INTO khotwa_leave_requests(id,school_id,student_id,student_name,parent_phone,leave_date,reason,status,created_at) VALUES(?,?,?,?,?,?,?,'cancelled',?)").bind(`limit-${n}`, B.id, `limit-student-${n}`, 'اسم', phone, day(1), 'سبب', now).run();
    }
    const answer = await ask('b', {schoolId: B.id, studentId: seeded[B.id].students.id, date: day(1), reason: 'سبب صحيح'});
    assert.equal(answer.status, 429, answer.text);
    assert.equal(answer.json.problem, 'limit');
    await DB.prepare("DELETE FROM khotwa_leave_requests WHERE id LIKE 'limit-%'").run();
    assert.equal((await ask('b', {schoolId: B.id, studentId: seeded[B.id].students.id, date: day(1), reason: 'سبب صحيح'})).status, 200);
  });

  // -- the school's side --------------------------------------------------------------------------------------------------------------

  await check('the school’s route is for Student Affairs and the administrator only', async () => {
    const cookies = {anonymous: '', manager: sessions.manager.a, parent: sessions.parent.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/leave')).allowed, false, `${who} GET`);
      assert.equal((await gate(cookie, '/api/leave', {method: 'POST'})).allowed, false, `${who} POST`);
    }
    for (const [who, cookie] of Object.entries({deputy: sessions.deputy.a, deputyDefault: sessions.deputy.default, admin: sessions.admin.default, adminInSchool: sessions.admin.a})) assert.equal((await gate(cookie, '/api/leave')).allowed, true, who);
  });

  await check('a school sees its own waiting requests, the soonest leave date first, and its count', async () => {
    const a = await list(sessions.deputy.a);
    assert.equal(a.status, 200, a.text);
    assert.ok(a.json.requests.length >= 4);
    assert.ok(a.json.requests.every((r) => r.status === 'pending'));
    const dates = a.json.requests.map((r) => r.date);
    assert.deepEqual(dates, [...dates].sort(), 'soonest first');
    const ids = new Set(a.json.requests.map((r) => r.studentId));
    assert.ok(ids.has(childA.id) && ids.has(childAB_A.id));
    assert.ok(!ids.has(childAB_B.id) && !ids.has(seeded[B.id].students.id), 'nothing of school b');
    assert.ok(a.json.requests.every((r) => r.phone && r.studentName && r.reason));
    assert.equal((await call(sessions.deputy.a, '/api/leave?count=1')).json.pending, a.json.counts.pending);
    assert.equal(a.json.counts.pending, await pending(A));
    const b = await list(sessions.deputy.b);
    assert.ok(b.json.requests.every((r) => r.studentId === childAB_B.id || r.studentId === seeded[B.id].students.id), 'school b sees school b only');
    assert.ok(!JSON.stringify(b.json).includes(childA.id));
    assert.equal((await list(sessions.deputy.a, 'nonsense')).status, 400);
    assert.equal((await list(sessions.deputy.a, 'all')).status, 200);
  });

  await check('a child who is no longer an active student drops out of the school’s list', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`UPDATE ${table} SET active=0 WHERE id=?`).bind(childAB_A.id).run();
    assert.ok(!(await list(sessions.deputy.a)).json.requests.some((r) => r.studentId === childAB_A.id));
    await DB.prepare(`UPDATE ${table} SET active=1 WHERE id=?`).bind(childAB_A.id).run();
    assert.ok((await list(sessions.deputy.a)).json.requests.some((r) => r.studentId === childAB_A.id));
  });

  await check('Student Affairs approves: the request is answered once, and the parent gets a notification', async () => {
    const target = (await list(sessions.deputy.a)).json.requests.find((r) => r.studentId === childA.id);
    const answer = await decide(sessions.deputy.a, target.id, 'approved', '  الاستلام من البوابة  ');
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.notified, true);
    const row = await one('SELECT * FROM khotwa_leave_requests WHERE id=?', target.id);
    assert.deepEqual({status: row.status, note: row.decision_note}, {status: 'approved', note: 'الاستلام من البوابة'});
    assert.ok(row.decided_by && row.decided_by_name && Math.abs(Date.parse(row.decided_at) - Date.now()) < 60_000);
    const notice = await one("SELECT n.*, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE n.student_id=? ORDER BY n.created_at DESC", childA.id);
    assert.deepEqual({kind: notice.kind, category: notice.category, school: notice.school_id, recipient: notice.recipient}, {kind: 'student', category: 'exit', school: A.id, recipient: `parent:${phones.a}`});
    assert.match(notice.title, /تمت الموافقة/);
    assert.match(notice.body, /الاستلام من البوابة/);
    const inbox = await call(sessions.parent.a, '/api/inbox');
    assert.ok(inbox.json.items.some((item) => item.id === notice.id), 'it is in the parent’s inbox');
    // the parent sees the answer and the note, not who gave it
    const seen = (await parentGet('a')).json.requests.find((r) => r.id === target.id);
    assert.deepEqual({status: seen.status, note: seen.note}, {status: 'approved', note: 'الاستلام من البوابة'});
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: target.date, reason: 'سبب ثان'})).status, 409, 'an approved day is taken');
  });

  await check('a request is answered once: a second answer and an answer to a cancelled request are refused', async () => {
    const target = (await list(sessions.deputy.a)).json.requests.find((r) => r.studentId === childA.id);
    assert.equal((await decide(sessions.deputy.a, target.id, 'declined', 'تعذر')).status, 200);
    assert.equal((await decide(sessions.deputy.a, target.id, 'approved')).status, 409);
    assert.equal((await one('SELECT status FROM khotwa_leave_requests WHERE id=?', target.id)).status, 'declined');
    const made = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(9), reason: 'سبب سيُلغى'});
    await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'cancel', id: made.json.id}});
    assert.equal((await decide(sessions.deputy.a, made.json.id, 'approved')).status, 409, 'the parent took it back');
    assert.equal((await one('SELECT status FROM khotwa_leave_requests WHERE id=?', made.json.id)).status, 'cancelled');
    // a declined day is free for a new request
    assert.equal((await ask('a', {schoolId: A.id, studentId: childA.id, date: target.date, reason: 'سبب بعد الرفض'})).status, 200);
  });

  await check('a request that is not valid or not the school’s is refused, and nothing changes', async () => {
    const mine = (await list(sessions.deputy.a)).json.requests[0];
    const theirs = (await list(sessions.admin.b)).json.requests[0];
    const before = JSON.stringify(await rows('SELECT * FROM khotwa_leave_requests ORDER BY id'));
    assert.equal((await decide(sessions.deputy.a, theirs.id, 'approved')).status, 404, 'another school’s request is not found');
    assert.equal((await decide(sessions.deputy.a, 'nothing', 'approved')).status, 404);
    assert.equal((await decide(sessions.deputy.a, undefined, 'approved')).status, 404);
    for (const decision of ['pending', 'cancelled', 'maybe', undefined, 1]) assert.equal((await decide(sessions.deputy.a, mine.id, decision)).status, 400, String(decision));
    assert.equal((await decide(sessions.deputy.a, mine.id, 'approved', 'ن'.repeat(301))).status, 400);
    assert.equal((await call(sessions.deputy.a, '/api/leave', {method: 'POST', body: {op: 'delete', id: mine.id}})).status, 400);
    assert.equal((await call(sessions.deputy.a, '/api/leave', {method: 'POST', headers: {origin: 'https://evil.example'}, body: {op: 'decide', id: mine.id, decision: 'approved'}})).status, 403);
    assert.equal(JSON.stringify(await rows('SELECT * FROM khotwa_leave_requests ORDER BY id')), before);
  });

  await check('the system administrator inside a school may answer too, and his name is recorded', async () => {
    const target = (await list(sessions.admin.b)).json.requests[0];
    const answer = await decide(sessions.admin.b, target.id, 'approved');
    assert.equal(answer.status, 200, answer.text);
    const row = await one('SELECT decided_by, decided_by_name FROM khotwa_leave_requests WHERE id=?', target.id);
    assert.ok(row.decided_by);
  });

  await check('when the notice cannot be written the answer still stands and the screen is told', async () => {
    const made = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(11), reason: 'سبب للاختبار'});
    await DB.prepare('ALTER TABLE khotwa_notification_recipients RENAME TO khotwa_notification_recipients_off').run();
    try {
      const answer = await quiet(() => decide(sessions.deputy.a, made.json.id, 'approved'));
      assert.equal(answer.status, 200, answer.text);
      assert.equal(answer.json.notified, false);
    } finally {
      await DB.prepare('ALTER TABLE khotwa_notification_recipients_off RENAME TO khotwa_notification_recipients').run();
    }
    assert.equal((await one('SELECT status FROM khotwa_leave_requests WHERE id=?', made.json.id)).status, 'approved');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_notifications WHERE id NOT IN (SELECT notification_id FROM khotwa_notification_recipients)')).n, 0, 'no notice is left without a recipient');
  });

  await check('the filters list the answered requests with who answered', async () => {
    const approved = await list(sessions.deputy.a, 'approved');
    assert.ok(approved.json.requests.length >= 2 && approved.json.requests.every((r) => r.status === 'approved' && r.decidedBy && r.decidedAt));
    const declined = await list(sessions.deputy.a, 'declined');
    assert.ok(declined.json.requests.length >= 1 && declined.json.requests.every((r) => r.status === 'declined'));
    const cancelled = await list(sessions.deputy.a, 'cancelled');
    assert.ok(cancelled.json.requests.length >= 1 && cancelled.json.requests.every((r) => r.status === 'cancelled'));
    const all = await list(sessions.deputy.a, 'all');
    assert.equal(all.json.requests.length, approved.json.requests.length + declined.json.requests.length + cancelled.json.requests.length + (await list(sessions.deputy.a)).json.requests.length);
    assert.equal(all.json.requests[0].status, 'pending', 'waiting requests come first');
  });

  // -- the school day and its hours: a request is sent at any hour; the time the child leaves must be inside the school's hours ----------------
  // Riyadh is UTC+3 all year, so «2026-12-08T09:30:00+03:00» is 09:30 in Riyadh. The clock only moves forward (the sessions were made on Monday).
  // A session lives 12 hours: the accounts sign in again when the clock has moved more than ten hours from their last sign-in.
  let signedInAt = Date.now();
  const at = async (dayText, time) => {
    setClock(`${dayText}T${time}:00+03:00`);
    if (Math.abs(Date.now() - signedInAt) > 10 * 3600_000) { await harness.renewSessions(); signedInAt = Date.now(); }
  };
  const hoursOfA = async (who = 'a', school = A) => (await parentGet(who)).json.schools[school.id];
  const sendOne = (date, time = '10:30') => ask('a', {schoolId: A.id, studentId: childA.id, date, time, reason: 'سبب نافذة الدوام'});
  const clearTest = () => DB.prepare("DELETE FROM khotwa_leave_requests WHERE reason='سبب نافذة الدوام'").run();
  const holidayCall = (body, cookie = sessions.admin.default, init = {}) => call(cookie, '/api/admin/holidays', {method: 'POST', body, ...init});
  const countAll = async () => (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n;

  await check('a request can be sent at any hour, but the time the child leaves must be inside school hours: 8:00 up to, not including, 12:30', async () => {
    const start = await countAll();
    const accepted = async (label, time, date = '2026-12-13') => {
      const answer = await sendOne(date, time);
      assert.equal(answer.status, 200, `${label}: ${answer.text}`);
      assert.equal((await one('SELECT leave_time FROM khotwa_leave_requests WHERE id=?', answer.json.id)).leave_time, time, `${label}: the time is stored`);
      await clearTest();
    };
    const refused = async (label, time, problem, date = '2026-12-13') => {
      const answer = await sendOne(date, time);
      assert.equal(answer.status, 400, `${label}: ${answer.text}`);
      assert.equal(answer.json.problem, problem, label);
      assert.equal(answer.json.error, LEAVE_PROBLEMS[problem], label);
    };
    // Monday 8 PM, long after school: tomorrow's leave at 11:00 is taken, at 14:00 it is not
    await at('2026-12-07', '20:00');
    await accepted('8 PM for 11:00', '11:00');
    await refused('8 PM for 14:00', '14:00', 'out_of_hours');
    await accepted('first minute', '08:00');
    await accepted('a time in the middle', '10:30');
    await accepted('last minute', '12:29');
    for (const time of ['07:59', '12:30', '12:31', '14:00', '18:00', '00:00', '23:59']) await refused(`leaving at ${time}`, time, 'out_of_hours');
    // no time, or something that is not a time
    for (const bad of [undefined, '', '8:00', '25:00', '12:60', '10:30:00', 'ظهرا', 1030, null]) {
      const answer = await ask('a', {schoolId: A.id, studentId: childA.id, date: '2026-12-13', time: bad, reason: 'سبب نافذة الدوام'});
      assert.equal(answer.status, 400, String(bad));
      assert.equal(answer.json.problem, 'time', String(bad));
    }
    // the same moment is judged the same at 6 in the morning and at midnight: the hour of sending does not matter
    for (const sendAt of ['00:30', '06:00', '12:45', '23:50']) {
      await at('2026-12-08', sendAt);
      await accepted(`sent at ${sendAt}, leaving 11:00`, '11:00');
      await refused(`sent at ${sendAt}, leaving 14:00`, '14:00', 'out_of_hours');
    }
    assert.equal(await countAll(), start, 'nothing was stored by a refused request');
  });

  await check('a time for today must still be to come; late in the school day the first day to ask for is the next school day', async () => {
    await at('2026-12-10', '09:30'); // Thursday
    assert.equal((await hoursOfA()).earliest, '2026-12-10', 'today is a school day with time left');
    for (const time of ['08:00', '09:29', '09:30']) {
      const answer = await sendOne('2026-12-10', time);
      assert.equal(answer.status, 400, `today ${time} at 09:30: ${answer.text}`);
      assert.equal(answer.json.problem, 'time_past', time);
      assert.equal(answer.json.error, LEAVE_PROBLEMS.time_past);
    }
    assert.equal((await sendOne('2026-12-10', '09:45')).status, 200, 'a quarter of an hour ahead');
    assert.equal((await sendOne('2026-12-10', '14:00')).json.problem, 'out_of_hours', 'after school is wrong before it is late');
    await clearTest();
    assert.equal((await sendOne('2026-12-13', '08:00')).status, 200, 'a later day is never gone');
    await clearTest();
    await at('2026-12-10', '12:29'); // no minute is left inside the hours
    assert.equal((await hoursOfA()).earliest, '2026-12-13', 'Friday and Saturday are skipped: the next school day is Sunday');
    assert.equal((await sendOne('2026-12-10', '12:29')).json.problem, 'time_past');
    await at('2026-12-10', '13:00');
    assert.equal((await hoursOfA()).earliest, '2026-12-13');
    assert.equal((await sendOne('2026-12-10', '10:30')).json.problem, 'time_past', 'this morning is over');
    assert.equal((await sendOne('2026-12-11', '10:30')).json.problem, 'school_day', 'Friday');
  });

  await check('on Friday and Saturday a request can be sent for Sunday, the first day to ask for is Sunday, and a leave on a Friday is refused', async () => {
    for (const [name, dayText] of [['Friday', '2026-12-11'], ['Saturday', '2026-12-12']]) {
      await at(dayText, '10:00');
      assert.equal((await hoursOfA()).earliest, '2026-12-13', `${name}: the first day to ask for`);
      const forSunday = await sendOne('2026-12-13', '10:30');
      assert.equal(forSunday.status, 200, `${name}: sending on a day off is fine: ${forSunday.text}`);
      await clearTest();
      assert.equal((await sendOne(dayText, '10:30')).json.problem, 'school_day', `${name}: a leave on a day off is refused`);
    }
    await at('2026-12-13', '07:00'); // Sunday before school: today's 08:00 is still to come
    assert.equal((await hoursOfA()).earliest, '2026-12-13');
    const sunday = await sendOne('2026-12-13', '08:00');
    assert.equal(sunday.status, 200, `Sunday 07:00 for 08:00: ${sunday.text}`);
    await clearTest();
  });


  await check('the administrator keeps the holidays: validation, who may, and the Ministry’s list that comes with the system', async () => {
    for (const [who, cookie] of Object.entries({anonymous: '', deputy: sessions.deputy.a, deputyDefault: sessions.deputy.default, manager: sessions.manager.a, parent: sessions.parent.a, fushatiAdmin: sessions.fushatiAdmin})) {
      assert.equal((await gate(cookie, '/api/admin/holidays')).allowed, false, `${who} GET`);
      assert.equal((await gate(cookie, '/api/admin/holidays', {method: 'POST'})).allowed, false, `${who} POST`);
    }
    for (const [who, cookie] of Object.entries({admin: sessions.admin.default, adminInSchool: sessions.admin.a})) assert.equal((await gate(cookie, '/api/admin/holidays')).allowed, true, who);
    const seeded = (await call(sessions.admin.default, '/api/admin/holidays')).json.holidays;
    const byId = Object.fromEntries(seeded.map((h) => [h.id, h]));
    assert.deepEqual({name: byId['moe-1448-national-day'].nameEn, start: byId['moe-1448-national-day'].start, end: byId['moe-1448-national-day'].end}, {name: 'National Day holiday', start: '2026-09-23', end: '2026-09-26'});
    for (const id of ['moe-1448-autumn', 'moe-1448-mid-year', 'moe-1448-founding-day', 'moe-1448-eid-al-fitr', 'moe-1448-eid-al-adha', 'moe-1448-summer']) assert.ok(byId[id] && byId[id].name && byId[id].start <= byId[id].end, id);
    assert.deepEqual(seeded.map((h) => h.start), seeded.map((h) => h.start).sort(), 'oldest first');
    const wrong = [
      ['no name', {name: ''}, 'name'], ['one letter', {name: 'ا'}, 'name'], ['long name', {name: 'ا'.repeat(81)}, 'name'], ['long English name', {nameEn: 'a'.repeat(81)}, 'name'],
      ['no dates', {start: undefined, end: undefined}, 'dates'], ['no end', {end: undefined}, 'dates'], ['bad date', {start: '2026-02-30'}, 'dates'], ['text date', {end: 'غدا'}, 'dates'],
      ['backwards', {start: '2026-12-20', end: '2026-12-19'}, 'order'],
    ];
    const before = (await call(sessions.admin.default, '/api/admin/holidays')).json.holidays.length;
    for (const [label, change, problem] of wrong) {
      const answer = await holidayCall({op: 'save', name: 'إجازة اختبار', start: '2026-12-16', end: '2026-12-17', ...change});
      assert.equal(answer.status, 400, `${label}: ${answer.text}`);
      assert.equal(answer.json.problem, problem, label);
    }
    assert.equal((await holidayCall({op: 'save', id: 'nothing', name: 'إجازة', start: '2026-12-16', end: '2026-12-17'})).status, 404);
    assert.equal((await holidayCall({op: 'delete', id: 'nothing'})).status, 404);
    assert.equal((await holidayCall({op: 'delete'})).status, 404);
    assert.equal((await holidayCall({op: 'explode'})).status, 400);
    assert.equal((await call(sessions.admin.default, '/api/admin/holidays', {method: 'POST', body: [1]})).status, 400);
    assert.equal((await holidayCall({op: 'save', name: 'ن'.repeat(3000), start: '2026-12-16', end: '2026-12-17'})).status, 413);
    assert.equal((await holidayCall({op: 'save', name: 'إجازة', start: '2026-12-16', end: '2026-12-17'}, sessions.admin.default, {headers: {origin: 'https://evil.example'}})).status, 403);
    assert.equal((await call(sessions.admin.default, '/api/admin/holidays')).json.holidays.length, before, 'nothing was stored');
    // the list has a limit
    for (let n = 0; n < 200 - before; n++) await DB.prepare("INSERT INTO khotwa_holidays(id,name,name_en,start_date,end_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").bind(`fill-${n}`, 'ملء', '', '2030-01-01', '2030-01-01', 'x', 'x').run();
    const full = await holidayCall({op: 'save', name: 'إجازة', start: '2026-12-16', end: '2026-12-17'});
    assert.equal(full.status, 409, full.text);
    assert.equal(full.json.problem, 'limit');
    await DB.prepare("DELETE FROM khotwa_holidays WHERE id LIKE 'fill-%'").run();
  });

  await check('a holiday the administrator adds takes its days off the list of days a leave can be for; changing or removing it brings them back', async () => {
    const added = await holidayCall({op: 'save', name: '  إجازة   اختبار ', nameEn: 'Test break', start: '2026-12-16', end: '2026-12-17'});
    assert.equal(added.status, 200, added.text);
    const id = added.json.id;
    assert.deepEqual(await one('SELECT name, name_en, start_date, end_date FROM khotwa_holidays WHERE id=?', id), {name: 'إجازة اختبار', name_en: 'Test break', start_date: '2026-12-16', end_date: '2026-12-17'});
    await at('2026-12-13', '10:00');
    const listed = (await parentGet('a')).json.holidays;
    assert.ok(listed.some((h) => h.name === 'إجازة اختبار' && h.nameEn === 'Test break' && h.start === '2026-12-16' && h.end === '2026-12-17'), 'the parent’s list has it');
    assert.ok(!listed.some((h) => h.end < '2026-12-13'), 'a holiday that is over is not sent');
    for (const date of ['2026-12-16', '2026-12-17']) {
      const answer = await sendOne(date);
      assert.equal(answer.status, 400, date);
      assert.equal(answer.json.problem, 'school_day', date);
    }
    assert.equal((await sendOne('2026-12-15')).status, 200, 'the day before');
    assert.equal((await sendOne('2026-12-20')).status, 200, 'the next school day (the 18th and 19th are the weekend)');
    await clearTest();
    // on the holiday itself the first day to ask for is the first school day after it, and a request can still be sent
    await at('2026-12-16', '10:00');
    assert.equal((await hoursOfA()).earliest, '2026-12-20');
    assert.equal((await sendOne('2026-12-20')).status, 200, 'sent during the holiday, for the day it ends');
    await clearTest();
    assert.equal((await sendOne('2026-12-16')).json.problem, 'school_day', 'a leave on the holiday itself');
    // shortened to one day: the 17th is a school day again
    const changed = await holidayCall({op: 'save', id, name: 'إجازة اختبار', nameEn: 'Test break', start: '2026-12-16', end: '2026-12-16'});
    assert.equal(changed.status, 200, changed.text);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_holidays WHERE name=?', 'إجازة اختبار'))[0].n, 1, 'changed in place, not added');
    await at('2026-12-17', '10:00');
    assert.equal((await hoursOfA()).earliest, '2026-12-17', 'the 17th is a school day again');
    assert.equal((await sendOne('2026-12-17', '11:00')).status, 200);
    await clearTest();
    // removed: a new holiday on the 21st and 22nd shuts those days, deleting it opens them
    const second = await holidayCall({op: 'save', name: 'إجازة ثانية', start: '2026-12-21', end: '2026-12-22'});
    assert.equal((await sendOne('2026-12-21')).json.problem, 'school_day');
    assert.equal((await holidayCall({op: 'delete', id: second.json.id})).status, 200);
    assert.equal((await sendOne('2026-12-21')).status, 200);
    await clearTest();
    assert.equal((await holidayCall({op: 'delete', id})).status, 200);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_holidays WHERE id IN (?, ?)', id, second.json.id))[0].n, 0);
  });

  await check('each school sets its own hours, and a parent’s form follows them', async () => {
    const hoursOf = async (cookie) => (await call(cookie, '/api/leave')).json.hours;
    assert.deepEqual(await hoursOf(sessions.deputy.a), {start: '08:00', end: '12:30'}, 'the default');
    const set = await call(sessions.deputy.a, '/api/leave', {method: 'POST', body: {op: 'hours', start: '07:00', end: '11:00'}});
    assert.equal(set.status, 200, set.text);
    assert.deepEqual(await hoursOf(sessions.deputy.a), {start: '07:00', end: '11:00'});
    assert.deepEqual(await hoursOf(sessions.admin.a), {start: '07:00', end: '11:00'}, 'the administrator inside the school sees the same');
    assert.deepEqual(await hoursOf(sessions.deputy.b), {start: '08:00', end: '12:30'}, 'another school keeps its own');
    assert.deepEqual((await rows(`SELECT id, value FROM tenant_${A.id}_settings WHERE id IN ('schoolHoursStart','schoolHoursEnd') ORDER BY id`)), [{id: 'schoolHoursEnd', value: '11:00'}, {id: 'schoolHoursStart', value: '07:00'}]);
    // a leave time is judged on its own school's hours: school a is 7:00 to 11:00, school b still 8:00 to 12:30
    await at('2026-12-19', '10:00'); // Saturday: any hour is a good hour to send
    const toSchool = (school, child, time) => ask('ab', {schoolId: school.id, studentId: child.id, date: '2026-12-21', time, reason: 'سفر عائلي'});
    const clearAB = () => DB.prepare("DELETE FROM khotwa_leave_requests WHERE leave_date='2026-12-21' AND student_id IN (?, ?)").bind(childAB_A.id, childAB_B.id).run();
    for (const [time, a, b] of [['06:59', false, false], ['07:00', true, false], ['10:59', true, true], ['11:00', false, true], ['12:29', false, true], ['12:30', false, false]]) {
      const forA = await toSchool(A, childAB_A, time);
      assert.equal(forA.status === 200, a, `school a at ${time}: ${forA.text}`);
      if (!a) assert.equal(forA.json.problem, 'out_of_hours', `school a at ${time}`);
      const forB = await toSchool(B, childAB_B, time);
      assert.equal(forB.status === 200, b, `school b at ${time}: ${forB.text}`);
      if (!b) assert.equal(forB.json.problem, 'out_of_hours', `school b at ${time}`);
      await clearAB();
    }
    const schools = (await parentGet('ab')).json.schools;
    assert.deepEqual({a: [schools[A.id].start, schools[A.id].end], b: [schools[B.id].start, schools[B.id].end]}, {a: ['07:00', '11:00'], b: ['08:00', '12:30']}, 'each school’s own hours reach the form');
    // the first day to ask for follows each school's own hours too: at 10:59 a's day is over (no minute left), b's is not
    await at('2026-12-20', '10:59'); // Sunday
    const late = (await parentGet('ab')).json.schools;
    assert.deepEqual({a: late[A.id].earliest, b: late[B.id].earliest}, {a: '2026-12-21', b: '2026-12-20'});
  });

  await check('the school’s hours are checked, kept in its own settings, and only a school’s own staff may set them', async () => {
    const post = (cookie, body, init = {}) => call(cookie, '/api/leave', {method: 'POST', body, ...init});
    const wrong = [
      ['no time', {start: undefined, end: undefined}, 'hours_format'], ['one digit', {start: '8:00'}, 'hours_format'], ['hour 25', {start: '25:00'}, 'hours_format'], ['minute 60', {end: '12:60'}, 'hours_format'],
      ['text', {start: 'صباحًا'}, 'hours_format'], ['a number', {end: 1230}, 'hours_format'], ['seconds', {end: '12:30:00'}, 'hours_format'],
      ['ends before it starts', {start: '12:00', end: '08:00'}, 'hours_order'], ['ends when it starts', {start: '08:00', end: '08:00'}, 'hours_order'],
    ];
    for (const [label, change, problem] of wrong) {
      const answer = await post(sessions.deputy.a, {op: 'hours', start: '08:00', end: '12:30', ...change});
      assert.equal(answer.status, 400, `${label}: ${answer.text}`);
      assert.equal(answer.json.problem, problem, label);
    }
    assert.deepEqual((await call(sessions.deputy.a, '/api/leave')).json.hours, {start: '07:00', end: '11:00'}, 'refused hours change nothing');
    assert.equal((await post(sessions.deputy.a, {op: 'hours', start: '08:00', end: '12:30'}, {headers: {origin: 'https://evil.example'}})).status, 403);
    // an unusable value already in the settings falls back to the default instead of closing the form for good
    await DB.prepare(`UPDATE tenant_${A.id}_settings SET value='abc' WHERE id='schoolHoursEnd'`).run();
    assert.deepEqual((await call(sessions.deputy.a, '/api/leave')).json.hours, {start: '08:00', end: '12:30'});
    assert.deepEqual((await parentGet('a')).json.schools[A.id].end, '12:30');
    // school b's staff change school b only
    assert.equal((await post(sessions.deputy.b, {op: 'hours', start: '07:30', end: '12:00'})).status, 200);
    assert.deepEqual((await call(sessions.deputy.b, '/api/leave')).json.hours, {start: '07:30', end: '12:00'});
    assert.ok(!(await rows(`SELECT id FROM tenant_${A.id}_settings WHERE value IN ('07:30','12:00')`)).length, 'school a was not touched');
    // saved again, it is stored once (the same two rows are replaced, not added)
    assert.equal((await post(sessions.deputy.a, {op: 'hours', start: '08:00', end: '12:30'})).status, 200);
    assert.equal((await rows(`SELECT COUNT(*) AS n FROM tenant_${A.id}_settings WHERE id IN ('schoolHoursStart','schoolHoursEnd')`))[0].n, 2);
    await DB.prepare(`DELETE FROM tenant_${A.id}_settings WHERE id IN ('schoolHoursStart','schoolHoursEnd')`).run();
    await DB.prepare(`DELETE FROM tenant_${B.id}_settings WHERE id IN ('schoolHoursStart','schoolHoursEnd')`).run();
  });

  // -- what goes with a student and with a school -------------------------------------------------------------------------------------------

  await check('deleting a student in the administrator tool takes his leave requests with him, and no one else’s', async () => {
    const id = 'leave-test-student';
    await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id, 'طالب للحذف', 'الرابع', 'أ', '', '0500000001', '', '2026-12-01', '2026-12-01').run();
    await DB.prepare("INSERT INTO khotwa_leave_requests(id,school_id,student_id,student_name,parent_phone,leave_date,reason,status,created_at) VALUES('lt-1',?,?,'طالب للحذف','0500000001',?,'سبب','pending',?)").bind(A.id, id, day(1), new Date().toISOString()).run();
    const others = (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE student_id<>?', id))[0].n;
    const admin = (body) => call(sessions.admin.default, '/api/admin/students', {method: 'POST', body});
    const preview = await admin({op: 'preview', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only'});
    assert.equal(preview.json.willDelete, 1, preview.text);
    const removed = await admin({op: 'delete', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only', expect: 1, confirmCode: 'CODE-a'});
    assert.equal(removed.status, 200, removed.text);
    assert.equal(removed.json.deleted, 1);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE student_id=?', id))[0].n, 0);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE student_id<>?', id))[0].n, others);
  });

  await check('deleting a school deletes its leave requests and leaves the other school’s alone', async () => {
    const mineA = (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE school_id=?', A.id))[0].n;
    assert.ok(mineA > 0 && (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE school_id=?', B.id))[0].n > 0);
    await DB.prepare(`UPDATE "tenant_${B.id}_school_evidence" SET file_key=''`).run(); // a school that still holds an evidence file cannot be deleted
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run(); // school codes are upper case; the harness uses a lower-case letter
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE school_id=?', B.id))[0].n, 0);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE school_id=?', A.id))[0].n, mineA);
  });
} finally {
  await harness.close();
}

console.log(`Leave requests test passed: ${checks} checks (rules, school days, the leave time and school hours, holidays, parent route, school route, notice, privacy between schools and parents, refusals, deletion with a student and a school).`);
