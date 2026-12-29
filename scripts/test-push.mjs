// Push notifications for parents (lib/push.ts, scripts/apns-sender.mjs, scripts/fcm-sender.mjs, scripts/smtp-relay.mjs, app/api/parent/push,
// docs/PUSH-NOTIFICATIONS.md).
//   1. The rules: tokens, the relay address, what each push says (and never says)
//   2. The Apple sender, against a local HTTP/2 server that answers the way Apple does
//   2b. The Firebase (Android) sender, with fetch replaced by a function that answers the way Google does
//   3. The relay's push door: its token, its validation, what it passes on (iPhones to Apple, Android phones to Firebase)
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
  PUSH_LIMITS, absencePush, announcementPush, broadcastPush, busPush, cleanAppVersion, cleanDeviceToken, claimOnce, isPushEnvironment, isPushPlatform, leavePush, noticePush, phonesWithDevices, pushAbsences,
  pushPhone, pushRelayUrl, sendPush, sentKey,
} from '../lib/push.ts';
import {parentPhone} from '../lib/parent-view.ts';
import {KINDS, apnsConfigFrom, apnsPayload, createApnsSender, providerToken, timeToLive} from './apns-sender.mjs';
import {ANDROID_CHANNEL, FCM_SCOPE, GOOGLE_TOKEN_URL, KINDS as FCM_KINDS, createFcmSender, fcmConfigFrom, fcmMessage, serviceAccountAssertion, timeToLive as fcmTimeToLive} from './fcm-sender.mjs';
import {createRelayServer} from './smtp-relay.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const hex = (prefix, n = 0) => (prefix + n.toString(16).padStart(62, '0')).slice(0, 64);
// A Firebase registration token looks like this: an instance id, a colon, then a long mixed-case string with '-' and '_'.
const fcm = (prefix, n = 0) => `${prefix}Xy_${n}:APA91b` + 'Hk-Q_z9'.repeat(20);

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

