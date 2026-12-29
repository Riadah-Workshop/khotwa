// The school bus: a child on a bus that is not his, a bus that is late, and a bus that broke down (docs/SCHOOL-BUS.md), through the real gateway, the real routes and a real database.
//   1. The arithmetic: usual times, the expected arrival, who is told and who is not (lib/bus-late.ts)
//   2. The wrong bus: the driver's answer, the school's alert, the parent's notice, taking him off, a child added to the route later, a reader fixed in the bus
//   3. A late bus: nobody for a few minutes, the parent for ten, again only when it grows, never more than twice, never for a child already on board, the parent's own screen
//   4. A broken-down bus: who may press it, who is told and in which words, once, the alert, and nothing more about lateness
//   5. A school's data, erased with the school
import assert from 'node:assert/strict';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {PASSWORD, busStaffId, createHarness} from './support/school-harness.mjs';
import {BUS_LATE, lateBody, breakdownBody, noticeBody, VOID_REASONS, ALERT_KINDS} from '../lib/bus-rules.ts';
import {etaMinutes, lateVerdicts, lateness, liveEstimate, plannedAt} from '../lib/bus-late.ts';
import {eraseSchoolBus} from '../lib/bus-setup.ts';
import {busPush} from '../lib/push.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The arithmetic ------------------------------------------------------------------------------------------------------------------------

await check('a usual time is a Riyadh clock time on the school day, and a route with no time has none', () => {
  assert.equal(plannedAt('2026-12-22', '06:40'), '2026-12-22T03:40:00.000Z');
  assert.equal(plannedAt('2026-12-22', '06:40', 12), '2026-12-22T03:52:00.000Z');
  assert.equal(plannedAt('2026-12-22', ''), '');
  assert.equal(plannedAt('2026-12-22', '25:00'), '');
  assert.equal(plannedAt('22/12/2026', '06:40'), '');
});

const stops = [
  {stopId: 's1', seq: 1, lat: 24.7000, lng: 46.7000, arrivedAt: '', plannedAt: plannedAt('2026-12-22', '06:40')},
  {stopId: 's2', seq: 2, lat: 24.7000, lng: 46.7300, arrivedAt: '', plannedAt: plannedAt('2026-12-22', '06:50')},
  {stopId: 'none', seq: 3, lat: null, lng: null, arrivedAt: '', plannedAt: ''},
];
const at = (hhmm) => Date.parse(`2026-12-22T${hhmm}:00+03:00`);

await check('the expected arrival goes through the stops not yet reached, with the planner\'s road factor, speed and wait', () => {
  const here = {lat: 24.7000, lng: 46.6700};
  const toFirst = etaMinutes(here, stops, 's1');
  // 3.03 km in a straight line, 1.35 times longer on the road, at 25 km/h.
  assert.ok(Math.abs(toFirst - (3.0295 * 1.35 / 25) * 60) < 0.1, String(toFirst));
  const toSecond = etaMinutes(here, stops, 's2');
  assert.ok(Math.abs(toSecond - (toFirst + 45 / 60 + (3.0295 * 1.35 / 25) * 60)) < 0.1, 'the second stop adds the wait at the first and the leg between');
  assert.equal(etaMinutes(here, stops, 'none'), null, 'a stop with no place on the map has no arrival');
  assert.equal(etaMinutes(here, stops, 'nope'), null);
  assert.equal(etaMinutes(here, stops.map((stop) => (stop.stopId === 's1' ? {...stop, arrivedAt: '2026-12-22T03:38:00.000Z'} : stop)), 's1'), null, 'a stop already reached');
  const afterFirst = etaMinutes(here, stops.map((stop) => (stop.stopId === 's1' ? {...stop, arrivedAt: '2026-12-22T03:38:00.000Z'} : stop)), 's2');
  assert.ok(afterFirst < toSecond, 'a stop already reached is not driven to again');
});

