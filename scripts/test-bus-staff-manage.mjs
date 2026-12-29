// The driver's own page in the operations manager's screen (lib/bus-staff.ts, app/api/bus/route.ts, docs/SCHOOL-BUS.md «Editing a driver»), through the real gateway, the real routes
// and a real database.
//   1. A new name: the operations manager corrects a driver's or an escort's name; nothing else is touched
//   2. A new sign-in number: one number is one account, the old number stops at once, the password stays, every session ends
//   3. Deleting: the crew places, the papers and their files go with the account; the number can be made again; the rest of the school is untouched
//   4. Who may: the operations manager reaches drivers and escorts only, never the owner or another operations manager, never another school; the «team» switch of the company turns all three off
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {setClock} from './support/fixed-clock.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; const warn = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = log; console.warn = warn; } };

const ID_A = '1098765432', ID_B = '2098765431', ID_C = '1098765430';
const GOOD = 'Orchard-Tractor-4471-sky';

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, schoolByKey, gateway} = harness;
  const A = schoolByKey.a;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
    const response = await serve(cookie, pathname, {method, body});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
    const form = (payload) => new Request('https://khotwa-test.example.com/login', {method: 'POST', headers: {origin: 'https://khotwa-test.example.com', 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(payload).toString()});
  const signIn = async (identifier, password) => {
    const result = await quiet(() => gateway.handleKhotwaAuthentication(form({identifier, password}), env));
    const cookie = result.response?.headers.get('set-cookie');
    const ok = result.response?.status === 303 && cookie && !cookie.startsWith('__Host-khotwa_session=;');
    return {cookie: ok ? cookie.split(';')[0] : null};
  };
  const accountOf = (id) => one('SELECT a.full_name, a.email, a.active, a.session_version, b.login_identifier, b.kind FROM khotwa_accounts a JOIN khotwa_bus_accounts b ON b.account_id = a.id WHERE a.id = ?', id);
  const staffOf = async (cookie) => (await call(cookie, '/api/bus')).json.staff;

  setClock('2026-12-29T05:30:00Z');
  await harness.renewSessions();
  const op = sessions.bus.operator.a;
  const operatorA = busStaffId(A, 'operator'), seededDriver = busStaffId(A, 'driver');

  const files = new Map();
  env.BUCKET = {
    put: async (key, value) => { files.set(key, new Uint8Array(value)); },
    get: async (key) => (files.has(key) ? {body: new Response(files.get(key)).body} : null),
    delete: async (key) => { files.delete(key); },
  };
  const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const upload = (cookie, fields) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    data.set('file', new File([PDF], 'paper.pdf'));
    return quiet(() => call(cookie, '/api/bus/documents', {method: 'POST', body: data}));
  };

  let driverId = '', escortId = '', busId = '';
  let password = '';
  await check('the operations manager makes a driver with a number, an escort, a bus and puts the driver on it with a paper', async () => {
    const driver = await bus(op, {op: 'create-staff', kind: 'driver', fullName: 'سائق بالرقم', identifier: ID_A});
    assert.equal(driver.status, 200, driver.text);
    driverId = driver.json.id;
    password = driver.json.generatedPassword;
    const escort = await bus(op, {op: 'create-staff', kind: 'escort', fullName: 'مرافق بالرقم', identifier: ID_B});
    assert.equal(escort.status, 200, escort.text);
    escortId = escort.json.id;
    busId = (await bus(op, {op: 'save-bus', name: 'حافلة السائق', make: 'toyota', type: 'coaster', capacity: 26, plate: 'أ ب ج 1234'})).json.id;
    assert.equal((await bus(op, {op: 'set-crew', busId, accountIds: [driverId]})).status, 200);
    const paper = await upload(op, {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2028-01-01'});
    assert.equal(paper.status, 200, paper.text);
    assert.equal(files.size, 1, 'the paper is in the bucket');
    assert.ok((await signIn(ID_A, password)).cookie, 'he signs in with the number');
  });

  await check('a new name: trimmed and kept, an empty or very short one is refused, the number and the password stay', async () => {
    const before = await accountOf(driverId);
    assert.equal((await bus(op, {op: 'rename-staff', id: driverId, fullName: '  سائق باسم جديد  '})).status, 200);
    const after = await accountOf(driverId);
    assert.equal(after.full_name, 'سائق باسم جديد');
    assert.equal(after.login_identifier, before.login_identifier);
    assert.equal(after.session_version, before.session_version, 'a name does not end his sessions');
    assert.ok((await signIn(ID_A, password)).cookie, 'still signs in');
    assert.equal((await staffOf(op)).find((member) => member.accountId === driverId).name, 'سائق باسم جديد', 'the list shows it');
    assert.equal((await bus(op, {op: 'rename-staff', id: driverId, fullName: ''})).status, 400);
    assert.equal((await bus(op, {op: 'rename-staff', id: driverId, fullName: 'ا'})).status, 400);
    assert.equal((await accountOf(driverId)).full_name, 'سائق باسم جديد');
    assert.equal((await bus(op, {op: 'rename-staff', id: escortId, fullName: 'مرافق باسم جديد'})).status, 200, 'an escort too');
    assert.equal((await bus(op, {op: 'rename-staff', id: 'nobody', fullName: 'اسم صحيح طويل'})).status, 404);
  });

  await check('a new sign-in number: the old one stops, the new one works with the same password, every session ends, a taken or bad number is refused', async () => {
    const session = (await signIn(ID_A, password)).cookie;
    assert.equal((await call(session, '/api/bus')).status, 200);
    assert.equal((await bus(op, {op: 'set-staff-login', id: driverId, identifier: '١٠٩٨٧٦٥٤٣٠'})).status, 200, 'written in Arabic digits');
    assert.equal((await accountOf(driverId)).login_identifier, 'iqama:' + ID_C);
    assert.equal((await accountOf(driverId)).email, 'bus:' + ID_C, 'the stand-in follows the number');
    assert.equal((await signIn(ID_A, password)).cookie, null, 'the old number is nobody now');
    assert.ok((await signIn(ID_C, password)).cookie, 'the new number with the same password');
    assert.notEqual((await call(session, '/api/bus')).status, 200, 'the session of the old number ended');
    assert.equal((await bus(op, {op: 'set-staff-login', id: driverId, identifier: ID_C})).status, 200, 'the same number again changes nothing');
    assert.equal((await bus(op, {op: 'set-staff-login', id: driverId, identifier: ID_B})).json.problem, 'id_taken', 'the escort has it');
    assert.equal((await bus(op, {op: 'set-staff-login', id: driverId, identifier: '0598765432'})).json.problem, 'bad_id', 'a mobile number is not a sign-in number');
    assert.equal((await bus(op, {op: 'set-staff-login', id: driverId, identifier: 'x@example.com'})).json.problem, 'bad_id');
    assert.equal((await bus(op, {op: 'set-staff-login', id: seededDriver, identifier: ID_A})).status, 400, 'a driver who signs in with an e-mail has no number to change');
    assert.equal((await accountOf(driverId)).login_identifier, 'iqama:' + ID_C, 'the refusals changed nothing');
    // The number the driver left is free for someone else.
    assert.equal((await bus(op, {op: 'set-staff-login', id: escortId, identifier: ID_A})).status, 200);
    assert.equal((await bus(op, {op: 'set-staff-login', id: escortId, identifier: ID_B})).status, 200, 'and back');
  });

  await check('who may: never the owner, another operations manager, another school or a signed-out visitor; the driver himself has no such step', async () => {
    const owner = (await rows("SELECT b.account_id FROM khotwa_bus_accounts b WHERE b.school_id = ? AND b.kind = 'owner' AND b.linked_to = ''", A.id))[0]?.account_id;
    for (const target of [operatorA, ...(owner ? [owner] : [])]) {
      for (const body of [{op: 'rename-staff', fullName: 'اسم صحيح طويل'}, {op: 'set-staff-login', identifier: ID_C}, {op: 'delete-staff'}]) {
        assert.equal((await bus(op, {...body, id: target})).status, 404, `${body.op} on a ${target === operatorA ? 'manager' : 'owner'}`);
      }
    }
    const other = await bus(sessions.bus.operator.b, {op: 'create-staff', kind: 'driver', fullName: 'سائق المدرسة الأخرى', identifier: '1098765499'});
    assert.equal(other.status, 200, other.text);
    for (const body of [{op: 'rename-staff', fullName: 'اسم صحيح طويل'}, {op: 'set-staff-login', identifier: ID_C}, {op: 'delete-staff'}]) {
      assert.equal((await bus(op, {...body, id: other.json.id})).status, 404, `${body.op} on another school's driver`);
      assert.equal((await bus(sessions.bus.operator.b, {...body, id: driverId})).status, 404, `${body.op} from another school`);
    }
    for (const body of [{op: 'rename-staff', fullName: 'اسم صحيح طويل'}, {op: 'set-staff-login', identifier: ID_C}, {op: 'delete-staff'}]) {
      assert.ok((await bus(sessions.bus.driver.a, {...body, id: driverId})).status >= 400, `a driver: ${body.op}`);
      assert.ok([401, 403].includes((await bus('', {...body, id: driverId})).status), `signed out: ${body.op}`);
    }
    assert.ok(await accountOf(operatorA) && await accountOf(driverId), 'nothing was removed');
    assert.equal((await accountOf(operatorA)).full_name === 'اسم صحيح طويل', false);
  });

  await check('the administrator\'s own session is not the office of one school: refused or done, never an error', async () => {
    const asAdmin = await quiet(() => call(sessions.admin.default, '/api/bus', {method: 'POST', body: {op: 'rename-staff', id: escortId, fullName: 'مرافق باسم المدير'}}));
    assert.ok(asAdmin.status < 500, asAdmin.text);
    assert.equal((await bus(op, {op: 'rename-staff', id: escortId, fullName: 'مرافق باسم جديد'})).status, 200);
  });

  await check('deleting: the crew place, the paper and its file, the account and its sign-in are gone; the bus and the others stay', async () => {
    assert.equal(files.size, 1);
    const gone = await bus(op, {op: 'delete-staff', id: driverId});
    assert.equal(gone.status, 200, gone.text);
    assert.equal(await accountOf(driverId), undefined, 'the account');
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_crew WHERE account_id = ?', driverId), undefined, 'the crew place');
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_documents WHERE subject_id = ?', driverId), undefined, 'the paper row');
    assert.equal(files.size, 0, 'the paper file');
    assert.equal((await signIn(ID_C, password)).cookie, null, 'the number signs in no more');
    assert.ok(!(await staffOf(op)).some((member) => member.accountId === driverId), 'not listed');
    assert.ok((await call(op, '/api/bus')).json.buses.some((entry) => entry.id === busId), 'the bus stays');
    assert.ok(await accountOf(escortId) && await accountOf(seededDriver), 'the others stay');
    assert.equal((await bus(op, {op: 'delete-staff', id: driverId})).status, 404, 'twice');
    // The number is free again.
    const again = await bus(op, {op: 'create-staff', kind: 'driver', fullName: 'سائق بالرقم نفسه', identifier: ID_C});
    assert.equal(again.status, 200, again.text);
    driverId = again.json.id;
  });

  await check('files off: an account with papers is not deleted without the bucket; one without papers is', async () => {
    assert.equal((await upload(op, {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2028-01-01'})).status, 200);
    const bucket = env.BUCKET;
    env.BUCKET = undefined;
    const refused = await bus(op, {op: 'delete-staff', id: driverId});
    assert.equal(refused.status, 503, refused.text);
    assert.ok(await accountOf(driverId), 'still there');
    env.BUCKET = bucket;
    assert.equal((await bus(op, {op: 'delete-staff', id: driverId})).status, 200);
    assert.equal(files.size, 0);
    env.BUCKET = undefined;
    assert.equal((await bus(op, {op: 'delete-staff', id: escortId})).status, 200, 'no papers, no bucket needed');
    env.BUCKET = bucket;
  });

  await check('the company\'s «team» switch turns all three off for an operations manager', async () => {
    const made = await bus(op, {op: 'create-staff', kind: 'driver', fullName: 'سائق للتجربة', identifier: '1098765488'});
    assert.equal(made.status, 200, made.text);
    await DB.prepare('UPDATE khotwa_bus_accounts SET denied = ? WHERE account_id = ?').bind('team', operatorA).run();
    for (const body of [{op: 'rename-staff', fullName: 'اسم صحيح طويل'}, {op: 'set-staff-login', identifier: '1098765477'}, {op: 'delete-staff'}]) {
      const answer = await bus(op, {...body, id: made.json.id});
      assert.equal(answer.status, 403, `${body.op}: ${answer.text}`);
    }
    assert.ok(await accountOf(made.json.id), 'nothing happened');
    await DB.prepare("UPDATE khotwa_bus_accounts SET denied = '' WHERE account_id = ?").bind(operatorA).run();
    assert.equal((await bus(op, {op: 'delete-staff', id: made.json.id})).status, 200, 'and on again');
  });

  console.log(`School bus staff editing checks passed (${checks}).`);
} finally {
  await harness.close();
}
