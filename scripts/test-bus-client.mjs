// The bus screens' own logic: the words for each state, what a scan's answer says, the children grouped by stop, and the queue of scans kept on a phone with no signal
// (lib/bus-client.ts, docs/SCHOOL-BUS.md).
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  CLOSE_PROBLEM_LABELS, DUE_LABELS, QUEUE_LIMIT, QUEUE_MAX_AGE_MS, STATUS_LABELS, STATUS_TONE, WISH_LABELS, addToQueue, dropFromQueue, eventText, groupByStop, headCounts, isNetworkFailure, nextStop, readQueue,
  say, scanSummary, splitStale, timeText, writeQueue,
} from '../lib/bus-client.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const NOW = Date.parse('2026-12-22T04:40:00Z');
const scan = (n, extra = {}) => ({requestId: `request-${String(n).padStart(4, '0')}`, tripId: 'trip-1', code: `KB1.a.s${n}.n.m`, wish: 'toggle', stopId: '', deviceAt: new Date(NOW).toISOString(), ...extra});

await check('every state has both languages and a tone, so no screen shows a raw code', () => {
  for (const status of ['pending', 'on_bus', 'off', 'skipped']) {
    assert.ok(STATUS_LABELS[status].ar && STATUS_LABELS[status].en, status);
    assert.ok(['slate', 'green', 'blue', 'amber'].includes(STATUS_TONE[status]));
  }
  for (const wish of ['toggle', 'board', 'alight']) assert.ok(WISH_LABELS[wish].ar && WISH_LABELS[wish].en);
  for (const code of ['still_on_bus', 'unaccounted', 'no_rear_check', 'rear_check_old']) assert.ok(CLOSE_PROBLEM_LABELS[code].ar && CLOSE_PROBLEM_LABELS[code].en, code);
  for (const need of ['board', 'alight']) assert.ok(DUE_LABELS[need].ar && DUE_LABELS[need].en);
  assert.equal(say(STATUS_LABELS.on_bus, 'en'), 'On the bus');
  assert.equal(say(STATUS_LABELS.on_bus, 'ar'), 'في الحافلة');
});

await check('the time is Riyadh time in 24 hours, and nothing when it is not a time', () => {
  assert.equal(timeText('2026-12-22T04:40:00Z'), '07:40');
  assert.equal(timeText('2026-12-22T21:05:00Z'), '00:05', 'midnight in Riyadh is 21:00 UTC');
  assert.equal(timeText('2026-12-22T12:30:00Z'), '15:30');
  assert.equal(timeText(''), '');
  assert.equal(timeText('nonsense'), '');
});

await check('a row of the log, and the answer to a scan, say who and where in the language asked', () => {
  const board = {kind: 'board', studentName: 'أحمد بن علي', stopName: 'محطة الورود'};
  assert.equal(eventText(board, 'ar'), 'صعد أحمد عند محطة الورود');
  assert.equal(eventText(board, 'en'), 'أحمد got on at محطة الورود');
  assert.equal(eventText({...board, kind: 'alight', stopName: ''}, 'ar'), 'نزل أحمد');
  assert.equal(eventText({...board, kind: 'skip', stopName: ''}, 'ar'), 'أحمد لا يركب اليوم');
  assert.equal(eventText({...board, kind: 'void', stopName: ''}, 'ar'), 'أُلغي تسجيل أحمد');
  assert.equal(scanSummary({duplicate: false, event: board}, 'ar'), 'صعد أحمد عند محطة الورود');
  assert.equal(scanSummary({duplicate: true, event: board}, 'ar'), 'سُجّل قبل لحظات: صعد أحمد عند محطة الورود');
  assert.match(scanSummary({duplicate: true, event: board}, 'en'), /^Already recorded: /);
  assert.ok(!eventText({...board, studentName: 'أحمد بن علي الكامل'}, 'ar').includes('الكامل'), 'only a first name is read out');
});

const trip = {
  stops: [{id: 's1', seq: 1, name: 'محطة الورود', arrivedAt: '2026-12-22T04:30:00Z', riders: 2, lat: null, lng: null}, {id: 's2', seq: 2, name: 'محطة النخيل', arrivedAt: '', riders: 1, lat: null, lng: null}],
  riders: [
    {studentId: 'a', name: 'أ', stopId: 's1', status: 'on_bus', onList: true}, {studentId: 'b', name: 'ب', stopId: 's1', status: 'pending', onList: true},
    {studentId: 'c', name: 'ج', stopId: 's2', status: 'pending', onList: true}, {studentId: 'd', name: 'د', stopId: 'gone', status: 'pending', onList: true}, {studentId: 'x', name: 'غريب', stopId: 's1', status: 'on_bus', onList: false},
  ],
  counts: {riders: 4, pending: 3, onBus: 2, off: 0, skipped: 0, extras: 1},
};

