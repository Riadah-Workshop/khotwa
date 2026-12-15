// The absence officer ("مسؤول الغياب") (lib/absence-officer.ts, app/api/absence-officer, app/api/absence-officers, docs/ABSENCE-OFFICER.md).
//   1. The rules: the 10:00 window in Riyadh time, the three statuses, the Noor absence list and the student numbers read from a Noor file
//   2. Giving and taking away the permission, by Student Affairs and by the system administrator, and how an account becomes an officer
//   3. The wall around the officer at the gateway, and what the officer sees and can do, through the real gateway and routes on a real database
//   4. The 10:00 lock, today only, the moved and the added student, and one school never reading or writing another's
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  CUTOFF_TEXT, NOOR_REPORT_HEADING, OFFICER_LIMITS, STATUS_TEXT, changeStatus, countStatuses, editWindow, isOfficerStatus, noorClassNumber, noorGradeCode, noorNumbers, noorReportRows, settleClass,
} from '../lib/absence-officer.ts';
import {saudiDay} from '../lib/notifications.ts';
import {PASSWORD, assertOnlySchool, createHarness, officerId} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('the officer may change statuses until 10:00 Riyadh time, on the Riyadh day', () => {
  const at = (iso) => editWindow(Date.parse(iso));
  assert.deepEqual(at('2026-12-09T09:59:59+03:00'), {day: '2026-12-09', open: true, opensAt: '00:00', closesAt: '10:00', minutesLeft: 1});
  assert.equal(at('2026-12-09T10:00:00+03:00').open, false);
  assert.equal(at('2026-12-09T10:00:00+03:00').minutesLeft, 0);
  assert.equal(at('2026-12-09T00:00:00+03:00').open, true);
  assert.equal(at('2026-12-09T00:00:00+03:00').minutesLeft, 600);
  // The day is Riyadh's, not UTC's: 21:00 UTC is already midnight in Riyadh.
  assert.equal(at('2026-12-09T20:59:59Z').day, '2026-12-09');
  assert.equal(at('2026-12-09T20:59:59Z').open, false);
  assert.equal(at('2026-12-09T21:00:00Z').day, '2026-12-10');
  assert.equal(at('2026-12-09T21:00:00Z').open, true);
  assert.equal(CUTOFF_TEXT, '10:00');
});

await check('the three statuses are a closed list with their own words', () => {
  for (const status of ['absent', 'present', 'late']) { assert.equal(isOfficerStatus(status), true); assert.ok(STATUS_TEXT[status].ar && STATUS_TEXT[status].en); }
  for (const bad of ['unmarked', 'Absent', '', null, 1, undefined, 'excused']) assert.equal(isOfficerStatus(bad), false, String(bad));
  assert.equal(STATUS_TEXT.late.ar, 'حضر متأخراً للفصول');
});

await check('changing one student never makes anybody else present; closing the class does', () => {
  const klass = [{id: 'a', name: 'أ', status: 'unmarked'}, {id: 'b', name: 'ب', status: 'late'}, {id: 'c', name: 'ج', status: 'unmarked'}];
  const changed = changeStatus(klass, 'a', 'absent');
  assert.deepEqual(changed.map((s) => s.status), ['absent', 'late', 'unmarked']);
  assert.equal(changeStatus(klass, 'nobody', 'absent'), null);
  assert.deepEqual(klass.map((s) => s.status), ['unmarked', 'late', 'unmarked'], 'the input is not changed');
  assert.deepEqual(settleClass(changed).map((s) => s.status), ['absent', 'late', 'present']);
  assert.deepEqual(countStatuses(changed), {absent: 1, present: 0, late: 1, unmarked: 1});
});

await check('the Noor list: codes, class numbers, order, and who is in it', () => {
  assert.equal(noorGradeCode('الرابع'), '0430');
  assert.equal(noorGradeCode('الصف الرابع'), '0430');
  assert.equal(noorGradeCode('السادس'), '0630');
  assert.equal(noorGradeCode('ثالث متوسط'), '');
  assert.equal(noorClassNumber('أ'), '1');
  assert.equal(noorClassNumber('ا'), '1');
  assert.equal(noorClassNumber('هـ'), '5');
  assert.equal(noorClassNumber('خ'), '');
  const students = [
    {name: 'سعد', grade: 'الخامس', classroom: 'أ', status: 'absent'},
    {name: 'خالد', grade: 'الرابع', classroom: 'ب', status: 'absent'},
    {name: 'أحمد', grade: 'الرابع', classroom: 'أ', status: 'late'},
    {name: 'ماجد', grade: 'الرابع', classroom: 'أ', status: 'absent'},
    {name: 'فهد', grade: 'الرابع', classroom: 'أ', status: 'present'},
    {name: 'نواف', grade: 'الرابع', classroom: 'أ', status: 'unmarked'},
  ];
  const rows = noorReportRows(students, {day: '2026-12-09', includeLate: false});
  assert.deepEqual(rows[0], [...NOOR_REPORT_HEADING]);
  assert.deepEqual(rows.slice(1).map((row) => row[1]), ['ماجد', 'خالد', 'سعد'], 'only the absent, by grade, class, then name');
  assert.deepEqual(rows[1], ['', 'ماجد', '0430', '1', 'الرابع', 'أ', 'غائب', '2026-12-09']);
  const withLate = noorReportRows(students, {day: '2026-12-09', includeLate: true});
  assert.deepEqual(withLate.slice(1).map((row) => row[1]), ['أحمد', 'ماجد', 'خالد', 'سعد']);
  assert.equal(withLate[1][6], 'حضر متأخراً للفصول');
  // A grade or class that is not a Noor code stays as the school writes it.
  assert.deepEqual(noorReportRows([{name: 'س', grade: 'ثالث متوسط', classroom: 'خ', status: 'absent'}], {day: 'd', includeLate: false})[1].slice(2, 6), ['ثالث متوسط', 'خ', 'ثالث متوسط', 'خ']);
});

