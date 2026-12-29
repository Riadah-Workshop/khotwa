// The path of a bus, second by second (lib/bus-track.ts, `op: "track"` in app/api/bus, `track=samples` of the four offices' read routes, migration 0069, docs/SCHOOL-BUS.md
// «The path, second by second»), through the real gateway, the real routes and a real database.
//   1. The packing: a round trip, the size, the cleaning rules
//   2. A driver's batches: kept as the path, feed the live row, merge when late or doubled, wrong things are left out
//   3. Who may send and who may read; another school never reads
//   4. A trip that closed: a late batch is kept for a while, then refused; the path ages out after ninety days
//   5. The history: detailed trips, the driver and the direction filter
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {TRACK, cleanBatch, decodePoints, encodePoints} from '../lib/bus-track.ts';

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

  // ---- 1. the packing -----------------------------------------------------------------------------------------------------------------------

  await check('packing: points come back as they went in (to the millionth of a degree, the km/h, two degrees and the metre), unknowns stay unknown, and a trip of an hour is small', () => {
    const start = Date.parse('2026-12-24T04:00:00Z');
    const points = [];
    for (let i = 0; i < 3600; i += 1) {
      points.push({at: start + i * 1000, lat: 24.7136 + i * 0.00009 - (i % 7) * 0.00002, lng: 46.6753 - i * 0.00004 + (i % 5) * 0.00001, kmh: i % 50 === 0 ? null : (i * 3) % 130, heading: i % 40 === 0 ? null : (i * 2) % 360, acc: i % 60 === 0 ? null : 3 + (i % 20)});
    }
    let size = 0;
    const back = [];
    for (let i = 0; i < points.length; i += TRACK.chunk) {
      const part = points.slice(i, i + TRACK.chunk);
      const text = encodePoints(part);
      size += text.length;
      back.push(...decodePoints(text, part.length));
    }
    assert.equal(back.length, points.length);
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i], b = back[i];
      assert.equal(b.at, a.at, `time ${i}`);
      assert.ok(Math.abs(b.lat - a.lat) < 1e-6 && Math.abs(b.lng - a.lng) < 1e-6, `place ${i}`);
      assert.equal(b.kmh, a.kmh, `speed ${i}`);
      assert.equal(b.heading, a.heading === null ? null : Math.min(358, Math.round(a.heading / 2) * 2) % 360, `heading ${i}`);
      assert.equal(b.acc, a.acc, `accuracy ${i}`);
    }
    // An hour of points in well under 80 kB of text (a thirtieth of what the same points cost as JSON rows in the database).
    assert.ok(size < 80_000, `an hour is ${size} characters`);
    assert.equal(decodePoints('!!not base64!!', 3).length, 0, 'unreadable data gives no points and does not throw');
    assert.equal(decodePoints('', 3).length, 0);
  });

  await check('cleaning: wrong shapes, places off the earth, 0,0, a time outside the window, a vague point and an impossible speed are left out; the rest is put in order and thinned', () => {
    const window = {fromMs: 1_000_000, toMs: 2_000_000};
    const good = (at, extra = {}) => [at, 24.7, 46.6, extra.speed ?? 10, extra.heading ?? 90, extra.acc ?? 5];
    const batch = [
      good(1_500_000), good(1_400_000), 'nope', [1], [1_500_000, 'x', 3], [1_500_500, 91, 10], [1_500_600, 10, 181], [1_500_700, 0, 0, 5, 5, 5],
      good(900_000), good(2_000_001), good(1_600_000, {acc: TRACK.maxAccuracyM + 1}), good(1_700_000, {speed: 100}), good(1_700_100), good(1_800_000, {speed: -1, heading: -1, acc: -1}),
      [1_900_000, 24.7, 46.6],
    ];
    const out = cleanBatch(batch, window);
    assert.deepEqual(out.map((p) => p.at), [1_400_000, 1_500_000, 1_700_000, 1_800_000, 1_900_000], 'the time order, the thinning (100 ms after is the same point) and the leaving out');
    assert.equal(out[2].kmh, null, '100 m/s is 360 km/h: not a road vehicle, left empty');
    assert.deepEqual([out[3].kmh, out[3].heading, out[3].acc], [null, null, null], 'a phone that does not know says -1');
    assert.deepEqual([out[4].kmh, out[4].heading, out[4].acc], [null, null, null], 'a point with only a place is a place');
    assert.equal(cleanBatch('nope', window).length, 0);
    assert.equal(cleanBatch(Array.from({length: TRACK.maxBatch + 50}, (_, i) => good(1_000_000 + i * 1000)), {fromMs: 0, toMs: 9_999_999}).length, TRACK.maxBatch, 'at most one batch');
  });

  // ---- 2. a driver's batches ----------------------------------------------------------------------------------------------------------------

  const T0 = Date.parse('2026-12-24T04:00:00Z');
  setClock(T0);
  await renewSessions();
  const ids = {};
  const DEG = 1 / 111_195;
  /** `count` points one second apart from `from` (ms), going north at 36 km/h (10 m/s). */
  const run = (from, count, {lat = 24.7136, lng = 46.6753, first = 0} = {}) => Array.from({length: count}, (_, i) => [from + i * 1000, lat + (first + i) * 10 * DEG, lng, 10, 0, 5]);
  const samples = async (cookie, tripId, extra = '', base = '/api/bus') => call(cookie, `${base}?track=samples&trip=${tripId}${extra}`);

  await check('set up: a bus with a driver and an escort, a route to school and one back, a trip started', async () => {
    ids.bus = (await bus(op(), {op: 'save-bus', name: 'باص المسار', plate: 'م س ر 1111', capacity: 30})).json.id;
    assert.equal((await bus(op(), {op: 'set-crew', busId: ids.bus, accountIds: [busStaffId(A, 'driver'), busStaffId(A, 'escort')]})).status, 200);
    ids.route = (await bus(op(), {op: 'save-route', busId: ids.bus, name: 'ذهاب المسار', direction: 'to_school', plannedStart: '06:30'})).json.id;
    ids.back = (await bus(op(), {op: 'save-route', busId: ids.bus, name: 'عودة المسار', direction: 'from_school', plannedStart: '12:30'})).json.id;
    ids.otherBus = (await bus(sessions.bus.operator.b, {op: 'save-bus', name: 'باص آخر', plate: '', capacity: 20})).json.id;
    setClock(T0 + 5_000);
    const started = await bus(driver(), {op: 'start', routeId: ids.route});
    assert.equal(started.status, 200, started.text);
    ids.trip = started.json.trip.id;
  });

  await check('a batch is kept as the path of the trip: every point, in order, and the newest one is where the bus is now', async () => {
    setClock(T0 + 40_000);
    const first = run(T0 + 10_000, 30);
    const sent = await bus(driver(), {op: 'track', tripId: ids.trip, points: first});
    assert.equal(sent.status, 200, sent.text);
    assert.deepEqual([sent.json.kept, sent.json.live], [30, true]);
    const read = await samples(op(), ids.trip);
    assert.equal(read.status, 200, read.text);
    assert.equal(read.json.track.total, 30);
    assert.deepEqual(read.json.track.points.map((p) => p[0]), first.map((p) => p[0]));
    assert.ok(Math.abs(read.json.track.points[29][1] - (24.7136 + 29 * 10 * DEG)) < 1e-6);
    assert.deepEqual([read.json.track.points[0][3], read.json.track.more, read.json.track.lastAt], [36, false, T0 + 39_000], 'the speed is in km/h');
    // The live row and the thinned trail are fed by the newest point, exactly as a `position` feeds them.
    const live = await call(op(), '/api/bus?track=live');
    assert.equal(live.json.live.length, 1);
    assert.ok(Math.abs(live.json.live[0].position.lat - (24.7136 + 29 * 10 * DEG)) < 2e-5, 'the live row is the newest point (the live row keeps five decimals)');
    assert.equal(live.json.live[0].position.speedKmh, 36);
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM khotwa_bus_track WHERE trip_id = ?', ids.trip)).n), 1, 'one chunk, not thirty rows');
  });

  await check('the next batch is added; the same batch again, and a second phone sending the same seconds, add nothing; a late batch fills the gap in order', async () => {
    setClock(T0 + 75_000);
    assert.equal((await bus(driver(), {op: 'track', tripId: ids.trip, points: run(T0 + 55_000, 20, {first: 45})})).json.kept, 20);
    const again = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(T0 + 55_000, 20, {first: 45})});
    assert.deepEqual([again.status, again.json.kept], [200, 0], 'the same points are one path');
    assert.equal(again.json.live, true, 'the trip is open, so the phone goes on recording, whether or not this batch added a point or moved the live row');
    const second = await bus(escort(), {op: 'track', tripId: ids.trip, points: run(T0 + 55_300, 20, {first: 45})});
    assert.deepEqual([second.status, second.json.kept], [200, 0], 'a second phone 300 ms apart is the same second');
    // The seconds 40 s to 54 s were not sent (no signal): they arrive after.
    const late = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(T0 + 40_000, 15, {first: 30})});
    assert.deepEqual([late.status, late.json.kept], [200, 15]);
    const read = await samples(op(), ids.trip);
    const times = read.json.track.points.map((p) => p[0]);
    assert.equal(times.length, 65);
    assert.deepEqual(times, [...times].sort((a, b) => a - b), 'in order of time');
    assert.equal(new Set(times).size, 65, 'no point twice');
    assert.equal(times[times.length - 1], T0 + 74_000);
    // Only what came after a time is asked for by the live map.
    const after = await samples(op(), ids.trip, `&after=${T0 + 60_000}`);
    assert.deepEqual(after.json.track.points.map((p) => p[0]), Array.from({length: 14}, (_, i) => T0 + 61_000 + i * 1000));
    assert.equal(Number((await one('SELECT COUNT(*) AS n FROM khotwa_bus_track WHERE trip_id = ?', ids.trip)).n) >= 1, true);
    // Chunks of one trip never overlap.
    const chunks = await rows('SELECT first_at, last_at FROM khotwa_bus_track WHERE trip_id = ? ORDER BY first_at', ids.trip);
    chunks.forEach((chunk, i) => { if (i) assert.ok(chunk.first_at > chunks[i - 1].last_at, 'chunks do not overlap'); });
  });

  await check('what is wrong is left out and never stored: another trip, a point from the future, from before the trip, a vague one; a body with no list is refused', async () => {
    setClock(T0 + 90_000);
    const before = Number((await one('SELECT SUM(n) AS n FROM khotwa_bus_track')).n);
    const wrong = await bus(driver(), {op: 'track', tripId: ids.trip, points: [[T0 + 400_000, 24.7, 46.6, 10, 0, 5], [T0 - 3_600_000, 24.7, 46.6, 10, 0, 5], [T0 + 80_000, 24.7, 46.6, 10, 0, 900], [T0 + 81_000, 99, 46.6, 10, 0, 5]]});
    assert.deepEqual([wrong.status, wrong.json.kept], [200, 0]);
    assert.equal(Number((await one('SELECT SUM(n) AS n FROM khotwa_bus_track')).n), before, 'nothing was stored');
    assert.equal((await bus(driver(), {op: 'track', tripId: ids.trip})).status, 400);
    assert.equal((await bus(driver(), {op: 'track', tripId: ids.trip, points: 'nope'})).status, 400);
    assert.equal((await bus(driver(), {op: 'track', tripId: 'nope', points: run(T0 + 82_000, 2)})).status, 404);
  });

  await check('a full batch of 400 points is taken; a body too big is refused; every other step keeps its small limit', async () => {
    setClock(T0 + 600_000);
    const big = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(T0 + 100_000, TRACK.maxBatch, {first: 100})});
    assert.deepEqual([big.status, big.json.kept], [200, TRACK.maxBatch], big.text);
    const huge = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(T0 + 1_000_000, 2000)});
    assert.equal(huge.status, 413, 'a body of tens of thousands of characters is refused');
    const padded = await bus(driver(), {op: 'position', tripId: ids.trip, lat: 24.7, lng: 46.6, note: 'x'.repeat(7000)});
    assert.equal(padded.status, 413, 'a position keeps the old limit');
  });

  // ---- 3. who may send and who may read ------------------------------------------------------------------------------------------------------

  await check('the crew sends; the transport manager does not (he reads); a crew member of another bus cannot send for this trip', async () => {
    setClock(T0 + 700_000);
    assert.equal((await bus(op(), {op: 'track', tripId: ids.trip, points: run(T0 + 650_000, 3)})).status, 403, 'the transport manager does not drive');
    assert.equal((await bus(sessions.bus.operator.b, {op: 'track', tripId: ids.trip, points: run(T0 + 650_000, 3)})).status, 403);
    assert.equal((await bus(escort(), {op: 'track', tripId: ids.trip, points: run(T0 + 650_000, 3, {first: 700})})).status, 200, 'the escort of the bus is crew too');
  });

  await check('the four offices read the path of their school\'s trip; the crew, parents and the other school do not', async () => {
    for (const [who, cookie, base] of [['the transport manager', op(), '/api/bus'], ['Student Affairs', sessions.deputy.a, '/api/bus-school'], ['the school manager', sessions.manager.a, '/api/manager/bus'], ['the administrator inside the school', sessions.admin.a, '/api/bus']]) {
      const read = await samples(cookie, ids.trip, '', base);
      assert.equal(read.status, 200, `${who}: ${read.text}`);
      assert.ok(read.json.track.total > 400, who);
    }
    const admin = await call(sessions.admin.default, `/api/admin/bus-tracking?school=${A.id}&track=samples&trip=${ids.trip}`);
    assert.equal(admin.status, 200, admin.text);
    assert.equal((await call(sessions.admin.default, `/api/admin/bus-tracking?school=${B.id}&track=samples&trip=${ids.trip}`)).status, 404, 'the trip is not school B\'s');
    for (const [cookie, base] of [[sessions.bus.operator.b, '/api/bus'], [sessions.deputy.b, '/api/bus-school'], [sessions.manager.b, '/api/manager/bus']]) {
      assert.equal((await samples(cookie, ids.trip, '', base)).status, 404, `${base}: another school's trip is not found`);
    }
    for (const [who, cookie] of [['the driver', driver()], ['the escort', escort()]]) assert.equal((await samples(cookie, ids.trip)).status, 403, who);
    for (const [who, cookie] of [['parent', sessions.parent.a], ['absence officer', sessions.officer.a], ['cafeteria admin', sessions.fushatiAdmin], ['nobody', '']]) {
      for (const base of ['/api/bus-school', '/api/manager/bus', '/api/admin/bus-tracking']) assert.ok([401, 403].includes((await samples(cookie, ids.trip, '', base)).status), `${who} ${base}`);
    }
    for (const bad of ['', 'a b', '../x']) assert.ok([400, 404].includes((await call(op(), `/api/bus?track=samples&trip=${encodeURIComponent(bad)}`)).status), `trip "${bad}"`);
    assert.equal((await call(op(), `/api/bus?track=samples&trip=${ids.trip}&after=-5`)).status, 404, 'a time before 1970 is not asked');
  });

  // ---- 4. a trip that closed -----------------------------------------------------------------------------------------------------------------

  await check('a phone with no signal sends what it kept after the trip closed: kept for two hours, then refused; the live row stays closed', async () => {
    setClock(T0 + 3_600_000);
    const tag = await bus(op(), {op: 'tag', busId: ids.bus});
    assert.equal((await bus(driver(), {op: 'rear-check', tripId: ids.trip, code: tag.json.code})).status, 200);
    const closed = await bus(driver(), {op: 'close', tripId: ids.trip});
    assert.equal(closed.status, 200, closed.text);
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_live WHERE trip_id = ?', ids.trip), undefined);
    const closedAt = Date.parse((await one('SELECT closed_at FROM khotwa_bus_trips WHERE id = ?', ids.trip)).closed_at);
    // Points of the minutes before it closed, sent half an hour later.
    setClock(closedAt + 30 * 60_000);
    const late = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(closedAt - 120_000, 60, {first: 1000})});
    assert.deepEqual([late.status, late.json.kept, late.json.live], [200, 60, false], late.text);
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_live WHERE trip_id = ?', ids.trip), undefined, 'a closed trip has no live row');
    // A point from after it closed (more than the slack) is a wrong clock.
    const after = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(closedAt + 10 * 60_000, 3)});
    assert.deepEqual([after.status, after.json.kept], [200, 0]);
    setClock(closedAt + TRACK.graceAfterCloseMs + 60_000);
    const gone = await bus(driver(), {op: 'track', tripId: ids.trip, points: run(closedAt - 60_000, 3, {first: 2000})});
    assert.deepEqual([gone.status, gone.json.problem], [409, 'trip_closed']);
    ids.closedAt = closedAt;
  });

  await check('the path is kept ninety days: a school\'s older paths are swept when a trip closes; younger ones stay', async () => {
    const old = T0 - 91 * 86_400_000;
    const young = T0 - 80 * 86_400_000;
    const insert = (tripId, at) => DB.prepare('INSERT INTO khotwa_bus_track(trip_id, school_id, first_at, last_at, n, data, received_at) VALUES(?, ?, ?, ?, 1, ?, ?)').bind(tripId, A.id, at, at + 5000, encodePoints([{at, lat: 24.7, lng: 46.6, kmh: 5, heading: 0, acc: 5}]), new Date(at).toISOString()).run();
    await insert(ids.trip, old);
    await insert(ids.trip, young);
    // Another school's old path is not touched by this school's trip closing.
    ids.tripB = (await one('SELECT id FROM khotwa_bus_trips WHERE school_id = ?', B.id))?.id;
    // A second trip of school A closes now: the sweep runs.
    setClock(ids.closedAt + 3 * 86_400_000);
    await renewSessions();
    const started = await bus(driver(), {op: 'start', routeId: ids.back});
    assert.equal(started.status, 200, started.text);
    const tag = await bus(op(), {op: 'tag', busId: ids.bus});
    assert.equal((await bus(driver(), {op: 'rear-check', tripId: started.json.trip.id, code: tag.json.code})).status, 200);
    assert.equal((await bus(driver(), {op: 'close', tripId: started.json.trip.id})).status, 200);
    ids.trip2 = started.json.trip.id;
    const left = (await rows('SELECT first_at FROM khotwa_bus_track WHERE trip_id = ?', ids.trip)).map((r) => r.first_at);
    assert.ok(!left.includes(old), 'the path of 91 days ago is gone');
    assert.ok(left.includes(young), 'the path of 80 days ago stays');
  });

  // ---- 5. the history -----------------------------------------------------------------------------------------------------------------------

  await check('the history says which trips have a detailed path and can be narrowed by the driver and by the direction (morning, afternoon)', async () => {
    setClock(ids.closedAt + 3 * 86_400_000 + 60_000);
    const day = (await one('SELECT service_date FROM khotwa_bus_trips WHERE id = ?', ids.trip)).service_date;
    const history = await call(op(), `/api/bus?track=history&from=${day}&to=${day}`);
    assert.equal(history.status, 200, history.text);
    const mine = history.json.trips.find((trip) => trip.tripId === ids.trip);
    assert.deepEqual([mine.detailed, mine.replayable, mine.direction], [true, true, 'to_school']);
    const driverId = busStaffId(A, 'driver');
    const byDriver = await call(op(), `/api/bus?track=history&from=2026-12-01&to=2026-12-31&driver=${driverId}`);
    assert.ok(byDriver.json.trips.length >= 1 && byDriver.json.trips.every((trip) => trip.driver?.id === driverId));
    assert.equal((await call(op(), `/api/bus?track=history&from=2026-12-01&to=2026-12-31&driver=${busStaffId(A, 'escort')}`)).json.trips.length, 0);
    const morning = await call(op(), '/api/bus?track=history&from=2026-12-01&to=2026-12-31&direction=to_school');
    const afternoon = await call(op(), '/api/bus?track=history&from=2026-12-01&to=2026-12-31&direction=from_school');
    assert.ok(morning.json.trips.length >= 1 && morning.json.trips.every((trip) => trip.direction === 'to_school'));
    assert.ok(afternoon.json.trips.length >= 1 && afternoon.json.trips.every((trip) => trip.direction === 'from_school'));
    assert.equal((await call(op(), '/api/bus?track=history&direction=sideways')).status, 400);
    assert.equal((await call(op(), '/api/bus?track=history&driver=a%20b')).status, 400);
    const replay = await call(op(), `/api/bus?track=replay&trip=${ids.trip}`);
    assert.equal(replay.json.replay.detailed, true);
    assert.equal(replay.json.replay.trailKept, true);
  });

  console.log(`bus track: ${checks} checks passed`);
} finally {
  Date.now = realNow;
  await harness.close();
}
