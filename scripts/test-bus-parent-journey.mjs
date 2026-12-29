// The school bus, the parent's journey (docs/SCHOOL-BUS.md «The parent's journey»): the bus reaches the neighbourhood, the bus is about thirty seconds away, the card was read, and the
// system checks where the bus was when the child got off. Through the real gateway, the real routes and a real database.
//   1. The arithmetic and the words (lib/bus-near.ts, lib/bus-rules.ts, lib/push.ts)
//   2. The morning: the neighbourhood, thirty seconds, boarding by card or by hand, the parent's own page, getting off at the school (confirmed, far, in between, unverified)
//   3. A notice that failed is sent again with the same words
//   4. The afternoon: the neighbourhood, thirty seconds, getting off at his own stop, and nothing once the bus broke down
//   5. A school's data, erased with the school
import assert from 'node:assert/strict';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {ALERT_KINDS, ALERT_LABELS, BUS_NEAR, doorBody, nearBody, noticeBody} from '../lib/bus-rules.ts';
import {etaSeconds, headingTo, nearOf, nearVerdicts, placeFlag, speedForEta} from '../lib/bus-near.ts';
import {alightPlace} from '../lib/bus-near-read.ts';
import {sweepNotices} from '../lib/bus-notify.ts';
import {eraseSchoolBus} from '../lib/bus-setup.ts';
import {busPush} from '../lib/push.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The arithmetic and the words ---------------------------------------------------------------------------------------------------------

// One degree of longitude at this latitude is about 101.2 km, so 0.0095 is about 960 m and 0.0009 about 91 m.
const stops = [
  {stopId: 's1', seq: 1, lat: 24.7, lng: 46.7000, arrivedAt: '', plannedAt: ''},
  {stopId: 's2', seq: 2, lat: 24.7, lng: 46.7300, arrivedAt: '', plannedAt: ''},
  {stopId: 's3', seq: 3, lat: 24.7, lng: 46.7600, arrivedAt: '', plannedAt: ''},
  {stopId: 'none', seq: 4, lat: null, lng: null, arrivedAt: '', plannedAt: ''},
];
const kid = (studentId, stopId, seen = []) => ({studentId, studentName: `${studentId} علي`, stopId, seen});

await check('the speed is held between the floor and the ceiling, and the time is the straight line made longer by the road factor', () => {
  assert.equal(speedForEta(null), 25);
  assert.equal(speedForEta(NaN), 25);
  assert.equal(speedForEta(2), BUS_NEAR.minKmh);
  assert.equal(speedForEta(90), BUS_NEAR.maxKmh);
  assert.equal(speedForEta(30), 30);
  // 100 m in a straight line is 135 m on the road, at 20 km/h (5.56 m/s): about 24 seconds.
  assert.ok(Math.abs(etaSeconds(100, 20) - 24.3) < 0.2, String(etaSeconds(100, 20)));
  assert.ok(etaSeconds(100, 1) > etaSeconds(100, 20), 'a bus in a queue is held at the floor and not told it will never arrive');
});

await check('only the next stops with a child to tell, and with a place on the map, count', () => {
  const children = [kid('a', 's1'), kid('b', 's2'), kid('c', 's3'), kid('d', 'none')];
  assert.deepEqual(headingTo(stops, children).map((stop) => stop.stopId), ['s1', 's2'], 'two stops, a stop with no place is left out');
  assert.deepEqual(headingTo(stops, [kid('c', 's3')]).map((stop) => stop.stopId), ['s3'], 'a stop nobody waits at is not counted: the next one with a child is first');
  assert.deepEqual(headingTo(stops.map((stop) => (stop.stopId === 's1' ? {...stop, arrivedAt: '2026-12-22T03:40:00.000Z'} : stop)), children).map((stop) => stop.stopId), ['s2', 's3'], 'a stop already reached is not driven to again');
});

await check('the neighbourhood is a kilometre from the stop, thirty seconds is the first stop only, and a stop far on is not announced', () => {
  const at = (dLng) => ({lat: 24.7, lng: 46.7000 - dLng});
  const children = [kid('a', 's1'), kid('b', 's2'), kid('c', 's3')];
  const near = (position, studentId, speedKmh = 20) => nearOf({position, speedKmh, stops, children, stopId: stops.find((stop) => children.find((child) => child.studentId === studentId).stopId === stop.stopId).stopId});
  assert.equal(near(at(0.0150), 'a').state, 'none', '1.5 km');
  assert.equal(near(at(0.0095), 'a').state, 'neighbourhood', 'about 960 m');
  assert.equal(near(at(0.0050), 'a').state, 'neighbourhood', '500 m at 20 km/h is a minute and a half');
  assert.equal(near(at(0.0009), 'a').state, 'door', 'about 91 m is 22 seconds at 20 km/h');
  assert.equal(near(at(0.0009), 'a', 5).state, 'door', 'a speed under the floor counts as the floor: 91 m at 15 km/h is 29 seconds on the road');
  assert.equal(near(at(0.0012), 'a', 5).state, 'neighbourhood', '121 m at the floor is 39 seconds: not yet');
  assert.equal(near(at(0.0030), 'a', 90).state, 'door', 'a fast bus is held at the ceiling: 300 m at 50 km/h is 29 seconds on the road');
  assert.equal(near(at(0.0040), 'a', 90).state, 'neighbourhood', '400 m at 50 km/h is 39 seconds');
  // The second stop is near only while it is one of the next two; the third is never near while those two wait.
  assert.equal(near({lat: 24.7, lng: 46.7300 - 0.0095}, 'b').state, 'neighbourhood');
  assert.equal(near({lat: 24.7, lng: 46.7300 - 0.0009}, 'b').state, 'neighbourhood', 'a bus 91 m from the second stop is not at its door while the first has not been reached');
  assert.equal(near({lat: 24.7, lng: 46.7600 - 0.0095}, 'c'), null, 'a stop that is third in line is not announced');
  assert.equal(nearOf({position: at(0.0009), speedKmh: 20, stops, children, stopId: 'zzz-missing'}), null, 'a stop that is not one of the next');
});

