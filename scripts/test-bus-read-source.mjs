// School bus: who reads the children on a bus (docs/SCHOOL-BUS.md «Who reads the children»), through the real gateway, the real routes and a real database.
// Each bus reads with ONE of two things, chosen by the operator in the bus's own page: the driver's phone (camera or an external reader joined to it), or readers fixed in the bus.
//   1. The default: a new bus reads with the driver's phone, the office and the driver are told so, and only the operator can change it
//   2. A fixed reader can be added only to a bus set to «fixed readers»; leaving the choice out of a save leaves it as it was; a value that is neither is refused
//   3. A bus on the driver's phone: the phone reads, and a reader still hanging in it is refused and writes nothing
//   4. A bus on fixed readers: its readers read, the phone is refused and writes nothing, the hand entry and the sticker behind the bus still work
//   5. Changing it: the trip the driver is running follows at once; the readers are kept (and work again) when the choice comes back; another school cannot change it
//   6. The old buses: a bus that already had a live reader keeps reading with it when the column is added (the migration); the schema check knows the column
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {BUS_PROBLEMS, MANUAL_REASONS, READ_BY, READ_BY_LABELS, isReadBy} from '../lib/bus-rules.ts';
import {REQUIRED_SCHEMA} from '../lib/app-diagnostics.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; const warn = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = log; console.warn = warn; } };

