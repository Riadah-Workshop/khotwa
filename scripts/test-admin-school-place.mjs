// Where each school is, for its transport: the system administrator's list and map (lib/school-place-search.ts, lib/bus-company.ts, app/api/admin/bus-school-place, docs/SCHOOL-BUS.md
// «Where the school is»), through the real gateway, the real route and a real database.
//   1. Finding a place: coordinates and map links are read without any lookup; a name is looked up (only the words typed, Saudi Arabia only, one a second); a failed lookup is not an error
//   2. The list: every real school, none for the legacy MAIN section, with its place or none and how many buses it runs
//   3. Saving: one school, a place inside the region only; the fee and the speed limit of the row are kept; the school's own transport office sees it
//   4. Who may not, a site that is not ours, and bad input that changes nothing
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {createHarness} from './support/school-harness.mjs';
import {searchPlaces, SEARCH_LIMITS} from '../lib/school-place-search.ts';
import {companyOf, setMonthlyFee} from '../lib/bus-company.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };

// ---- 1. Finding a place (no database) ------------------------------------------------------------------------------------------------------------
const answerOf = (rows, {ok = true} = {}) => async () => new Response(JSON.stringify(rows), {status: ok ? 200 : 503, headers: {'content-type': 'application/json'}});
const NO_WAIT = {sleep: async () => {}, nowMs: () => 1_000_000};

await check('coordinates and long map links are read here, with no lookup at all', async () => {
  let called = 0;
  const fetcher = async () => { called += 1; return new Response('[]'); };
  for (const text of ['24.7136, 46.6753', 'https://www.google.com/maps/@24.7136,46.6753,15z', 'https://www.openstreetmap.org/?mlat=24.7136&mlon=46.6753#map=17/24.7/46.6', 'https://maps.apple.com/?ll=24.7136,46.6753']) {
    const found = await searchPlaces(text, {fetcher, ...NO_WAIT});
    assert.equal(found.from, 'text', text);
    assert.deepEqual([found.results.length, found.results[0].lat, found.results[0].lng], [1, 24.7136, 46.6753], text);
  }
  assert.equal(called, 0, 'nothing left the server');
});

await check('too short, not text, and a place outside the region are not looked up or kept', async () => {
  let called = 0;
  const fetcher = async () => { called += 1; return new Response('[]'); };
  for (const text of ['', 'ab', '  a ', null, 12, {}]) assert.deepEqual(await searchPlaces(text, {fetcher, ...NO_WAIT}), {from: 'none', results: []}, String(text));
  assert.equal(called, 0);
  // (0, 0) and a swapped pair are the typos the box exists for: they are not a place, so the words are looked up as a name and found nothing.
  const swapped = await searchPlaces('46.6753, 24.7136', {fetcher: answerOf([]), ...NO_WAIT});
  assert.deepEqual([swapped.from, swapped.results.length], ['search', 0]);
});

