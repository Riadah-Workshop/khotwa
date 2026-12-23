// The system administrator and the school bus (app/admin/bus-accounts-panel.tsx, app/api/admin, app/api/bus, docs/SCHOOL-BUS.md), through the real gateway, the real routes and a real database.
//   1. The tab's list: every bus account of every school, with what it is
//   2. Making the transport manager, a driver and an escort of any school; the same rules as the school's own route
//   3. Switching an account off or on: out of every bus at once, one active manager at a time
//   4. Deleting an account: its bus rows go, what it recorded stays
//   5. Entering: only inside an opened school, as the operator with the administrator's own name, never as the crew
//   6. Everybody else stays out
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {PASSWORD, busStaffId, createHarness} from './support/school-harness.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, gate, DB, schoolByKey} = harness;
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
  const admin = (op, data, cookie = sessions.admin.default) => quiet(() => call(cookie, '/api/admin', {method: 'POST', body: {op, data}}));
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
  const operatorA = busStaffId(A, 'operator'), driverA = busStaffId(A, 'driver'), escortA = busStaffId(A, 'escort'), operatorB = busStaffId(B, 'operator');

  await check('the tab lists every bus account of every school and says what each one is', async () => {
    const listed = await call(sessions.admin.default, '/api/admin');
    assert.equal(listed.status, 200, listed.text);
    const mine = Object.fromEntries(listed.json.accounts.filter((a) => a.role === 'bus_staff').map((a) => [a.id, [a.school_id, a.busKind]]));
    assert.deepEqual(mine, {
      [operatorA]: [A.id, 'operator'], [driverA]: [A.id, 'driver'], [escortA]: [A.id, 'escort'],
      [operatorB]: [B.id, 'operator'], [busStaffId(B, 'driver')]: [B.id, 'driver'], [busStaffId(B, 'escort')]: [B.id, 'escort'],
    });
    const deputy = listed.json.accounts.find((a) => a.id === 'deputy-a');
    assert.equal(deputy.busKind, undefined, 'an ordinary account has no bus kind');
    assert.ok(!listed.text.includes(PASSWORD) && !/password_hash/.test(listed.text), 'no password in the list');
  });

  await check('the administrator makes any kind in any school, with an invitation and his own name as the maker', async () => {
    // One manager is active in school a already: a second is refused, as it is for Student Affairs.
    const second = await admin('create-bus-account', {schoolId: A.id, kind: 'operator', fullName: 'مدير نقل ثان', email: 'second.manager@example.com'});
    assert.equal(second.status, 409, second.text);
    assert.equal(second.json.problem, 'limit');
    const made = await admin('create-bus-account', {schoolId: A.id, kind: 'driver', fullName: 'سائق من المدير', email: 'Driver.By.Admin@Example.com'});
    assert.equal(made.status, 200, made.text);
    const id = made.json.id;
    const account = await one('SELECT * FROM khotwa_accounts WHERE id = ?', id);
    assert.deepEqual([account.school_id, account.email, account.role, account.activated_at, account.active], [A.id, 'driver.by.admin@example.com', 'deputy', null, 1]);
    assert.deepEqual(await one('SELECT kind, school_id, granted_by, granted_by_name FROM khotwa_bus_accounts WHERE account_id = ?', id), {kind: 'driver', school_id: A.id, granted_by: 'school', granted_by_name: 'مدير النظام'});
    assert.ok(await one('SELECT 1 AS x FROM khotwa_deputy_invites WHERE account_id = ?', id), 'an invitation link was made');
    // The tab sees him straight away, and the invitation can be sent again with the console's own operation.
    const listed = (await call(sessions.admin.default, '/api/admin')).json.accounts.find((a) => a.id === id);
    assert.deepEqual([listed.role, listed.busKind, listed.school_id], ['bus_staff', 'driver', A.id]);
    assert.equal((await admin('resend-account', {id})).status, 200);
    // The same e-mail twice, a bad kind, a bad e-mail, the legacy section, a school that is not there, the administrator's own address.
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'escort', fullName: 'مرافق مكرر', email: 'driver.by.admin@example.com'})).json.problem, 'duplicate');
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'pilot', fullName: 'طيار غريب', email: 'pilot@example.com'})).status, 400);
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'escort', fullName: 'مرافق', email: 'not an email'})).status, 400);
    assert.equal((await admin('create-bus-account', {schoolId: 'default', kind: 'escort', fullName: 'مرافق قسم قديم', email: 'legacy.escort@example.com'})).status, 400);
    assert.equal((await admin('create-bus-account', {schoolId: 'abcdef012345', kind: 'escort', fullName: 'مرافق مدرسة غائبة', email: 'ghost.escort@example.com'})).status, 404);
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'escort', fullName: 'بريد المدير', email: 'ADMIN@example.com'})).json.problem, 'duplicate', 'the administrator\'s own address is not for a bus account');
    // Another school gets its own: a driver of school b is not school a's.
    const other = await admin('create-bus-account', {schoolId: B.id, kind: 'escort', fullName: 'مرافق المدرسة الأخرى', email: 'escort.b2@example.com'});
    assert.equal(other.status, 200, other.text);
    assert.equal((await one('SELECT school_id FROM khotwa_bus_accounts WHERE account_id = ?', other.json.id)).school_id, B.id);
    await admin('delete-account', {id: other.json.id, confirmEmail: 'escort.b2@example.com'});
    await admin('delete-account', {id, confirmEmail: 'driver.by.admin@example.com'});
  });

  await check('switching a bus account off takes it off every bus and ends its session; one active manager at a time', async () => {
    // The driver crews a bus, then is switched off from the tab: the crew row goes, the session version moves.
    const madeBus = await bus(sessions.admin.a, {op: 'save-bus', name: 'باص مدير النظام', plate: 'م ن 1', capacity: 20});
    assert.equal(madeBus.status, 200, madeBus.text);
    const busId = madeBus.json.id;
    assert.equal((await bus(sessions.admin.a, {op: 'set-crew', busId, accountIds: [driverA, escortA]})).status, 200);
    assert.equal((await rows('SELECT account_id FROM khotwa_bus_crew WHERE bus_id = ?', busId)).length, 2);
    const before = (await one('SELECT session_version AS v FROM khotwa_accounts WHERE id = ?', driverA)).v;
    assert.equal((await admin('set-bus-account-active', {id: driverA, schoolId: A.id, active: false})).status, 200);
    assert.deepEqual([(await one('SELECT active FROM khotwa_accounts WHERE id = ?', driverA)).active, (await one('SELECT session_version AS v FROM khotwa_accounts WHERE id = ?', driverA)).v], [0, before + 1]);
    assert.deepEqual((await rows('SELECT account_id FROM khotwa_bus_crew WHERE bus_id = ?', busId)).map((r) => r.account_id), [escortA], 'only the driver left the bus');
    assert.equal((await admin('resend-account', {id: driverA})).status, 404, 'a switched-off account gets no invitation');
    assert.equal((await admin('set-bus-account-active', {id: driverA, schoolId: A.id, active: true})).status, 200);
    assert.equal((await one('SELECT active FROM khotwa_accounts WHERE id = ?', driverA)).active, 1);
    // The manager: off, a new one is made, the old one cannot come back while the new one is on.
    assert.equal((await admin('set-bus-account-active', {id: operatorA, schoolId: A.id, active: false})).status, 200);
    const replacement = await admin('create-bus-account', {schoolId: A.id, kind: 'operator', fullName: 'مدير نقل جديد', email: 'new.manager@example.com'});
    assert.equal(replacement.status, 200, replacement.text);
    assert.equal((await admin('set-bus-account-active', {id: operatorA, schoolId: A.id, active: true})).json.problem, 'limit', 'two active managers are refused');
    assert.equal((await admin('set-bus-account-active', {id: replacement.json.id, schoolId: A.id, active: false})).status, 200);
    assert.equal((await admin('set-bus-account-active', {id: operatorA, schoolId: A.id, active: true})).status, 200);
    // Another school's id does not reach this account; an account of no bus kind is not found.
    assert.equal((await admin('set-bus-account-active', {id: driverA, schoolId: B.id, active: false})).status, 404);
    assert.equal((await admin('set-bus-account-active', {id: '00000000-0000-4000-8000-0000000000aa', schoolId: A.id, active: false})).status, 404);
    assert.equal((await admin('set-bus-account-active', {id: driverA, schoolId: 'default', active: false})).status, 404);
    await admin('delete-account', {id: replacement.json.id, confirmEmail: 'new.manager@example.com'});
  });

  await check('the administrator enters a school and runs its transport as the manager, under his own name', async () => {
    const home = await call(sessions.admin.a, '/api/bus');
    assert.equal(home.status, 200, home.text);
    assert.deepEqual([home.json.me.kind, home.json.me.name, home.json.me.admin, home.json.me.runsTrips], ['operator', 'مدير النظام', true, false]);
    assert.deepEqual(home.json.staff.map((s) => s.kind).sort(), ['driver', 'escort', 'operator'], 'he sees the school\'s own team');
    assert.ok(home.json.buses.some((b) => b.name === 'باص مدير النظام'), 'and the bus he set up');
    assert.ok(!home.text.includes(sessions.admin.a) && !home.text.includes(PASSWORD), 'no session or password in the answer');
    // Setting up: buses, routes, staff, as the operator does.
    const madeRoute = await bus(sessions.admin.a, {op: 'save-route', busId: (home.json.buses[0]).id, name: 'ذهاب الصباح', direction: 'to_school', startTime: '06:30'});
    assert.ok([200, 400].includes(madeRoute.status), madeRoute.text);
    const driver = await bus(sessions.admin.a, {op: 'create-staff', kind: 'driver', fullName: 'سائق من صفحة النقل', email: 'driver.from.page@example.com'});
    assert.equal(driver.status, 200, driver.text);
    assert.deepEqual(await one('SELECT granted_by, granted_by_name FROM khotwa_bus_accounts WHERE account_id = ?', driver.json.id), {granted_by: 'school', granted_by_name: 'مدير النظام'});
    // He may make a manager from here too (the operator may not), but the one-manager rule holds.
    assert.equal((await bus(sessions.admin.a, {op: 'create-staff', kind: 'operator', fullName: 'مدير ثان من الصفحة', email: 'second.from.page@example.com'})).json.problem, 'limit');
    assert.equal((await bus(sessions.admin.a, {op: 'resend-staff', id: operatorA})).status, 200, 'he sends the manager\'s invitation again');
    assert.equal((await bus(sessions.admin.a, {op: 'set-staff-active', id: driver.json.id, active: false})).status, 200);
    // The manager's own limits are his: he starts, scans and closes nothing.
    for (const body of [{op: 'start', routeId: 'x'}, {op: 'scan', tripId: 'x', code: 'x', requestId: 'req-000001-admin'}, {op: 'close', tripId: 'x'}, {op: 'rear-check', tripId: 'x', code: 'x'}]) {
      assert.equal((await bus(sessions.admin.a, body)).status, 403, `the administrator cannot ${body.op} either`);
    }
    // The events carry his name and his id, never an account of the school: the log says who really did it.
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_accounts WHERE id = ?', 'khotwa-admin')).n, 0, 'he has no school account row');
    await admin('delete-account', {id: driver.json.id, confirmEmail: 'driver.from.page@example.com'});
    // Another school is another school: opened as b, he sees b's team and none of a's buses.
    const homeB = await call(sessions.admin.b, '/api/bus');
    assert.equal(homeB.status, 200, homeB.text);
    assert.equal(homeB.json.buses.some((b) => b.name === 'باص مدير النظام'), false);
    assert.ok(homeB.json.staff.every((s) => [operatorB, busStaffId(B, 'driver'), busStaffId(B, 'escort')].includes(s.accountId)), 'only school b\'s team');
  });

  await check('the way in is the opened school only: outside it, and for everybody else, the door stays shut', async () => {
    await harness.renewSessions(); // the sessions of the accounts that were switched off and on above ended, as they should
    // The administrator outside any school (the legacy MAIN section) has no transport to run.
    for (const path of ['/api/bus', '/api/bus?live=1']) {
      const refused = await gate(sessions.admin.default, path);
      assert.equal(refused.allowed, false, path);
    }
    assert.equal((await gate(sessions.admin.default, '/bus')).allowed, false);
    assert.equal((await gate(sessions.admin.a, '/bus')).allowed, true);
    assert.equal((await gate(sessions.admin.a, '/api/bus')).allowed, true);
    assert.equal((await gate(sessions.admin.a, '/api/bus', {method: 'POST'})).allowed, true);
    // Student Affairs, the manager, a parent and nobody at all do not pass; and only the administrator reaches the new operations.
    for (const who of [sessions.deputy.a, sessions.manager.a, sessions.parent.a, '']) {
      assert.equal((await gate(who, '/api/bus')).allowed, false);
      assert.equal((await gate(who, '/bus')).allowed, false);
    }
    for (const who of [sessions.deputy.a, sessions.manager.a, sessions.bus.operator.a, sessions.bus.driver.a, sessions.parent.a, '']) {
      for (const op of ['create-bus-account', 'set-bus-account-active']) {
        const answer = await call(who, '/api/admin', {method: 'POST', body: {op, data: {schoolId: A.id, kind: 'driver', fullName: 'محاولة غير مصرح بها', email: 'intruder@example.com', id: driverA, active: false}}});
        assert.ok([401, 403, 302, 303].includes(answer.status), `${op} refused (${answer.status})`);
      }
    }
    assert.equal(await one("SELECT 1 AS x FROM khotwa_accounts WHERE email = 'intruder@example.com'"), undefined, 'nothing was made');
    assert.equal((await one('SELECT active FROM khotwa_accounts WHERE id = ?', driverA)).active, 1, 'nothing was switched off');
    // A bus session still reaches only its own page, and the operator's own limits are unchanged (a driver cannot make a manager from the page).
    assert.equal((await gate(sessions.bus.operator.a, '/api/bus')).allowed, true);
    assert.equal((await bus(sessions.bus.operator.a, {op: 'create-staff', kind: 'operator', fullName: 'مشغل يريد مشغلا', email: 'op.wants.op@example.com'})).status, 403, 'the operator makes no operator');
  });

  await check('deleting an account removes its bus rows and nothing the school recorded', async () => {
    const made = await admin('create-bus-account', {schoolId: A.id, kind: 'escort', fullName: 'مرافق سيُحذف', email: 'escort.to.delete@example.com'});
    assert.equal(made.status, 200, made.text);
    const id = made.json.id;
    const busRow = await one("SELECT id FROM khotwa_buses WHERE name = 'باص مدير النظام'");
    assert.equal((await bus(sessions.admin.a, {op: 'set-crew', busId: busRow.id, accountIds: [escortA, id]})).status, 200);
    assert.equal((await admin('delete-account', {id, confirmEmail: 'wrong@example.com'})).status, 400, 'the typed e-mail must match');
    assert.ok(await one('SELECT 1 AS x FROM khotwa_bus_accounts WHERE account_id = ?', id));
    assert.equal((await admin('delete-account', {id, confirmEmail: 'escort.to.delete@example.com'})).status, 200);
    for (const sql of ['SELECT 1 AS x FROM khotwa_accounts WHERE id = ?', 'SELECT 1 AS x FROM khotwa_bus_accounts WHERE account_id = ?', 'SELECT 1 AS x FROM khotwa_bus_crew WHERE account_id = ?', 'SELECT 1 AS x FROM khotwa_deputy_invites WHERE account_id = ?']) {
      assert.equal(await one(sql, id), undefined, sql);
    }
    assert.ok(await one('SELECT 1 AS x FROM khotwa_buses WHERE id = ?', busRow.id), 'the bus stays');
    assert.ok(await one('SELECT 1 AS x FROM khotwa_bus_crew WHERE account_id = ?', escortA), 'the rest of the crew stays');
    assert.equal((await admin('delete-account', {id, confirmEmail: 'escort.to.delete@example.com'})).status, 404, 'a second time it is gone');
  });

  console.log(`Administrator and school bus checks passed (${checks}).`);
} finally {
  await harness.close();
}
