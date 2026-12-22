// The school bus: the rules and the signed codes, with no database (lib/bus-rules.ts, lib/bus-card.ts, the bus push in lib/push.ts, docs/SCHOOL-BUS.md).
//   1. What people type: names, plates, times, places, reasons
//   2. The trip: which rows stand, where each child is, what a scan means, the same card twice, the time a phone says
//   3. The checks: who is due a reminder a few minutes after a stop, and what stops a trip from closing
//   4. What is told: the parent's notice, and the push that names nobody
//   5. The codes: a child's card, the sticker behind the bus, a reader's key
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  BUS_LIMITS, BUS_PROBLEMS, DOUBLE_SCAN_SECONDS, DWELL_MINUTES, alightsAt, boardsAt, cleanLabel, cleanPlace, cleanPlate, clockText, closeProblems, dueChecks, effectiveEvents, eventReason, eventTime,
  firstName, joinFlags, noticeBody, reasonText, recentScan, scanDecision, splitFlags, statusesOf, tripState, validClock,
} from '../lib/bus-rules.ts';
import {cardCode, newDeviceKey, newNonce, readCode, readDeviceKey, secretHash, tagCode} from '../lib/bus-card.ts';
import {busPush} from '../lib/push.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const SECRET = 'bus-test-secret-bus-test-secret-bus-test-secret';
const NOW = Date.parse('2026-12-22T04:40:00Z'); // 07:40 in Riyadh

const event = (id, kind, studentId, at, extra = {}) => ({id, kind, studentId, stopId: 's1', method: 'qr', reason: '', voidsEventId: '', flags: '', occurredAt: at, receivedAt: at, actorName: 'سائق', ...extra});

// ---- 1. What people type -------------------------------------------------------------------------------------------------------------

await check('names and plates are one plain line of the right length', () => {
  assert.equal(cleanLabel('  باص   ١٢  ', 2, 60), 'باص ١٢');
  assert.equal(cleanLabel('أ', 2, 60), null);
  assert.equal(cleanLabel('x'.repeat(100), 2, 60).length, 60);
  assert.equal(cleanLabel(42, 2, 60), null);
  assert.equal(cleanPlate('  أ ب ج  1234 '), 'أ ب ج 1234');
  assert.equal(cleanPlate('1'.repeat(80)).length, BUS_LIMITS.plate);
});

await check('times and places are checked, a place is both numbers or none, rounded to a metre', () => {
  for (const good of ['00:00', '06:45', '23:59']) assert.equal(validClock(good), true, good);
  for (const bad of ['24:00', '6:45', '06:60', '0645', '', null, 645]) assert.equal(validClock(bad), false, String(bad));
  assert.deepEqual(cleanPlace(undefined, undefined), {ok: true, place: null});
  assert.deepEqual(cleanPlace(24.713551234, 46.675312345), {ok: true, place: {lat: 24.71355, lng: 46.67531}});
  for (const [lat, lng] of [[24.7, undefined], [91, 10], [10, 181], [NaN, 1], ['24.7', '46.6']]) assert.deepEqual(cleanPlace(lat, lng), {ok: false}, `${lat},${lng}`);
});

await check('a reason is a code from the list, and «other» needs a few words of its own', () => {
  assert.deepEqual(eventReason('manual', 'card_forgotten', ''), {ok: true, reason: 'card_forgotten'});
  assert.deepEqual(eventReason('manual', 'device_down', '  الكاميرا   معطلة '), {ok: true, reason: 'device_down: الكاميرا معطلة'});
  assert.deepEqual(eventReason('manual', 'other', 'ab'), {ok: false, problem: 'note'});
  assert.deepEqual(eventReason('skip', 'absent', ''), {ok: true, reason: 'absent'});
  assert.deepEqual(eventReason('skip', 'card_forgotten', ''), {ok: false, problem: 'reason'}, 'a manual reason is not a skip reason');
  assert.deepEqual(eventReason('void', 'wrong_child', ''), {ok: true, reason: 'wrong_child'});
  assert.deepEqual(eventReason('void', 42, ''), {ok: false, problem: 'reason'});
  assert.ok(eventReason('manual', 'other', 'ن'.repeat(500)).reason.length <= 'other: '.length + BUS_LIMITS.note);
  assert.equal(reasonText('device_down: الكاميرا معطلة'), 'عطل في الجهاز أو الكاميرا: الكاميرا معطلة');
  assert.equal(reasonText('absent'), 'لم يحضر');
  for (const text of Object.values(BUS_PROBLEMS)) assert.ok(text.length > 2 && !/[a-z]{4,}/i.test(text), text);
});