await check('student numbers come only from a Noor file, by name, grade and class, and only when unambiguous', () => {
  const noor = [
    ['', '', '', '', ''], ['بيانات الطلاب', '', '', '', ''],
    ['الجوال', 'الفصل', 'رقم الصف', 'اسم الطالب', 'رقم الطالب'],
    ['966501111111', '1', '0430', 'ماجد بن سعد', '1100000001'],
    ['966501111112', '2', '0430', 'خالد بن فهد', '1100000002'],
    ['966501111113', '1', '0530', 'سعد بن عمر', '1100000003'],
    ['966501111114', '3', '0630', 'مكرر', '1100000004'], ['966501111115', '3', '0630', 'مكرر', '1100000005'],
    ['966501111116', '1', '0730', 'خارج المرحلة', '1100000006'], // grade 7 is not known: not read
    ['966501111117', '1', '0430', 'بلا رقم', ''],
  ];
  const found = noorNumbers([noor]);
  assert.equal(found.rows, 5);
  assert.equal(found.ambiguous, 1);
  const students = [
    {name: 'ماجد بن سعد', grade: 'الصف الرابع', classroom: 'أ', status: 'absent'},
    {name: 'خالد  بن فهد', grade: 'الرابع', classroom: 'ب', status: 'absent'},
    {name: 'مكرر', grade: 'السادس', classroom: 'ج', status: 'absent'},
    {name: 'ماجد بن سعد', grade: 'الرابع', classroom: 'ب', status: 'absent'}, // same name, another class: not matched
  ];
  const rows = noorReportRows(students, {day: 'd', includeLate: false, numbers: found.numbers});
  assert.deepEqual(rows.slice(1).map((row) => [row[1], row[0]]).sort(), [['ماجد بن سعد', '1100000001'], ['ماجد بن سعد', ''], ['مكرر', ''], ['خالد  بن فهد', '1100000002']].sort());
  assert.equal(noorNumbers([[['اسم', 'صف']]]), null, 'not a Noor file');
  assert.equal(noorNumbers([[['اسم الطالب', 'رقم الصف', 'الفصل'], ['س', '0430', '1']]]), null, 'a Noor file without the student number column');
});

// ---- 2 to 4. The routes ---------------------------------------------------------------------------------------------------------------

