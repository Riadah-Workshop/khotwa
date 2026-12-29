// Sends push notifications to Apple (APNs) from the private Node relay (scripts/smtp-relay.mjs). No packages: Node's own http2 and crypto.
//
// Why here and not in the website's worker: the Apple key (a .p8 file) must stay out of the worker's variables and logs, and the relay is already
// the one local process that holds secrets (the mail password) and talks to the outside over a protocol the worker cannot. The worker hands the
// relay a list of device tokens and a short message; the relay signs for Apple and answers, per device, "sent", "gone" (Apple says the token is dead:
// the app was removed or the parent turned notifications off) or "failed" (try again later). Nothing here is ever logged with a token in it.
//
// Settings (Coolify variables, read by the relay only; nothing is sent while they are missing):
//   KHOTWA_APNS_KEY_BASE64   the .p8 file, base64 encoded in one line (KHOTWA_APNS_KEY_P8 holds the plain text instead, with \n for line breaks)
//   KHOTWA_APNS_KEY_ID       the key's 10-character id (Apple developer account, Keys)
//   KHOTWA_APNS_TEAM_ID      the 10-character team id
//   KHOTWA_APNS_TOPIC        the app's bundle id (default com.riadah.khotwa)
import http2 from 'node:http2';
import {createPrivateKey, sign} from 'node:crypto';

export const APNS_HOSTS = {production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com'};
export const DEFAULT_TOPIC = 'com.riadah.khotwa';
const TOKEN_LIFETIME_S = 40 * 60; // Apple wants a new provider token no more often than every 20 minutes and before 60 minutes pass
const REQUEST_TIMEOUT_MS = 10_000;
const EXPIRES_AFTER_S = 12 * 60 * 60; // an alert that could not be delivered within half a day is stale
const AT_ONCE = 20;
export const KINDS = new Set(['notice', 'leave', 'announcement', 'absence']);
/** Apple's reasons for "this address is dead: stop sending to it". */
const GONE = new Set(['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic', 'ExpiredToken']);

const base64url = (input) => Buffer.from(input).toString('base64url');

/** The settings, or null when sending is not set up. */
export function apnsConfigFrom(env = process.env) {
  let pem = '';
  if (env.KHOTWA_APNS_KEY_BASE64) pem = Buffer.from(env.KHOTWA_APNS_KEY_BASE64, 'base64').toString('utf8');
  else if (env.KHOTWA_APNS_KEY_P8) pem = env.KHOTWA_APNS_KEY_P8.replace(/\\n/g, '\n');
  const keyId = env.KHOTWA_APNS_KEY_ID || '';
  const teamId = env.KHOTWA_APNS_TEAM_ID || '';
  const topic = env.KHOTWA_APNS_TOPIC || DEFAULT_TOPIC;
  if (!/-----BEGIN PRIVATE KEY-----/.test(pem) || !/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(teamId) || !/^[A-Za-z0-9.-]{3,100}$/.test(topic)) return null;
  return {pem, keyId, teamId, topic};
}

/** The signed token Apple asks for with every request (ES256, the raw r||s signature JWT uses, not DER). */
export function providerToken(config, nowSeconds) {
  const header = base64url(JSON.stringify({alg: 'ES256', kid: config.keyId}));
  const claims = base64url(JSON.stringify({iss: config.teamId, iat: nowSeconds}));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {key: createPrivateKey(config.pem), dsaEncoding: 'ieee-p1363'});
  return `${header}.${claims}.${base64url(signature)}`;
}

/**
 * How long Apple keeps an alert for a phone that cannot be reached (switched off, no signal): the message's own `ttlSec` (30 seconds to a day) or half a day. Apple keeps the
 * newest alert it could not deliver and hands it over when the phone is back; a notice that is only worth reading for a few minutes («the bus is at your stop») says so.
 */
export function timeToLive(message) {
  const own = Number(message?.ttlSec);
  return Number.isInteger(own) && own >= 30 && own <= 86400 ? own : EXPIRES_AFTER_S;
}

/** What Apple is sent. The visible text is exactly the website's short message; "kind" and "nid" let the app open the right screen. */
export function apnsPayload(message) {
  return {aps: {alert: {title: message.title, body: message.body}, sound: 'default', 'thread-id': message.kind}, kind: message.kind, nid: message.notificationId || ''};
}

/** A sender that keeps one connection per Apple host and reuses it. `connect` and `hosts` are replaceable so the tests can use a local server. */
export function createApnsSender({config, connect = http2.connect, hosts = APNS_HOSTS, now = () => Date.now()}) {
  const sessions = new Map();
  let cached = null;
  const jwt = () => {
    const seconds = Math.floor(now() / 1000);
    if (!cached || seconds - cached.at >= TOKEN_LIFETIME_S) cached = {at: seconds, value: providerToken(config, seconds)};
    return cached.value;
  };
  const sessionFor = (environment) => {
    const known = sessions.get(environment);
    if (known && !known.closed && !known.destroyed) return known;
    const session = connect(hosts[environment]);
    session.on('error', () => {});
    session.on('close', () => { if (sessions.get(environment) === session) sessions.delete(environment); });
    sessions.set(environment, session);
    return session;
  };

  function one(device, body, ttl) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (status) => { if (!done) { done = true; resolve({token: device.token, status}); } };
      try {
        const session = sessionFor(device.environment === 'sandbox' ? 'sandbox' : 'production');
        const request = session.request({
          ':method': 'POST',
          ':path': `/3/device/${device.token}`,
          authorization: `bearer ${jwt()}`,
          'apns-topic': config.topic,
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-expiration': String(Math.floor(now() / 1000) + ttl),
          'content-type': 'application/json',
        });
        request.setTimeout(REQUEST_TIMEOUT_MS, () => { request.close(http2.constants.NGHTTP2_CANCEL); finish('failed'); });
        let status = 0;
        let text = '';
        request.on('response', (headers) => { status = Number(headers[':status']) || 0; });
        request.on('data', (chunk) => { if (text.length < 2000) text += chunk.toString('utf8'); });
        request.on('error', () => finish('failed'));
        request.on('close', () => {
          if (status === 200) return finish('sent');
          let reason = '';
          try { reason = JSON.parse(text).reason || ''; } catch { /* no reason given */ }
          if (status === 410 || (status === 400 && GONE.has(reason))) return finish('gone');
          if (status === 403) cached = null; // the signed token was refused: sign a new one next time
          return finish('failed');
        });
        request.end(body);
      } catch {
        finish('failed');
      }
    });
  }

  return {
    /** devices: [{token, environment}], message: {title, body, kind, notificationId}. Returns [{token, status}] in the same order. */
    async send(devices, message) {
      const body = JSON.stringify(apnsPayload(message));
      const ttl = timeToLive(message);
      const results = [];
      for (let index = 0; index < devices.length; index += AT_ONCE) results.push(...(await Promise.all(devices.slice(index, index + AT_ONCE).map((device) => one(device, body, ttl)))));
      return results;
    },
    close() { for (const session of sessions.values()) session.close(); sessions.clear(); },
  };
}
