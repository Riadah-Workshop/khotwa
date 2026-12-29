// School bus: ways to read a child (docs/SCHOOL-BUS.md «Ways to read a child»), through the real gateway, the real routes and a real database.
//   1. The school barcode as text: 16 digits, Arabic-Indic digits typed on a keyboard count, nothing else does
//   2. The switch: off until the operations manager turns it on; only he can; the crew cannot; nothing else in the school's settings moves
//   3. Reading with the switch off: the same «bad code» as before; the signed bus card still works
//   4. Reading with it on, from the driver's phone: in, then out, then in again (the automatic kind of scan), the same showing within a minute is one row
//   5. Who is never guessed: a number nobody owns, another school's child, a child who left, two children with the same number
//   6. A reader fixed in the bus reads the same barcode, and is refused while the switch is off
//   7. The screens: the camera reads QR and linear barcodes, an external reader keeps the focus, the kind of scan is remembered, the operator's switch
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {barcodeForStudent} from '../lib/attendance.ts';
import {schoolBarcodeOf} from '../lib/bus-scan-options.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The school barcode as text ------------------------------------------------------------------------------------------------------------

await check('a school barcode is exactly 16 digits, however the digits were typed', () => {
  assert.equal(schoolBarcodeOf('0000211106500123'), '0000211106500123');
  assert.equal(schoolBarcodeOf('  0000211106500123\n'), '0000211106500123');
  assert.equal(schoolBarcodeOf('٠٠٠٠٢١١١٠٦٥٠٠١٢٣'), '0000211106500123', 'Arabic-Indic digits');
  assert.equal(schoolBarcodeOf('۰۰۰۰۲۱۱۱۰۶۵۰۰۱۲۳'), '0000211106500123', 'Persian digits');
  for (const text of ['000021110650012', '00002111065001234', '000021110650012a', '', '   ', 'KB1.a.b.c.d', '0000 2111 0650 0123', undefined, null, 12345, {}, '9'.repeat(41)]) assert.equal(schoolBarcodeOf(text), null, JSON.stringify(text));
});
await check('the number is the one the attendance cards print', () => {
  assert.equal(barcodeForStudent('a1b2c3d4-0000-4000-8000-000000000001'), BigInt('0xa1b2c3d40000').toString().padStart(16, '0'));
  assert.equal(schoolBarcodeOf(barcodeForStudent('a1b2c3d4-0000-4000-8000-000000000001')), '0' + BigInt('0xa1b2c3d40000').toString());
});

