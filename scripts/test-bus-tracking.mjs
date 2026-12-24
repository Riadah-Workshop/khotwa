// Tracking the buses and how safely they are driven (lib/bus-tracking.ts, app/api/bus, bus-school, manager/bus, admin/bus-tracking, docs/SCHOOL-BUS.md), through the real gateway, the real
// routes and a real database.
//   1. A trip is driven (positions every 11 seconds), watched live, and closed: the score is kept
//   2. The same answers for the four offices that may look: the transport manager, Student Affairs, the school manager (read only), the system administrator (every school)
//   3. History, replay and the ranking; the period is limited; the trail ages out and the score stays
//   4. The speed limit: the transport manager sets it, nobody else, and it applies to the next trip only
//   5. Who may not: the crew, parents, the absence officer, the cafeteria, another school
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {analyseTrip} from '../lib/bus-safety.ts';
import {periodOf} from '../lib/bus-tracking.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };

const harness = await createHarness({officers: true, bus: true});
const realNow = Date.now.bind(Date);
let skew = 0;
Date.now = () => realNow() + skew;
const setClock = (ms) => { skew = ms - realNow(); };
try {
  const {sessions, serve, DB, schoolByKey, renewSessions} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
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
  const op = () => sessions.bus.operator.a;
  const driver = () => sessions.bus.driver.a;
  const escort = () => sessions.bus.escort.a;
  let counter = 0;
  const rid = () => `req-${String(++counter).padStart(6, '0')}-track`;

  const T0 = Date.parse('2026-12-24T04:00:00Z');
  setClock(T0);
  await renewSessions();
  const ids = {};
  const DRIVER = (await one('SELECT full_name FROM khotwa_accounts WHERE id = ?', busStaffId(A, 'driver'))).full_name;
  const DEG = 1 / 111_195;
  const STEP = 11_000;
  // Eighteen points, eleven seconds apart: calm, then 100 km/h for three points (20 over the limit of 80), calm, then 80 km/h falling to 5 in one step (a sudden slow-down).
  const SPEEDS = [50, 50, 50, 50, 100, 100, 100, 50, 50, 80, 80, 5, 5, 40, 50, 50, 50, 50];
  /** Drives the open trip of a bus along SPEEDS; the clock is set before every point. `start` is the time of the first point. */
  async function drive(cookie, tripId, start, {speeds = SPEEDS, lat = 24.7136, lng = 46.6753} = {}) {
    let north = lat;
    for (let index = 0; index < speeds.length; index += 1) {
      if (index) north += ((speeds[index] / 3.6) * (STEP / 1000)) * DEG;
      setClock(start + index * STEP);
      const sent = await bus(cookie, {op: 'position', tripId, lat: north, lng, accuracy: 8, speed: speeds[index] / 3.6, heading: 0});
      assert.deepEqual([sent.status, sent.json.kept], [200, true], `point ${index}: ${sent.text}`);
    }
    return start + (speeds.length - 1) * STEP;
  }
  async function finish(cookie, tripId, busId, at) {
    setClock(at + 5_000);
    const tag = await bus(op(), {op: 'tag', busId});
    assert.equal((await bus(cookie, {op: 'rear-check', tripId, code: tag.json.code})).status, 200);
    const closed = await bus(cookie, {op: 'close', tripId});
    assert.equal(closed.status, 200, closed.text);
  }

  await check('set up: a bus with a driver and an escort, a route to school with one stop that has a place, and one back', async () => {
    ids.bus = (await bus(op(), {op: 'save-bus', name: 'باص التتبع', plate: 'ت ت ت 1111', capacity: 30})).json.id;
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(A, 'driver'), busStaffId(A, 'escort')]})).status, 200);
    ids.route = (await bus(op(), {op: 'save-route', busId: ids.bus, name: 'ذهاب التتبع', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.back = (await bus(op(), {op: 'save-route', busId: ids.bus, name: 'عودة التتبع', direction: 'from_school', plannedStart: '12:30'})).json.id;
    ids.stop = (await bus(op(), {op: 'save-stop', routeId: ids.route, name: 'محطة التتبع', plannedTime: '06:40'})).json.id;
    await DB.prepare('UPDATE khotwa_bus_stops SET lat = 24.7136, lng = 46.6753 WHERE id = ?').bind(ids.stop).run();
    ids.bus2 = (await bus(sessions.bus.operator.b, {op: 'save-bus', name: 'باص المدرسة الأخرى', plate: '', capacity: 20})).json.id;
    assert.ok(ids.bus && ids.route && ids.back && ids.stop && ids.bus2);
  });

  let lastPoint = 0;
  await check('while the trip is open the transport manager sees where it is, who drives it, and how it is being driven so far', async () => {
    setClock(T0 + 5_000);
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    ids.trip = started.json.trip.id;
    // No point yet: the bus is listed with a driver and no figures to judge.
    let live = await call(op(), '/api/bus?track=live');
    assert.equal(live.status, 200, live.text);
    assert.equal(live.json.limitKmh, 80);
    assert.equal(live.json.live.length, 1);
    assert.deepEqual([live.json.live[0].busName, live.json.live[0].driver.name, live.json.live[0].position], ['باص التتبع', DRIVER, null]);
    lastPoint = await drive(driver(), ids.trip, T0 + 30_000);
    setClock(lastPoint + 2_000);
    live = await call(op(), '/api/bus?track=live');
    const trip = live.json.live[0];
    assert.equal(trip.position.speedKmh, 50);
    assert.equal(trip.driver.id, busStaffId(A, 'driver'));
    assert.equal(trip.safety.limitKmh, 80);
    assert.equal(trip.safety.counts.overspeed, 1);
    assert.equal(trip.safety.counts.suddenBrake, 1);
    assert.equal(trip.safety.maxSpeedKmh, 100);
    assert.equal(trip.safety.score, 88);
    assert.equal(trip.safety.band, 'good');
    assert.equal(trip.safety.speeding, false, 'the newest point is 50 km/h');
    assert.ok(!live.text.includes('password'), 'no secret in an answer');
  });

  await check('closing the trip keeps its score: the same number the analysis gives for the trail, with the driver who drove', async () => {
    await finish(driver(), ids.trip, ids.bus, lastPoint);
    const pings = (await rows('SELECT at, lat, lng, speed_kmh FROM khotwa_bus_pings WHERE trip_id = ? ORDER BY at', ids.trip)).map((r) => ({lat: r.lat, lng: r.lng, at: r.at, speedKmh: r.speed_kmh}));
    assert.equal(pings.length, SPEEDS.length, 'a point of the trail for each of the phone\'s points');
    const trip = await one('SELECT started_at, closed_at FROM khotwa_bus_trips WHERE id = ?', ids.trip);
    const expected = analyseTrip({points: pings, limitKmh: 80, knownPlaces: [{lat: 24.7136, lng: 46.6753}], startMs: Date.parse(trip.started_at), endMs: Date.parse(trip.closed_at)});
    const saved = await one('SELECT * FROM khotwa_bus_trip_scores WHERE trip_id = ?', ids.trip);
    assert.equal(saved.school_id, A.id);
    assert.deepEqual([saved.score, saved.overspeed, saved.severe_overspeed, saved.sudden, saved.unplanned_stop, saved.limit_kmh, saved.driver_id, saved.driver_name, saved.bus_name],
      [expected.score, expected.counts.overspeed, expected.counts.severeOverspeed, expected.counts.suddenBrake + expected.counts.suddenAccel, expected.counts.unplannedStop, 80, busStaffId(A, 'driver'), DRIVER, 'باص التتبع']);
    assert.ok(saved.score !== null && saved.score <= 90 && saved.distance_m > 500 && saved.max_speed_kmh === 100, JSON.stringify(saved));
    assert.equal((await call(op(), '/api/bus?track=live')).json.live.length, 0, 'a closed trip is no longer live');
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_live WHERE trip_id = ?', ids.trip), undefined);
  });

  await check('the trip is in the history with its score and can be replayed: the path, the stop, and each event where and when it happened', async () => {
    setClock(T0 + 3_600_000);
    const history = await call(op(), '/api/bus?track=history&from=2026-12-24&to=2026-12-24');
    assert.equal(history.status, 200, history.text);
    assert.equal(history.json.trips.length, 1);
    const row = history.json.trips[0];
    assert.deepEqual([row.tripId, row.busName, row.routeName, row.open, row.replayable, row.driver.name, row.score, row.band, row.overspeed, row.sudden], [ids.trip, 'باص التتبع', 'ذهاب التتبع', false, true, DRIVER, 88, 'good', 1, 1]);
    const replay = await call(op(), `/api/bus?track=replay&trip=${ids.trip}`);
    assert.equal(replay.status, 200, replay.text);
    const r = replay.json.replay;
    assert.equal(r.trailKept, true);
    assert.equal(r.points.length, SPEEDS.length);
    assert.deepEqual(r.events.map((e) => e.kind), ['overspeed', 'sudden_brake']);
    assert.ok(r.events.every((e) => Number.isFinite(e.lat) && Date.parse(e.at) >= T0), 'each event has a place and a time');
    assert.deepEqual([r.report.score, r.report.limitKmh, r.saved.score, r.saved.limitKmh, r.stops.length, r.driver.name], [88, 80, 88, 80, 1, DRIVER]);
    assert.equal(r.events[0].speedKmh, 100);
    assert.equal((await call(op(), `/api/bus?track=replay&trip=${ids.trip}x`)).status, 404);
  });

  await check('the drivers and the buses are ranked over a period', async () => {
    const ranking = await call(op(), '/api/bus?track=ranking&from=2026-12-01&to=2026-12-24');
    assert.equal(ranking.status, 200, ranking.text);
    const {school, drivers, buses} = ranking.json.ranking;
    assert.deepEqual([school.trips, school.scored, school.score, school.overspeed], [1, 1, 88, 1]);
    assert.deepEqual(drivers.map((d) => [d.driverName, d.score, d.busNames]), [[DRIVER, 88, ['باص التتبع']]]);
    assert.deepEqual(buses.map((b) => [b.busName, b.score]), [['باص التتبع', 88]]);
    assert.equal((await call(op(), '/api/bus?track=ranking&from=2026-11-01&to=2026-11-30')).json.ranking.drivers.length, 0, 'another month is empty');
    assert.equal((await call(op(), `/api/bus?track=ranking&bus=${ids.bus2}`)).json.ranking.school.trips, 0, 'a bus of another school has no trips here');
  });

  await check('Student Affairs, the school manager and the system administrator see the same school and the same numbers', async () => {
    for (const [who, cookie, base] of [['Student Affairs', sessions.deputy.a, '/api/bus-school'], ['the school manager', sessions.manager.a, '/api/manager/bus'], ['the administrator inside the school', sessions.admin.a, '/api/bus-school'], ['the administrator inside the school (manager page)', sessions.admin.a, '/api/manager/bus']]) {
      const history = await call(cookie, `${base}?track=history&from=2026-12-24&to=2026-12-24`);
      assert.equal(history.status, 200, `${who}: ${history.text}`);
      assert.deepEqual(history.json.trips.map((t) => [t.tripId, t.score, t.driver.name]), [[ids.trip, 88, DRIVER]], who);
      const replay = await call(cookie, `${base}?track=replay&trip=${ids.trip}`);
      assert.deepEqual([replay.status, replay.json.replay.events.length], [200, 2], who);
      assert.equal((await call(cookie, `${base}?track=ranking&from=2026-12-01&to=2026-12-24`)).json.ranking.school.score, 88, who);
      assert.deepEqual([(await call(cookie, `${base}?track=live`)).status, (await call(cookie, `${base}?track=live`)).json.live.length], [200, 0], who);
    }
    // The administrator on the platform: every school with buses, then any one school's own answers.
    setClock(T0 + 3_600_000);
    const fleet = await call(sessions.admin.default, '/api/admin/bus-tracking?from=2026-12-01&to=2026-12-24');
    assert.equal(fleet.status, 200, fleet.text);
    assert.deepEqual(fleet.json.schools.map((s) => [s.schoolId, s.trips, s.score, s.buses]).sort(), [[A.id, 1, 88, 1], [B.id, 0, null, 1]].sort());
    assert.deepEqual(fleet.json.attention, [], 'a good score needs no look');
    const inA = await call(sessions.admin.default, `/api/admin/bus-tracking?school=${A.id}&track=history&from=2026-12-24&to=2026-12-24`);
    assert.deepEqual([inA.status, inA.json.trips.length, inA.json.school.name], [200, 1, (await one('SELECT name FROM khotwa_schools WHERE id = ?', A.id)).name]);
    assert.equal((await call(sessions.admin.default, `/api/admin/bus-tracking?school=${B.id}&track=history&from=2026-12-24&to=2026-12-24`)).json.trips.length, 0);
    for (const bad of ['nope', 'default', '../x', 'a b']) assert.equal((await call(sessions.admin.default, `/api/admin/bus-tracking?school=${encodeURIComponent(bad)}&track=live`)).status, 404, bad);
    assert.equal((await call(sessions.admin.default, `/api/admin/bus-tracking?school=${A.id}&track=nonsense`)).status, 400);
  });

  await check('another school sees nothing of this one: not the trips, not the replay, not the ranking', async () => {
    for (const [cookie, base] of [[sessions.bus.operator.b, '/api/bus'], [sessions.deputy.b, '/api/bus-school'], [sessions.manager.b, '/api/manager/bus']]) {
      assert.deepEqual((await call(cookie, `${base}?track=history&from=2026-12-01&to=2026-12-24`)).json.trips, [], base);
      assert.equal((await call(cookie, `${base}?track=replay&trip=${ids.trip}`)).status, 404, base);
      assert.equal((await call(cookie, `${base}?track=ranking&from=2026-12-01&to=2026-12-24`)).json.ranking.drivers.length, 0, base);
      assert.equal((await call(cookie, `${base}?track=live`)).json.live.length, 0, base);
    }
  });

  await check('the crew, the parent, the absence officer and the cafeteria are turned away; the crew do not see the other buses\' scores', async () => {
    for (const cookie of [driver(), escort(), sessions.bus.driver.b]) {
      for (const track of ['live', 'history', 'ranking', `replay&trip=${ids.trip}`]) assert.equal((await call(cookie, `/api/bus?track=${track}`)).status, 403, track);
    }
    const urls = ['/api/bus-school?track=history', '/api/manager/bus?track=history', '/api/admin/bus-tracking'];
    for (const [who, cookie] of [['parent', sessions.parent.a], ['absence officer', sessions.officer.a], ['cafeteria admin', sessions.fushatiAdmin], ['cafeteria agent', sessions.fushatiAgent], ['nobody', '']]) {
      for (const url of urls) assert.ok([401, 403, 303].includes((await call(cookie, url)).status), `${who} ${url}`);
    }
    // The bus staff are walled in: a driver cannot reach the school's or the manager's tracking either.
    for (const url of urls) assert.equal((await call(driver(), url)).status, 403, url);
    // Student Affairs and the school manager do not reach each other's door, and neither reaches the platform's.
    assert.equal((await call(sessions.deputy.a, '/api/manager/bus?track=live')).status, 403);
    assert.equal((await call(sessions.manager.a, '/api/bus-school?track=live')).status, 403);
    assert.equal((await call(sessions.deputy.a, '/api/admin/bus-tracking')).status, 403);
    assert.equal((await call(sessions.manager.a, '/api/admin/bus-tracking')).status, 403);
    // The school manager cannot write: every method but GET is turned away, and the administrator in no school sees no school's own screen.
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await quiet(() => call(sessions.manager.a, '/api/manager/bus', {method, body: {op: 'set-speed-limit', limitKmh: 40}}))).status, 403, method);
    assert.equal((await call(sessions.admin.default, '/api/manager/bus?track=live')).status, 403);
    assert.equal((await call(sessions.admin.default, '/api/bus-school?track=live')).status, 401);
  });

  await check('a trip started by the escort belongs to the bus\'s one driver; with two drivers on the bus it belongs to the bus only', async () => {
    setClock(T0 + 7_200_000);
    await renewSessions();
    const started = await bus(escort(), {op: 'start', routeId: ids.back});
    assert.equal(started.status, 200, started.text);
    ids.back1 = started.json.trip.id;
    const end = await drive(escort(), ids.back1, T0 + 7_200_000 + 30_000);
    await finish(escort(), ids.back1, ids.bus, end);
    const saved = await one('SELECT driver_id, driver_name, score FROM khotwa_bus_trip_scores WHERE trip_id = ?', ids.back1);
    assert.deepEqual([saved.driver_id, saved.driver_name, saved.score], [busStaffId(A, 'driver'), DRIVER, 88]);
    // A second driver on the same bus, and the escort starts a trip the next day: nobody can be named.
    const second = await bus(op(), {op: 'create-staff', kind: 'driver', fullName: 'سائق ثان', identifier: '1098765432', password: 'Second#Driver9'});
    assert.equal(second.status, 200, second.text);
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(A, 'driver'), busStaffId(A, 'escort'), second.json.id]})).status, 200);
    setClock(T0 + 86_400_000 + 7_200_000);
    await renewSessions();
    const next = await bus(escort(), {op: 'start', routeId: ids.route});
    assert.equal(next.status, 200, next.text);
    const nextEnd = await drive(escort(), next.json.trip.id, T0 + 86_400_000 + 7_200_000 + 30_000);
    await finish(escort(), next.json.trip.id, ids.bus, nextEnd);
    const nobody = await one('SELECT driver_id, driver_name, score FROM khotwa_bus_trip_scores WHERE trip_id = ?', next.json.trip.id);
    assert.deepEqual([nobody.driver_id, nobody.driver_name, nobody.score], ['', '', 88]);
    // That trip is in the bus's ranking and the history but not in any driver's record.
    const ranking = await call(op(), '/api/bus?track=ranking&from=2026-12-24&to=2026-12-25');
    assert.deepEqual([ranking.json.ranking.school.trips, ranking.json.ranking.drivers.length, ranking.json.ranking.buses[0].trips], [3, 1, 3]);
    assert.equal(ranking.json.ranking.drivers[0].trips, 2);
  });

  await check('the speed limit: the transport manager sets it between 30 and 120, nobody else can, and it judges the trips that close after it', async () => {
    setClock(T0 + 2 * 86_400_000);
    await renewSessions();
    for (const bad of [29, 121, 70.5, '70', null, 'fast', -1, 0]) assert.equal((await bus(op(), {op: 'set-speed-limit', limitKmh: bad})).status, 400, String(bad));
    assert.equal((await bus(driver(), {op: 'set-speed-limit', limitKmh: 60})).status, 400, 'a driver has no such step');
    assert.equal((await quiet(() => call(sessions.deputy.a, '/api/bus-school', {method: 'POST', body: {op: 'set-speed-limit', limitKmh: 60}}))).status >= 400, true, 'Student Affairs cannot set it');
    assert.equal((await quiet(() => call(sessions.manager.a, '/api/manager/bus', {method: 'POST', body: {op: 'set-speed-limit', limitKmh: 60}}))).status, 403);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_settings')).n, 0, 'nothing was written by the refused ones');
    const set = await bus(op(), {op: 'set-speed-limit', limitKmh: 60});
    assert.deepEqual([set.status, set.json.limitKmh], [200, 60], set.text);
    assert.deepEqual(await one('SELECT school_id, speed_limit_kmh, updated_by FROM khotwa_bus_settings'), {school_id: A.id, speed_limit_kmh: 60, updated_by: busStaffId(A, 'operator')});
    assert.equal((await call(sessions.manager.a, '/api/manager/bus?track=live')).json.limitKmh, 60, 'every office sees the limit');
    assert.equal((await call(sessions.bus.operator.b, '/api/bus?track=live')).json.limitKmh, 80, 'another school keeps its own');
    const started = await bus(driver(), {op: 'start', routeId: ids.back});
    assert.equal(started.status, 200, started.text);
    const end = await drive(driver(), started.json.trip.id, T0 + 2 * 86_400_000 + 30_000);
    await finish(driver(), started.json.trip.id, ids.bus, end);
    const saved = await one('SELECT score, limit_kmh, overspeed FROM khotwa_bus_trip_scores WHERE trip_id = ?', started.json.trip.id);
    // Against 60 the 100 km/h stretch is 40 over (severe) and the 80 km/h points are speeding too.
    assert.equal(saved.limit_kmh, 60);
    assert.ok(saved.overspeed >= 2 && saved.score < 88, JSON.stringify(saved));
    assert.equal((await one('SELECT limit_kmh FROM khotwa_bus_trip_scores WHERE trip_id = ?', ids.trip)).limit_kmh, 80, 'a trip already closed keeps the limit it was judged by');
    assert.equal((await call(op(), `/api/bus?track=replay&trip=${ids.trip}`)).json.replay.report.limitKmh, 80, 'and its replay says the same');
    const low = await call(op(), '/api/bus?track=ranking&from=2026-12-24&to=2026-12-26');
    assert.ok(low.json.ranking.drivers[0].score < 88, 'the driver\'s mean fell with the harder trip');
  });

  await check('the period is limited to 92 days and never reaches into the future; a wrong date falls back to the last seven days', async () => {
    const make = (query) => periodOf(new URLSearchParams(query), '2026-12-24');
    assert.deepEqual(make(''), {from: '2026-12-18', to: '2026-12-24', clamped: false});
    assert.deepEqual(make('from=2026-12-01&to=2026-12-10'), {from: '2026-12-01', to: '2026-12-10', clamped: false});
    assert.equal(make('to=2027-06-01').to, '2026-12-24', 'not later than today');
    assert.equal(make('from=2020-01-01').from, '2026-09-24', 'ninety-two days ending today');
    assert.equal(make('from=2026-12-20&to=2026-12-01').clamped, true);
    for (const bad of ['from=x', 'from=2026-13-40', 'to=2026-02-31', 'from=%00&to=;drop']) assert.doesNotThrow(() => make(bad), bad);
    assert.equal(make('to=2026-02-31').to, '2026-12-24');
    const wide = await call(op(), '/api/bus?track=history&from=2000-01-01&to=2099-01-01');
    assert.equal(wide.status, 200);
    assert.equal(wide.json.to, '2026-12-26', 'the day of the harness clock, not 2099');
    assert.ok(Date.parse(wide.json.to) - Date.parse(wide.json.from) <= 91 * 86_400_000);
    assert.equal((await call(op(), '/api/bus?track=history&bus=bad%20id')).status, 400);
  });

  await check('the trail ages out after 30 days and the score stays; scores older than 180 days go when a trip closes', async () => {
    await DB.prepare('DELETE FROM khotwa_bus_pings WHERE trip_id = ?').bind(ids.trip).run();
    const history = await call(op(), '/api/bus?track=history&from=2026-12-24&to=2026-12-24');
    const row = history.json.trips.find((t) => t.tripId === ids.trip);
    assert.deepEqual([row.replayable, row.score], [false, 88]);
    const replay = (await call(op(), `/api/bus?track=replay&trip=${ids.trip}`)).json.replay;
    assert.deepEqual([replay.trailKept, replay.points.length, replay.saved.score, replay.report.score], [false, 0, 88, null], 'no path to draw, the kept score still shown');
    await DB.prepare("INSERT INTO khotwa_bus_trip_scores(trip_id, school_id, service_date, bus_id, started_at, closed_at, limit_kmh, created_at) VALUES('old-trip', ?, '2026-05-01', ?, '2026-05-01T04:00:00Z', '2026-05-01T05:00:00Z', 80, '2026-05-01T05:00:00Z')").bind(A.id, ids.bus).run();
    setClock(T0 + 3 * 86_400_000);
    await renewSessions();
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    const end = await drive(driver(), started.json.trip.id, T0 + 3 * 86_400_000 + 30_000);
    await finish(driver(), started.json.trip.id, ids.bus, end);
    assert.equal(await one("SELECT 1 AS x FROM khotwa_bus_trip_scores WHERE trip_id = 'old-trip'"), undefined, 'older than 180 days is deleted');
    assert.ok(await one('SELECT 1 AS x FROM khotwa_bus_trip_scores WHERE trip_id = ?', ids.trip), 'a recent score stays');
  });

  await check('a trip with too few points gets no score, and nobody is ranked on it', async () => {
    setClock(T0 + 4 * 86_400_000);
    await renewSessions();
    const started = await bus(driver(), {op: 'start', routeId: ids.back});
    const end = await drive(driver(), started.json.trip.id, T0 + 4 * 86_400_000 + 30_000, {speeds: [50, 50, 50]});
    await finish(driver(), started.json.trip.id, ids.bus, end);
    const saved = await one('SELECT score, points FROM khotwa_bus_trip_scores WHERE trip_id = ?', started.json.trip.id);
    assert.deepEqual([saved.score, saved.points], [null, 3]);
    const row = (await call(op(), '/api/bus?track=history&from=2026-12-28&to=2026-12-28')).json.trips.find((t) => t.tripId === started.json.trip.id);
    assert.deepEqual([row.score, row.band], [null, 'unknown']);
    const ranking = (await call(op(), '/api/bus?track=ranking&from=2026-12-28&to=2026-12-28')).json.ranking;
    assert.deepEqual([ranking.school.trips, ranking.school.scored, ranking.school.score, ranking.drivers[0].score], [1, 0, null, null]);
  });

  await check('a school with a failing close does not lose the close: scoring is best effort', async () => {
    await DB.prepare('DROP TABLE khotwa_bus_trip_scores').run();
    setClock(T0 + 5 * 86_400_000);
    await renewSessions();
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    const end = await drive(driver(), started.json.trip.id, T0 + 5 * 86_400_000 + 30_000);
    await finish(driver(), started.json.trip.id, ids.bus, end);
    assert.equal((await one('SELECT status FROM khotwa_bus_trips WHERE id = ?', started.json.trip.id)).status, 'closed');
  });

  console.log(`bus tracking: ${checks} checks passed`);
} finally {
  await harness.close();
}
