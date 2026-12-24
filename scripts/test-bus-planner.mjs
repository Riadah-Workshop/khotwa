// The route of the day, worked out by the system (lib/bus-planner.ts, lib/bus-fleet.ts, docs/SCHOOL-BUS.md): places in, order out. No database.
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {CLUSTER_M, clusterHomes, distanceM, navigationLegs, orderFrom, pathLength, planRoute, planWith} from '../lib/bus-planner.ts';
import {BUS_MAKES, BUS_TYPES, DOC_FILE_BYTES, SEAT_OPTIONS, cleanExpiry, cleanFleet, docFileProblem, docStatus, fleetTitle, isDocKind, validDay} from '../lib/bus-fleet.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

// A school in the middle of a grid of streets: one degree of latitude is about 111 km, so 0.001 is about 111 metres.
const SCHOOL = {lat: 24.7, lng: 46.7};
const at = (north, east) => ({lat: 24.7 + north * 0.001, lng: 46.7 + east * 0.001});
const rider = (id, north, east, extra = {}) => ({studentId: id, home: at(north, east), absent: false, ...extra});
const permutations = (items) => (items.length <= 1 ? [items] : items.flatMap((item, index) => permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest])));

await check('the distance between two places is the straight line on the earth, in metres', () => {
  assert.equal(Math.round(distanceM({lat: 0, lng: 0}, {lat: 0, lng: 0})), 0);
  assert.ok(Math.abs(distanceM({lat: 24.7, lng: 46.7}, {lat: 24.71, lng: 46.7}) - 1112) < 5);
  assert.ok(Math.abs(distanceM({lat: 0, lng: 0}, {lat: 0, lng: 1}) - 111195) < 100);
  assert.equal(distanceM({lat: 24.7, lng: 46.7}, {lat: 24.8, lng: 46.9}), distanceM({lat: 24.8, lng: 46.9}, {lat: 24.7, lng: 46.7}));
});

await check('children whose places are within 60 metres share a stop, and the order they are given in does not matter', () => {
  const group = [{studentId: 'a', home: at(0, 0)}, {studentId: 'b', home: at(0.2, 0.1)}, {studentId: 'c', home: at(3, 3)}];
  const one = clusterHomes(group);
  const two = clusterHomes([...group].reverse());
  assert.equal(one.length, 2);
  assert.deepEqual(one.map((g) => g.studentIds), two.map((g) => g.studentIds));
  assert.deepEqual(one.find((g) => g.studentIds.includes('a')).studentIds, ['a', 'b']);
  assert.equal(CLUSTER_M, 60);
  assert.equal(clusterHomes([{studentId: 'a', home: at(0, 0)}, {studentId: 'b', home: at(0, 0.7)}], 60).length, 2);
});

await check('the order from the school is a true order of the stops, each once, and no worse than visiting them as given', () => {
  const stops = [at(5, 1), at(1, 0), at(3, 4), at(-2, 2), at(4, -3), at(-4, -1), at(0, 6)];
  const order = orderFrom(SCHOOL, stops);
  assert.deepEqual([...order].sort((a, b) => a - b), stops.map((_, i) => i));
  assert.ok(pathLength([SCHOOL, ...order.map((i) => stops[i])]) <= pathLength([SCHOOL, ...stops]) + 1e-6);
  assert.deepEqual(orderFrom(SCHOOL, []), []);
  assert.deepEqual(orderFrom(SCHOOL, [at(1, 1)]), [0]);
});

await check('the order is close to the best possible: within 15 percent of the shortest path on every small set tried', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 40; round++) {
    const stops = Array.from({length: 6}, () => at(rnd() * 20 - 10, rnd() * 20 - 10));
    const got = pathLength([SCHOOL, ...orderFrom(SCHOOL, stops).map((i) => stops[i])]);
    const best = Math.min(...permutations(stops.map((_, i) => i)).map((perm) => pathLength([SCHOOL, ...perm.map((i) => stops[i])])));
    assert.ok(got <= best * 1.15 + 1e-6, `round ${round}: ${got} against ${best}`);
  }
});

await check('the same children give the same route every time, whatever order they are listed in', () => {
  const riders = [rider('a', 5, 1), rider('b', 1, 0), rider('c', 3, 4), rider('d', -2, 2), rider('e', 4, -3)];
  const one = planRoute({direction: 'to_school', school: SCHOOL, riders});
  const two = planRoute({direction: 'to_school', school: SCHOOL, riders: [...riders].reverse()});
  assert.deepEqual(one, two);
});

