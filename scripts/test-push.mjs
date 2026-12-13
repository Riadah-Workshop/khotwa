// Push notifications for parents (lib/push.ts, scripts/apns-sender.mjs, scripts/smtp-relay.mjs, app/api/parent/push, docs/PUSH-NOTIFICATIONS.md).
//   1. The rules: tokens, the relay address, what each push says (and never says)
//   2. The Apple sender, against a local HTTP/2 server that answers the way Apple does
//   3. The relay's push door: its token, its validation, what it passes on
//   4. The website's side on a real SQLite database: who is sent what, dead devices, once-a-day absences, paging
//   5. The pieces agree: routes, hooks, the iOS app, the image and the launcher
import assert from 'node:assert/strict';
import http from 'node:http';
import http2 from 'node:http2';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {generateKeyPairSync, verify} from 'node:crypto';
import {runner} from './support/checks.mjs';
import {
  PUSH_LIMITS, absencePush, announcementPush, broadcastPush, cleanAppVersion, cleanDeviceToken, claimOnce, isPushEnvironment, leavePush, noticePush, phonesWithDevices, pushAbsences,
  pushPhone, pushRelayUrl, sendPush, sentKey,
} from '../lib/push.ts';
import {parentPhone} from '../lib/parent-view.ts';
import {KINDS, apnsConfigFrom, apnsPayload, createApnsSender, providerToken} from './apns-sender.mjs';
import {createRelayServer} from './smtp-relay.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const hex = (prefix, n = 0) => (prefix + n.toString(16).padStart(62, '0')).slice(0, 64);

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('a device token is 64 to 200 hex characters, lower-cased and trimmed', () => {
  assert.equal(cleanDeviceToken(hex('ab')), hex('ab'));
  assert.equal(cleanDeviceToken('  ' + hex('AB').toUpperCase() + '\n'), hex('ab'));
  assert.equal(cleanDeviceToken('a'.repeat(200)), 'a'.repeat(200));
  for (const bad of ['', 'abc', 'a'.repeat(63), 'a'.repeat(201), 'g'.repeat(64), hex('ab') + ' x', null, undefined, 5, {}, ['a'.repeat(64)]]) assert.equal(cleanDeviceToken(bad), null, String(bad));
});

await check('the phone rule copied into lib/push.ts answers exactly like the website\'s own (lib/parent-view.ts)', () => {
  for (const sample of ['0501111111', '0511111111', '٠٥٠١١١١١١١', '۰۵۰۱۱۱۱۱۱۱', '+966501111111', '00966501111111', '966 50 111 1111', '(05) 0111-1111', '0601111111', '05011111', '050111111111', '', null, undefined, 5, {}]) {
    assert.equal(pushPhone(sample), parentPhone(sample), `pushPhone agrees with parentPhone for ${JSON.stringify(sample)}`);
  }
  assert.equal(pushPhone('٠٥٠١١١١١١١'), '0501111111');
  assert.doesNotMatch(fs.readFileSync('lib/push.ts', 'utf8'), /^import /m, 'lib/push.ts imports nothing, so every loader can read it');
});

await check('the environment and the app version are closed or cleaned', () => {
  assert.equal(isPushEnvironment('production') && isPushEnvironment('sandbox'), true);
  for (const bad of ['', 'Production', 'dev', null, 1]) assert.equal(isPushEnvironment(bad), false);
  assert.equal(cleanAppVersion('1.0.3'), '1.0.3');
  assert.equal(cleanAppVersion('1.0<script>'), '1.0script');
  assert.equal(cleanAppVersion('9'.repeat(50)).length, 20);
  assert.equal(cleanAppVersion(null), '');
});

