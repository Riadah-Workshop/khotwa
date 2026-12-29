// Sends push notifications to Android phones through Firebase Cloud Messaging (FCM HTTP v1) from the private Node relay (scripts/smtp-relay.mjs).
// No packages: Node's own fetch and crypto. The twin of scripts/apns-sender.mjs, which does the same for iPhones.
//
// Why here and not in the website's worker: the Google service account key must stay out of the worker's variables and logs, exactly like the
// Apple key, and the relay is already the one local process that holds secrets. The worker hands the relay a list of device tokens and a short
// message; the relay signs a short JWT with the service account's private key, trades it at Google for an access token (kept until shortly before
// it expires) and answers, per device, "sent", "gone" (Firebase says the token is dead: the app was removed, its data cleared, or the token is not
// a valid registration token) or "failed" (try again later). Nothing here is ever logged with a token in it.
//
// Settings (Coolify variables, read by the relay only; nothing is sent to Android phones while they are missing):
//   KHOTWA_FCM_SERVICE_ACCOUNT_BASE64   the service account's JSON key file, base64 encoded in one line
//   KHOTWA_FCM_SERVICE_ACCOUNT          the same JSON as plain text instead (one line)
//   KHOTWA_FCM_PROJECT_ID               only to override the project_id written in the key file
import {createPrivateKey, sign} from 'node:crypto';

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const FCM_HOST = 'https://fcm.googleapis.com';
export const ANDROID_CHANNEL = 'school'; // the notification channel the Android app creates (KhotwaMessagingService.CHANNEL)
const ASSERTION_LIFETIME_S = 60 * 60; // the longest Google accepts for the signed request
const RENEW_BEFORE_S = 5 * 60; // an access token is renewed this long before Google says it expires
const REQUEST_TIMEOUT_MS = 10_000;
const EXPIRES_AFTER_S = 12 * 60 * 60; // an alert that could not be delivered within half a day is stale (as for Apple)
const AT_ONCE = 20;
export const KINDS = new Set(['notice', 'leave', 'announcement', 'absence']);

const base64url = (input) => Buffer.from(input).toString('base64url');

/** The settings, or null when sending to Android is not set up. */
export function fcmConfigFrom(env = process.env) {
  let text = '';
  if (env.KHOTWA_FCM_SERVICE_ACCOUNT_BASE64) text = Buffer.from(env.KHOTWA_FCM_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8');
  else if (env.KHOTWA_FCM_SERVICE_ACCOUNT) text = env.KHOTWA_FCM_SERVICE_ACCOUNT;
  if (!text) return null;
  let account;
  try { account = JSON.parse(text); } catch { return null; }
  if (!account || typeof account !== 'object') return null;
  const pem = typeof account.private_key === 'string' ? account.private_key.replace(/\\n/g, '\n') : '';
  const clientEmail = typeof account.client_email === 'string' ? account.client_email : '';
  const projectId = env.KHOTWA_FCM_PROJECT_ID || (typeof account.project_id === 'string' ? account.project_id : '');
  const keyId = typeof account.private_key_id === 'string' && /^[0-9a-f]{20,100}$/i.test(account.private_key_id) ? account.private_key_id : '';
  if (!/-----BEGIN PRIVATE KEY-----/.test(pem) || !/^[^\s@]+@[^\s@]+$/.test(clientEmail) || !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(projectId)) return null;
  try { createPrivateKey(pem); } catch { return null; }
  return {pem, clientEmail, projectId, keyId};
}

/** The signed request for an access token (RS256 JWT, the service-account flow Google documents). */
export function serviceAccountAssertion(config, nowSeconds) {
  const header = base64url(JSON.stringify(config.keyId ? {alg: 'RS256', typ: 'JWT', kid: config.keyId} : {alg: 'RS256', typ: 'JWT'}));
  const claims = base64url(JSON.stringify({iss: config.clientEmail, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat: nowSeconds, exp: nowSeconds + ASSERTION_LIFETIME_S}));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), createPrivateKey(config.pem));
  return `${header}.${claims}.${base64url(signature)}`;
}

