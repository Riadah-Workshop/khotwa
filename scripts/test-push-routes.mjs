// Push notifications through the real gateway and routes, on a real database (app/api/parent/push, the hooks in app/api/inbox and app/api/leave).
// The relay is replaced by a function that records what the website asks it to send; the rules and the Apple sender are in test-push.mjs.
// The clock is moved to a Monday morning in Riyadh: a parent's leave request is taken only on a school day, inside school hours.
import './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {addDays} from '../lib/leave-requests.ts';
import {saudiDay} from '../lib/notifications.ts';
import {PUSH_LIMITS} from '../lib/push.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const hex = (prefix, n = 0) => (prefix + n.toString(16).padStart(62, '0')).slice(0, 64);
const fcm = (prefix, n = 0) => `${prefix}Xy_${n}:APA91b` + 'Hk-Q_z9'.repeat(20); // the shape of a Firebase registration token

const harness = await createHarness();
const realFetch = globalThis.fetch;
const relayCalls = [];
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('/internal/push')) return realFetch(url, init);
  const body = JSON.parse(init.body);
  relayCalls.push({url: String(url), token: init.headers['x-khotwa-relay-token'], ...body});
  return Response.json({configured: true, results: body.devices.map((device) => ({token: device.token, status: 'sent'}))});
};
try {
  const {sessions, serve, gate, DB, env, seeded, phones, schoolByKey} = harness;
  const A = schoolByKey.a;
  const childA = seeded[A.id].students;
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const register = (who, token, extra = {}) => call(sessions.parent[who], '/api/parent/push', {method: 'POST', body: {op: 'register', token, ...extra}});
  const unregister = (who, token) => call(sessions.parent[who], '/api/parent/push', {method: 'POST', body: {op: 'unregister', token}});
  const devicesOf = (phone) => rows('SELECT token, environment, app_version, disabled_at FROM khotwa_push_devices WHERE parent_phone = ? ORDER BY token', phone);
  const platformsOf = (phone) => rows('SELECT token, platform FROM khotwa_push_devices WHERE parent_phone = ? ORDER BY token', phone);

  await check('only a signed-in parent reaches the push route; every other role and a stranger are turned away', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/parent/push')).allowed, false, `${who} GET`);
      assert.equal((await gate(cookie, '/api/parent/push', {method: 'POST'})).allowed, false, `${who} POST`);
    }
    assert.equal((await gate(sessions.parent.a, '/api/parent/push')).allowed, true);
    assert.equal((await gate(sessions.parent.a, '/api/parent/push', {method: 'POST'})).allowed, true);
  });

  await check('a parent registers her phone; it is stored for her number with the environment and version, and counted', async () => {
    assert.deepEqual((await call(sessions.parent.a, '/api/parent/push')).json, {devices: 0});
    const answer = await register('a', hex('A0', 1).toUpperCase(), {environment: 'sandbox', appVersion: '1.0.3<x>'});
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual(await devicesOf(phones.a), [{token: hex('a0', 1), environment: 'sandbox', app_version: '1.0.3x', disabled_at: null}]);
    assert.deepEqual((await call(sessions.parent.a, '/api/parent/push')).json, {devices: 1});
    assert.equal((await register('a', hex('a0', 1))).status, 200, 'registering again is fine');
    assert.equal((await devicesOf(phones.a))[0].environment, 'production', 'and the latest word counts');
  });

  await check('a wrong token, environment, operation or body is refused and nothing is stored', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_push_devices'))[0].n;
    for (const body of [{op: 'register', token: 'short'}, {op: 'register'}, {op: 'register', token: hex('a0', 2), environment: 'dev'}, {op: 'delete', token: hex('a0', 2)}, {token: hex('a0', 2)}, [], 'x']) {
      const answer = await call(sessions.parent.a, '/api/parent/push', {method: 'POST', body});
      assert.equal(answer.status, 400, JSON.stringify(body));
    }
    assert.equal((await call(sessions.parent.a, '/api/parent/push', {method: 'POST', body: {op: 'register', token: hex('a0', 2)}, headers: {origin: 'https://evil.example'}})).status, 403);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_push_devices'))[0].n, before);
  });

  await check('an iPhone is the default; an Android phone registers its Firebase token as sent (case kept) with platform android', async () => {
    assert.deepEqual(await platformsOf(phones.a), [{token: hex('a0', 1), platform: 'ios'}], 'no platform means an iPhone');
    const answer = await register('a', fcm('aB', 1), {platform: 'android', environment: 'production', appVersion: '1.0.0'});
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual(await platformsOf(phones.a), [{token: fcm('aB', 1), platform: 'android'}, {token: hex('a0', 1), platform: 'ios'}].sort((x, y) => (x.token < y.token ? -1 : 1)));
    assert.equal((await devicesOf(phones.a)).find((r) => r.token === fcm('aB', 1)).app_version, '1.0.0');
    assert.deepEqual((await call(sessions.parent.a, '/api/parent/push')).json, {devices: 2});
    assert.equal((await register('a', hex('a0', 1), {platform: 'ios'})).status, 200, 'an explicit ios is fine too');
  });

  await check('a wrong platform, or a token that does not fit its platform, is refused with the route\'s own errors and nothing is stored', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_push_devices'))[0].n;
    const refused = [
      [{op: 'register', token: fcm('a', 2), platform: 'web'}, 'نوع الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2), platform: 'Android'}, 'نوع الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2), platform: null}, 'نوع الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2), platform: 1}, 'نوع الجهاز غير صحيح'],
      [{op: 'unregister', token: fcm('a', 2), platform: 'web'}, 'نوع الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2)}, 'رمز الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2), platform: 'ios'}, 'رمز الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2) + '/x', platform: 'android'}, 'رمز الجهاز غير صحيح'],
      [{op: 'register', token: 'short:token', platform: 'android'}, 'رمز الجهاز غير صحيح'],
      [{op: 'register', token: 'a'.repeat(1025), platform: 'android'}, 'رمز الجهاز غير صحيح'],
      [{op: 'register', token: fcm('a', 2), platform: 'android', environment: 'dev'}, 'بيئة غير صحيحة'],
      [{op: 'delete', token: fcm('a', 2), platform: 'android'}, 'طلب غير صحيح'],
    ];
    for (const [body, error] of refused) {
      const answer = await call(sessions.parent.a, '/api/parent/push', {method: 'POST', body});
      assert.deepEqual([answer.status, answer.json?.error], [400, error], JSON.stringify(body).slice(0, 90));
    }
    assert.equal((await call(sessions.parent.a, '/api/parent/push', {method: 'POST', body: {op: 'register', token: fcm('a', 2), platform: 'android'}, headers: {origin: 'https://evil.example'}})).status, 403, 'the origin check holds for Android too');
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_push_devices'))[0].n, before);
  });

  await check('the Android app signs out without a platform and its phone is taken back; another parent cannot take it', async () => {
    assert.equal((await unregister('b', fcm('aB', 1))).status, 200);
    assert.ok((await platformsOf(phones.a)).some((r) => r.token === fcm('aB', 1)), 'parent b cannot remove parent a’s Android phone');
    assert.equal((await unregister('a', fcm('aB', 1).toLowerCase())).status, 200);
    assert.ok((await platformsOf(phones.a)).some((r) => r.token === fcm('aB', 1)), 'a Firebase token is matched exactly, not lower-cased');
    assert.equal((await unregister('a', fcm('aB', 1))).status, 200);
    assert.deepEqual(await platformsOf(phones.a), [{token: hex('a0', 1), platform: 'ios'}]);
    assert.equal((await register('a', fcm('aB', 1), {platform: 'android'})).status, 200);
    assert.equal((await call(sessions.parent.a, '/api/parent/push', {method: 'POST', body: {op: 'unregister', token: fcm('aB', 1), platform: 'android'}})).status, 200, 'with the platform named it works too');
    assert.deepEqual(await platformsOf(phones.a), [{token: hex('a0', 1), platform: 'ios'}]);
    assert.equal((await unregister('a', 'not a token!')).status, 400);
  });

  await check('a phone belongs to the parent who signed in last, and a parent can only take back her own', async () => {
    assert.equal((await register('b', hex('a0', 1))).status, 200);
    assert.deepEqual((await devicesOf(phones.a)).map((r) => r.token), [], 'the first parent no longer has it');
    assert.deepEqual((await devicesOf(phones.b)).map((r) => r.token), [hex('a0', 1)]);
    assert.equal((await unregister('a', hex('a0', 1))).status, 200);
    assert.deepEqual((await devicesOf(phones.b)).map((r) => r.token), [hex('a0', 1)], 'parent a cannot remove parent b’s phone');
    assert.equal((await unregister('b', hex('a0', 1))).status, 200);
    assert.deepEqual(await devicesOf(phones.b), []);
  });

  await check('a parent keeps her newest phones only', async () => {
    for (let i = 0; i < PUSH_LIMITS.devicesPerParent + 3; i++) {
      await DB.prepare('INSERT INTO khotwa_push_devices(token, parent_phone, created_at, last_seen_at) VALUES(?,?,?,?)').bind(hex('c0', i), phones.a, '2026-12-01T00:00:00.000Z', `2026-12-01T00:00:${String(i).padStart(2, '0')}.000Z`).run();
    }
    assert.equal((await register('a', hex('d0', 1))).status, 200);
    const kept = (await devicesOf(phones.a)).map((r) => r.token);
    assert.equal(kept.length, PUSH_LIMITS.devicesPerParent);
    assert.ok(kept.includes(hex('d0', 1)), 'the one just registered is kept');
    assert.ok(!kept.includes(hex('c0', 0)), 'the oldest went');
    await DB.prepare('DELETE FROM khotwa_push_devices').run();
  });

  await check('old alert markers are swept when a phone registers', async () => {
    await DB.prepare('INSERT INTO khotwa_push_sent(dedupe_key, created_at) VALUES(?,?), (?,?)').bind('old', '2020-01-01T00:00:00.000Z', 'new', new Date().toISOString()).run();
    assert.equal((await register('a', hex('d0', 1))).status, 200);
    assert.deepEqual((await rows('SELECT dedupe_key FROM khotwa_push_sent')).map((r) => r.dedupe_key), ['new']);
  });

  // ---- the hooks
  Object.assign(env, {KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1:3765/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: 'r'.repeat(40)});
  await DB.prepare('DELETE FROM khotwa_push_devices').run();
  assert.equal((await register('a', hex('e0', 1))).status, 200);
  const notice = {studentIds: [childA.id], category: 'late', title: 'تأخر صباحي', body: 'تأخر ابنكم اليوم عن الطابور الصباحي 15 دقيقة.\nنأمل مراجعة سبب التأخر.', priority: 'normal'};

  await check('a notice from Student Affairs puts a push on the parent’s phone, with no name and no text of the notice', async () => {
    relayCalls.length = 0;
    const sent = await call(sessions.deputy.a, '/api/inbox', {method: 'POST', body: {op: 'send-student', data: notice}});
    assert.equal(sent.status, 200, sent.text);
    assert.equal(relayCalls.length, 1);
    assert.equal(relayCalls[0].url, 'http://127.0.0.1:3765/internal/push');
    assert.equal(relayCalls[0].token, 'r'.repeat(40));
    assert.deepEqual(relayCalls[0].devices.map((d) => d.token), [hex('e0', 1)]);
    assert.equal(relayCalls[0].message.kind, 'notice');
    const shown = relayCalls[0].message.title + relayCalls[0].message.body;
    for (const secret of [childA.name, notice.title, notice.body.slice(0, 10), '15']) assert.ok(!shown.includes(secret), `the lock screen does not show «${secret}»`);
  });

  await check('a parent with an Android phone gets the same notice there, sent to the relay with its platform', async () => {
    assert.equal((await register('a', fcm('aB', 9), {platform: 'android'})).status, 200);
    relayCalls.length = 0;
    const sent = await call(sessions.deputy.a, '/api/inbox', {method: 'POST', body: {op: 'send-student', data: {...notice, title: 'عنوان للأندرويد', body: 'نص للأندرويد هنا.'}}});
    assert.equal(sent.status, 200, sent.text);
    assert.equal(relayCalls.length, 1);
    const byToken = new Map(relayCalls[0].devices.map((d) => [d.token, d.platform]));
    assert.deepEqual([byToken.get(hex('e0', 1)), byToken.get(fcm('aB', 9))], ['ios', 'android']);
    assert.equal(relayCalls[0].message.kind, 'notice');
    assert.equal((await unregister('a', fcm('aB', 9))).status, 200);
  });

  await check('a notice to a parent with no phone set up asks the relay for nothing', async () => {
    await DB.prepare('DELETE FROM khotwa_push_devices').run();
    relayCalls.length = 0;
    assert.equal((await call(sessions.deputy.a, '/api/inbox', {method: 'POST', body: {op: 'send-student', data: {...notice, title: 'عنوان آخر للتجربة', body: 'نص آخر للتجربة هنا.'}}})).status, 200);
    assert.equal(relayCalls.length, 0);
    assert.equal((await register('a', hex('e0', 1))).status, 200);
  });

  await check('the answer to a leave request puts a push on the parent’s phone', async () => {
    const day = addDays(saudiDay(), 1);
    const asked = await call(sessions.parent.a, '/api/parent/leave', {method: 'POST', body: {op: 'create', schoolId: A.id, studentId: childA.id, date: day, time: '10:30', reason: 'موعد في المستشفى'}});
    assert.equal(asked.status, 200, asked.text);
    relayCalls.length = 0;
    const decided = await call(sessions.deputy.a, '/api/leave', {method: 'POST', body: {op: 'decide', id: asked.json.id, decision: 'approved', note: 'تم'}});
    assert.equal(decided.status, 200, decided.text);
    assert.equal(decided.json.notified, true);
    assert.equal(relayCalls.length, 1);
    assert.equal(relayCalls[0].message.kind, 'leave');
    assert.ok(relayCalls[0].message.notificationId, 'the push names the notice to open');
    assert.deepEqual(relayCalls[0].devices.map((d) => d.token), [hex('e0', 1)]);
  });

  await check('an announcement to parents reaches their phones; one to other roles does not', async () => {
    const ad = {category: 'announcement', title: 'إعلان للتجربة', body: 'سيتم تحديث النظام مساء الخميس.', priority: 'normal', schoolIds: []};
    relayCalls.length = 0;
    assert.equal((await call(sessions.admin.default, '/api/inbox', {method: 'POST', body: {op: 'send-announcement', data: {...ad, roles: ['deputy']}}})).status, 200);
    assert.equal(relayCalls.length, 0, 'not for parents');
    const sent = await call(sessions.admin.default, '/api/inbox', {method: 'POST', body: {op: 'send-announcement', data: {...ad, title: 'إعلان للأولياء', body: 'نص الإعلان للأولياء هنا.', roles: ['parent']}}});
    assert.equal(sent.status, 200, sent.text);
    assert.equal(relayCalls.length, 1);
    assert.equal(relayCalls[0].message.kind, 'announcement');
    assert.equal(relayCalls[0].message.notificationId, sent.json.id);
  });

  await check('a relay that is down does not stop a notice from being saved', async () => {
    const fetchWas = globalThis.fetch;
    globalThis.fetch = async (url, init) => { if (String(url).includes('/internal/push')) throw new Error('connect ECONNREFUSED'); return fetchWas(url, init); };
    const log = console.error; console.error = () => {};
    try {
      const sent = await call(sessions.deputy.a, '/api/inbox', {method: 'POST', body: {op: 'send-student', data: {...notice, title: 'عنوان ثالث للتجربة', body: 'نص ثالث للتجربة هنا.'}}});
      assert.equal(sent.status, 200, sent.text);
      assert.equal(sent.json.sent, 1);
    } finally { console.error = log; globalThis.fetch = fetchWas; }
  });

  console.log(`Push notification routes passed: ${checks} checks.`);
} finally {
  globalThis.fetch = realFetch;
  await harness.close();
}