await check('the children are grouped under their stops in the order of the route, strangers last, and nobody is dropped', () => {
  const groups = groupByStop(trip);
  assert.deepEqual(groups.map((group) => [group.stopId, group.riders.map((rider) => rider.studentId)]), [['s1', ['a', 'b']], ['s2', ['c']], ['', ['d']], ['#extras', ['x']]]);
  assert.equal(groups.flatMap((group) => group.riders).length, trip.riders.length);
  assert.deepEqual(groupByStop({stops: [], riders: []}), []);
  assert.deepEqual(groupByStop({stops: trip.stops, riders: []}).map((group) => group.riders.length), [0, 0]);
});

await check('the next stop is the first the bus has not reached, and the counts include the strangers', () => {
  assert.equal(nextStop(trip).id, 's2');
  assert.equal(nextStop({stops: trip.stops.map((stop) => ({...stop, arrivedAt: 'x'}))}), null);
  assert.equal(nextStop({stops: []}), null);
  assert.deepEqual(headCounts(trip), {onBus: 2, pending: 3, off: 0, skipped: 0, total: 5});
});

await check('the queue keeps well-formed scans only, once each, and survives a broken store', () => {
  assert.deepEqual(readQueue(null), []);
  assert.deepEqual(readQueue(''), []);
  assert.deepEqual(readQueue('not json'), []);
  assert.deepEqual(readQueue('{"a":1}'), []);
  const good = scan(1);
  const raw = JSON.stringify([good, good, {...scan(2), requestId: 'short'}, {...scan(3), wish: 'sideways'}, {...scan(4), tripId: ''}, {...scan(5), code: ''}, {...scan(6), code: 'x'.repeat(301)}, {...scan(7), deviceAt: 'yesterday'}, null, 'text', 4, scan(8)]);
  assert.deepEqual(readQueue(raw).map((item) => item.requestId), [good.requestId, scan(8).requestId]);
  assert.deepEqual(readQueue(writeQueue([good])), [good]);
  assert.equal(readQueue(JSON.stringify([{...good, stopId: 5}]))[0].stopId, '', 'a stop that is not text is dropped, the scan is kept');
  assert.deepEqual(readQueue(JSON.stringify([{...good, extra: 'x', studentId: 'x'}]))[0], good, 'nothing else is carried along');
});

await check('a scan is added once, the oldest goes when the phone holds too many, and a sent scan leaves the queue', () => {
  let queue = [];
  queue = addToQueue(queue, scan(1));
  queue = addToQueue(queue, scan(1));
  assert.equal(queue.length, 1, 'the same request id is one scan');
  for (let n = 2; n <= QUEUE_LIMIT + 10; n += 1) queue = addToQueue(queue, scan(n));
  assert.equal(queue.length, QUEUE_LIMIT);
  assert.equal(queue[0].requestId, scan(11).requestId, 'the oldest ten went');
  assert.equal(queue.at(-1).requestId, scan(QUEUE_LIMIT + 10).requestId);
  assert.equal(dropFromQueue(queue, scan(11).requestId).length, QUEUE_LIMIT - 1);
  assert.equal(dropFromQueue(queue, 'request-9999').length, QUEUE_LIMIT);
  assert.ok(!(addToQueue([], scan(1)) === addToQueue([], scan(1))), 'a new list each time');
  assert.equal(writeQueue(queue).length > 0 && readQueue(writeQueue(queue)).length, QUEUE_LIMIT);
});

await check('a scan that waited more than a day is told about and not sent as if it had just happened', () => {
  const fresh = scan(1, {deviceAt: new Date(NOW - 3600_000).toISOString()});
  const stale = scan(2, {deviceAt: new Date(NOW - QUEUE_MAX_AGE_MS - 1000).toISOString()});
  const edge = scan(3, {deviceAt: new Date(NOW - QUEUE_MAX_AGE_MS).toISOString()});
  assert.deepEqual(splitStale([fresh, stale, edge], NOW), {fresh: [fresh, edge], stale: [stale]});
  assert.deepEqual(splitStale([], NOW), {fresh: [], stale: []});
});

await check('only a lost connection keeps a scan; an answer from the server never does', () => {
  assert.equal(isNetworkFailure(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkFailure(new DOMException('aborted', 'AbortError')), true);
  assert.equal(isNetworkFailure(new DOMException('network', 'NetworkError')), true);
  assert.equal(isNetworkFailure(new Error('الرمز غير صالح')), false);
  assert.equal(isNetworkFailure(null), false);
  assert.equal(isNetworkFailure('x'), false);
});

console.log(`School bus screens' logic: ${checks} checks passed`);
