// Staying signed in, the session-ended notice, the «new sign-in» e-mail and the notices to the old address when an e-mail changes
// (docs/ACCOUNT-SECURITY.md, «Sessions and notices»). Through the real gateway on a real SQLite database with every migration applied.
//
//   - «تذكرني على هذا الجهاز»: thirty days instead of twelve hours, for every account except the system administrator; the app stays signed in
//     unless it says remember:false; the choice survives the gateway page; a token cannot claim thirty days without the flag or for the administrator
//   - a session cookie that no longer opens anything sends the person to the sign-in page with «your session has ended», and is removed
//   - every sign-in writes the browser's device tags; the notice is off until KHOTWA_SIGNIN_ALERTS=on; then one mail for a browser that did not know
//     the account, none for one that did, none for a parent; the tags name no account and a forged list counts as none
//   - asking for a new e-mail tells the old address (masked new address); confirming it tells the old address again
//   - the parent and cafeteria password changes use the shared rule and count wrong current passwords; the iPhone app's link opens «forgot password»
import fs from 'node:fs';
import crypto from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {assertions} from './support/checks.mjs';
import {hashPassword} from '../lib/account-security.ts';
import {handleKhotwaAuthentication as gateway, REMEMBER_SECONDS} from '../lib/standalone-auth.ts';
import {DEVICE_COOKIE, DEVICE_TAGS_MAX, deviceTag, newSignInMail, noteSignIn, readDeviceTags} from '../lib/signin-alerts.ts';
import {emailChangeNotice, maskEmail, requestAgentEmailChange, verifyAgentEmailChange} from '../lib/account-profile.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };

// ---- a real database ----------------------------------------------------------------------------------------------------------------
const sqlite = new DatabaseSync(':memory:');
for (const file of fs.readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort()) for (const part of fs.readFileSync('drizzle/' + file, 'utf8').split('--> statement-breakpoint')) if (part.trim()) sqlite.exec(part);
const statement = (text, params = []) => ({
  bind: (...args) => statement(text, args),
  async first() { return sqlite.prepare(text).get(...params) || null; },
  async all() { return {results: sqlite.prepare(text).all(...params)}; },
  async run() { const done = sqlite.prepare(text).run(...params); return {meta: {changes: Number(done.changes)}}; },
});
const DB = {prepare: (text) => statement(text), async batch(list) { const out = []; for (const item of list) out.push(await item.run()); return out; }};

const ORIGIN = 'https://khotwa-test.example.com';
const SECRET = 'account-sessions-test-secret-0123456789-abcdef';
const PASSWORD = 'quiet river crosses the valley';
const ADMIN_PASSWORD = 'admin river crosses the valley';
const PARENT = '0501234567';
const now = new Date().toISOString();
sqlite.prepare("INSERT OR IGNORE INTO khotwa_schools(id,code,name,active,created_at) VALUES('default','DEFAULT','School',1,?)").run(now);
sqlite.prepare("UPDATE khotwa_schools SET active=1,name='School' WHERE id='default'").run();
const hash = await hashPassword(PASSWORD);
sqlite.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at,password_set_at) VALUES('deputy-1','default','deputy@example.com','Huda Saleh','deputy',?,1,1,?,?,?)").run(hash, now, now, now);
sqlite.prepare("INSERT INTO khotwa_parent_identities(phone,password_hash,session_version,created_at) VALUES(?,?,1,?)").run(PARENT, await hashPassword(PASSWORD), now);
sqlite.prepare("INSERT INTO khotwa_parent_memberships(phone,school_id,enabled,updated_at) VALUES(?,'default',1,?)").run(PARENT, now);
sqlite.prepare("INSERT INTO parent_grants(phone,student_ids,enabled,updated_at,actor) VALUES(?,'[]',1,?,'test')").run(PARENT, now);
// The same e-mail and password open a cafeteria administrator too, so the gateway page asks which account to open.
sqlite.prepare("INSERT INTO fushati_users(id,email,full_name,role,active,session_version,activated_at,password_hash,login_identifier,created_at) VALUES('fa-1','twin@example.com','Twin','fushati_admin',1,1,?,?,'',?)").run(now, hash, now);
sqlite.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at,password_set_at) VALUES('deputy-2','default','twin@example.com','Twin Deputy','deputy',?,1,1,?,?,?)").run(hash, now, now, now);

