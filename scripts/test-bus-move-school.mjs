// School bus: moving a bus or a driver to another school of the same transport company (docs/SCHOOL-BUS.md «Moving a bus or a driver to another school», lib/bus-move.ts,
// `move-bus` and `move-driver` in /api/bus), through the real gateway, the real routes and a real database.
//   1. Who and where: only the office of a company school that works in both schools (the administrator, inside a school, in any two); only to a school of the same company
//   2. A bus: it appears under the new school only, with its readers (their keys keep working) and its papers; its routes, children and trips stay in the old school
//   3. A bus with its drivers: the company's drivers go with it and stay on it; the others are dropped from its crew
//   4. A driver: his own account is re-homed (one sign-in, the new school's page next time), a link is taken away and made, a link in the new school is folded into his own account
//   5. Refused: a trip that is open, a name taken in the new school, a person who is not a company driver, another school's account, an action switched off
import assert from 'node:assert/strict';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness, PASSWORD} from './support/school-harness.mjs';
import {newDeviceKey} from '../lib/bus-card.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; const warn = console.warn; console.error = process.env.DEBUG_BUS ? log : () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = log; console.warn = warn; } };

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, tenancy, schoolByKey, login, gateway} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
    const response = await serve(cookie, pathname, {method, body});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, headers: response.headers};
  };
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
  const read = (cookie, path = '/api/bus') => quiet(() => call(cookie, path));
  const admin = (body) => quiet(() => call(sessions.admin.default, '/api/admin/bus-companies', {method: 'POST', body}));
  const company = (cookie, body) => quiet(() => call(cookie, '/api/bus/company', {method: 'POST', body}));
  const cookieOf = (response) => response.headers.get('set-cookie')?.split(';')[0] ?? '';
  const form = (payload) => new Request('https://khotwa-test.example.com/login', {method: 'POST', headers: {origin: 'https://khotwa-test.example.com', 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(payload)});
  const signIn = async (identifier, password) => {
    const result = await quiet(() => gateway.handleKhotwaAuthentication(form({identifier, password}), env));
    const cookie = result.response?.headers.get('set-cookie');
    return {cookie: result.response?.status === 303 && cookie && !cookie.startsWith('__Host-khotwa_session=;') ? cookie.split(';')[0] : null};
  };
  const exec = (school, sql, ...params) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, () => tenancy.getTenantDb().prepare(sql).bind(...params).run());
  const files = new Map();
  env.BUCKET = {put: async (key, value) => { files.set(key, new Uint8Array(value)); }, get: async (key) => (files.has(key) ? {body: new Response(files.get(key)).body} : null), delete: async (key) => { files.delete(key); }};
  const paper = async (schoolId, subjectKind, subjectId, docKind, key) => {
    files.set(key, new Uint8Array([1]));
    await DB.prepare('INSERT INTO khotwa_bus_documents(id, school_id, subject_kind, subject_id, doc_kind, expires_on, file_key, file_name, file_mime, file_size, uploaded_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), schoolId, subjectKind, subjectId, docKind, '2028-01-01', key, 'paper.pdf', 'application/pdf', 1, '2026-12-01T00:00:00Z').run();
  };

  setClock('2026-12-29T04:30:00Z');
  await harness.renewSessions();
  const now = new Date().toISOString();
  const hash = (await one("SELECT password_hash FROM khotwa_accounts WHERE id = 'deputy-a'")).password_hash;
  const ownerId = 'c0c0c0c0-0000-4000-8000-0000000000a1';
  await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES(?,?,?,?,'deputy',?,1,1,?,?)").bind(ownerId, A.id, 'move-owner@example.com', 'مالك الشركة', hash, now, now).run();
  await DB.prepare("INSERT INTO khotwa_bus_accounts(account_id,school_id,kind,granted_by,granted_by_name,granted_at) VALUES(?,?,'owner','seed','Seed',?)").bind(ownerId, A.id, now).run();
  const operatorA = busStaffId(A, 'operator'), operatorB = busStaffId(B, 'operator'), driverB = busStaffId(B, 'driver'), escortA = busStaffId(A, 'escort');
  const owner = await login('/login', {email: 'move-owner@example.com', password: PASSWORD});
  const opA = sessions.bus.operator.a;
  const ids = {};
  const ID = {one: '1098765411', two: '1098765422', three: '1098765433', four: '1098765444'};
  const linkOf = (personId, school) => one('SELECT b.account_id AS id FROM khotwa_bus_accounts b WHERE b.linked_to = ? AND b.school_id = ?', personId, school.id);
  const accountRow = (id) => one('SELECT a.school_id AS account_school, a.session_version, b.school_id AS bus_school, b.company_id, b.linked_to FROM khotwa_accounts a JOIN khotwa_bus_accounts b ON b.account_id = a.id WHERE a.id = ?', id);
  const staffOf = async (cookie) => (await read(cookie)).json.staff;
  const busesOf = async (cookie) => (await read(cookie)).json.buses;

  // ---- the company: schools A and B, an owner, the operations manager, and four drivers ---------------------------------------------------------

  await check('a company of the two schools; the owner and the operations manager work in both; four drivers are made in school A and belong to the company', async () => {
    ids.company = (await admin({op: 'create', name: 'شركة النقل المتحدة'})).json.id;
    assert.equal((await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id]})).status, 200);
    for (const key of ['one', 'two', 'three', 'four']) {
      const made = await bus(opA, {op: 'create-staff', kind: 'driver', fullName: `سائق ${key}`, identifier: ID[key]});
      assert.equal(made.status, 200, made.text);
      ids[key] = made.json.id;
      ids[`${key}Password`] = made.json.generatedPassword;
    }
    // A driver the operations manager makes in a company school belongs to the company by himself; the owner and the operations manager that exist are joined.
    for (const accountId of [ownerId, operatorA]) assert.equal((await admin({op: 'attach', companyId: ids.company, accountId})).status, 200, accountId);
    for (const key of ['one', 'two', 'three', 'four']) assert.equal((await one('SELECT company_id FROM khotwa_bus_accounts WHERE account_id = ?', ids[key])).company_id, ids.company, key);
    assert.equal((await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id, B.id]})).status, 200);
    await DB.prepare('UPDATE khotwa_accounts SET active = 0 WHERE id = ?').bind(operatorB).run();
    assert.equal((await admin({op: 'sync', id: ids.company})).status, 200);
    assert.ok(await linkOf(ownerId, B) && await linkOf(operatorA, B), 'the owner and the operations manager have a link in B');
    const switched = await bus(owner, {op: 'switch-school', schoolId: B.id});
    ids.ownerB = cookieOf(switched);
    assert.equal(switched.status, 200, switched.text);
    const toB = await bus(opA, {op: 'switch-school', schoolId: B.id});
    ids.opB = cookieOf(toB);
    assert.ok(ids.ownerB && ids.opB);
    await exec(A, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', 'move-kid-a', 'طفل المدرسة القديمة', 'الأول', 'أ', 'ولي أمر', '0555550101', '', 1, '2026-01-01', '2026-01-01');
  });

  // ---- 1. Who and where ------------------------------------------------------------------------------------------------------------------

  await check('the choices of the move: the other schools of the company that the person works in; nothing for a driver; the administrator any', async () => {
    for (const [who, cookie] of [['operations manager', opA], ['owner', owner], ['administrator', sessions.admin.a]]) assert.deepEqual((await read(cookie)).json.moveTo.map((school) => school.schoolId), [B.id], who);
    assert.deepEqual((await read(ids.ownerB)).json.moveTo.map((school) => school.schoolId), [A.id], 'from school B the other way');
    assert.deepEqual((await read(sessions.bus.driver.a)).json.moveTo, [], 'a driver is not offered it');
    // An operations manager narrowed to school A works in no other school: nothing to move to, and the move is refused.
    assert.equal((await company(owner, {op: 'set-schools', accountId: operatorA, schoolIds: []})).status, 200);
    assert.deepEqual((await read(opA)).json.moveTo, []);
    const refused = await bus(opA, {op: 'move-bus', busId: 'x', toSchoolId: B.id});
    assert.ok(refused.status === 403 || refused.status === 404, String(refused.status));
    assert.equal((await company(owner, {op: 'set-scope-all', accountId: operatorA})).status, 200);
    assert.deepEqual((await read(opA)).json.moveTo.map((school) => school.schoolId), [B.id]);
    // His link in B was taken away and made again: the session he had in B ended, the new one is asked for.
    assert.equal((await read(ids.opB)).status, 401);
    ids.opB = cookieOf(await bus(opA, {op: 'switch-school', schoolId: B.id}));
    assert.equal((await read(ids.opB)).status, 200);
  });

  // ---- a bus with a route, a child, a reader, a paper and a crew ----------------------------------------------------------------------------

  await check('a bus in school A with a route, a child on it, a reader, a paper, a finished trip and a crew of a company driver and an escort', async () => {
    ids.bus = (await bus(opA, {op: 'save-bus', name: 'الحافلة السابعة', plate: 'م ن ه 7777', capacity: 26, make: 'toyota', type: 'coaster'})).json.id;
    const routeMade = await bus(opA, {op: 'save-route', busId: ids.bus, name: 'مسار الشمال', direction: 'to_school', plannedStart: '06:30'});
    assert.equal(routeMade.status, 200, routeMade.text);
    ids.route = routeMade.json.id;
    const stopMade = await bus(opA, {op: 'save-stop', routeId: ids.route, name: 'محطة الشمال', plannedTime: '06:40', lat: 24.7, lng: 46.7});
    assert.equal(stopMade.status, 200, stopMade.text);
    ids.stop = stopMade.json.id;
    { const rider = await bus(opA, {op: 'set-rider', routeId: ids.route, stopId: ids.stop, studentId: 'move-kid-a'}); assert.equal(rider.status, 200, rider.text); }
    assert.equal((await bus(opA, {op: 'set-crew', busId: ids.bus, accountIds: [ids.one, escortA]})).status, 200);
    ids.deviceId = crypto.randomUUID();
    const device = await newDeviceKey(ids.deviceId);
    ids.deviceKey = device.key;
    await DB.prepare('INSERT INTO khotwa_bus_devices(id, school_id, bus_id, name, mode, secret_hash, created_at, created_by) VALUES(?, ?, ?, ?, ?, ?, ?, ?)').bind(ids.deviceId, A.id, ids.bus, 'قارئ الباب', 'entry', device.secretHash, now, 'seed').run();
    await DB.prepare("UPDATE khotwa_buses SET read_by = 'readers' WHERE id = ?").bind(ids.bus).run();
    await paper(A.id, 'bus', ids.bus, 'bus_license', 'bus-docs/move-bus-license');
    await paper(A.id, 'driver', ids.one, 'iqama', 'bus-docs/move-driver-one-iqama');
    await DB.prepare("INSERT INTO khotwa_bus_trips(id, school_id, route_id, bus_id, direction, service_date, bus_name, route_name, status, started_at, started_by, started_by_name) VALUES(?, ?, ?, ?, 'to_school', '2026-12-28', 'الحافلة السابعة', 'مسار الشمال', 'closed', ?, ?, 'سائق')").bind('move-old-trip', A.id, ids.route, ids.bus, now, ids.one).run();
  });

  await check('refused: the same school, a school outside the company, a bad school, a driver, an action switched off, a name taken in the new school, an open trip', async () => {
    const body = (extra) => ({op: 'move-bus', busId: ids.bus, toSchoolId: B.id, ...extra});
    assert.equal((await bus(opA, body({toSchoolId: A.id}))).json.problem, 'same_school');
    assert.equal((await bus(opA, body({toSchoolId: 'aaaaaaaaaaaa'}))).status, 403, 'a school the person does not work in');
    assert.equal((await bus(sessions.admin.a, body({toSchoolId: 'aaaaaaaaaaaa'}))).json.problem, 'not_company', 'the administrator: a school outside the company');
    assert.equal((await bus(opA, body({toSchoolId: 'not a school'}))).status, 400);
    assert.ok((await bus(sessions.bus.driver.a, body({}))).status >= 400, 'a driver cannot');
    assert.equal((await bus(opA, body({busId: 'nothing'}))).status, 404);
    await DB.prepare("UPDATE khotwa_bus_accounts SET denied = 'fleet' WHERE account_id = ?").bind(operatorA).run();
    assert.equal((await bus(opA, body({}))).json.problem, 'cap_off', 'the owner switched the fleet off for him');
    await DB.prepare("UPDATE khotwa_bus_accounts SET denied = '' WHERE account_id = ?").bind(operatorA).run();
    // The same name in the new school.
    const twin = await bus(ids.opB, {op: 'save-bus', name: 'الحافلة السابعة', plate: 'ص ض ط 1111', capacity: 10});
    assert.equal(twin.status, 200, twin.text);
    assert.equal((await bus(opA, body({}))).json.problem, 'duplicate');
    assert.equal((await bus(ids.opB, {op: 'delete-bus', id: twin.json.id})).status, 200);
    // An open trip.
    await DB.prepare("UPDATE khotwa_bus_trips SET status = 'open', closed_at = '' WHERE id = 'move-old-trip'").run();
    const open = await bus(opA, body({}));
    assert.equal(open.status, 409, open.text);
    assert.equal(open.json.problem, 'trip_open');
    await DB.prepare("UPDATE khotwa_bus_trips SET status = 'closed' WHERE id = 'move-old-trip'").run();
    assert.equal((await one('SELECT school_id FROM khotwa_buses WHERE id = ?', ids.bus)).school_id, A.id, 'nothing moved');
  });

  // ---- 2. A bus ------------------------------------------------------------------------------------------------------------------------------

  await check('the bus moves to school B: it is listed under B only, with its reader and its paper; the route, the child and the trip stay in A (switched off)', async () => {
    const moved = await bus(opA, {op: 'move-bus', busId: ids.bus, toSchoolId: B.id});
    assert.equal(moved.status, 200, moved.text);
    assert.deepEqual([moved.json.routesOff, moved.json.children, moved.json.crewDropped], [1, 1, 2], 'one route off with one child; the crew places are dropped');
    assert.ok(!(await busesOf(opA)).some((entry) => entry.id === ids.bus), 'no longer under school A');
    const inB = (await busesOf(ids.ownerB)).find((entry) => entry.id === ids.bus);
    assert.ok(inB, 'listed under school B');
    assert.deepEqual([inB.name, inB.plate, inB.capacity, inB.make, inB.type], ['الحافلة السابعة', 'م ن ه 7777', 26, 'toyota', 'coaster']);
    assert.deepEqual([inB.routes, inB.crew], [[], []], 'school B sees none of school A\'s routes, children or crew');
    assert.deepEqual(inB.devices.map((device) => device.name), ['قارئ الباب']);
    assert.equal((await one('SELECT school_id FROM khotwa_bus_devices WHERE id = ?', ids.deviceId)).school_id, B.id);
    assert.equal(inB.readBy, 'readers', 'how the bus reads its children (here: the fixed readers) moves with it');
    assert.equal((await one("SELECT school_id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'bus_license'", ids.bus)).school_id, B.id, 'the bus\'s paper went with it');
    assert.ok(files.has('bus-docs/move-bus-license'), 'and its file is where it was');
    // The old school keeps its own: the route (off), the child on it, the trip.
    const route = await one('SELECT school_id, active FROM khotwa_bus_routes WHERE id = ?', ids.route);
    assert.deepEqual([route.school_id, route.active], [A.id, 0]);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_riders WHERE route_id = ? AND school_id = ?', ids.route, A.id)).n, 1);
    assert.equal((await one("SELECT school_id FROM khotwa_bus_trips WHERE id = 'move-old-trip'")).school_id, A.id);
    for (const cookie of [ids.ownerB, ids.opB]) {
      const text = (await read(cookie)).text;
      assert.ok(!text.includes('طفل المدرسة القديمة') && !text.includes('مسار الشمال') && !text.includes('محطة الشمال'), 'nothing of school A\'s children or routes in school B');
    }
    assert.equal((await rows('SELECT account_id FROM khotwa_bus_crew WHERE bus_id = ?', ids.bus)).length, 0);
  });
  await check('the reader keeps its key: school B is the one it sends to now (no open trip there)', async () => {
    const sent = await quiet(() => call('', '/api/bus-device', {method: 'POST', body: {code: 'x', requestId: 'req-000001-move'}}));
    assert.equal(sent.status, 401, 'no key, no entry');
    const answer = await quiet(() => serve('', '/api/bus-device', {method: 'POST', body: {code: 'x', requestId: 'req-000002-move'}, headers: {authorization: `Bearer ${ids.deviceKey}`}}));
    assert.notEqual(answer.status, 401, 'the reader\'s key still opens the door');
  });
  await check('the bus goes back, and its old routes in school A are there again, still switched off', async () => {
    const back = await bus(ids.opB, {op: 'move-bus', busId: ids.bus, toSchoolId: A.id});
    assert.equal(back.status, 200, back.text);
    assert.deepEqual([back.json.routesOff, back.json.children], [0, 0], 'nothing was running in B');
    const own = (await busesOf(opA)).find((entry) => entry.id === ids.bus);
    assert.deepEqual(own.routes.map((route) => [route.name, route.active, route.riders.length]), [['مسار الشمال', false, 1]], 'the old route, off, with its child');
    assert.ok(!(await busesOf(ids.ownerB)).some((entry) => entry.id === ids.bus));
  });
  await check('the system administrator moves it from inside a school, and the other way', async () => {
    assert.equal((await bus(sessions.admin.a, {op: 'move-bus', busId: ids.bus, toSchoolId: B.id})).status, 200);
    assert.equal((await one('SELECT school_id FROM khotwa_buses WHERE id = ?', ids.bus)).school_id, B.id);
    assert.equal((await bus(sessions.admin.b, {op: 'move-bus', busId: ids.bus, toSchoolId: A.id})).status, 200);
    assert.equal((await one('SELECT school_id FROM khotwa_buses WHERE id = ?', ids.bus)).school_id, A.id);
    assert.equal((await bus(sessions.admin.b, {op: 'move-bus', busId: ids.bus, toSchoolId: A.id})).status, 404, 'it is not in school B any more');
  });

  // ---- 3. A bus with its drivers ----------------------------------------------------------------------------------------------------------------

  await check('with his drivers: the company\'s driver goes with the bus and stays on it, the escort is dropped from its crew', async () => {
    assert.equal((await bus(opA, {op: 'set-crew', busId: ids.bus, accountIds: [ids.one, escortA]})).status, 200);
    const moved = await bus(opA, {op: 'move-bus', busId: ids.bus, toSchoolId: B.id, withDrivers: true});
    assert.equal(moved.status, 200, moved.text);
    assert.deepEqual([moved.json.drivers, moved.json.crewDropped, moved.json.blocked], [['سائق one'], 1, []]);
    const crew = (await busesOf(ids.ownerB)).find((entry) => entry.id === ids.bus).crew;
    assert.deepEqual(crew.map((member) => [member.accountId, member.kind]), [[ids.one, 'driver']], 'the driver\'s own account (it was re-homed), no escort');
    assert.deepEqual(await accountRow(ids.one), {...(await accountRow(ids.one)), account_school: B.id, bus_school: B.id});
    assert.equal((await one("SELECT school_id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'iqama'", ids.one)).school_id, B.id, 'his paper went with him');
    assert.equal((await staffOf(opA)).some((member) => member.accountId === ids.one), false, 'he is not in school A\'s team');
    const own = (await staffOf(ids.ownerB)).find((member) => member.accountId === ids.one);
    assert.ok(own, 'he is in school B\'s team, as his own account');
    assert.equal(own.linked, false);
    // Back with the bus: his own account is re-homed again.
    assert.equal((await bus(ids.opB, {op: 'move-bus', busId: ids.bus, toSchoolId: A.id, withDrivers: true})).status, 200);
    assert.equal((await accountRow(ids.one)).account_school, A.id);
    assert.deepEqual((await busesOf(opA)).find((entry) => entry.id === ids.bus).crew.map((member) => member.accountId), [ids.one]);
  });

  // ---- 4. A driver ------------------------------------------------------------------------------------------------------------------------------

  await check('a driver whose home is school A goes to B: his own account is re-homed, his old session ends, and he signs in again into school B', async () => {
    const before = await accountRow(ids.two);
    await paper(A.id, 'driver', ids.two, 'driver_license', 'bus-docs/move-two-license');
    assert.equal((await bus(opA, {op: 'set-crew', busId: ids.bus, accountIds: [ids.one, ids.two]})).status, 200);
    const cookie = (await signIn(ID.two, ids.twoPassword)).cookie;
    assert.ok(cookie);
    assert.equal((await read(cookie)).status, 200);
    const moved = await bus(owner, {op: 'move-driver', id: ids.two, toSchoolId: B.id});
    assert.equal(moved.status, 200, moved.text);
    const after = await accountRow(ids.two);
    assert.deepEqual([after.account_school, after.bus_school, after.company_id, after.linked_to], [B.id, B.id, ids.company, '']);
    assert.ok(after.session_version > before.session_version, 'every session ended');
    assert.equal((await read(cookie)).status, 401, 'the old session is no longer good');
    assert.equal((await rows('SELECT bus_id FROM khotwa_bus_crew WHERE account_id = ?', ids.two)).length, 0, 'he is off school A\'s buses');
    assert.equal((await one("SELECT school_id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'driver_license'", ids.two)).school_id, B.id);
    assert.equal((await linkOf(ids.two, A)), undefined, 'no link left behind in school A: he is under one school');
    const fresh = (await signIn(ID.two, ids.twoPassword)).cookie;
    assert.ok(fresh, 'the same number and password');
    const home = (await read(fresh)).json;
    assert.deepEqual([home.me.kind, home.school.length > 0], ['driver', true]);
    assert.equal((await one('SELECT school_id FROM khotwa_accounts WHERE id = ?', ids.two)).school_id, B.id);
    assert.equal((await staffOf(opA)).some((member) => member.accountId === ids.two), false);
    assert.equal((await staffOf(ids.ownerB)).some((member) => member.accountId === ids.two), true);
  });
  await check('a driver who works in A through a link: the link goes and school B gets one; a driver whose home is B and who is in A by a link goes home and the link goes', async () => {
    // Driver three: home school A, also works in B (a link).
    assert.equal((await company(owner, {op: 'set-schools', accountId: ids.three, schoolIds: [A.id, B.id]})).status, 200);
    const link = await linkOf(ids.three, B);
    assert.ok(link, 'he works in B through a link');
    // From B to A: his home is A, so the link in B goes and he is under A only.
    const toHome = await bus(ids.ownerB, {op: 'move-driver', id: link.id, toSchoolId: A.id});
    assert.equal(toHome.status, 200, toHome.text);
    assert.equal(await linkOf(ids.three, B), undefined, 'no link in B');
    assert.equal((await accountRow(ids.three)).account_school, A.id, 'his own account stays in A');
    // Driver four: home school A, a link in B only after he moves home to B: from A to B (re-home), then from B to A through the link he does not have: refused.
    assert.equal((await bus(owner, {op: 'move-driver', id: ids.four, toSchoolId: B.id})).status, 200);
    assert.equal((await accountRow(ids.four)).account_school, B.id);
    // Now give him school A as a link, and move him from A (a link) to B (his home): the link goes.
    assert.equal((await company(owner, {op: 'set-schools', accountId: ids.four, schoolIds: [A.id]})).status, 200);
    const linkA = await linkOf(ids.four, A);
    assert.ok(linkA);
    assert.equal((await bus(owner, {op: 'move-driver', id: linkA.id, toSchoolId: B.id})).status, 200);
    assert.equal(await linkOf(ids.four, A), undefined);
    assert.equal((await accountRow(ids.four)).account_school, B.id);
  });
  await check('a driver who has a link in the new school: it is folded into his own account (crew places, papers of a kind he lacks) and the doubled paper\'s file is deleted', async () => {
    // Driver three again: home A with a paper (licence); link in B with the same licence and an ID card, and a place on a bus of B.
    assert.equal((await company(owner, {op: 'set-schools', accountId: ids.three, schoolIds: [A.id, B.id]})).status, 200);
    const link = await linkOf(ids.three, B);
    await paper(A.id, 'driver', ids.three, 'driver_license', 'bus-docs/move-three-license-home');
    await paper(B.id, 'driver', link.id, 'driver_license', 'bus-docs/move-three-license-link');
    await paper(B.id, 'driver', link.id, 'iqama', 'bus-docs/move-three-iqama-link');
    const busB = (await bus(ids.opB, {op: 'save-bus', name: 'حافلة المدرسة ب', plate: 'ق ر ش 2222', capacity: 12})).json.id;
    assert.equal((await bus(ids.opB, {op: 'set-crew', busId: busB, accountIds: [link.id]})).status, 200);
    const moved = await bus(owner, {op: 'move-driver', id: ids.three, toSchoolId: B.id});
    assert.equal(moved.status, 200, moved.text);
    assert.equal(await linkOf(ids.three, B), undefined, 'the link is gone');
    assert.equal((await one('SELECT 1 AS yes FROM khotwa_accounts WHERE id = ?', link.id)), undefined);
    assert.equal((await accountRow(ids.three)).account_school, B.id);
    assert.deepEqual((await rows('SELECT bus_id FROM khotwa_bus_crew WHERE account_id = ?', ids.three)).map((row) => row.bus_id), [busB], 'his place on school B\'s bus is his own account\'s now');
    const papers = await rows('SELECT doc_kind, school_id, file_key FROM khotwa_bus_documents WHERE subject_id = ? ORDER BY doc_kind', ids.three);
    assert.deepEqual(papers.map((row) => [row.doc_kind, row.school_id, row.file_key]), [['driver_license', B.id, 'bus-docs/move-three-license-home'], ['iqama', B.id, 'bus-docs/move-three-iqama-link']]);
    assert.ok(!files.has('bus-docs/move-three-license-link'), 'the doubled licence\'s file was deleted');
    assert.ok(files.has('bus-docs/move-three-license-home') && files.has('bus-docs/move-three-iqama-link'), 'the others stay');
    assert.equal((await accountRow(ids.three)).linked_to, '');
  });

  // ---- 5. Refused ----------------------------------------------------------------------------------------------------------------------------

  await check('a driver is not moved in the middle of a trip, a person who is not a company driver is not moved, and another school\'s account is not reachable', async () => {
    // Driver one drives a bus of school A: an open trip of it stops the move.
    await DB.prepare("UPDATE khotwa_bus_trips SET status = 'open', closed_at = '' WHERE id = 'move-old-trip'").run();
    const open = await bus(owner, {op: 'move-driver', id: ids.one, toSchoolId: B.id});
    assert.equal(open.status, 409, open.text);
    assert.equal(open.json.problem, 'trip_open');
    await DB.prepare("UPDATE khotwa_bus_trips SET status = 'closed' WHERE id = 'move-old-trip'").run();
    assert.equal((await accountRow(ids.one)).account_school, A.id, 'nothing moved');
    assert.equal((await bus(owner, {op: 'move-driver', id: escortA, toSchoolId: B.id})).status, 404, 'an escort belongs to his school');
    assert.equal((await bus(owner, {op: 'move-driver', id: operatorA, toSchoolId: B.id})).status, 404, 'an operations manager is not a driver');
    assert.equal((await bus(owner, {op: 'move-driver', id: driverB, toSchoolId: B.id})).status, 404, 'an account of the other school is not found from this one');
    assert.equal((await bus(owner, {op: 'move-driver', id: ids.one, toSchoolId: A.id})).json.problem, 'same_school');
    assert.equal((await bus(owner, {op: 'move-driver', id: ids.one, toSchoolId: 'aaaaaaaaaaaa'})).status, 403);
    assert.ok((await bus(sessions.bus.driver.a, {op: 'move-driver', id: ids.one, toSchoolId: B.id})).status >= 400, 'a driver cannot move anybody');
    // A driver of school B who belongs to no company: moved from school B by its administrator it is still refused.
    const alone = await bus(sessions.admin.b, {op: 'move-driver', id: driverB, toSchoolId: A.id});
    assert.equal(alone.json.problem, 'not_company', alone.text);
    assert.equal((await bus(sessions.admin.a, {op: 'move-driver', id: ids.one, toSchoolId: B.id})).status, 200, 'the administrator moves a company driver');
    assert.equal((await accountRow(ids.one)).account_school, B.id);
  });
  await check('a school outside any company has nothing to move to', async () => {
    await DB.prepare('DELETE FROM khotwa_bus_company_schools WHERE school_id = ?').bind(B.id).run();
    assert.deepEqual((await read(sessions.admin.b)).json.moveTo, []);
    assert.equal((await bus(sessions.admin.a, {op: 'move-bus', busId: ids.bus, toSchoolId: B.id})).json.problem, 'not_company');
  });
} finally {
  await harness.close();
}

console.log(`bus move school: ${checks} checks passed`);
process.exit(0);