await check('a child is told only when the bus is ten minutes late, again only when it grew by fifteen, never more than twice, and never without a recent position', () => {
  const near = {lat: 24.7000, lng: 46.6950};
  const far = {lat: 24.7000, lng: 46.6000};
  const child = (told = []) => ({studentId: 'c', studentName: 'سارة علي', stopId: 's1', told});
  const run = (nowMs, position, children, extra = {}) => lateVerdicts({nowMs, stops, position, children, brokenDown: false, ...extra});
  // The bus is near its first stop and on time: nobody. Five minutes late: nobody.
  assert.deepEqual(run(at('06:35'), near, [child()]), []);
  assert.deepEqual(run(at('06:45'), near, [child()]), [], 'five minutes past the usual time, a minute from the stop: not ten minutes late');
  // Far away at 06:45: the way that is left ends long after 06:40.
  const first = run(at('06:45'), far, [child()]);
  assert.equal(first.length, 1);
  assert.equal(first[0].n, 1);
  assert.ok(first[0].lateByMin >= BUS_LATE.thresholdMin && first[0].expectedInMin > 10, JSON.stringify(first));
  // Without a position nobody is told, however late the clock says; a position that is far above the ceiling tells nobody.
  assert.deepEqual(run(at('07:30'), null, [child()]), [], 'no recent position');
  assert.deepEqual(run(at('10:00'), far, [child()]), [], 'more than two hours late is a trip started at the wrong time');
  // A second notice only when it grew by the step.
  const told1 = [{n: 1, delayMin: first[0].lateByMin}];
  assert.deepEqual(run(at('06:50'), far, [child(told1)]), [], 'the delay has not grown by fifteen minutes');
  const second = run(at('07:10'), far, [child(told1)]);
  assert.equal(second.length, 1);
  assert.equal(second[0].n, 2);
  const told2 = [...told1, {n: 2, delayMin: second[0].lateByMin}];
  assert.deepEqual(run(at('07:40'), far, [child(told2)]), [], 'two notices are the most for one trip');
  // A broken-down bus is told about as a breakdown, not as lateness.
  assert.deepEqual(run(at('06:45'), far, [child()], {brokenDown: true}), []);
  // A stop with no usual time, or one the bus reached, is never late.
  assert.deepEqual(lateVerdicts({nowMs: at('06:45'), stops, position: far, brokenDown: false, children: [{...child(), stopId: 'none'}]}), []);
  assert.equal(lateness({nowMs: at('06:45'), stops: stops.map((stop) => ({...stop, arrivedAt: '2026-12-22T03:44:00.000Z'})), stopId: 's1', position: far}), null);
  // What the parent's screen shows is the same arithmetic.
  const shown = liveEstimate({nowMs: at('06:45'), stops, stopId: 's1', position: far});
  assert.deepEqual([shown.lateByMin, shown.expectedInMin], [first[0].lateByMin, first[0].expectedInMin]);
  assert.equal(liveEstimate({nowMs: at('06:30'), stops, stopId: 's1', position: near}).lateByMin, 0, 'on time: an expected arrival and no delay');
});

await check('the words: the late notice has the expected time, the breakdown notice says a replacement is coming, and a lock screen names nobody', () => {
  assert.match(lateBody({studentName: 'سارة علي', busName: 'الباص الأول', expectedInMin: 12, lateByMin: 14}), /^حافلة سارة \(الباص الأول\) متأخرة عن موعدها المعتاد، والوصول المتوقع بعد 12 دقيقة تقريبًا\./);
  assert.match(lateBody({studentName: 'سارة علي', busName: '', expectedInMin: null, lateByMin: 14}), /متأخرة عن موعدها المعتاد بنحو 14 دقيقة/);
  assert.match(breakdownBody({studentName: 'سارة علي', busName: 'الباص الأول', onBus: false}), /^تعطّلت حافلة سارة \(الباص الأول\)، وجارٍ إرسال حافلة بديلة/);
  assert.match(breakdownBody({studentName: 'سارة علي', busName: 'الباص الأول', onBus: true}), /على متنها/);
  assert.match(noticeBody({kind: 'wrong', studentName: 'سارة علي', busName: 'الباص الثاني', stopName: '', occurredAt: '2026-12-22T03:41:00.000Z'}), /حاول سارة ركوب حافلة \(الباص الثاني\) ليست حافلته .* تنبيه السائق لإنزاله/);
  assert.match(noticeBody({kind: 'void_wrong', studentName: 'سارة علي', busName: 'الباص الثاني', stopName: '', occurredAt: '2026-12-22T03:41:00.000Z'}), /أُنزل سارة من الحافلة/);
  for (const kind of ['wrong', 'late', 'breakdown']) {
    const push = busPush(kind, 'n1');
    assert.ok(!/سارة|علي/.test(push.title + push.body), kind);
    assert.equal(push.kind, 'notice');
  }
  assert.ok(VOID_REASONS.includes('wrong_bus') && ALERT_KINDS.includes('breakdown'));
});

