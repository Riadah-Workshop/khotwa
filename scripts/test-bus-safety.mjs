// How safely a bus trip was driven (lib/bus-safety.ts, docs/SCHOOL-BUS.md): the events found in the points a phone sent, the score, the bands, the limit and the ranking of drivers.
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {BAND_TEXT, KIND_TEXT, SAFETY, analyseTrip, bandOf, cleanLimit, distanceText, durationText, eventLine, isLimit, rankDrivers, summarise} from '../lib/bus-safety.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

const T0 = Date.parse('2026-12-24T04:00:00Z');
const at = (sec) => new Date(T0 + sec * 1000).toISOString();
// One degree of latitude is about 111 km: a bus at 36 km/h (10 m/s) moves 100 m in 10 s, which is 0.0009 degrees.
const DEG = 1 / 111_195;
/** A straight drive north: `speeds` in km/h, one point every `step` seconds, the position following the speed. */
function drive(speeds, {step = 10, from = 0, lat = 24.7, lng = 46.7, report = true} = {}) {
  const points = [];
  let north = lat;
  speeds.forEach((kmh, index) => {
    if (index) north += ((kmh / 3.6) * step) * DEG;
    points.push({lat: north, lng, at: at(from + index * step), speedKmh: report ? kmh : null});
  });
  return points;
}
const steady = (kmh, count) => Array.from({length: count}, () => kmh);

await check('the limit is a whole number between 30 and 120, and anything else is the default of 80', () => {
  assert.equal(SAFETY.defaultLimitKmh, 80);
  assert.equal(cleanLimit(60), 60);
  assert.equal(cleanLimit('70'), 70);
  assert.equal(cleanLimit(79.6), 80);
  for (const bad of [0, 29, 121, 400, -5, NaN, Infinity, null, undefined, '', 'fast', {}, []]) assert.equal(cleanLimit(bad), 80, String(bad));
  assert.ok(isLimit(30) && isLimit(120) && isLimit(80));
  for (const bad of [29, 121, 70.5, '70', null, NaN]) assert.equal(isLimit(bad), false, String(bad));
});

await check('a calm trip has no events, a perfect score and the excellent band', () => {
  const report = analyseTrip({points: drive(steady(50, 30))});
  assert.deepEqual(report.events, []);
  assert.equal(report.score, 100);
  assert.equal(report.band, 'excellent');
  assert.equal(report.maxSpeedKmh, 50);
  assert.equal(report.points, 30);
  assert.equal(report.trackedSec, 290);
  assert.ok(Math.abs(report.distanceM - (50 / 3.6) * 290) < 25, `distance ${report.distanceM}`);
  assert.equal(report.movingAvgKmh, 50);
});

await check('speeding is an episode: how long, how fast, and minor / moderate / severe by how far above the limit', () => {
  // 85 km/h (5 over), 95 (15 over), 110 (30 over): one episode each, apart.
  const make = (peak) => analyseTrip({points: drive([60, 60, 60, peak, peak, ...steady(60, 10)])});
  const minor = make(85); const moderate = make(95); const severe = make(110);
  for (const [report, severity, cost] of [[minor, 'minor', 3], [moderate, 'moderate', 8], [severe, 'severe', 15]]) {
    assert.equal(report.events.length, 1);
    assert.equal(report.events[0].kind, 'overspeed');
    assert.equal(report.events[0].severity, severity);
    assert.equal(report.events[0].durationSec, 10);
    assert.equal(report.penalties.overspeed, cost);
    assert.equal(report.score, 100 - cost);
  }
  assert.equal(severe.events[0].speedKmh, 110);
  assert.equal(severe.counts.severeOverspeed, 1);
  assert.equal(minor.counts.severeOverspeed, 0);
  // Exactly the limit is not speeding.
  assert.equal(analyseTrip({points: drive([80, 80, 80, 80, 80, 80, 80])}).events.length, 0);
  // The school's own limit is used.
  assert.equal(analyseTrip({points: drive(steady(70, 12)), limitKmh: 60}).events.length, 1);
  assert.equal(analyseTrip({points: drive(steady(70, 12)), limitKmh: 60}).limitKmh, 60);
});