await check('who is told: once each, the door first skips the neighbourhood, and nobody after the door', () => {
  const run = (position, children, speedKmh = 20) => nearVerdicts({position, speedKmh, stops, children});
  const far = {lat: 24.7, lng: 46.6000};
  const kmOut = {lat: 24.7, lng: 46.7000 - 0.0095};
  const door = {lat: 24.7, lng: 46.7000 - 0.0009};
  assert.deepEqual(run(far, [kid('a', 's1')]), []);
  const first = run(kmOut, [kid('a', 's1'), kid('b', 's2')]);
  assert.deepEqual(first.map((v) => [v.studentId, v.kind, v.skip]), [['a', 'near', false]], 'the second stop is 3.9 km away');
  assert.deepEqual(run(kmOut, [kid('a', 's1', ['near'])]), [], 'told once');
  assert.deepEqual(run(door, [kid('a', 's1', ['near'])]).map((v) => [v.kind, v.skip]), [['door', false]]);
  assert.deepEqual(run(door, [kid('a', 's1')]).map((v) => [v.kind, v.skip]), [['near', true], ['door', false]], 'never told about the neighbourhood as the bus is leaving the street');
  assert.deepEqual(run(door, [kid('a', 's1', ['near', 'door'])]), [], 'twice is the most');
  assert.deepEqual(run(door, [kid('a', 's1', ['door'])]), []);
  assert.deepEqual(run(door, []), []);
  assert.deepEqual(nearVerdicts({position: door, speedKmh: null, stops: [], children: [kid('a', 's1')]}), [], 'a trip with no stops');
});

await check('where the bus was when the child got off: at the school, far from it, in between, and not known', () => {
  const school = {lat: 24.7, lng: 46.8000};
  const at = (dLng) => ({lat: 24.7, lng: 46.8000 - dLng});
  const morning = (bus, extra = {}) => placeFlag({direction: 'to_school', kind: 'alight', bus, school, stop: null, ...extra});
  assert.equal(morning(at(0)).flag, 'at_school');
  assert.equal(morning(at(0.0035)).flag, 'at_school', 'about 350 m');
  assert.equal(morning(at(0.0050)).flag, null, 'about 500 m: not confirmed, and not far either');
  assert.equal(morning(at(0.0095)).flag, null, 'about 960 m');
  assert.equal(morning(at(0.0150)).flag, 'off_school', 'about 1.5 km');
  assert.equal(morning(at(0.0150)).meters > BUS_NEAR.schoolFarM, true);
  assert.deepEqual(morning(null), {flag: null, meters: null}, 'no recent position');
  assert.deepEqual(morning(at(0), {school: null}), {flag: null, meters: null}, 'the school has no place saved');
  assert.equal(placeFlag({direction: 'to_school', kind: 'board', bus: school, school, stop: null}).flag, null, 'boarding is not checked');
  const home = (bus, stop) => placeFlag({direction: 'from_school', kind: 'alight', bus, school, stop});
  assert.equal(home(at(0.0009), {lat: 24.7, lng: 46.8000 - 0.0009}).flag, 'at_stop');
  assert.equal(home(at(0.0200), {lat: 24.7, lng: 46.8000}).flag, null, 'the school is not his stop');
  assert.equal(home(at(0.0200), null).flag, null, 'his stop has no place');
});