await check('the relay is only ever the private local one', () => {
  assert.equal(pushRelayUrl({KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1:3765/internal/mail'}), 'http://127.0.0.1:3765/internal/push');
  assert.equal(pushRelayUrl({KHOTWA_PUSH_RELAY_URL: 'http://127.0.0.1:3765/internal/push'}), 'http://127.0.0.1:3765/internal/push');
  assert.equal(pushRelayUrl({KHOTWA_PUSH_RELAY_URL: 'http://localhost:9/internal/push'}), 'http://localhost:9/internal/push');
  for (const bad of ['https://evil.example/internal/push', 'http://127.0.0.1.evil.example/internal/push', 'http://10.0.0.5:3765/internal/push', 'http://127.0.0.1:3765/internal/mail', 'http://user@127.0.0.1/internal/push', '']) {
    assert.equal(pushRelayUrl({KHOTWA_PUSH_RELAY_URL: bad}), null, bad);
  }
  for (const bad of ['https://evil.example/internal/mail', 'http://127.0.0.1.evil.example/internal/mail', 'http://10.0.0.5:3765/internal/mail', 'http://127.0.0.1:3765/internal/push', 'http://user@127.0.0.1/internal/mail', '']) {
    assert.equal(pushRelayUrl({KHOTWA_SMTP_RELAY_URL: bad}), null, bad);
  }
  assert.equal(pushRelayUrl({}), null);
});

await check('every push is short, fixed text with no child, no reason and no note in it', () => {
  const all = [noticePush('n1'), leavePush('n2'), announcementPush('n3'), absencePush()];
  assert.deepEqual(all.map((m) => m.kind), ['notice', 'leave', 'announcement', 'absence']);
  for (const message of all) {
    assert.ok(KINDS.has(message.kind), message.kind);
    assert.ok(message.title.length > 0 && message.title.length <= 60, message.title);
    assert.ok(message.body.length > 0 && message.body.length <= 140, message.body);
    assert.doesNotMatch(message.title + message.body, /\d/, 'no number, date or phone');
  }
  assert.equal(noticePush('n1').notificationId, 'n1');
  assert.equal(absencePush().notificationId, undefined);
  assert.equal(noticePush().title, 'إشعار من المدرسة', 'every category of notice looks the same on a lock screen');
  assert.match(absencePush().body, /غياب/);
  for (const fn of [noticePush, leavePush, announcementPush, absencePush]) assert.ok(fn.length <= 1, `${fn.name} takes at most an id, never a name`);
});

await check('the alert marker names the school, the child and the day', () => {
  assert.equal(sentKey('s1', 'st9', '2026-12-13'), 'absent:s1:st9:2026-12-13');
});

// ---- 2. The Apple sender ----------------------------------------------------------------------------------------------------------------

const {privateKey, publicKey} = generateKeyPairSync('ec', {namedCurve: 'P-256'});
const pem = privateKey.export({type: 'pkcs8', format: 'pem'});
const goodEnv = {KHOTWA_APNS_KEY_BASE64: Buffer.from(pem).toString('base64'), KHOTWA_APNS_KEY_ID: 'ABC123DEFG', KHOTWA_APNS_TEAM_ID: 'TEAM123456'};

await check('the Apple settings are read from either form of the key, and refused when anything is wrong', () => {
  const config = apnsConfigFrom(goodEnv);
  assert.deepEqual([config.keyId, config.teamId, config.topic], ['ABC123DEFG', 'TEAM123456', 'com.riadah.khotwa']);
  assert.equal(apnsConfigFrom({KHOTWA_APNS_KEY_P8: pem.replace(/\n/g, '\\n'), KHOTWA_APNS_KEY_ID: 'ABC123DEFG', KHOTWA_APNS_TEAM_ID: 'TEAM123456', KHOTWA_APNS_TOPIC: 'com.example.app'}).topic, 'com.example.app');
  for (const change of [{KHOTWA_APNS_KEY_BASE64: ''}, {KHOTWA_APNS_KEY_BASE64: 'bm90IGEga2V5'}, {KHOTWA_APNS_KEY_ID: 'short'}, {KHOTWA_APNS_KEY_ID: ''}, {KHOTWA_APNS_TEAM_ID: 'lower12345'}, {KHOTWA_APNS_TOPIC: 'bad topic!'}]) {
    assert.equal(apnsConfigFrom({...goodEnv, ...change}), null, JSON.stringify(change));
  }
  assert.equal(apnsConfigFrom({}), null);
});

await check('the provider token is a valid ES256 JWT for the key and team', () => {
  const config = apnsConfigFrom(goodEnv);
  const jwt = providerToken(config, 1_800_000_000);
  const [header, claims, signature] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), {alg: 'ES256', kid: 'ABC123DEFG'});
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), {iss: 'TEAM123456', iat: 1_800_000_000});
  assert.equal(Buffer.from(signature, 'base64url').length, 64, 'raw r||s, not DER');
  assert.equal(verify('sha256', Buffer.from(`${header}.${claims}`), {key: publicKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(signature, 'base64url')), true);
  assert.equal(verify('sha256', Buffer.from(`${header}.${claims}x`), {key: publicKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(signature, 'base64url')), false);
});

await check('the payload carries the short text, the kind and the notice id, and nothing else', () => {
  assert.deepEqual(apnsPayload({title: 'ت', body: 'ب', kind: 'leave', notificationId: 'n9'}), {aps: {alert: {title: 'ت', body: 'ب'}, sound: 'default', 'thread-id': 'leave'}, kind: 'leave', nid: 'n9'});
  assert.equal(apnsPayload({title: 'ت', body: 'ب', kind: 'absence'}).nid, '');
});

// A local HTTP/2 server that answers by the first letter of the token, the way Apple's does.
const seenByApple = [];
function appleServer(label) {
  const server = http2.createServer();
  server.on('stream', (stream, headers) => {
    let text = '';
    stream.on('data', (chunk) => { text += chunk; });
    stream.on('end', () => {
      seenByApple.push({label, path: headers[':path'], method: headers[':method'], authorization: headers.authorization, topic: headers['apns-topic'], pushType: headers['apns-push-type'], priority: headers['apns-priority'], expiration: headers['apns-expiration'], body: text});
      const token = String(headers[':path']).split('/').pop();
      const answers = {a: [200, ''], b: [410, 'Unregistered'], c: [400, 'BadDeviceToken'], d: [403, 'ExpiredProviderToken'], e: [500, 'InternalServerError'], f: [400, 'PayloadEmpty']};
      const [status, reason] = answers[token[0]] || [500, 'x'];
      stream.respond({':status': status, 'content-type': 'application/json'});
      stream.end(reason ? JSON.stringify({reason}) : '');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({server, url: `http://127.0.0.1:${server.address().port}`})));
}
const production = await appleServer('production');
const sandbox = await appleServer('sandbox');
let clock = 1_800_000_000_000;
const sender = createApnsSender({config: apnsConfigFrom(goodEnv), hosts: {production: production.url, sandbox: sandbox.url}, now: () => clock});
const message = {title: 'الحضور والغياب', body: 'نص قصير', kind: 'absence', notificationId: 'n1'};
try {
  await check('each answer of Apple becomes sent, gone or failed, in the order asked, on the right host', async () => {
    seenByApple.length = 0;
    const devices = [
      {token: hex('a0', 1), environment: 'production'}, {token: hex('b0', 2), environment: 'production'}, {token: hex('c0', 3), environment: 'production'},
      {token: hex('d0', 4), environment: 'production'}, {token: hex('e0', 5), environment: 'production'}, {token: hex('f0', 6), environment: 'production'},
      {token: hex('a1', 7), environment: 'sandbox'},
    ];
    const results = await sender.send(devices, message);
    assert.deepEqual(results.map((r) => r.status), ['sent', 'gone', 'gone', 'failed', 'failed', 'failed', 'sent']);
    assert.deepEqual(results.map((r) => r.token), devices.map((d) => d.token));
    assert.deepEqual(seenByApple.map((r) => r.label).sort(), ['production', 'production', 'production', 'production', 'production', 'production', 'sandbox']);
    const first = seenByApple.find((r) => r.path.endsWith(hex('a0', 1)));
    assert.deepEqual([first.method, first.path, first.topic, first.pushType, first.priority], ['POST', '/3/device/' + hex('a0', 1), 'com.riadah.khotwa', 'alert', '10']);
    assert.ok(Number(first.expiration) > clock / 1000, 'the alert expires later, not at once');
    assert.deepEqual(JSON.parse(first.body), apnsPayload(message));
    assert.match(first.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  await check('the signed token is reused for forty minutes, renewed after, and renewed at once when Apple refuses it', async () => {
    seenByApple.length = 0;
    await sender.send([{token: hex('a0', 1), environment: 'production'}], message);
    await sender.send([{token: hex('a0', 2), environment: 'production'}], message);
    assert.equal(seenByApple[0].authorization, seenByApple[1].authorization, 'reused');
    clock += 41 * 60 * 1000;
    await sender.send([{token: hex('a0', 3), environment: 'production'}], message);
    assert.notEqual(seenByApple[2].authorization, seenByApple[1].authorization, 'renewed after forty minutes');
    await sender.send([{token: hex('d0', 4), environment: 'production'}], message); // Apple refuses the token
    await sender.send([{token: hex('a0', 5), environment: 'production'}], message);
    assert.notEqual(seenByApple[4].authorization, seenByApple[2].authorization, 'a refused token is not used again');
  });

  await check('more devices than fit at once are all answered', async () => {
    const devices = Array.from({length: 45}, (_, i) => ({token: hex('a0', 100 + i), environment: 'production'}));
    assert.deepEqual((await sender.send(devices, message)).map((r) => r.status), devices.map(() => 'sent'));
  });
} finally {
  sender.close();
  production.server.close();
  sandbox.server.close();
}

await check('an unreachable Apple is "failed", never an exception', async () => {
  const lonely = createApnsSender({config: apnsConfigFrom(goodEnv), hosts: {production: 'http://127.0.0.1:1', sandbox: 'http://127.0.0.1:1'}});
  const results = await lonely.send([{token: hex('a0', 1), environment: 'production'}], message);
  lonely.close();
  assert.deepEqual(results.map((r) => r.status), ['failed']);
});

// ---- 3. The relay's push door -----------------------------------------------------------------------------------------------------------

const RELAY_TOKEN = 'r'.repeat(40);
const sentToApple = [];
const fakeApple = {async send(devices, msg) { sentToApple.push({devices, msg}); return devices.map((d) => ({token: d.token, status: d.token.startsWith('b0') ? 'gone' : 'sent'})); }};
const relay = createRelayServer({token: RELAY_TOKEN, push: fakeApple, deliver: async () => {}});
await new Promise((resolve) => relay.listen(0, '127.0.0.1', resolve));
const relayUrl = `http://127.0.0.1:${relay.address().port}`;
const door = (path, body, token = RELAY_TOKEN) => fetch(relayUrl + path, {method: 'POST', headers: {'content-type': 'application/json', ...(token ? {'x-khotwa-relay-token': token} : {})}, body: typeof body === 'string' ? body : JSON.stringify(body)}).then(async (r) => ({status: r.status, json: await r.json()}));
const goodPush = {devices: [{token: hex('a0', 1), environment: 'production'}, {token: hex('b0', 2), environment: 'sandbox'}], message: {title: 'عنوان', body: 'نص', kind: 'notice', notificationId: ''}};
try {
  await check('the push door needs the relay token, like the mail door', async () => {
    sentToApple.length = 0;
    assert.equal((await door('/internal/push', goodPush, '')).status, 401);
    assert.equal((await door('/internal/push', goodPush, 'wrong'.repeat(10))).status, 401);
    assert.equal((await door('/internal/push', goodPush, RELAY_TOKEN.slice(0, -1) + 'x')).status, 401);
    assert.equal(sentToApple.length, 0);
    assert.equal((await fetch(relayUrl + '/internal/push')).status, 404, 'only POST');
    assert.equal((await fetch(relayUrl + '/internal/health')).status, 200);
  });

  await check('a valid push is handed to Apple as asked and the per-device answers come back', async () => {
    sentToApple.length = 0;
    const answer = await door('/internal/push', goodPush);
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.json, {configured: true, results: [{token: hex('a0', 1), status: 'sent'}, {token: hex('b0', 2), status: 'gone'}]});
    assert.deepEqual(sentToApple[0].devices, goodPush.devices);
    assert.deepEqual(sentToApple[0].msg, {title: 'عنوان', body: 'نص', kind: 'notice', notificationId: ''});
  });

  await check('anything malformed is refused before Apple is asked', async () => {
    sentToApple.length = 0;
    const bad = (change) => ({...goodPush, ...change});
    const refused = [
      bad({devices: []}), bad({devices: 'x'}), bad({devices: Array.from({length: 401}, (_, i) => ({token: hex('a0', i), environment: 'production'}))}),
      bad({devices: [{token: 'short', environment: 'production'}]}), bad({devices: [{token: hex('a0', 1), environment: 'dev'}]}), bad({devices: [{token: hex('A0', 1).toUpperCase(), environment: 'production'}]}),
      bad({message: {...goodPush.message, kind: 'spam'}}), bad({message: {...goodPush.message, title: ''}}), bad({message: {...goodPush.message, body: 'x'.repeat(401)}}), bad({message: {...goodPush.message, notificationId: 'x'.repeat(81)}}),
      bad({message: null}), bad({message: {title: 'a', body: 'b', kind: 'notice'}}), null, [],
    ];
    for (const body of refused) assert.equal((await door('/internal/push', body)).status, 400, JSON.stringify(body)?.slice(0, 80));
    assert.equal((await quiet(() => door('/internal/push', '{not json'))).status, 502);
    assert.equal(sentToApple.length, 0);
  });

  await check('without the Apple settings the relay says "not configured" and sends nothing', async () => {
    for (const key of Object.keys(process.env)) if (key.startsWith('KHOTWA_APNS_')) delete process.env[key];
    const bare = createRelayServer({token: RELAY_TOKEN, deliver: async () => {}});
    await new Promise((resolve) => bare.listen(0, '127.0.0.1', resolve));
    const answer = await fetch(`http://127.0.0.1:${bare.address().port}/internal/push`, {method: 'POST', headers: {'content-type': 'application/json', 'x-khotwa-relay-token': RELAY_TOKEN}, body: JSON.stringify(goodPush)});
    assert.deepEqual([answer.status, await answer.json()], [200, {configured: false, results: []}]);
    bare.close();
  });
} finally {
  relay.close();
}

// ---- 4. The website's side, on a real database ------------------------------------------------------------------------------------------

const D1 = (sqlite) => {
  const wrap = (text, params = []) => ({
    bind: (...args) => wrap(text, args),
    async first() { return sqlite.prepare(text).get(...params) || null; },
    async all() { return {results: sqlite.prepare(text).all(...params)}; },
    async run() { const done = sqlite.prepare(text).run(...params); return {meta: {changes: Number(done.changes)}}; },
  });
  return {prepare: wrap};
};
const central = new DatabaseSync(':memory:');
central.exec(fs.readFileSync('drizzle/0044_push_devices.sql', 'utf8'));
central.exec('CREATE TABLE khotwa_parent_memberships (phone TEXT NOT NULL, school_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1)');
const school = new DatabaseSync(':memory:');
school.exec('CREATE TABLE students (id TEXT PRIMARY KEY, phone TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)');
const DB = D1(central);
const TENANT = D1(school);
const addDevice = (token, phone, {environment = 'production', disabled = null, seen = '2026-12-10T08:00:00.000Z'} = {}) => central.prepare('INSERT INTO khotwa_push_devices(token, parent_phone, environment, created_at, last_seen_at, disabled_at) VALUES(?,?,?,?,?,?)').run(token, phone, environment, seen, seen, disabled);
const env = {DB, KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1:3765/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: RELAY_TOKEN};
const P1 = '0501111111', P2 = '0502222222', P3 = '0503333333';

// What the website sends to the relay, and what the relay answers; the real fetch is replaced for this part.
const calls = [];
let answer = (devices) => ({results: devices.map((d) => ({token: d.token, status: d.token.startsWith('b0') ? 'gone' : 'sent'}))});
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  calls.push({url, token: init.headers['x-khotwa-relay-token'], body});
  const produced = answer(body.devices);
  return produced instanceof Response ? produced : Response.json(produced);
};
try {
  addDevice(hex('a0', 1), P1);
  addDevice(hex('a1', 2), P1, {environment: 'sandbox', seen: '2026-12-12T08:00:00.000Z'});
  addDevice(hex('a2', 3), P1, {disabled: '2026-12-01T00:00:00.000Z'});
  addDevice(hex('b0', 4), P2);

  await check('a push goes to the parent’s switched-on devices only, to the private relay, with its token', async () => {
    calls.length = 0;
    const result = await sendPush(env, [P1, P1, ''], noticePush('n1'));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://127.0.0.1:3765/internal/push');
    assert.equal(calls[0].token, RELAY_TOKEN);
    assert.deepEqual(calls[0].body.devices.map((d) => [d.token, d.environment]), [[hex('a1', 2), 'sandbox'], [hex('a0', 1), 'production']], 'newest first, the switched-off one left out');
    assert.deepEqual(calls[0].body.message, {title: 'إشعار من المدرسة', body: noticePush().body, kind: 'notice', notificationId: 'n1'});
    assert.deepEqual(result, {devices: 2, sent: 2, removed: 0, failed: 0});
  });

  await check('a device Apple calls gone is switched off and never tried again', async () => {
    calls.length = 0;
    assert.deepEqual(await sendPush(env, [P2], absencePush()), {devices: 1, sent: 0, removed: 1, failed: 0});
    assert.ok(central.prepare('SELECT disabled_at FROM khotwa_push_devices WHERE token = ?').get(hex('b0', 4)).disabled_at, 'switched off');
    calls.length = 0;
    assert.deepEqual(await sendPush(env, [P2], absencePush()), {devices: 0, sent: 0, removed: 0, failed: 0});
    assert.equal(calls.length, 0, 'the relay is not even asked');
  });

  await check('nobody is asked when there is nobody to tell, or no relay', async () => {
    calls.length = 0;
    assert.equal((await sendPush(env, [], noticePush())).devices, 0);
    assert.equal((await sendPush(env, [P3], noticePush())).devices, 0);
    assert.equal((await sendPush({...env, KHOTWA_SMTP_RELAY_URL: undefined}, [P1], noticePush())).devices, 0);
    assert.equal((await sendPush({...env, KHOTWA_SMTP_RELAY_TOKEN: undefined}, [P1], noticePush())).devices, 0);
    assert.equal((await sendPush({...env, DB: undefined}, [P1], noticePush())).devices, 0);
    assert.equal(calls.length, 0);
  });

  await check('a relay that is down or refuses is never an exception and the work it reports carries on', async () => {
    const previous = answer;
    answer = () => new Response('{}', {status: 502});
    assert.deepEqual(await sendPush(env, [P1], noticePush()), {devices: 2, sent: 0, removed: 0, failed: 2});
    answer = () => { throw new Error('socket hang up'); };
    assert.deepEqual(await quiet(() => sendPush(env, [P1], noticePush())), {devices: 0, sent: 0, removed: 0, failed: 0});
    answer = () => new Response('not json', {status: 200});
    assert.deepEqual(await quiet(() => sendPush(env, [P1], noticePush())), {devices: 0, sent: 0, removed: 0, failed: 0});
    answer = previous;
  });

  await check('phonesWithDevices names the parents who can be reached', async () => {
    assert.deepEqual([...await phonesWithDevices(DB, [P1, P2, P3, P1])].sort(), [P1]);
  });

  await check('each alert is claimed once', async () => {
    assert.equal(await claimOnce(DB, 'k1'), true);
    assert.equal(await claimOnce(DB, 'k1'), false);
    assert.equal(await claimOnce(DB, 'k2'), true);
  });

  // ---- absences
  school.exec(`INSERT INTO students(id, phone, active) VALUES ('s1','${P1}',1), ('s1b','${P1}',1), ('s2','${P3}',1), ('s3','${P1}',0), ('s4','٠٥٠١١١١١١١',1)`);
  const today = '2026-12-13';
  await check('a child newly absent today tells the parent once, and only a parent with a phone set up', async () => {
    calls.length = 0;
    const input = {schoolId: 'sch1', day: today, today, studentIds: ['s1', 's2', 's3', 'unknown']};
    const result = await pushAbsences(env, TENANT, input);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.message, {title: 'الحضور والغياب', body: absencePush().body, kind: 'absence', notificationId: ''});
    assert.equal(calls[0].body.devices.length, 2, 'both switched-on phones of the parent');
    assert.equal(result.sent, 2);
    assert.ok(central.prepare('SELECT 1 FROM khotwa_push_sent WHERE dedupe_key = ?').get(sentKey('sch1', 's1', today)), 's1 claimed');
    for (const id of ['s2', 's3', 'unknown']) assert.equal(central.prepare('SELECT 1 FROM khotwa_push_sent WHERE dedupe_key = ?').get(sentKey('sch1', id, today)), undefined, `${id} (no phone set up, inactive or unknown) leaves no marker`);
    calls.length = 0;
    await pushAbsences(env, TENANT, input);
    assert.equal(calls.length, 0, 'saving the class again does not tell her again');
    await pushAbsences(env, TENANT, {...input, schoolId: 'sch2'});
    assert.equal(calls.length, 1, 'the same child id in another school is another child');
  });

  await check('two children of one parent are one push, the Arabic-digit phone is the same parent, and another day is a new alert', async () => {
    calls.length = 0;
    await pushAbsences(env, TENANT, {schoolId: 'sch3', day: today, today, studentIds: ['s1', 's1b', 's4']});
    assert.equal(calls.length, 1, 'one message for the parent, however many children');
    assert.equal(calls[0].body.devices.length, 2);
    calls.length = 0;
    await pushAbsences(env, TENANT, {schoolId: 'sch3', day: '2026-12-14', today: '2026-12-14', studentIds: ['s1']});
    assert.equal(calls.length, 1);
  });

  await check('only today’s absences are announced: an older day being corrected, an empty list or a missing relay say nothing', async () => {
    calls.length = 0;
    await pushAbsences(env, TENANT, {schoolId: 'sch4', day: '2026-12-10', today, studentIds: ['s1']});
    await pushAbsences(env, TENANT, {schoolId: 'sch4', day: today, today, studentIds: []});
    await pushAbsences({...env, KHOTWA_SMTP_RELAY_URL: undefined}, TENANT, {schoolId: 'sch4', day: today, today, studentIds: ['s1']});
    assert.equal(calls.length, 0);
    assert.equal(central.prepare("SELECT COUNT(*) AS n FROM khotwa_push_sent WHERE dedupe_key LIKE 'absent:sch4:%'").get().n, 0, 'and no marker is left to hide a later real alert');
  });

  await check('a school database that fails never breaks the save that called it', async () => {
    const broken = {prepare() { throw new Error('no such table: students'); }};
    assert.deepEqual(await quiet(() => pushAbsences(env, broken, {schoolId: 'sch5', day: today, today, studentIds: ['s1']})), {devices: 0, sent: 0, removed: 0, failed: 0});
  });

  // ---- announcements
  await check('an announcement reaches every device, or only the parents of the chosen schools, in pages', async () => {
    central.exec("DELETE FROM khotwa_push_devices; INSERT INTO khotwa_parent_memberships(phone, school_id, enabled) VALUES ('" + P1 + "','sch1',1), ('" + P2 + "','sch2',1), ('" + P3 + "','sch1',0)");
    addDevice(hex('a0', 1), P1); addDevice(hex('a0', 2), P2); addDevice(hex('a0', 3), P3); addDevice(hex('a0', 4), P1, {disabled: '2026-12-01T00:00:00.000Z'});
    calls.length = 0;
    assert.equal((await broadcastPush(env, [], announcementPush('n7'))).devices, 3);
    assert.equal(calls[0].body.message.kind, 'announcement');
    assert.equal(calls[0].body.message.notificationId, 'n7');
    calls.length = 0;
    await broadcastPush(env, ['sch1'], announcementPush());
    assert.deepEqual(calls[0].body.devices.map((d) => d.token), [hex('a0', 1)], 'only the parent with an enabled link to school 1');
    calls.length = 0;
    await broadcastPush(env, ['sch1', 'sch2'], announcementPush());
    assert.deepEqual(calls[0].body.devices.map((d) => d.token), [hex('a0', 1), hex('a0', 2)]);

    central.exec('DELETE FROM khotwa_push_devices');
    for (let i = 0; i < PUSH_LIMITS.perSend + 5; i++) addDevice(hex('a0', 1000 + i), P1);
    calls.length = 0;
    const result = await broadcastPush(env, [], announcementPush());
    assert.deepEqual(calls.map((c) => c.body.devices.length), [PUSH_LIMITS.perSend, 5], 'a page of 400, then the rest');
    assert.equal(result.devices, PUSH_LIMITS.perSend + 5);
    assert.equal(new Set(calls.flatMap((c) => c.body.devices.map((d) => d.token))).size, PUSH_LIMITS.perSend + 5, 'nobody twice');
  });
} finally {
  globalThis.fetch = realFetch;
}

// ---- 5. The pieces agree ----------------------------------------------------------------------------------------------------------------

const read = (path) => fs.readFileSync(path, 'utf8');
const route = read('app/api/parent/push/route.ts');
await check('the route registers and unregisters for the signed-in parent only, and cleans what it stores', () => {
  assert.match(route, /access\?\.role !== 'parent' \|\| !access\.parentPhone\) return json\(\{error: 'غير مصرح'\}, 403\)/);
  assert.equal((route.match(/access\?\.role !== 'parent'/g) || []).length, 2, 'GET and POST both check');
  assert.match(route, /trustedBrowserOrigin\(request, env\.KHOTWA_PUBLIC_ORIGINS\)/);
  for (const op of ['register', 'unregister']) assert.ok(route.includes(`body.op === '${op}'`) || route.includes(`body.op !== '${op}'`), op);
  assert.match(route, /DELETE FROM khotwa_push_devices WHERE token = \? AND parent_phone = \?/, 'a parent can only remove her own');
  assert.match(route, /ON CONFLICT\(token\) DO UPDATE SET parent_phone = excluded\.parent_phone/, 'a phone belongs to whoever signed in last');
  assert.match(route, /PUSH_LIMITS\.devicesPerParent/);
});

await check('the notices, answers, announcements and absences each send a push after the work is saved', () => {
  const inbox = read('app/api/inbox/route.ts');
  assert.ok(inbox.indexOf('await E.DB.batch(statements)') < inbox.indexOf('await sendPush(env, phones, noticePush())'));
  assert.ok(inbox.indexOf("INSERT INTO khotwa_notifications(id, kind, category, priority, title, body, sender_uid") < inbox.indexOf('broadcastPush(env, audience.schools, announcementPush(id))'));
  assert.match(inbox, /if \(audience\.roles\.includes\('parent'\)\) await broadcastPush/);
  const leave = read('app/api/leave/route.ts');
  assert.ok(leave.indexOf('INSERT INTO khotwa_notification_recipients') < leave.indexOf('sendPush(env, [row.parent_phone], leavePush(notificationId))'));
  const data = read('app/api/data/route.ts');
  assert.ok(data.indexOf('const result=await sqlDb.batch([claim,...writes,finish,followSync,correctFollow,audit])') < data.indexOf('await pushAbsences(env,sqlDb,'));
  assert.match(data, /status==='absent'&&prior\.find\(p=>p\.studentId===r\.studentId\)\?\.status!=='absent'/, 'only children who were not absent already');
  const officer = read('app/api/absence-officer/route.ts');
  assert.ok(officer.indexOf("result[0].meta.changes !== 1) return refuse('busy', 409)") < officer.indexOf('await pushAbsences(env, db,'));
  assert.match(officer, /student\.status === 'absent' && before\.get\(student\.id\)\?\.status !== 'absent'/);
});

await check('the app and the server agree on the address, the operations and the fields', () => {
  const app = read('ios/Khotwa/Core/PushRegistration.swift');
  assert.ok(app.includes('"/api/parent/push"'));
  for (const op of ['register', 'unregister']) assert.ok(app.includes(`op: "${op}"`) && route.includes(`'${op}'`), op);
  const fields = [...app.slice(app.indexOf('struct PushBody'), app.indexOf('struct PushAnswer')).matchAll(/(?:let|var) (\w+): String/g)].map((m) => m[1]);
  assert.deepEqual(fields, ['op', 'token', 'environment', 'appVersion']);
  for (const field of ['op', 'token', 'environment', 'appVersion']) assert.ok(route.includes(`body.${field}`), `the server reads ${field}`);
  assert.ok(app.includes('"sandbox"') && app.includes('"production"') && route.includes("'production' | 'sandbox'") === false && /isPushEnvironment/.test(route), 'both environments exist on both sides');
  assert.match(app, /String\(format: "%02x", \$0\)/, 'lower-case hex, as the server stores it');
});

await check('the app asks only after a parent signs in, takes the token back before signing out, and the entitlement is declared', () => {
  const session = read('ios/Khotwa/Core/SessionStore.swift');
  assert.match(session, /if account\.kind == \.parent, let push = push \{ Task \{ await push\.parentSignedIn\(\) \} \}/);
  const signOut = session.slice(session.indexOf('func signOut()'));
  assert.ok(signOut.indexOf('await push?.parentSignedOut()') > 0 && signOut.indexOf('await push?.parentSignedOut()') < signOut.indexOf('await api.endSession()'), 'unregister while the session cookie still works');
  assert.match(read('ios/Khotwa/KhotwaApp.swift'), /@UIApplicationDelegateAdaptor\(AppDelegate\.self\)/);
  const project = read('ios/project.yml');
  assert.match(project, /entitlements:\s+path: Khotwa\/Khotwa\.entitlements\s+properties:\s+aps-environment: development/);
  const delegate = read('ios/Khotwa/Core/PushRegistration.swift');
  assert.ok(delegate.includes('didRegisterForRemoteNotificationsWithDeviceToken') && delegate.includes('willPresent'));
  assert.ok(delegate.includes('XCTestConfigurationFilePath'), 'the unit tests never touch the notification centre');
});

await check('the image carries the sender, the launcher gives the website the relay address, and the key never reaches the website', () => {
  assert.ok(read('Dockerfile').includes('COPY --from=build /app/scripts/apns-sender.mjs ./scripts/apns-sender.mjs'));
  const launcher = read('scripts/launch-vps-preview.mjs');
  assert.ok(launcher.includes("KHOTWA_PUSH_RELAY_URL:'http://127.0.0.1:3765/internal/push'"));
  const vars = launcher.slice(launcher.indexOf('const vars=['), launcher.indexOf('const file='));
  assert.ok(vars.includes("'KHOTWA_PUSH_RELAY_URL'"));
  assert.doesNotMatch(vars, /APNS/, 'the Apple key is for the relay only, never a worker variable');
  for (const file of ['lib/push.ts', 'app/api/parent/push/route.ts', 'app/api/inbox/route.ts']) assert.doesNotMatch(read(file), /APNS|apns-topic|api\.push\.apple\.com/, `${file} knows nothing of Apple`);
  assert.match(read('lib/app-diagnostics.ts'), /\['khotwa_push_devices'\],\s+\['khotwa_push_sent'\]/);
});

console.log(`Push notifications passed: ${checks} checks.`);