await check('one point over the limit is a GPS jump unless it is far over; far-apart stretches are separate episodes', () => {
  assert.equal(analyseTrip({points: drive([60, 60, 60, 90, 60, 60, 60, 60])}).events.length, 0, 'one point 10 over');
  assert.equal(analyseTrip({points: drive([60, 60, 60, 110, 60, 60, 60, 60])}).events.length, 1, 'one point 30 over is counted');
  const twice = analyseTrip({points: drive([60, 95, 95, 60, 60, 60, 95, 95, 60, 60, 60])});
  assert.equal(twice.counts.overspeed, 2);
  assert.equal(twice.penalties.overspeed, 16);
});

await check('the cost of speeding stops at 50, so one very bad trip is a low score but never below zero', () => {
  const report = analyseTrip({points: drive(Array.from({length: 60}, (_, index) => (index % 3 === 0 ? 60 : 130)))});
  assert.equal(report.penalties.overspeed, SAFETY.cap.overspeed);
  assert.ok(report.score >= 0 && report.score <= 100 - SAFETY.cap.overspeed + 0, `score ${report.score}`);
  assert.equal(bandOf(report.score), 'risk');
});

await check('a very sudden change of speed between two points is flagged, and an ordinary stop is not', () => {
  // 80 -> 5 in ten seconds: 75 km/h, 2.1 m/s2.
  const brake = analyseTrip({points: drive([75, 75, 75, 5, 5, 40, 50, 50, 50, 50])});
  const sudden = brake.events.filter((event) => event.kind === 'sudden_brake');
  assert.equal(sudden.length, 1);
  assert.equal(sudden[0].fromKmh, 75); assert.equal(sudden[0].toKmh, 5);
  assert.equal(sudden[0].severity, 'severe');
  assert.equal(brake.penalties.sudden, 4);
  // 50 -> 15 in ten seconds is an ordinary approach to a stop (1 m/s2): no flag.
  assert.equal(analyseTrip({points: drive([50, 50, 50, 15, 15, 40, 50, 50, 50, 50])}).events.length, 0);
  // Speeding up the same way is flagged as such.
  const up = analyseTrip({points: drive([5, 5, 5, 70, 70, 70, 70, 70, 70])});
  assert.equal(up.events.filter((event) => event.kind === 'sudden_accel').length, 1);
  // Two points a minute apart say nothing about braking.
  assert.equal(analyseTrip({points: [...drive([75, 75, 75, 75]), ...drive([5, 5, 5, 5, 5], {from: 90, lat: 24.71})]}).events.filter((event) => event.kind === 'sudden_brake').length, 0);
});

await check('the speed is worked out from the move when the phone gave none', () => {
  const report = analyseTrip({points: drive(steady(100, 12), {report: false}), limitKmh: 80});
  assert.equal(report.counts.overspeed, 1, 'a hundred km/h worked out from distance is speeding');
  assert.ok(report.maxSpeedKmh >= 99 && report.maxSpeedKmh <= 101, `max ${report.maxSpeedKmh}`);
  // A jump of a thousand km/h is a GPS error and is not believed.
  const jump = [...drive(steady(50, 6)), {lat: 24.9, lng: 46.7, at: at(60), speedKmh: null}, ...drive(steady(50, 6), {from: 70, lat: 24.9})];
  assert.equal(analyseTrip({points: jump}).events.filter((event) => event.kind === 'overspeed').length, 0);
});

