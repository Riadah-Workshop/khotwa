// A parent's optional e-mail, and «forgot password» with it (lib/parent-email.ts, lib/password-reset.ts, migration 0065, app/api/parent/email,
// app/parent/account-email.tsx, docs/ACCOUNT-SECURITY.md), through the real gateway and routes on a real database.
//
//   1. adding: the current password is asked; a link goes to the NEW address only; opening the page changes nothing, only its button keeps the address
//   2. the same answer whether or not the address can be used (a staff address, the administrator's, another parent's): no mail, no row, no oracle
//   3. limits (five a hour for a parent, three an hour to one address), a mail that cannot leave is reported and not counted
//   4. «forgot password» with the confirmed address: one mail, the same page as for an unknown address, a link tied to the password and the address,
//      a new password ends the sessions, lifts the lock, clears «must change», and is mailed as a notice
//   5. nobody is served by mistake: an unconfirmed address, a parent with no school left, a school account with the same address (served first)
//   6. changing and removing: the old address is told, its reset links die, an address belongs to one parent at most
//   7. the data file, the account's deletion, the privacy text and the screens
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';
import {PASSWORD, ORIGIN, createHarness} from './support/school-harness.mjs';
import {PARENT_EMAIL_PER_ADDRESS, PARENT_EMAIL_PER_PARENT} from '../lib/parent-email.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const same = (actual, expected, message) => { assert.deepStrictEqual(actual, expected, message); checks++; };

const harness = await createHarness();
const {gateway, env, DB, sessions, phones, serve, schoolByKey} = harness;
const A = schoolByKey.a, B = schoolByKey.b;
Object.assign(env, {
  KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', KHOTWA_SMTP_USER: 'noreply@example.com', KHOTWA_SMTP_PASSWORD: 'smtp-secret-for-test',
  KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: 'r'.repeat(40)
});
const outbox = [];
const relay = {status: 200, body: {}, throws: false};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === 'http://127.0.0.1/internal/mail') {
    if (relay.throws) throw new TypeError('fetch failed');
    if (relay.status === 200) outbox.push(JSON.parse(init.body));
    return new Response(JSON.stringify(relay.body), {status: relay.status});
  }
  return realFetch(url, init);
};
let source = 0;
const nextIp = () => `198.51.100.${++source}`;
const post = (pathname, payload, {ip = nextIp()} = {}) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {
  method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip}, body: new URLSearchParams(payload).toString()
}), env).then((r) => r.response);
const get = (pathname, cookie = '') => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {headers: {'cf-connecting-ip': nextIp(), cookie}}), env).then((r) => r.response);
const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
  const response = await serve(cookie, pathname, {method, body});
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return {status: response.status, json, text};
};
const parentCookie = () => sessions.parent.a;
const PHONE = phones.a;
const mine = (body, cookie = parentCookie()) => call(cookie, '/api/parent/email', {method: 'POST', body});
const request = (email, currentPassword = PASSWORD, cookie) => mine({op: 'request', email, currentPassword}, cookie);
const tokenOf = (mail, name) => (mail.text.match(new RegExp(name + '\\?token=([a-f0-9]{64})')) || [])[1];
const confirmToken = (mail) => tokenOf(mail, 'verify-parent-email');
const resetToken = (mail) => tokenOf(mail, 'reset-password');
const identity = (phone = PHONE) => DB.prepare('SELECT phone,password_hash,session_version,must_change_password,email,email_verified_at FROM khotwa_parent_identities WHERE phone=?').bind(phone).first();
const changes = () => DB.prepare('SELECT phone,new_email,expires_at,token_hash FROM khotwa_parent_email_changes').all().then((r) => r.results);
const resets = () => DB.prepare('SELECT phone,email,credential_version,expires_at,used_at,token_hash FROM khotwa_parent_resets').all().then((r) => r.results);
const forget = async () => { await DB.prepare('DELETE FROM khotwa_reset_limits').run(); outbox.length = 0; };
const forgot = async (email) => { const r = await post('/forgot-password', {email, ui_lang: 'ar'}); return {status: r.status, html: await r.text()}; };
const parentSignIn = async (phone, password) => (await post('/parent-login', {phone, password})).status;
const issues = async () => (await DB.prepare("SELECT message, detail, occurrences FROM khotwa_app_issues WHERE route = '/api/parent/email'").all()).results;
const GOOD = 'a-brand-new-phrase-for-parents-2026';
const MAIL = 'parent.one@example.org';

