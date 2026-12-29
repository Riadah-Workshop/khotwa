// The pure parts of the second-by-second replay and of the history dates (lib/bus-playback.ts, lib/bus-history-range.ts): where the bus was at any time, the clock at 1× … 60×,
// how new points are added, how many points are drawn, which dates may be asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {runner} from './support/checks.mjs';
import {PLAYBACK, PLAYBACK_SPEEDS, advance, appendSamples, clockText, drawn, gapsOf, indexAt, positionAt, secondsText, toSamples} from '../lib/bus-playback.ts';
import {TRACK} from '../lib/bus-track.ts';
import {HISTORY_MAX_DAYS, RANGE_PRESETS, chooseRange, earliestDay} from '../lib/bus-history-range.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const T0 = Date.UTC(2026, 11, 29, 3, 0, 0); // 06:00 in Riyadh
const line = (n, step = 1000, from = T0) => Array.from({length: n}, (_, i) => [from + i * step, 24.7 + i * 0.0001, 46.7 + i * 0.0002, 40 + (i % 5), (i * 2) % 360]);

await check('the rows of the server become points, and anything that is not a row is left out', () => {
  const samples = toSamples([...line(3), [1, 2], 'x', [T0, 'a', 1], [T0 + 5000, 24.7, 46.7, null, null]]);
  assert.equal(samples.length, 4);
  assert.deepEqual(samples[3], {at: T0 + 5000, lat: 24.7, lng: 46.7, kmh: null, heading: null});
  assert.deepEqual(samples[0], {at: T0, lat: 24.7, lng: 46.7, kmh: 40, heading: 0});
});

await check('new points are added after the last one held, in order, and a repeated or older point adds nothing', () => {
  const have = toSamples(line(5));
  assert.equal(appendSamples(have, []), have, 'nothing new: the same list');
  assert.equal(appendSamples(have, have.slice(2)), have, 'only points already held: the same list');
  const more = appendSamples(have, toSamples(line(4, 1000, T0 + 4000).reverse()));
  assert.deepEqual(more.map((point) => point.at), [0, 1, 2, 3, 4, 5, 6, 7].map((i) => T0 + i * 1000), 'the repeated point was dropped, the rest sorted');
  assert.equal(have.length, 5, 'the list held is not changed');
});

await check('the point at or before a time is found by halving: before the first -1, on a point, between two, after the last', () => {
  const samples = toSamples(line(100));
  assert.equal(indexAt(samples, T0 - 1), -1);
  assert.equal(indexAt(samples, T0), 0);
  assert.equal(indexAt(samples, T0 + 49_999), 49);
  assert.equal(indexAt(samples, T0 + 50_000), 50);
  assert.equal(indexAt(samples, T0 + 10_000_000), 99);
  assert.equal(indexAt([], T0), -1);
});

await check('the bus is drawn between two close points, held at the first across a break in the path, and on the first point before the trip', () => {
  const samples = toSamples([[T0, 24.7, 46.7, 30, 90], [T0 + 2000, 24.7002, 46.7004, 50, 100], [T0 + 60_000, 24.71, 46.71, 20, 10]]);
  const half = positionAt(samples, T0 + 1000);
  assert.deepEqual([half.lat.toFixed(5), half.lng.toFixed(5), half.kmh, half.heading, half.held, half.index], ['24.70010', '46.70020', 30, 90, false, 0]);
  const gap = positionAt(samples, T0 + 30_000);
  assert.deepEqual([gap.lat, gap.lng, gap.held, gap.index], [24.7002, 46.7004, true, 1], 'the break is crossed in one step: the bus is not drawn gliding over 58 seconds of nothing');
  const before = positionAt(samples, T0 - 5000);
  assert.deepEqual([before.lat, before.index, before.held], [24.7, 0, true]);
  const after = positionAt(samples, T0 + 70_000);
  assert.deepEqual([after.lat, after.index], [24.71, 2]);
  assert.equal(positionAt([], T0), null);
  assert.equal(positionAt(samples.slice(0, 1), T0 + 3000).held, false, 'one point only: it is where the bus is');
});

