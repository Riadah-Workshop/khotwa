// Leave requests ("Istithan") from the Parent Portal (lib/leave-requests.ts, app/api/parent/leave, app/api/leave, docs/LEAVE-REQUESTS.md).
//   1. The rules: dates, reasons, the parent's notice, what each side is shown
//   2. The routes, through the real gateway on a real database: a parent asks, cancels and sees the answer; Student Affairs answers; the
//      parent is notified; one school and one parent never see another's; the refusals; and what is deleted with a student or a school
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  LEAVE_LIMITS, LEAVE_PROBLEMS, STATUS_LABELS, addDays, cleanLeaveText, decisionNotice, earliestLeaveDay, isLeaveDecision, isLeaveStatus, isRealDay, leaveDateProblem, leaveReason, parentLeaveView, saudiHour, staffLeaveView,
} from '../lib/leave-requests.ts';
import {saudiDay} from '../lib/notifications.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

const TODAY = '2026-12-09';
await check('a leave date is a real day, from today to thirty days ahead', () => {
  assert.equal(leaveDateProblem(TODAY, TODAY), null);
  assert.equal(leaveDateProblem('2026-12-10', TODAY), null);
  assert.equal(leaveDateProblem(addDays(TODAY, 30), TODAY), null);
  assert.equal(leaveDateProblem(addDays(TODAY, 31), TODAY), 'far');
  assert.equal(leaveDateProblem('2026-12-08', TODAY), 'past');
  for (const bad of ['2026-02-30', '2026-13-01', '26-12-09', '2026/12/09', '', 'غدا', 20261209, null, undefined, {}]) assert.equal(leaveDateProblem(bad, TODAY), 'format', String(bad));
  assert.equal(isRealDay('2028-02-29'), true);
  assert.equal(isRealDay('2027-02-29'), false);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

await check('a request for today is taken until 12 noon in Riyadh; from 12:00 the earliest day is tomorrow, and midnight opens today again', () => {
  assert.equal(LEAVE_LIMITS.sameDayUntilHour, 12);
  // Riyadh is UTC+3 all year: 11:59:59 is 08:59:59Z, noon is 09:00Z, 23:59:59 is 20:59:59Z, midnight is 21:00Z.
  const at = (iso) => saudiHour(new Date(iso));
  assert.equal(at('2026-12-09T08:59:59Z'), 11);
  assert.equal(at('2026-12-09T09:00:00Z'), 12);
  assert.equal(at('2026-12-09T20:59:59Z'), 23);
  assert.equal(at('2026-12-09T21:00:00Z'), 0);
  assert.equal(saudiDay(new Date('2026-12-09T20:59:59Z')), '2026-12-09');
  assert.equal(saudiDay(new Date('2026-12-09T21:00:00Z')), '2026-12-10', 'midnight in Riyadh is a new day: today is open again');
  for (const hour of [0, 6, 11]) {
    assert.equal(leaveDateProblem(TODAY, TODAY, hour), null, `today at ${hour}`);
    assert.equal(earliestLeaveDay(TODAY, hour), TODAY);
  }
  for (const hour of [12, 13, 18, 23]) {
    assert.equal(leaveDateProblem(TODAY, TODAY, hour), 'late', `today at ${hour}`);
    assert.equal(earliestLeaveDay(TODAY, hour), '2026-12-10');
    assert.equal(leaveDateProblem('2026-12-10', TODAY, hour), null, `tomorrow at ${hour}`);
    assert.equal(leaveDateProblem(addDays(TODAY, 30), TODAY, hour), null);
    assert.equal(leaveDateProblem(addDays(TODAY, 31), TODAY, hour), 'far');
    assert.equal(leaveDateProblem('2026-12-08', TODAY, hour), 'past', 'a day gone is «past», not «late»');
    assert.equal(leaveDateProblem('2026-02-30', TODAY, hour), 'format');
  }
  assert.equal(leaveDateProblem(TODAY, TODAY), null, 'without an hour only the date is judged (the school side)');
  assert.ok(/12/.test(LEAVE_PROBLEMS.late) && LEAVE_PROBLEMS.late.includes('ظهرًا') && LEAVE_PROBLEMS.late.includes('الغد'), 'the refusal says noon and offers tomorrow');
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
});

await check('the parent and the school are each shown only what they need', () => {
  const row = {id: 'r1', school_id: 's', student_id: 'st', student_name: 'اسم', grade: 'الرابع', classroom: 'أ', parent_phone: '0501234567', leave_date: '2026-12-10', reason: 'سبب', status: 'approved',
    created_at: '2026-12-09T05:00:00.000Z', decided_at: '2026-12-09T06:00:00.000Z', decided_by: 'account-1', decided_by_name: 'الوكيل', decision_note: 'تم'};
  const parent = parentLeaveView({...row, school_name: 'مدرسة'});
  assert.equal(parent.note, 'تم');
  assert.equal(parent.schoolName, 'مدرسة');
  const text = JSON.stringify(parent);
  for (const secret of ['0501234567', 'account-1', 'الوكيل', 'parent_phone', 'decided_by']) assert.ok(!text.includes(secret), `the parent is not shown ${secret}`);
  const staff = staffLeaveView(row);
  assert.equal(staff.phone, '0501234567');
  assert.equal(staff.decidedBy, 'الوكيل');
  assert.ok(!JSON.stringify(staff).includes('account-1'), 'the account id stays inside');
});

// ---- 2. The routes --------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, gate, DB, seeded, sharedChildren, phones, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const today = saudiDay();
  const day = (n) => addDays(today, n);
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
  const ask = (who, data, init) => call(sessions.parent[who], '/api/parent/leave', {method: 'POST', body: {op: 'create', ...data}, ...init});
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
      {school: row.school_id, student: row.student_id, name: row.student_name, grade: row.grade, classroom: row.classroom, phone: row.parent_phone, date: row.leave_date, reason: row.reason, status: row.status, decidedAt: row.decided_at},
      {school: A.id, student: childA.id, name: childA.name, grade: childA.grade, classroom: childA.classroom, phone: phones.a, date: day(1), reason: 'موعد في المستشفى', status: 'pending', decidedAt: ''},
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
      ['yesterday', {date: day(-1)}, 'past'], ['too far', {date: day(31)}, 'far'], ['bad date', {date: '2026-02-30'}, 'format'], ['no date', {date: undefined}, 'format'],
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
    assert.equal(mine.json.daysAhead, LEAVE_LIMITS.daysAhead);
    assert.ok(mine.json.requests.length >= 2);
    assert.ok(mine.json.requests.every((r) => r.studentId === childA.id), 'only her child');
    const text = mine.text;
    for (const secret of [phones.ab, phones.a, 'decidedBy', 'parent_phone', childAB_A.id, childAB_B.id]) assert.ok(!text.includes(secret), `the answer holds ${secret}`);
    const both = await parentGet('ab');
    assert.deepEqual(both.json.requests.map((r) => r.studentId).sort(), [childAB_A.id, childAB_B.id].sort());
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

  await check('a request for today is taken before 12 noon in Riyadh and refused after it; the list names the first day; tomorrow is always open', async () => {
    const hour = saudiHour(new Date());
    const first = earliestLeaveDay(today, hour);
    const mine = await parentGet('a');
    assert.equal(mine.json.earliest, first, 'the list says the first day a request may be for');
    assert.equal(mine.json.sameDayUntilHour, 12);
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n;
    const tomorrowTooEarlyOrLate = await ask('a', {schoolId: A.id, studentId: childA.id, date: day(12), reason: 'سبب ليوم لاحق'});
    assert.equal(tomorrowTooEarlyOrLate.status, 200, 'a later day is taken at any hour');
    const sameDay = await ask('a', {schoolId: A.id, studentId: childA.id, date: today, reason: 'موعد اليوم'});
    if (hour < LEAVE_LIMITS.sameDayUntilHour) {
      assert.equal(sameDay.status, 200, `today at ${hour}: ${sameDay.text}`);
      assert.equal(first, today);
    } else {
      assert.equal(sameDay.status, 400, `today at ${hour}: ${sameDay.text}`);
      assert.equal(sameDay.json.problem, 'late');
      assert.equal(sameDay.json.error, LEAVE_PROBLEMS.late);
      assert.equal(first, day(1));
    }
    // The tomorrow request and, before noon, today's request were stored: clear them so the counts further down are unchanged.
    await DB.prepare('DELETE FROM khotwa_leave_requests WHERE student_id=? AND leave_date IN (?, ?)').bind(childA.id, today, day(12)).run();
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_leave_requests'))[0].n, before);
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

console.log(`Leave requests test passed: ${checks} checks (rules, parent route, school route, notice, privacy between schools and parents, refusals, deletion with a student and a school).`);