// ---- 2. The trip --------------------------------------------------------------------------------------------------------------------

const riders = [
  {studentId: 'a', studentName: 'أحمد علي', grade: '1', classroom: '1', stopId: 's1'},
  {studentId: 'b', studentName: 'بدر خالد', grade: '1', classroom: '2', stopId: 's2'},
  {studentId: 'c', studentName: 'سارة محمد', grade: '2', classroom: '1', stopId: 's2'},
];

await check('a row that was taken back, and the row that took it back, both leave the picture', () => {
  const rows = [event('e1', 'board', 'a', '2026-12-22T04:30:00Z'), event('e2', 'void', 'a', '2026-12-22T04:31:00Z', {voidsEventId: 'e1'}), event('e3', 'board', 'b', '2026-12-22T04:32:00Z')];
  assert.deepEqual(effectiveEvents(rows).map((row) => row.id), ['e3']);
  assert.deepEqual([...statusesOf(effectiveEvents(rows))], [['b', 'on_bus']]);
  // Order is by time, then by when it arrived, then by id: a late upload does not reorder history.
  const shuffled = [event('z', 'alight', 'a', '2026-12-22T04:35:00Z'), event('y', 'board', 'a', '2026-12-22T04:30:00Z')];
  assert.deepEqual(effectiveEvents(shuffled).map((row) => row.id), ['y', 'z']);
  assert.equal(statusesOf(effectiveEvents(shuffled)).get('a'), 'off');
});

await check('the trip lists each child with where he stands, and a child who is not on the list is counted apart', () => {
  const effective = effectiveEvents([event('1', 'board', 'a', '2026-12-22T04:30:00Z'), event('2', 'skip', 'b', '2026-12-22T04:31:00Z', {method: 'manual', reason: 'absent'}), event('3', 'board', 'x', '2026-12-22T04:33:00Z')]);
  const {rows, counts} = tripState(riders, effective, new Map([['x', 'غريب']]));
  assert.deepEqual(rows.map((row) => [row.studentId, row.status, row.onList]), [['a', 'on_bus', true], ['b', 'skipped', true], ['c', 'pending', true], ['x', 'on_bus', false]]);
  assert.deepEqual(counts, {riders: 3, pending: 1, onBus: 2, off: 0, skipped: 1, extras: 1});
  assert.equal(rows[3].studentName, 'غريب');
});

await check('what a scan means: board, leave, or the same reader for both; a second card at the wrong moment is refused', () => {
  assert.deepEqual(scanDecision('pending', 'board'), {ok: true, kind: 'board', flags: []});
  assert.deepEqual(scanDecision('off', 'board'), {ok: true, kind: 'board', flags: []}, 'he gets on again after getting off');
  assert.deepEqual(scanDecision('on_bus', 'board'), {ok: false, problem: 'already_on_bus'});
  assert.deepEqual(scanDecision('on_bus', 'alight'), {ok: true, kind: 'alight', flags: []});
  assert.deepEqual(scanDecision('off', 'alight'), {ok: false, problem: 'already_off'});
  assert.deepEqual(scanDecision('pending', 'alight'), {ok: true, kind: 'alight', flags: ['no_board_record']}, 'the reader may have missed the boarding');
  assert.deepEqual(scanDecision('skipped', 'alight'), {ok: true, kind: 'alight', flags: ['no_board_record']});
  assert.equal(scanDecision('pending', 'toggle').kind, 'board');
  assert.equal(scanDecision('on_bus', 'toggle').kind, 'alight');
  assert.equal(scanDecision('off', 'toggle').kind, 'board');
});