await check('a name is looked up with only the words typed, in Saudi Arabia, saying who asks; the answer is cleaned', async () => {
  const seen = [];
  const rows = [
    {lat: '24.71361', lon: '46.67531', display_name: '  مدرسة   الأمل الابتدائية،  حي الورود، الرياض  '},
    {lat: '24.71361', lon: '46.67531', display_name: 'the same place again'},
    {lat: '0', lon: '0', display_name: 'nowhere'},
    {lat: 'x', lon: '46', display_name: 'not a number'},
    null, 'text', {lat: '21.5', lon: '39.2'},
    {lat: '24.8', lon: '46.7', display_name: 'ن'.repeat(400)},
  ];
  const fetcher = async (url, init) => { seen.push({url: String(url), init}); return answerOf(rows)(); };
  const found = await searchPlaces('  مدرسة الأمل   الرياض ', {fetcher, ...NO_WAIT});
  assert.equal(found.from, 'search');
  assert.deepEqual(found.results.map((item) => [item.lat, item.lng]), [[24.71361, 46.67531], [21.5, 39.2], [24.8, 46.7]], 'a repeat, (0, 0), a bad number and junk rows are dropped');
  assert.equal(found.results[0].name, 'مدرسة الأمل الابتدائية، حي الورود، الرياض');
  assert.equal(found.results[1].name, '21.5, 39.2', 'a row with no name is called by its coordinates');
  assert.equal(found.results[2].name.length, SEARCH_LIMITS.nameChars);
  assert.equal(seen.length, 1);
  const url = new URL(seen[0].url);
  assert.equal(url.origin + url.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.deepEqual([url.searchParams.get('countrycodes'), url.searchParams.get('q'), url.searchParams.get('limit'), url.searchParams.get('format')], ['sa', 'مدرسة الأمل الرياض', String(SEARCH_LIMITS.results), 'jsonv2']);
  assert.deepEqual([...url.searchParams.keys()].sort(), ['accept-language', 'countrycodes', 'format', 'limit', 'q'], 'nothing else rides along');
  assert.match(seen[0].init.headers['User-Agent'], /Khotwa/);
  assert.equal(seen[0].init.headers.cookie, undefined);
});

await check('no more than six places come back, and a long query is cut', async () => {
  const rows = Array.from({length: 20}, (_, index) => ({lat: String(24 + index / 100), lon: '46.7', display_name: `place ${index}`}));
  let url = '';
  const found = await searchPlaces('x'.repeat(500), {fetcher: async (address) => { url = String(address); return answerOf(rows)(); }, ...NO_WAIT});
  assert.equal(found.results.length, SEARCH_LIMITS.results);
  assert.equal(new URL(url).searchParams.get('q').length, SEARCH_LIMITS.maxChars);
});

await check('a lookup that fails, is refused, is not a list, or is too slow is «unavailable», never an error', async () => {
  for (const fetcher of [async () => { throw new Error('down'); }, answerOf([], {ok: false}), async () => new Response('{"error":1}'), async () => new Response('not json')]) {
    assert.deepEqual(await searchPlaces('مدرسة النور جدة', {fetcher, ...NO_WAIT}), {from: 'search', results: [], unavailable: true});
  }
  const slow = await searchPlaces('مدرسة النور جدة', {fetcher: (_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))), ...NO_WAIT, timeoutMs: 30});
  assert.equal(slow.unavailable, true);
});

await check('lookups are spaced a second apart, one after another', async () => {
  const waits = [];
  let now = 5_000_000;
  const options = {fetcher: answerOf([]), nowMs: () => now, sleep: async (ms) => { waits.push(ms); now += ms; }};
  await searchPlaces('مدرسة الأولى', options);
  await searchPlaces('مدرسة الثانية', options);
  now += 400;
  await searchPlaces('مدرسة الثالثة', options);
  now += 5000;
  await searchPlaces('مدرسة الرابعة', options);
  assert.deepEqual(waits, [SEARCH_LIMITS.spacingMs, SEARCH_LIMITS.spacingMs - 400], 'the first and the one after a long pause do not wait; the quick ones wait for their turn');
});