await check('an Android (Firebase) token keeps its case and allows letters, digits, "-", "_" and ":"; the platform is ios or android', () => {
  const token = fcm('cA', 1);
  assert.ok(token.length > 140);
  assert.equal(cleanDeviceToken(token, 'android'), token, 'case kept: Firebase tokens are case-sensitive');
  assert.equal(cleanDeviceToken('  ' + token + '\n', 'android'), token, 'trimmed');
  assert.equal(cleanDeviceToken(hex('ab'), 'android'), hex('ab'));
  assert.equal(cleanDeviceToken('a'.repeat(1024), 'android'), 'a'.repeat(1024));
  for (const bad of ['', 'a'.repeat(31), 'a'.repeat(1025), token + ' x', token + '/', token + '.', token + '=', 'تطبيق'.repeat(10), null, 5, {}]) assert.equal(cleanDeviceToken(bad, 'android'), null, String(bad).slice(0, 40));
  assert.equal(cleanDeviceToken(token), null, 'without a platform it is an iPhone token, and a Firebase token is not one');
  assert.equal(cleanDeviceToken(token, 'ios'), null);
  assert.equal(isPushPlatform('ios') && isPushPlatform('android'), true);
  for (const bad of ['', 'Android', 'web', 'huawei', null, 1, undefined]) assert.equal(isPushPlatform(bad), false, String(bad));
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
    assert.equal(Number(first.expiration), Math.floor(clock / 1000) + 12 * 3600, 'half a day when the message says nothing');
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


// ---- 2b. The Firebase (Android) sender ------------------------------------------------------------------------------------------------

const rsa = generateKeyPairSync('rsa', {modulusLength: 2048});
const rsaPem = rsa.privateKey.export({type: 'pkcs8', format: 'pem'});
// A made-up service account in the shape of the JSON key Google lets you download; the key is generated here and is not a real one.
const account = {type: 'service_account', project_id: 'khotwa-test', private_key_id: '0123456789abcdef0123456789abcdef01234567', private_key: rsaPem, client_email: 'push-sender@khotwa-test.iam.gserviceaccount.com', client_id: '1', token_uri: GOOGLE_TOKEN_URL};
const fcmEnv = {KHOTWA_FCM_SERVICE_ACCOUNT_BASE64: Buffer.from(JSON.stringify(account)).toString('base64')};

await check('the Firebase settings are read from the service account (base64 or plain JSON), and refused when anything is wrong', () => {
  const config = fcmConfigFrom(fcmEnv);
  assert.deepEqual([config.projectId, config.clientEmail, config.keyId], ['khotwa-test', account.client_email, account.private_key_id]);
  assert.equal(fcmConfigFrom({KHOTWA_FCM_SERVICE_ACCOUNT: JSON.stringify(account)}).projectId, 'khotwa-test');
  assert.equal(fcmConfigFrom({...fcmEnv, KHOTWA_FCM_PROJECT_ID: 'other-project'}).projectId, 'other-project');
  const bad = (change) => ({KHOTWA_FCM_SERVICE_ACCOUNT: JSON.stringify({...account, ...change})});
  for (const env of [{}, {KHOTWA_FCM_SERVICE_ACCOUNT: ''}, {KHOTWA_FCM_SERVICE_ACCOUNT: '{not json'}, {KHOTWA_FCM_SERVICE_ACCOUNT_BASE64: 'bm90IGpzb24='}, {KHOTWA_FCM_SERVICE_ACCOUNT: 'null'},
    bad({private_key: ''}), bad({private_key: '-----BEGIN PRIVATE KEY-----\nbroken\n-----END PRIVATE KEY-----\n'}), bad({client_email: ''}), bad({client_email: 'no-at-sign'}), bad({project_id: ''}), bad({project_id: 'Bad Project!'})]) {
    assert.equal(fcmConfigFrom(env), null, JSON.stringify(env).slice(0, 80));
  }
  assert.equal(fcmConfigFrom(bad({private_key_id: 'not hex!'})).keyId, '', 'a strange key id is left out, not trusted');
});

await check('the request for an access token is an RS256 JWT for the service account, the messaging scope and Google\'s token address', () => {
  const config = fcmConfigFrom(fcmEnv);
  const jwt = serviceAccountAssertion(config, 1_800_000_000);
  const [header, claims, signature] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), {alg: 'RS256', typ: 'JWT', kid: account.private_key_id});
  assert.deepEqual(JSON.parse(Buffer.from(claims, 'base64url')), {iss: account.client_email, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat: 1_800_000_000, exp: 1_800_003_600});
  assert.equal(FCM_SCOPE, 'https://www.googleapis.com/auth/firebase.messaging');
  assert.equal(GOOGLE_TOKEN_URL, 'https://oauth2.googleapis.com/token');
  assert.equal(verify('sha256', Buffer.from(`${header}.${claims}`), rsa.publicKey, Buffer.from(signature, 'base64url')), true);
  assert.equal(verify('sha256', Buffer.from(`${header}.${claims}x`), rsa.publicKey, Buffer.from(signature, 'base64url')), false);
});

await check('an alert about where the bus is now expires in minutes on a phone that cannot be reached, and every other alert keeps half a day (Apple and Firebase alike)', () => {
  const live = busPush('here');
  assert.deepEqual([busPush('near').ttlSec, busPush('door').ttlSec, live.ttlSec], [1800, 300, 300]);
  for (const event of ['board', 'alight', 'correction', 'wrong', 'late', 'breakdown', 'arrived', 'offSchool']) assert.equal(busPush(event).ttlSec, undefined, event);
  assert.match(live.body, /وصلت حافلة أحد أبنائك إلى نقطته الآن/);
  assert.doesNotMatch(live.body, /\d/, 'no number and no name on the lock screen');
  assert.deepEqual([timeToLive({ttlSec: 300}), timeToLive({}), timeToLive({ttlSec: 5}), timeToLive({ttlSec: 100000}), timeToLive({ttlSec: 'x'})], [300, 43200, 43200, 43200, 43200], 'only 30 s to a day is believed');
  assert.deepEqual([fcmTimeToLive({ttlSec: 1800}), fcmTimeToLive({})], [1800, 43200]);
  assert.equal(fcmMessage('tok', busPush('here')).message.android.ttl, '300s');
  assert.equal(fcmMessage('tok', busPush('board')).message.android.ttl, '43200s');
});