await check('the same card shown again within a minute is the same boarding, a manual row never counts as one', () => {
  const at = new Date(NOW - 30_000).toISOString();
  const effective = effectiveEvents([event('1', 'board', 'a', at)]);
  assert.equal(recentScan(effective, 'a', NOW)?.id, '1');
  assert.equal(recentScan(effective, 'b', NOW), null);
  assert.equal(recentScan(effectiveEvents([event('1', 'board', 'a', new Date(NOW - (DOUBLE_SCAN_SECONDS + 5) * 1000).toISOString())]), 'a', NOW), null);
  assert.equal(recentScan(effectiveEvents([event('1', 'board', 'a', at, {method: 'manual'})]), 'a', NOW), null, 'a person typing a child in twice is a decision, not a double scan');
  assert.equal(recentScan(effectiveEvents([event('1', 'device', 'a', at), event('2', 'alight', 'a', new Date(NOW - 5000).toISOString(), {method: 'device'})].map((row, index) => (index === 0 ? {...row, kind: 'board', method: 'device'} : row))), 'a', NOW)?.id, '2', 'the last standing row decides');
});

await check('the time a phone says is believed when it is sensible and marked when it is not', () => {
  const now = new Date(NOW).toISOString();
  assert.deepEqual(eventTime(undefined, NOW), {occurredAt: now, deviceAt: '', flags: []});
  assert.deepEqual(eventTime('', NOW), {occurredAt: now, deviceAt: '', flags: []});
  const recent = new Date(NOW - 60_000).toISOString();
  assert.deepEqual(eventTime(recent, NOW), {occurredAt: recent, deviceAt: recent, flags: []});
  const offline = new Date(NOW - 20 * 60_000).toISOString();
  assert.deepEqual(eventTime(offline, NOW), {occurredAt: offline, deviceAt: offline, flags: ['late_upload']});
  const future = new Date(NOW + 30 * 60_000).toISOString();
  assert.deepEqual(eventTime(future, NOW), {occurredAt: now, deviceAt: future, flags: ['clock_skew']});
  const old = new Date(NOW - 3 * 24 * 3600_000).toISOString();
  assert.deepEqual(eventTime(old, NOW), {occurredAt: now, deviceAt: old, flags: ['clock_skew']});
  assert.deepEqual(eventTime('not a date', NOW), {occurredAt: now, deviceAt: '', flags: ['clock_skew']});
  assert.deepEqual(eventTime(12345, NOW), {occurredAt: now, deviceAt: '', flags: []});
  assert.equal(joinFlags(['late_upload'], ['late_upload', 'wrong_stop']), 'late_upload,wrong_stop');
  assert.deepEqual(splitFlags('late_upload,wrong_stop'), ['late_upload', 'wrong_stop']);
  assert.deepEqual(splitFlags(''), []);
});

await check('a child boards at his stop on the way to school and leaves at it on the way home', () => {
  assert.equal(boardsAt('to_school', {stopId: 's1'}), 's1');
  assert.equal(alightsAt('to_school', {stopId: 's1'}), '');
  assert.equal(boardsAt('from_school', {stopId: 's1'}), '');
  assert.equal(alightsAt('from_school', {stopId: 's1'}), 's1');
});

// ---- 3. The checks -------------------------------------------------------------------------------------------------------------------

const stops = (arrived) => [{stopId: 's1', seq: 1, name: 'محطة الورود', arrivedAt: arrived.s1 ?? ''}, {stopId: 's2', seq: 2, name: 'محطة النخيل', arrivedAt: arrived.s2 ?? ''}];

await check('a few minutes after the bus reaches a stop, the children of that stop who did not use the card are due a reminder', () => {
  const arrived = new Date(NOW - (DWELL_MINUTES * 60_000 + 1000)).toISOString();
  const due = (statuses, direction = 'to_school', arrivedAt = arrived, nowMs = NOW) => dueChecks({direction, stops: stops({s1: arrivedAt}), riders, statuses: new Map(statuses), nowMs});
  assert.deepEqual(due([]).map((item) => [item.studentId, item.need, item.stopName]), [['a', 'board', 'محطة الورود']]);
  assert.deepEqual(due([['a', 'on_bus']]), [], 'he boarded');
  assert.deepEqual(due([['a', 'skipped']]), [], 'he is not riding today');
  assert.deepEqual(due([], 'to_school', new Date(NOW - 60_000).toISOString()), [], 'too soon');
  assert.deepEqual(due([], 'to_school', ''), [], 'the bus has not reached the stop');
  assert.equal(due([], 'to_school', arrived)[0].since, new Date(Date.parse(arrived) + DWELL_MINUTES * 60_000).toISOString());
  // On the way home the child must leave: whoever is still on the bus at his stop is due.
  assert.deepEqual(due([['a', 'on_bus']], 'from_school').map((item) => [item.studentId, item.need]), [['a', 'alight']]);
  assert.deepEqual(due([['a', 'off']], 'from_school'), []);
  assert.deepEqual(due([], 'from_school'), [], 'a child who never boarded is not «due to leave»');
});