try {
  // ---- the files ---------------------------------------------------------------------------------------------------------------
  const migration = fs.readFileSync('drizzle/0065_parent_email.sql', 'utf8').replace(/--[^\n]*/g, '');
  ok(/ADD COLUMN email TEXT/.test(migration) && /ADD COLUMN email_verified_at TEXT/.test(migration) && /CREATE UNIQUE INDEX[^;]*khotwa_parent_identities_email_idx[^;]*WHERE `email` IS NOT NULL/.test(migration), 'migration 0065 adds the two columns and a unique index on the address');
  ok(!/DROP|DELETE FROM|UPDATE /i.test(migration) && /khotwa_parent_email_changes/.test(migration) && /khotwa_parent_resets/.test(migration), 'it only adds (columns, an index, two tables)');
  const diagnostics = fs.readFileSync('lib/app-diagnostics.ts', 'utf8');
  ok(diagnostics.includes("['khotwa_parent_email_changes']") && diagnostics.includes("['khotwa_parent_resets']"), 'Server health names both tables when the migration is missing');
  const pages = fs.readFileSync('lib/auth-pages.ts', 'utf8');
  ok(pages.includes('ولولي الأمر الذي أضاف بريده وأكّده') && pages.includes('a parent who added and confirmed an e-mail'), 'the forgot page says a parent with a confirmed e-mail can use it, in both languages');

  // ---- 1. adding an address ------------------------------------------------------------------------------------------------------
  same((await call(parentCookie(), '/api/parent/email')).json, {email: null}, 'a parent starts with no address');
  ok([401, 403].includes((await call('', '/api/parent/email')).status), 'nobody signed out can read or change it');
  eq((await call(sessions.deputy.a, '/api/parent/email')).status, 403, 'a school account is not a parent');
  eq((await mine({op: 'request', email: MAIL, currentPassword: PASSWORD}, sessions.deputy.a)).status, 403, 'nor can it add one');
  eq((await request(MAIL, 'not-the-password')).status, 403, 'a wrong current password is refused');
  eq(outbox.length, 0, 'and sends nothing');
  eq((await request('not-an-address')).status, 400, 'an address that is not one is refused');
  eq((await request('')).status, 400, 'an empty one too');
  eq((await mine({op: 'request', email: MAIL})).status, 400, 'the current password must come with it');
  eq((await mine({op: 'something', currentPassword: PASSWORD})).status, 400, 'an unknown operation is refused');
  eq(outbox.length, 0, 'none of these sent a mail');

  const added = await request('  Parent.One@Example.ORG ');
  eq(added.status, 200, 'the request is accepted');
  same(added.json, {ok: true, email: null}, 'the answer shows no address yet: nothing is kept until the link is opened');
  eq(outbox.length, 1, 'one mail left');
  eq(outbox[0].to, MAIL, 'to the new address (read in any letter case)');
  ok(outbox[0].subject.includes('تأكيد البريد'), 'it is the confirmation mail');
  const link1 = confirmToken(outbox[0]);
  ok(/^[a-f0-9]{64}$/.test(link1), 'the link holds a 256-bit token');
  ok(outbox[0].html.includes(`${ORIGIN}/account/verify-parent-email?token=${link1}`), 'on the public origin');
  let held = await changes();
  eq(held.length, 1, 'one confirmation is held');
  ok(held[0].token_hash !== link1 && /^[a-f0-9]{64}$/.test(held[0].token_hash), 'as a hash, not the token');
  ok(held[0].expires_at > Date.now() + 29 * 60_000 && held[0].expires_at <= Date.now() + 31 * 60_000, 'for 30 minutes');
  eq((await identity()).email, null, 'the account has no address yet');
  same((await call(parentCookie(), '/api/parent/email')).json, {email: null}, 'and the screen shows none');

  const page = await get('/account/verify-parent-email?token=' + link1);
  eq(page.status, 200, 'the link opens a page');
  const pageHtml = await page.text();
  ok(pageHtml.includes(MAIL) && pageHtml.includes('<form method="POST" action="/account/verify-parent-email">'), 'which shows the address and a button');
  eq((await identity()).email, null, 'opening it changed nothing');
  eq((await changes()).length, 1, 'and the link is still there');
  eq((await get('/account/verify-parent-email?token=' + link1)).status, 200, 'opening it again is harmless too');
  eq((await get('/account/verify-parent-email?token=' + 'f'.repeat(64))).status, 400, 'an unknown link is refused');
  eq((await get('/account/verify-parent-email?token=abc')).status, 400, 'a malformed one too');
  eq((await post('/account/verify-parent-email', {token: 'f'.repeat(64)})).status, 400, 'confirming an unknown link is refused');
  const crossOrigin = await gateway.handleKhotwaAuthentication(new Request(ORIGIN + '/account/verify-parent-email', {method: 'POST', headers: {origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded'}, body: 'token=' + link1}), env);
  eq(crossOrigin.response.status, 403, 'a form posted from another site is refused');
  eq((await identity()).email, null, 'and changed nothing');

  const done = await post('/account/verify-parent-email', {token: link1, ui_lang: 'ar'});
  eq(done.status, 200, 'the button keeps the address');
  const stored = await identity();
  eq(stored.email, MAIL, 'stored in lower case');
  ok(stored.email_verified_at, 'with the time it was confirmed');
  eq((await changes()).length, 0, 'the link is spent');
  eq((await post('/account/verify-parent-email', {token: link1})).status, 400, 'a second use of the link is refused');
  same((await call(parentCookie(), '/api/parent/email')).json, {email: MAIL}, 'the screen now shows the confirmed address');
  eq(stored.session_version, 1, 'the parent stays signed in: nothing about the password or sessions changed');
  eq((await call(parentCookie(), '/api/parent/email')).status, 200, 'the same session still works');
  eq((await request(MAIL)).status, 400, 'adding the address already confirmed is told so');

  // ---- 2. the same answer for an address that cannot be used ---------------------------------------------------------------------
  await forget();
  const usable = await request('usable.address@example.org');
  eq(outbox.filter((mail) => mail.to === 'usable.address@example.org').length, 1, 'a usable address gets a link (and the address he has is told, as below)');
  const usableBody = JSON.stringify(usable.json);
  await forget();
  await DB.prepare('DELETE FROM khotwa_parent_email_changes').run();
  const cannot = [
    ['deputy-a@example.com', 'a school account'],
    ['  Manager-B@example.com', 'a school manager'],
    ['fushati-admin@example.com', 'the cafeteria administrator'],
    ['admin@example.com', 'the system administrator'],
  ];
  // another parent already holds an address
  await DB.prepare('UPDATE khotwa_parent_identities SET email=?,email_verified_at=? WHERE phone=?').bind('other.parent@example.org', new Date().toISOString(), phones.b).run();
  cannot.push(['other.parent@example.org', 'another parent']);
  for (const [address, who] of cannot) {
    const r = await request(address);
    eq(r.status, 200, `${who}: accepted`);
    eq(JSON.stringify(r.json), usableBody, `${who}: the very same answer as for a usable address`);
  }
  eq(outbox.length, 0, 'but no mail left for any of them');
  eq((await changes()).length, 0, 'and nothing is held');
  eq((await identity()).email, MAIL, 'the parent keeps the confirmed address');

  // ---- 3. limits and a mail that cannot leave ----------------------------------------------------------------------------------------
  await forget();
  for (let i = 0; i < PARENT_EMAIL_PER_ADDRESS; i++) eq((await request('limit.test@example.org')).status, 200, `to one address, try ${i + 1}`);
  const toLimit = () => outbox.filter((mail) => mail.to === 'limit.test@example.org').length;
  eq(toLimit(), PARENT_EMAIL_PER_ADDRESS, 'three mails left for it');
  eq((await request('limit.test@example.org')).status, 429, 'the fourth to the same address in an hour is refused');
  eq(toLimit(), PARENT_EMAIL_PER_ADDRESS, 'with no mail');
  await forget();
  for (let i = 0; i < PARENT_EMAIL_PER_PARENT; i++) eq((await request(`many${i}@example.org`)).status, 200, `by one parent, try ${i + 1}`);
  eq((await request('many-more@example.org')).status, 429, 'the sixth request of the hour by the same parent is refused');
  await forget();
  await DB.prepare('DELETE FROM khotwa_parent_email_changes').run();
  relay.throws = true;
  const failed = await request('unreachable@example.org');
  relay.throws = false;
  eq(failed.status, 503, 'a mail that cannot leave is told to the parent (he is present)');
  eq((await changes()).length, 0, 'its link is withdrawn');
  const noted = await issues();
  eq(noted.length, 1, 'Server health keeps one line for it');
  ok(/Parent e-mail confirmation was not sent/.test(noted[0].message) && !JSON.stringify(noted).includes('unreachable@example.org') && !JSON.stringify(noted).includes('smtp-secret'), 'with a safe code and no address or secret');
  eq((await DB.prepare("SELECT requests FROM khotwa_reset_limits WHERE id = ?").bind('parentmail:' + PHONE).first()).requests, 0, 'and the parent\'s allowance is given back');
  const noSettings = env.KHOTWA_FROM_EMAIL;
  delete env.KHOTWA_FROM_EMAIL;
  eq((await request('nosettings@example.org')).status, 503, 'with the mail settings missing the answer is the same');
  env.KHOTWA_FROM_EMAIL = noSettings;
  await forget();

  // ---- 4. «forgot password» with the confirmed address ------------------------------------------------------------------------------
  await DB.prepare('UPDATE khotwa_parent_identities SET must_change_password=1 WHERE phone=?').bind(PHONE).run();
  const known = await forgot(MAIL);
  const unknown = await forgot('nobody-here@example.org');
  eq(known.status, 200, 'a normal page');
  eq(known.html, unknown.html, 'the very same page whether or not the address is a parent\'s (no account enumeration)');
  eq(outbox.length, 1, 'one mail, to the parent');
  eq(outbox[0].to, MAIL, 'to the address he confirmed, and nobody else');
  ok(outbox[0].subject.includes('استعادة كلمة المرور') && outbox[0].text.includes('30 دقيقة'), 'it says it is a reset and lasts 30 minutes');
  ok(!outbox[0].text.includes(PHONE) && !outbox[0].html.includes(PHONE), 'it does not repeat his mobile number');
  const reset1 = resetToken(outbox[0]);
  ok(/^[a-f0-9]{64}$/.test(reset1), 'the link holds a 256-bit token');
  let rows = await resets();
  eq(rows.length, 1, 'one link is held');
  ok(rows[0].token_hash !== reset1, 'as a hash');
  same([rows[0].phone, rows[0].email, rows[0].credential_version], [PHONE, MAIL, 1], 'for his number and address, tied to the password he has now');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_password_resets').first()).n, 0, 'nothing went into the school accounts\' table');
  const resetPageHtml = await (await get('/reset-password?token=' + reset1)).text();
  ok(resetPageHtml.includes('ولي الأمر') && resetPageHtml.includes('name="password"'), 'the page greets «ولي الأمر» and asks for the new password');
  ok(!resetPageHtml.includes(MAIL) && !resetPageHtml.includes(PHONE), 'without repeating the address or the number');
  eq((await identity()).session_version, 1, 'opening it changed nothing');
  await forgot(' Parent.One@EXAMPLE.org ');
  eq(outbox.length, 2, 'the address is read in any letter case and a newer link is mailed');
  eq((await resets()).length, 1, 'still one link held');
  eq((await get('/reset-password?token=' + reset1)).status, 400, 'the older link no longer works');
  const reset2 = resetToken(outbox[1]);

  const weak = [PHONE, PHONE + PHONE, 'parent.one-2026-x', 'password1234567'];
  for (const password of weak) {
    const r = await post('/reset-password', {token: reset2, password, confirm_password: password});
    eq(r.status, 400, `a weak password (${password === PHONE ? 'his mobile number' : password}) is refused`);
  }
  eq((await post('/reset-password', {token: reset2, password: GOOD, confirm_password: GOOD + 'x'})).status, 400, 'two different passwords are refused');
  ok(!(await resets())[0].used_at, 'and the link is still unspent');
  // five wrong sign-ins lock the number; the reset lifts it
  for (let i = 0; i < 6; i++) await parentSignIn(PHONE, 'wrong-' + i);
  eq(await parentSignIn(PHONE, PASSWORD), 401, 'the number is locked: even the right password is refused for a while');
  ok((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_login_limits WHERE blocked_until > ?').bind(Date.now()).first()).n >= 1, 'a lock is recorded');
  const oldCookie = parentCookie();
  const ok1 = await post('/reset-password', {token: reset2, password: GOOD, confirm_password: GOOD});
  eq(ok1.status, 200, 'a good password is accepted');
  ok((await ok1.text()).includes('تم تغيير كلمة المرور'), 'the page says so');
  const after = await identity();
  same([after.session_version, after.must_change_password], [2, 0], 'every session ended and «must change the temporary password» is cleared');
  ok((await resets()).every((row) => row.used_at), 'the link is spent (only the spent row stays, as for every kind of reset)');
  ok([401, 403, 302, 303].includes((await call(oldCookie, '/api/parent/email')).status) || (await call(oldCookie, '/api/parent/email')).status !== 200, 'the old session no longer works');
  eq(await parentSignIn(PHONE, GOOD), 303, 'the parent signs in with the new password at once (the lock is lifted)');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_login_limits WHERE blocked_until > ?').bind(Date.now()).first()).n, 0, 'no lock is left');
  eq(await parentSignIn(PHONE, PASSWORD), 401, 'the old password no longer works');
  const notice = outbox.at(-1);
  ok(notice.to === MAIL && notice.subject.includes('تم تغيير كلمة المرور'), 'a notice went to the same address');
  eq((await post('/reset-password', {token: reset2, password: GOOD + 'again', confirm_password: GOOD + 'again'})).status, 400, 'the link works once');
  // the shared test password again, so the other checks keep their sessions
  const {hashPassword} = await import('../lib/account-security.ts');
  await DB.prepare('UPDATE khotwa_parent_identities SET password_hash=? WHERE phone=?').bind(await hashPassword(PASSWORD), PHONE).run();
  await DB.prepare('DELETE FROM khotwa_login_limits').run();
  await harness.renewSessions();
  await forget();

  // ---- the link belongs to the password and the address he has --------------------------------------------------------------------------
  await forgot(MAIL);
  const tied = resetToken(outbox[0]);
  await DB.prepare('UPDATE khotwa_parent_identities SET session_version=session_version+1 WHERE phone=?').bind(PHONE).run();
  eq((await get('/reset-password?token=' + tied)).status, 400, 'a password change, a reset by the school or «sign out everywhere» makes an older link worthless');
  eq((await post('/reset-password', {token: tied, password: GOOD, confirm_password: GOOD})).status, 400, 'and it cannot be spent');
  await forget();
  await forgot(MAIL);
  const tied2 = resetToken(outbox[0]);
  await DB.prepare('UPDATE khotwa_parent_identities SET email=? WHERE phone=?').bind('moved@example.org', PHONE).run();
  eq((await get('/reset-password?token=' + tied2)).status, 400, 'an address that changed makes an older link worthless');
  await DB.prepare('UPDATE khotwa_parent_identities SET email=? WHERE phone=?').bind(MAIL, PHONE).run();
  await DB.prepare('DELETE FROM khotwa_parent_resets').run();
  await forget();

  await harness.renewSessions(); // the check above ended the parent's session on purpose
  // ---- 5. nobody is served by mistake ----------------------------------------------------------------------------------------------------
  await DB.prepare('UPDATE khotwa_parent_identities SET email_verified_at=NULL WHERE phone=?').bind(PHONE).run();
  await forgot(MAIL);
  eq(outbox.length, 0, 'an address that was never confirmed gets nothing');
  await DB.prepare('UPDATE khotwa_parent_identities SET email_verified_at=? WHERE phone=?').bind(new Date().toISOString(), PHONE).run();
  await DB.prepare('UPDATE khotwa_parent_memberships SET enabled=0 WHERE phone=?').bind(PHONE).run();
  await forgot(MAIL);
  eq(outbox.length, 0, 'a parent with no school left gets nothing');
  await DB.prepare('UPDATE khotwa_parent_memberships SET enabled=1 WHERE phone=?').bind(PHONE).run();
  await forgot(MAIL);
  eq(outbox.length, 1, 'and gets it again when a school is linked');
  eq(outbox[0].to, MAIL, 'to his address');
  await forget();
  await DB.prepare('DELETE FROM khotwa_parent_resets').run();
  // a school account that has the same address is served first (and the parent's table is left alone)
  await DB.prepare("UPDATE khotwa_accounts SET email=? WHERE email='deputy-b@example.com'").bind(MAIL).run();
  await forgot(MAIL);
  eq(outbox.length, 1, 'a school account with the same address is served, once');
  ok(outbox[0].text.includes(B.name) || outbox[0].html.includes('reset-password'), 'with its own mail');
  eq((await resets()).length, 0, 'the parent\'s table holds nothing for it');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_password_resets').first()).n, 1, 'the school account\'s does');
  await DB.prepare("UPDATE khotwa_accounts SET email='deputy-b@example.com' WHERE email=?").bind(MAIL).run();
  await DB.prepare('DELETE FROM khotwa_password_resets').run();
  await forget();

  // ---- 6. changing and removing ----------------------------------------------------------------------------------------------------------
  await forgot(MAIL);
  const pendingReset = resetToken(outbox[0]);
  outbox.length = 0;
  const NEW = 'parent.two@example.org';
  eq((await request(NEW)).status, 200, 'a new address is asked for');
  eq(outbox.length, 2, 'two mails: the link to the new address and a notice');
  eq(outbox[0].to, NEW, 'the link goes to the new address');
  eq(outbox[1].to, MAIL, 'the address he has is told that a change was asked for');
  ok(outbox[1].text.includes('p•••@example.org') && !outbox[1].text.includes(NEW), 'with the new one masked');
  eq((await identity()).email, MAIL, 'nothing changed yet');
  eq((await get('/reset-password?token=' + pendingReset)).status, 200, 'and the reset link he had still works until the change is confirmed');
  const changeLink = confirmToken(outbox[0]);
  outbox.length = 0;
  eq((await post('/account/verify-parent-email', {token: changeLink})).status, 200, 'the new address is confirmed');
  eq((await identity()).email, NEW, 'now it is the parent\'s');
  eq(outbox.length, 1, 'the old address is told it was changed');
  eq(outbox[0].to, MAIL, 'at the old address');
  eq((await get('/reset-password?token=' + pendingReset)).status, 400, 'a reset link mailed to the old address no longer works');
  eq((await resets()).length, 0, 'none is held');
  await forget();
  await forgot(MAIL);
  eq(outbox.length, 0, 'the old address gets nothing from «forgot password»');
  await forgot(NEW);
  eq(outbox.length, 1, 'the new one does');
  await forget();
  await DB.prepare('DELETE FROM khotwa_parent_resets').run();
  // removing asks for the password
  eq((await mine({op: 'remove', currentPassword: 'nope'})).status, 403, 'removing it asks for the current password');
  eq((await identity()).email, NEW, 'a wrong one removes nothing');
  await forgot(NEW);
  const beforeRemove = resetToken(outbox[0]);
  outbox.length = 0;
  const removed = await mine({op: 'remove', currentPassword: PASSWORD});
  eq(removed.status, 200, 'removed');
  same(removed.json, {ok: true, email: null}, 'the screen shows none');
  const afterRemove = await identity();
  same([afterRemove.email, afterRemove.email_verified_at], [null, null], 'the address and its time are gone');
  eq(outbox.length, 1, 'the address that was there is told');
  eq(outbox[0].to, NEW, 'at that address');
  eq((await get('/reset-password?token=' + beforeRemove)).status, 400, 'its reset link no longer works');
  await forget();
  await forgot(NEW);
  eq(outbox.length, 0, 'and it gets nothing from «forgot password»');

  // ---- an address belongs to one parent at most -----------------------------------------------------------------------------------------------
  await DB.prepare('UPDATE khotwa_parent_identities SET email=NULL,email_verified_at=NULL WHERE phone=?').bind(phones.b).run();
  eq((await request('shared.address@example.org')).status, 200, 'parent A asks for an address');
  const first = confirmToken(outbox.at(-1));
  const secondParent = await request('shared.address@example.org', PASSWORD, sessions.parent.b);
  eq(secondParent.status, 200, 'parent B asks for the same address');
  const second = confirmToken(outbox.at(-1));
  eq((await post('/account/verify-parent-email', {token: first})).status, 200, 'the first to open the link keeps it');
  const late = await post('/account/verify-parent-email', {token: second});
  eq(late.status, 400, 'the second cannot');
  ok((await late.text()).includes('لا يمكن استخدام هذا البريد'), 'and is told the address cannot be used');
  eq((await DB.prepare("SELECT COUNT(*) AS n FROM khotwa_parent_identities WHERE email='shared.address@example.org'").first()).n, 1, 'one parent holds it');
  let refused = false;
  try { await DB.prepare('UPDATE khotwa_parent_identities SET email=? WHERE phone=?').bind('shared.address@example.org', phones.b).run(); } catch { refused = true; }
  ok(refused, 'and the database itself refuses a second holder');
  await DB.prepare('UPDATE khotwa_parent_identities SET email=NULL,email_verified_at=NULL WHERE phone IN (?,?)').bind(PHONE, phones.b).run();
  await DB.prepare('DELETE FROM khotwa_parent_email_changes').run();

  // ---- 7. the data file, the account's deletion, the screens ---------------------------------------------------------------------------------------
  await DB.prepare('UPDATE khotwa_parent_identities SET email=?,email_verified_at=? WHERE phone=?').bind(MAIL, new Date().toISOString(), PHONE).run();
  const file = await (await get('/account/data', parentCookie())).json();
  eq(file.account.email, MAIL, 'the downloaded data file holds the confirmed address');
  await request('waiting@example.org');
  ok(!JSON.stringify(await (await get('/account/data', parentCookie())).json()).includes('waiting@example.org'), 'and not one still waiting for its link');
  await forgot(MAIL);
  ok((await resets()).length === 1 && (await changes()).length === 1, 'a link of each kind is held');
  const cleared = await call(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-parent', data: {schoolId: A.id, phone: PHONE}}});
  eq(cleared.status, 200, cleared.text);
  eq(await identity(), null, 'deleting the parent\'s last school deletes the identity and the address with it');
  same([(await resets()).length, (await changes()).length], [0, 0], 'and both kinds of link');

  const portal = fs.readFileSync('app/parent/parent-portal.tsx', 'utf8');
  ok(portal.includes("onSelect: () => setEmailPanel(x => !x)") && portal.includes('<ParentAccountEmail'), 'the portal\'s «More» menu opens the e-mail card');
  const screen = fs.readFileSync('app/parent/account-email.tsx', 'utf8');
  ok(screen.includes("op: 'request'") && screen.includes("op: 'remove'") && screen.includes('currentPassword') && screen.includes('useAsk'), 'the card asks for the password and confirms a removal without a native box');
  ok(!/\b(confirm|alert|prompt)\(/.test(screen.replace(/useAsk|ask\(/g, '')), 'no native dialog');
  const legal = fs.readFileSync('lib/legal-pages.ts', 'utf8');
  ok(legal.includes('بريد إلكتروني اختياري يضيفه ولي الأمر') && legal.includes('An optional e-mail address the parent adds'), 'the privacy policy names it, in both languages');
  ok(legal.includes('ولا يراه منسوبو المدرسة') && legal.includes('School staff do not see it.'), 'and says school staff do not see it');
  ok(!/email_verified_at|SELECT[^'`]*\bemail\b[^'`]*FROM khotwa_parent_identities/i.test(fs.readFileSync('app/api/parents/route.ts', 'utf8')), 'the school\'s parent management never reads or returns it');
  const route = fs.readFileSync('app/api/parent/email/route.ts', 'utf8');
  ok(route.includes('acct:parent:') && route.includes('verifyPassword'), 'wrong guesses count with the password change\'s');
  ok(!route.includes('pending'), 'the route never shows an address that is still waiting (it would say which addresses cannot be used)');
} finally {
  globalThis.fetch = realFetch;
  await harness.close();
}
console.log(`parent e-mail: ${checks} checks passed`);
process.exit(0);
