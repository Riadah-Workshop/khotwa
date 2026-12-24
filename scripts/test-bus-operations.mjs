// The transport's operations (drizzle/0058_bus_operations.sql, lib/bus-staff.ts, lib/bus-fleet.ts, lib/bus-documents.ts, lib/bus-company.ts, lib/bus-plan.ts, app/api/bus, docs/SCHOOL-BUS.md),
// through the real gateway, the real routes and a real database.
//   1. Who makes whom: the administrator makes the owner, the owner the operations manager, either of them the drivers; one of each at a time; nobody makes the kind above his own
//   2. The owner's own rights: the monthly fee and the school's place, kept next to the speed limit without touching it
//   3. The fleet: make, type and seats from the lists, the plate; a bus made before the lists still saves
//   4. The papers: a PDF or a JPG of at most 2 MB with the day it expires; replaced, renewed, deleted; read by the office of the same school only; gone with the driver
//   5. The route of the day: an auto route has no stops to draw; the plan is built from the parents' places and the absence excuses; a trip starts from it; hand-drawn routes are as before
import assert from 'node:assert/strict';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {PASSWORD, createHarness} from './support/school-harness.mjs';
import {hashPassword} from '../lib/account-security.ts';
import {eraseSchoolBus} from '../lib/bus-setup.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; const warn = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = log; console.warn = warn; } };

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, tenancy, schoolByKey, seeded, login, renewSessions} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
    const response = await serve(cookie, pathname, {method, body});
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, bytes, headers: response.headers};
  };
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
  const get = (cookie, query = '') => quiet(() => call(cookie, `/api/bus${query}`));
  const staff = (cookie, body) => quiet(() => call(cookie, '/api/bus-staff', {method: 'POST', body}));
  // A driver or an escort who sends a step of the office is answered «bad input» (the route does not even say the step exists); either answer is a refusal.
  const refusedToCrew = (answer) => [400, 403].includes(answer.status);
  const exec = (school, sql, ...params) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, () => tenancy.getTenantDb().prepare(sql).bind(...params).run());
  const addStudent = (school, id, name) => exec(school, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)', id, name, 'الرابع', 'أ', 'ولي أمر سري', '0555550000', 'ملاحظة سرية', '2026-12-01', '2026-12-01');

  // Thursday 24 December 2026, 07:30 in Riyadh; the next school day is Sunday the 27th.
  setClock('2026-12-24T04:30:00Z');
  await renewSessions();
  const TODAY = '2026-12-24';
  const op = () => sessions.bus.operator.a;

  // The private bucket, as far as the routes use it.
  const files = new Map();
  env.BUCKET = {
    put: async (key, value) => { files.set(key, new Uint8Array(value)); },
    get: async (key) => (files.has(key) ? {body: new Response(files.get(key)).body} : null),
    delete: async (key) => { files.delete(key); },
  };
  const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const upload = (cookie, fields, bytes = PDF, name = 'paper.pdf') => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    if (bytes) form.set('file', new File([bytes], name));
    return quiet(() => call(cookie, '/api/bus/documents', {method: 'POST', body: form}));
  };
  const papers = (cookie) => quiet(() => call(cookie, '/api/bus/documents'));

  // An account made with an e-mail has no password until its invitation is followed: the test gives it one, and signs it in.
  const activate = async (id, email) => {
    await DB.prepare("UPDATE khotwa_accounts SET password_hash = ?, activated_at = ?, password_set_at = ?, invitation_status = 'accepted' WHERE id = ?").bind(await hashPassword(PASSWORD), new Date().toISOString(), new Date().toISOString(), id).run();
    return login('/login', {email, password: PASSWORD});
  };

  // ---- 1. Who makes whom --------------------------------------------------------------------------------------------------------------------

  let ownerCookie = '', managerCookie = '';
  const ids = {};
  await check('only the system administrator makes the owner, one at a time; Student Affairs, the operations manager and a driver cannot', async () => {
    const body = {op: 'create', kind: 'owner', fullName: 'صاحب النقل التجريبي', email: 'owner-a@example.com'};
    const refused = await staff(sessions.deputy.a, body);
    assert.equal(refused.status, 403, refused.text);
    assert.equal(refused.json.problem, 'not_allowed');
    assert.equal((await bus(op(), {op: 'create-staff', kind: 'owner', fullName: 'صاحب آخر للنقل', email: 'owner-x@example.com'})).status, 403);
    assert.ok(refusedToCrew(await bus(sessions.bus.driver.a, {op: 'create-staff', kind: 'owner', fullName: 'صاحب آخر للنقل', email: 'owner-y@example.com'})));
    assert.equal((await staff(sessions.manager.a, body)).status, 403, 'the school manager is not in this route');
    const made = await staff(sessions.admin.a, body);
    assert.equal(made.status, 200, made.text);
    ids.owner = made.json.id;
    const row = await one('SELECT kind, school_id, granted_by FROM khotwa_bus_accounts WHERE account_id = ?', ids.owner);
    assert.deepEqual({...row}, {kind: 'owner', school_id: A.id, granted_by: 'school'});
    const second = await staff(sessions.admin.a, {...body, email: 'owner-2@example.com'});
    assert.equal(second.json.problem, 'limit', 'one owner at a time');
    assert.equal((await staff(sessions.admin.b, {...body, email: 'owner-b@example.com'})).status, 200, 'the other school has its own');
    ownerCookie = await activate(ids.owner, 'owner-a@example.com');
  });

  await check('the owner signs in to the same page as the operations manager, with the owner\'s rights and the school\'s settings', async () => {
    const owner = await get(ownerCookie);
    assert.equal(owner.status, 200, owner.text);
    assert.equal(owner.json.me.kind, 'owner');
    assert.equal(owner.json.me.owns, true);
    assert.equal(owner.json.me.runsTrips, false);
    assert.deepEqual(owner.json.company, {monthlyFeeSar: 0, school: null});
    assert.deepEqual(owner.json.papers, {expired: 0, soon: 0, missing: 2}, 'the seeded driver has neither paper yet');
    const manager = await get(op());
    assert.equal(manager.json.me.kind, 'operator');
    assert.equal(manager.json.me.owns, false);
    assert.ok(manager.json.company && manager.json.papers, 'the operations manager sees the settings too');
    assert.equal((await get(sessions.bus.driver.a)).json.company, null, 'a driver sees none of it');
    assert.equal((await get(sessions.bus.driver.a)).json.me.owns, false);
    // The owner runs no trip, as the operations manager does not.
    assert.equal((await bus(ownerCookie, {op: 'start', routeId: 'x'})).status, 403);
    // The owner does not reach other schools' pages or the school's student records.
    for (const path of ['/api/students', '/api/bus-school', '/api/bus-staff']) assert.equal((await quiet(() => call(ownerCookie, path))).status, 403, path);
  });

  await check('the owner makes the operations manager after the one there is is switched off, and the operations manager makes drivers and escorts only', async () => {
    const mail = {op: 'create-staff', kind: 'operator', fullName: 'مدير العمليات الجديد', email: 'ops-a@example.com'};
    assert.equal((await bus(ownerCookie, mail)).json.problem, 'limit', 'the school already has one');
    const seededOp = (await rows("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND kind = 'operator'", A.id))[0].account_id;
    assert.equal((await bus(op(), {op: 'set-staff-active', id: seededOp, active: false})).status, 404, 'the operations manager does not switch off his own kind');
    assert.equal((await bus(ownerCookie, {op: 'set-staff-active', id: seededOp, active: false})).status, 200);
    const made = await bus(ownerCookie, mail);
    assert.equal(made.status, 200, made.text);
    ids.manager = made.json.id;
    assert.equal((await bus(ownerCookie, {op: 'set-staff-active', id: seededOp, active: true})).json.problem, 'limit', 'the old one cannot come back beside the new one');
    managerCookie = await activate(ids.manager, 'ops-a@example.com');
    assert.equal((await get(managerCookie)).json.me.kind, 'operator');
    for (const kind of ['owner', 'operator']) assert.equal((await bus(managerCookie, {op: 'create-staff', kind, fullName: 'حساب أعلى منه', email: `${kind}-z@example.com`})).status, 403, kind);
    assert.equal((await bus(managerCookie, {op: 'create-staff', kind: 'driver', fullName: 'سائق الشركة', identifier: '1098765001', password: 'Orchard-Tractor-4471-sky'})).status, 200);
    assert.equal((await bus(ownerCookie, {op: 'create-staff', kind: 'escort', fullName: 'مرافقة الشركة', identifier: '2098765002', password: 'Orchard-Tractor-4471-sky'})).status, 200);
    // The operations manager does not touch the owner, and the owner's account is not in the lists the manager can act on.
    for (const body of [{op: 'set-staff-active', id: ids.owner, active: false}, {op: 'set-staff-password', id: ids.owner, password: 'Orchard-Tractor-4471-sky'}, {op: 'resend-staff', id: ids.owner}]) assert.equal((await bus(managerCookie, body)).status, 404, body.op);
    // Student Affairs may still make the operations manager (as before) but not switch the owner off.
    assert.equal((await staff(sessions.deputy.a, {op: 'set-active', id: ids.owner, active: false})).status, 404);
    // The school's other side is untouched.
    assert.equal((await bus(sessions.bus.operator.b, {op: 'set-staff-active', id: ids.owner, active: false})).status, 404);
  });

  // ---- 2. The owner's rights ----------------------------------------------------------------------------------------------------------------

  await check('the monthly fee is the owner\'s (and the administrator\'s), a whole number of riyals up to 20000, and the speed limit beside it stays', async () => {
    assert.ok(refusedToCrew(await bus(sessions.bus.driver.a, {op: 'set-fee', feeSar: 100})));
    assert.equal((await bus(managerCookie, {op: 'set-fee', feeSar: 100})).status, 403, 'the operations manager does not set the price');
    assert.equal((await bus(managerCookie, {op: 'set-speed-limit', limitKmh: 70})).status, 200);
    for (const bad of [-1, 20001, 12.5, 'abc', null, undefined, {}, [], 1e9]) assert.equal((await bus(ownerCookie, {op: 'set-fee', feeSar: bad})).json.problem, 'bad_fee', String(bad));
    const set = await bus(ownerCookie, {op: 'set-fee', feeSar: 150});
    assert.deepEqual([set.status, set.json.feeSar], [200, 150]);
    assert.equal((await bus(ownerCookie, {op: 'set-fee', feeSar: '175'})).json.feeSar, 175, 'a number typed in a field arrives as text');
    assert.equal((await bus(sessions.admin.a, {op: 'set-fee', feeSar: 160})).json.feeSar, 160, 'the administrator inside the school may too');
    assert.equal((await bus(ownerCookie, {op: 'set-fee', feeSar: 150})).status, 200);
    const row = await one('SELECT speed_limit_kmh, monthly_fee_sar FROM khotwa_bus_settings WHERE school_id = ?', A.id);
    assert.deepEqual({...row}, {speed_limit_kmh: 70, monthly_fee_sar: 150});
    assert.equal((await get(managerCookie)).json.company.monthlyFeeSar, 150, 'the operations manager sees the price');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_settings WHERE school_id = ?', B.id)).n, 0, 'the other school has none');
  });

  await check('the school\'s place is set by the office, as two true numbers, and nobody else', async () => {
    assert.ok(refusedToCrew(await bus(sessions.bus.driver.a, {op: 'set-school-place', lat: 24.7, lng: 46.7})));
    for (const bad of [{lat: 91, lng: 46.7}, {lat: 24.7, lng: 181}, {lat: 'a', lng: 1}, {lat: 24.7}, {}]) assert.equal((await bus(managerCookie, {op: 'set-school-place', ...bad})).json.problem, 'bad_place', JSON.stringify(bad));
    assert.equal((await bus(managerCookie, {op: 'set-school-place', lat: 24.7000012, lng: 46.7000012})).status, 200);
    assert.deepEqual((await get(ownerCookie)).json.company, {monthlyFeeSar: 150, school: {lat: 24.7, lng: 46.7}}, 'rounded to five decimals, the fee kept');
    assert.equal((await one('SELECT speed_limit_kmh FROM khotwa_bus_settings WHERE school_id = ?', A.id)).speed_limit_kmh, 70);
  });

  // ---- 3. The fleet -------------------------------------------------------------------------------------------------------------------------

  await check('a bus is chosen from the lists; seats follow the type; the plate is there; an old bus saves as before and keeps its lists', async () => {
    const made = await bus(managerCookie, {op: 'save-bus', name: 'الكوستر الأول', make: 'toyota', type: 'coaster', capacity: 26, plate: 'أ ب ج 1234'});
    assert.equal(made.status, 200, made.text);
    ids.bus = made.json.id;
    const listed = (await get(managerCookie)).json.buses.find((b) => b.id === ids.bus);
    assert.deepEqual([listed.make, listed.type, listed.capacity, listed.plate], ['toyota', 'coaster', 26, 'أ ب ج 1234']);
    for (const bad of [{make: 'toyota', type: 'coaster', capacity: 40}, {make: 'toyota', type: 'coaster', capacity: 26, plate: 'x'}, {make: 'tesla', type: 'coaster', capacity: 26, plate: 'ABC 123'}, {make: 'toyota', type: 'rocket', capacity: 26, plate: 'ABC 123'}, {make: 'toyota', capacity: 26, plate: 'ABC 123'}]) {
      const refused = await bus(managerCookie, {op: 'save-bus', name: 'حافلة مرفوضة', ...bad});
      assert.equal(refused.json.problem, 'bad_fleet', JSON.stringify(bad));
    }
    const hiace = await bus(managerCookie, {op: 'save-bus', name: 'الهايس', make: 'hyundai', type: 'hiace', capacity: 14, plate: 'هـ و ز 5678'});
    ids.hiace = hiace.json.id;
    assert.equal(hiace.status, 200);
    // The old way (name, plate, seats) still works, and editing that way keeps the lists the bus has.
    const edited = await bus(managerCookie, {op: 'save-bus', id: ids.bus, name: 'الكوستر الأول', plate: 'أ ب ج 1234', capacity: 22, active: true});
    assert.equal(edited.status, 200);
    const after = (await get(managerCookie)).json.buses.find((b) => b.id === ids.bus);
    assert.deepEqual([after.make, after.type, after.capacity], ['toyota', 'coaster', 22], 'the lists are kept; seats are what was sent');
    const old = await bus(managerCookie, {op: 'save-bus', name: 'باص قديم', plate: '', capacity: 33});
    assert.equal(old.status, 200);
    const oldRow = (await get(managerCookie)).json.buses.find((b) => b.id === old.json.id);
    assert.deepEqual([oldRow.make, oldRow.type, oldRow.capacity], ['', '', 33]);
    // Changing the lists again works through the form's own fields.
    assert.equal((await bus(managerCookie, {op: 'save-bus', id: ids.bus, name: 'الكوستر الأول', make: 'toyota', type: 'coaster', capacity: 26, plate: 'أ ب ج 1234', active: true})).status, 200);
    // A driver cannot save a bus; the other school sees none of these.
    assert.ok(refusedToCrew(await bus(sessions.bus.driver.a, {op: 'save-bus', name: 'سائق يحاول', make: 'toyota', type: 'coaster', capacity: 26, plate: 'ABC 123'})));
    assert.ok(!(await get(sessions.bus.operator.b)).text.includes('الكوستر الأول'));
  });

  // ---- 4. The papers ------------------------------------------------------------------------------------------------------------------------

  const driverId = async () => (await rows("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND kind = 'driver' ORDER BY granted_at, account_id", A.id));
  await check('the office keeps a paper: a PDF or a JPG of at most 2 MB with the day it expires; every other file, day or subject is refused and nothing is left in the bucket', async () => {
    const fields = {subjectKind: 'bus', subjectId: ids.bus, docKind: 'bus_license', expiresOn: '2027-06-01'};
    const saved = await upload(managerCookie, fields);
    assert.equal(saved.status, 200, saved.text);
    ids.license = saved.json.id;
    assert.equal(files.size, 1);
    const before = files.size;
    assert.equal((await upload(managerCookie, fields, PNG, 'paper.png')).json.problem, 'file_type', 'a picture that is not a JPG');
    assert.equal((await upload(managerCookie, fields, new TextEncoder().encode('MZ not a pdf, only named so'), 'virus.pdf')).json.problem, 'file_type', 'the type is read from the first bytes, never the name');
    const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set(PDF);
    assert.equal((await upload(managerCookie, fields, big)).status, 413);
    assert.equal((await upload(managerCookie, fields, null)).json.problem, 'no_file');
    for (const day of ['', '2027-13-01', 'tomorrow', '1999-12-31', '2050-01-01', '2027-02-30']) assert.equal((await upload(managerCookie, {...fields, docKind: 'inspection', expiresOn: day})).json.problem, 'bad_expiry', day);
    for (const bad of [{subjectKind: 'bus', docKind: 'iqama'}, {subjectKind: 'driver', subjectId: ids.bus, docKind: 'driver_license'}, {subjectKind: 'car'}, {docKind: 'x'}, {subjectKind: 'bus', subjectId: 'nobody'}]) {
      const refused = await upload(managerCookie, {...fields, expiresOn: '2027-06-01', ...bad});
      assert.ok(['bad_input', 'not_found'].includes(refused.json.problem), `${JSON.stringify(bad)}: ${refused.text}`);
    }
    assert.equal(files.size, before, 'nothing refused left a file behind');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE school_id = ?', A.id)).n, 1);
    const jpg = await upload(ownerCookie, {...fields, docKind: 'inspection', expiresOn: '2026-12-24'}, JPG, 'فحص.jpg');
    assert.equal(jpg.status, 200, 'the owner keeps papers too');
    ids.inspection = jpg.json.id;
    const row = await one('SELECT file_mime, file_size, file_name, uploaded_by_name FROM khotwa_bus_documents WHERE id = ?', ids.inspection);
    assert.deepEqual([row.file_mime, row.file_size, row.file_name], ['image/jpeg', JPG.length, 'فحص.jpg']);
  });

  await check('the list says where each paper stands today, and the office\'s totals count the expired, the ending soon and the missing of active buses and drivers', async () => {
    const drivers = await driverId();
    assert.ok(drivers.length >= 2, 'the seeded driver and the one the operations manager made');
    const list = (await papers(managerCookie)).json;
    assert.equal(list.today, TODAY);
    const mine = list.subjects.find((s) => s.subjectId === ids.bus);
    assert.deepEqual(mine.docs.map((d) => [d.kind, d.status]), [['bus_license', 'valid'], ['inspection', 'soon']]);
    assert.equal(mine.docs[1].daysLeft, 0, 'valid through the last day');
    assert.equal(list.subjects.find((s) => s.subjectId === ids.hiace).docs.every((d) => d.status === 'missing'), true);
    // Total: active buses and drivers; 3 buses (the old one too) × 2 + drivers × 2 papers, less the two kept.
    const drivingNow = list.subjects.filter((s) => s.subjectKind === 'driver' && s.active).length;
    assert.deepEqual(list.totals, {expired: 0, soon: 1, missing: (3 * 2 + drivingNow * 2) - 2});
    assert.deepEqual((await get(ownerCookie)).json.papers, list.totals);
    await upload(managerCookie, {subjectKind: 'bus', subjectId: ids.hiace, docKind: 'bus_license', expiresOn: '2026-12-23'});
    assert.equal((await papers(managerCookie)).json.totals.expired, 1, 'yesterday is expired');
    // A school sees its own subjects only.
    const other = (await papers(sessions.bus.operator.b)).json;
    assert.ok(!other.subjects.some((s) => s.subjectId === ids.bus));
    assert.deepEqual(other.totals.expired, 0);
  });

  await check('a driver\'s licence and ID are the driver\'s: kept for a driver of this school, never for an escort or for another school\'s driver', async () => {
    const [{account_id: seededDriver}] = await rows("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND kind = 'driver' AND login_identifier = '' LIMIT 1", A.id);
    const otherDriver = (await rows("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND kind = 'driver' LIMIT 1", B.id))[0].account_id;
    const escort = (await rows("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND kind = 'escort' LIMIT 1", A.id))[0].account_id;
    const fields = {subjectKind: 'driver', docKind: 'driver_license', expiresOn: '2028-01-01'};
    assert.equal((await upload(managerCookie, {...fields, subjectId: seededDriver})).status, 200);
    assert.equal((await upload(managerCookie, {...fields, subjectId: escort})).json.problem, 'not_found');
    assert.equal((await upload(managerCookie, {...fields, subjectId: otherDriver})).json.problem, 'not_found', 'another school\'s driver');
    assert.equal((await upload(managerCookie, {...fields, subjectId: ids.bus})).json.problem, 'not_found', 'a bus is not a driver');
    ids.driver = seededDriver;
    assert.equal((await upload(managerCookie, {...fields, subjectId: seededDriver, docKind: 'iqama', expiresOn: '2026-12-01'}, JPG)).status, 200);
    const mine = (await papers(managerCookie)).json.subjects.find((s) => s.subjectId === seededDriver);
    assert.deepEqual(mine.docs.map((d) => d.status), ['valid', 'expired']);
  });

  await check('a new paper of the same kind replaces the old one, and the old file leaves the bucket', async () => {
    const first = await one('SELECT id, file_key FROM khotwa_bus_documents WHERE id = ?', ids.license);
    assert.ok(files.has(first.file_key));
    const again = await upload(managerCookie, {subjectKind: 'bus', subjectId: ids.bus, docKind: 'bus_license', expiresOn: '2028-02-01'}, JPG, 'new.jpg');
    assert.equal(again.json.id, ids.license, 'one paper of each kind');
    const row = await one('SELECT file_key, expires_on, file_mime FROM khotwa_bus_documents WHERE id = ?', ids.license);
    assert.notEqual(row.file_key, first.file_key);
    assert.equal(row.expires_on, '2028-02-01');
    assert.ok(!files.has(first.file_key) && files.has(row.file_key), 'the old file is gone, the new one is there');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', ids.bus, 'bus_license')).n, 1);
    assert.ok(row.file_key.startsWith(`bus-documents/${A.id}/${ids.license}/`), 'the school and the paper are in the key');
  });

  await check('the file leaves the bucket only to the office of the same school, as a download that is never run or kept', async () => {
    const got = await quiet(() => call(managerCookie, `/api/bus/documents?file=${ids.inspection}`));
    assert.equal(got.status, 200);
    assert.deepEqual([...got.bytes], [...JPG]);
    assert.equal(got.headers.get('content-type'), 'image/jpeg');
    assert.match(got.headers.get('content-disposition'), /^attachment;/);
    assert.equal(got.headers.get('cache-control'), 'private, no-store');
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.match((await quiet(() => call(ownerCookie, `/api/bus/documents?file=${ids.inspection}&view=1`))).headers.get('content-disposition'), /^inline;/);
    assert.equal((await quiet(() => call(sessions.bus.operator.b, `/api/bus/documents?file=${ids.inspection}`))).status, 404, 'another school');
    assert.equal((await quiet(() => call(sessions.bus.driver.a, `/api/bus/documents?file=${ids.inspection}`))).status, 403, 'a driver');
    assert.equal((await quiet(() => call(sessions.bus.escort.a, '/api/bus/documents'))).status, 403, 'an escort');
    for (const who of [sessions.deputy.a, sessions.manager.a, sessions.parent.a]) assert.equal((await quiet(() => call(who, `/api/bus/documents?file=${ids.inspection}`))).status, 403);
    assert.equal((await quiet(() => call(sessions.admin.a, '/api/bus/documents'))).status, 200, 'the administrator inside the school');
    assert.equal((await quiet(() => call(sessions.admin.default, '/api/bus/documents'))).status, 403, 'not from the legacy section');
    assert.equal((await quiet(() => call(managerCookie, '/api/bus/documents?file=nope'))).status, 404);
    for (const body of [{op: 'delete', id: ids.inspection}, {op: 'set-expiry', id: ids.inspection, expiresOn: '2030-01-01'}]) assert.equal((await quiet(() => call(sessions.bus.driver.a, '/api/bus/documents', {method: 'POST', body}))).status, 403);
    assert.equal((await quiet(() => call(sessions.bus.operator.b, '/api/bus/documents', {method: 'POST', body: {op: 'delete', id: ids.inspection}}))).status, 404, 'another school cannot delete it');
  });

  await check('a renewed day, and taking a paper away, change the row and the bucket together', async () => {
    assert.equal((await quiet(() => call(managerCookie, '/api/bus/documents', {method: 'POST', body: {op: 'set-expiry', id: ids.inspection, expiresOn: '2027-12-24'}}))).status, 200);
    assert.equal((await one('SELECT expires_on FROM khotwa_bus_documents WHERE id = ?', ids.inspection)).expires_on, '2027-12-24');
    assert.equal((await quiet(() => call(managerCookie, '/api/bus/documents', {method: 'POST', body: {op: 'set-expiry', id: ids.inspection, expiresOn: 'soon'}}))).json.problem, 'bad_expiry');
    const key = (await one('SELECT file_key FROM khotwa_bus_documents WHERE id = ?', ids.inspection)).file_key;
    assert.ok(files.has(key));
    assert.equal((await quiet(() => call(managerCookie, '/api/bus/documents', {method: 'POST', body: {op: 'delete', id: ids.inspection}}))).status, 200);
    assert.ok(!files.has(key));
    assert.equal(await one('SELECT id FROM khotwa_bus_documents WHERE id = ?', ids.inspection), undefined);
    assert.equal((await quiet(() => call(managerCookie, '/api/bus/documents', {method: 'POST', body: {op: 'delete', id: ids.inspection}}))).status, 404);
  });

  await check('deleting a bus takes its papers and files with it; deleting a driver\'s account does the same from the administrator\'s console', async () => {
    const throwaway = await bus(managerCookie, {op: 'save-bus', name: 'حافلة للحذف', make: 'isuzu', type: 'large_bus', capacity: 50, plate: 'ح ذ ف 111'});
    await upload(managerCookie, {subjectKind: 'bus', subjectId: throwaway.json.id, docKind: 'inspection', expiresOn: '2027-01-01'});
    const key = (await one('SELECT file_key FROM khotwa_bus_documents WHERE subject_id = ?', throwaway.json.id)).file_key;
    assert.ok(files.has(key));
    assert.equal((await bus(managerCookie, {op: 'delete-bus', id: throwaway.json.id})).status, 200);
    assert.ok(!files.has(key));
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE subject_id = ?', throwaway.json.id)).n, 0);
    // A driver with a number: his papers go when the administrator deletes his account.
    const made = await bus(managerCookie, {op: 'create-staff', kind: 'driver', fullName: 'سائق سيُحذف', identifier: '1098765099', password: 'Orchard-Tractor-4471-sky'});
    await upload(managerCookie, {subjectKind: 'driver', subjectId: made.json.id, docKind: 'driver_license', expiresOn: '2027-03-03'});
    const driverKey = (await one('SELECT file_key FROM khotwa_bus_documents WHERE subject_id = ?', made.json.id)).file_key;
    assert.ok(files.has(driverKey));
    const gone = await quiet(() => call(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-account', data: {id: made.json.id, confirmEmail: '1098765099'}}}));
    assert.equal(gone.status, 200, gone.text);
    assert.ok(!files.has(driverKey));
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE subject_id = ?', made.json.id)).n, 0);
  });

  // ---- 5. The route of the day --------------------------------------------------------------------------------------------------------------

  // The children: a morning pick-up of six, two of them brothers who live at one door, one with no place yet, one whose parent sent an excuse for today.
  const kids = {
    north: ['bus-op-north', 'ناصر الشمالي', 24.7120, 46.7000], brotherOne: ['bus-op-b1', 'خالد الأول', 24.7060, 46.7040], brotherTwo: ['bus-op-b2', 'ماجد الثاني', 24.70602, 46.70401],
    east: ['bus-op-east', 'سعد الشرقي', 24.7010, 46.7090], near: ['bus-op-near', 'لؤي القريب', 24.7020, 46.7005], lost: ['bus-op-lost', 'نواف بلا موقع', null, null],
  };
  const absentChild = seeded[A.id].students.id;
  for (const [id, name] of Object.values(kids)) await addStudent(A, id, name);
  for (const [id, , lat, lng] of Object.values(kids)) {
    if (lat === null) continue;
    await DB.prepare("INSERT INTO khotwa_bus_homes(school_id, student_id, lat, lng, label, consent_at, consent_phone, consent_version, updated_at) VALUES(?, ?, ?, ?, 'بيت', ?, ?, 1, ?)").bind(A.id, id, lat, lng, '2026-12-20T00:00:00Z', '0555550000', '2026-12-20T00:00:00Z').run();
  }
  await DB.prepare("INSERT INTO khotwa_bus_homes(school_id, student_id, lat, lng, label, consent_at, consent_phone, consent_version, updated_at) VALUES(?, ?, 24.7040, 46.7060, 'بيت', ?, ?, 1, ?)").bind(A.id, absentChild, '2026-12-20T00:00:00Z', '0555550000', '2026-12-20T00:00:00Z').run();
  const excuse = await call(sessions.parent.a, '/api/parent/absence', {method: 'POST', body: {op: 'create', schoolId: A.id, studentId: absentChild, from: TODAY, to: TODAY, kind: 'sick', note: ''}});
  assert.equal(excuse.status, 200, excuse.text);

  await check('an auto route has no stops to draw: the office adds none, the children are put on it by name, and both directions at once', async () => {
    const morning = await bus(managerCookie, {op: 'save-route', busId: ids.bus, name: 'الذهاب الصباحي', direction: 'to_school', plannedStart: '06:30', planMode: 'auto'});
    const noon = await bus(managerCookie, {op: 'save-route', busId: ids.bus, name: 'العودة', direction: 'from_school', plannedStart: '12:30', planMode: 'auto'});
    assert.equal(morning.status, 200, morning.text);
    ids.morning = morning.json.id; ids.noon = noon.json.id;
    const route = (await get(managerCookie)).json.buses.find((b) => b.id === ids.bus).routes.find((r) => r.id === ids.morning);
    assert.deepEqual([route.planMode, route.stops], ['auto', []], 'the hidden stop is not listed');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_stops WHERE route_id = ? AND auto = 1', ids.morning)).n, 1);
    for (const body of [{op: 'save-stop', routeId: ids.morning, name: 'محطة يدوية', plannedTime: ''}, {op: 'order-stops', routeId: ids.morning, ids: []}]) {
      const refused = await bus(managerCookie, body);
      assert.deepEqual([refused.status, refused.json.problem], [409, 'auto_route'], body.op);
    }
    const hidden = (await one('SELECT id FROM khotwa_bus_stops WHERE route_id = ? AND auto = 1', ids.morning)).id;
    assert.equal((await bus(managerCookie, {op: 'delete-stop', id: hidden})).json.problem, 'auto_route');
    assert.equal((await bus(managerCookie, {op: 'save-stop', id: hidden, name: 'أعيد تسميتها', plannedTime: ''})).json.problem, 'auto_route');
    for (const [id] of Object.values(kids)) {
      const put = await bus(managerCookie, {op: 'set-rider', routeId: ids.morning, studentId: id, both: true});
      assert.equal(put.status, 200, put.text);
      assert.equal(put.json.alsoOther, true, 'the way home too');
    }
    const asAbsent = await bus(managerCookie, {op: 'set-rider', routeId: ids.morning, studentId: absentChild, both: false});
    assert.equal(asAbsent.json.alsoOther, false);
    await bus(managerCookie, {op: 'set-rider', routeId: ids.noon, studentId: absentChild});
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_riders WHERE route_id = ?', ids.morning)).n, 7);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_riders WHERE route_id = ?', ids.noon)).n, 7);
    // Taking one off from the way to school takes him off the way home when asked.
    const rider = await one('SELECT id FROM khotwa_bus_riders WHERE route_id = ? AND student_id = ?', ids.morning, kids.lost[0]);
    assert.equal((await bus(managerCookie, {op: 'remove-rider', id: rider.id, both: true})).status, 200);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_riders WHERE student_id = ? AND route_id IN (?, ?)', kids.lost[0], ids.morning, ids.noon)).n, 0);
    for (const routeId of [ids.morning, ids.noon]) assert.equal((await bus(managerCookie, {op: 'set-rider', routeId, studentId: kids.lost[0]})).status, 200);
    // A hand-drawn route is as before: stops by hand, a stop for each child.
    const manual = await bus(managerCookie, {op: 'save-route', busId: ids.hiace, name: 'مسار يدوي قديم', direction: 'to_school', plannedStart: ''});
    assert.equal((await get(managerCookie)).json.buses.find((b) => b.id === ids.hiace).routes[0].planMode, 'manual');
    const stop = await bus(managerCookie, {op: 'save-stop', routeId: manual.json.id, name: 'محطة المدرسة القديمة', plannedTime: '06:45'});
    assert.equal(stop.status, 200);
    ids.manual = manual.json.id; ids.manualStop = stop.json.id;
    assert.equal((await bus(managerCookie, {op: 'set-rider', routeId: ids.manual, studentId: kids.north[0]})).json.problem, 'bad_input', 'a hand-drawn route needs the stop he is on');
    assert.equal((await bus(managerCookie, {op: 'set-rider', routeId: ids.manual, stopId: stop.json.id, studentId: kids.north[0]})).status, 200);
  });

  let plan;
  await check('the plan of the day: the brothers share a stop, the child with no place is listed for his parent, the absent child is out, and the stops are in a short order ending at the school', async () => {
    const answer = await get(managerCookie, `?plan=${ids.morning}`);
    assert.equal(answer.status, 200, answer.text);
    plan = answer.json.day;
    assert.equal(plan.day, TODAY);
    assert.deepEqual(plan.school, {lat: 24.7, lng: 46.7});
    assert.equal(plan.plan.stops.length, 4, 'north, the brothers, east and near: four stops');
    const stopOf = Object.fromEntries(plan.riders.map((r) => [r.studentId, r.stop]));
    assert.equal(stopOf[kids.brotherOne[0]], stopOf[kids.brotherTwo[0]], 'one door, one stop');
    assert.deepEqual(plan.plan.noPlace, [kids.lost[0]]);
    assert.deepEqual(plan.plan.absent, [absentChild]);
    const state = Object.fromEntries(plan.riders.map((r) => [r.studentId, r.state]));
    assert.deepEqual([state[kids.lost[0]], state[absentChild], state[kids.north[0]]], ['no_place', 'absent', 'rides']);
    assert.equal(stopOf[kids.near[0]], 4, 'the nearest child to the school is the last stop before it');
    assert.equal(plan.plan.anchor, 'school');
    assert.equal(plan.plan.source, 'offline');
    assert.ok(plan.plan.distanceM > 3000 && plan.plan.minutes >= 5, `${plan.plan.distanceM} m, ${plan.plan.minutes} min`);
    // Going home is the same stops the other way, from the school.
    const home = (await get(managerCookie, `?plan=${ids.noon}`)).json.day.plan;
    assert.deepEqual(home.stops.map((s) => s.studentIds[0]), plan.plan.stops.map((s) => s.studentIds[0]).reverse());
    // The next school day is Sunday: the excuse for Thursday does not follow, so the absent child rides again.
    const next = (await get(managerCookie, `?plan=${ids.morning}&day=next`)).json.day;
    assert.equal(next.day, '2026-12-27');
    assert.deepEqual(next.plan.absent, []);
    assert.equal(next.plan.stops.length, 5);
  });

  await check('who may read the plan: the office, and the crew of that bus only; another school and a hand-drawn route answer not found', async () => {
    const driver = sessions.bus.driver.a;
    assert.equal((await get(driver, `?plan=${ids.morning}`)).status, 403, 'a driver not on this bus');
    const crewed = await bus(managerCookie, {op: 'set-crew', busId: ids.bus, accountIds: [ids.driver]});
    assert.equal(crewed.status, 200, crewed.text);
    const own = await get(driver, `?plan=${ids.morning}`);
    assert.equal(own.status, 200, own.text);
    assert.equal(own.json.day.plan.stops.length, 4);
    assert.equal((await get(sessions.bus.escort.a, `?plan=${ids.morning}`)).status, 403);
    assert.ok([403, 404].includes((await get(sessions.bus.operator.b, `?plan=${ids.morning}`)).status), 'another school');
    assert.equal((await get(managerCookie, `?plan=${ids.manual}`)).status, 404, 'a hand-drawn route has no plan to make');
    assert.equal((await get(managerCookie, '?plan=nope')).status, 403);
    assert.equal((await get(sessions.admin.a, `?plan=${ids.morning}`)).status, 200, 'the administrator inside the school');
  });

  let tripId;
  await check('a trip of an auto route starts from the day\'s plan: its stops are the plan\'s in order, every child is on it, the absent one is «not riding», and the plan is kept with the trip', async () => {
    const driver = sessions.bus.driver.a;
    const started = await bus(driver, {op: 'start', routeId: ids.morning});
    assert.equal(started.status, 200, started.text);
    tripId = started.json.trip.id;
    const stops = await rows('SELECT seq, name, lat, lng FROM khotwa_bus_trip_stops WHERE trip_id = ? ORDER BY seq', tripId);
    assert.deepEqual(stops.map((s) => s.name), ['نقطة 1', 'نقطة 2', 'نقطة 3', 'نقطة 4', 'بلا موقع محدد', 'غائبون اليوم']);
    assert.deepEqual(stops.slice(0, 4).map((s) => [s.lat, s.lng]), plan.plan.stops.map((s) => [s.lat, s.lng]));
    assert.deepEqual([stops[4].lat, stops[5].lng], [null, null]);
    const riders = await rows('SELECT student_id, stop_id FROM khotwa_bus_trip_riders WHERE trip_id = ?', tripId);
    assert.equal(riders.length, 7);
    const stopIds = await rows('SELECT stop_id, seq FROM khotwa_bus_trip_stops WHERE trip_id = ?', tripId);
    const seqOf = Object.fromEntries(stopIds.map((s) => [s.stop_id, s.seq]));
    assert.equal(seqOf[riders.find((r) => r.student_id === kids.brotherOne[0]).stop_id], seqOf[riders.find((r) => r.student_id === kids.brotherTwo[0]).stop_id]);
    assert.equal(seqOf[riders.find((r) => r.student_id === kids.lost[0]).stop_id], 5);
    assert.equal(seqOf[riders.find((r) => r.student_id === absentChild).stop_id], 6);
    const trip = await one('SELECT plan_source, plan_distance_m, plan_minutes FROM khotwa_bus_trips WHERE id = ?', tripId);
    assert.deepEqual([trip.plan_source, trip.plan_distance_m, trip.plan_minutes], ['offline', plan.plan.distanceM, plan.plan.minutes]);
    const view = (await get(driver, `?trip=${tripId}`)).json.trip;
    assert.equal(view.riders.find((r) => r.studentId === absentChild).status, 'skipped', 'the parent\'s excuse was heard from the first minute');
    assert.equal(view.riders.find((r) => r.studentId === kids.lost[0]).status, 'pending', 'the child with no place still has to be accounted for');
    // Asking again opens the same trip; the plan is not worked out again for it.
    const again = await bus(driver, {op: 'start', routeId: ids.morning});
    assert.deepEqual([again.json.created, again.json.trip.id], [false, tripId]);
  });

  await check('a parent who puts a place on the map after the trip began changes the next trip, not this one', async () => {
    await DB.prepare("INSERT INTO khotwa_bus_homes(school_id, student_id, lat, lng, label, consent_at, consent_phone, consent_version, updated_at) VALUES(?, ?, 24.7200, 46.6900, 'بيت', ?, ?, 1, ?)").bind(A.id, kids.lost[0], '2026-12-24T05:00:00Z', '0555550000', '2026-12-24T05:00:00Z').run();
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_trip_stops WHERE trip_id = ?', tripId)).n, 6);
    const next = (await get(managerCookie, `?plan=${ids.morning}`)).json.day;
    assert.deepEqual(next.plan.noPlace, []);
    assert.equal(next.plan.stops.length, 5);
  });

  await check('a hand-drawn route still starts from its own stops, as before', async () => {
    const crewed = await bus(managerCookie, {op: 'set-crew', busId: ids.hiace, accountIds: [ids.driver]});
    assert.equal(crewed.status, 200, crewed.text);
    const started = await bus(sessions.bus.driver.a, {op: 'start', routeId: ids.manual});
    assert.equal(started.status, 200, started.text);
    const stops = await rows('SELECT name FROM khotwa_bus_trip_stops WHERE trip_id = ?', started.json.trip.id);
    assert.deepEqual(stops.map((s) => s.name), ['محطة المدرسة القديمة']);
    const trip = await one('SELECT plan_source, plan_distance_m FROM khotwa_bus_trips WHERE id = ?', started.json.trip.id);
    assert.deepEqual([trip.plan_source, trip.plan_distance_m], ['', 0]);
  });

  await check('a school never reads or changes another\'s papers, settings or plan, and a school\'s erasure takes the new rows too', async () => {
    assert.equal((await bus(sessions.bus.operator.b, {op: 'set-fee', feeSar: 1})).status, 403, 'the operations manager of another school');
    assert.equal((await bus(sessions.bus.operator.b, {op: 'save-route', busId: ids.bus, name: 'مسار دخيل', direction: 'to_school', planMode: 'auto'})).status, 404);
    assert.equal((await bus(sessions.bus.operator.b, {op: 'set-rider', routeId: ids.morning, studentId: kids.north[0]})).status, 403, 'a bus of another school');
    assert.equal((await one('SELECT monthly_fee_sar FROM khotwa_bus_settings WHERE school_id = ?', A.id)).monthly_fee_sar, 150);
    await DB.batch(eraseSchoolBus(DB, A.id));
    for (const table of ['khotwa_bus_documents', 'khotwa_bus_settings', 'khotwa_buses', 'khotwa_bus_routes', 'khotwa_bus_stops', 'khotwa_bus_riders']) assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id = ?`, A.id)).n, 0, table);
  });

  console.log(`bus operations: ${checks} checks passed`);
} finally {
  await harness.close();
}