await check('a trip closes only when everyone is accounted for, nobody is on the bus, and the sticker behind it was scanned after the last change', () => {
  const rowsOf = (events) => tripState(riders, effectiveEvents(events)).rows;
  const all = [event('1', 'alight', 'a', '2026-12-22T04:50:00Z'), event('2', 'alight', 'b', '2026-12-22T04:51:00Z'), event('3', 'skip', 'c', '2026-12-22T04:52:00Z', {method: 'manual', reason: 'absent'})];
  const close = (events, rear) => closeProblems({rows: rowsOf(events), effective: effectiveEvents(events), rearCheckAt: rear});
  assert.deepEqual(close(all, '2026-12-22T04:55:00Z'), []);
  assert.deepEqual(close(all, '').map((p) => p.code), ['no_rear_check']);
  assert.deepEqual(close(all, '2026-12-22T04:51:30Z').map((p) => p.code), ['rear_check_old'], 'a child changed after the walk to the back');
  const stillOn = [event('1', 'board', 'a', '2026-12-22T04:30:00Z'), ...all.slice(1)];
  const problems = close(stillOn, '2026-12-22T04:55:00Z');
  assert.deepEqual(problems.map((p) => p.code), ['still_on_bus']);
  assert.deepEqual(problems[0].students, [{studentId: 'a', studentName: 'أحمد علي'}]);
  assert.deepEqual(close([], '2026-12-22T04:55:00Z').map((p) => [p.code, p.students.length]), [['unaccounted', 3]]);
  assert.deepEqual(close([event('1', 'board', 'a', '2026-12-22T04:30:00Z')], '').map((p) => p.code), ['still_on_bus', 'unaccounted', 'no_rear_check']);
});

// ---- 4. What is told -----------------------------------------------------------------------------------------------------------------

await check('the time is Riyadh time in twelve hours with plain digits', () => {
  assert.equal(clockText('2026-12-22T04:40:00Z'), '07:40 ص');
  assert.equal(clockText('2026-12-22T09:05:00Z'), '12:05 م');
  assert.equal(clockText('2026-12-22T21:00:00Z'), '12:00 ص', 'midnight in Riyadh is 21:00 UTC');
  assert.equal(clockText('2026-12-22T12:30:00Z'), '03:30 م');
  assert.equal(clockText('nonsense'), '');
  assert.equal(firstName('  أحمد   بن علي '), 'أحمد');
  assert.equal(firstName(''), '');
});

await check('the parent reads which child, which bus, where and when; a correction says which notice it takes back', () => {
  const base = {studentName: 'أحمد بن علي', busName: 'باص 3', stopName: 'محطة الورود', occurredAt: '2026-12-22T04:40:00Z'};
  assert.equal(noticeBody({...base, kind: 'board'}), 'صعد أحمد إلى الحافلة (باص 3) من محطة الورود الساعة 07:40 ص.');
  assert.equal(noticeBody({...base, kind: 'alight', stopName: ''}), 'نزل أحمد من الحافلة (باص 3) عند المدرسة الساعة 07:40 ص.');
  assert.equal(noticeBody({...base, kind: 'board', stopName: '', busName: ''}), 'صعد أحمد إلى الحافلة من المدرسة الساعة 07:40 ص.');
  assert.match(noticeBody({...base, kind: 'void', voidedKind: 'board'}), /^تصحيح: أُلغي تسجيل صعوده الذي وصلك قبل قليل عن أحمد/);
  assert.match(noticeBody({...base, kind: 'void', voidedKind: 'alight'}), /نزوله/);
  assert.match(noticeBody({...base, studentName: '', kind: 'board'}), /^صعد ابنك /);
});

await check('the push names no child, no bus, no place and no time (a lock screen is read by anyone holding the phone)', () => {
  for (const which of ['board', 'alight', 'correction']) {
    const message = busPush(which, 'bus-123');
    assert.equal(message.kind, 'notice');
    assert.equal(message.notificationId, 'bus-123');
    assert.ok(message.title.length > 2 && message.body.length > 10);
    assert.ok(!/\d/.test(`${message.title}${message.body}`), `${which}: no digits`);
    assert.ok(!/أحمد|باص|محطة/.test(`${message.title}${message.body}`), `${which}: no names`);
  }
  assert.notEqual(busPush('board').body, busPush('alight').body);
});