await check('the words: where the card was read, what the system confirmed, and a lock screen that names nobody', () => {
  const base = {studentName: 'سارة علي', busName: 'الباص الأول', stopName: 'محطة الورود', occurredAt: '2026-12-22T03:41:00.000Z'};
  assert.match(noticeBody({...base, kind: 'board', method: 'qr'}), /^صعد سارة إلى الحافلة \(الباص الأول\) من محطة الورود الساعة 06:41 ص بمسح بطاقته \(الباركود\)\.$/);
  assert.match(noticeBody({...base, kind: 'board', method: 'device'}), /بمسح بطاقته \(الباركود\)\.$/);
  assert.match(noticeBody({...base, kind: 'board', method: 'manual'}), /ص \(سجّله السائق يدويًا\)\.$/);
  assert.match(noticeBody({...base, kind: 'board'}), /ص\.$/, 'a notice made without the method has neither');
  const school = {...base, kind: 'alight', stopName: '', method: 'qr', schoolName: 'مدرسة النور'};
  assert.match(noticeBody({...school, flags: ['at_school']}), /^وصل سارة إلى مدرسته \(مدرسة النور\) ونزل من الحافلة \(الباص الأول\) الساعة 06:41 ص بمسح بطاقته \(الباركود\)\. تأكّد النظام من أن الحافلة كانت عند المدرسة وقت النزول\.$/);
  assert.match(noticeBody({...school, flags: ['at_school'], schoolName: ''}), /^وصل سارة إلى مدرسته ونزل/);
  assert.match(noticeBody({...school, flags: ['off_school']}), /^نزل سارة من الحافلة \(الباص الأول\) الساعة 06:41 ص بمسح بطاقته \(الباركود\) بينما الحافلة ليست عند المدرسة\. .*فتواصل مع المدرسة فورًا\.$/);
  assert.match(noticeBody({...school, flags: []}), /^نزل سارة من الحافلة \(الباص الأول\) عند المدرسة الساعة 06:41 ص بمسح بطاقته \(الباركود\)\.$/, 'nothing found: nothing claimed');
  assert.match(noticeBody({...base, kind: 'alight', method: 'qr', flags: ['at_stop']}), /عند محطة الورود الساعة 06:41 ص بمسح بطاقته \(الباركود\)، وتأكّد النظام من أن الحافلة كانت عند نقطة نزوله\.$/);
  assert.match(nearBody({studentName: 'سارة علي', busName: 'الباص الأول', expectedInMin: 3.2, onBus: false}), /^وصلت حافلة سارة \(الباص الأول\) إلى حيّكم، وستكون عند نقطة صعوده خلال نحو 3 دقيقة تقريبًا\. يرجى تجهيزه\.$/);
  assert.match(nearBody({studentName: 'سارة علي', busName: '', expectedInMin: null, onBus: true}), /^وصلت حافلة سارة إلى حيّكم، وستكون عند نقطة نزوله خلال دقائق\. يرجى استقباله عند النقطة\.$/);
  assert.match(doorBody({studentName: 'سارة علي', busName: 'الباص الأول', onBus: false}), /^حافلة سارة \(الباص الأول\) ستصل إلى نقطة صعوده بعد نحو 30 ثانية\. يرجى أن يكون سارة جاهزًا في الأسفل\.$/);
  assert.match(doorBody({studentName: 'سارة علي', busName: '', onBus: true}), /نقطة نزوله بعد نحو 30 ثانية/);
  for (const kind of ['near', 'door', 'arrived', 'offSchool']) {
    const push = busPush(kind, 'n1');
    assert.ok(!/سارة|علي/.test(push.title + push.body), kind);
    assert.equal(push.kind, 'notice');
    assert.ok(push.body.length > 10, kind);
  }
  assert.ok(ALERT_KINDS.includes('off_school') && ALERT_LABELS.off_school.ar.length > 5);
});