const outbox = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === 'https://api.resend.com/emails') { const body = JSON.parse(init.body); outbox.push({to: body.to[0], subject: body.subject, html: body.html, text: body.text}); return Response.json({id: 'x'}); }
  if (String(url) === 'http://127.0.0.1/internal/mail') { outbox.push(JSON.parse(init.body)); return new Response('{}', {status: 200}); }
  throw new Error('unexpected network call ' + url);
};
const baseEnv = {DB, KHOTWA_ADMIN_EMAIL: 'admin@example.com', KHOTWA_ADMIN_PASSWORD_HASH: await hashPassword(ADMIN_PASSWORD), KHOTWA_SESSION_SECRET: SECRET, KHOTWA_PUBLIC_ORIGINS: ORIGIN, KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', RESEND_API_KEY: 'test-key'};
const form = (path, data, cookie = '', env = baseEnv, extra = {}) => gateway(new Request(ORIGIN + path, {method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', cookie, ...extra}, body: new URLSearchParams(data).toString()}), env);
const get = (path, cookie = '', env = baseEnv) => gateway(new Request(ORIGIN + path, {headers: {cookie}}), env);
const app = (body, env = baseEnv) => gateway(new Request(ORIGIN + '/api/app/session', {method: 'POST', headers: {'content-type': 'application/json', 'x-khotwa-app': 'ios/1.0.0', 'user-agent': 'KhotwaApp/1.0.0 (ios)'}, body: JSON.stringify(body)}), env);
const setCookies = (result) => result.response.headers.getSetCookie();
const named = (result, name) => setCookies(result).find((line) => line.startsWith(name + '='));
const maxAge = (line) => Number(/Max-Age=(\d+)/.exec(line || '')?.[1]);
const payloadOf = (line) => JSON.parse(Buffer.from(line.split(';')[0].split('=')[1].split('.')[0], 'base64url').toString('utf8'));
const pair = (line) => line.split(';')[0];
const SESSION = '__Host-khotwa_session';

try {
  // ---- 1. Staying signed in -----------------------------------------------------------------------------------------------------
  let r = await get('/login');
  let page = await r.response.text();
  ok(/name="remember" type="checkbox" value="1"/.test(page) && page.includes('تذكرني على هذا الجهاز'), 'the sign-in page offers «keep me signed in», unticked');
  ok(!/name="remember"[^>]*checked/.test(page), 'it is not ticked by default (shared school computers)');
  ok((await (await get('/login?lang=en')).response.text()).includes('Keep me signed in on this device (30 days)'), 'and in English');

  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD});
  eq(r.response.status, 303, 'a deputy signs in');
  let session = named(r, SESSION);
  eq(maxAge(session), 12 * 60 * 60, 'without the box the session lasts twelve hours, as before');
  ok(setCookies(r)[0].startsWith(SESSION + '='), 'the session cookie is still the first one sent');
  ok(/HttpOnly; Secure; SameSite=Lax/.test(session), 'HttpOnly, Secure, SameSite=Lax');
  eq(payloadOf(session).rm, undefined, 'and carries no remember flag');

  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD, remember: '1'});
  session = named(r, SESSION);
  eq(maxAge(session), REMEMBER_SECONDS, 'with the box ticked the cookie lasts thirty days');
  eq(REMEMBER_SECONDS, 30 * 24 * 60 * 60, 'thirty days');
  const remembered = payloadOf(session);
  ok(remembered.rm === 1 && remembered.exp - Math.floor(Date.now() / 1000) > 29 * 86400, 'the signed token itself lasts thirty days');
  r = await get('/api/data', pair(session));
  eq(r.response, undefined, 'a thirty-day session opens the app');

  r = await form('/login', {identifier: 'admin@example.com', password: ADMIN_PASSWORD, remember: '1'});
  session = named(r, SESSION);
  ok(r.response.status === 303 && maxAge(session) === 12 * 60 * 60 && payloadOf(session).rm === undefined, 'the system administrator stays at twelve hours even with the box ticked');

  // A token that claims more than its kind allows is refused, even correctly signed.
  const sign = (claim) => { const payload = Buffer.from(JSON.stringify(claim)).toString('base64url'); return SESSION + '=' + payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url'); };
  const later = Math.floor(Date.now() / 1000) + 20 * 86400;
  const deputyClaim = {e: 'deputy@example.com', uid: 'deputy-1', role: 'deputy', sid: 'default', ver: 1};
  eq((await get('/api/data', sign({...deputyClaim, exp: later}))).response.status, 401, 'twenty days without the remember flag: refused');
  eq((await get('/api/data', sign({...deputyClaim, rm: 1, exp: later}))).response, undefined, 'twenty days with it: accepted');
  eq((await get('/api/data', sign({...deputyClaim, rm: 1, exp: Math.floor(Date.now() / 1000) + 40 * 86400}))).response.status, 401, 'more than thirty days: refused');
  eq((await get('/api/data', sign({...deputyClaim, rm: 2, exp: later}))).response.status, 401, 'a flag other than 1: refused');
  eq((await get('/api/admin', sign({e: 'admin@example.com', uid: 'khotwa-admin', role: 'main_admin', sid: 'default', ver: 1, rm: 1, exp: later}))).response.status, 401, 'an administrator token with the flag: refused');

  // The app stays signed in unless it asks not to.
  r = await app({identifier: 'deputy@example.com', password: PASSWORD});
  eq(maxAge(named(r, SESSION)), REMEMBER_SECONDS, 'the app stays signed in for thirty days');
  r = await app({identifier: 'deputy@example.com', password: PASSWORD, remember: false});
  eq(maxAge(named(r, SESSION)), 12 * 60 * 60, 'unless it sends remember:false');

  // Through the gateway page: two accounts, the choice keeps the box.
  r = await form('/login', {identifier: 'twin@example.com', password: PASSWORD, remember: '1'});
  ok(r.response.headers.get('location').startsWith('/gateway'), 'the same details open two accounts: the gateway page asks');
  const list = setCookies(r).filter((line) => !/=;/.test(line)).map(pair).join('; ');
  r = await form('/gateway', {pick: '0'}, list);
  eq(r.response.status, 303, 'one is chosen');
  eq(maxAge(named(r, SESSION)), REMEMBER_SECONDS, 'and its session keeps «keep me signed in»');
  r = await form('/login', {identifier: 'twin@example.com', password: PASSWORD});
  r = await form('/gateway', {pick: '1'}, setCookies(r).filter((line) => !/=;/.test(line)).map(pair).join('; '));
  eq(maxAge(named(r, SESSION)), 12 * 60 * 60, 'and twelve hours when the box was not ticked');

  // ---- 2. The session has ended ---------------------------------------------------------------------------------------------------
  const stale = sign({...deputyClaim, ver: 99, exp: Math.floor(Date.now() / 1000) + 3600});
  r = await get('/students', stale);
  eq(r.response.headers.get('location'), '/login?return_to=%2Fstudents&reason=expired', 'a session that no longer opens anything leads to the sign-in page with the reason');
  ok(setCookies(r).some((line) => line.startsWith(SESSION + '=;') && /Max-Age=0/.test(line)), 'and the stale cookie is removed');
  eq((await get('/students')).response.headers.get('location'), '/login?return_to=%2Fstudents', 'without a cookie nothing changes');
  page = await (await get('/login?return_to=%2Fstudents&reason=expired')).response.text();
  ok(page.includes('انتهت جلستك') && page.includes('name="return_to" value="/students"'), 'the sign-in page says the session ended and keeps the page asked for');
  eq((await get('/api/data', stale)).response.status, 401, 'an API call still answers 401 (the screens handle it)');

  // ---- 3. «New sign-in» notices ----------------------------------------------------------------------------------------------------
  outbox.length = 0;
  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD});
  let device = named(r, DEVICE_COOKIE);
  ok(device && /HttpOnly; Secure; SameSite=Lax/.test(device) && /Path=\//.test(device), 'every sign-in writes the device tags (HttpOnly, Secure, SameSite=Lax)');
  eq(maxAge(device), 400 * 24 * 60 * 60, 'kept 400 days, the browsers\' limit');
  eq(outbox.length, 0, 'the notices are off by default: no mail');
  const tags = readDeviceTags(pair(device).split('=')[1]);
  eq(tags.length, 1, 'one tag');
  eq(tags[0], await deviceTag(SECRET, 'deputy-1'), 'the tag is the HMAC of the account under the server secret');
  ok(!pair(device).includes('deputy') && !pair(device).includes('@'), 'the cookie names no account and holds no address');

  const alerts = {...baseEnv, KHOTWA_SIGNIN_ALERTS: 'on'};
  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD}, pair(device), alerts);
  eq(outbox.length, 0, 'switched on later: a browser that already knew the account sends nothing (no burst on the day it is switched on)');
  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD}, '', alerts);
  eq(outbox.length, 1, 'a browser that did not know the account: one notice');
  eq(outbox[0].to, 'deputy@example.com', 'to the account\'s own address');
  ok(outbox[0].subject.includes('تسجيل دخول جديد') && outbox[0].html.includes('New sign-in') && outbox[0].html.includes(ORIGIN + '/forgot-password'), 'Arabic and English, with the way to change the password');
  ok(!/\d+\.\d+\.\d+\.\d+/.test(outbox[0].text), 'no IP address in it');
  device = named(r, DEVICE_COOKIE);
  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD}, pair(device), alerts);
  eq(outbox.length, 1, 'the same browser again: no notice');
  r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD}, DEVICE_COOKIE + '=' + 'A'.repeat(22), alerts);
  eq(outbox.length, 2, 'a made-up tag counts as unknown');
  r = await app({identifier: 'deputy@example.com', password: PASSWORD}, alerts);
  eq(outbox.length, 3, 'the app on a new phone: a notice');
  ok(outbox[2].text.includes('آيفون') && outbox[2].text.includes('iPhone'), 'which says it was the iPhone app');
  r = await form('/login', {identifier: PARENT, password: PASSWORD}, '', alerts);
  ok(r.response.status === 303 && outbox.length === 3, 'a parent (no e-mail) signs in and nobody is mailed');
  ok(named(r, DEVICE_COOKIE), 'the parent\'s browser still gets its tags');
  await quiet(async () => { r = await form('/login', {identifier: 'deputy@example.com', password: PASSWORD}, '', {...alerts, RESEND_API_KEY: ''}); });
  eq(r.response.status, 303, 'a mail that cannot be sent never stops the sign-in');

  // The tag list on its own.
  const many = [];
  for (let i = 0; i < DEVICE_TAGS_MAX + 3; i++) many.push(await deviceTag(SECRET, 'acct-' + i));
  eq(readDeviceTags(many.slice(0, DEVICE_TAGS_MAX).join('.')).length, DEVICE_TAGS_MAX, 'twelve tags are kept');
  eq(readDeviceTags(many.join('.')).length, 0, 'a longer list is not a list');
  eq(readDeviceTags('x.y').length, 0, 'garbage is not a list');
  const cookie = await noteSignIn({}, SECRET, {uid: 'acct-new', e: 'x@example.com', role: 'deputy'}, new Request(ORIGIN, {headers: {cookie: DEVICE_COOKIE + '=' + many.slice(0, DEVICE_TAGS_MAX).join('.')}}));
  const kept = readDeviceTags(pair(cookie).split('=')[1]);
  ok(kept.length === DEVICE_TAGS_MAX && kept[0] === await deviceTag(SECRET, 'acct-new') && !kept.includes(many[DEVICE_TAGS_MAX - 1]), 'the newest account goes first and the oldest drops off');
  ok(!newSignInMail({to: 'a@b.sa', channel: 'web', at: new Date(), origin: ORIGIN}).html.includes('<script'), 'the notice is plain HTML');

  // ---- 4. Changing the e-mail tells the old address ----------------------------------------------------------------------------------
  outbox.length = 0;
  const smtpEnv = {...baseEnv, KHOTWA_SMTP_USER: 'noreply@example.com', KHOTWA_SMTP_PASSWORD: 'smtp-secret', KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: 'r'.repeat(40)};
  await requestAgentEmailChange(DB, smtpEnv, 'deputy-1', 'new.address@example.com');
  eq(outbox.length, 2, 'two mails: the confirmation and the notice');
  eq(outbox[0].to, 'new.address@example.com', 'the confirmation goes to the new address');
  eq(outbox[1].to, 'deputy@example.com', 'the notice goes to the current address');
  ok(outbox[1].html.includes(maskEmail('new.address@example.com')) && !outbox[1].html.includes('new.address@example.com'), 'which names the new address masked');
  ok(!outbox[1].html.includes('verify-email'), 'and holds no confirmation link');
  const token = /verify-email\?token=([a-f0-9]{64})/.exec(outbox[0].text)[1];
  const result = await verifyAgentEmailChange(DB, token, smtpEnv);
  ok(result.ok, 'the new address confirms');
  eq(sqlite.prepare("SELECT email FROM khotwa_accounts WHERE id='deputy-1'").get().email, 'new.address@example.com', 'the account now uses it');
  eq(outbox.length, 3, 'and the old address is told once more');
  ok(outbox[2].to === 'deputy@example.com' && outbox[2].subject.includes('تم تغيير البريد'), 'that the change happened');
  eq((await verifyAgentEmailChange(DB, token, smtpEnv)).ok, false, 'the link works once');
  eq(outbox.length, 3, 'and a second use mails nobody');
  ok(emailChangeNotice('requested', {email: 'a@b.sa', full_name: '<b>x</b>'}, 'c@d.sa').html.includes('&lt;b&gt;'), 'names are escaped in the notice');

  // ---- 5. The other password changes, and the app's link --------------------------------------------------------------------------
  const parentRoute = fs.readFileSync('app/api/parent/password/route.ts', 'utf8'), cafeRoute = fs.readFileSync('app/api/fushati/route.ts', 'utf8');
  for (const [name, source] of [['parent', parentRoute], ['cafeteria', cafeRoute]]) {
    ok(source.includes('checkPassword(v.newPassword') && source.includes('firstPasswordProblem(check)'), `the ${name} change applies the shared rule`);
    ok(/spendAllowance\(.{0,20}'acct:(parent|fushati):'/.test(source), `the ${name} change counts wrong current passwords`);
    ok(source.includes('اختر كلمة مرور جديدة مختلفة'), `the ${name} change refuses the same password again`);
    ok(source.indexOf('spendAllowance(') < source.indexOf("'كلمة المرور الحالية غير صحيحة'"), `the ${name} allowance is spent before the current password is checked`);
  }
  // Password managers (browser, iCloud Keychain, Google) save and fill only boxes that say what they hold.
  const screens = [];
  const walk = (dir) => { for (const entry of fs.readdirSync(dir, {withFileTypes: true})) { const file = dir + '/' + entry.name; if (entry.isDirectory()) walk(file); else if (file.endsWith('.tsx')) screens.push(file); } };
  walk('app');
  const unnamed = screens.flatMap((file) => (fs.readFileSync(file, 'utf8').match(/<input[^>]*type="password"[^>]*>/g) || []).filter((tag) => !/autoComplete="(current|new)-password"/.test(tag)).map(() => file));
  eq(unnamed.join(', '), '', 'every password box on the screens says whether it is the current or a new password');
  ok(fs.readFileSync('ios/Khotwa/Features/Gateway/SignInView.swift', 'utf8').includes('appendingPathComponent("forgot-password")'), 'the iPhone app\'s «forgot password» opens the reset page, not the sign-in page');
} finally {
  globalThis.fetch = realFetch;
  sqlite.close();
}
console.log(`account sessions and notices: ${checks} checks passed`);