// ---- 5. The codes --------------------------------------------------------------------------------------------------------------------

const NONCE = 'a'.repeat(32);

await check('a child\'s card and the sticker behind a bus are read back, and nothing else is', async () => {
  const card = await cardCode(SECRET, 'aaaaaaaaaaaa', 'student-1', NONCE);
  assert.match(card, /^KB1\.aaaaaaaaaaaa\.student-1\.a{32}\.[\w-]{32}$/);
  assert.ok(!/[ء-ي]/.test(card), 'no name in a code');
  assert.deepEqual(await readCode(SECRET, card), {type: 'card', schoolId: 'aaaaaaaaaaaa', studentId: 'student-1', nonce: NONCE});
  assert.deepEqual(await readCode(SECRET, `  ${card}\n`), {type: 'card', schoolId: 'aaaaaaaaaaaa', studentId: 'student-1', nonce: NONCE}, 'spaces around a scan are ignored');
  const tag = await tagCode(SECRET, 'aaaaaaaaaaaa', 'bus-1', 3);
  assert.match(tag, /^KR1\.aaaaaaaaaaaa\.bus-1\.3\.[\w-]{32}$/);
  assert.deepEqual(await readCode(SECRET, tag), {type: 'tag', schoolId: 'aaaaaaaaaaaa', busId: 'bus-1', version: 3});
  assert.equal(await readCode(SECRET, 'f1.something.else'), null, 'the cafeteria\'s codes are not bus codes');
});

await check('a code that was changed, made with another key, copied short or made up is refused', async () => {
  const card = await cardCode(SECRET, 'aaaaaaaaaaaa', 'student-1', NONCE);
  const pieces = card.split('.');
  for (const bad of [
    card.replace('student-1', 'student-2'), card.replace('aaaaaaaaaaaa', 'bbbbbbbbbbbb'), card.replace(`.${NONCE}.`, `.${'b'.repeat(32)}.`), card.slice(0, -1), `${card}0`, pieces.slice(0, 4).join('.'), `${card}.extra`,
    'KB1.aaaaaaaaaaaa.student-1.' + NONCE + '.' + 'x'.repeat(32), '', 'x'.repeat(400), card.replace('KB1', 'KR1'),
  ]) assert.equal(await readCode(SECRET, bad), null, bad.slice(0, 60));
  assert.equal(await readCode('another-secret-another-secret-another-secret', card), null);
  for (const notText of [null, undefined, 42, {}, ['x']]) assert.equal(await readCode(SECRET, notText), null);
  await assert.rejects(() => cardCode('short', 'aaaaaaaaaaaa', 's', NONCE), /Session key/);
  assert.equal(await readCode(SECRET, await tagCode(SECRET, 'aaaaaaaaaaaa', 'bus-1', 3).then((tag) => tag.replace('.3.', '.4.'))), null, 'a sticker\'s number cannot be raised by hand');
});

await check('a replaced card has a new number and the old code no longer matches it', async () => {
  const first = newNonce();
  const second = newNonce();
  assert.match(first, /^[a-f0-9]{32}$/);
  assert.notEqual(first, second);
  assert.notEqual(await cardCode(SECRET, 'aaaaaaaaaaaa', 's1', first), await cardCode(SECRET, 'aaaaaaaaaaaa', 's1', second));
});

await check('a reader\'s key is shown once, only its hash is kept, and it names its own device', async () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const {key, secretHash: stored} = await newDeviceKey(id);
  assert.match(key, /^KD1\.11111111-2222-4333-8444-555555555555\.[a-f0-9]{48}$/);
  const read = readDeviceKey(key);
  assert.equal(read.deviceId, id);
  assert.equal(await secretHash(read.secret), stored);
  assert.ok(!stored.includes(read.secret), 'the stored hash is not the secret');
  assert.notEqual((await newDeviceKey(id)).key, key, 'each key is new');
  for (const bad of ['', 'KD1.x.y', key.replace('KD1', 'KD2'), key.slice(0, -1), `${key}0`, `Bearer ${key}`, null, 42]) assert.equal(readDeviceKey(bad), null, String(bad));
});

console.log(`School bus rules and codes: ${checks} checks passed`);