await check('a trip to school ends at the nearest stop and the way home starts there: the two are the same stops the other way round', () => {
  const riders = [rider('a', 5, 1), rider('b', 1, 0), rider('c', 3, 4), rider('d', -2, 2)];
  const morning = planRoute({direction: 'to_school', school: SCHOOL, riders});
  const noon = planRoute({direction: 'from_school', school: SCHOOL, riders});
  assert.deepEqual(morning.stops.map((s) => s.studentIds[0]), noon.stops.map((s) => s.studentIds[0]).reverse());
  assert.equal(morning.stops.at(-1).studentIds[0], 'b', 'the nearest child is the last stop before the school');
  assert.equal(noon.stops[0].studentIds[0], 'b');
  assert.deepEqual(morning.stops.map((s) => s.seq), [1, 2, 3, 4]);
  assert.ok(Math.abs(morning.distanceM - noon.distanceM) <= 4, 'the same road both ways');
  // The first leg of the morning has no stop before it; the way home starts from the school.
  assert.equal(morning.stops[0].legM, 0);
  assert.ok(noon.stops[0].legM > 0);
});

await check('a child who is absent leaves no stop, a child with no place is listed for his parent, and siblings share one stop', () => {
  const plan = planRoute({direction: 'to_school', school: SCHOOL, riders: [
    rider('a', 5, 1), rider('b', 1, 0), rider('away', 3, 3, {absent: true}), {studentId: 'lost', home: null, absent: false}, {studentId: 'lost-and-away', home: null, absent: true},
    rider('sis', 5, 1.2),
  ]});
  assert.equal(plan.stops.length, 2);
  assert.deepEqual(plan.stops.flatMap((s) => s.studentIds).sort(), ['a', 'b', 'sis']);
  assert.deepEqual(plan.absent, ['away', 'lost-and-away']);
  assert.deepEqual(plan.noPlace, ['lost']);
  assert.ok(!plan.stops.some((s) => s.studentIds.includes('away')));
});

await check('a day with nobody to pick up is an empty plan, not an error', () => {
  for (const riders of [[], [{studentId: 'x', home: null, absent: false}], [rider('y', 1, 1, {absent: true})]]) {
    const plan = planRoute({direction: 'to_school', school: SCHOOL, riders});
    assert.deepEqual(plan.stops, []);
    assert.equal(plan.distanceM, 0);
    assert.equal(plan.minutes, 0);
  }
});

await check('without the school\'s place the order is worked from the middle of the stops and says so', () => {
  const plan = planRoute({direction: 'to_school', school: null, riders: [rider('a', 5, 1), rider('b', 1, 0), rider('c', 3, 4)]});
  assert.equal(plan.anchor, 'centre');
  assert.equal(plan.stops.length, 3);
  assert.equal(planRoute({direction: 'to_school', school: SCHOOL, riders: [rider('a', 5, 1)]}).anchor, 'school');
});

await check('distance and time are the road distance with the road factor, and each stop has a later time than the one before', () => {
  const plan = planRoute({direction: 'to_school', school: SCHOOL, riders: [rider('a', 6, 0), rider('b', 3, 0)]});
  // 6 → 3 is 333 m of straight line, 3 → school 333 m: about 900 m by road for the two legs.
  assert.ok(plan.distanceM > 850 && plan.distanceM < 950, String(plan.distanceM));
  assert.ok(plan.minutes >= 2 && plan.minutes <= 4, String(plan.minutes));
  assert.ok(plan.stops[1].etaMin >= plan.stops[0].etaMin);
  assert.equal(plan.source, 'offline');
});

await check('a road network is used when it gives a true order, and the offline order is the fallback for everything else', async () => {
  const riders = [rider('a', 5, 1), rider('b', 1, 0), rider('c', 3, 4)];
  const offline = planRoute({direction: 'to_school', school: SCHOOL, riders});
  const make = (answer) => ({name: 'roads', order: async () => (typeof answer === 'function' ? answer() : answer)});
  assert.deepEqual(await planWith(null, {direction: 'to_school', school: SCHOOL, riders}), offline);
  for (const bad of [null, {order: [0, 0, 1]}, {order: [0, 1]}, {order: [0, 1, 7]}, {order: [0, 1, 1.5]}, () => { throw new Error('down'); }, () => Promise.reject(new Error('down'))]) {
    assert.deepEqual(await planWith(make(bad), {direction: 'to_school', school: SCHOOL, riders}), offline, JSON.stringify(typeof bad === 'function' ? 'throws' : bad));
  }
  const good = await planWith(make({order: [2, 0, 1], distanceM: 4321, minutes: 12}), {direction: 'to_school', school: SCHOOL, riders});
  assert.equal(good.source, 'roads');
  assert.equal(good.distanceM, 4321);
  assert.equal(good.minutes, 12);
  assert.equal(good.stops.length, 3);
  assert.equal(good.stops.length, new Set(good.stops.map((s) => s.studentIds[0])).size);
});

await check('the driver\'s links open the phone\'s map with the stops in order, nine waypoints at most, each leg starting where the last ended', () => {
  const places = Array.from({length: 23}, (_, i) => at(i, 0));
  const legs = navigationLegs(places);
  assert.equal(legs.length, 3);
  assert.deepEqual(legs.map((l) => [l.from, l.to]), [[0, 9], [10, 19], [20, 22]]);
  for (const leg of legs) {
    const url = new URL(leg.url);
    assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/');
    assert.equal(url.searchParams.get('travelmode'), 'driving');
    assert.ok((url.searchParams.get('waypoints') ?? '').split('|').filter(Boolean).length <= 9);
  }
  assert.equal(new URL(legs[0].url).searchParams.get('origin'), null);
  assert.equal(new URL(legs[1].url).searchParams.get('origin'), '24.70900,46.70000');
  assert.deepEqual(navigationLegs([]), []);
  assert.equal(navigationLegs([at(1, 1)]).length, 1);
});