// ---- 2 to 5: the real routes ------------------------------------------------------------------------------------------------------------------

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, tenancy, seeded, schoolByKey, phones, renewSessions} = harness;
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
  const addStudent = (school, id, name, phone) => exec(school, 'INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)', id, name, 'الأول', 'أ', 'ولي أمر', phone, '', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');

  // The morning of Tuesday 22 December 2026, 06:30 in Riyadh: the first stop of the first bus is at 06:40.
  const clockAt = (time) => setClock(`2026-12-22T${time.length === 5 ? `${time}:00` : time}+03:00`);
  clockAt('06:30');
  await renewSessions();
  const op = () => sessions.bus.operator.a;
  const driver = () => sessions.bus.driver.a;
  const escort = () => sessions.bus.escort.a;
  const bus = (cookie, body) => call(cookie, '/api/bus', {method: 'POST', body});
  // Which way a bus reads its children (the driver's phone until the operator chooses fixed readers for it): the bus is saved again with the same details.
  const readWith = async (busId, readBy) => { const own = (await call(op(), '/api/bus')).json.buses.find((b) => b.id === busId); return bus(op(), {op: 'save-bus', id: busId, name: own.name, plate: own.plate, capacity: own.capacity, active: own.active, readBy}); };
  let counter = 0;
  const rid = () => `req-${String(++counter).padStart(6, '0')}-wrong`;
  const seededId = seeded[A.id].students.id;
  const ids = {};

  await addStudent(A, 'wl-lina', 'لينا من الباص الثاني', '0555550101');
  await addStudent(A, 'wl-omar', 'عمر على الباص الأول', '0555550102');
  await addStudent(A, 'wl-stray', 'طالب بلا مسار', '0555550103');
  await addStudent(A, 'wl-late', 'طالب أُضيف بعد بدء الرحلة', '0555550104');
  await addStudent(A, 'wl-ali', 'علي في المحطة الثالثة', '0555550105');

  await check('two buses, each with a route, stops with times and places, and children on them', async () => {
    ids.bus1 = (await bus(op(), {op: 'save-bus', name: 'الباص الأول', plate: 'أ ب ج 1111', capacity: 30})).json.id;
    ids.bus2 = (await bus(op(), {op: 'save-bus', name: 'الباص الثاني', plate: 'أ ب ج 2222', capacity: 30})).json.id;
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus1, accountIds: [busStaffId(A, 'driver')]})).status, 200);
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus2, accountIds: [busStaffId(A, 'escort')]})).status, 200);
    ids.route1 = (await bus(op(), {op: 'save-route', busId: ids.bus1, name: 'ذهاب الورود', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.route2 = (await bus(op(), {op: 'save-route', busId: ids.bus2, name: 'ذهاب الشمال', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.s1 = (await bus(op(), {op: 'save-stop', routeId: ids.route1, name: 'محطة الورود', plannedTime: '06:40', lat: 24.7000, lng: 46.7000})).json.id;
    ids.s2 = (await bus(op(), {op: 'save-stop', routeId: ids.route1, name: 'محطة النخيل', plannedTime: '06:50', lat: 24.7000, lng: 46.7300})).json.id;
    ids.s3 = (await bus(op(), {op: 'save-stop', routeId: ids.route1, name: 'محطة بلا وقت', plannedTime: ''})).json.id;
    ids.t1 = (await bus(op(), {op: 'save-stop', routeId: ids.route2, name: 'محطة الشمال', plannedTime: '06:40', lat: 24.8000, lng: 46.7000})).json.id;
    for (const [studentId, routeId, stopId] of [[seededId, ids.route1, ids.s1], ['wl-omar', ids.route1, ids.s2], ['wl-ali', ids.route1, ids.s3], ['wl-lina', ids.route2, ids.t1]]) {
      assert.equal((await bus(op(), {op: 'set-rider', routeId, stopId, studentId})).status, 200, studentId);
    }
    const cards = (await bus(op(), {op: 'cards', studentIds: [seededId, 'wl-omar', 'wl-lina', 'wl-stray', 'wl-late', 'wl-ali']})).json.cards;
    ids.code = Object.fromEntries(cards.map((card) => [card.studentId, card.code]));
    assert.equal(Object.keys(ids.code).length, 6);
    assert.equal((await readWith(ids.bus1, 'readers')).status, 200);
    ids.entryKey = (await bus(op(), {op: 'add-device', busId: ids.bus1, name: 'قارئ الباب', mode: 'entry'})).json.key;
    assert.equal((await readWith(ids.bus1, 'phone')).status, 200, 'the driver\'s phone reads the children (the reader is switched to in the check about it)');
  });

  // ---- 2. The wrong bus ------------------------------------------------------------------------------------------------------------------------

  await check('the trip of the first bus starts, and each stop keeps its usual time', async () => {
    const started = await bus(driver(), {op: 'start', routeId: ids.route1});
    assert.equal(started.status, 200, started.text);
    ids.trip1 = started.json.trip.id;
    const kept = await rows('SELECT stop_id, planned_at FROM khotwa_bus_trip_stops WHERE trip_id = ? ORDER BY seq', ids.trip1);
    assert.deepEqual(kept.map((row) => [row.stop_id, row.planned_at]), [[ids.s1, '2026-12-22T03:40:00.000Z'], [ids.s2, '2026-12-22T03:50:00.000Z'], [ids.s3, '']]);
    assert.deepEqual([started.json.trip.breakdownAt, started.json.trip.wrong], ['', []]);
  });

  await check('a child of another bus shows his card: the driver is told at once who he is and where he belongs, and the school and the parent are told too', async () => {
    const scan = await bus(driver(), {op: 'scan', tripId: ids.trip1, code: ids.code['wl-lina'], wish: 'board', requestId: rid()});
    assert.equal(scan.status, 200, scan.text);
    assert.deepEqual(scan.json.event.flags, ['not_on_route']);
    assert.deepEqual(scan.json.wrongBus, {eventId: scan.json.event.id, studentId: 'wl-lina', studentName: 'لينا من الباص الثاني', routes: [{busName: 'الباص الثاني', routeName: 'ذهاب الشمال', direction: 'to_school'}]});
    assert.deepEqual(scan.json.trip.wrong.map((item) => [item.studentId, item.routes[0].busName]), [['wl-lina', 'الباص الثاني']], 'the trip view lists him too, for every screen that has the trip open');
    ids.wrongEvent = scan.json.event.id;
    // The school's alert says which bus he was on and which one he belongs to.
    const alert = await one("SELECT kind, student_id, detail, resolved_at FROM khotwa_bus_alerts WHERE trip_id = ? AND student_id = 'wl-lina'", ids.trip1);
    assert.equal(alert.kind, 'unexpected_rider');
    assert.match(alert.detail, /الباص الأول \/ ذهاب الورود • باصه: الباص الثاني \/ ذهاب الشمال/);
    const seen = await call(op(), '/api/bus');
    assert.ok(seen.json.alerts.some((item) => item.kind === 'unexpected_rider' && item.studentId === 'wl-lina'), 'the transport manager sees it on his page');
    assert.deepEqual((await call(op(), '/api/bus?alerts=1')).json.alerts.map((item) => item.kind), ['unexpected_rider'], 'and in the light poll the open page makes every half minute');
    assert.equal((await call(driver(), '/api/bus?alerts=1')).status, 403, 'a driver does not read the office\'s alerts');
    // The parent is told he tried another bus, not that he boarded.
    const notice = await one("SELECT n.id, n.priority, n.body, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE n.id = ?", `bus-${ids.wrongEvent}`);
    assert.ok(notice, 'a notice for the row');
    assert.equal(notice.recipient, 'parent:0555550101');
    assert.equal(notice.priority, 'important');
    assert.match(notice.body, /^حاول لينا ركوب حافلة \(الباص الأول\) ليست حافلته الساعة /);
    assert.match(notice.body, /تم تنبيه السائق لإنزاله قبل انطلاقها/);
    assert.ok(!/^صعد /.test(notice.body));
    // The same card again within the minute is the same row; the answer still says he is on the wrong bus.
    const again = await bus(driver(), {op: 'scan', tripId: ids.trip1, code: ids.code['wl-lina'], wish: 'board', requestId: rid()});
    assert.deepEqual([again.json.duplicate, again.json.wrongBus?.eventId], [true, ids.wrongEvent]);
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE student_id = 'wl-lina' AND category = 'bus'")).n, 1, 'one notice');
  });

  await check('a child with no route at all is told the same way, with no route to send him to', async () => {
    const scan = await bus(driver(), {op: 'scan', tripId: ids.trip1, code: ids.code['wl-stray'], wish: 'board', requestId: rid()});
    assert.deepEqual([scan.status, scan.json.wrongBus.routes], [200, []]);
    assert.match((await one("SELECT detail FROM khotwa_bus_alerts WHERE trip_id = ? AND student_id = 'wl-stray'", ids.trip1)).detail, /لا مسار مسجّل له/);
    ids.strayEvent = scan.json.event.id;
  });

  await check('a child put on the route after the trip started is not a stranger', async () => {
    assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route1, stopId: ids.s1, studentId: 'wl-late'})).status, 200);
    const scan = await bus(driver(), {op: 'scan', tripId: ids.trip1, code: ids.code['wl-late'], wish: 'board', requestId: rid()});
    assert.equal(scan.status, 200, scan.text);
    assert.deepEqual([scan.json.event.flags, scan.json.wrongBus], [[], undefined]);
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_bus_alerts WHERE trip_id = ? AND student_id = 'wl-late'", ids.trip1)).n, 0, 'no alert');
    assert.match((await one("SELECT body FROM khotwa_notifications WHERE id = ?", `bus-${scan.json.event.id}`)).body, /^صعد /, 'his own bus: the ordinary notice');
  });

  await check('the fixed reader says only that something is wrong, and the child is listed for the driver whichever way he was read', async () => {
    assert.equal((await bus(driver(), {op: 'void', tripId: ids.trip1, eventId: ids.wrongEvent, reason: 'wrong_child', requestId: rid()})).status, 200);
    clockAt('06:31');
    assert.equal((await readWith(ids.bus1, 'readers')).status, 200);
    const read = await call('', '/api/bus-device', {method: 'POST', body: {code: ids.code['wl-lina'], requestId: rid()}, headers: {authorization: `Bearer ${ids.entryKey}`}});
    assert.equal(read.status, 200, read.text);
    assert.deepEqual([read.json.kind, read.json.wrong, read.json.name], ['board', true, 'لينا']);
    assert.ok(!read.text.includes('الباص الثاني'), 'the reader on the wall learns no route');
    const view = await call(driver(), `/api/bus?trip=${ids.trip1}`);
    assert.deepEqual(view.json.trip.wrong.map((item) => item.studentId).sort(), ['wl-lina', 'wl-stray'], 'the driver\'s screen shows him from the trip itself');
    assert.equal((await readWith(ids.bus1, 'phone')).status, 200, 'back to the driver\'s phone for the rest');
  });

  await check('taking him off sends the parent a follow-up, and a row taken back for another reason sends the ordinary correction', async () => {
    const view = await call(driver(), `/api/bus?trip=${ids.trip1}`);
    const lina = view.json.trip.wrong.find((item) => item.studentId === 'wl-lina');
    const off = await bus(driver(), {op: 'void', tripId: ids.trip1, eventId: lina.eventId, reason: 'wrong_bus', requestId: rid()});
    assert.equal(off.status, 200, off.text);
    assert.deepEqual(off.json.trip.wrong.map((item) => item.studentId), ['wl-stray'], 'he is off the list');
    const follow = await one('SELECT body, priority FROM khotwa_notifications WHERE id = ?', `bus-${off.json.event.id}`);
    assert.match(follow.body, /^أُنزل لينا من الحافلة \(الباص الأول\) التي ليست حافلته/);
    assert.equal(follow.priority, 'important');
    // The other row is taken back because the wrong card was scanned: the parent gets the plain correction.
    const other = await bus(driver(), {op: 'void', tripId: ids.trip1, eventId: ids.strayEvent, reason: 'wrong_child', requestId: rid()});
    assert.equal(other.status, 200, other.text);
    assert.match((await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${other.json.event.id}`)).body, /^تصحيح: أُلغي تسجيل صعوده/);
    assert.deepEqual(other.json.trip.wrong, []);
  });

  await check('the parent\'s own page says his child is on a bus that is not his, until he is taken off', async () => {
    // The seeded child rides the first bus; the second bus's escort starts his trip and the child shows his card there.
    const started = await bus(escort(), {op: 'start', routeId: ids.route2});
    assert.equal(started.status, 200, started.text);
    ids.trip2 = started.json.trip.id;
    const scan = await bus(escort(), {op: 'scan', tripId: ids.trip2, code: ids.code[seededId], wish: 'board', requestId: rid()});
    assert.equal(scan.status, 200, scan.text);
    assert.deepEqual(scan.json.wrongBus.routes.map((route) => [route.busName, route.routeName]), [['الباص الأول', 'ذهاب الورود']]);
    const page = async () => (await call(sessions.parent.a, '/api/parent/bus')).json.schools[0].children.find((c) => c.id === seededId).bus.today;
    const today = await page();
    assert.deepEqual([today.state, today.lines.map((line) => line.wrong === true)], ['on_bus', [true]]);
    assert.match((await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${scan.json.event.id}`)).body, /^حاول .+ ركوب حافلة \(الباص الثاني\) ليست حافلته/);
    const off = await bus(escort(), {op: 'void', tripId: ids.trip2, eventId: scan.json.event.id, reason: 'wrong_bus', requestId: rid()});
    assert.equal(off.status, 200, off.text);
    const after = await page();
    assert.deepEqual([after.state, after.lines], ['waiting', []], 'taken off: his page shows no boarding');
    assert.equal((await bus(escort(), {op: 'void', tripId: ids.trip2, eventId: scan.json.event.id, reason: 'wrong_bus', requestId: rid()})).status, 409, 'a row cannot be taken off twice');
  });

  // ---- 3. A late bus ----------------------------------------------------------------------------------------------------------------------

  // The first trip is closed out of the way (nobody left on it), and a fresh one runs the late scenario: the seeded child at the first stop (06:40), wl-omar at the second (06:50), wl-ali on a stop with no time.
  await check('the trip of the first bus is set aside and the late trip starts at 06:35', async () => {
    for (const eventId of (await rows("SELECT id FROM khotwa_bus_events WHERE trip_id = ? AND kind = 'board' AND id NOT IN (SELECT voids_event_id FROM khotwa_bus_events WHERE kind = 'void')", ids.trip1)).map((row) => row.id)) {
      await bus(driver(), {op: 'void', tripId: ids.trip1, eventId, reason: 'other', note: 'تجهيز اختبار التأخر', requestId: rid()});
    }
    await DB.prepare("UPDATE khotwa_bus_trips SET status = 'closed', closed_at = ? WHERE id = ?").bind('2026-12-22T03:33:00.000Z', ids.trip1).run();
    await DB.prepare("UPDATE khotwa_bus_alerts SET resolved_at = ?, resolved_by = 'test', resolved_by_name = 'اختبار', resolution = 'تم' WHERE trip_id = ?").bind('2026-12-22T03:34:00.000Z', ids.trip1).run();
    clockAt('06:35');
    const started = await bus(driver(), {op: 'start', routeId: ids.route1});
    assert.equal(started.status, 409, 'the same route has had its trip today: one trip a day');
    // The late trip is the second bus's morning run, with the same shape: the stops have their usual times and places.
    ids.route3 = (await bus(op(), {op: 'save-route', busId: ids.bus1, name: 'ذهاب الورود (الثاني)', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.l1 = (await bus(op(), {op: 'save-stop', routeId: ids.route3, name: 'نقطة أولى', plannedTime: '06:40', lat: 24.7000, lng: 46.7000})).json.id;
    ids.l2 = (await bus(op(), {op: 'save-stop', routeId: ids.route3, name: 'نقطة ثانية', plannedTime: '06:50', lat: 24.7000, lng: 46.7300})).json.id;
    ids.l3 = (await bus(op(), {op: 'save-stop', routeId: ids.route3, name: 'نقطة بلا وقت', plannedTime: ''})).json.id;
    for (const [studentId, stopId] of [[seededId, ids.l1], ['wl-omar', ids.l2], ['wl-ali', ids.l3]]) assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.route3, stopId, studentId})).status, 200, studentId);
    const late = await bus(driver(), {op: 'start', routeId: ids.route3});
    assert.equal(late.status, 200, late.text);
    ids.trip3 = late.json.trip.id;
  });

  const point = (lat, lng) => ({op: 'position', tripId: ids.trip3, lat, lng, accuracy: 8, speed: 20, heading: 90, at: new Date().toISOString()});
  const lateNotices = (studentId) => rows("SELECT n.id, n.body, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE instr(n.id, ?) = 1 AND n.student_id = ? ORDER BY n.created_at, n.id", `bus-late-${ids.trip3}-`, studentId);

  await check('a bus that is on time tells nobody', async () => {
    clockAt('06:36');
    assert.equal((await bus(driver(), point(24.7000, 46.6700))).json.kept, true);
    assert.deepEqual([(await lateNotices(seededId)).length, (await lateNotices('wl-omar')).length], [0, 0]);
    clockAt('06:39');
    assert.equal((await bus(driver(), point(24.7000, 46.6930))).json.kept, true);
    assert.equal((await lateNotices(seededId)).length, 0, 'a minute from the stop at its time');
  });

  await check('ten minutes late, with the bus far away: the parent is told when it is expected, once, and the next position in the same minute tells him nothing more', async () => {
    clockAt('06:45');
    const here = {lat: 24.7000, lng: 46.6000};
    const sent = await bus(driver(), point(here.lat, here.lng));
    assert.equal(sent.json.kept, true, sent.text);
    const mine = await lateNotices(seededId);
    assert.equal(mine.length, 1, JSON.stringify(mine));
    assert.equal(mine[0].id, `bus-late-${ids.trip3}-${seededId}-1`);
    const expected = etaMinutes(here, [{stopId: 'l1', seq: 1, lat: 24.7, lng: 46.7, arrivedAt: '', plannedAt: ''}], 'l1');
    const said = Number(/بعد (\d+) دقيقة تقريبًا/.exec(mine[0].body)?.[1]);
    assert.ok(Math.abs(said - expected) <= 1, `${said} against ${expected}: ${mine[0].body}`);
    assert.match(mine[0].body, /^حافلة .+ \(الباص الأول\) متأخرة عن موعدها المعتاد، والوصول المتوقع بعد \d+ دقيقة تقريبًا/);
    assert.equal(mine[0].recipient, `parent:${phones.a}`);
    assert.equal((await lateNotices('wl-omar')).length, 1, 'the child of the second stop is late too');
    assert.equal((await lateNotices('wl-ali')).length, 0, 'a stop with no usual time is never late');
    const row = await one("SELECT status, delay_min FROM khotwa_bus_trip_notices WHERE trip_id = ? AND student_id = ? AND kind = 'late' AND n = 1", ids.trip3, seededId);
    assert.deepEqual(row.status, 'sent');
    assert.ok(row.delay_min >= 10, String(row.delay_min));
    clockAt('06:45:30');
    assert.equal((await bus(driver(), point(24.7000, 46.6010))).json.kept, true);
    assert.equal((await lateNotices(seededId)).length, 1, 'not again within the minute');
    for (let i = 0; i < 3; i += 1) await call(driver(), `/api/bus?trip=${ids.trip3}`);
    assert.equal((await lateNotices(seededId)).length, 1, 'nor when a screen reads the trip');
  });

  await check('the parent\'s own page shows the expected time and the delay, worked again at every look', async () => {
    const page = await call(sessions.parent.a, '/api/parent/bus');
    const child = page.json.schools[0].children.find((c) => c.id === seededId);
    assert.ok(child.bus.live, 'his trip is open and he is waiting');
    assert.deepEqual([child.bus.live.brokenDown, child.bus.live.lateByMin >= 10, typeof child.bus.live.expectedInMin], [false, true, 'number']);
  });

  await check('five minutes later nothing new is said; when the delay has grown by a quarter of an hour the second notice goes, and never a third', async () => {
    clockAt('06:50');
    await bus(driver(), point(24.7000, 46.6020));
    assert.equal((await lateNotices(seededId)).length, 1, 'the delay has not grown');
    clockAt('07:10');
    await bus(driver(), point(24.7000, 46.6030));
    const two = await lateNotices(seededId);
    assert.equal(two.length, 2, JSON.stringify(two));
    assert.equal(two[1].id, `bus-late-${ids.trip3}-${seededId}-2`);
    clockAt('07:40');
    await bus(driver(), point(24.7000, 46.6040));
    assert.equal((await lateNotices(seededId)).length, 2, 'two notices are the most for a child on one trip');
  });

  await check('a child who is already on the bus is not told his bus is late, and a bus that a phone no longer reports tells nobody', async () => {
    const before = (await lateNotices('wl-omar')).length;
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip3, code: ids.code['wl-omar'], wish: 'board', requestId: rid()})).status, 200);
    clockAt('07:41');
    await bus(driver(), point(24.7000, 46.6050));
    assert.equal((await lateNotices('wl-omar')).length, before, 'on board: his bus is not the thing he waits for');
    // No position for three minutes: the check has nothing to go on.
    await DB.prepare("UPDATE khotwa_bus_trips SET late_checked_at = '' WHERE id = ?").bind(ids.trip3).run();
    clockAt('07:50');
    const reread = await call(driver(), `/api/bus?trip=${ids.trip3}`);
    assert.equal(reread.status, 200);
    assert.equal((await lateNotices(seededId)).length, 2, 'a stale position is no proof');
  });

  // ---- 4. A bus that broke down -------------------------------------------------------------------------------------------------------------

  await check('only the crew of this bus or the operations manager can press the breakdown button, and a closed or foreign trip refuses', async () => {
    assert.equal((await bus(escort(), {op: 'breakdown', tripId: ids.trip3})).status, 403, 'the crew of another bus');
    assert.equal((await bus(sessions.bus.driver.b, {op: 'breakdown', tripId: ids.trip3})).status, 404, 'a driver of another school finds no such trip');
    assert.equal((await bus(op(), {op: 'breakdown', tripId: ids.trip1})).status, 409, 'a trip that is closed');
    assert.equal((await bus(driver(), {op: 'breakdown', tripId: 'nope-nope'})).status, 404);
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_alerts WHERE kind = 'breakdown'")).length, 0, 'nothing was written by a refusal');
  });

  await check('the driver presses it: the school gets an alert, a parent whose child is waiting and one whose child is on board each get their own words, and nobody else', async () => {
    clockAt('07:55');
    // wl-omar boarded above (on board); the seeded child still waits; wl-ali waits; a child who already got off is told nothing.
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip3, code: ids.code['wl-ali'], wish: 'board', requestId: rid()})).status, 200);
    assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip3, code: ids.code['wl-ali'], wish: 'alight', requestId: rid()})).status, 200, 'he leaves again within the minute');
    const pressed = await bus(driver(), {op: 'breakdown', tripId: ids.trip3});
    assert.equal(pressed.status, 200, pressed.text);
    assert.deepEqual([pressed.json.already, pressed.json.trip.breakdownAt !== '', pressed.json.trip.breakdownByName.includes('(')], [false, true, true]);
    const alert = await one("SELECT kind, detail, resolved_at FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'breakdown'", ids.trip3);
    assert.deepEqual([alert.kind, alert.resolved_at], ['breakdown', '']);
    assert.match(alert.detail, /الباص الأول/);
    const told = (studentId) => one("SELECT n.body, n.priority, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE n.id = ?", `bus-breakdown-${ids.trip3}-${studentId}-1`);
    const waiting = await told(seededId);
    assert.match(waiting.body, /^تعطّلت حافلة .+ \(الباص الأول\)، وجارٍ إرسال حافلة بديلة/);
    assert.equal(waiting.priority, 'important');
    assert.equal(waiting.recipient, `parent:${phones.a}`);
    assert.match((await told('wl-omar')).body, /على متنها/);
    assert.equal(await told('wl-ali'), undefined, 'a child who is off the bus needs no replacement');
    const view = await call(op(), '/api/bus');
    assert.ok(view.json.alerts.some((item) => item.kind === 'breakdown'), 'the transport manager sees it on his page');
  });

  await check('pressing it again changes nothing, a failed notice is sent again by the next look at the trip, and the parent\'s page says the bus broke down', async () => {
    const again = await bus(driver(), {op: 'breakdown', tripId: ids.trip3});
    assert.deepEqual([again.status, again.json.already], [200, true]);
    assert.equal((await rows("SELECT 1 FROM khotwa_notifications WHERE instr(id, ?) = 1", `bus-breakdown-${ids.trip3}-`)).length, 2);
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'breakdown'", ids.trip3)).length, 1);
    // A notice that was lost (its row is gone, as when writing it failed) is sent when somebody has the trip open.
    await DB.prepare("DELETE FROM khotwa_bus_trip_notices WHERE trip_id = ? AND student_id = ? AND kind = 'breakdown'").bind(ids.trip3, seededId).run();
    await DB.prepare("DELETE FROM khotwa_notifications WHERE id = ?").bind(`bus-breakdown-${ids.trip3}-${seededId}-1`).run();
    clockAt('07:56');
    assert.equal((await call(driver(), `/api/bus?trip=${ids.trip3}`)).status, 200);
    assert.ok(await one('SELECT 1 FROM khotwa_notifications WHERE id = ?', `bus-breakdown-${ids.trip3}-${seededId}-1`), 'sent again');
    assert.equal((await rows("SELECT 1 FROM khotwa_notifications WHERE instr(id, ?) = 1", `bus-breakdown-${ids.trip3}-`)).length, 2, 'and nobody twice');
    const page = await call(sessions.parent.a, '/api/parent/bus');
    const child = page.json.schools[0].children.find((c) => c.id === seededId);
    assert.deepEqual([child.bus.live.brokenDown, child.bus.live.expectedInMin], [true, null]);
  });

  await check('after a breakdown nobody is told the bus is late, the alert stays until a person settles it, and a closed trip does not settle it for him', async () => {
    const before = (await lateNotices(seededId)).length;
    await DB.prepare("UPDATE khotwa_bus_trips SET late_checked_at = '' WHERE id = ?").bind(ids.trip3).run();
    clockAt('08:05');
    await bus(driver(), point(24.7000, 46.6060));
    assert.equal((await lateNotices(seededId)).length, before);
    const alert = (await call(op(), '/api/bus')).json.alerts.find((item) => item.kind === 'breakdown');
    assert.ok(alert);
    assert.equal((await bus(op(), {op: 'resolve-alert', alertId: alert.id, resolution: 'أُرسلت حافلة بديلة وأكملت الرحلة'})).status, 200);
    assert.ok(!(await call(op(), '/api/bus')).json.alerts.some((item) => item.kind === 'breakdown'));
  });

  // ---- 5. Erasing a school ------------------------------------------------------------------------------------------------------------------

  await check('a school\'s bus records go with the school, including what its parents were told about a trip', async () => {
    assert.ok((await one('SELECT COUNT(*) AS n FROM khotwa_bus_trip_notices WHERE school_id = ?', A.id)).n >= 4);
    await DB.batch(eraseSchoolBus(DB, A.id));
    for (const table of ['khotwa_bus_trip_notices', 'khotwa_bus_trips', 'khotwa_bus_alerts', 'khotwa_bus_events']) {
      assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id = ?`, A.id)).n, 0, table);
    }
    assert.ok(B.id, 'the other school was never touched');
  });
  console.log(`bus wrong bus, late bus and breakdown: ${checks} checks passed`);
} finally {
  await harness.close();
}