await check('a long stop away from every place of the route is a stop to ask about; near a stop, at the start or at the end it is not', () => {
  const stopped = [...drive(steady(40, 6)), ...drive(steady(0, 36), {from: 60, lat: 24.7 + (5 * 10 * (40 / 3.6) * DEG)}), ...drive(steady(40, 6), {from: 420, lat: 24.7 + (5 * 10 * (40 / 3.6) * DEG)})];
  const where = {lat: stopped[8].lat, lng: stopped[8].lng};
  // The route has places, none near: a moderate event that costs 5.
  const judged = analyseTrip({points: stopped, knownPlaces: [{lat: 24.8, lng: 46.8}]});
  const stops = judged.events.filter((event) => event.kind === 'long_stop');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].severity, 'moderate');
  assert.ok(stops[0].durationSec >= SAFETY.stopMinSec);
  assert.equal(judged.penalties.stops, 5);
  assert.equal(judged.stopsJudged, true);
  // The route has a place right there: a pick-up stop, nothing to ask.
  assert.equal(analyseTrip({points: stopped, knownPlaces: [where]}).events.filter((event) => event.kind === 'long_stop').length, 0);
  // The route has no places: the stop is listed for information and costs nothing.
  const unknown = analyseTrip({points: stopped});
  assert.equal(unknown.stopsJudged, false);
  assert.equal(unknown.events.filter((event) => event.kind === 'long_stop')[0].severity, 'info');
  assert.equal(unknown.penalties.stops, 0);
  // Waiting at the start of the trip, and parking at its end, are not stops on the way.
  assert.equal(analyseTrip({points: [...drive(steady(0, 36)), ...drive(steady(40, 8), {from: 360, lat: 24.7})], knownPlaces: [{lat: 24.8, lng: 46.8}]}).events.length, 0);
  assert.equal(analyseTrip({points: [...drive(steady(40, 8)), ...drive(steady(0, 36), {from: 80, lat: 24.7 + (70 * (40 / 3.6) * 10 * DEG / 10 * 1)})], knownPlaces: [{lat: 24.8, lng: 46.8}]}).events.filter((event) => event.kind === 'long_stop').length, 0);
  // Under five minutes is not long.
  assert.equal(analyseTrip({points: [...drive(steady(40, 6)), ...drive(steady(0, 20), {from: 60, lat: 24.7 + (5 * 10 * (40 / 3.6) * DEG)}), ...drive(steady(40, 6), {from: 260, lat: 24.7 + (5 * 10 * (40 / 3.6) * DEG)})], knownPlaces: [{lat: 24.8, lng: 46.8}]}).events.length, 0);
});

await check('a stretch with no points is a gap in the tracking: between points, before the first, and after the last of a closed trip', () => {
  const between = [...drive(steady(40, 6)), ...drive(steady(40, 6), {from: 60 + 200, lat: 24.7 + (6 * 10 * (40 / 3.6) * DEG)})];
  const one = analyseTrip({points: between});
  assert.equal(one.events.filter((event) => event.kind === 'gap').length, 1);
  assert.equal(one.events.find((event) => event.kind === 'gap').durationSec, 210);
  assert.equal(one.penalties.gaps, 2);
  const span = analyseTrip({points: drive(steady(40, 12)), startMs: T0 - 300_000, endMs: T0 + 110_000 + 400_000});
  assert.equal(span.counts.gap, 2, 'the phone sent nothing for five minutes before the first point and for six after the last');
  assert.equal(analyseTrip({points: drive(steady(40, 12)), startMs: T0 - 60_000, endMs: T0 + 110_000 + 60_000}).counts.gap, 0);
  assert.equal(analyseTrip({points: drive(steady(40, 12))}).counts.gap, 0, 'an open trip has no end to measure to');
});

await check('too few points give no score instead of a fair-looking one', () => {
  for (const points of [[], drive([50]), drive(steady(50, 5)), drive(steady(50, 9), {step: 500})]) {
    const report = analyseTrip({points});
    assert.equal(report.score, null, String(points.length));
    assert.equal(report.band, 'unknown');
  }
  assert.equal(analyseTrip({points: drive(steady(50, 14))}).score, 100);
});

await check('points in any order, repeated or with a bad time are tidied before they are read', () => {
  const points = drive(steady(50, 14));
  const shuffled = [...points.slice(5), ...points.slice(0, 5), points[3], {lat: 24.7, lng: 46.7, at: 'not a time', speedKmh: 50}, {lat: NaN, lng: 46.7, at: at(5), speedKmh: 50}];
  const a = analyseTrip({points}); const b = analyseTrip({points: shuffled});
  assert.equal(b.points, a.points);
  assert.equal(b.distanceM, a.distanceM);
  assert.equal(b.score, a.score);
});

