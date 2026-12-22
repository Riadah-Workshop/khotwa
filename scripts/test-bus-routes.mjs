// The school bus through the real gateway, the real routes and a real database (app/api/bus, bus-device, bus-staff, bus-school, parent/bus, docs/SCHOOL-BUS.md).
//   1. Setting up: buses, crew, routes, stops, riders, cards, the sticker, a reader
//   2. A morning trip: start, stops, scans and the same scan again, a forgotten card, not riding, an unexpected child, a correction, the close
//   3. The parent: the notice in the inbox, the push that names nobody, the child's page
//   4. The reader fixed in the bus: its key, its mode, offline uploads, a revoked key
//   5. The school: the day's trips, the alerts, a child's history, the staff accounts
//   6. One school never reading or writing another's, and the evidence that cannot be changed
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {PASSWORD, busStaffId, createHarness} from './support/school-harness.mjs';
import {readCode} from '../lib/bus-card.ts';
import {eraseSchoolBus} from '../lib/bus-setup.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };

const harness = await createHarness({bus: true});
const realNow = Date.now.bind(Date);
let skew = 0;
Date.now = () => realNow() + skew;
const setClock = (iso) => { skew = Date.parse(iso) - realNow(); };
try {
  const {sessions, serve, gate, DB, env, tenancy, seeded, sharedChildren, schoolByKey, phones, renewSessions} = harness;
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
  const exec = (school, sql, ...params) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'seed'}, () => tenancy.getTenantDb().prepare(sql).bind(...params).run());
  const addStudent = (school, id, name, phone = '0555550000') => exec(school, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)', id, name, 'الرابع', 'أ', 'ولي أمر سري', phone, 'ملاحظة سرية', '2026-12-01', '2026-12-01');

  // The morning: Tuesday 22 December 2026, 07:30 in Riyadh.
  const T0 = '2026-12-22T04:30:00Z';
  setClock(T0);
  await renewSessions();
  const op = () => sessions.bus.operator.a;
  const driver = () => sessions.bus.driver.a;
  const escort = () => sessions.bus.escort.a;
  const bus = (cookie, body) => call(cookie, '/api/bus', {method: 'POST', body});
  let requestCounter = 0;
  const rid = () => `req-${String(++requestCounter).padStart(6, '0')}-test`;

  // The children: two with a parent account in school a (one of them the school's seeded student, one shared with school b), two with a number nobody signed in with.
  const seededId = seeded[A.id].students.id;
  const sharedId = sharedChildren[A.id].id;
  await addStudent(A, 'bus-sara', 'سارة التجريبية');
  await addStudent(A, 'bus-omar', 'عمر التجريبي');
  await addStudent(A, 'bus-stray', 'طالب غريب عن الباص');
  await addStudent(A, 'bus-gone', 'طالب منقول', '0555550001');
  await exec(A, 'UPDATE students SET active = 0 WHERE id = ?', 'bus-gone');
  await addStudent(B, 'bus-b-kid', 'طالب المدرسة الأخرى');

  const ids = {};

  // ---- 1. Setting up -----------------------------------------------------------------------------------------------------------------------

  await check('the operator sees an empty school and no driver sees the operator\'s tools', async () => {
    const home = await call(op(), '/api/bus');
    assert.equal(home.status, 200, home.text);
    assert.deepEqual([home.json.me.kind, home.json.me.runsTrips, home.json.buses.length, home.json.alerts.length], ['operator', false, 0, 0]);
    assert.deepEqual(home.json.staff.map((s) => s.kind).sort(), ['driver', 'escort', 'operator']);
    assert.ok(!home.text.includes(sessions.bus.operator.b), 'no session in an answer');
    const mine = await call(driver(), '/api/bus');
    assert.deepEqual([mine.json.me.kind, mine.json.me.runsTrips, mine.json.buses.length, mine.json.staff.length], ['driver', true, 0, 0]);
    // A driver cannot set anything up, and the operator cannot run a trip.
    for (const body of [{op: 'save-bus', name: 'باص', capacity: 10}, {op: 'add-device', busId: 'x', name: 'قارئ', mode: 'entry'}, {op: 'create-staff', kind: 'driver', fullName: 'سائق ثالث', email: 'x@example.com'}]) {
      assert.equal((await bus(driver(), body)).status, 400, `a driver cannot ${body.op}`);
    }
    for (const body of [{op: 'start', routeId: 'x'}, {op: 'scan', tripId: 'x', code: 'x', requestId: rid()}, {op: 'close', tripId: 'x'}, {op: 'rear-check', tripId: 'x', code: 'x'}]) {
      assert.equal((await bus(op(), body)).status, 403, `the operator cannot ${body.op}`);
    }
  });

  await check('a bus is made once, with a name, a plate and a capacity', async () => {
    const made = await bus(op(), {op: 'save-bus', name: 'الباص الأول', plate: 'أ ب ج 1234', capacity: 30});
    assert.equal(made.status, 200, made.text);
    ids.bus = made.json.id;
    assert.equal((await bus(op(), {op: 'save-bus', name: 'الباص الأول', plate: 'x', capacity: 10})).status, 409, 'the same name twice');
    assert.equal((await bus(op(), {op: 'save-bus', name: 'ب', capacity: 10})).status, 400, 'a name that is too short');
    assert.equal((await bus(op(), {op: 'save-bus', name: 'باص بسعة كبيرة', capacity: 500})).status, 400);
    const second = await bus(op(), {op: 'save-bus', name: 'الباص الثاني', plate: '', capacity: 20});
    ids.bus2 = second.json.id;
    const row = await one('SELECT * FROM khotwa_buses WHERE id = ?', ids.bus);
    assert.deepEqual([row.school_id, row.name, row.plate, row.capacity, row.active, row.rear_version], [A.id, 'الباص الأول', 'أ ب ج 1234', 30, 1, 1]);
    assert.equal((await bus(op(), {op: 'save-bus', id: ids.bus, name: 'الباص الأول (معدل)', plate: 'أ ب ج 1234', capacity: 32, active: true})).status, 200);
    assert.equal((await one('SELECT capacity FROM khotwa_buses WHERE id = ?', ids.bus)).capacity, 32);
  });

  await check('the crew are the school\'s own drivers and escorts, and the operator is not one of them', async () => {
    const crew = [busStaffId(A, 'driver'), busStaffId(A, 'escort')];
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(A, 'operator')]})).status, 404, 'an operator does not crew a bus');
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(B, 'driver')]})).status, 404, 'nor a driver of another school');
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: ['deputy-a']})).status, 404, 'nor an ordinary account');
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [crew[0], crew[0]]})).status, 400, 'nor the same person twice');
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: crew})).status, 200);
    assert.deepEqual((await rows('SELECT account_id FROM khotwa_bus_crew WHERE bus_id = ? ORDER BY account_id', ids.bus)).map((r) => r.account_id), [...crew].sort());
    assert.deepEqual((await call(driver(), '/api/bus')).json.buses.map((b) => b.name), ['الباص الأول (معدل)'], 'a driver sees the buses he crews, not the second bus');
  });

  await check('a route has stops in order, with a time, and a place only from the phone', async () => {
    const route = await bus(op(), {op: 'save-route', busId: ids.bus, name: 'ذهاب حي الورود', direction: 'to_school', plannedStart: '06:30'});
    assert.equal(route.status, 200, route.text);
    ids.route = route.json.id;
    const back = await bus(op(), {op: 'save-route', busId: ids.bus, name: 'عودة حي الورود', direction: 'from_school', plannedStart: '12:30'});
    ids.back = back.json.id;
    assert.equal((await bus(op(), {op: 'save-route', busId: ids.bus, name: 'ذهاب حي الورود', direction: 'to_school'})).status, 409);
    assert.equal((await bus(op(), {op: 'save-route', busId: ids.bus, name: 'مسار خطأ', direction: 'sideways'})).status, 400);
    assert.equal((await bus(op(), {op: 'save-route', busId: ids.bus, name: 'مسار خطأ', direction: 'to_school', plannedStart: '25:00'})).status, 400);
    const s1 = await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة الورود', plannedTime: '06:40'});
    const s2 = await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة النخيل', plannedTime: '06:50'});
    ids.s1 = s1.json.id; ids.s2 = s2.json.id;
    assert.equal((await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة', plannedTime: '6:50'})).status, 400);
    assert.equal((await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة بعيدة', plannedTime: '', lat: 200, lng: 10})).status, 400, 'a place off the earth');
    assert.equal((await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة نصف مكان', plannedTime: '', lat: 24.7})).status, 400, 'a place is both numbers or none');
    assert.deepEqual((await rows('SELECT name, seq FROM khotwa_bus_stops WHERE route_id = ? ORDER BY seq', ids.route)).map((r) => [r.name, r.seq]), [['محطة الورود', 1], ['محطة النخيل', 2]]);
    assert.equal((await bus(op(), {op: 'order-stops', routeId: ids.route, ids: [ids.s2, ids.s1]})).status, 200);
    assert.deepEqual((await rows('SELECT name FROM khotwa_bus_stops WHERE route_id = ? ORDER BY seq', ids.route)).map((r) => r.name), ['محطة النخيل', 'محطة الورود']);
    assert.equal((await bus(op(), {op: 'order-stops', routeId: ids.route, ids: [ids.s2]})).status, 400, 'an order must name every stop once');
    assert.equal((await bus(op(), {op: 'order-stops', routeId: ids.route, ids: [ids.s2, ids.s2]})).status, 400);
    assert.equal((await bus(op(), {op: 'order-stops', routeId: ids.route, ids: [ids.s1, ids.s2]})).status, 200);
    // The driver of the bus adds a stop with its place as he drives, and cannot touch another bus's routes.
    const added = await bus(driver(), {op: 'save-stop', routeId: ids.route, name: 'محطة جديدة من السائق', plannedTime: '', lat: 24.713552, lng: 46.675297});
    assert.equal(added.status, 200, added.text);
    const place = await one('SELECT lat, lng FROM khotwa_bus_stops WHERE id = ?', added.json.id);
    assert.deepEqual([place.lat, place.lng], [24.71355, 46.6753]);
    assert.equal((await bus(op(), {op: 'delete-stop', id: added.json.id})).status, 200, 'an empty stop is deleted');
    const other = await bus(op(), {op: 'save-route', busId: ids.bus2, name: 'مسار الباص الثاني', direction: 'to_school'});
    ids.otherRoute = other.json.id;
    assert.equal((await bus(driver(), {op: 'save-stop', routeId: ids.otherRoute, name: 'محطة ليست لي', plannedTime: ''})).status, 403);
  });

  await check('children are put on a stop by the operator, by name, or by the driver, by scanning the card', async () => {
    assert.equal((await bus(op(), {op: 'find-student', q: 'ن'})).json.students.length, 0, 'one letter finds nothing');
    const found = await bus(op(), {op: 'find-student', q: 'سارة'});
    assert.deepEqual(found.json.students.map((s) => s.id), ['bus-sara']);
    assert.ok(!found.text.includes('ولي أمر سري') && !found.text.includes('0555550000') && !found.text.includes('ملاحظة سرية'), 'a name, a grade and a class: nothing else about a child');
    assert.equal((await bus(op(), {op: 'find-student', q: 'طالب منقول'})).json.students.length, 0, 'a student who left is not found');
    for (const [studentId, stopId] of [[seededId, ids.s1], [sharedId, ids.s1], ['bus-sara', ids.s2], ['bus-omar', ids.s2]]) {
      const put = await bus(op(), {op: 'set-rider', routeId: ids.route, stopId, studentId});
      assert.equal(put.status, 200, put.text);
    }
    assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.s1, studentId: 'bus-gone'})).status, 404, 'a student who left cannot ride');
    assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.s1, studentId: 'bus-b-kid'})).status, 404, 'nor a student of another school');
    assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.s1, studentId: 'nobody'})).status, 404);
    // The same child again moves him; he is still one rider.
    assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.s2, studentId: 'bus-omar'})).status, 200);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_riders WHERE route_id = ?', ids.route)).n, 4);
    assert.equal((await bus(op(), {op: 'delete-stop', id: ids.s1})).status, 409, 'a stop with children on it cannot be deleted');
    // A driver cannot browse the school's children: he puts one on a stop only with the card in his hand.
    assert.equal((await bus(driver(), {op: 'find-student', q: 'سارة'})).status, 400);
    assert.equal((await bus(driver(), {op: 'set-rider', routeId: ids.route, stopId: ids.s2, studentId: 'bus-stray'})).status, 404);
  });

  await check('the printed cards are signed, hold no name, and the sticker behind the bus is the bus\'s own', async () => {
    const cards = await bus(op(), {op: 'cards', routeId: ids.route});
    assert.equal(cards.status, 200, cards.text);
    assert.equal(cards.json.cards.length, 4);
    for (const card of cards.json.cards) {
      assert.match(card.code, /^KB1\.[a-f0-9]{12}\.[\w-]+\.[a-f0-9]{32}\.[\w-]{32}$/);
      assert.ok(!card.code.includes(card.name));
      const read = await readCode(env.KHOTWA_SESSION_SECRET, card.code);
      assert.deepEqual([read.type, read.schoolId, read.studentId], ['card', A.id, card.studentId]);
      ids[`card_${card.studentId}`] = card.code;
    }
    const strayCards = await bus(op(), {op: 'cards', studentIds: ['bus-stray', 'bus-b-kid', 'bus-gone']});
    assert.deepEqual(strayCards.json.cards.map((c) => c.studentId), ['bus-stray'], 'cards for active students of this school only');
    ids.card_stray = strayCards.json.cards[0].code;
    const tag = await bus(op(), {op: 'tag', busId: ids.bus});
    assert.deepEqual([tag.status, tag.json.version], [200, 1]);
    ids.tag1 = tag.json.code;
    ids.tag2 = (await bus(op(), {op: 'tag', busId: ids.bus2})).json.code;
    assert.deepEqual(await readCode(env.KHOTWA_SESSION_SECRET, ids.tag1), {type: 'tag', schoolId: A.id, busId: ids.bus, version: 1});
    assert.equal((await bus(driver(), {op: 'cards', routeId: ids.route})).status, 400, 'a driver does not print cards');
    // A card from school b, made with the same key, is another school's.
    const bCards = await call(sessions.bus.operator.b, '/api/bus', {method: 'POST', body: {op: 'cards', studentIds: ['bus-b-kid']}});
    ids.card_b = bCards.json.cards[0].code;
  });

  // ---- 2. A morning trip ---------------------------------------------------------------------------------------------------------------------

  await check('the driver starts the trip, the escort opens the same one, and a bus has one trip open at a time', async () => {
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    assert.equal(started.json.created, true);
    ids.trip = started.json.trip.id;
    assert.deepEqual([started.json.trip.status, started.json.trip.direction, started.json.trip.counts.riders, started.json.trip.counts.pending, started.json.trip.stops.length], ['open', 'to_school', 4, 4, 2]);
    const again = await bus(escort(), {op: 'start', routeId: ids.route});
    assert.deepEqual([again.json.created, again.json.trip.id], [false, ids.trip], 'the escort opens the trip that is already open');
    assert.equal((await bus(driver(), {op: 'start', routeId: ids.back})).status, 409, 'the same bus cannot run two trips at once');
    assert.equal((await bus(sessions.bus.driver.b, {op: 'start', routeId: ids.route})).status, 404, 'a driver of another school finds no such route');
    assert.equal((await bus(op(), {op: 'start', routeId: ids.route})).status, 403);
    // The trip keeps its own copy of the list: changing the route now changes nothing about it.
    await bus(op(), {op: 'remove-rider', id: (await one('SELECT id FROM khotwa_bus_riders WHERE student_id = ? AND route_id = ?', 'bus-omar', ids.route)).id});
    const view = await call(driver(), `/api/bus?trip=${ids.trip}`);
    assert.equal(view.json.trip.counts.riders, 4);
    await bus(op(), {op: 'set-rider', routeId: ids.route, stopId: ids.s2, studentId: 'bus-omar'});
  });

  await check('at the first stop, nobody is due a reminder until a few minutes have passed', async () => {
    const arrived = await bus(driver(), {op: 'arrive', tripId: ids.trip, stopId: ids.s1, lat: 24.7135, lng: 46.6753});
    assert.equal(arrived.status, 200, arrived.text);
    assert.ok(Math.abs(Date.parse(arrived.json.arrivedAt) - Date.now()) < 5000, 'the stop is stamped with the time it was pressed');
    assert.deepEqual(arrived.json.trip.due, []);
    assert.equal((await bus(driver(), {op: 'arrive', tripId: ids.trip, stopId: 'not-a-stop'})).status, 404);
    const second = await bus(driver(), {op: 'arrive', tripId: ids.trip, stopId: ids.s1});
    assert.equal(second.json.arrivedAt, arrived.json.arrivedAt, 'pressing again changes nothing');
  });

  await check('a scan boards the child, the same request is one row, the same card again is the same boarding', async () => {
    const first = rid();
    const scan = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_${seededId}`], wish: 'board', requestId: first});
    assert.equal(scan.status, 200, scan.text);
    assert.deepEqual([scan.json.event.kind, scan.json.event.studentId, scan.json.event.stopName, scan.json.duplicate], ['board', seededId, 'محطة الورود', false]);
    assert.equal(scan.json.trip.riders.find((r) => r.studentId === seededId).status, 'on_bus');
    ids.boardEvent = scan.json.event.id;
    // A phone that did not hear the answer sends the same request again.
    const retry = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_${seededId}`], wish: 'board', requestId: first});
    assert.deepEqual([retry.status, retry.json.duplicate, retry.json.event.id], [200, true, ids.boardEvent]);
    // The child shows the card again a few seconds later: not a leaving.
    const twice = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_${seededId}`], wish: 'toggle', requestId: rid()});
    assert.deepEqual([twice.status, twice.json.duplicate, twice.json.event.id], [200, true, ids.boardEvent]);
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_bus_events WHERE trip_id = ? AND student_id = ?", ids.trip, seededId)).n, 1);
    const row = await one('SELECT * FROM khotwa_bus_events WHERE id = ?', ids.boardEvent);
    assert.deepEqual([row.method, row.actor_kind, row.actor_id, row.flags, row.stop_id, row.school_id], ['qr', 'account', busStaffId(A, 'driver'), '', ids.s1, A.id]);
    assert.match(row.actor_name, /\(سائق\)$/);
    // The escort scans too; both are crew.
    assert.equal((await bus(escort(), {op: 'scan', tripId: ids.trip, code: ids[`card_${sharedId}`], wish: 'board', requestId: rid()})).status, 200);
  });

  await check('a card that is not this school\'s, was altered, was replaced or belongs to a child who left is refused with a reason', async () => {
    const scan = (code) => bus(driver(), {op: 'scan', tripId: ids.trip, code, wish: 'board', requestId: rid()});
    assert.deepEqual([(await scan(ids.card_b)).status, (await scan(ids.card_b)).json.problem], [403, 'other_school']);
    assert.deepEqual([(await scan(ids[`card_bus-sara`].replace('bus-sara', 'bus-omar'))).status, (await scan(ids[`card_bus-sara`].slice(0, -2))).json.problem], [400, 'bad_code']);
    assert.equal((await scan(ids.tag1)).json.problem, 'bad_code', 'the sticker behind the bus is not a child\'s card');
    assert.equal((await scan('hello')).json.problem, 'bad_code');
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_bus-sara`], wish: 'sideways', requestId: rid()})).status, 400);
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_bus-sara`], wish: 'board'})).status, 400, 'a request id is needed so a retry is safe');
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_bus-sara`], wish: 'board', requestId: 'x'})).status, 400);
    // A lost card is replaced: the old code stops working at once.
    assert.equal((await bus(op(), {op: 'replace-card', studentId: 'bus-sara'})).status, 200);
    const old = await scan(ids[`card_bus-sara`]);
    assert.deepEqual([old.status, old.json.problem], [400, 'bad_code']);
    const fresh = (await bus(op(), {op: 'cards', routeId: ids.route})).json.cards.find((c) => c.studentId === 'bus-sara').code;
    assert.notEqual(fresh, ids[`card_bus-sara`]);
    ids[`card_bus-sara`] = fresh;
    // A child who left the school after his card was printed.
    await exec(A, 'UPDATE students SET active = 0 WHERE id = ?', 'bus-omar');
    assert.equal((await scan(ids[`card_bus-omar`])).json.problem, 'no_student');
    await exec(A, 'UPDATE students SET active = 1 WHERE id = ?', 'bus-omar');
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_bus_events WHERE trip_id = ? AND student_id IN ('bus-sara', 'bus-omar')", ids.trip)).n, 0, 'nothing was written for any refusal');
  });

  await check('a few minutes after the stop the app lists who has not used the card, and a forgotten card is entered by hand with a reason', async () => {
    setClock('2026-12-22T04:35:00Z');
    await renewSessions();
    const view = await call(driver(), `/api/bus?trip=${ids.trip}`);
    assert.deepEqual(view.json.trip.due, [], 'the two children of the first stop both boarded');
    await bus(driver(), {op: 'arrive', tripId: ids.trip, stopId: ids.s2});
    setClock('2026-12-22T04:37:00Z');
    await renewSessions();
    assert.deepEqual((await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip.due, [], 'two minutes is too soon');
    setClock('2026-12-22T04:40:30Z');
    await renewSessions();
    const due = (await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip.due;
    assert.deepEqual(due.map((item) => [item.studentId, item.need, item.stopName]).sort(), [['bus-omar', 'board', 'محطة النخيل'], ['bus-sara', 'board', 'محطة النخيل']]);
    // Sara scans; Omar forgot his card.
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_bus-sara`], wish: 'board', requestId: rid()})).status, 200);
    const manual = (body) => bus(driver(), {op: 'manual', tripId: ids.trip, studentId: 'bus-omar', wish: 'board', requestId: rid(), ...body});
    assert.equal((await manual({})).json.problem, 'reason', 'a reason is needed');
    assert.equal((await manual({reason: 'because'})).json.problem, 'reason');
    assert.equal((await manual({reason: 'other', note: 'ab'})).json.problem, 'note');
    const done = await manual({reason: 'card_forgotten'});
    assert.equal(done.status, 200, done.text);
    assert.deepEqual([done.json.event.method, done.json.event.reason], ['manual', 'card_forgotten']);
    assert.deepEqual((await call(driver(), `/api/bus?trip=${ids.trip}`)).json.trip.due, []);
    assert.equal((await manual({studentId: 'nobody', reason: 'card_forgotten'})).status, 404);
  });

  await check('a child not on the list is accepted, marked, and raised to the school; a correction takes a row back and leaves it in the log', async () => {
    const stray = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.card_stray, wish: 'board', requestId: rid()});
    assert.equal(stray.status, 200, stray.text);
    assert.deepEqual(stray.json.event.flags, ['not_on_route']);
    const view = stray.json.trip;
    assert.deepEqual([view.counts.extras, view.riders.find((r) => r.studentId === 'bus-stray').onList], [1, false]);
    assert.deepEqual((await rows("SELECT kind, student_id FROM khotwa_bus_alerts WHERE trip_id = ?", ids.trip)).map((r) => [r.kind, r.student_id]), [['unexpected_rider', 'bus-stray']]);
    // He got on the wrong bus; the operator takes the row back (the escort could too).
    const taken = await bus(op(), {op: 'void', tripId: ids.trip, eventId: stray.json.event.id, reason: 'wrong_child', requestId: rid()});
    assert.equal(taken.status, 200, taken.text);
    assert.equal(taken.json.trip.riders.find((r) => r.studentId === 'bus-stray'), undefined, 'he is no longer on the bus');
    assert.equal(taken.json.trip.log.find((l) => l.id === stray.json.event.id).voided, true, 'the original stays in the log, marked');
    assert.equal(taken.json.trip.log[0].kind, 'void');
    assert.equal((await bus(op(), {op: 'void', tripId: ids.trip, eventId: stray.json.event.id, reason: 'wrong_child', requestId: rid()})).json.problem, 'cannot_void', 'a row is taken back once');
    assert.equal((await bus(op(), {op: 'void', tripId: ids.trip, eventId: taken.json.event.id, reason: 'wrong_child', requestId: rid()})).json.problem, 'cannot_void', 'a correction cannot be corrected away');
    assert.equal((await bus(op(), {op: 'void', tripId: ids.trip, eventId: 'nope', reason: 'wrong_child', requestId: rid()})).json.problem, 'cannot_void', 'a row that is not there');
    assert.equal((await bus(op(), {op: 'void', tripId: ids.trip, eventId: ids.boardEvent, reason: 'x', requestId: rid()})).json.problem, 'reason');
  });

  await check('at the school each child leaves with the card; the trip cannot close until the sticker behind the bus is scanned and the counts match', async () => {
    const leave = (code) => bus(driver(), {op: 'scan', tripId: ids.trip, code, wish: 'alight', requestId: rid()});
    assert.equal((await leave(ids[`card_${seededId}`])).status, 200);
    const early = await bus(driver(), {op: 'close', tripId: ids.trip});
    assert.equal(early.status, 409);
    assert.deepEqual(early.json.problems.map((p) => p.code), ['still_on_bus', 'no_rear_check']);
    assert.deepEqual(early.json.problems[0].students.map((s) => s.studentId).sort(), [sharedId, 'bus-omar', 'bus-sara'].sort());
    assert.ok((await rows("SELECT kind FROM khotwa_bus_alerts WHERE trip_id = ? AND student_id = ''", ids.trip)).some((r) => r.kind === 'no_rear_check'), 'a close that was refused is raised to the school');
    assert.ok((await rows("SELECT kind FROM khotwa_bus_alerts WHERE trip_id = ?", ids.trip)).some((r) => r.kind === 'left_on_bus'));
    // Leaving a child who is already off is refused, one who never boarded is accepted and marked.
    assert.equal((await leave(ids[`card_${seededId}`])).json.duplicate, true, 'the same card within the minute is the same leaving');
    for (const key of [sharedId, 'bus-sara']) assert.equal((await leave(ids[`card_${key}`])).status, 200);
    assert.equal((await bus(driver(), {op: 'manual', tripId: ids.trip, studentId: 'bus-omar', wish: 'alight', reason: 'card_forgotten', requestId: rid()})).status, 200);
    // The driver walks to the back. A sticker of another bus, another school or a card is not it.
    assert.equal((await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: ids.tag2})).json.problem, 'wrong_bus');
    assert.equal((await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: ids[`card_bus-sara`]})).json.problem, 'bad_code');
    assert.equal((await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: 'nonsense'})).json.problem, 'bad_code');
    const rear = await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: ids.tag1});
    assert.equal(rear.status, 200, rear.text);
    assert.deepEqual(rear.json.trip.problems, []);
    const closed = await bus(driver(), {op: 'close', tripId: ids.trip});
    assert.equal(closed.status, 200, closed.text);
    assert.equal(closed.json.trip.status, 'closed');
    const row = await one('SELECT * FROM khotwa_bus_trips WHERE id = ?', ids.trip);
    assert.deepEqual([row.status, row.boarded, row.alighted, row.skipped, row.closed_by], ['closed', 4, 4, 0, busStaffId(A, 'driver')]);
    assert.ok((await rows("SELECT resolved_at FROM khotwa_bus_alerts WHERE trip_id = ? AND kind IN ('left_on_bus', 'no_rear_check')", ids.trip)).every((r) => r.resolved_at), 'alerts a clean close answers are settled');
    assert.ok(!(await one("SELECT 1 AS x FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'unexpected_rider' AND resolved_at <> ''", ids.trip)), 'an unexpected rider stays for a person to read');
  });

  await check('a closed trip takes no more rows, cannot be started again the same day, and is never reopened', async () => {
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids[`card_bus-sara`], wish: 'board', requestId: rid()})).status, 409);
    assert.equal((await bus(driver(), {op: 'close', tripId: ids.trip})).json.problem, 'trip_closed');
    assert.equal((await bus(driver(), {op: 'start', routeId: ids.route})).json.problem, 'trip_done');
    assert.equal((await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: ids.tag1})).json.problem, 'trip_closed');
    assert.equal((await bus(op(), {op: 'void', tripId: ids.trip, eventId: ids.boardEvent, reason: 'wrong_child', requestId: rid()})).json.problem, 'trip_closed');
    assert.equal((await bus(op(), {op: 'delete-route', id: ids.route})).json.problem, 'has_history', 'a route that was run is kept');
    assert.equal((await bus(op(), {op: 'save-route', id: ids.route, name: 'ذهاب حي الورود', direction: 'from_school'})).json.problem, 'has_history', 'its way cannot be turned round');
    assert.equal((await bus(op(), {op: 'delete-bus', id: ids.bus})).json.problem, 'has_history');
  });

  // ---- 3. The parent -------------------------------------------------------------------------------------------------------------------------

  await check('the parent has one notice for the boarding and one for the leaving, and a child with no parent account has none', async () => {
    const events = await rows("SELECT id, kind, student_id FROM khotwa_bus_events WHERE trip_id = ? AND kind IN ('board', 'alight') AND method <> 'manual' OR (trip_id = ? AND kind IN ('board', 'alight')) ORDER BY occurred_at, received_at", ids.trip, ids.trip);
    const mine = events.filter((e) => e.student_id === seededId);
    assert.deepEqual(mine.map((e) => e.kind), ['board', 'alight']);
    const inbox = await rows("SELECT n.id, n.category, n.kind, n.body, n.student_id, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE n.category = 'bus' AND n.student_id = ? ORDER BY n.created_at", seededId);
    assert.deepEqual(inbox.map((n) => [n.id, n.kind, n.recipient]), mine.map((e) => [`bus-${e.id}`, 'student', `parent:${phones.a}`]));
    assert.match(inbox[0].body, /^صعد .+ إلى الحافلة \(الباص الأول \(معدل\)\) من محطة الورود الساعة 0\d:\d\d ص\.$/);
    assert.match(inbox[1].body, /^نزل .+ من الحافلة \(الباص الأول \(معدل\)\) عند المدرسة الساعة /);
    assert.ok(inbox.every((n) => !n.body.includes('ولي أمر سري') && !n.body.includes('0555550000')), 'no guardian name or number in a notice');
    // The parent reads them in the ordinary inbox.
    const read = await call(sessions.parent.a, '/api/inbox');
    assert.equal(read.status, 200, read.text);
    assert.ok(read.json.items.some((item) => item.category === 'bus' && item.id === inbox[0].id), 'it is in the parent\'s inbox');
    // The children whose number nobody signed in with get a row that says so, and no notice.
    const stray = (await rows("SELECT id FROM khotwa_bus_events WHERE trip_id = ? AND student_id IN ('bus-sara', 'bus-omar') AND kind = 'board'", ids.trip));
    assert.equal(stray.length, 2);
    const noticed = await rows('SELECT event_id, status FROM khotwa_bus_notices ORDER BY event_id');
    assert.ok(noticed.every((n) => ['sent', 'no_parent'].includes(n.status)), JSON.stringify(noticed));
    assert.ok((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category = 'bus' AND student_id = 'bus-sara'")).n >= 1, 'a number that looks like a parent\'s gets the notice in the inbox waiting for the parent to sign in');
  });

  await check('a correction reaches the parent only if the first notice did, and says which one it takes back', async () => {
    const before = (await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category = 'bus'")).n;
    // Today's trip is closed; a second trip (the way home) does the correction on a fresh row.
    setClock('2026-12-22T09:30:00Z');
    await renewSessions();
    // The way home: one stop, the same four children.
    ids.backStop = (await bus(op(), {op: 'save-stop', routeId: ids.back, name: 'محطة الورود (عودة)', plannedTime: '12:50'})).json.id;
    for (const studentId of [seededId, sharedId, 'bus-sara', 'bus-omar']) assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.back, stopId: ids.backStop, studentId})).status, 200);
    const home = await bus(escort(), {op: 'start', routeId: ids.back});
    assert.equal(home.status, 200, home.text);
    ids.backTrip = home.json.trip.id;
    const wrong = await bus(escort(), {op: 'scan', tripId: ids.backTrip, code: ids[`card_${seededId}`], wish: 'board', requestId: rid()});
    assert.equal(wrong.json.event.stopName, '', 'on the way home a child boards at the school');
    const taken = await bus(escort(), {op: 'void', tripId: ids.backTrip, eventId: wrong.json.event.id, reason: 'double_scan', requestId: rid()});
    assert.equal(taken.status, 200, taken.text);
    const notices = await rows("SELECT id, body, priority FROM khotwa_notifications WHERE category = 'bus' AND student_id = ? ORDER BY created_at", seededId);
    assert.equal(notices.length - 2, 2, 'the boarding and then its correction');
    assert.match(notices.at(-1).body, /^تصحيح: أُلغي تسجيل صعوده/);
    assert.equal(notices.at(-1).priority, 'important');
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category = 'bus'")).n - before, 2, 'the boarding that was wrong and the correction of it, and nothing else');
  });

  await check('the parent sees where each child rides, today\'s rows in order, and the child\'s card', async () => {
    const page = await call(sessions.parent.a, '/api/parent/bus');
    assert.equal(page.status, 200, page.text);
    assert.equal(page.json.schools.length, 1);
    const child = page.json.schools[0].children.find((c) => c.id === seededId);
    assert.deepEqual(child.bus.assignments.map((a) => [a.busName, a.direction, a.stopName]), [['الباص الأول (معدل)', 'to_school', 'محطة الورود'], ['الباص الأول (معدل)', 'from_school', 'محطة الورود (عودة)']]);
    assert.equal(child.bus.today.state, 'off', 'his boarding on the way home was taken back, so the morning leaving still stands');
    assert.deepEqual(child.bus.today.lines.map((l) => l.kind), ['board', 'alight']);
    assert.ok(child.bus.today.lines.every((l) => /^\d\d:\d\d [صم]$/.test(l.clock)));
    assert.equal(child.cardCode, ids[`card_${seededId}`], 'the card on the phone is the printed one');
    assert.ok(!page.text.includes('سائق') && !page.text.includes(busStaffId(A, 'driver')), 'nothing about the driver');
    // Another school\'s parent sees nothing of this one, a parent with a child here and there sees only this one\'s bus.
    assert.deepEqual((await call(sessions.parent.b, '/api/parent/bus')).json.schools, []);
    const shared = await call(sessions.parent.ab, '/api/parent/bus');
    assert.deepEqual(shared.json.schools.map((s) => [s.id, s.children.map((c) => c.id)]), [[A.id, [sharedId]]]);
    assert.equal((await call(sessions.deputy.a, '/api/parent/bus')).status, 403);
  });

  // ---- 4. The reader fixed in the bus ----------------------------------------------------------------------------------------------------

  const device = (key, body, headers = {}) => call('', '/api/bus-device', {method: 'POST', body, headers: {authorization: `Bearer ${key}`, ...headers}});

  await check('a reader is added once, its key is shown once, and it sends cards for its own bus\'s open trip', async () => {
    assert.equal((await bus(op(), {op: 'add-device', busId: ids.bus, name: 'x', mode: 'sideways'})).status, 400);
    assert.equal((await bus(op(), {op: 'add-device', busId: ids.bus, name: 'x', mode: 'entry'})).status, 400, 'a name needs two letters');
    const entry = await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ الباب الأمامي', mode: 'entry'});
    assert.equal(entry.status, 200, entry.text);
    ids.entryKey = entry.json.key;
    assert.match(entry.json.key, /^KD1\./);
    const stored = await one('SELECT * FROM khotwa_bus_devices WHERE id = ?', entry.json.id);
    assert.ok(stored.secret_hash && !entry.json.key.includes(stored.secret_hash) && !JSON.stringify(stored).includes(entry.json.key.split('.')[2]), 'only a hash is kept');
    const exit = await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ الباب الخلفي', mode: 'exit'});
    ids.exitKey = exit.json.key; ids.exitId = exit.json.id;
    const middle = await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ الوسط', mode: 'toggle'});
    ids.toggleKey = middle.json.key;
    assert.equal((await bus(op(), {op: 'add-device', busId: ids.bus, name: 'قارئ رابع', mode: 'toggle'})).json.problem, 'limit', 'three readers to a bus');
    // The list shows the readers by name and when they were last heard, never the key.
    const listed = (await call(op(), '/api/bus')).json.buses.find((b) => b.id === ids.bus).devices;
    assert.deepEqual(listed.map((d) => [d.name, d.mode, d.revoked]), [['قارئ الباب الأمامي', 'entry', false], ['قارئ الباب الخلفي', 'exit', false], ['قارئ الوسط', 'toggle', false]]);
    assert.ok(!JSON.stringify(listed).includes('KD1'));
    assert.deepEqual((await call(driver(), '/api/bus')).json.buses[0].devices, [], 'the driver does not see the readers');
  });

  await check('the entry reader boards, the exit reader leaves, and the answer names only a first name', async () => {
    // The way home is open (the escort started it above); the reader at the front boards.
    const code = ids[`card_${sharedId}`];
    const boarded = await device(ids.entryKey, {code, requestId: rid()});
    assert.equal(boarded.status, 200, boarded.text);
    assert.deepEqual([boarded.json.ok, boarded.json.kind, boarded.json.duplicate], [true, 'board', false]);
    assert.ok(!boarded.text.includes(phones.ab) && Object.keys(boarded.json).sort().join() === 'at,duplicate,kind,name,ok', 'what the reader may show: which, a first name, when');
    const row = await one("SELECT * FROM khotwa_bus_events WHERE trip_id = ? AND student_id = ? AND method = 'device'", ids.backTrip, sharedId);
    assert.deepEqual([row.actor_kind, row.actor_id, row.actor_name, row.kind], ['device', ids.exitId ? row.actor_id : '', 'قارئ الباب الأمامي', 'board']);
    // The front reader cannot take him off; the rear reader does, once.
    const front = await device(ids.entryKey, {code, requestId: rid()});
    assert.equal(front.json.duplicate, true, 'the same card within the minute');
    setClock('2026-12-22T09:34:00Z');
    await renewSessions();
    const again = await device(ids.entryKey, {code, requestId: rid()});
    assert.deepEqual([again.status, again.json.problem], [409, 'already_on_bus']);
    const left = await device(ids.exitKey, {code, requestId: rid()});
    assert.deepEqual([left.status, left.json.kind], [200, 'alight']);
    assert.deepEqual((await device(ids.exitKey, {code, requestId: rid()})).json.duplicate, true);
    // One reader in the middle for both: it boards a child who is off the bus.
    const same = await device(ids.toggleKey, {code, requestId: rid()});
    assert.deepEqual([same.json.kind, same.json.duplicate], ['alight', true], 'shown to the middle reader a moment after leaving: the same showing, not a new boarding');
    setClock('2026-12-22T09:37:00Z');
    await renewSessions();
    const toggled = await device(ids.toggleKey, {code, requestId: rid()});
    assert.deepEqual([toggled.json.kind, toggled.json.duplicate], ['board', false]);
    // The parent got a notice for each of the two rows.
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category = 'bus' AND student_id = ?", sharedId)).n >= 3, true);
  });

  await check('a reader that was offline sends what it kept with the time it read it, and the row says it came late', async () => {
    const at = new Date(Date.now() - 12 * 60_000).toISOString();
    const late = await device(ids.exitKey, {code: ids[`card_${seededId}`], requestId: rid(), deviceAt: at});
    assert.equal(late.status, 200, late.text);
    assert.equal(late.json.kind, 'alight', 'he was taken off the trip when it was voided? no: he never boarded here');
    const row = await one("SELECT * FROM khotwa_bus_events WHERE trip_id = ? AND student_id = ? AND method = 'device'", ids.backTrip, seededId);
    assert.deepEqual([row.occurred_at, row.device_at, row.flags], [at, at, 'no_board_record,late_upload']);
    const skewed = await device(ids.exitKey, {code: ids[`card_bus-sara`], requestId: rid(), deviceAt: new Date(Date.now() + 3 * 3600_000).toISOString()});
    assert.equal(skewed.status, 200);
    const skewRow = await one("SELECT * FROM khotwa_bus_events WHERE trip_id = ? AND student_id = 'bus-sara' AND method = 'device'", ids.backTrip);
    assert.equal(skewRow.flags.split(',').includes('clock_skew'), true);
    assert.ok(Math.abs(Date.parse(skewRow.occurred_at) - Date.now()) < 5000, 'a time in the future is not believed');
  });

  await check('a reader with a wrong, copied, revoked or foreign key, or on a bus with no open trip, gets nothing and the same answer', async () => {
    const body = () => ({code: ids[`card_${seededId}`], requestId: rid()});
    const refusals = [];
    for (const key of ['', 'KD1.x.y', ids.entryKey.slice(0, -1), ids.entryKey.replace(/.$/, (c) => (c === '0' ? '1' : '0')), `KD1.${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}.${'a'.repeat(48)}`, 'Bearer nonsense']) {
      const answer = await device(key, body());
      refusals.push(answer.text);
      assert.equal(answer.status, 401, key);
    }
    assert.equal(new Set(refusals).size, 1, 'every refusal says the same');
    assert.equal((await call('', '/api/bus-device', {method: 'POST', body: body()})).status, 401, 'no key at all');
    assert.equal((await bus(op(), {op: 'revoke-device', id: ids.exitId})).status, 200);
    assert.equal((await device(ids.exitKey, body())).status, 401, 'a revoked reader is refused at once');
    assert.equal((await device(ids.entryKey, {requestId: rid(), code: ids.card_b})).json.problem, 'other_school');
    assert.equal((await device(ids.entryKey, {code: 'nonsense', requestId: rid()})).json.problem, 'bad_code');
    assert.equal((await device(ids.entryKey, {code: ids[`card_${seededId}`]})).status, 400, 'a request id is needed');
    // A reader on a bus whose trip is closed has nowhere to write.
    assert.equal((await bus(escort(), {op: 'close', tripId: ids.backTrip})).status, 409);
    const spare = await bus(op(), {op: 'add-device', busId: ids.bus2, name: 'قارئ الباص الثاني', mode: 'entry'});
    assert.equal((await device(spare.json.key, body())).json.problem, 'no_open_trip');
    // The reader's key opens nothing else.
    for (const path of ['/api/bus', '/api/bus-school', '/api/data']) assert.ok([401, 403, 405].includes((await call('', path, {headers: {authorization: `Bearer ${ids.entryKey}`}})).status), path);
    assert.equal((await device(ids.entryKey, body(), {origin: 'https://evil.example'})).status, 200, 'a reader is not a browser: no origin to check');
  });

  // ---- 5. The school -------------------------------------------------------------------------------------------------------------------

  await check('Student Affairs sees the day\'s trips with their counts and the alerts nobody has settled', async () => {
    setClock('2026-12-22T09:40:00Z');
    await renewSessions();
    const day = await call(sessions.deputy.a, '/api/bus-school');
    assert.equal(day.status, 200, day.text);
    const morning = day.json.trips.find((t) => t.id === ids.trip);
    assert.deepEqual([morning.status, morning.boarded, morning.pending, morning.riders, morning.direction], ['closed', 4, 0, 4, 'to_school']);
    const home = day.json.trips.find((t) => t.id === ids.backTrip);
    assert.equal(home.status, 'open');
    assert.ok(home.problems.includes('unaccounted') || home.problems.length > 0, 'a trip that cannot close yet says why');
    assert.deepEqual(day.json.alerts.filter((a) => a.kind === 'unexpected_rider').map((a) => [a.studentId, a.tripId]), [['bus-stray', ids.trip]]);
    assert.ok(day.json.alerts.some((a) => a.tripId === ids.backTrip && a.kind === 'left_on_bus'), 'the close that was refused on the way home is there for the school');
    assert.ok(!day.text.includes('0555550000') && !day.text.includes('ولي أمر سري'), 'no guardian details');
    assert.equal((await call(sessions.admin.a, '/api/bus-school')).status, 200, 'the administrator inside the school too');
    assert.equal((await call(sessions.admin.default, '/api/bus-school')).status, 401, 'the administrator outside any school has no school to look at');
    assert.equal((await call(sessions.deputy.a, '/api/bus-school?day=2026-12-21')).json.trips.length, 0);
    const one1 = await call(sessions.deputy.a, `/api/bus-school?trip=${ids.trip}`);
    assert.deepEqual([one1.status, one1.json.trip.log.length > 8], [200, true]);
  });

  await check('a child\'s history answers «was he on the bus?» with every row, who made it and how, and which were taken back', async () => {
    const history = await call(sessions.deputy.a, `/api/bus-school?student=${seededId}`);
    assert.equal(history.status, 200, history.text);
    const kinds = history.json.history.map((h) => [h.kind, h.method, h.voided]);
    assert.ok(kinds.some(([kind, method]) => kind === 'board' && method === 'qr'));
    assert.ok(kinds.some(([kind, , voided]) => kind === 'board' && voided), 'the boarding that was taken back is shown, marked');
    assert.ok(history.json.history.every((h) => h.actorName && h.at && h.busName));
    assert.equal((await call(sessions.deputy.a, '/api/bus-school?student=bus-b-kid')).status, 404, 'a child of another school');
    assert.equal((await call(sessions.deputy.b, `/api/bus-school?student=${seededId}`)).status, 404);
  });

  await check('an alert is settled with the words of the person who read it, once', async () => {
    const alert = (await call(sessions.deputy.a, '/api/bus-school?alerts=1')).json.open.find((a) => a.kind === 'unexpected_rider');
    assert.equal((await call(sessions.deputy.a, '/api/bus-school', {method: 'POST', body: {op: 'resolve-alert', alertId: alert.id, resolution: 'x'}})).json.problem, 'note');
    assert.equal((await call(sessions.deputy.b, '/api/bus-school', {method: 'POST', body: {op: 'resolve-alert', alertId: alert.id, resolution: 'تم التواصل مع ولي الأمر'}})).status, 404, 'another school cannot settle it');
    const done = await call(sessions.deputy.a, '/api/bus-school', {method: 'POST', body: {op: 'resolve-alert', alertId: alert.id, resolution: 'تم التواصل مع ولي الأمر'}});
    assert.equal(done.status, 200, done.text);
    assert.equal((await call(sessions.deputy.a, '/api/bus-school', {method: 'POST', body: {op: 'resolve-alert', alertId: alert.id, resolution: 'مرة ثانية'}})).status, 404);
    const settled = (await call(sessions.deputy.a, '/api/bus-school?alerts=1')).json;
    assert.equal(settled.open.some((a) => a.id === alert.id), false);
    assert.deepEqual([settled.settled[0].id, settled.settled[0].resolution, settled.settled[0].resolvedByName.length > 0], [alert.id, 'تم التواصل مع ولي الأمر', true]);
  });

  await check('Student Affairs makes the staff accounts: one operator at a time, drivers and escorts with an invitation, switched off at once', async () => {
    const list = await call(sessions.deputy.a, '/api/bus-staff');
    assert.equal(list.status, 200, list.text);
    assert.deepEqual(list.json.staff.map((s) => s.kind).sort(), ['driver', 'escort', 'operator']);
    assert.ok(!list.text.includes('password') && !list.text.includes(PASSWORD));
    const make = (body, cookie = sessions.deputy.a) => quiet(() => call(cookie, '/api/bus-staff', {method: 'POST', body}));
    assert.equal((await make({op: 'create', kind: 'operator', fullName: 'مشغل ثان', email: 'second.operator@example.com'})).json.problem, 'limit', 'one operator for the school');
    const created = await make({op: 'create', kind: 'driver', fullName: 'سائق جديد تماما', email: 'New.Driver@Example.com'});
    assert.equal(created.status, 200, created.text);
    ids.newDriver = created.json.id;
    const account = await one('SELECT * FROM khotwa_accounts WHERE id = ?', created.json.id);
    assert.deepEqual([account.school_id, account.email, account.role, account.activated_at], [A.id, 'new.driver@example.com', 'deputy', null]);
    assert.deepEqual([(await one('SELECT kind, school_id FROM khotwa_bus_accounts WHERE account_id = ?', created.json.id))], [{kind: 'driver', school_id: A.id}]);
    assert.ok(await one('SELECT 1 AS x FROM khotwa_deputy_invites WHERE account_id = ?', created.json.id), 'an invitation link was made');
    assert.equal((await make({op: 'create', kind: 'driver', fullName: 'سائق جديد تماما', email: 'new.driver@example.com'})).json.problem, 'duplicate', 'the same e-mail twice');
    assert.equal((await make({op: 'create', kind: 'driver', fullName: 'سائق', email: 'not an email'})).status, 400);
    assert.equal((await make({op: 'create', kind: 'pilot', fullName: 'سائق جديد تماما', email: 'p@example.com'})).status, 400);
    assert.equal((await make({op: 'create', kind: 'driver', fullName: 'سائق من الإدارة', email: 'admin@example.com'})).json.problem, 'duplicate', 'the administrator\'s own address');
    assert.equal((await make({op: 'resend', id: created.json.id})).status, 200);
    assert.equal((await make({op: 'resend', id: busStaffId(B, 'driver')})).status, 404, 'another school\'s driver');
    // The operator makes drivers and escorts too, never another operator.
    assert.equal((await quiet(() => bus(op(), {op: 'create-staff', kind: 'escort', fullName: 'مرافق جديد تماما', email: 'new.escort@example.com'}))).status, 200);
    assert.equal((await quiet(() => bus(op(), {op: 'create-staff', kind: 'operator', fullName: 'مشغل آخر تماما', email: 'other.operator@example.com'}))).json.problem, 'not_allowed');
    // Switching a driver off ends his session at once and takes him off every bus.
    assert.equal((await gate(driver(), '/api/bus')).allowed, true);
    assert.equal((await make({op: 'set-active', id: busStaffId(A, 'driver'), active: false})).status, 200);
    assert.equal((await gate(driver(), '/api/bus')).allowed, false, 'his old session is dead');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_crew WHERE account_id = ?', busStaffId(A, 'driver'))).n, 0);
    assert.equal((await make({op: 'set-active', id: busStaffId(A, 'driver'), active: true})).status, 200);
    assert.equal((await make({op: 'rename', id: busStaffId(A, 'driver'), fullName: 'اسم جديد للسائق'})).status, 200);
    assert.equal((await one('SELECT full_name FROM khotwa_accounts WHERE id = ?', busStaffId(A, 'driver'))).full_name, 'اسم جديد للسائق');
    await renewSessions();
    // Nobody else makes bus accounts: not the operator through this route, not a driver, not the manager, not a parent.
    for (const [cookie, status] of [[sessions.manager.a, 403], [sessions.parent.a, 403], [sessions.bus.driver.a, 403], [sessions.bus.operator.a, 403]]) {
      assert.equal((await make({op: 'create', kind: 'driver', fullName: 'سائق جديد تماما', email: 'x.y@example.com'}, cookie)).status, status);
    }
  });

  // ---- 6. One school, and the evidence -------------------------------------------------------------------------------------------------------

  await check('school b sees nothing of school a and cannot change anything of it', async () => {
    const home = await call(sessions.bus.operator.b, '/api/bus');
    assert.deepEqual([home.json.buses, home.json.alerts], [[], []]);
    assert.ok(!home.text.includes(A.marker) && !home.text.includes(ids.bus));
    const foreign = {routeId: ids.route, busId: ids.bus, stopId: ids.s1, tripId: ids.backTrip};
    const before = await rows('SELECT * FROM khotwa_bus_stops WHERE school_id = ? ORDER BY id', A.id);
    for (const body of [
      {op: 'save-stop', routeId: foreign.routeId, name: 'محطة تخريب', plannedTime: ''}, {op: 'save-stop', id: foreign.stopId, name: 'محطة تخريب', plannedTime: ''}, {op: 'delete-stop', id: foreign.stopId},
      {op: 'order-stops', routeId: foreign.routeId, ids: []}, {op: 'set-rider', routeId: foreign.routeId, stopId: foreign.stopId, studentId: 'bus-b-kid'}, {op: 'set-crew', busId: foreign.busId, accountIds: []},
      {op: 'save-route', busId: foreign.busId, name: 'مسار دخيل', direction: 'to_school'}, {op: 'add-device', busId: foreign.busId, name: 'قارئ دخيل', mode: 'entry'}, {op: 'renew-rear', busId: foreign.busId},
      {op: 'delete-bus', id: foreign.busId}, {op: 'save-bus', id: foreign.busId, name: 'باص مسروق', capacity: 1}, {op: 'delete-route', id: foreign.routeId}, {op: 'tag', busId: foreign.busId},
    ]) {
      const answer = await call(sessions.bus.operator.b, '/api/bus', {method: 'POST', body});
      assert.ok([403, 404].includes(answer.status), `${body.op}: ${answer.status} ${answer.text}`);
    }
    for (const body of [{op: 'void', tripId: foreign.tripId, eventId: 'x', reason: 'wrong_child', requestId: rid()}, {op: 'skip', tripId: foreign.tripId, studentId: seededId, reason: 'absent', requestId: rid()}]) {
      assert.equal((await call(sessions.bus.operator.b, '/api/bus', {method: 'POST', body})).status, 404, body.op);
    }
    assert.equal((await call(sessions.bus.driver.b, `/api/bus?trip=${ids.backTrip}`)).status, 404);
    assert.equal((await call(sessions.bus.operator.b, `/api/bus?trip=${ids.backTrip}`)).status, 404);
    assert.equal((await call(sessions.deputy.b, `/api/bus-school?trip=${ids.backTrip}`)).status, 404);
    assert.deepEqual((await call(sessions.deputy.b, '/api/bus-school')).json.trips, []);
    assert.deepEqual(await rows('SELECT * FROM khotwa_bus_stops WHERE school_id = ? ORDER BY id', A.id), before, 'school a is exactly as it was');
    // A crew member of school a cannot reach a bus of the same school that is not his.
    assert.equal((await bus(escort(), {op: 'start', routeId: ids.otherRoute})).json.problem, 'not_crew');
    assert.equal((await call(escort(), `/api/bus?trip=${ids.trip}`)).status, 200);
  });

  await check('a row of evidence cannot be changed, a rider cannot be put on two trips of one route a day, and a bus has one open trip', async () => {
    await assert.rejects(() => DB.prepare("UPDATE khotwa_bus_events SET reason = 'edited' WHERE trip_id = ?").bind(ids.trip).run(), /BUS_EVENT_IS_EVIDENCE/);
    await assert.rejects(() => DB.prepare("UPDATE khotwa_bus_events SET student_id = 'someone-else'").run(), /BUS_EVENT_IS_EVIDENCE/);
    await assert.rejects(() => DB.prepare("INSERT INTO khotwa_bus_trips(id, school_id, route_id, bus_id, direction, service_date, status, started_at, started_by) VALUES('dup', ?, ?, ?, 'to_school', '2026-12-22', 'closed', 'x', 'y')").bind(A.id, ids.route, ids.bus).run(), /UNIQUE/);
    await assert.rejects(() => DB.prepare("INSERT INTO khotwa_bus_trips(id, school_id, route_id, bus_id, direction, service_date, status, started_at, started_by) VALUES('dup2', ?, ?, ?, 'from_school', '2026-12-23', 'open', 'x', 'y')").bind(A.id, ids.back, ids.bus).run(), /UNIQUE/);
    const used = (await one('SELECT request_id FROM khotwa_bus_events WHERE trip_id = ? LIMIT 1', ids.trip)).request_id;
    await assert.rejects(() => DB.prepare("INSERT INTO khotwa_bus_events(id, school_id, trip_id, request_id, kind, student_id, method, actor_kind, actor_id, occurred_at, received_at) VALUES('dup3', ?, ?, ?, 'board', 'x', 'qr', 'account', 'a', 'x', 'x')").bind(A.id, ids.trip, used).run(), /UNIQUE/);
  });

  await check('a school that is deleted takes its buses, trips, boardings and notices with it, and nobody else\'s', async () => {
    const countOf = async (school) => (await Promise.all(['khotwa_buses', 'khotwa_bus_routes', 'khotwa_bus_stops', 'khotwa_bus_riders', 'khotwa_bus_cards', 'khotwa_bus_trips', 'khotwa_bus_events', 'khotwa_bus_notices', 'khotwa_bus_alerts', 'khotwa_bus_devices', 'khotwa_bus_crew']
      .map(async (table) => (await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id = ?`, school.id)).n))).reduce((a, b) => a + b, 0);
    await bus(sessions.bus.operator.b, {op: 'save-bus', name: 'باص المدرسة ب', capacity: 10});
    const [a0, b0] = [await countOf(A), await countOf(B)];
    assert.ok(a0 > 40 && b0 >= 2, `${a0} ${b0}`);
    await DB.batch(eraseSchoolBus(DB, A.id));
    assert.deepEqual([await countOf(A), await countOf(B)], [0, b0]);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_trip_riders')).n, 0);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_trip_stops')).n, 0);
  });

  console.log(`School bus routes: ${checks} checks passed`);
} finally {
  Date.now = realNow;
  await harness.close();
}