/** How long Firebase keeps an alert for a phone that cannot be reached: the message's own `ttlSec` (30 seconds to a day) or half a day (as for Apple). */
export function timeToLive(message) {
  const own = Number(message?.ttlSec);
  return Number.isInteger(own) && own >= 30 && own <= 86400 ? own : EXPIRES_AFTER_S;
}

/**
 * What Firebase is sent for one phone. The visible text is exactly the website's short message, on the app's "school" channel at high priority;
 * the data carries the same keys as for an iPhone ("kind" and "nid") so the app can open the right screen.
 */
export function fcmMessage(token, message) {
  return {
    message: {
      token,
      notification: {title: message.title, body: message.body},
      android: {priority: 'high', ttl: `${timeToLive(message)}s`, notification: {channel_id: ANDROID_CHANNEL, sound: 'default'}},
      data: {kind: message.kind, nid: message.notificationId || ''},
    },
  };
}

/** Firebase's way of saying "this address is dead: stop sending to it". A payload Firebase refuses for another reason is only "failed". */
function isGone(status, error) {
  const codes = (Array.isArray(error?.details) ? error.details : []).map((detail) => detail?.errorCode).filter(Boolean);
  if (status === 404 || codes.includes('UNREGISTERED') || error?.status === 'NOT_FOUND') return true;
  if (status === 400 && (error?.status === 'INVALID_ARGUMENT' || codes.includes('INVALID_ARGUMENT'))) {
    const fields = (Array.isArray(error?.details) ? error.details : []).flatMap((detail) => (Array.isArray(detail?.fieldViolations) ? detail.fieldViolations : [])).map((violation) => violation?.field);
    return fields.includes('message.token') || /registration token/i.test(String(error?.message || ''));
  }
  return false;
}

/** A sender that keeps one access token and reuses it until shortly before it expires. `fetch` and `now` are replaceable for the tests. */
export function createFcmSender({config, fetch = globalThis.fetch, now = () => Date.now(), tokenUrl = GOOGLE_TOKEN_URL, host = FCM_HOST}) {
  let cached = null; // {value, until} in seconds
  let pending = null;

  async function accessToken() {
    const seconds = Math.floor(now() / 1000);
    if (cached && seconds < cached.until) return cached.value;
    if (!pending) {
      pending = (async () => {
        const answer = await fetch(tokenUrl, {
          method: 'POST',
          headers: {'content-type': 'application/x-www-form-urlencoded'},
          body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: serviceAccountAssertion(config, seconds)}).toString(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!answer.ok) throw new Error('fcm_token_refused');
        const data = await answer.json();
        if (!data || typeof data.access_token !== 'string' || !data.access_token) throw new Error('fcm_token_missing');
        const lifetime = Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
        cached = {value: data.access_token, until: seconds + Math.max(60, lifetime - RENEW_BEFORE_S)};
        return cached.value;
      })().finally(() => { pending = null; });
    }
    return pending;
  }

  async function one(device, message, bearer) {
    try {
      const answer = await fetch(`${host}/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`, {
        method: 'POST',
        headers: {authorization: `Bearer ${bearer}`, 'content-type': 'application/json; charset=utf-8'},
        body: JSON.stringify(fcmMessage(device.token, message)),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (answer.ok) return {token: device.token, status: 'sent'};
      let error = null;
      try { error = (await answer.json())?.error ?? null; } catch { /* no reason given */ }
      if (isGone(answer.status, error)) return {token: device.token, status: 'gone'};
      if (answer.status === 401) cached = null; // the access token was refused: ask Google for a new one next time
      return {token: device.token, status: 'failed'};
    } catch {
      return {token: device.token, status: 'failed'};
    }
  }

  return {
    /** devices: [{token}], message: {title, body, kind, notificationId}. Returns [{token, status}] in the same order. */
    async send(devices, message) {
      let bearer;
      try { bearer = await accessToken(); } catch { return devices.map((device) => ({token: device.token, status: 'failed'})); }
      const results = [];
      for (let index = 0; index < devices.length; index += AT_ONCE) results.push(...(await Promise.all(devices.slice(index, index + AT_ONCE).map((device) => one(device, message, bearer)))));
      return results;
    },
    close() {},
  };
}