await check('the Firebase message carries the same short text and the same data keys as the Apple one, on the "school" channel at high priority', () => {
  const sent = fcmMessage('tok', {title: 'ت', body: 'ب', kind: 'leave', notificationId: 'n9'});
  assert.deepEqual(sent, {message: {token: 'tok', notification: {title: 'ت', body: 'ب'}, android: {priority: 'high', ttl: '43200s', notification: {channel_id: 'school', sound: 'default'}}, data: {kind: 'leave', nid: 'n9'}}});
  assert.equal(ANDROID_CHANNEL, 'school');
  assert.equal(fcmMessage('tok', {title: 'ت', body: 'ب', kind: 'absence'}).message.data.nid, '', 'data values are always strings');
  const apple = apnsPayload({title: 'ت', body: 'ب', kind: 'leave', notificationId: 'n9'});
  assert.deepEqual(Object.keys(sent.message.data).sort(), Object.keys(apple).filter((key) => key !== 'aps').sort(), 'the same data keys as for an iPhone');
  assert.deepEqual([...FCM_KINDS].sort(), [...KINDS].sort());
});

// Google, as a function: the token door hands out access tokens, the send door answers by the first letter of the device token.
const google = {calls: [], issued: 0, tokenAnswer: null};
const googleFetch = async (url, init) => {
  const text = String(url);
  if (text === GOOGLE_TOKEN_URL) {
    google.calls.push({url: text, headers: init.headers, form: Object.fromEntries(new URLSearchParams(init.body))});
    if (google.tokenAnswer) return google.tokenAnswer();
    google.issued += 1;
    return Response.json({access_token: `ya29.test-${google.issued}`, expires_in: 3599, token_type: 'Bearer'});
  }
  const body = JSON.parse(init.body);
  google.calls.push({url: text, method: init.method, headers: init.headers, body});
  const token = body.message.token;
  const answers = {
    a: [200, {name: 'projects/khotwa-test/messages/1'}],
    b: [404, {error: {code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND', details: [{'@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED'}]}}],
    c: [400, {error: {code: 400, message: 'The registration token is not a valid FCM registration token', status: 'INVALID_ARGUMENT', details: [{'@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'INVALID_ARGUMENT'}, {'@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{field: 'message.token', description: 'Invalid registration token'}]}]}}],
    d: [401, {error: {code: 401, message: 'Request had invalid authentication credentials.', status: 'UNAUTHENTICATED'}}],
    e: [500, {error: {code: 500, message: 'Internal error', status: 'INTERNAL'}}],
    f: [400, {error: {code: 400, message: 'Invalid value at \'message.android.ttl\'', status: 'INVALID_ARGUMENT', details: [{'@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{field: 'message.android.ttl', description: 'bad'}]}]}}],
    g: [429, {error: {code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED', details: [{errorCode: 'QUOTA_EXCEEDED'}]}}],
    h: [403, {error: {code: 403, message: 'SenderId mismatch', status: 'PERMISSION_DENIED', details: [{errorCode: 'SENDER_ID_MISMATCH'}]}}],
  };
  if (token[0] === 'x') throw new TypeError('fetch failed');
  const [status, answer] = answers[token[0]] || [500, {}];
  return Response.json(answer, {status});
};
let fcmClock = 1_800_000_000_000;
const fcmSender = createFcmSender({config: fcmConfigFrom(fcmEnv), fetch: googleFetch, now: () => fcmClock});
const fcmText = {title: 'الحضور والغياب', body: 'نص قصير', kind: 'absence', notificationId: 'n1'};
const sendsOf = () => google.calls.filter((call) => call.url !== GOOGLE_TOKEN_URL);
const tokenCalls = () => google.calls.filter((call) => call.url === GOOGLE_TOKEN_URL);

await check('an access token is asked for with the signed JWT, then each phone is sent to the project\'s messages:send with it', async () => {
  google.calls.length = 0;
  const results = await fcmSender.send([{token: fcm('a', 1)}, {token: fcm('a', 2)}], fcmText);
  assert.deepEqual(results, [{token: fcm('a', 1), status: 'sent'}, {token: fcm('a', 2), status: 'sent'}]);
  assert.equal(tokenCalls().length, 1, 'one access token for the batch');
  const asked = tokenCalls()[0];
  assert.equal(asked.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(asked.form.grant_type, 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [header, claims, signature] = asked.form.assertion.split('.');
  assert.equal(JSON.parse(Buffer.from(header, 'base64url')).alg, 'RS256');
  assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).scope, FCM_SCOPE);
  assert.equal(verify('sha256', Buffer.from(`${header}.${claims}`), rsa.publicKey, Buffer.from(signature, 'base64url')), true);
  const first = sendsOf()[0];
  assert.equal(first.url, 'https://fcm.googleapis.com/v1/projects/khotwa-test/messages:send');
  assert.equal(first.method, 'POST');
  assert.equal(first.headers.authorization, 'Bearer ya29.test-1');
  assert.deepEqual(first.body, fcmMessage(fcm('a', 1), fcmText));
  assert.equal(JSON.stringify(google.calls).includes(rsaPem.split('\n')[1]), false, 'the private key itself never leaves');
});

await check('each answer of Firebase becomes sent, gone or failed, in the order asked: 404/UNREGISTERED and an invalid token are gone, anything else failed', async () => {
  google.calls.length = 0;
  const devices = ['a', 'b', 'c', 'e', 'f', 'g', 'h', 'x'].map((letter, i) => ({token: fcm(letter, i)}));
  const results = await fcmSender.send(devices, fcmText);
  assert.deepEqual(results.map((r) => r.status), ['sent', 'gone', 'gone', 'failed', 'failed', 'failed', 'failed', 'failed']);
  assert.deepEqual(results.map((r) => r.token), devices.map((d) => d.token));
});

await check('the access token is reused until shortly before it expires, renewed then, and renewed at once when Firebase refuses it', async () => {
  google.calls.length = 0;
  await fcmSender.send([{token: fcm('a', 1)}], fcmText);
  await fcmSender.send([{token: fcm('a', 2)}], fcmText);
  assert.equal(tokenCalls().length, 0, 'still the token from before');
  assert.deepEqual(sendsOf().map((c) => c.headers.authorization), ['Bearer ya29.test-1', 'Bearer ya29.test-1']);
  fcmClock += 50 * 60 * 1000; // 50 minutes: still more than 5 minutes left of the hour
  await fcmSender.send([{token: fcm('a', 3)}], fcmText);
  assert.equal(tokenCalls().length, 0);
  fcmClock += 6 * 60 * 1000; // 56 minutes: inside the last five minutes
  await fcmSender.send([{token: fcm('a', 4)}], fcmText);
  assert.equal(tokenCalls().length, 1, 'renewed before it runs out');
  assert.equal(sendsOf().at(-1).headers.authorization, 'Bearer ya29.test-2');
  assert.deepEqual((await fcmSender.send([{token: fcm('d', 5)}], fcmText)).map((r) => r.status), ['failed'], 'a refused access token is a failure for that phone');
  await fcmSender.send([{token: fcm('a', 6)}], fcmText);
  assert.equal(tokenCalls().length, 2, 'and a new one is asked for next time');
  assert.equal(sendsOf().at(-1).headers.authorization, 'Bearer ya29.test-3');
});

await check('more phones than fit at once are all answered, with one access token', async () => {
  google.calls.length = 0;
  const devices = Array.from({length: 45}, (_, i) => ({token: fcm('a', 100 + i)}));
  assert.deepEqual((await fcmSender.send(devices, fcmText)).map((r) => r.status), devices.map(() => 'sent'));
  assert.equal(tokenCalls().length, 0);
});

await check('when Google gives no access token every phone is "failed", never an exception, and nothing is sent', async () => {
  const lonely = createFcmSender({config: fcmConfigFrom(fcmEnv), fetch: googleFetch, now: () => fcmClock});
  google.calls.length = 0;
  google.tokenAnswer = () => Response.json({error: 'invalid_grant'}, {status: 400});
  assert.deepEqual((await lonely.send([{token: fcm('a', 1)}, {token: fcm('a', 2)}], fcmText)).map((r) => r.status), ['failed', 'failed']);
  google.tokenAnswer = () => { throw new TypeError('fetch failed'); };
  assert.deepEqual((await lonely.send([{token: fcm('a', 1)}], fcmText)).map((r) => r.status), ['failed']);
  google.tokenAnswer = () => Response.json({token_type: 'Bearer'});
  assert.deepEqual((await lonely.send([{token: fcm('a', 1)}], fcmText)).map((r) => r.status), ['failed']);
  assert.equal(sendsOf().length, 0);
  google.tokenAnswer = null;
  assert.deepEqual((await lonely.send([{token: fcm('a', 1)}], fcmText)).map((r) => r.status), ['sent'], 'and it recovers once Google answers');
});

// ---- 3. The relay's push door -----------------------------------------------------------------------------------------------------------

const RELAY_TOKEN = 'r'.repeat(40);
const sentToApple = [];
const fakeApple = {async send(devices, msg) { sentToApple.push({devices, msg}); return devices.map((d) => ({token: d.token, status: d.token.startsWith('b0') ? 'gone' : 'sent'})); }};
const sentToFirebase = [];
const fakeFirebase = {async send(devices, msg) { sentToFirebase.push({devices, msg}); return devices.map((d) => ({token: d.token, status: d.token.startsWith('b') ? 'gone' : 'sent'})); }};
const relay = createRelayServer({token: RELAY_TOKEN, push: fakeApple, fcm: fakeFirebase, deliver: async () => {}});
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

  await check('the relay hands the alert\'s own expiry to the senders and refuses a silly one', async () => {
    sentToApple.length = 0;
    const withTtl = (ttlSec) => ({...goodPush, message: {...goodPush.message, ttlSec}});
    assert.equal((await door('/internal/push', withTtl(300))).status, 200);
    assert.equal(sentToApple[0].msg.ttlSec, 300);
    sentToApple.length = 0;
    for (const silly of [5, 86401, 1.5, '300', null]) assert.equal((await door('/internal/push', withTtl(silly))).status, 400, String(silly));
    assert.equal(sentToApple.length, 0);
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

  await check('iPhones go to Apple and Android phones to Firebase, each with only what its sender needs, and the answers come back together', async () => {
    sentToApple.length = 0; sentToFirebase.length = 0;
    const mixed = {...goodPush, devices: [{token: hex('a0', 1), environment: 'production', platform: 'ios'}, {token: fcm('a', 1), environment: 'production', platform: 'android'}, {token: fcm('b', 2), environment: 'production', platform: 'android'}, {token: hex('a0', 3), environment: 'sandbox'}]};
    const answer = await door('/internal/push', mixed);
    assert.equal(answer.status, 200);
    assert.equal(answer.json.configured, true);
    assert.deepEqual(sentToApple[0].devices, [{token: hex('a0', 1), environment: 'production'}, {token: hex('a0', 3), environment: 'sandbox'}], 'a device with no platform is an iPhone');
    assert.deepEqual(sentToFirebase[0].devices, [{token: fcm('a', 1)}, {token: fcm('b', 2)}]);
    assert.deepEqual(sentToFirebase[0].msg, sentToApple[0].msg, 'the same message for both');
    assert.deepEqual(new Map(answer.json.results.map((r) => [r.token, r.status])), new Map([[hex('a0', 1), 'sent'], [hex('a0', 3), 'sent'], [fcm('a', 1), 'sent'], [fcm('b', 2), 'gone']]));
    sentToApple.length = 0; sentToFirebase.length = 0;
    await door('/internal/push', {...goodPush, devices: [{token: fcm('a', 1), environment: 'production', platform: 'android'}]});
    assert.deepEqual([sentToApple.length, sentToFirebase.length], [0, 1], 'Apple is not asked when there is no iPhone');
  });

  await check('an Android token is checked as one, and an unknown platform is refused, before anyone is asked', async () => {
    sentToApple.length = 0; sentToFirebase.length = 0;
    const device = (change) => ({...goodPush, devices: [{token: fcm('a', 1), environment: 'production', platform: 'android', ...change}]});
    for (const body of [device({platform: 'web'}), device({platform: ''}), device({platform: null}), device({token: fcm('a', 1) + '/'}), device({token: 'a'.repeat(31)}), device({token: 'a'.repeat(1025)}), device({platform: 'ios'}), device({environment: 'dev'})]) {
      assert.equal((await door('/internal/push', body)).status, 400, JSON.stringify(body.devices[0]).slice(0, 80));
    }
    assert.deepEqual([sentToApple.length, sentToFirebase.length], [0, 0]);
  });

  await check('a platform whose settings are missing is skipped quietly; with neither the relay says "not configured"', async () => {
    for (const key of Object.keys(process.env)) if (key.startsWith('KHOTWA_APNS_') || key.startsWith('KHOTWA_FCM_')) delete process.env[key];
    const appleOnly = createRelayServer({token: RELAY_TOKEN, push: fakeApple, deliver: async () => {}});
    await new Promise((resolve) => appleOnly.listen(0, '127.0.0.1', resolve));
    sentToApple.length = 0;
    const mixed = {...goodPush, devices: [{token: hex('a0', 1), environment: 'production', platform: 'ios'}, {token: fcm('a', 1), environment: 'production', platform: 'android'}]};
    const post = (server, body) => fetch(`http://127.0.0.1:${server.address().port}/internal/push`, {method: 'POST', headers: {'content-type': 'application/json', 'x-khotwa-relay-token': RELAY_TOKEN}, body: JSON.stringify(body)}).then(async (r) => [r.status, await r.json()]);
    assert.deepEqual(await post(appleOnly, mixed), [200, {configured: true, results: [{token: hex('a0', 1), status: 'sent'}]}], 'the Android phone gets no answer, so it is neither sent nor switched off');
    assert.deepEqual(await post(appleOnly, {...goodPush, devices: [mixed.devices[1]]}), [200, {configured: false, results: []}]);
    appleOnly.close();
    const androidOnly = createRelayServer({token: RELAY_TOKEN, fcm: fakeFirebase, deliver: async () => {}});
    await new Promise((resolve) => androidOnly.listen(0, '127.0.0.1', resolve));
    assert.deepEqual(await post(androidOnly, mixed), [200, {configured: true, results: [{token: fcm('a', 1), status: 'sent'}]}]);
    androidOnly.close();
  });

  await check('without the Apple settings the relay says "not configured" and sends nothing', async () => {
    for (const key of Object.keys(process.env)) if (key.startsWith('KHOTWA_APNS_') || key.startsWith('KHOTWA_FCM_')) delete process.env[key];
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
central.prepare("INSERT INTO khotwa_push_devices(token, parent_phone, environment, app_version, created_at, last_seen_at) VALUES('kept', '0500000000', 'sandbox', '1.0', 't1', 't2')").run();
assert.throws(() => central.prepare("INSERT INTO khotwa_push_devices(token, parent_phone, platform, created_at, last_seen_at) VALUES('x', 'p', 'android', 't', 't')").run(), /CHECK/, 'before 0047 only iPhones');
central.exec(fs.readFileSync('drizzle/0047_push_devices_android.sql', 'utf8'));
await check('migration 0047 lets Android phones in, keeps every stored phone as it was, and still refuses anything else', () => {
  assert.deepEqual({...central.prepare("SELECT token, parent_phone, platform, environment, app_version, created_at, last_seen_at, disabled_at FROM khotwa_push_devices WHERE token = 'kept'").get()}, {token: 'kept', parent_phone: '0500000000', platform: 'ios', environment: 'sandbox', app_version: '1.0', created_at: 't1', last_seen_at: 't2', disabled_at: null});
  central.prepare("INSERT INTO khotwa_push_devices(token, parent_phone, platform, created_at, last_seen_at) VALUES('x', 'p', 'android', 't', 't')").run();
  assert.throws(() => central.prepare("INSERT INTO khotwa_push_devices(token, parent_phone, platform, created_at, last_seen_at) VALUES('y', 'p', 'web', 't', 't')").run(), /CHECK/);
  assert.ok(central.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'khotwa_push_devices_phone_idx'").get(), 'the index is back');
  assert.equal(central.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '%before_0047%'").get().n, 0, 'nothing left aside');
  central.exec('DELETE FROM khotwa_push_devices');
});
central.exec('CREATE TABLE khotwa_parent_memberships (phone TEXT NOT NULL, school_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1)');
const school = new DatabaseSync(':memory:');
school.exec('CREATE TABLE students (id TEXT PRIMARY KEY, phone TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1)');
const DB = D1(central);
const TENANT = D1(school);
const addDevice = (token, phone, {environment = 'production', disabled = null, seen = '2026-12-10T08:00:00.000Z', platform = 'ios'} = {}) => central.prepare('INSERT INTO khotwa_push_devices(token, parent_phone, platform, environment, created_at, last_seen_at, disabled_at) VALUES(?,?,?,?,?,?,?)').run(token, phone, platform, environment, seen, seen, disabled);
const env = {DB, KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1:3765/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: RELAY_TOKEN};
const P1 = '0501111111', P2 = '0502222222', P3 = '0503333333';

// What the website sends to the relay, and what the relay answers; the real fetch is replaced for this part.
const calls = [];
let answer = (devices) => ({results: devices.map((d) => ({token: d.token, status: d.token.startsWith('b0') || d.token.startsWith('bX') ? 'gone' : 'sent'}))});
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

  await check('an Android phone is sent with its platform, and switched off like an iPhone when Firebase says it is gone', async () => {
    addDevice(fcm('a', 7), P3, {platform: 'android', seen: '2026-12-13T08:00:00.000Z'});
    addDevice(fcm('b', 8), P3, {platform: 'android'});
    calls.length = 0;
    const result = await sendPush(env, [P3], noticePush('n5'));
    assert.deepEqual(calls[0].body.devices, [{token: fcm('a', 7), environment: 'production', platform: 'android'}, {token: fcm('b', 8), environment: 'production', platform: 'android'}]);
    assert.deepEqual(result, {devices: 2, sent: 1, removed: 1, failed: 0});
    assert.ok(central.prepare('SELECT disabled_at FROM khotwa_push_devices WHERE token = ?').get(fcm('b', 8)).disabled_at, 'switched off');
    assert.equal(central.prepare('SELECT disabled_at FROM khotwa_push_devices WHERE token = ?').get(fcm('a', 7)).disabled_at, null, 'the case-sensitive token matched exactly');
    calls.length = 0;
    await sendPush(env, [P1], noticePush());
    assert.ok(calls[0].body.devices.every((d) => d.platform === 'ios'), 'iPhones are named as iPhones');
    central.prepare('DELETE FROM khotwa_push_devices WHERE parent_phone = ?').run(P3);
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
  assert.match(route, /DELETE FROM khotwa_push_devices WHERE parent_phone = \? AND token IN/, 'a parent can only remove her own');
  assert.match(route, /isPushPlatform\(body\.platform\)/, 'the platform is closed');
  assert.match(route, /cleanDeviceToken\(body\.token, platform\)/, 'the token is checked by platform');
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
  assert.match(officer, /student\.status === 'absent' && !student\.notified && before\.get\(student\.id\)\?\.status !== 'absent'/, 'a child whose parent already told the school is not pushed «marked absent»');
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

await check('the Android app and the server agree on the address, the fields, the platform and the notification channel', () => {
  const app = read('android/app/src/main/java/com/riadah/khotwa/core/PushRegistration.kt');
  assert.ok(app.includes('"/api/parent/push"'));
  assert.match(app, /op = "register", token = token, platform = "android", environment = "production"/);
  assert.match(app, /op = "unregister", token = token\)/, 'the app signs out without a platform, which the route accepts');
  const fields = [...app.slice(app.indexOf('data class PushBody'), app.indexOf('data class PushAnswer')).matchAll(/val (\w+): String/g)].map((m) => m[1]);
  for (const field of fields) assert.ok(route.includes(`body.${field}`), `the server reads ${field}`);
  assert.match(read('android/app/src/main/java/com/riadah/khotwa/core/KhotwaMessagingService.kt'), new RegExp(`const val CHANNEL = "${ANDROID_CHANNEL}"`));
});

await check('the image carries the senders, the launcher gives the website the relay address, and the keys never reach the website', () => {
  assert.ok(read('Dockerfile').includes('COPY --from=build /app/scripts/apns-sender.mjs ./scripts/apns-sender.mjs'));
  assert.ok(read('Dockerfile').includes('COPY --from=build /app/scripts/fcm-sender.mjs ./scripts/fcm-sender.mjs'));
  const launcher = read('scripts/launch-vps-preview.mjs');
  assert.ok(launcher.includes("KHOTWA_PUSH_RELAY_URL:'http://127.0.0.1:3765/internal/push'"));
  const vars = launcher.slice(launcher.indexOf('const vars=['), launcher.indexOf('const file='));
  assert.ok(vars.includes("'KHOTWA_PUSH_RELAY_URL'"));
  assert.doesNotMatch(vars, /APNS/, 'the Apple key is for the relay only, never a worker variable');
  assert.doesNotMatch(vars, /FCM/, 'the Google service account is for the relay only, never a worker variable');
  for (const file of ['lib/push.ts', 'app/api/parent/push/route.ts', 'app/api/inbox/route.ts']) {
    assert.doesNotMatch(read(file), /APNS|apns-topic|api\.push\.apple\.com/, `${file} knows nothing of Apple`);
    assert.doesNotMatch(read(file), /FCM_|googleapis\.com|service_account/, `${file} knows nothing of Google's keys`);
  }
  assert.match(read('lib/app-diagnostics.ts'), /\['khotwa_push_devices'\],\s+\['khotwa_push_sent'\]/);
});

console.log(`Push notifications passed: ${checks} checks.`);