await check('the clock advances by the speed and stops exactly at the end of the trip', () => {
  assert.deepEqual(PLAYBACK_SPEEDS, [1, 2, 4, 8, 16, 32, 60]);
  assert.deepEqual(advance(T0, 1, T0 + 10_000), {at: T0 + PLAYBACK.tickMs, done: false});
  assert.deepEqual(advance(T0, 60, T0 + 10_000), {at: T0 + 6000, done: false}, 'a tick of 0.1 s at 60× is six seconds of the trip');
  assert.deepEqual(advance(T0 + 9_990, 8, T0 + 10_000), {at: T0 + 10_000, done: true});
  assert.deepEqual(advance(T0 + 10_000, 8, T0 + 10_000), {at: T0 + 10_000, done: true});
  let at = T0, ticks = 0;
  for (;;) { const step = advance(at, 60, T0 + 3_600_000); at = step.at; ticks += 1; if (step.done) break; }
  assert.equal(ticks, 600, 'an hour at 60× takes a minute');
});

await check('a long path is thinned for the line on the map to about the limit, keeping the first and the last point, and a short one is drawn whole', () => {
  const few = toSamples(line(50));
  assert.equal(drawn(few).length, 50);
  const many = toSamples(line(30_000));
  const thinned = drawn(many);
  assert.equal(thinned.length, PLAYBACK.drawMax);
  assert.deepEqual(thinned[0], {lat: many[0].lat, lng: many[0].lng});
  assert.deepEqual(thinned[thinned.length - 1], {lat: many[29_999].lat, lng: many[29_999].lng});
  assert.equal(drawn(many, 100).length, 100);
  assert.deepEqual(drawn([]), []);
});

await check('the breaks of a path are the stretches longer than the limit, listed with their ends', () => {
  const G = PLAYBACK.gapMs;
  const samples = toSamples([[T0, 1, 1], [T0 + 1000, 1, 1], [T0 + 30_000, 1, 1], [T0 + 30_000 + G, 1, 1], [T0 + 30_000 + 2 * G + 1, 1, 1]]);
  assert.deepEqual(gapsOf(samples), [{from: T0 + 1000, to: T0 + 30_000}, {from: T0 + 30_000 + G, to: T0 + 30_000 + 2 * G + 1}], 'exactly the limit is not a break; one millisecond more is');
  assert.deepEqual(gapsOf(toSamples(line(10))), []);
  assert.deepEqual(gapsOf([]), []);
});

await check('the clock text is minutes and seconds, or hours too, and the time of day is Riyadh time with seconds', () => {
  assert.deepEqual([clockText(0), clockText(59_400), clockText(61_000), clockText(3_725_000), clockText(-5)], ['00:00', '00:59', '01:01', '1:02:05', '00:00']);
  assert.equal(secondsText(T0 + 5000), '06:00:05');
  assert.equal(secondsText(Number.NaN), '');
});

const today = '2026-12-29';
await check('a preset ends today, yesterday is one day, and a single date is both ends', () => {
  assert.deepEqual(chooseRange({mode: '1', today}), {from: today, to: today});
  assert.deepEqual(chooseRange({mode: 'yesterday', today}), {from: '2026-12-28', to: '2026-12-28'});
  assert.deepEqual(chooseRange({mode: '7', today}), {from: '2026-12-23', to: today});
  assert.deepEqual(chooseRange({mode: '30', today}), {from: '2026-11-30', to: today});
  assert.deepEqual(chooseRange({mode: '92', today}), {from: earliestDay(today), to: today});
  assert.equal(earliestDay(today), '2026-09-29');
  assert.deepEqual(chooseRange({mode: 'day', today, day: '2026-12-01'}), {from: '2026-12-01', to: '2026-12-01'});
  assert.deepEqual(RANGE_PRESETS.map((preset) => preset.id), ['1', 'yesterday', '7', '30', '92']);
  assert.equal(HISTORY_MAX_DAYS, 92);
});

await check('two dates are kept within today, in order, within 92 days, and no further back than 92 days from today; anything else says what is wrong', () => {
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-12-01', to: '2026-12-15'}), {from: '2026-12-01', to: '2026-12-15'});
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-09-29', to: today}), {from: '2026-09-29', to: today}, 'exactly 92 days');
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-12-10', to: '2026-12-01'}), {problem: 'order'});
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-12-01', to: '2026-12-30'}), {problem: 'future'});
  assert.deepEqual(chooseRange({mode: 'day', today, day: '2027-01-01'}), {problem: 'future'});
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-09-28', to: '2026-12-29'}), {problem: 'too_long'});
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-08-01', to: '2026-08-05'}), {problem: 'too_old'});
  for (const bad of ['', '2026-13-01', '2026-02-30', 'yesterday', '29/12/2026']) assert.deepEqual(chooseRange({mode: 'day', today, day: bad}), {problem: 'bad_date'}, bad);
  assert.deepEqual(chooseRange({mode: 'range', today, from: '2026-12-01'}), {problem: 'bad_date'});
});