// ---- 2-4. The route ------------------------------------------------------------------------------------------------------------------------------
const harness = await createHarness({officers: true, bus: true});
const realFetch = globalThis.fetch;
const lookups = [];
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith('https://nominatim.openstreetmap.org/')) return realFetch(input, init);
  lookups.push(url);
  return new Response(JSON.stringify([{lat: '24.7136', lon: '46.6753', display_name: 'مدرسة الورود، الرياض'}]), {status: 200, headers: {'content-type': 'application/json'}});
};
try {
  const {sessions, serve, gate, DB, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const admin = () => sessions.admin.default;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const list = async () => (await call(admin(), '/api/admin/bus-school-place')).json.schools;
  const save = (body, cookie = admin(), headers) => quiet(() => call(cookie, '/api/admin/bus-school-place', {method: 'POST', body, headers}));
  const placeRow = (schoolId) => one('SELECT school_lat, school_lng FROM khotwa_bus_settings WHERE school_id = ?', schoolId);

  const now = '2026-12-26T08:00:00.000Z';
  await DB.prepare("INSERT INTO khotwa_buses(id, school_id, name, plate, capacity, active, created_at) VALUES('bus-x1', ?, 'الأول', '', 20, 1, ?), ('bus-x2', ?, 'الثاني', '', 20, 0, ?)").bind(A.id, now, A.id, now).run();

  await check('the list has every real school, not the legacy MAIN section, each with no place and its buses', async () => {
    const schools = await list();
    assert.ok(schools.length >= 2);
    assert.ok(!schools.some((school) => school.id === 'default'), 'MAIN is not a school');
    for (const school of [A, B]) {
      const row = schools.find((item) => item.id === school.id);
      assert.ok(row, school.id);
      assert.equal(row.place, null);
      assert.equal(row.active, true);
      assert.equal(typeof row.buses, 'number');
    }
    assert.deepEqual([schools.find((item) => item.id === A.id).buses, schools.find((item) => item.id === B.id).buses], [1, 0], 'only buses in use are counted');
    assert.deepEqual(Object.keys(schools[0]).sort(), ['active', 'buses', 'city', 'id', 'name', 'place', 'region']);
  });

  await check('the administrator searches by coordinates (nothing leaves) and by name (one lookup), and a name nobody can look up gives an empty list', async () => {
    const before = lookups.length;
    const text = await call(admin(), `/api/admin/bus-school-place?${new URLSearchParams({q: '24.7136, 46.6753'})}`);
    assert.deepEqual([text.status, text.json.from, text.json.results.length], [200, 'text', 1]);
    assert.equal(lookups.length, before, 'no lookup for coordinates');
    const named = await call(admin(), `/api/admin/bus-school-place?${new URLSearchParams({q: 'مدرسة الورود الرياض'})}`);
    assert.deepEqual([named.status, named.json.from, named.json.results[0].name], [200, 'search', 'مدرسة الورود، الرياض']);
    assert.equal(lookups.length, before + 1);
    assert.equal(new URL(lookups.at(-1)).searchParams.get('q'), 'مدرسة الورود الرياض');
    const none = await call(admin(), '/api/admin/bus-school-place?q=ab');
    assert.deepEqual([none.status, none.json.from, none.json.results], [200, 'none', []]);
  });

  await check('saving a place keeps it, rounded, for that school only, and the school\'s own transport office sees it', async () => {
    assert.equal(await placeRow(A.id), undefined);
    const saved = await save({schoolId: A.id, lat: 24.713612345, lng: 46.675312345});
    assert.deepEqual([saved.status, saved.json.ok, saved.json.place], [200, true, {lat: 24.71361, lng: 46.67531}]);
    assert.deepEqual(await placeRow(A.id), {school_lat: 24.71361, school_lng: 46.67531});
    assert.equal(await placeRow(B.id), undefined, 'the other school was not touched');
    assert.deepEqual((await list()).find((item) => item.id === A.id).place, {lat: 24.71361, lng: 46.67531});
    assert.deepEqual((await companyOf(DB, A.id)).school, {lat: 24.71361, lng: 46.67531}, 'the route planner reads the same place');
    assert.deepEqual((await call(sessions.bus.operator.a, '/api/bus')).json.company.school, {lat: 24.71361, lng: 46.67531}, 'the school\'s transport manager sees it on his page');
  });

  await check('changing it again replaces it, and the monthly fee and the speed limit of the row stay', async () => {
    await setMonthlyFee(DB, {schoolId: A.id, fee: 150, actor: {id: 'x', name: 'x'}, nowIso: '2026-12-26T10:00:00Z'});
    await DB.prepare('UPDATE khotwa_bus_settings SET speed_limit_kmh = 70 WHERE school_id = ?').bind(A.id).run();
    assert.equal((await save({schoolId: A.id, lat: 24.8, lng: 46.7})).status, 200);
    assert.deepEqual(await one('SELECT school_lat, school_lng, monthly_fee_sar, speed_limit_kmh FROM khotwa_bus_settings WHERE school_id = ?', A.id), {school_lat: 24.8, school_lng: 46.7, monthly_fee_sar: 150, speed_limit_kmh: 70});
    assert.equal((await save({schoolId: B.id, lat: 21.5, lng: 39.2})).status, 200, 'a school with no settings row gets one');
    assert.deepEqual(await placeRow(B.id), {school_lat: 21.5, school_lng: 39.2});
    assert.equal((await one('SELECT speed_limit_kmh FROM khotwa_bus_settings WHERE school_id = ?', B.id)).speed_limit_kmh, 80, 'and the default limit');
  });

  await check('a bad school or a bad place is refused and changes nothing', async () => {
    const before = await rows('SELECT school_id, school_lat, school_lng FROM khotwa_bus_settings ORDER BY school_id');
    for (const schoolId of ['nope', 'default', '../x', 'a b', '', null, 5, A.id + 'x']) assert.equal((await save({schoolId, lat: 24.7, lng: 46.7})).status, 404, String(schoolId));
    assert.equal((await save({lat: 24.7, lng: 46.7})).status, 404, 'no school named');
    for (const [lat, lng] of [[0, 0], [46.7, 24.7], [24.7, 100], [95, 46], ['24.7', '46.7'], [null, null], [undefined, undefined], [Number.NaN, 46], [24.7, undefined]]) {
      const refused = await save({schoolId: A.id, lat, lng});
      assert.deepEqual([refused.status, refused.json?.problem], [400, 'bad_place'], JSON.stringify([lat, lng]));
    }
    assert.equal((await save([1, 2])).status, 400);
    assert.equal((await quiet(() => serve(admin(), '/api/admin/bus-school-place', {method: 'POST', body: undefined}))).status, 403, 'a body that is not JSON is not allowed');
    assert.deepEqual(await rows('SELECT school_id, school_lat, school_lng FROM khotwa_bus_settings ORDER BY school_id'), before);
  });

  await check('nobody but the system administrator may read, search or save, and a site that is not ours may not save', async () => {
    const who = {deputy: sessions.deputy.a, manager: sessions.manager.a, operator: sessions.bus.operator.a, driver: sessions.bus.driver.a, parent: sessions.parent.a, nobody: ''};
    for (const [name, cookie] of Object.entries(who)) {
      assert.equal((await gate(cookie, '/api/admin/bus-school-place')).allowed, false, `${name} GET`);
      assert.equal((await gate(cookie, '/api/admin/bus-school-place', {method: 'POST'})).allowed, false, `${name} POST`);
      assert.notEqual((await call(cookie, '/api/admin/bus-school-place?q=مدرسة الورود')).status, 200, `${name} search`);
      assert.notEqual((await save({schoolId: A.id, lat: 24.9, lng: 46.9}, cookie)).status, 200, `${name} save`);
    }
    for (const [name, cookie] of Object.entries({admin: admin(), adminInSchool: sessions.admin.a})) assert.equal((await gate(cookie, '/api/admin/bus-school-place')).allowed, true, name);
    const foreign = await save({schoolId: A.id, lat: 24.9, lng: 46.9}, admin(), {origin: 'https://evil.example'});
    assert.equal(foreign.status, 403);
    assert.deepEqual(await placeRow(A.id), {school_lat: 24.8, school_lng: 46.7}, 'nothing was saved');
  });

  console.log(`admin school place: ${checks} checks passed`);
} finally {
  globalThis.fetch = realFetch;
  await harness.close();
}
