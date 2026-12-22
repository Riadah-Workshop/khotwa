// The places of the school bus: a position the crew's phone sends, a pick-up place a parent puts on the map, and the link he pastes (lib/bus-places.ts, docs/SCHOOL-BUS.md).
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {LIVE, PLACE_BOX, agoText, ageSeconds, cleanPing, cleanPlaceOf, directionsLink, inPlaceBox, isStale, mapLink, parsePlaceText, roundPlace, thinTrail, trailLength} from '../lib/bus-places.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const NOW = Date.parse('2026-12-23T04:00:00Z');

await check('a place must be two real numbers inside the box around the Kingdom, and is rounded to about a metre', () => {
  assert.deepEqual(cleanPlaceOf(24.7136, 46.6753), {lat: 24.7136, lng: 46.6753});
  assert.deepEqual(cleanPlaceOf(24.713612345, 46.675398765), {lat: 24.71361, lng: 46.6754});
  for (const [lat, lng] of [[0, 0], [24.7, 146.7], [91, 46], [24.7, '46.6'], [NaN, 46], [Infinity, 46], [null, null], [undefined, 46], [46.67, 24.71]]) assert.equal(cleanPlaceOf(lat, lng), null, `${lat}, ${lng}`);
  assert.ok(inPlaceBox(PLACE_BOX.latMin, PLACE_BOX.lngMin) && !inPlaceBox(PLACE_BOX.latMin - 0.01, PLACE_BOX.lngMin));
  assert.equal(roundPlace(1.2345678), 1.23457);
});

await check('a pasted address gives the place: coordinates, the long forms of Google Maps, OpenStreetMap, and refuses the short link and anything else', () => {
  const want = {lat: 24.7136, lng: 46.6753};
  for (const text of [
    '24.7136, 46.6753', ' 24.7136,46.6753 ', 'https://www.google.com/maps/@24.7136,46.6753,17z', 'https://www.google.com/maps/place/Home/@24.7136,46.6753,17z/data=!3m1',
    'https://www.google.com/maps/place/Home/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d24.7136!4d46.6753', 'https://maps.google.com/?q=24.7136,46.6753', 'https://www.google.com/maps?ll=24.7136,46.6753&z=15',
    'https://www.google.com/maps/search/?api=1&query=24.7136%2C46.6753', 'https://www.google.com/maps/dir/?api=1&destination=24.7136,46.6753',
    'https://www.openstreetmap.org/#map=17/24.7136/46.6753', 'https://www.openstreetmap.org/?mlat=24.7136&mlon=46.6753#map=17/24.7/46.6', 'https://maps.apple.com/?ll=24.7136,46.6753&q=Home',
  ]) assert.deepEqual(parsePlaceText(text), want, text);
  // The first place in a link that has several is the one the link is about.
  assert.deepEqual(parsePlaceText('https://www.google.com/maps/place/X/@24.7136,46.6753,17z/data=!3d24.9!4d46.9'), want);
  for (const text of ['https://maps.app.goo.gl/AbCdEf123', 'https://goo.gl/maps/xyz', 'الرياض حي الورود', '', '   ', 'https://www.google.com/maps/@0,0,3z', 'https://www.google.com/maps/@24.7136', 12, null, undefined, {}]) assert.equal(parsePlaceText(text), null, String(text));
  assert.equal(parsePlaceText('x'.repeat(5000)), null, 'a long text is cut before it is read');
});

await check('the links that open a map app carry the place and nothing else', () => {
  const place = {lat: 24.7136, lng: 46.6753};
  assert.equal(mapLink(place), 'https://www.google.com/maps/search/?api=1&query=24.7136,46.6753');
  assert.equal(directionsLink(place), 'https://www.google.com/maps/dir/?api=1&destination=24.7136,46.6753&travelmode=driving');
  assert.deepEqual(parsePlaceText(mapLink(place)), place);
  assert.deepEqual(parsePlaceText(directionsLink(place)), place);
});