await check('the web sender uses the numbers of the server (a batch of at most 400 points, no two closer than the server keeps them) and the screens use the second-by-second path', () => {
  const sender = fs.readFileSync(new URL('../app/bus/bus-tracker.ts', import.meta.url), 'utf8');
  const number = (name) => Number(new RegExp(`const ${name} = ([\\d_]+);`).exec(sender)?.[1].replaceAll('_', ''));
  assert.equal(number('MAX_BATCH'), TRACK.maxBatch);
  assert.ok(number('MIN_GAP_MS') >= TRACK.minGapMs, 'a point the page keeps is never one the server would drop for being too close');
  assert.ok(number('MAX_HELD') * 1000 <= TRACK.graceAfterCloseMs + 3_600_000 && number('MAX_HELD') === 7200, 'two hours of points, as long as the server takes them after the trip closed');
  assert.match(sender, /op: 'track'/);
  assert.doesNotMatch(sender, /op: 'position'/, 'the page no longer sends one position every ten seconds');
  const replay = fs.readFileSync(new URL('../app/bus/tracking-replay.tsx', import.meta.url), 'utf8');
  assert.match(replay, /useTripSamples\(/);
  assert.ok(replay.includes('PLAYBACK_SPEEDS.map'), 'the speeds offered are the library\'s');
  const live = fs.readFileSync(new URL('../app/bus/tracking-live.tsx', import.meta.url), 'utf8');
  assert.match(live, /useTripSamples\(endpoint, selected/);
  const history = fs.readFileSync(new URL('../app/bus/tracking-history.tsx', import.meta.url), 'utf8');
  for (const word of ['type="date"', '(driver ? {driver}', '(direction ? {direction}', 'chooseRange']) assert.ok(history.includes(word), word);
});

await check('the iPhone recorder uses the numbers of the server and sends the track step, and the privacy manifest declares the location', () => {
  const queue = fs.readFileSync(new URL('../ios/Khotwa/Core/BusTrackQueue.swift', import.meta.url), 'utf8');
  const swift = (name) => Number(new RegExp(`static let ${name}(?:: Int64)? = ([\\d_.]+)`).exec(queue)?.[1].replaceAll('_', ''));
  assert.equal(swift('maxBatch'), TRACK.maxBatch);
  assert.ok(swift('minGapMs') >= TRACK.minGapMs, 'a point the phone keeps is never one the server would drop for being too close');
  assert.equal(swift('maxAccuracyM'), TRACK.maxAccuracyM);
  assert.equal(swift('maxHeld'), 7200);
  assert.ok(swift('maxAgeMs') <= TRACK.graceAfterCloseMs + 3_600_000);
  const tracker = fs.readFileSync(new URL('../ios/Khotwa/Features/Bus/BusTracker.swift', import.meta.url), 'utf8');
  assert.match(tracker, /op: "track"/);
  assert.doesNotMatch(tracker, /op: "position"/, 'the phone no longer sends one position every ten seconds');
  assert.match(tracker, /startMonitoringSignificantLocationChanges/);
  assert.match(tracker, /allowsBackgroundLocationUpdates = true/);
  assert.match(tracker, /pausesLocationUpdatesAutomatically = false/);
  const plist = fs.readFileSync(new URL('../ios/project.yml', import.meta.url), 'utf8');
  for (const key of ['NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription', 'UIBackgroundModes: [location]']) assert.ok(plist.includes(key), key);
  assert.match(fs.readFileSync(new URL('../ios/Khotwa/PrivacyInfo.xcprivacy', import.meta.url), 'utf8'), /NSPrivacyCollectedDataTypePreciseLocation/);
  assert.match(fs.readFileSync(new URL('../ios/Khotwa/Core/BusModels.swift', import.meta.url), 'utf8'), /struct BusTracked: Decodable/);
});

console.log(`bus playback: ${checks} checks passed`);