await check('the score is 100 minus the capped costs, and the bands are 90, 75 and 60', () => {
  assert.equal(SAFETY.weight.minor + SAFETY.weight.moderate + SAFETY.weight.severe, 26);
  assert.deepEqual([100, 90, 89, 75, 74, 60, 59, 0].map(bandOf), ['excellent', 'excellent', 'good', 'good', 'watch', 'watch', 'risk', 'risk']);
  assert.equal(bandOf(null), 'unknown');
  for (const band of Object.keys(BAND_TEXT)) assert.ok(BAND_TEXT[band].ar && BAND_TEXT[band].en, band);
  for (const kind of Object.keys(KIND_TEXT)) assert.ok(KIND_TEXT[kind].ar && KIND_TEXT[kind].en, kind);
  // Everything at once: all four costs at their caps leave 100 - 50 - 30 - 15 - 10 = -5, which is shown as 0.
  const total = SAFETY.cap.overspeed + SAFETY.cap.sudden + SAFETY.cap.stops + SAFETY.cap.gaps;
  assert.equal(total, 105);
});

await check('the events are in time order and each says what and where', () => {
  const points = drive([60, 60, 95, 95, 60, 60, 75, 5, 5, 50, 50, 50, 50]);
  const report = analyseTrip({points});
  assert.deepEqual(report.events.map((event) => event.kind), ['overspeed', 'sudden_brake']);
  for (const event of report.events) {
    assert.ok(Number.isFinite(event.lat) && Number.isFinite(event.lng) && Date.parse(event.at) <= Date.parse(event.endAt));
    assert.ok(eventLine(event, report.limitKmh).length > 5 && eventLine(event, report.limitKmh, true).length > 5);
  }
  assert.match(eventLine(report.events[0], 80), /95/);
  assert.match(eventLine(report.events[1], 80, true), /75 → 5/);
});

await check('a driver is the mean of the scored trips, and the ranking puts the one who needs a look first', () => {
  const trip = (id, driverId, driverName, score, extra = {}) => ({tripId: id, day: '2026-12-24', busId: 'b', busName: 'باص ١', driverId, driverName, score, distanceM: 10_000, maxSpeedKmh: 70, overspeed: 0, severeOverspeed: 0, sudden: 0, unplannedStop: 0, gap: 0, ...extra});
  const rows = [trip('1', 'a', 'أحمد', 100), trip('2', 'a', 'أحمد', 90), trip('3', 'b', 'خالد', 60, {severeOverspeed: 2, overspeed: 3, maxSpeedKmh: 120}), trip('4', 'c', 'سعد', null), trip('5', '', 'غير معروف', 10)];
  const mean = summarise(rows.slice(0, 2));
  assert.equal(mean.score, 95); assert.equal(mean.band, 'excellent'); assert.equal(mean.trips, 2); assert.equal(mean.distanceM, 20_000);
  const noScore = summarise([trip('4', 'c', 'سعد', null)]);
  assert.equal(noScore.score, null); assert.equal(noScore.scored, 0); assert.equal(noScore.trips, 1); assert.equal(noScore.band, 'unknown');
  const ranked = rankDrivers(rows);
  assert.deepEqual(ranked.map((row) => row.driverName), ['خالد', 'أحمد', 'سعد'], 'lowest first, the driver with no score last, a trip with no driver not ranked');
  assert.equal(ranked[0].severeOverspeed, 2); assert.equal(ranked[0].maxSpeedKmh, 120); assert.deepEqual(ranked[0].busNames, ['باص ١']);
  assert.deepEqual(rankDrivers([]), []);
  assert.equal(summarise([]).score, null);
});

await check('lengths and times read well in both languages', () => {
  assert.equal(distanceText(350), '350 م'); assert.equal(distanceText(12_449), '12.4 كم'); assert.equal(distanceText(12_449, true), '12.4 km');
  assert.equal(durationText(45), '45 ث'); assert.equal(durationText(250), '4 د 10 ث'); assert.equal(durationText(250, true), '4 min 10 s'); assert.equal(durationText(3900), '1 س 5 د');
});

console.log(`bus safety: ${checks} checks passed`);
