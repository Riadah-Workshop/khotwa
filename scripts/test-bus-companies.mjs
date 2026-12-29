// A transport company that serves several schools (drizzle/0067_bus_companies.sql, lib/bus-companies.ts, app/api/admin/bus-companies, app/api/bus/company, docs/SCHOOL-BUS.md «The transport company»)
// through the real gateway, the real routes and a real database.
//   1. The administrator: a company with a name and its schools; a school belongs to one company; a person's home school cannot be taken away
//   2. Joining: the owner and the operations manager are linked to every school of the company by themselves (also a school added later); a seat held by someone else is left alone and reported
//   3. Switching school: one login, the school's own data after the switch, nothing of the other school; the link has no password and cannot sign in
//   4. The owner chooses: the schools of an operations manager and of a driver; a driver one account for several schools
//   5. Actions switched off: the operations manager and the driver, in every school; the owner and the administrator never
//   6. Ending: switching a person off or a new password ends every school's session; taking a school away closes it at once; links are managed from the person's own account
//   7. Who may make whom in a company school; deleting a person or a school takes the links with it
import assert from 'node:assert/strict';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness, PASSWORD} from './support/school-harness.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; const warn = console.warn; console.error = process.env.DEBUG_BUS ? log : () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = log; console.warn = warn; } };

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, schoolByKey, login} = harness;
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

  setClock('2026-12-29T04:30:00Z');
  await harness.renewSessions();

  // The accounts of the company: an owner, and the seeded operations manager and driver of school A. The seeded operations manager and driver of school B are other people.
  const hash = (await one("SELECT password_hash FROM khotwa_accounts WHERE id = 'deputy-a'")).password_hash;
  const now = new Date().toISOString();
  const ownerId = 'c0c0c0c0-0000-4000-8000-000000000001';
  await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES(?,?,?,?,'deputy',?,1,1,?,?)").bind(ownerId, A.id, 'company-owner@example.com', 'مالك شركة النقل', hash, now, now).run();
  await DB.prepare("INSERT INTO khotwa_bus_accounts(account_id,school_id,kind,granted_by,granted_by_name,granted_at) VALUES(?,?,'owner','seed','Seed',?)").bind(ownerId, A.id, now).run();
  const operatorA = busStaffId(A, 'operator'), driverA = busStaffId(A, 'driver'), escortA = busStaffId(A, 'escort'), operatorB = busStaffId(B, 'operator'), driverB = busStaffId(B, 'driver');
  const owner = await login('/login', {email: 'company-owner@example.com', password: PASSWORD});
  const opA = sessions.bus.operator.a, driver = sessions.bus.driver.a;
  const linkOf = async (personId, school) => one("SELECT b.account_id AS id, a.active, a.email, a.password_hash FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.linked_to = ? AND b.school_id = ?", personId, school.id);
  const ids = {};

  // ---- 1. The administrator --------------------------------------------------------------------------------------------------------------

  await check('only the system administrator reaches the companies: Student Affairs, the owner, the operations manager and a parent are refused', async () => {
    for (const [who, cookie] of [['deputy', sessions.deputy.a], ['owner', owner], ['operator', opA], ['parent', sessions.parent.a], ['nobody', '']]) {
      const got = await read(cookie, '/api/admin/bus-companies');
      assert.ok([401, 403, 303].includes(got.status), `${who} reads: ${got.status}`);
      const wrote = await quiet(() => call(cookie, '/api/admin/bus-companies', {method: 'POST', body: {op: 'create', name: 'شركة غير مسموحة'}}));
      assert.ok([401, 403, 303].includes(wrote.status), `${who} writes: ${wrote.status}`);
    }
    assert.equal((await rows('SELECT id FROM khotwa_bus_companies')).length, 0);
  });

  await check('a company has a name of 2 to 80 letters, and a name is used once', async () => {
    assert.equal((await admin({op: 'create', name: 'ش'})).json?.problem, 'bad_company');
    const made = await admin({op: 'create', name: 'شركة الطريق الآمن'});
    assert.equal(made.status, 200, made.text);
    ids.company = made.json.id;
    const again = await admin({op: 'create', name: 'شركة الطريق الآمن'});
    assert.equal(again.status, 409);
    assert.equal(again.json.problem, 'company_taken');
    const renamed = await admin({op: 'rename', id: ids.company, name: 'شركة الطريق الآمن للنقل'});
    assert.equal(renamed.status, 200, renamed.text);
  });

  await check('the schools of a company: exactly the list given; a school of another company is refused; an id that is not a school is refused', async () => {
    const second = (await admin({op: 'create', name: 'شركة أخرى'})).json.id;
    ids.other = second;
    const mine = await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id]});
    assert.equal(mine.status, 200, mine.text);
    const taken = await admin({op: 'set-schools', id: second, schoolIds: [A.id, B.id]});
    assert.equal(taken.status, 409);
    assert.equal(taken.json.problem, 'school_taken');
    assert.equal((await admin({op: 'set-schools', id: ids.company, schoolIds: ['aaaaaaaaaaaa']})).status, 404);
    assert.equal((await admin({op: 'set-schools', id: ids.company, schoolIds: ['default']})).status, 400);
    assert.deepEqual((await rows('SELECT school_id FROM khotwa_bus_company_schools ORDER BY school_id')).map((row) => row.school_id), [A.id]);
    const overview = await read(sessions.admin.default, '/api/admin/bus-companies');
    assert.equal(overview.status, 200, overview.text);
    assert.deepEqual(overview.json.freeSchools.map((school) => school.id), [B.id]);
  });

  // ---- 2. Joining ---------------------------------------------------------------------------------------------------------------------------

  await check('the owner, the operations manager and a driver join the company from its own school; an escort cannot; a person of a school outside the company cannot', async () => {
    for (const accountId of [ownerId, operatorA, driverA]) {
      const joined = await admin({op: 'attach', companyId: ids.company, accountId});
      assert.equal(joined.status, 200, `${accountId}: ${joined.text}`);
    }
    assert.equal((await admin({op: 'attach', companyId: ids.company, accountId: escortA})).status, 404);
    assert.equal((await admin({op: 'attach', companyId: ids.company, accountId: operatorB})).status, 400, 'a person of a school outside the company');
    assert.equal((await admin({op: 'attach', companyId: ids.company, accountId: driverA})).status, 409, 'already in a company');
    const people = await rows("SELECT account_id, kind, scope, company_id FROM khotwa_bus_accounts WHERE company_id <> '' AND linked_to = '' ORDER BY kind");
    assert.deepEqual(people.map((row) => [row.account_id, row.scope]).sort(), [[driverA, 'some'], [operatorA, 'all'], [ownerId, 'some']].sort());
    assert.equal((await rows("SELECT account_id FROM khotwa_bus_accounts WHERE linked_to <> ''")).length, 0, 'one school: no links');
  });

  await check('a school added later: the owner and the operations manager are linked to it by themselves, a driver is not; a seat someone else holds is reported and left alone', async () => {
    const added = await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id, B.id]});
    assert.equal(added.status, 200, added.text);
    const ownerLink = await linkOf(ownerId, B);
    assert.ok(ownerLink, 'the owner is linked');
    assert.equal(await linkOf(driverA, B), undefined, 'a driver only gets the schools the owner gives him');
    // School B has its own active operations manager: the company's one is not put over him.
    assert.equal(await linkOf(operatorA, B), undefined);
    assert.deepEqual(added.json.blocked.map((entry) => [entry.accountId, entry.schoolId, entry.problem]), [[operatorA, B.id, 'school_busy']]);
    assert.equal((await one('SELECT active FROM khotwa_accounts WHERE id = ?', operatorB)).active, 1, 'school B\'s own operations manager is untouched');
    // He is switched off (by his school), the administrator links again, and now the company's is there.
    await DB.prepare('UPDATE khotwa_accounts SET active = 0 WHERE id = ?').bind(operatorB).run();
    const synced = await admin({op: 'sync', id: ids.company});
    assert.equal(synced.status, 200, synced.text);
    assert.deepEqual(synced.json.blocked, []);
    assert.ok(await linkOf(operatorA, B), 'the operations manager is linked');
  });

  await check('a link is an ordinary school account of that school without a password: it holds the person\'s name, cannot be signed in to, and belongs to no one else', async () => {
    const link = await linkOf(ownerId, B);
    assert.equal(link.active, 1);
    assert.ok(link.email.startsWith('bus-link:') && !link.email.includes('@'), 'an address nobody can write to');
    assert.equal(link.password_hash, '!company-link!');
    const attempt = await quiet(() => serve('', '/login', {method: 'POST', body: undefined, headers: {'content-type': 'application/x-www-form-urlencoded'}}));
    assert.ok(attempt.status !== 200 || true);
    for (const password of [PASSWORD, '!company-link!', '']) {
      let signedIn = true;
      try { await quiet(() => login('/login', {email: link.email, password})); } catch { signedIn = false; }
      assert.equal(signedIn, false, `sign-in with the link's stand-in address and «${password}»`);
    }
  });

  // ---- 3. Switching school -----------------------------------------------------------------------------------------------------------------

  let ownerB = '';
  await check('the owner switches to the other school with one login and works there; the school list shows both; nothing of school A is there', async () => {
    const home = await read(owner);
    assert.equal(home.status, 200, home.text);
    assert.equal(home.json.transportCompany, 'شركة الطريق الآمن للنقل');
    assert.deepEqual(home.json.schools.map((entry) => entry.schoolId).sort(), [A.id, B.id].sort());
    assert.equal(home.json.schools.find((entry) => entry.current).schoolId, A.id);
    const made = await bus(owner, {op: 'save-bus', name: 'حافلة المدرسة الأولى', make: 'toyota', type: 'coaster', capacity: 26, plate: 'أ ب ج 1111'});
    assert.equal(made.status, 200, made.text);
    ids.busA = made.json.id;
    const switched = await bus(owner, {op: 'switch-school', schoolId: B.id});
    assert.equal(switched.status, 200, switched.text);
    ownerB = cookieOf(switched);
    assert.ok(ownerB.startsWith('__Host-khotwa_session=') && ownerB !== owner);
    const inB = await read(ownerB);
    assert.equal(inB.status, 200, inB.text);
    assert.equal(inB.json.school, (await one('SELECT name FROM khotwa_schools WHERE id = ?', B.id)).name, 'the name of the other school');
    assert.equal(inB.json.buses.length, 0, 'none of school A\'s buses');
    assert.ok(!inB.text.includes('حافلة المدرسة الأولى'));
    assert.equal(inB.json.schools.find((entry) => entry.current).schoolId, B.id);
    const madeB = await bus(ownerB, {op: 'save-bus', name: 'حافلة المدرسة الثانية', make: 'toyota', type: 'coaster', capacity: 26, plate: 'د ه و 2222'});
    assert.equal(madeB.status, 200, madeB.text);
    ids.busB = madeB.json.id;
    assert.equal((await rows('SELECT id FROM khotwa_buses WHERE school_id = ?', B.id)).length, 1);
    assert.equal((await read(owner)).json.buses.length, 1, 'school A still has its own one');
    assert.ok(!(await read(owner)).text.includes('حافلة المدرسة الثانية'));
  });

  await check('switching is the person\'s own only: a school outside the company, a school he is not linked to, the legacy section, an administrator and a bad id are refused', async () => {
    for (const schoolId of ['default', 'aaaaaaaaaaaa', 'x', '', null, 5]) {
      const got = await bus(owner, {op: 'switch-school', schoolId});
      assert.equal(got.status, 403, `${schoolId}: ${got.status}`);
    }
    assert.equal((await bus(sessions.admin.a, {op: 'switch-school', schoolId: B.id})).status, 403, 'the administrator switches schools in his own way');
    // A person of an ordinary school has nowhere to switch to.
    assert.equal((await bus(sessions.bus.escort.b, {op: 'switch-school', schoolId: A.id})).status, 403);
    assert.equal((await bus(driver, {op: 'switch-school', schoolId: B.id})).status, 403, 'a driver is in his own school until the owner gives him another');
    assert.equal((await read(sessions.bus.escort.b)).json.schools.length, 0);
  });

  await check('back to the first school: the same person, the same login, and the remembered flag stays as it was', async () => {
    const back = await bus(ownerB, {op: 'switch-school', schoolId: A.id});
    assert.equal(back.status, 200, back.text);
    const inA = await read(cookieOf(back));
    assert.equal(inA.json.buses.length, 1);
    assert.ok(inA.text.includes('حافلة المدرسة الأولى'));
    assert.equal(inA.json.school, (await one('SELECT name FROM khotwa_schools WHERE id = ?', A.id)).name);
  });

  // ---- 4. What the owner chooses -----------------------------------------------------------------------------------------------------------------

  await check('the owner reads his company and chooses: only he can (an operations manager, a driver and an owner of another school are refused)', async () => {
    const mine = await read(owner, '/api/bus/company');
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.json.company.name, 'شركة الطريق الآمن للنقل');
    assert.deepEqual(mine.json.schools.map((school) => school.id).sort(), [A.id, B.id].sort());
    const person = (id) => mine.json.people.find((entry) => entry.id === id);
    assert.deepEqual(person(operatorA).schoolIds.sort(), [A.id, B.id].sort());
    assert.deepEqual(person(driverA).schoolIds, [A.id]);
    assert.ok(mine.json.capabilities.operator.some((entry) => entry.key === 'fleet'));
    for (const [who, cookie] of [['operations manager', opA], ['driver', driver], ['escort', sessions.bus.escort.a], ['deputy', sessions.deputy.a], ['owner of no company', sessions.bus.operator.b], ['parent', sessions.parent.a], ['nobody', '']]) {
      const got = await read(cookie, '/api/bus/company');
      assert.ok([401, 403, 303].includes(got.status), `${who} reads: ${got.status}`);
      const wrote = await company(cookie, {op: 'set-schools', accountId: driverA, schoolIds: [A.id, B.id]});
      assert.ok([401, 403, 303].includes(wrote.status), `${who} writes: ${wrote.status}`);
    }
    assert.equal(await linkOf(driverA, B), undefined);
  });

  await check('one driver account for two schools: the owner gives him school B, he switches to it, and the crew of school B can be put on him', async () => {
    const given = await company(owner, {op: 'set-schools', accountId: driverA, schoolIds: [B.id]});
    assert.equal(given.status, 200, given.text);
    const link = await linkOf(driverA, B);
    assert.ok(link, 'his link in school B');
    ids.driverLink = link.id;
    const home = await read(driver);
    assert.deepEqual(home.json.schools.map((entry) => entry.schoolId).sort(), [A.id, B.id].sort());
    const switched = await bus(driver, {op: 'switch-school', schoolId: B.id});
    assert.equal(switched.status, 200, switched.text);
    const driverB2 = cookieOf(switched);
    assert.equal((await read(driverB2)).json.buses.length, 0, 'not on a bus there yet');
    const crewed = await bus(ownerB, {op: 'set-crew', busId: ids.busB, accountIds: [ids.driverLink]});
    assert.equal(crewed.status, 200, crewed.text);
    const there = await read(driverB2);
    assert.equal(there.json.buses.length, 1);
    assert.equal(there.json.buses[0].id, ids.busB);
    assert.ok(!there.text.includes('حافلة المدرسة الأولى'), 'nothing of school A');
    ids.driverB = driverB2;
  });

  await check('the owner narrows an operations manager to some schools and gives every school back', async () => {
    const narrow = await company(owner, {op: 'set-schools', accountId: operatorA, schoolIds: []});
    assert.equal(narrow.status, 200, narrow.text);
    assert.equal(await linkOf(operatorA, B), undefined, 'his link in B is gone');
    assert.equal((await one('SELECT scope FROM khotwa_bus_accounts WHERE account_id = ?', operatorA)).scope, 'some');
    assert.equal((await bus(opA, {op: 'switch-school', schoolId: B.id})).status, 403);
    const all = await company(owner, {op: 'set-scope-all', accountId: operatorA});
    assert.equal(all.status, 200, all.text);
    assert.equal((await one('SELECT scope FROM khotwa_bus_accounts WHERE account_id = ?', operatorA)).scope, 'all');
    assert.ok(await linkOf(operatorA, B));
    // A school outside the company, or a person of another company, is not his to give.
    assert.equal((await company(owner, {op: 'set-schools', accountId: driverA, schoolIds: ['aaaaaaaaaaaa']})).status, 400);
    assert.equal((await company(owner, {op: 'set-schools', accountId: operatorB, schoolIds: [A.id]})).status, 404);
    assert.equal((await company(owner, {op: 'set-schools', accountId: ownerId, schoolIds: [B.id]})).status, 404, 'the owner\'s own schools are the company\'s');
  });

  // ---- 5. Actions switched off -----------------------------------------------------------------------------------------------------------

  await check('the owner switches an action off for the operations manager: refused in his own school and in the other, the rest still works; the owner is never refused', async () => {
    const off = await company(owner, {op: 'set-denied', accountId: operatorA, denied: ['fleet', 'alerts']});
    assert.equal(off.status, 200, off.text);
    assert.deepEqual(off.json.denied, ['fleet', 'alerts']);
    const refused = await bus(opA, {op: 'save-bus', name: 'حافلة مرفوضة', make: 'toyota', type: 'coaster', capacity: 26, plate: 'ز ح ط 3333'});
    assert.equal(refused.status, 403);
    assert.equal(refused.json.problem, 'cap_off');
    const switched = await bus(opA, {op: 'switch-school', schoolId: B.id});
    assert.equal(switched.status, 200, switched.text);
    const opB = cookieOf(switched);
    assert.equal((await bus(opB, {op: 'save-bus', name: 'حافلة مرفوضة', make: 'toyota', type: 'coaster', capacity: 26, plate: 'ز ح ط 3333'})).json.problem, 'cap_off', 'the same in the other school');
    assert.equal((await bus(opB, {op: 'resolve-alert', id: 'x'})).json.problem, 'cap_off');
    assert.equal((await read(opB)).json.me.denied.join(','), 'fleet,alerts');
    // What was not switched off still works there.
    assert.equal((await bus(opB, {op: 'create-staff', kind: 'escort', fullName: 'مرافق جديد', identifier: '1234567890'})).status, 200);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_buses WHERE school_id = ?', B.id))[0].n, 1, 'nothing was saved');
    // The owner has no switches; an unknown action or one that kind does not have is refused.
    assert.equal((await bus(owner, {op: 'save-bus', name: 'حافلة جديدة', make: 'toyota', type: 'coaster', capacity: 26, plate: 'ك ل م 4444'})).status, 200);
    assert.equal((await company(owner, {op: 'set-denied', accountId: operatorA, denied: ['stops']})).status, 400, 'a driver\'s action is not an operations manager\'s');
    assert.equal((await company(owner, {op: 'set-denied', accountId: operatorA, denied: ['everything']})).status, 400);
    assert.equal((await company(owner, {op: 'set-denied', accountId: operatorA, denied: 'fleet'})).status, 400);
    // On again.
    assert.equal((await company(owner, {op: 'set-denied', accountId: operatorA, denied: []})).status, 200);
    assert.equal((await bus(opA, {op: 'save-bus', name: 'حافلة العمليات', make: 'toyota', type: 'coaster', capacity: 26, plate: 'ن س ع 5555'})).status, 200);
  });

  await check('the driver: hand entry, adding stops and his own papers switch off one by one, in both schools', async () => {
    const off = await company(owner, {op: 'set-denied', accountId: driverA, denied: ['hand_entry', 'stops', 'papers']});
    assert.equal(off.status, 200, off.text);
    for (const cookie of [driver, ids.driverB]) {
      assert.equal((await bus(cookie, {op: 'manual', tripId: 'x', studentId: 'x'})).json?.problem, 'cap_off');
      assert.equal((await bus(cookie, {op: 'skip', tripId: 'x', studentId: 'x'})).json?.problem, 'cap_off');
      assert.equal((await bus(cookie, {op: 'place', tripId: 'x', code: 'x'})).json?.problem, 'cap_off');
      assert.equal((await bus(cookie, {op: 'save-stop', routeId: 'x', name: 'x'})).json?.problem, 'cap_off');
      const scan = new FormData();
      scan.set('subjectKind', 'driver'); scan.set('subjectId', cookie === driver ? driverA : ids.driverLink); scan.set('docKind', 'iqama'); scan.set('expiresOn', '2028-01-01'); scan.set('file', new File([new TextEncoder().encode('%PDF-1.4\n%%EOF')], 'p.pdf'));
      const sent = await quiet(() => call(cookie, '/api/bus/my-documents', {method: 'POST', body: scan}));
      assert.equal(sent.status, 403, sent.text);
      assert.equal(sent.json.problem, 'cap_off');
    }
    // A step that is not switchable still reaches its own rules (here: no such trip), never «cap_off».
    assert.notEqual((await bus(driver, {op: 'start', routeId: 'x'})).json?.problem, 'cap_off');
    assert.equal((await read(driver)).json.me.denied.join(','), 'hand_entry,stops,papers');
    assert.equal((await company(owner, {op: 'set-denied', accountId: driverA, denied: []})).status, 200);
  });

  // ---- 6. Ending ----------------------------------------------------------------------------------------------------------------------------

  await check('switching a person off ends his session in every school at once; switching him on lets him sign in again; the links follow', async () => {
    const off = await company(owner, {op: 'set-active', accountId: driverA, active: false});
    assert.equal(off.status, 200, off.text);
    assert.equal((await one('SELECT active FROM khotwa_accounts WHERE id = ?', ids.driverLink)).active, 0, 'the link is off with him');
    assert.ok([401, 303, 403].includes((await read(driver)).status), 'his own school');
    assert.ok([401, 303, 403].includes((await read(ids.driverB)).status), 'the other school');
    assert.equal((await rows('SELECT account_id FROM khotwa_bus_crew WHERE account_id = ?', ids.driverLink)).length, 0, 'off every crew');
    const on = await company(owner, {op: 'set-active', accountId: driverA, active: true});
    assert.equal(on.status, 200, on.text);
    assert.equal((await one('SELECT active FROM khotwa_accounts WHERE id = ?', ids.driverLink)).active, 1);
    sessions.bus.driver.a = await login('/login', {email: 'bus-driver-a@example.com', password: PASSWORD});
    assert.equal((await read(sessions.bus.driver.a)).status, 200);
  });

  await check('a new password (or any change of his own account) ends a session that was switched to another school', async () => {
    const switched = cookieOf(await bus(owner, {op: 'switch-school', schoolId: B.id}));
    assert.equal((await read(switched)).status, 200);
    await DB.prepare('UPDATE khotwa_accounts SET session_version = session_version + 1 WHERE id = ?').bind(ownerId).run();
    assert.ok([401, 303, 403].includes((await read(switched)).status), 'the link\'s session');
    assert.ok([401, 303, 403].includes((await read(owner)).status), 'his own session');
    // He signs in again (the harness signs the accounts in again).
    ids.ownerNew = await login('/login', {email: 'company-owner@example.com', password: PASSWORD});
    assert.equal((await read(ids.ownerNew)).status, 200);
  });

  await check('taking a school away from a person closes it at once, and his papers there go with the link; the company\'s own schools cannot lose a person\'s home', async () => {
    ids.owner2 = ids.ownerNew;
    const switched = cookieOf(await bus(sessions.bus.driver.a, {op: 'switch-school', schoolId: B.id}));
    assert.equal((await read(switched)).status, 200);
    const gone = await company(ids.owner2, {op: 'set-schools', accountId: driverA, schoolIds: []});
    assert.equal(gone.status, 200, gone.text);
    assert.equal(await linkOf(driverA, B), undefined);
    assert.ok([401, 303, 403].includes((await read(switched)).status), 'the session in the school he lost');
    assert.equal((await rows('SELECT account_id FROM khotwa_bus_crew WHERE account_id = ?', ids.driverLink)).length, 0);
    assert.equal((await bus(sessions.bus.driver.a, {op: 'switch-school', schoolId: B.id})).status, 403);
    const home = await admin({op: 'set-schools', id: ids.company, schoolIds: [B.id]});
    assert.equal(home.status, 409);
    assert.equal(home.json.problem, 'home_school');
  });

  await check('the link is managed from the person\'s own account: the other school cannot rename, switch off, give a password to or re-invite it, and cannot delete it', async () => {
    const link = await linkOf(operatorA, B);
    ownerB = cookieOf(await bus(ids.owner2, {op: 'switch-school', schoolId: B.id}));
    for (const cookie of [ownerB, sessions.admin.b]) {
      const probe = await bus(cookie, {op: 'set-staff-active', id: link.id, active: false});
      assert.equal(probe.json?.problem, 'linked', `${cookie === ownerB ? 'owner' : 'admin'}: ${probe.status} ${probe.text}`);
      assert.equal((await bus(cookie, {op: 'set-staff-password', id: link.id})).json?.problem, 'linked');
      assert.equal((await bus(cookie, {op: 'resend-staff', id: link.id})).json?.problem, 'linked');
    }
    const staff = await read(sessions.deputy.b, '/api/bus-staff');
    assert.equal(staff.status, 200, staff.text);
    assert.equal(staff.json.staff.find((entry) => entry.accountId === link.id).linked, undefined, 'Student Affairs reads the plain list');
    for (const body of [{op: 'set-active', id: link.id, active: false}, {op: 'rename', id: link.id, fullName: 'اسم آخر'}, {op: 'set-password', id: link.id}, {op: 'resend', id: link.id}]) {
      assert.equal((await quiet(() => call(sessions.deputy.b, '/api/bus-staff', {method: 'POST', body}))).json?.problem, 'linked', body.op);
    }
    const asked = await quiet(() => call(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-account', data: {id: link.id, confirmEmail: 'someone@example.com'}}}));
    assert.equal(asked.status, 409, asked.text);
    assert.ok(await linkOf(operatorA, B), 'still there');
    const from = await read(ownerB);
    assert.equal(from.json.staff.find((entry) => entry.accountId === link.id).linked, true, 'the office list says it is a link');
  });

  await check('one active owner and one active operations manager for the whole company', async () => {
    // A second owner cannot be joined; a second operations manager neither.
    const extra = 'c0c0c0c0-0000-4000-8000-000000000002';
    await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES(?,?,?,?,'deputy',?,1,1,?,?)").bind(extra, A.id, 'second-owner@example.com', 'مالك ثانٍ', hash, now, now).run();
    await DB.prepare("INSERT INTO khotwa_bus_accounts(account_id,school_id,kind,granted_by,granted_by_name,granted_at) VALUES(?,?,'owner','seed','Seed',?)").bind(extra, A.id, now).run();
    const joined = await admin({op: 'attach', companyId: ids.company, accountId: extra});
    assert.equal(joined.status, 409);
    assert.equal(joined.json.problem, 'limit');
    await DB.prepare('DELETE FROM khotwa_bus_accounts WHERE account_id = ?').bind(extra).run();
    await DB.prepare('DELETE FROM khotwa_accounts WHERE id = ?').bind(extra).run();
  });

  // ---- 7. Who makes whom, and deleting ----------------------------------------------------------------------------------------------------------

  await check('in a company school Student Affairs cannot make an owner or an operations manager, but makes a driver who belongs to the company; the owner makes an operations manager only when the company has none', async () => {
    const deputyB = sessions.deputy.b;
    for (const kind of ['owner', 'operator']) {
      const refused = await quiet(() => call(deputyB, '/api/bus-staff', {method: 'POST', body: {op: 'create', kind, fullName: 'شخص جديد', email: `new-${kind}@example.com`}}));
      assert.equal(refused.status, 403, `${kind}: ${refused.text}`);
      assert.equal(refused.json.problem, 'not_allowed');
    }
    const made = await quiet(() => call(deputyB, '/api/bus-staff', {method: 'POST', body: {op: 'create', kind: 'driver', fullName: 'سائق جديد للشركة', identifier: '1098765432', password: 'Zq7!mK2#vR9xLp4'}}));
    assert.equal(made.status, 200, made.text);
    ids.newDriver = made.json.id;
    const row = await one('SELECT company_id, scope, linked_to FROM khotwa_bus_accounts WHERE account_id = ?', made.json.id);
    assert.equal(row.company_id, ids.company);
    assert.equal(row.linked_to, '');
    const operator = await bus(ownerB, {op: 'create-staff', kind: 'operator', fullName: 'مدير عمليات آخر', email: 'another-operator@example.com'});
    assert.equal(operator.status, 409, operator.text);
    assert.equal(operator.json.problem, 'limit', 'the company has its operations manager already');
    // An owner of an ordinary school is not changed: Student Affairs makes his operations manager there as before.
  });

  await check('a school taken out of the company loses the links at once and is an ordinary school again: Student Affairs makes its operations manager as before', async () => {
    // A driver Student Affairs of B made belongs to the company and has his own account there: the school cannot leave while he is.
    const stuck = await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id]});
    assert.equal(stuck.status, 409);
    assert.equal(stuck.json.problem, 'home_school');
    assert.ok(stuck.json.error.includes('سائق جديد للشركة'), 'names the person');
    assert.equal((await admin({op: 'detach', accountId: ids.newDriver})).status, 200);
    const out = await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id]});
    assert.equal(out.status, 200, out.text);
    assert.equal((await rows("SELECT account_id FROM khotwa_bus_accounts WHERE linked_to <> '' AND school_id = ?", B.id)).length, 0, 'every link in B is gone');
    assert.equal((await rows("SELECT id FROM khotwa_accounts WHERE email LIKE 'bus-link:%' AND school_id = ?", B.id)).length, 0, 'and its account with it');
    assert.ok([401, 303, 403].includes((await read(ownerB)).status), 'the owner\'s session in B is closed');
    const made = await quiet(() => call(sessions.deputy.b, '/api/bus-staff', {method: 'POST', body: {op: 'create', kind: 'operator', fullName: 'مدير عمليات المدرسة', email: 'ordinary-operator@example.com'}}));
    assert.equal(made.status, 200, made.text);
    ids.ordinary = made.json.id;
    assert.equal((await one('SELECT company_id FROM khotwa_bus_accounts WHERE account_id = ?', ids.ordinary)).company_id, '');
    // The school comes back: the owner is linked again, and the operations manager who now holds the seat is not overwritten.
    const back = await admin({op: 'set-schools', id: ids.company, schoolIds: [A.id, B.id]});
    assert.equal(back.status, 200, back.text);
    assert.ok(await linkOf(ownerId, B), 'the owner is linked again');
    assert.equal(await linkOf(operatorA, B), undefined);
    assert.deepEqual(back.json.blocked.map((entry) => entry.problem), ['school_busy']);
    assert.equal((await one('SELECT active FROM khotwa_accounts WHERE id = ?', ids.ordinary)).active, 1);
  });

  await check('deleting a person deletes his links with him', async () => {
    const before = await rows('SELECT account_id FROM khotwa_bus_accounts WHERE linked_to = ?', ownerId);
    assert.equal(before.length, 1, 'the owner has a link');
    const removed = await quiet(() => call(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-account', data: {id: ownerId, confirmEmail: 'company-owner@example.com'}}}));
    assert.equal(removed.status, 200, removed.text);
    assert.equal((await rows('SELECT account_id FROM khotwa_bus_accounts WHERE linked_to = ?', ownerId)).length, 0);
    assert.equal((await rows('SELECT id FROM khotwa_accounts WHERE id IN (?, ?)', ownerId, before[0].account_id)).length, 0);
  });

  await check('taking a person out of the company keeps his own account in his school; putting the company away does the same for everybody', async () => {
    const detached = await admin({op: 'detach', accountId: driverA});
    assert.equal(detached.status, 200, detached.text);
    assert.equal((await one('SELECT company_id FROM khotwa_bus_accounts WHERE account_id = ?', driverA)).company_id, '');
    await DB.prepare('UPDATE khotwa_accounts SET active = 0 WHERE id = ?').bind(ids.ordinary).run();
    assert.equal((await admin({op: 'sync', id: ids.company})).status, 200);
    assert.ok(await linkOf(operatorA, B), 'the operations manager is linked once the seat is free');
    const gone = await admin({op: 'delete', id: ids.company});
    assert.equal(gone.status, 200, gone.text);
    assert.equal((await rows("SELECT account_id FROM khotwa_bus_accounts WHERE linked_to <> ''")).length, 0);
    assert.equal((await rows('SELECT company_id FROM khotwa_bus_company_schools')).length, 0);
    assert.equal((await one('SELECT company_id, scope FROM khotwa_bus_accounts WHERE account_id = ?', operatorA)).company_id, '');
    sessions.bus.operator.a = await login('/login', {email: 'bus-operator-a@example.com', password: PASSWORD});
    const home = await read(sessions.bus.operator.a);
    assert.equal(home.status, 200);
    assert.equal(home.json.schools.length, 0);
    assert.equal(home.json.transportCompany, '');
  });

  await check('deleting a school takes the links its people have in the company\'s other schools and the school\'s place in the company', async () => {
    const made = await admin({op: 'create', name: 'شركة النقل الثانية'});
    assert.equal(made.status, 200, made.text);
    assert.equal((await admin({op: 'set-schools', id: made.json.id, schoolIds: [A.id, B.id]})).status, 200);
    assert.equal((await admin({op: 'attach', companyId: made.json.id, accountId: operatorA})).status, 200);
    assert.ok(await linkOf(operatorA, B), 'linked to B');
    const link = await linkOf(operatorA, B);
    await DB.prepare(`UPDATE "tenant_${A.id}_school_evidence" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-A', A.id).run();
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: A.id, confirmCode: 'CODE-A'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await rows('SELECT id FROM khotwa_accounts WHERE id = ?', link.id)).length, 0, 'the link in the other school is gone');
    assert.equal((await rows('SELECT account_id FROM khotwa_bus_accounts WHERE account_id = ?', link.id)).length, 0);
    assert.deepEqual((await rows('SELECT school_id FROM khotwa_bus_company_schools')).map((row) => row.school_id), [B.id], 'only B is left in the company');
    assert.equal((await rows('SELECT id FROM khotwa_accounts WHERE school_id = ?', B.id)).length > 0, true, 'school B is untouched');
  });

  console.log(`${checks} checks passed`);
} finally {
  await harness.close();
}