await check('the two ways, their names and the refusals they bring', () => {
  assert.deepEqual([...READ_BY], ['phone', 'readers']);
  assert.ok(isReadBy('phone') && isReadBy('readers') && !isReadBy('both') && !isReadBy('') && !isReadBy(undefined) && !isReadBy(1));
  assert.match(READ_BY_LABELS.phone.ar, /جوال السائق/);
  assert.match(READ_BY_LABELS.readers.ar, /أجهزة قراءة ثابتة/);
  for (const problem of ['phone_scan_off', 'reader_scan_off', 'phone_mode']) assert.ok(BUS_PROBLEMS[problem].length > 10, problem);
});

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, tenancy, schoolByKey, renewSessions} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const exec = (school, sql, ...params) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, () => tenancy.getTenantDb().prepare(sql).bind(...params).run());
  const addStudent = (school, id, name) => exec(school, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, name, 'الأول', 'أ', 'ولي أمر', '0555550101', '', 1, '2026-01-01', '2026-01-01');
  setClock('2026-12-22T06:30:00+03:00');
  await renewSessions();
  const op = () => sessions.bus.operator.a;
  const driver = () => sessions.bus.driver.a;
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
  const device = (key, body) => quiet(() => call('', '/api/bus-device', {method: 'POST', body, headers: {authorization: `Bearer ${key}`}}));
  let counter = 0;
  const rid = () => `req-${String(++counter).padStart(6, '0')}-readby`;
  const office = async () => (await call(op(), '/api/bus')).json.buses.find((entry) => entry.id === ids.bus);
  // The bus is saved again with the same details and the way it reads (or with nothing about it).
  const save = async (extra) => { const own = await office(); return bus(op(), {op: 'save-bus', id: ids.bus, name: own.name, plate: own.plate, capacity: own.capacity, active: own.active, ...extra}); };
  const events = async () => (await rows('SELECT kind, student_id, method, actor_kind FROM khotwa_bus_events WHERE trip_id = ? ORDER BY occurred_at, id', ids.trip));

  const KID = {amal: 'a1b2c3d4-0000-4000-8000-0000000000a1', badr: 'b2c3d4e5-0000-4000-8000-0000000000b2', carl: 'c3d4e5f6-0000-4000-8000-0000000000c3'};
  await addStudent(A, KID.amal, 'أمل');
  await addStudent(A, KID.badr, 'بدر');
  await addStudent(A, KID.carl, 'كارل');
  const ids = {};

  // ---- 1. The default --------------------------------------------------------------------------------------------------------------------------

  await check('a new bus reads with the driver\'s phone; the office and the driver are both told', async () => {
    const made = await bus(op(), {op: 'save-bus', name: 'الباص الأول', plate: 'أ ب ج 1111', capacity: 30});
    assert.equal(made.status, 200, made.text);
    ids.bus = made.json.id;
    assert.equal((await office()).readBy, 'phone');
    assert.equal((await one('SELECT read_by FROM khotwa_buses WHERE id = ?', ids.bus)).read_by, 'phone');
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(A, 'driver')]})).status, 200);
    const own = (await call(driver(), '/api/bus')).json.buses.find((entry) => entry.id === ids.bus);
    assert.equal(own.readBy, 'phone', 'the driver\'s own list says how his bus reads');
  });
  await check('a bus can be made already set to fixed readers, and a bus with nothing said about it keeps what it has', async () => {
    const made = await bus(op(), {op: 'save-bus', name: 'الباص ذو الأجهزة', plate: 'د هـ و 2222', capacity: 20, readBy: 'readers'});
    assert.equal(made.status, 200, made.text);
    assert.equal((await call(op(), '/api/bus')).json.buses.find((entry) => entry.id === made.json.id).readBy, 'readers');
    ids.fixed = made.json.id;
    assert.equal((await bus(op(), {op: 'save-bus', id: ids.fixed, name: 'الباص ذو الأجهزة', plate: 'د هـ و 2222', capacity: 20, active: true})).status, 200);
    assert.equal((await one('SELECT read_by FROM khotwa_buses WHERE id = ?', ids.fixed)).read_by, 'readers', 'a save that does not mention it leaves it alone');
  });
  await check('only the operator changes it, and only to one of the two', async () => {
    const own = await office();
    const body = {op: 'save-bus', id: ids.bus, name: own.name, plate: own.plate, capacity: own.capacity, active: true};
    const refused = await bus(driver(), {...body, readBy: 'readers'});
    assert.ok(refused.status >= 400 && refused.status < 500, String(refused.status));
    assert.equal((await one('SELECT read_by FROM khotwa_buses WHERE id = ?', ids.bus)).read_by, 'phone', 'the driver changed nothing');
    for (const bad of ['both', '', 'camera', 1, null, true]) assert.equal((await bus(op(), {...body, readBy: bad})).status, 400, String(bad));
    assert.equal((await one('SELECT read_by FROM khotwa_buses WHERE id = ?', ids.bus)).read_by, 'phone', 'a refused value changed nothing');
  });

  // ---- 2. Adding a fixed reader ---------------------------------------------------------------------------------------------------------------

  await check('a fixed reader is added only to a bus set to fixed readers', async () => {
    const refused = await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ الباب', mode: 'entry'});
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.json.problem, 'phone_mode');
    assert.equal((await rows('SELECT id FROM khotwa_bus_devices WHERE bus_id = ?', ids.bus)).length, 0, 'no reader was made');
    assert.equal((await save({readBy: 'readers'})).status, 200);
    const added = await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ الباب', mode: 'entry'});
    assert.equal(added.status, 200, added.text);
    ids.key = added.json.key;
    assert.equal((await save({readBy: 'phone'})).status, 200);
    assert.equal((await office()).devices.length, 1, 'going back to the phone keeps the reader (it is only stopped)');
  });

  // ---- a trip to read on ------------------------------------------------------------------------------------------------------------------------

  await check('a route, a stop, three children and their bus cards, and the trip started', async () => {
    ids.route = (await bus(op(), {op: 'save-route', busId: ids.bus, name: 'ذهاب الورود', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.stop = (await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة الورود', plannedTime: '06:40', lat: 24.7, lng: 46.7})).json.id;
    for (const studentId of Object.values(KID)) assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.stop, studentId})).status, 200, studentId);
    const cards = (await bus(op(), {op: 'cards', studentIds: Object.values(KID)})).json.cards;
    ids.card = Object.fromEntries(cards.map((card) => [card.studentId, card.code]));
    ids.tag = (await bus(op(), {op: 'tag', busId: ids.bus})).json.code;
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    ids.trip = started.json.trip.id;
    assert.equal(started.json.trip.readBy, 'phone', 'the trip the driver is given says how the bus reads');
  });
  const phoneScan = (studentId, extra = {}) => bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.card[studentId], wish: 'toggle', requestId: rid(), ...extra});
  const readerScan = (studentId) => device(ids.key, {code: ids.card[studentId], requestId: rid()});

  // ---- 3. A bus on the driver's phone ---------------------------------------------------------------------------------------------------------

  await check('on the driver\'s phone: the phone reads, and the reader still in the bus is refused and writes nothing', async () => {
    const read = await phoneScan(KID.amal);
    assert.equal(read.status, 200, read.text);
    assert.equal(read.json.trip.readBy, 'phone');
    const before = (await events()).length;
    const refused = await readerScan(KID.badr);
    assert.equal(refused.status, 403, refused.text);
    assert.equal(refused.json.problem, 'reader_scan_off');
    assert.equal((await events()).length, before, 'the refused reader wrote no row');
    const view = (await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip;
    assert.equal(view.riders.find((rider) => rider.studentId === KID.badr).status, 'pending', 'the child the reader showed is still waiting');
  });

  // ---- 4. A bus on fixed readers ---------------------------------------------------------------------------------------------------------------

  await check('on fixed readers: the readers read and the phone is refused without writing anything', async () => {
    assert.equal((await save({readBy: 'readers'})).status, 200);
    const read = await readerScan(KID.badr);
    assert.equal(read.status, 200, read.text);
    assert.equal(read.json.kind, 'board');
    const before = (await events()).length;
    const refused = await phoneScan(KID.carl);
    assert.equal(refused.status, 403, refused.text);
    assert.equal(refused.json.problem, 'phone_scan_off');
    assert.equal((await events()).length, before, 'the refused phone scan wrote no row');
    const queued = await phoneScan(KID.carl, {deviceAt: '2026-12-22T06:31:00.000Z'});
    assert.equal(queued.json.problem, 'phone_scan_off', 'a scan the phone kept offline and sends later is refused the same way');
  });
  await check('on fixed readers the driver still enters a child by hand, scans the sticker behind the bus, and sees the way the bus reads', async () => {
    const entered = await bus(driver(), {op: 'manual', tripId: ids.trip, studentId: KID.carl, wish: 'board', reason: MANUAL_REASONS[2], requestId: rid()});
    assert.equal(entered.status, 200, entered.text);
    assert.equal(entered.json.trip.riders.find((rider) => rider.studentId === KID.carl).status, 'on_bus');
    const sticker = await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: ids.tag});
    assert.equal(sticker.status, 200, sticker.text);
    assert.equal(sticker.json.trip.readBy, 'readers');
    const view = (await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip;
    assert.equal(view.readBy, 'readers');
    assert.deepEqual(new Set((await events()).map((row) => `${row.student_id}:${row.method}`)), new Set([`${KID.amal}:qr`, `${KID.badr}:device`, `${KID.carl}:manual`]));
  });
  await check('a reader that is revoked is refused whatever the bus reads with, and the office\'s list never shows a key', async () => {
    const listed = (await office());
    assert.equal(listed.readBy, 'readers');
    assert.ok(!JSON.stringify(listed).includes('KD1'));
    assert.equal((await bus(op(), {op: 'revoke-device', id: listed.devices[0].id})).status, 200);
    assert.equal((await readerScan(KID.badr)).status, 401);
    assert.equal((await save({readBy: 'phone'})).status, 200);
    assert.equal((await readerScan(KID.badr)).status, 401, 'a revoked reader stays refused when the choice comes back');
  });

  // ---- 5. Changing it ----------------------------------------------------------------------------------------------------------------------------

  await check('the choice moves with the trip that is running, and moves back', async () => {
    assert.equal((await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip.readBy, 'phone');
    assert.equal((await save({readBy: 'readers'})).status, 200);
    assert.equal((await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip.readBy, 'readers');
    assert.equal((await save({readBy: 'phone'})).status, 200);
    assert.equal((await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip.readBy, 'phone');
    assert.equal((await office()).crew.length, 1, 'the crew is untouched by it');
  });
  await check('another school\'s operator can neither read nor change it', async () => {
    const foreign = await call(sessions.bus.operator.b, '/api/bus', {method: 'POST', body: {op: 'save-bus', id: ids.bus, name: 'باص مسروق', plate: 'x', capacity: 5, readBy: 'readers'}});
    assert.ok(foreign.status >= 400, String(foreign.status));
    assert.equal((await one('SELECT read_by FROM khotwa_buses WHERE id = ?', ids.bus)).read_by, 'phone');
    const home = await call(sessions.bus.operator.b, '/api/bus');
    assert.ok(!home.text.includes(ids.bus) && !home.text.includes(A.marker));
    assert.equal((await bus(sessions.bus.operator.b, {op: 'add-device', busId: ids.fixed, name: 'قارئ دخيل', mode: 'entry'})).status >= 400, true);
    assert.equal(B.id !== A.id, true);
  });

  // ---- 6. The old buses -----------------------------------------------------------------------------------------------------------------------

  await check('the migration keeps a bus that already had a live reader on its readers, and every other bus on the phone', async () => {
    const sql = fs.readFileSync('drizzle/0068_bus_read_by.sql', 'utf8').split('--> statement-breakpoint').map((part) => part.trim()).filter(Boolean);
    assert.equal(sql.length, 2, 'one statement adds the column, one gives the old buses their way');
    assert.match(sql[0], /ALTER TABLE khotwa_buses ADD COLUMN read_by TEXT NOT NULL DEFAULT 'phone'/);
    // A bus from before the column: a live reader, and a revoked one on another bus. Put them back to how the old system left them, then run the second statement.
    const live = await bus(op(), {op: 'save-bus', name: 'باص قديم بقارئ', plate: 'ح ط ي 3333', capacity: 10, readBy: 'readers'});
    assert.equal((await bus(op(), {op: 'add-device', busId: live.json.id, name: 'قارئ قديم', mode: 'entry'})).status, 200);
    const dead = await bus(op(), {op: 'save-bus', name: 'باص قديم بقارئ ملغى', plate: 'ك ل م 4444', capacity: 10, readBy: 'readers'});
    const gone = await bus(op(), {op: 'add-device', busId: dead.json.id, name: 'قارئ ملغى', mode: 'entry'});
    assert.equal((await bus(op(), {op: 'revoke-device', id: gone.json.id})).status, 200);
    const none = await bus(op(), {op: 'save-bus', name: 'باص قديم بلا قارئ', plate: 'ن س ع 5555', capacity: 10});
    await DB.prepare("UPDATE khotwa_buses SET read_by = 'phone'").run();
    await DB.prepare(sql[1]).run();
    const after = Object.fromEntries((await rows('SELECT id, read_by FROM khotwa_buses WHERE school_id = ?', A.id)).map((row) => [row.id, row.read_by]));
    assert.equal(after[live.json.id], 'readers', 'a bus with a live reader keeps reading with it');
    assert.equal(after[dead.json.id], 'phone', 'a bus whose only reader was revoked reads with the phone');
    assert.equal(after[none.json.id], 'phone');
    assert.equal(after[ids.bus], 'phone');
  });
  await check('the schema check asks for the new column', () => {
    assert.ok(REQUIRED_SCHEMA.some(([table, column]) => table === 'khotwa_buses' && column === 'read_by'));
  });
} finally {
  await harness.close();
}

console.log(`bus read source: ${checks} checks passed`);
process.exit(0);