await check('a bus is chosen from the lists: make and type together, seats from the type, a plate; an old bus with neither still saves', () => {
  assert.ok(BUS_MAKES.includes('toyota') && BUS_MAKES.includes('hyundai'));
  assert.deepEqual([...BUS_TYPES], ['hiace', 'coaster', 'large_bus']);
  assert.deepEqual(cleanFleet({make: 'toyota', type: 'coaster', seats: 26, plate: ' أ ب ج 1234 '}), {ok: true, fleet: {make: 'toyota', type: 'coaster', seats: 26, plate: 'أ ب ج 1234'}});
  assert.equal(cleanFleet({make: 'toyota', type: 'coaster', seats: 40, plate: 'ABC 123'}).ok, false, 'seats of another type');
  assert.equal(cleanFleet({make: 'toyota', type: 'coaster', seats: 26, plate: 'AB'}).ok, false, 'no plate');
  assert.equal(cleanFleet({make: 'toyota', seats: 26, plate: 'ABC 123'}).ok, false, 'a make without a type');
  assert.equal(cleanFleet({make: 'tesla', type: 'coaster', seats: 26, plate: 'ABC 123'}).ok, false);
  assert.equal(cleanFleet({make: 'toyota', type: 'rocket', seats: 26, plate: 'ABC 123'}).ok, false);
  assert.deepEqual(cleanFleet({name: 'x', make: '', type: '', seats: 30, plate: ''}), {ok: true, fleet: {make: '', type: '', seats: 30, plate: ''}});
  assert.equal(cleanFleet({make: '', type: '', seats: 101, plate: ''}).ok, false);
  assert.equal(cleanFleet({make: '', type: '', seats: 1.5, plate: ''}).ok, false);
  for (const type of BUS_TYPES) for (const seats of SEAT_OPTIONS[type]) assert.ok(cleanFleet({make: 'hyundai', type, seats, plate: 'ABC 123'}).ok, `${type} ${seats}`);
  assert.equal(fleetTitle('toyota', 'coaster', 'en'), 'Toyota Coaster (midi bus)');
  assert.equal(fleetTitle('', '', 'ar'), '');
});

await check('a paper: the file is one PDF or JPG of at most 2 MB, and each paper belongs to a bus or to a driver', () => {
  assert.equal(docFileProblem('application/pdf', 1000), null);
  assert.equal(docFileProblem('image/jpeg', DOC_FILE_BYTES), null);
  assert.equal(docFileProblem('image/jpeg', DOC_FILE_BYTES + 1), 'file_big');
  assert.equal(docFileProblem('image/png', 1000), 'file_type');
  assert.equal(docFileProblem('', 1000), 'file_type');
  assert.equal(docFileProblem('application/pdf', 0), 'no_file');
  assert.ok(isDocKind('bus', 'inspection') && isDocKind('bus', 'bus_license') && isDocKind('driver', 'iqama') && isDocKind('driver', 'driver_license'));
  assert.ok(!isDocKind('bus', 'iqama') && !isDocKind('driver', 'inspection') && !isDocKind('driver', 'x'));
});

await check('the day a paper expires: a real day, and where it stands today (valid, ending soon, expired, missing)', () => {
  const today = '2026-12-24';
  assert.ok(validDay('2026-02-28') && !validDay('2026-02-30') && !validDay('2027-13-01') && !validDay('2027-00-10') && !validDay('26-1-1') && !validDay(null) && !validDay('2026-12-24T00:00'));
  assert.equal(cleanExpiry('2027-06-01', today), '2027-06-01');
  assert.equal(cleanExpiry('2025-01-01', today), '2025-01-01', 'a paper that has expired is still kept on record');
  assert.equal(cleanExpiry('1999-12-31', today), null);
  assert.equal(cleanExpiry('2050-01-01', today), null);
  assert.equal(cleanExpiry('soon', today), null);
  assert.deepEqual(docStatus('2027-06-01', today), {status: 'valid', daysLeft: 159});
  assert.deepEqual(docStatus('2027-01-23', today), {status: 'soon', daysLeft: 30});
  assert.deepEqual(docStatus('2027-01-24', today), {status: 'valid', daysLeft: 31});
  assert.deepEqual(docStatus('2026-12-24', today), {status: 'soon', daysLeft: 0}, 'valid through the last day');
  assert.deepEqual(docStatus('2026-12-23', today), {status: 'expired', daysLeft: -1});
  assert.deepEqual(docStatus(null, today), {status: 'missing', daysLeft: null});
  assert.deepEqual(docStatus('', today), {status: 'missing', daysLeft: null});
});

console.log(`bus planner: ${checks} checks passed`);