await check('a position is accepted with a good place; speed becomes km/h; silly speed, heading or accuracy are left empty rather than refused', () => {
  const good = cleanPing({lat: 24.7136, lng: 46.6753, accuracy: 8.4, speed: 10, heading: 90.4}, NOW);
  assert.equal(good.ok, true);
  assert.deepEqual(good.ping, {lat: 24.7136, lng: 46.6753, speedKmh: 36, heading: 90, accuracyM: 8, at: new Date(NOW).toISOString()});
  const bare = cleanPing({lat: 24.7136, lng: 46.6753, speed: -1, heading: 400, accuracy: 'x'}, NOW);
  assert.deepEqual([bare.ok, bare.ping.speedKmh, bare.ping.heading, bare.ping.accuracyM], [true, null, null, null]);
  assert.equal(cleanPing({lat: 24.7, lng: 46.7, speed: 200}, NOW).ping.speedKmh, null, '720 km/h is a GPS glitch, not a bus');
  assert.deepEqual(cleanPing({lat: 0, lng: 0}, NOW), {ok: false, problem: 'bad'});
  assert.deepEqual(cleanPing({lat: 24.7}, NOW), {ok: false, problem: 'bad'});
});

await check('a position that is too vague or too old is not «now»; one from the future is the server\'s time; a text that is not a time is refused', () => {
  assert.deepEqual(cleanPing({lat: 24.7, lng: 46.7, accuracy: LIVE.maxAccuracyM + 1}, NOW), {ok: false, problem: 'inaccurate'});
  assert.equal(cleanPing({lat: 24.7, lng: 46.7, accuracy: LIVE.maxAccuracyM}, NOW).ok, true);
  assert.deepEqual(cleanPing({lat: 24.7, lng: 46.7, at: new Date(NOW - LIVE.oldestMs - 1000).toISOString()}, NOW), {ok: false, problem: 'old'});
  assert.equal(cleanPing({lat: 24.7, lng: 46.7, at: new Date(NOW - 20_000).toISOString()}, NOW).ping.at, new Date(NOW - 20_000).toISOString());
  assert.equal(cleanPing({lat: 24.7, lng: 46.7, at: new Date(NOW + 3_600_000).toISOString()}, NOW).ping.at, new Date(NOW).toISOString(), 'a clock an hour ahead is not believed');
  assert.deepEqual(cleanPing({lat: 24.7, lng: 46.7, at: 'yesterday'}, NOW), {ok: false, problem: 'bad'});
});

await check('how old a point is, when it counts as not updating, and how it is said in both languages', () => {
  assert.equal(ageSeconds(new Date(NOW - 45_000).toISOString(), NOW), 45);
  assert.equal(ageSeconds(new Date(NOW + 45_000).toISOString(), NOW), 0, 'never negative');
  assert.deepEqual([isStale(LIVE.staleSec), isStale(LIVE.staleSec + 1)], [false, true]);
  assert.deepEqual([agoText(3), agoText(40), agoText(200)], ['الآن', 'قبل 40 ث', 'قبل 3 د']);
  assert.deepEqual([agoText(3, true), agoText(40, true), agoText(200, true)], ['now', '40 s ago', '3 min ago']);
});

await check('a long trail is thinned to the number a screen can draw, keeping the first and the last; a short one is left alone', () => {
  const points = Array.from({length: 1000}, (_, index) => ({index}));
  const thin = thinTrail(points, 100);
  assert.equal(thin.length, 100);
  assert.deepEqual([thin[0].index, thin[99].index], [0, 999]);
  assert.ok(thin.every((p, i) => i === 0 || p.index > thin[i - 1].index), 'still in order');
  assert.equal(thinTrail(points.slice(0, 50), 100).length, 50);
  assert.equal(thinTrail(points).length, LIVE.maxTrailPoints);
  assert.equal(thinTrail([], 100).length, 0);
});

await check('the length of a trail is the sum of its legs, in metres', () => {
  assert.equal(trailLength([]), 0);
  assert.equal(trailLength([{lat: 24.7, lng: 46.7}]), 0);
  const km = trailLength([{lat: 24.7, lng: 46.7}, {lat: 24.71, lng: 46.7}]);
  assert.ok(km > 1100 && km < 1120, String(km));
});

console.log(`School bus places: ${checks} checks passed`);