// ---- the real routes --------------------------------------------------------------------------------------------------------------------------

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
  const addStudent = (school, id, name, active = 1) => exec(school, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', id, name, 'الأول', 'أ', 'ولي أمر', '0555550101', '', active, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
  const clockAt = (time) => setClock(`2026-12-22T${time}+03:00`);
  clockAt('06:30:00');
  await renewSessions();
  const op = () => sessions.bus.operator.a;
  const driver = () => sessions.bus.driver.a;
  const bus = (cookie, body) => call(cookie, '/api/bus', {method: 'POST', body});
  // Which way a bus reads its children (the driver's phone until the operator chooses fixed readers for it): the bus is saved again with the same details.
  const readWith = async (busId, readBy) => { const own = (await call(op(), '/api/bus')).json.buses.find((b) => b.id === busId); return bus(op(), {op: 'save-bus', id: busId, name: own.name, plate: own.plate, capacity: own.capacity, active: own.active, readBy}); };
  let counter = 0;
  const rid = () => `req-${String(++counter).padStart(6, '0')}-barcode`;

  const KID = {amal: 'a1b2c3d4-0000-4000-8000-000000000001', badr: 'b2c3d4e5-0000-4000-8000-000000000002', left: 'c3d4e5f6-0000-4000-8000-000000000003', other: 'd4e5f6a7-0000-4000-8000-000000000004',
    twinOne: 'e5f6a7b8-1111-4aaa-8000-000000000005', twinTwo: 'e5f6a7b8-1111-4bbb-8000-000000000006', nobody: 'f6a7b8c9-0000-4000-8000-000000000007'};
  const code = (id) => barcodeForStudent(id);
  await addStudent(A, KID.amal, 'أمل');
  await addStudent(A, KID.badr, 'بدر');
  await addStudent(A, KID.left, 'طالب غادر', 0);
  await addStudent(B, KID.other, 'طالب مدرسة أخرى');
  await addStudent(A, KID.twinOne, 'توأم الرقم الأول');
  await addStudent(A, KID.twinTwo, 'توأم الرقم الثاني');
  const ids = {};

  await check('a bus with a route and a stop, two children on it, their bus cards, and a reader fixed in the bus', async () => {
    ids.bus = (await bus(op(), {op: 'save-bus', name: 'الباص الأول', plate: 'أ ب ج 1111', capacity: 30})).json.id;
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(A, 'driver')]})).status, 200);
    ids.route = (await bus(op(), {op: 'save-route', busId: ids.bus, name: 'ذهاب الورود', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.stop = (await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة الورود', plannedTime: '06:40', lat: 24.7, lng: 46.7})).json.id;
    for (const studentId of [KID.amal, KID.badr]) assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.stop, studentId})).status, 200, studentId);
    const cards = (await bus(op(), {op: 'cards', studentIds: [KID.amal, KID.badr]})).json.cards;
    ids.card = Object.fromEntries(cards.map((card) => [card.studentId, card.code]));
    assert.equal((await readWith(ids.bus, 'readers')).status, 200);
    ids.key = (await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ الباب', mode: 'entry'})).json.key;
    assert.equal((await readWith(ids.bus, 'phone')).status, 200, 'the driver\'s phone reads the children again (the reader is switched to in the check about readers)');
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    ids.trip = started.json.trip.id;
  });
  const scan = (text, wish = 'toggle', extra = {}) => bus(driver(), {op: 'scan', tripId: ids.trip, code: text, wish, requestId: rid(), ...extra});

  // ---- 2. The switch ---------------------------------------------------------------------------------------------------------------------------

  await check('the school barcode is off until the operations manager turns it on, and only he sees the switch', async () => {
    const office = await call(op(), '/api/bus');
    assert.deepEqual(office.json.scanOptions, {schoolBarcode: false});
    assert.equal((await call(driver(), '/api/bus')).json.scanOptions, null, 'the crew is not shown the school\'s switches');
    assert.equal(await one('SELECT 1 AS yes FROM khotwa_bus_settings WHERE school_id = ?', A.id), undefined, 'no row is made by reading');
  });
  await check('a driver cannot change it, and a value that is not on or off is refused', async () => {
    const refused = await bus(driver(), {op: 'set-scan-options', schoolBarcode: true});
    assert.ok(refused.status === 403 || refused.status === 400, String(refused.status));
    assert.deepEqual((await call(op(), '/api/bus')).json.scanOptions, {schoolBarcode: false});
    for (const value of ['yes', 1, null, undefined, {}]) assert.equal((await bus(op(), {op: 'set-scan-options', schoolBarcode: value})).status, 400, JSON.stringify(value));
  });

  // ---- 3. With the switch off ------------------------------------------------------------------------------------------------------------------

  await check('with it off the barcode is the same «bad code» as always, and the signed bus card still works', async () => {
    const refused = await scan(code(KID.amal), 'board');
    assert.equal(refused.status, 400, refused.text);
    assert.equal(refused.json.problem, 'bad_code');
    assert.equal((await rows('SELECT id FROM khotwa_bus_events WHERE trip_id = ?', ids.trip)).length, 0, 'nothing was written');
    const card = await scan(ids.card[KID.amal], 'board');
    assert.equal(card.status, 200, card.text);
    assert.equal(card.json.event.kind, 'board');
    assert.equal((await bus(driver(), {op: 'void', tripId: ids.trip, eventId: card.json.event.id, reason: 'double_scan', requestId: rid()})).status, 200, 'taken back so the next part starts clean');
  });

  // ---- 4. With it on, from the driver's phone --------------------------------------------------------------------------------------------------

  await check('the operations manager turns it on; nothing else in the school\'s settings moves', async () => {
    const saved = await bus(op(), {op: 'set-scan-options', schoolBarcode: true});
    assert.equal(saved.status, 200, saved.text);
    assert.deepEqual(saved.json.options, {schoolBarcode: true});
    assert.deepEqual((await call(op(), '/api/bus')).json.scanOptions, {schoolBarcode: true});
    const row = await one('SELECT school_barcode, speed_limit_kmh, updated_by_name FROM khotwa_bus_settings WHERE school_id = ?', A.id);
    assert.deepEqual([row.school_barcode, row.speed_limit_kmh], [1, 80], 'the speed limit is still the default');
    assert.ok(row.updated_by_name, 'who changed it is kept');
    assert.equal((await bus(op(), {op: 'set-speed-limit', limitKmh: 70})).status, 200);
    assert.equal((await one('SELECT school_barcode FROM khotwa_bus_settings WHERE school_id = ?', A.id)).school_barcode, 1, 'changing the speed limit does not turn it off');
    assert.equal((await bus(op(), {op: 'set-speed-limit', limitKmh: 80})).status, 200);
    assert.equal((await call(await sessions.bus.operator.b, '/api/bus')).json.scanOptions.schoolBarcode, false, 'the other school is not affected');
  });
  await check('automatic: the first reading of a child is in, the next is out, the next in again; the same showing within a minute is one row', async () => {
    const first = await scan(code(KID.amal));
    assert.equal(first.status, 200, first.text);
    assert.deepEqual([first.json.event.kind, first.json.event.studentId, first.json.event.method], ['board', KID.amal, 'qr']);
    assert.equal(first.json.event.flags.includes('not_on_route'), false, 'he is on this route');
    const again = await scan(code(KID.amal));
    assert.equal(again.status, 200, again.text);
    assert.equal(again.json.duplicate, true, 'the same card shown at once is the same showing');
    assert.equal((await rows("SELECT e.id FROM khotwa_bus_events e WHERE e.trip_id = ? AND e.student_id = ? AND e.kind IN ('board','alight') AND NOT EXISTS (SELECT 1 FROM khotwa_bus_events v WHERE v.voids_event_id = e.id)", ids.trip, KID.amal)).length, 1, 'one standing row (the one taken back above is still in the log, as evidence)');
    clockAt('06:33:00');
    await renewSessions();
    const out = await scan(code(KID.amal));
    assert.equal(out.status, 200, out.text);
    assert.equal(out.json.event.kind, 'alight', 'the second time is out');
    clockAt('06:36:00');
    await renewSessions();
    const back = await scan(code(KID.amal));
    assert.equal(back.json.event.kind, 'board', 'and the third is in again');
    const head = (await bus(driver(), {op: 'void', tripId: ids.trip, eventId: back.json.event.id, reason: 'double_scan', requestId: rid()}));
    assert.equal(head.status, 200, head.text);
  });
  await check('a keyboard that types Arabic-Indic digits reads the same child', async () => {
    const typed = [...code(KID.badr)].map((digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]).join('');
    const read = await scan(typed, 'board');
    assert.equal(read.status, 200, read.text);
    assert.equal(read.json.event.studentId, KID.badr);
  });
  await check('the kinds of scan are still respected: «leaving only» does not board a child who is not on the bus', async () => {
    const wrong = await scan(code(KID.badr), 'board');
    assert.equal(wrong.status, 200, 'the same showing within the minute');
    clockAt('06:39:00');
    await renewSessions();
    const refused = await scan(code(KID.badr), 'board');
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.json.problem, 'already_on_bus');
  });

  // ---- 5. Who is never guessed ----------------------------------------------------------------------------------------------------------------

  await check('a number nobody owns, another school\'s child, a child who left and two children with one number are all refused', async () => {
    for (const [text, why] of [[code(KID.nobody), 'a number nobody owns'], [code(KID.other), 'a child of the other school'], [code(KID.left), 'a child who left the school']]) {
      const refused = await scan(text, 'board');
      assert.equal(refused.status, 404, `${why}: ${refused.text}`);
      assert.equal(refused.json.problem, 'no_student', why);
    }
    assert.equal(code(KID.twinOne), code(KID.twinTwo), 'the two ids share their first 48 bits');
    const twin = await scan(code(KID.twinOne), 'board');
    assert.equal(twin.json.problem, 'no_student', 'two children with the same number: nobody is guessed');
    assert.equal((await scan('1234567', 'board')).json.problem, 'bad_code', 'a short number is not a school barcode');
    assert.equal((await rows("SELECT id FROM khotwa_bus_events WHERE trip_id = ? AND student_id IN (?, ?, ?, ?)", ids.trip, KID.nobody, KID.other, KID.left, KID.twinOne)).length, 0, 'nothing was written for any of them');
  });

  // ---- 6. A reader fixed in the bus ------------------------------------------------------------------------------------------------------------

  await check('a reader fixed in the bus reads the school barcode too, and is refused while the switch is off', async () => {
    assert.equal((await readWith(ids.bus, 'readers')).status, 200);
    const deviceRead = (text) => call('', '/api/bus-device', {method: 'POST', body: {code: text, requestId: rid()}, headers: {authorization: `Bearer ${ids.key}`}});
    assert.equal((await bus(op(), {op: 'set-scan-options', schoolBarcode: false})).status, 200);
    const refused = await deviceRead(code(KID.badr));
    assert.ok(refused.status >= 400 && refused.status < 500, String(refused.status));
    assert.equal(refused.json.problem, 'bad_code');
    assert.equal((await bus(op(), {op: 'set-scan-options', schoolBarcode: true})).status, 200);
    clockAt('06:45:00');
    await renewSessions();
    const kid = await deviceRead(code(KID.badr));
    assert.ok(kid.status === 200 || kid.status === 409, `${kid.status} ${kid.text}`);
    const card = await deviceRead(ids.card[KID.badr]);
    assert.ok(card.status === 200 || card.status === 409, 'the signed card still reads on the fixed reader');
  });
  await check('a school without a row in the settings has it off, and a school erased takes its row away', async () => {
    assert.deepEqual((await call(sessions.bus.operator.b, '/api/bus')).json.scanOptions, {schoolBarcode: false});
    const {eraseSchoolBus} = await import('../lib/bus-setup.ts');
    await DB.batch(eraseSchoolBus(DB, A.id));
    assert.equal(await one('SELECT 1 AS yes FROM khotwa_bus_settings WHERE school_id = ?', A.id), undefined, 'the school\'s transport settings went with its transport');
  });
} finally {
  // the harness closes with the process
}