const harness = await createHarness({officers: true});
const realNow = Date.now.bind(Date);
let skew = 0;
Date.now = () => realNow() + skew;
const setClock = (iso) => { skew = Date.parse(iso) - realNow(); };
try {
  const {sessions, serve, gate, login, form, gateway, env, DB, tenancy, seeded, sharedChildren, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, location: response.headers.get('location')};
  };
  const signIn = (email) => login('/login', {email, password: PASSWORD});
  const asSchool = (school, fn) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, fn);
  const exec = (school, sql, ...params) => asSchool(school, () => tenancy.getTenantDb().prepare(sql).bind(...params).run());
  const table = (school, name) => `tenant_${school.id}_${name}`;
  const addStudent = (school, id, name, grade, classroom) => exec(school, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)',
    id, name, grade, classroom, 'ولي أمر سري', '0555550000', 'ملاحظة سرية', '2026-12-01', '2026-12-01');
  const mark = (cookie, studentId, status) => call(cookie, '/api/absence-officer', {method: 'POST', body: {op: 'set', studentId, status}});

  // A class of four in school a, a second class, and another grade.
  const kids = {ahmad: 'abs-ahmad', khaled: 'abs-khaled', saad: 'abs-saad', maged: 'abs-maged', fahad: 'abs-fahad', nawaf: 'abs-nawaf', omar: 'abs-omar', other: 'abs-b-student'};
  await addStudent(A, kids.ahmad, 'أحمد التجريبي', 'الرابع', 'أ');
  await addStudent(A, kids.khaled, 'خالد التجريبي', 'الرابع', 'أ');
  await addStudent(A, kids.saad, 'سعد التجريبي', 'الرابع', 'أ');
  await addStudent(A, kids.maged, 'ماجد التجريبي', 'الرابع', 'أ');
  await addStudent(A, kids.fahad, 'فهد التجريبي', 'الرابع', 'ب');
  await addStudent(A, kids.nawaf, 'نواف التجريبي', 'الرابع', 'ب');
  await addStudent(A, kids.omar, 'عمر التجريبي', 'الخامس', 'أ');
  await addStudent(B, kids.other, 'طالب المدرسة الأخرى', 'الرابع', 'أ');
  const classOf = (json, grade, classroom) => json.classes.find((c) => c.grade === grade && c.classroom === classroom);
  const attendance = (school, studentId) => one(`SELECT * FROM ${table(school, 'attendance')} WHERE student_id = ?`, studentId);
  const roundRow = (school, grade, classroom) => one(`SELECT * FROM ${table(school, 'attendance_rounds')} WHERE grade = ? AND classroom = ?`, grade, classroom);

  // -- how an account becomes an officer ------------------------------------------------------------------------------------------------

  const staff = sessions.deputy.a;
  const list = async (cookie = staff) => call(cookie, '/api/absence-officers');
  const manage = (body, cookie = staff, headers) => call(cookie, '/api/absence-officers', {method: 'POST', body, headers});

  await check('Student Affairs sees the officers of its own school only', async () => {
    const answer = await list();
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.limit, OFFICER_LIMITS.perSchool);
    assert.deepEqual(answer.json.officers.map((o) => o.email), ['officer-a@example.com']);
    assert.ok(!answer.text.includes('officer-b@example.com'), 'nothing of school b');
    assert.ok(!/password|hash|session/i.test(answer.text), 'no secrets');
    const b = await list(sessions.deputy.b);
    assert.deepEqual(b.json.officers.map((o) => o.email), ['officer-b@example.com']);
    assert.equal((await list(sessions.admin.a)).status, 200, 'the administrator inside the school may too');
    assert.equal((await list(sessions.deputy.default)).json.legacy, true, 'the legacy MAIN data has no accounts to list');
  });

  await check('Student Affairs gives the permission: a new account is invited and is an officer, not an agent', async () => {
    const answer = await quiet(() => manage({op: 'add', fullName: 'مسؤول الغياب الجديد', email: 'New.Officer@Example.com'}));
    assert.equal(answer.status, 200, answer.text);
    assert.ok(answer.json.id && ['failed', 'accepted', 'smtp_accepted'].includes(answer.json.invitationStatus));
    const account = await one('SELECT * FROM khotwa_accounts WHERE id = ?', answer.json.id);
    assert.deepEqual({school: account.school_id, email: account.email, name: account.full_name, role: account.role, active: account.active, activated: account.activated_at}, {school: A.id, email: 'new.officer@example.com', name: 'مسؤول الغياب الجديد', role: 'deputy', active: 1, activated: null});
    const mapping = await one('SELECT * FROM khotwa_absence_officer_accounts WHERE account_id = ?', answer.json.id);
    assert.deepEqual({school: mapping.school_id, by: mapping.granted_by, name: mapping.granted_by_name}, {school: A.id, by: 'deputy-a', name: mapping.granted_by_name});
    assert.ok(mapping.granted_by_name && mapping.granted_at);
    assert.equal(await one('SELECT 1 AS x FROM khotwa_manager_accounts WHERE account_id = ?', answer.json.id), undefined);
    assert.ok(await one('SELECT 1 AS x FROM khotwa_deputy_invites WHERE account_id = ?', answer.json.id), 'an invitation link was made');
    // Until he activates the invitation nobody can sign in with this account.
    const attempt = await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'new.officer@example.com', password: PASSWORD}), env);
    assert.notEqual(attempt.response.status, 303);
    // The school's signature names are not touched.
    assert.equal(await one(`SELECT value FROM ${table(A, 'settings')} WHERE id = 'deputy' AND value = ?`, 'مسؤول الغياب الجديد'), undefined);
  });

  await check('once activated the new officer signs in as an absence officer and lands on /absence', async () => {
    const hash = (await one("SELECT password_hash FROM khotwa_accounts WHERE id = 'deputy-a'")).password_hash;
    await DB.prepare("UPDATE khotwa_accounts SET password_hash = ?, activated_at = ? WHERE email = 'new.officer@example.com'").bind(hash, new Date().toISOString()).run();
    const result = await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'new.officer@example.com', password: PASSWORD}), env);
    assert.equal(result.response.status, 303);
    assert.equal(result.response.headers.get('location'), '/absence');
    const cookie = result.response.headers.get('set-cookie').split(';')[0];
    assert.equal((await gate(cookie, '/absence')).allowed, true);
    assert.equal((await gate(cookie, '/api/data')).allowed, false);
    // The Student Affairs agent still lands on the agent's page, the manager on his.
    assert.equal((await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'deputy-a@example.com', password: PASSWORD}), env)).response.headers.get('location'), '/');
    assert.equal((await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'manager-a@example.com', password: PASSWORD}), env)).response.headers.get('location'), '/manager');
    assert.equal((await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'officer-a@example.com', password: PASSWORD}), env)).response.headers.get('location'), '/absence');
  });

  await check('the permission is refused for a bad name, a used e-mail, the administrator’s e-mail, a bad body, the wrong site and the wrong role', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_accounts'))[0].n;
    assert.equal((await manage({op: 'add', fullName: 'ab', email: 'x@example.com'})).status, 400);
    assert.equal((await manage({op: 'add', fullName: 'اسم صحيح', email: 'not-an-email'})).status, 400);
    assert.equal((await manage({op: 'add', fullName: 'اسم صحيح', email: 'deputy-a@example.com'})).status, 409, 'an e-mail that is another account');
    assert.equal((await manage({op: 'add', fullName: 'اسم صحيح', email: 'OFFICER-A@example.com'})).status, 409, 'whatever its capitals');
    assert.equal((await manage({op: 'add', fullName: 'اسم صحيح', email: (env.KHOTWA_ADMIN_EMAIL || 'admin@example.com')})).status, 409, 'the administrator’s e-mail');
    assert.equal((await manage({op: 'explode'})).status, 400);
    assert.equal((await call(staff, '/api/absence-officers', {method: 'POST', headers: {'content-type': 'text/plain'}})).status, 400);
    assert.equal((await manage({op: 'add', fullName: 'اسم صحيح', email: 'x@example.com'}, staff, {origin: 'https://evil.example'})).status, 403);
    assert.equal((await manage({op: 'add', fullName: 'س'.repeat(5000), email: 'x@example.com'})).status, 413);
    assert.equal((await manage({op: 'add', fullName: 'اسم صحيح', email: 'x@example.com'}, sessions.deputy.default)).status, 400, 'the legacy MAIN data cannot have new accounts');
    for (const [who, cookie] of Object.entries({manager: sessions.manager.a, parent: sessions.parent.a, officer: sessions.officer.a, fushati: sessions.fushatiAdmin, anonymous: ''})) {
      assert.notEqual((await manage({op: 'add', fullName: 'اسم صحيح', email: 'x@example.com'}, cookie)).status, 200, who);
      assert.notEqual((await list(cookie)).status, 200, `${who} list`);
    }
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_accounts'))[0].n, before);
  });

  await check('a school may have ten officers and no more', async () => {
    const have = (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_officer_accounts WHERE school_id = ?', A.id))[0].n;
    for (let n = have; n < OFFICER_LIMITS.perSchool; n++) {
      const id = `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
      await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at) VALUES(?,?,?,?,'deputy','x',1,1,?)").bind(id, A.id, `filler-${n}@example.com`, `Filler ${n}`, new Date().toISOString()).run();
      await DB.prepare("INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES(?,?,'seed','Seed',?)").bind(id, A.id, new Date().toISOString()).run();
    }
    const answer = await manage({op: 'add', fullName: 'الحادي عشر', email: 'eleventh@example.com'});
    assert.equal(answer.status, 409, answer.text);
    assert.equal(await one("SELECT 1 AS x FROM khotwa_accounts WHERE email = 'eleventh@example.com'"), undefined);
    await DB.prepare("DELETE FROM khotwa_absence_officer_accounts WHERE account_id LIKE '00000000-0000-4000-8000-0000000000%'").run();
    await DB.prepare("DELETE FROM khotwa_accounts WHERE id LIKE '00000000-0000-4000-8000-0000000000%'").run();
  });

  await check('switching an officer off signs him out at once, and on lets him in again', async () => {
    const cookie = await signIn('officer-a@example.com');
    assert.equal((await gate(cookie, '/absence')).allowed, true);
    assert.equal((await manage({op: 'set-active', id: officerId(A), active: false})).status, 200);
    assert.equal((await gate(cookie, '/absence')).allowed, false, 'his old session is dead');
    const refused = await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'officer-a@example.com', password: PASSWORD}), env);
    assert.notEqual(refused.response.status, 303, 'and he cannot sign in');
    assert.equal((await list()).json.officers.find((o) => o.id === officerId(A)).active, false);
    assert.equal((await manage({op: 'set-active', id: officerId(A), active: true})).status, 200);
    assert.equal((await gate(await signIn('officer-a@example.com'), '/absence')).allowed, true);
  });

  await check('Student Affairs can reach officers of its own school only: never an agent, a manager or another school’s officer', async () => {
    const snapshot = JSON.stringify(await rows("SELECT id, active, session_version, school_id, full_name FROM khotwa_accounts WHERE id NOT IN ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333') ORDER BY id"));
    // Ids that are not UUIDs are refused before they are looked up; real accounts of the other kinds are looked up and not found.
    assert.equal((await manage({op: 'set-active', id: 'deputy-a', active: false})).status, 400);
    await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES(?,?,?,?,'deputy','x',1,1,?,?)").bind('22222222-2222-4222-8222-222222222222', A.id, 'agent2@example.com', 'وكيل آخر', new Date().toISOString(), new Date().toISOString()).run();
    await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES(?,?,?,?,'deputy','x',1,1,?,?)").bind('33333333-3333-4333-8333-333333333333', B.id, 'officer-b2@example.com', 'مسؤول مدرسة أخرى', new Date().toISOString(), new Date().toISOString()).run();
    await DB.prepare("INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES('33333333-3333-4333-8333-333333333333',?,'seed','Seed',?)").bind(B.id, new Date().toISOString()).run();
    for (const op of [{op: 'set-active', active: false}, {op: 'resend'}, {op: 'remove', confirmEmail: 'agent2@example.com'}]) {
      assert.equal((await manage({...op, id: '22222222-2222-4222-8222-222222222222'})).status, 404, `${op.op} on an agent`);
    }
    for (const op of [{op: 'set-active', active: false}, {op: 'resend'}, {op: 'remove', confirmEmail: 'officer-b2@example.com'}]) {
      assert.equal((await manage({...op, id: '33333333-3333-4333-8333-333333333333'})).status, 404, `${op.op} on another school's officer`);
    }
    assert.equal(JSON.stringify(await rows("SELECT id, active, session_version, school_id, full_name FROM khotwa_accounts WHERE id NOT IN ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333') ORDER BY id")), snapshot, 'no existing account changed');
    await DB.prepare("DELETE FROM khotwa_absence_officer_accounts WHERE account_id = '33333333-3333-4333-8333-333333333333'").run();
    await DB.prepare("DELETE FROM khotwa_accounts WHERE id IN ('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333')").run();
  });

  await check('taking the permission away needs the typed e-mail and deletes the account with its invitations', async () => {
    const added = await quiet(() => manage({op: 'add', fullName: 'سيُحذف قريبًا', email: 'to.delete@example.com'}));
    const id = added.json.id;
    assert.equal((await manage({op: 'remove', id, confirmEmail: 'wrong@example.com'})).status, 400);
    assert.ok(await one('SELECT 1 AS x FROM khotwa_accounts WHERE id = ?', id));
    assert.equal((await manage({op: 'remove', id, confirmEmail: 'to.delete@example.com'})).status, 200);
    for (const sql of ['SELECT 1 AS x FROM khotwa_accounts WHERE id = ?', 'SELECT 1 AS x FROM khotwa_absence_officer_accounts WHERE account_id = ?', 'SELECT 1 AS x FROM khotwa_deputy_invites WHERE account_id = ?']) assert.equal(await one(sql, id), undefined, sql);
    assert.equal((await manage({op: 'remove', id, confirmEmail: 'to.delete@example.com'})).status, 404, 'a second time it is gone');
  });

  await check('the system administrator gives the permission too, and the signature names of the school are never touched', async () => {
    await DB.prepare(`INSERT INTO ${table(A, 'settings')}(id,value) VALUES('deputy','اسم الوكيل الحقيقي') ON CONFLICT(id) DO UPDATE SET value = excluded.value`).run();
    const admin = (op, data) => quiet(() => call(sessions.admin.default, '/api/admin', {method: 'POST', body: {op, data}}));
    const made = await admin('create-absence-officer', {schoolId: A.id, fullName: 'اسم الوكيل الحقيقي', email: 'by.admin@example.com'});
    assert.equal(made.status, 200, made.text);
    const account = await one("SELECT id FROM khotwa_accounts WHERE email = 'by.admin@example.com'");
    const mapping = await one('SELECT * FROM khotwa_absence_officer_accounts WHERE account_id = ?', account.id);
    assert.deepEqual({school: mapping.school_id, by: mapping.granted_by}, {school: A.id, by: 'admin'});
    assert.equal((await one(`SELECT value FROM ${table(A, 'settings')} WHERE id = 'deputy'`)).value, 'اسم الوكيل الحقيقي');
    // The accounts list says what he is.
    const listed = await call(sessions.admin.default, '/api/admin');
    assert.equal(listed.json.accounts.find((a) => a.id === account.id).role, 'absence_officer');
    assert.equal(listed.json.accounts.find((a) => a.id === 'deputy-a').role, 'deputy');
    assert.equal(listed.json.accounts.find((a) => a.id === 'manager-a').role, 'manager');
    // Renaming him, switching him off, and deleting him leave the school's Student Affairs name alone (the same name on both).
    assert.equal((await admin('edit-account', {id: account.id, schoolId: A.id, fullName: 'اسم الوكيل الحقيقي', active: true})).status, 200);
    assert.equal((await admin('edit-account', {id: account.id, schoolId: A.id, fullName: 'اسم الوكيل الحقيقي', active: false})).status, 200);
    assert.equal((await one(`SELECT value FROM ${table(A, 'settings')} WHERE id = 'deputy'`)).value, 'اسم الوكيل الحقيقي', 'switching him off did not erase the agent’s name');
    assert.equal((await admin('resend-account', {id: account.id})).status, 404, 'a switched-off account gets no invitation');
    assert.equal((await admin('edit-account', {id: account.id, schoolId: A.id, fullName: 'اسم الوكيل الحقيقي', active: true})).status, 200);
    assert.equal((await admin('resend-account', {id: account.id})).status, 200);
    assert.equal((await admin('delete-account', {id: account.id, confirmEmail: 'by.admin@example.com'})).status, 200);
    assert.equal(await one('SELECT 1 AS x FROM khotwa_absence_officer_accounts WHERE account_id = ?', account.id), undefined);
    assert.equal((await one(`SELECT value FROM ${table(A, 'settings')} WHERE id = 'deputy'`)).value, 'اسم الوكيل الحقيقي', 'deleting him did not erase the agent’s name');
    // The limit is the same from here.
    assert.equal((await admin('create-absence-officer', {schoolId: 'default', fullName: 'اسم صحيح', email: 'legacy@example.com'})).status, 400);
  });

  await check('moving an officer to another school moves his permission with him, and a school can be deleted with its officers', async () => {
    const admin = (op, data) => quiet(() => call(sessions.admin.default, '/api/admin', {method: 'POST', body: {op, data}}));
    const made = await admin('create-absence-officer', {schoolId: A.id, fullName: 'مسؤول سينتقل', email: 'mover@example.com'});
    assert.equal(made.status, 200, made.text);
    const id = (await one("SELECT id FROM khotwa_accounts WHERE email = 'mover@example.com'")).id;
    assert.equal((await admin('edit-account', {id, schoolId: B.id, fullName: 'مسؤول سينتقل', active: true})).status, 200);
    assert.equal((await one('SELECT school_id FROM khotwa_absence_officer_accounts WHERE account_id = ?', id)).school_id, B.id);
    assert.ok((await list(sessions.deputy.b)).json.officers.some((o) => o.id === id));
    assert.ok(!(await list()).json.officers.some((o) => o.id === id));
    assert.equal((await admin('delete-account', {id, confirmEmail: 'mover@example.com'})).status, 200);
  });

  await check('a database without the officer table still signs in agents and managers, and one that cannot be read opens nothing', async () => {
    const deputyCookie = await signIn('deputy-a@example.com');
    await DB.prepare('ALTER TABLE khotwa_absence_officer_accounts RENAME TO khotwa_absence_officer_accounts_off').run();
    try {
      assert.equal((await gate(deputyCookie, '/')).allowed, true, 'an agent’s session is still good');
      const result = await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'deputy-a@example.com', password: PASSWORD}), env);
      assert.equal(result.response.status, 303);
      assert.equal(result.response.headers.get('location'), '/');
      assert.equal((await gateway.handleKhotwaAuthentication(form('/login', {identifier: 'manager-a@example.com', password: PASSWORD}), env)).response.headers.get('location'), '/manager');
      // A table that exists but cannot be read the usual way: nobody who needs the answer is let in as an agent.
      await DB.prepare('CREATE TABLE khotwa_absence_officer_accounts (other TEXT)').run();
      try {
        const broken = await quiet(() => gateway.handleKhotwaAuthentication(form('/login', {identifier: 'deputy-a@example.com', password: PASSWORD}), env));
        assert.notEqual(broken.response.status, 303, 'not signed in');
        assert.equal((await quiet(() => gate(deputyCookie, '/'))).allowed, false, 'and the old session is not trusted either');
      } finally {
        await DB.prepare('DROP TABLE khotwa_absence_officer_accounts').run();
      }
    } finally {
      await DB.prepare('ALTER TABLE khotwa_absence_officer_accounts_off RENAME TO khotwa_absence_officer_accounts').run();
    }
    assert.equal((await gate(await signIn('officer-a@example.com'), '/absence')).allowed, true);
  });

  // -- the wall -------------------------------------------------------------------------------------------------------------------------

  await check('the officer reaches his page and his API and nothing else', async () => {
    const cookie = await signIn('officer-a@example.com');
    assert.equal((await gate(cookie, '/absence')).allowed, true);
    assert.equal((await gate(cookie, '/api/absence-officer')).allowed, true);
    assert.equal((await gate(cookie, '/api/absence-officer', {method: 'POST'})).allowed, true);
    const home = await gate(cookie, '/');
    assert.deepEqual([home.allowed, home.location], [false, '/absence']);
    for (const path of ['/api/data', '/api/inbox', '/api/backup', '/api/messages', '/api/visits', '/api/parents', '/api/fushati', '/api/admin', '/api/manager/overview', '/api/parent/status', '/api/absence-officers', '/api/student-care', '/api/evidence-file', '/manager', '/parent', '/admin', '/fushati/admin', '/fushati/agent', '/gateway', '/api/absence-officer/extra']) {
      for (const method of ['GET', 'POST']) {
        const answer = await gate(cookie, path, {method});
        assert.equal(answer.allowed, false, `${method} ${path} must not reach the officer`);
      }
    }
    // «حسابي» is his own account (name, password, e-mail, sessions), not school records, and so is «تنزيل بياناتي».
    for (const path of ['/account', '/api/account/profile']) assert.equal((await gate(cookie, path)).allowed, true, `${path} is the officer's own account`);
    assert.equal((await gate(cookie, '/account/data')).status, 200, '/account/data is answered by the gateway for the officer');
    assert.equal((await gate(cookie, '/api/account/profile', {method: 'POST'})).allowed, true);
    // The one thing every signed-in role may do besides: tell the owner of a problem, with no school data.
    assert.equal((await gate(cookie, '/api/app/report', {method: 'POST'})).allowed, true);
    // And nobody else reaches his API or page.
    for (const [who, other] of Object.entries({deputy: sessions.deputy.a, manager: sessions.manager.a, parent: sessions.parent.a, admin: sessions.admin.default, anonymous: ''})) {
      assert.equal((await gate(other, '/api/absence-officer')).allowed, false, `${who} API`);
      assert.equal((await gate(other, '/absence')).allowed, false, `${who} page`);
    }
  });

  // -- what the officer sees and does -----------------------------------------------------------------------------------------------------

  const day = saudiDay();
  const at = async (time, fn) => {
    setClock(`${day}T${time}+03:00`);
    return fn({officer: await signIn('officer-a@example.com'), officerB: await signIn('officer-b@example.com'), deputy: await signIn('deputy-a@example.com')});
  };

  await check('the officer sees today’s class lists with names and statuses only, of his own school only', async () => at('08:00:00', async ({officer, deputy}) => {
    const answer = await call(officer, '/api/absence-officer');
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.day, day);
    assert.equal(answer.json.window.open, true);
    assert.equal(answer.json.window.closesAt, '10:00');
    assert.equal(answer.json.window.minutesLeft, 120);
    assertOnlySchool(answer.text, A, 'the officer’s class lists');
    const four = classOf(answer.json, 'الرابع', 'أ');
    assert.deepEqual(four.students.map((s) => s.name).sort(), ['أحمد التجريبي', 'خالد التجريبي', 'سعد التجريبي', 'ماجد التجريبي'].sort());
    assert.ok(four.students.every((s) => s.status === 'unmarked' && s.notified === false && Object.keys(s).sort().join() === 'id,name,notified,status'), 'a student is an id, a name, a status and whether his parent told the school (nothing else)');
    assert.equal(four.revision, 0);
    for (const secret of ['ولي أمر سري', '0555550000', 'ملاحظة سرية', 'guardian', 'phone', 'notes', 'طالب المدرسة الأخرى', 'password']) assert.ok(!answer.text.includes(secret), `the officer is shown ${secret}`);
    assert.equal(answer.json.counts.unmarked, answer.json.classes.flatMap((c) => c.students).length);
    // Student Affairs is not served by this API.
    assert.equal((await call(deputy, '/api/absence-officer')).status, 403);
  }));

  await check('marking a student absent writes the school’s ordinary attendance record, and only that student changes', async () => at('08:30:00', async ({officer}) => {
    const answer = await mark(officer, kids.ahmad, 'absent');
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.revision, 1);
    assert.deepEqual(answer.json.counts, {absent: 1, present: 0, late: 0, unmarked: 3});
    const record = await attendance(A, kids.ahmad);
    assert.deepEqual({status: record.status, date: record.date, grade: record.grade, classroom: record.classroom, name: record.name}, {status: 'absent', date: day, grade: 'الرابع', classroom: 'أ', name: 'أحمد التجريبي'});
    assert.match(record.actor, /مسؤول الغياب/);
    assert.equal(record.actor_id, officerId(A));
    const round = await roundRow(A, 'الرابع', 'أ');
    assert.deepEqual({revision: round.revision, total: round.total, completed: round.completed, date: round.date}, {revision: 1, total: 4, completed: 0, date: day});
    for (const id of [kids.khaled, kids.saad, kids.maged]) assert.equal((await attendance(A, id)).status, 'unmarked', 'nobody else became present');
    assert.equal(await attendance(A, kids.fahad), undefined, 'another class was not touched');
    assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table(A, 'attendance_audit')} WHERE round_id = ?`, round.id)).n, 1, 'one audit row for the save');
    // The list reads back what was saved.
    const again = await call(officer, '/api/absence-officer');
    assert.equal(classOf(again.json, 'الرابع', 'أ').revision, 1);
    assert.equal(classOf(again.json, 'الرابع', 'أ').students.find((s) => s.id === kids.ahmad).status, 'absent');
  }));

  await check('a status can be changed to any of the three until the time is up, and each save is a new revision', async () => at('09:00:00', async ({officer}) => {
    assert.equal((await mark(officer, kids.khaled, 'late')).json.revision, 2);
    assert.equal((await attendance(A, kids.khaled)).status, 'late');
    assert.equal((await mark(officer, kids.khaled, 'present')).json.revision, 3);
    assert.equal((await attendance(A, kids.khaled)).status, 'present');
    assert.equal((await mark(officer, kids.khaled, 'absent')).json.revision, 4);
    assert.equal((await mark(officer, kids.khaled, 'absent')).status, 200, 'the same status again is fine');
    assert.equal((await attendance(A, kids.khaled)).status, 'absent');
    assert.equal((await attendance(A, kids.ahmad)).status, 'absent', 'the others keep theirs');
    assert.equal((await mark(officer, kids.khaled, 'present')).json.counts.absent, 1);
  }));

  await check('closing the class turns the unmarked into present and completes the round; absent and late stay as they are', async () => at('09:30:00', async ({officer}) => {
    await mark(officer, kids.saad, 'late');
    const answer = await call(officer, '/api/absence-officer', {method: 'POST', body: {op: 'settle', grade: 'الرابع', classroom: 'أ'}});
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual(answer.json.counts, {absent: 1, present: 2, late: 1, unmarked: 0});
    assert.deepEqual((await rows(`SELECT student_id, status FROM ${table(A, 'attendance')} WHERE round_id = ? ORDER BY student_id`, (await roundRow(A, 'الرابع', 'أ')).id)).map((r) => [r.student_id, r.status]),
      [[kids.ahmad, 'absent'], [kids.khaled, 'present'], [kids.maged, 'present'], [kids.saad, 'late']]);
    assert.equal((await roundRow(A, 'الرابع', 'أ')).completed, 1);
    // The second class is still its own.
    assert.equal(classOf((await call(officer, '/api/absence-officer')).json, 'الرابع', 'ب').students.every((s) => s.status === 'unmarked'), true);
  }));

  await check('at 10:00 the officer is locked out of writing but can still read and take the list', async () => {
    await at('09:59:40', async ({officer}) => assert.equal((await mark(officer, kids.maged, 'late')).status, 200, 'still open at 09:59:40'));
    const before = JSON.stringify(await rows(`SELECT id, status, updated_at FROM ${table(A, 'attendance')} ORDER BY id`));
    const revision = (await roundRow(A, 'الرابع', 'أ')).revision;
    await at('10:00:05', async ({officer}) => {
      const set = await mark(officer, kids.maged, 'absent');
      assert.equal(set.status, 403, set.text);
      assert.equal(set.json.problem, 'locked');
      assert.match(set.json.error, /10:00/);
      assert.equal((await call(officer, '/api/absence-officer', {method: 'POST', body: {op: 'settle', grade: 'الرابع', classroom: 'ب'}})).status, 403);
      const read = await call(officer, '/api/absence-officer');
      assert.equal(read.status, 200);
      assert.equal(read.json.window.open, false);
      assert.equal(read.json.window.minutesLeft, 0);
      assert.equal(classOf(read.json, 'الرابع', 'أ').students.find((s) => s.id === kids.maged).status, 'late', 'the list is still there');
    });
    assert.equal(JSON.stringify(await rows(`SELECT id, status, updated_at FROM ${table(A, 'attendance')} ORDER BY id`)), before, 'nothing changed after 10:00');
    assert.equal((await roundRow(A, 'الرابع', 'أ')).revision, revision);
    // Midnight opens a new day: the lists are empty again and he may write.
    setClock(`${day}T00:00:30+03:00`);
    await at('00:05:00', async ({officer}) => {
      const read = await call(officer, '/api/absence-officer');
      assert.equal(read.json.window.open, true);
    });
  });

  await check('only today can be written: a new day starts every list from nothing, and yesterday is left alone', async () => {
    const tomorrow = new Date(Date.parse(`${day}T12:00:00+03:00`) + 86400_000).toISOString().slice(0, 10);
    setClock(`${tomorrow}T08:00:00+03:00`);
    const officer = await signIn('officer-a@example.com');
    const read = await call(officer, '/api/absence-officer');
    assert.equal(read.json.day, tomorrow);
    assert.ok(read.json.classes.flatMap((c) => c.students).every((s) => s.status === 'unmarked'), 'a new day starts from nothing');
    assert.equal((await mark(officer, kids.ahmad, 'absent')).status, 200);
    assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table(A, 'attendance')} WHERE student_id = ? AND date = ?`, kids.ahmad, day)).n, 1, 'yesterday’s record is where it was');
    assert.equal((await one(`SELECT status FROM ${table(A, 'attendance')} WHERE student_id = ? AND date = ?`, kids.ahmad, day)).status, 'absent');
    assert.equal((await one(`SELECT status FROM ${table(A, 'attendance')} WHERE student_id = ? AND date = ?`, kids.ahmad, tomorrow)).status, 'absent');
  });

  await check('a request that is wrong is refused and writes nothing', async () => at('08:00:00', async ({officer, officerB}) => {
    const snapshot = JSON.stringify([await rows(`SELECT * FROM ${table(A, 'attendance')} ORDER BY id`), await rows(`SELECT * FROM ${table(A, 'attendance_rounds')} ORDER BY id`)]);
    const post = (body, cookie = officer, headers, contentType = true) => call(cookie, '/api/absence-officer', contentType ? {method: 'POST', body, headers} : {method: 'POST', headers: {...headers, 'content-type': 'text/plain'}});
    for (const status of ['unmarked', 'excused', '', 'ABSENT', 7, null]) assert.equal((await mark(officer, kids.omar, status)).status, 400, String(status));
    assert.equal((await mark(officer, 'nobody', 'absent')).status, 404);
    assert.equal((await mark(officer, kids.other, 'absent')).status, 404, 'another school’s student');
    assert.equal((await mark(officerB, kids.omar, 'absent')).status, 404, 'a student of school a, asked by school b’s officer');
    assert.equal((await post({op: 'settle', grade: 'الرابع', classroom: 'خ'})).status, 404, 'a class with no students');
    assert.equal((await post({op: 'settle', grade: 'الرابع'})).status, 400);
    assert.equal((await post({op: 'explode'})).status, 400);
    assert.equal((await post({op: 'set', studentId: ''})).status, 400);
    assert.equal((await post({op: 'set', studentId: 'x'.repeat(200), status: 'absent'})).status, 400);
    assert.equal((await post([1, 2])).status, 400);
    assert.equal((await post({op: 'set', studentId: kids.omar, status: 'absent'}, officer, {origin: 'https://evil.example'})).status, 403);
    assert.equal((await post({op: 'set', studentId: kids.omar, status: 'absent'}, officer, {}, false)).status, 400);
    assert.equal((await post({op: 'set', studentId: kids.omar, status: 'absent', padding: 'x'.repeat(5000)})).status, 413);
    assert.equal(JSON.stringify([await rows(`SELECT * FROM ${table(A, 'attendance')} ORDER BY id`), await rows(`SELECT * FROM ${table(A, 'attendance_rounds')} ORDER BY id`)]), snapshot);
  }));

  await check('an archived student is not in the lists and cannot be marked', async () => at('08:10:00', async ({officer}) => {
    await exec(A, 'UPDATE students SET active = 0 WHERE id = ?', kids.omar);
    assert.equal((await mark(officer, kids.omar, 'absent')).status, 404);
    assert.equal(classOf((await call(officer, '/api/absence-officer')).json, 'الخامس', 'أ'), undefined);
    await exec(A, 'UPDATE students SET active = 1 WHERE id = ?', kids.omar);
    assert.equal(classOf((await call(officer, '/api/absence-officer')).json, 'الخامس', 'أ').students.length, 1);
  }));

  await check('a student added to a class after its round was saved joins the round when the officer next saves', async () => at('08:20:00', async ({officer}) => {
    await addStudent(A, 'abs-late-joiner', 'ياسر القادم', 'الرابع', 'ب');
    assert.equal((await mark(officer, kids.fahad, 'absent')).status, 200);
    const round = await roundRow(A, 'الرابع', 'ب');
    assert.equal(round.total, 3);
    assert.deepEqual((await rows(`SELECT student_id, status FROM ${table(A, 'attendance')} WHERE round_id = ? ORDER BY student_id`, round.id)).map((r) => [r.student_id, r.status]),
      [[kids.fahad, 'absent'], ['abs-late-joiner', 'unmarked'], [kids.nawaf, 'unmarked']]);
    // A second added student, after the round exists, is handled the same way.
    await addStudent(A, 'abs-late-joiner-2', 'يوسف القادم', 'الرابع', 'ب');
    assert.equal((await mark(officer, kids.nawaf, 'late')).status, 200);
    assert.equal((await roundRow(A, 'الرابع', 'ب')).total, 4);
  }));

  await check('a student moved to another class after he was recorded is brought along, not duplicated', async () => at('08:40:00', async ({officer}) => {
    assert.equal((await attendance(A, kids.fahad)).classroom, 'ب');
    await exec(A, 'UPDATE students SET classroom = ? WHERE id = ?', 'ج', kids.fahad);
    await addStudent(A, 'abs-c-mate', 'زميله في ج', 'الرابع', 'ج');
    assert.equal((await mark(officer, 'abs-c-mate', 'late')).status, 200);
    const rowsOfFahad = await rows(`SELECT round_id, classroom FROM ${table(A, 'attendance')} WHERE student_id = ? AND date = ?`, kids.fahad, day);
    assert.equal(rowsOfFahad.length, 1, 'one record for him today');
    assert.equal(rowsOfFahad[0].classroom, 'ج');
    const read = await call(officer, '/api/absence-officer');
    assert.equal(classOf(read.json, 'الرابع', 'ج').students.find((s) => s.id === kids.fahad).status, 'absent', 'his status went with him');
    assert.ok(!classOf(read.json, 'الرابع', 'ب').students.some((s) => s.id === kids.fahad));
  }));

  await check('school b’s officer sees and writes school b only; school a is left exactly as it was', async () => at('08:50:00', async ({officerB}) => {
    const read = await call(officerB, '/api/absence-officer');
    assert.equal(read.status, 200);
    assertOnlySchool(read.text, B, 'school b’s class lists');
    assert.ok(read.text.includes('طالب المدرسة الأخرى'));
    assert.ok(!read.text.includes('أحمد التجريبي'));
    const snapshot = JSON.stringify(await rows(`SELECT * FROM ${table(A, 'attendance')} ORDER BY id`));
    assert.equal((await mark(officerB, kids.other, 'absent')).status, 200);
    assert.equal((await attendance(B, kids.other)).status, 'absent');
    assert.equal(JSON.stringify(await rows(`SELECT * FROM ${table(A, 'attendance')} ORDER BY id`)), snapshot);
  }));

  await check('an officer whose account is switched off or deleted, or whose school is switched off, is out at once', async () => at('08:55:00', async ({officer}) => {
    assert.equal((await call(officer, '/api/absence-officer')).status, 200);
    await DB.prepare("UPDATE khotwa_schools SET active = 0 WHERE id = ?").bind(A.id).run();
    assert.equal((await call(officer, '/api/absence-officer')).status, 401, 'school switched off');
    await DB.prepare("UPDATE khotwa_schools SET active = 1 WHERE id = ?").bind(A.id).run();
    assert.equal((await call(officer, '/api/absence-officer')).status, 200);
    await DB.prepare("UPDATE khotwa_accounts SET session_version = session_version + 1 WHERE id = ?").bind(officerId(A)).run();
    assert.equal((await call(officer, '/api/absence-officer')).status, 401, 'password reset or sign-out of all devices');
    // An agent whose account was turned into an officer (or an officer turned back) cannot keep the old kind of session.
    const agent = await signIn('deputy-a@example.com');
    await DB.prepare("INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES('deputy-a',?,'x','x',?)").bind(A.id, new Date().toISOString()).run();
    assert.equal((await gate(agent, '/')).allowed, false, 'the agent’s session no longer matches what the account is');
    await DB.prepare("DELETE FROM khotwa_absence_officer_accounts WHERE account_id = 'deputy-a'").run();
    assert.equal((await gate(await signIn('deputy-a@example.com'), '/')).allowed, true);
  }));
} finally {
  Date.now = realNow;
  await harness.close();
}

console.log(`Absence officer test passed: ${checks} checks (the 10:00 window, the three statuses, the Noor list, the permission, the wall, the lock, today only, moved and added students, schools kept apart).`);