// ---- 2 to 5: the real routes ------------------------------------------------------------------------------------------------------------------

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, tenancy, seeded, schoolByKey, phones, renewSessions} = harness;
  const A = schoolByKey.a;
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

  const clockAt = (time) => setClock(`2026-12-22T${time.length === 5 ? `${time}:00` : time}+03:00`);
  clockAt('06:20');
  await renewSessions();
  const op = () => sessions.bus.operator.a;
  const driver = () => sessions.bus.driver.a;
  const bus = (cookie, body) => call(cookie, '/api/bus', {method: 'POST', body});
  let counter = 0;
  const rid = () => `req-${String(++counter).padStart(6, '0')}-journey`;
  const seededId = seeded[A.id].students.id;
  const ids = {};
  const SCHOOL = {lat: 24.7, lng: 46.8000};
  const west = (stopLng, dLng) => ({lat: 24.7, lng: stopLng - dLng});

  const kids = {old: 'pj-old', mid: 'pj-mid', omar: 'pj-omar', nop: 'pj-nop', brk: 'pj-brk'};
  await addStudent(A, kids.old, 'نورة موقعها قديم', '0555550201');
  await addStudent(A, kids.mid, 'ماجد نزل في منتصف المسافة', '0555550202');
  await addStudent(A, kids.omar, 'عمر نزل بعيدًا', '0555550203');
  await addStudent(A, kids.nop, 'نوف بلا مدرسة محدّدة', '0555550204');
  await addStudent(A, kids.brk, 'بدر تعطّلت حافلته', '0555550205');

  await check('a bus, a morning route with two stops that have places, a school place, children on them, and their cards', async () => {
    ids.bus1 = (await bus(op(), {op: 'save-bus', name: 'الباص الأول', plate: 'أ ب ج 3333', capacity: 30})).json.id;
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus1, accountIds: [busStaffId(A, 'driver')]})).status, 200);
    ids.am = (await bus(op(), {op: 'save-route', busId: ids.bus1, name: 'ذهاب الورود', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.s1 = (await bus(op(), {op: 'save-stop', routeId: ids.am, name: 'محطة الورود', plannedTime: '06:40', lat: 24.7, lng: 46.7000})).json.id;
    ids.s2 = (await bus(op(), {op: 'save-stop', routeId: ids.am, name: 'محطة النخيل', plannedTime: '06:50', lat: 24.7, lng: 46.7300})).json.id;
    for (const [studentId, stopId] of [[seededId, ids.s1], [kids.old, ids.s1], [kids.mid, ids.s1], [kids.omar, ids.s2], [kids.nop, ids.s2]]) {
      assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.am, stopId, studentId})).status, 200, studentId);
    }
    const cards = (await bus(op(), {op: 'cards', studentIds: [seededId, ...Object.values(kids)]})).json.cards;
    ids.code = Object.fromEntries(cards.map((card) => [card.studentId, card.code]));
    assert.equal(Object.keys(ids.code).length, 6);
    await DB.prepare('INSERT INTO khotwa_bus_settings(school_id, school_lat, school_lng, updated_at, updated_by, updated_by_name) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(school_id) DO UPDATE SET school_lat = excluded.school_lat, school_lng = excluded.school_lng')
      .bind(A.id, SCHOOL.lat, SCHOOL.lng, '2026-12-22T03:00:00.000Z', 'test', 'اختبار').run();
    ids.schoolName = (await one('SELECT name FROM khotwa_schools WHERE id = ?', A.id)).name;
    assert.ok(ids.schoolName);
  });

  clockAt('06:30');
  await check('the trip starts', async () => {
    const started = await bus(driver(), {op: 'start', routeId: ids.am});
    assert.equal(started.status, 200, started.text);
    ids.trip = started.json.trip.id;
  });

  let pingAt = 0;
  const ping = async (tripId, place, time, speed = 20) => {
    clockAt(time);
    pingAt += 1;
    const sent = await bus(driver(), {op: 'position', tripId, lat: place.lat, lng: place.lng, accuracy: 8, speed: speed / 3.6, heading: 90, at: new Date().toISOString()});
    assert.equal(sent.status, 200, sent.text);
    assert.equal(sent.json.kept, true, `a position at ${time} is kept: ${sent.text}`);
  };
  const tripNotice = (kind, studentId, tripId = ids.trip) => one("SELECT n.id, n.body, n.priority, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE n.id = ?", `bus-${kind}-${tripId}-${studentId}-1`);
  const claim = (kind, studentId, tripId = ids.trip) => one('SELECT status, distance_m, eta_sec FROM khotwa_bus_trip_notices WHERE trip_id = ? AND student_id = ? AND kind = ?', tripId, studentId, kind);
  const liveOf = async (studentId = seededId) => (await call(sessions.parent.a, '/api/parent/bus')).json.schools[0].children.find((child) => child.id === studentId).bus;

  // ---- 2. The morning ----------------------------------------------------------------------------------------------------------------------

  await check('a bus far from every stop tells nobody, and the parent\'s page says nothing about the neighbourhood', async () => {
    await ping(ids.trip, {lat: 24.7, lng: 46.6700}, '06:35:00');
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_trip_notices WHERE trip_id = ? AND kind IN ('near', 'door')", ids.trip)).length, 0);
    const bus1 = await liveOf();
    assert.deepEqual([bus1.live.direction, bus1.live.nearBy], ['to_school', 'none']);
  });

  await check('a kilometre from the first stop the parents there are told the bus is in their neighbourhood, once each, and the second stop is not told', async () => {
    await ping(ids.trip, west(46.7000, 0.0095), '06:35:12');
    for (const studentId of [seededId, kids.old, kids.mid]) {
      const notice = await tripNotice('near', studentId);
      assert.ok(notice, `a notice for ${studentId}`);
      assert.match(notice.body, /^وصلت حافلة .+ \(الباص الأول\) إلى حيّكم، وستكون عند نقطة صعوده خلال نحو \d+ دقيقة تقريبًا\. يرجى تجهيزه\.$/);
      assert.equal(notice.priority, 'normal');
    }
    assert.equal((await tripNotice('near', seededId)).recipient, `parent:${phones.a}`);
    assert.equal(await tripNotice('near', kids.omar), undefined, 'the second stop is 3.9 km away');
    const mine = await claim('near', seededId);
    assert.deepEqual([mine.status, mine.distance_m > 900 && mine.distance_m < 1000, mine.eta_sec > 60], ['sent', true, true], JSON.stringify(mine));
    // The next positions of the same stretch tell nobody again.
    await ping(ids.trip, west(46.7000, 0.0070), '06:35:24');
    await ping(ids.trip, west(46.7000, 0.0040), '06:35:36');
    assert.equal((await rows("SELECT id FROM khotwa_notifications WHERE id LIKE ?", `bus-near-${ids.trip}-%`)).length, 3, 'one notice each');
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_trip_notices WHERE trip_id = ? AND kind = 'door'", ids.trip)).length, 0, 'not at the door yet');
  });

  await check('the parent\'s own page shows the bus is in the neighbourhood and then about to arrive, and the notice and the page agree', async () => {
    assert.equal((await liveOf()).live.nearBy, 'neighbourhood');
    await ping(ids.trip, west(46.7000, 0.0009), '06:35:48');
    assert.equal((await liveOf()).live.nearBy, 'door');
  });

  await check('about thirty seconds from the stop the parents are told to go down, as an important notice, once', async () => {
    for (const studentId of [seededId, kids.old, kids.mid]) {
      const notice = await tripNotice('door', studentId);
      assert.ok(notice, `a door notice for ${studentId}`);
      assert.match(notice.body, /^حافلة .+ \(الباص الأول\) ستصل إلى نقطة صعوده بعد نحو 30 ثانية\. يرجى أن يكون .+ جاهزًا في الأسفل\.$/);
      assert.equal(notice.priority, 'important');
    }
    const door = await claim('door', seededId);
    assert.deepEqual([door.status, door.distance_m < 150, door.eta_sec <= BUS_NEAR.doorSeconds], ['sent', true, true], JSON.stringify(door));
    await ping(ids.trip, west(46.7000, 0.0005), '06:36:00');
    assert.equal((await rows("SELECT id FROM khotwa_notifications WHERE id LIKE ?", `bus-door-${ids.trip}-%`)).length, 3, 'one each');
  });

  await check('the card is read at the stop: the parent is told it was read, and a child written by hand is told as that', async () => {
    clockAt('06:36:10');
    assert.equal((await bus(driver(), {op: 'arrive', tripId: ids.trip, stopId: ids.s1, lat: 24.7, lng: 46.7000})).status, 200);
    for (const studentId of [seededId, kids.old]) {
      const scan = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[studentId], wish: 'board', requestId: rid()});
      assert.equal(scan.status, 200, scan.text);
      const notice = await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${scan.json.event.id}`);
      assert.match(notice.body, /^صعد .+ إلى الحافلة \(الباص الأول\) من محطة الورود الساعة 06:36 ص بمسح بطاقته \(الباركود\)\.$/);
    }
    const manual = await bus(driver(), {op: 'manual', tripId: ids.trip, studentId: kids.mid, wish: 'board', reason: 'card_forgotten', requestId: rid()});
    assert.equal(manual.status, 200, manual.text);
    assert.match((await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${manual.json.event.id}`)).body, /^صعد .+ ص \(سجّله السائق يدويًا\)\.$/);
  });

  await check('once he is inside, the parent still sees the bus, and the bus is no longer announced for his stop', async () => {
    const mine = await liveOf();
    assert.ok(mine.live, 'the bus is shown while he is on it');
    assert.equal(mine.today.state, 'on_bus');
    assert.equal(mine.live.nearBy, 'none');
    assert.deepEqual(mine.today.lines.map((line) => [line.kind, line.byCard === true, line.placeCheck ?? null]), [['board', true, null]]);
  });

  await check('a bus that has gone straight to the second stop is told about at the door only: the neighbourhood notice is written as skipped and never sent', async () => {
    await ping(ids.trip, west(46.7300, 0.0009), '06:36:30');
    for (const studentId of [kids.omar, kids.nop]) {
      assert.deepEqual([(await claim('near', studentId)).status, (await claim('door', studentId)).status], ['skipped', 'sent'], studentId);
      assert.equal(await tripNotice('near', studentId), undefined, 'no notice for the skipped one');
      const door = await tripNotice('door', studentId);
      assert.ok(door);
      assert.equal(door.priority, 'important');
    }
    // 0.0004 degrees of longitude is about forty metres: the bus is AT the stop now, and the parent is told so once (the third notice; the first two were skipped or sent already).
    await ping(ids.trip, west(46.7300, 0.0004), '06:36:42');
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_trip_notices WHERE trip_id = ? AND student_id = ?", ids.trip, kids.omar)).length, 3, 'near (skipped), door and here');
    for (const studentId of [kids.omar, kids.nop]) {
      assert.equal((await claim('here', studentId)).status, 'sent', studentId);
      const here = await tripNotice('here', studentId);
      assert.ok(here && here.priority === 'important' && here.body.includes('وصلت حافلة') && here.body.includes('نقطة صعوده'), `the bus has arrived: ${here?.body}`);
    }
    await ping(ids.trip, west(46.7300, 0.0002), '06:36:46');
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_trip_notices WHERE trip_id = ? AND student_id = ?", ids.trip, kids.omar)).length, 3, 'told once, however many points come');
    clockAt('06:36:50');
    assert.equal((await bus(driver(), {op: 'arrive', tripId: ids.trip, stopId: ids.s2, lat: 24.7, lng: 46.7300})).status, 200);
    for (const studentId of [kids.omar, kids.nop]) assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[studentId], wish: 'board', requestId: rid()})).status, 200);
  });

  await check('at the school with the card: the notice says he arrived at his school and got off, and says the system checked where the bus was', async () => {
    await ping(ids.trip, SCHOOL, '06:50:00');
    clockAt('06:50:05');
    const leave = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[seededId], wish: 'alight', requestId: rid()});
    assert.equal(leave.status, 200, leave.text);
    assert.deepEqual(leave.json.event.flags, ['at_school']);
    const notice = await one('SELECT n.body, n.priority, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id = n.id WHERE n.id = ?', `bus-${leave.json.event.id}`);
    assert.equal(notice.recipient, `parent:${phones.a}`);
    assert.equal(notice.priority, 'normal');
    assert.match(notice.body, new RegExp(`^وصل .+ إلى مدرسته \\(${ids.schoolName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\) ونزل من الحافلة \\(الباص الأول\\) الساعة 06:50 ص بمسح بطاقته \\(الباركود\\)\\. تأكّد النظام من أن الحافلة كانت عند المدرسة وقت النزول\\.$`));
    ids.alightEvent = leave.json.event.id;
    ids.alightBody = notice.body;
    assert.equal((await one('SELECT flags FROM khotwa_bus_events WHERE id = ?', ids.alightEvent)).flags, 'at_school');
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'off_school'", ids.trip)).length, 0, 'nothing is wrong, nothing is raised');
  });

  await check('the parent\'s page lists the leaving as confirmed, and the bus is gone from it', async () => {
    const mine = await liveOf();
    assert.equal(mine.live, null, 'he is off: the bus is not shown any more');
    assert.deepEqual(mine.today.lines.map((line) => [line.kind, line.byCard === true, line.placeCheck ?? null]), [['board', true, null], ['alight', true, 'school']]);
  });

  await check('a card read far from the school: the parent is told the bus was not at the school, importantly, and the school is alerted with how far', async () => {
    await ping(ids.trip, west(SCHOOL.lng, 0.0150), '06:50:12');
    clockAt('06:50:16');
    const leave = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[kids.omar], wish: 'alight', requestId: rid()});
    assert.equal(leave.status, 200, leave.text);
    assert.deepEqual(leave.json.event.flags, ['off_school']);
    const notice = await one('SELECT body, priority FROM khotwa_notifications WHERE id = ?', `bus-${leave.json.event.id}`);
    assert.match(notice.body, /بينما الحافلة ليست عند المدرسة\. .*فتواصل مع المدرسة فورًا\.$/);
    assert.equal(notice.priority, 'important');
    const alert = await one("SELECT kind, student_id, detail, resolved_at FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'off_school'", ids.trip);
    assert.deepEqual([alert.student_id, alert.resolved_at], [kids.omar, '']);
    assert.match(alert.detail, /^الباص الأول \/ ذهاب الورود • على بعد نحو 1[45]\d\d م من المدرسة$/);
    const seen = await call(op(), '/api/bus');
    assert.ok(seen.json.alerts.some((item) => item.kind === 'off_school' && item.studentId === kids.omar), 'the transport manager sees it on his page');
    assert.equal((await call(sessions.parent.a, '/api/bus')).status, 403, 'and a parent does not read the school\'s alerts');
    // The same card within the minute is the same row: no second alert.
    const again = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[kids.omar], wish: 'alight', requestId: rid()});
    assert.equal(again.json.duplicate, true);
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'off_school'", ids.trip)).length, 1);
  });

  await check('between the two limits nothing is claimed either way', async () => {
    await ping(ids.trip, west(SCHOOL.lng, 0.0069), '06:50:28');
    clockAt('06:50:32');
    const leave = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[kids.mid], wish: 'alight', requestId: rid()});
    assert.equal(leave.status, 200, leave.text);
    assert.deepEqual(leave.json.event.flags, []);
    assert.match((await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${leave.json.event.id}`)).body, /^نزل .+ من الحافلة \(الباص الأول\) عند المدرسة الساعة 06:50 ص بمسح بطاقته \(الباركود\)\.$/);
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'off_school'", ids.trip)).length, 1, 'still the one');
  });

  await check('an old position, or a school with no place saved, claims nothing: the plain notice goes out as before', async () => {
    // The last position is 156 seconds old.
    clockAt('06:53:08');
    const old = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[kids.old], wish: 'alight', requestId: rid()});
    assert.equal(old.status, 200, old.text);
    assert.deepEqual(old.json.event.flags, [], 'the position is older than two minutes');
    // A school with no place saved: a fresh position at the school itself.
    await DB.prepare('UPDATE khotwa_bus_settings SET school_lat = NULL, school_lng = NULL WHERE school_id = ?').bind(A.id).run();
    await ping(ids.trip, SCHOOL, '06:53:20');
    clockAt('06:53:24');
    const nop = await bus(driver(), {op: 'scan', tripId: ids.trip, code: ids.code[kids.nop], wish: 'alight', requestId: rid()});
    assert.equal(nop.status, 200, nop.text);
    assert.deepEqual(nop.json.event.flags, [], 'the school has no place');
    assert.match((await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${nop.json.event.id}`)).body, /^نزل .+ عند المدرسة الساعة 06:53 ص بمسح بطاقته \(الباركود\)\.$/);
    await DB.prepare('UPDATE khotwa_bus_settings SET school_lat = ?, school_lng = ? WHERE school_id = ?').bind(SCHOOL.lat, SCHOOL.lng, A.id).run();
  });

  await check('the check itself says nothing when the row is not about now, is a boarding, or has no trip position', async () => {
    const now = Date.parse('2026-12-22T06:53:30+03:00');
    const input = {schoolId: A.id, tripId: ids.trip, direction: 'to_school', stop: null, nowMs: now, occurredAtMs: now};
    const fresh = await alightPlace(DB, {...input, nowMs: Date.parse('2026-12-22T06:53:25+03:00'), occurredAtMs: Date.parse('2026-12-22T06:53:24+03:00')});
    assert.equal(fresh.flag, 'at_school', 'the position of 06:53:20 at the school, a row of 06:53:24');
    const late = await alightPlace(DB, {...input, nowMs: Date.parse('2026-12-22T06:53:30+03:00'), occurredAtMs: Date.parse('2026-12-22T06:50:00+03:00')});
    assert.equal(late.flag, null, 'a row written long before now (the phone was offline) is not checked against where the bus is now');
    const nothing = await alightPlace(DB, {...input, tripId: 'no-such-trip'});
    assert.deepEqual(nothing, {flag: null, meters: null});
    const logged = console.error;
    console.error = () => undefined;
    try {
      const broken = await alightPlace({prepare: () => { throw new Error('down'); }}, input);
      assert.deepEqual(broken, {flag: null, meters: null}, 'it never throws');
    } finally { console.error = logged; }
  });

  // ---- 3. A notice that failed -----------------------------------------------------------------------------------------------------------

  await check('a notice that failed is written again by the sweep with the same words: the confirmation is kept on the row', async () => {
    await DB.prepare('DELETE FROM khotwa_notification_recipients WHERE notification_id = ?').bind(`bus-${ids.alightEvent}`).run();
    await DB.prepare('DELETE FROM khotwa_notifications WHERE id = ?').bind(`bus-${ids.alightEvent}`).run();
    await DB.prepare('DELETE FROM khotwa_bus_notices WHERE event_id = ?').bind(ids.alightEvent).run();
    clockAt('06:58');
    const told = await tenancy.runWithSchool({schoolId: A.id, role: 'main_admin', identity: 'seed'}, () => sweepNotices(DB, env, tenancy.getTenantDb(), A.id, Date.now()));
    assert.ok(told >= 1, String(told));
    const again = await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${ids.alightEvent}`);
    assert.equal(again.body, ids.alightBody, 'the same words, with the school name and the confirmation');
  });

  // ---- 4. The afternoon ------------------------------------------------------------------------------------------------------------------

  await check('the afternoon: a second route home, the morning trip is closed, and the children are put on the bus at school', async () => {
    await DB.prepare("UPDATE khotwa_bus_trips SET status = 'closed', closed_at = ? WHERE id = ?").bind('2026-12-22T03:59:00.000Z', ids.trip).run();
    ids.pm = (await bus(op(), {op: 'save-route', busId: ids.bus1, name: 'عودة الورود', direction: 'from_school', plannedStart: '12:30'})).json.id;
    ids.h1 = (await bus(op(), {op: 'save-stop', routeId: ids.pm, name: 'نقطة النزول الأولى', plannedTime: '12:50', lat: 24.7, lng: 46.7300})).json.id;
    ids.h2 = (await bus(op(), {op: 'save-stop', routeId: ids.pm, name: 'نقطة النزول الثانية', plannedTime: '13:00', lat: 24.7, lng: 46.7000})).json.id;
    for (const [studentId, stopId] of [[seededId, ids.h1], [kids.brk, ids.h2]]) assert.equal((await bus(op(), {op: 'set-rider', routeId: ids.pm, stopId, studentId})).status, 200, studentId);
    clockAt('12:30');
    const started = await bus(driver(), {op: 'start', routeId: ids.pm});
    assert.equal(started.status, 200, started.text);
    ids.trip2 = started.json.trip.id;
    clockAt('12:31');
    for (const studentId of [seededId, kids.brk]) assert.equal((await bus(driver(), {op: 'scan', tripId: ids.trip2, code: ids.code[studentId], wish: 'board', requestId: rid()})).status, 200, studentId);
    assert.equal((await liveOf()).live.direction, 'from_school', 'the parent sees the bus while he is inside it');
  });

  await check('the bus reaches the neighbourhood of his stop and then the door: the words are about getting off, and the parent is asked to meet him', async () => {
    await ping(ids.trip2, {lat: 24.7, lng: 46.7300 + 0.0095}, '12:45:00');
    const near = await tripNotice('near', seededId, ids.trip2);
    assert.ok(near, 'the neighbourhood notice');
    assert.match(near.body, /^وصلت حافلة .+ \(الباص الأول\) إلى حيّكم، وستكون عند نقطة نزوله خلال نحو \d+ دقيقة تقريبًا\. يرجى استقباله عند النقطة\.$/);
    assert.equal((await liveOf()).live.nearBy, 'neighbourhood');
    await ping(ids.trip2, {lat: 24.7, lng: 46.7300 + 0.0009}, '12:45:12');
    const door = await tripNotice('door', seededId, ids.trip2);
    assert.match(door.body, /^حافلة .+ \(الباص الأول\) ستصل إلى نقطة نزوله بعد نحو 30 ثانية\. يرجى أن تكون عند النقطة لاستقباله\.$/);
    assert.equal(door.priority, 'important');
    assert.equal(await tripNotice('near', kids.brk, ids.trip2), undefined, 'the second stop is 3 km away');
  });

  await check('he gets off at his own stop: the notice says the bus was at the stop', async () => {
    await ping(ids.trip2, {lat: 24.7, lng: 46.7300 + 0.0002}, '12:45:24');
    clockAt('12:45:26');
    assert.equal((await bus(driver(), {op: 'arrive', tripId: ids.trip2, stopId: ids.h1, lat: 24.7, lng: 46.7300})).status, 200);
    clockAt('12:45:28');
    const leave = await bus(driver(), {op: 'scan', tripId: ids.trip2, code: ids.code[seededId], wish: 'alight', requestId: rid()});
    assert.equal(leave.status, 200, leave.text);
    assert.deepEqual(leave.json.event.flags, ['at_stop']);
    assert.match((await one('SELECT body FROM khotwa_notifications WHERE id = ?', `bus-${leave.json.event.id}`)).body, /^نزل .+ من الحافلة \(الباص الأول\) عند نقطة النزول الأولى الساعة 12:45 م بمسح بطاقته \(الباركود\)، وتأكّد النظام من أن الحافلة كانت عند نقطة نزوله\.$/);
    const mine = await liveOf();
    assert.deepEqual([mine.live, mine.today.lines.map((line) => line.placeCheck ?? null)], [null, [null, 'school', null, 'stop']], 'the morning and the afternoon, each checked');
  });

  await check('a child who gets off while the bus is somewhere else is not confirmed, and no alert is raised for the afternoon', async () => {
    await ping(ids.trip2, {lat: 24.7, lng: 46.7000 + 0.0150}, '12:46:00');
    clockAt('12:46:04');
    const leave = await bus(driver(), {op: 'scan', tripId: ids.trip2, code: ids.code[kids.brk], wish: 'alight', requestId: rid()});
    assert.equal(leave.status, 200, leave.text);
    assert.ok(!leave.json.event.flags.includes('at_stop') && !leave.json.event.flags.includes('off_school'), `a kilometre and a half from his stop: not confirmed (${leave.json.event.flags})`);
    assert.equal((await rows("SELECT 1 FROM khotwa_bus_alerts WHERE trip_id = ? AND kind = 'off_school'", ids.trip2)).length, 0);
    // He is put back on the bus by a correction, so the next check has a child to tell.
    assert.equal((await bus(driver(), {op: 'void', tripId: ids.trip2, eventId: leave.json.event.id, reason: 'wrong_child', requestId: rid()})).status, 200);
  });

  await check('after the breakdown button nobody is told the bus is near', async () => {
    assert.equal((await bus(driver(), {op: 'breakdown', tripId: ids.trip2})).status, 200);
    await ping(ids.trip2, {lat: 24.7, lng: 46.7000 + 0.0095}, '12:46:30');
    await ping(ids.trip2, {lat: 24.7, lng: 46.7000 + 0.0009}, '12:46:42');
    assert.equal(await tripNotice('near', kids.brk, ids.trip2), undefined);
    assert.equal(await tripNotice('door', kids.brk, ids.trip2), undefined);
  });

  // ---- 5. Erasing a school ------------------------------------------------------------------------------------------------------------------

  await check('a school\'s trip notices, near and door included, go with the school', async () => {
    const before = await one("SELECT COUNT(*) AS n FROM khotwa_bus_trip_notices WHERE school_id = ? AND kind IN ('near', 'door')", A.id);
    assert.ok(before.n >= 8, String(before.n));
    await DB.batch(eraseSchoolBus(DB, A.id));
    for (const table of ['khotwa_bus_trip_notices', 'khotwa_bus_alerts', 'khotwa_bus_events']) {
      assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id = ?`, A.id)).n, 0, table);
    }
  });
  console.log(`bus parent journey: ${checks} checks passed`);
} finally {
  await harness.close();
}