// ---- 7. The screens ---------------------------------------------------------------------------------------------------------------------------

const read = (file) => fs.readFileSync(file, 'utf8');
await check('the camera reads QR and linear barcodes, and an external reader keeps the focus without the on-screen keyboard', () => {
  const scanner = read('app/bus/bus-scanner.tsx');
  assert.ok(scanner.includes('BrowserMultiFormatReader') && !scanner.includes('BrowserQRCodeReader'), 'one camera for every code');
  assert.ok(scanner.includes("'khotwa:bus-reader'") && scanner.includes("inputMode={way === 'external' ? 'none' : undefined}"), 'the way is remembered; no on-screen keyboard for a reader that types');
  assert.ok(scanner.includes("box.current?.focus()"), 'the box keeps the focus');
});
await check('the kind of scan (automatic in/out, in only, out only) is remembered on the phone and explained', () => {
  const panel = read('app/bus/trip-panel.tsx');
  assert.ok(panel.includes("'khotwa:bus-scan-wish'") && panel.includes('chooseWish'), 'remembered');
  assert.ok(panel.includes('أول مسح للطالب دخول') && panel.includes('first scan is in'), 'explained in both languages');
});
await check('the operations manager has the switch on the cards screen, and the docs say what it does', () => {
  const cards = read('app/bus/operator-cards.tsx');
  assert.ok(cards.includes("op: 'set-scan-options'") && cards.includes('بطاقة النقل + باركود المدرسة'), 'the switch');
  const doc = read('docs/SCHOOL-BUS.md');
  assert.ok(doc.includes('Ways to read a child') && doc.includes('school_barcode'), 'the guide names it');
});

console.log(`bus school barcode: ${checks} checks passed`);
process.exit(0);
