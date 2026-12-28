// «Forgot password» for the cafeteria (Fushati) administrator, and who is left out (lib/password-reset.ts, migration 0063,
// docs/ACCOUNT-SECURITY.md), through the real gateway on a real database.
//
//   - the cafeteria administrator gets a mailed link with the same rules as every account (same page for everyone, a 256-bit token kept as a hash,
//     30 minutes, once, opening it changes nothing, limits, a mail that cannot leave is reported and not counted)
//   - a good password ends his sessions, clears «must change password», lifts the sign-in lock and is mailed to him as a notice
//   - the link belongs to the credentials he has: any later change of them makes an older link worthless
//   - nobody else is served by mistake: a cafeteria employee (agent), a driver, an escort, a stand-in «bus:<number>», a parent's mobile,
//     a deactivated or not yet activated administrator get nothing, while the transport manager (operator) is served as a school account
//   - a school account with the same address is served first; deleting the user takes his links with him
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';
import {createHarness, ORIGIN, PASSWORD} from './support/school-harness.mjs';
import {RESET_PER_EMAIL} from '../lib/password-reset.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const same = (actual, expected, message) => { assert.deepStrictEqual(actual, expected, message); checks++; };

const harness = await createHarness({bus: true});
const {gateway, env, DB} = harness;
const MANAGER = 'fushati-admin@example.com';
const MANAGER_ID = 'f0000000-0000-4000-8000-000000000001';
Object.assign(env, {
  KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', KHOTWA_SMTP_USER: 'noreply@example.com', KHOTWA_SMTP_PASSWORD: 'smtp-secret-for-test',
  KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: 'r'.repeat(40)
});
const outbox = [];
let relay = {status: 200, body: {}, throws: false};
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
const nextIp = () => `192.0.2.${++source}`;
const post = (pathname, payload, {ip = nextIp()} = {}) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {
  method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip}, body: new URLSearchParams(payload).toString()
}), env).then((r) => r.response);
const get = (pathname) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {headers: {'cf-connecting-ip': nextIp()}}), env).then((r) => r.response);
const asked = async (email) => { const r = await post('/forgot-password', {email, ui_lang: 'ar'}); return {status: r.status, html: await r.text()}; };
const tokenFrom = (mail) => (mail.text.match(/reset-password\?token=([a-f0-9]{64})/) || [])[1];
const submit = (token, password, confirm = password) => post('/reset-password', {token, password, confirm_password: confirm});
const signIn = async (email, password) => (await post('/login', {identifier: email, password})).status;
const held = () => DB.prepare('SELECT user_id,credential_version,expires_at,used_at,token_hash FROM fushati_password_resets').all().then((r) => r.results);
const user = (id = MANAGER_ID) => DB.prepare('SELECT password_hash,session_version,must_change_password FROM fushati_users WHERE id=?').bind(id).first();
const forget = async () => { await DB.prepare('DELETE FROM khotwa_reset_limits').run(); outbox.length = 0; };
const issues = async () => (await DB.prepare("SELECT message, detail, occurrences FROM khotwa_app_issues WHERE route = '/forgot-password' ORDER BY message").all()).results;
// ids the harness does not use (it seeds f0000000-…-000000000001 to …5)
const ids = {manager2: 'f1000000-0000-4000-8000-000000000002', manager3: 'f1000000-0000-4000-8000-000000000003', agent: 'f1000000-0000-4000-8000-000000000004'};

try {
  // ---- the files ---------------------------------------------------------------------------------------------------------------
  const migration = fs.readFileSync('drizzle/0063_cafeteria_password_resets.sql', 'utf8');
  ok(/CREATE TABLE IF NOT EXISTS `fushati_password_resets`/.test(migration) && !/DROP|ALTER|DELETE FROM|UPDATE /i.test(migration.replace(/--[^\n]*/g, '')), 'migration 0063 only adds a table');
  ok(/ON DELETE CASCADE/.test(migration), 'its links go with a deleted user');
  const pages = fs.readFileSync('lib/auth-pages.ts', 'utf8');
  ok(pages.includes('ومدير فسحتي') && pages.includes('السائق وموظف فسحتي، ومن لم يضف بريدًا من أولياء الأمور، يطلبون'), 'the page names the cafeteria administrator and says who asks their manager (Arabic)');
  ok(pages.includes('cafeteria administrator and system administrator accounts') && pages.includes('A driver, a cafeteria employee, or a parent who added no e-mail asks'), 'and in English');
  ok(fs.readFileSync('lib/app-diagnostics.ts', 'utf8').includes("['fushati_password_resets']"), 'Server health names the table when the migration is missing');

  // ---- the same answer for everyone ----------------------------------------------------------------------------------------------
  const known = await asked(MANAGER);
  eq(outbox.length, 1, 'the cafeteria administrator gets one mail');
  const unknown = await asked('nobody-here@example.com');
  eq(outbox.length, 1, 'an unknown address gets none');
  eq(known.status, 200, 'a normal page');
  eq(unknown.html, known.html, 'the very same page whether or not the address is his (no account enumeration)');
  ok(!known.html.includes(MANAGER), 'the page never repeats the address');
  eq(outbox[0].to, MANAGER, 'the mail goes to his own address only');
  ok(outbox[0].subject.includes('فسحتي') && outbox[0].text.includes('30 دقيقة'), 'it says it is for Fushati, and the 30-minute limit');
  const first = tokenFrom(outbox[0]);
  ok(/^[a-f0-9]{64}$/.test(first), 'the link holds a 256-bit token');
  ok(outbox[0].html.includes(`${ORIGIN}/reset-password?token=${first}`), 'the button opens the reset page on the public origin');
  let rows = await held();
  eq(rows.length, 1, 'one link is held');
  ok(rows[0].token_hash !== first && /^[a-f0-9]{64}$/.test(rows[0].token_hash), 'the database keeps a hash, not the token');
  eq(rows[0].user_id, MANAGER_ID, 'for him');
  eq(rows[0].credential_version, 1, 'tied to the credentials he has now');
  ok(rows[0].expires_at > Date.now() + 29 * 60_000 && rows[0].expires_at <= Date.now() + 31 * 60_000, 'it lasts 30 minutes');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_password_resets').first()).n + (await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_admin_resets').first()).n, 0, 'nothing went into the other accounts\' tables');
  await asked(' Fushati-Admin@Example.COM ');
  eq(outbox.length, 2, 'the address is read in any letter case and a newer link is mailed');
  eq((await held()).length, 1, 'still one link held');
  eq((await get('/reset-password?token=' + first)).status, 400, 'the older link no longer works');
  const link = tokenFrom(outbox[1]);

  // ---- who must get nothing ------------------------------------------------------------------------------------------------------
  await forget();
  const blocked = [
    ['fushati-agent@example.com', 'a cafeteria employee (agent)'],
    ['bus-driver-a@example.com', 'a driver'],
    ['bus-escort-a@example.com', 'an escort'],
    ['bus-driver-b@example.com', 'a driver of the other school'],
    ['bus:1012345678', 'the stand-in «bus:<number>» of a driver or an escort'],
    ['1012345678', 'an ID number'],
    ['0599999999', 'a parent\'s mobile number'],
    ['0512345678', 'an employee\'s mobile number']
  ];
  for (const [address, who] of blocked) {
    const r = await asked(address);
    eq(r.html, known.html, `${who}: the very same page`);
  }
  eq(outbox.length, 0, 'and no mail left for any of them');
  await DB.prepare('INSERT INTO fushati_users(id,email,full_name,role,password_hash,active,must_change_password,session_version,created_at,login_identifier,activated_at) VALUES(?,?,?,?,?,0,0,1,?,?,?)')
    .bind(ids.manager2, 'switched-off@example.com', 'Switched Off', 'fushati_admin', 'x', new Date().toISOString(), '', new Date().toISOString()).run();
  await DB.prepare('INSERT INTO fushati_users(id,email,full_name,role,password_hash,active,must_change_password,session_version,created_at,login_identifier,activated_at) VALUES(?,?,?,?,?,1,0,1,?,?,NULL)')
    .bind(ids.manager3, 'not-activated@example.com', 'Not Activated', 'fushati_admin', 'x', new Date().toISOString(), '').run();
  await asked('switched-off@example.com');
  await asked('not-activated@example.com');
  eq(outbox.length, 0, 'a switched-off administrator and one who has not activated yet get nothing');
  eq((await held()).length, 1, 'no link was made for any of them');
  await asked('bus-operator-a@example.com');
  eq(outbox.length, 1, 'the transport manager is served, as a school account');
  eq(outbox[0].to, 'bus-operator-a@example.com', 'at his own address');
  eq((await DB.prepare("SELECT COUNT(*) AS n FROM khotwa_password_resets WHERE account_id=?").bind('b05b05b0-000a-4000-8000-000000000001').first()).n, 1, 'with a school account link');
  await DB.prepare('DELETE FROM khotwa_password_resets').run();
  await forget();

  // ---- opening the link changes nothing -----------------------------------------------------------------------------------------
  const opened = await get('/reset-password?token=' + link);
  const openedHtml = await opened.text();
  eq(opened.status, 200, 'the link opens the form');
  ok(openedHtml.includes('Account ' + MANAGER_ID) && openedHtml.includes('فسحتي') && openedHtml.includes('name="password"'), 'it greets him and asks for the new password');
  eq((await held())[0].used_at, null, 'opening the link did not spend it');
  eq((await get('/reset-password?token=' + 'a'.repeat(64))).status, 400, 'a forged token is refused');

  // ---- a refused password keeps the link usable -----------------------------------------------------------------------------------
  await DB.prepare('UPDATE fushati_users SET must_change_password=1 WHERE id=?').bind(MANAGER_ID).run();
  const before = await user();
  for (const [password, confirm, why] of [['short', 'short', 'too short'], ['Password12345', 'Password12345', 'common'], ['blue river quietly crosses', 'another river quietly crosses', 'not matching']]) {
    const r = await submit(link, password, confirm);
    eq(r.status, 400, `${why}: refused`);
    ok((await r.text()).includes(`value="${link}"`), `${why}: the form comes back with the same link`);
  }
  same(await user(), before, 'refused attempts changed nothing');
  eq((await held())[0].used_at, null, 'and did not spend the link');

  // ---- a good password -----------------------------------------------------------------------------------------------------------
  const oldSession = harness.sessions.fushatiAdmin;
  eq((await harness.gate(oldSession, '/api/fushati')).allowed, true, 'before the reset his session works');
  await DB.prepare('INSERT INTO khotwa_login_limits(id,attempts,blocked_until,updated_at) VALUES(?,?,?,?)').bind('login:' + MANAGER, 5, Date.now() + 600_000, Date.now()).run();
  eq(await signIn(MANAGER, PASSWORD), 401, 'he is locked after failures, even with the right password');
  const NEW = 'blue river quietly crosses';
  const done = await submit(link, NEW);
  const doneHtml = await done.text();
  eq(done.status, 200, 'a good password is accepted');
  ok(doneHtml.includes('تم تغيير كلمة المرور') && doneHtml.includes('href="/login"'), 'the page confirms and links to sign-in');
  const after = await user();
  ok(after.password_hash.startsWith('pbkdf2-sha256$') && after.password_hash !== before.password_hash, 'the new hash (PBKDF2-SHA-256) is stored');
  eq(after.session_version, before.session_version + 1, 'every session of his ended');
  eq(after.must_change_password, 0, '«must change password» is cleared: he has just chosen it');
  eq((await harness.gate(oldSession, '/api/fushati')).allowed, false, 'the old session is refused');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_login_limits WHERE id=?').bind('login:' + MANAGER).first()).n, 0, 'the sign-in lock was lifted');
  eq(await signIn(MANAGER, PASSWORD), 401, 'the old password no longer works');
  eq(await signIn(MANAGER, NEW), 303, 'the new password signs in');
  const notice = outbox.at(-1);
  ok(notice.to === MANAGER && notice.subject.includes('تم تغيير كلمة المرور'), 'he is told by e-mail');
  ok(!notice.text.includes(NEW) && !notice.html.includes(NEW) && !/reset-password/.test(notice.text), 'the notice holds neither the password nor a link');
  eq((await held()).filter((r) => r.used_at === null).length, 0, 'no usable link is left');
  const again = await submit(link, 'another long phrase for tests');
  eq(again.status, 400, 'the link works once');
  eq(await signIn(MANAGER, NEW), 303, 'the second attempt changed nothing');
  eq((await user()).session_version, before.session_version + 1, 'and did not end sessions again');

  // ---- a link belongs to the credentials he had -----------------------------------------------------------------------------------
  await forget();
  await asked(MANAGER);
  const stale = tokenFrom(outbox.at(-1));
  eq((await held())[0].credential_version, before.session_version + 1, 'the new link is tied to the version he has now');
  eq((await get('/reset-password?token=' + stale)).status, 200, 'it opens');
  await DB.prepare('UPDATE fushati_users SET session_version=session_version+1 WHERE id=?').bind(MANAGER_ID).run(); // «sign out everywhere», or a password change
  eq((await get('/reset-password?token=' + stale)).status, 400, 'after any change of his credentials the older link does not open');
  const before2 = await user();
  eq((await submit(stale, 'a fresh long phrase for tests')).status, 400, 'and cannot be spent');
  same(await user(), before2, 'nothing changed');
  await forget();

  // ---- expiry --------------------------------------------------------------------------------------------------------------------
  await asked(MANAGER);
  const quick = tokenFrom(outbox.at(-1));
  await DB.prepare('UPDATE fushati_password_resets SET expires_at=?').bind(Date.now() - 1000).run();
  eq((await get('/reset-password?token=' + quick)).status, 400, 'an expired link does not open');
  eq((await submit(quick, 'yet another long phrase here')).status, 400, 'an expired link cannot be spent');
  await forget();

  // ---- limits --------------------------------------------------------------------------------------------------------------------
  for (let i = 0; i < RESET_PER_EMAIL; i++) await asked(MANAGER);
  eq(outbox.length, RESET_PER_EMAIL, 'three requests in the hour are mailed');
  const limited = await asked(MANAGER);
  eq(outbox.length, RESET_PER_EMAIL, 'a fourth sends nothing');
  eq(limited.html, known.html, 'and looks the same');
  await forget();

  // ---- a school account with the same address is served first --------------------------------------------------------------------
  await DB.prepare('INSERT INTO fushati_users(id,email,full_name,role,password_hash,active,must_change_password,session_version,created_at,login_identifier,activated_at) VALUES(?,?,?,?,?,1,0,1,?,?,?)')
    .bind(ids.agent, 'deputy-a@example.com', 'Same Address', 'fushati_admin', 'x', new Date().toISOString(), '', new Date().toISOString()).run();
  await asked('deputy-a@example.com');
  eq(outbox.length, 1, 'one mail');
  ok(outbox[0].text.includes('لحسابك في'), 'it is the school account\'s mail');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM fushati_password_resets WHERE user_id=?').bind(ids.agent).first()).n, 0, 'the cafeteria user got no link');
  await DB.prepare('DELETE FROM khotwa_password_resets').run();
  await DB.prepare('DELETE FROM fushati_users WHERE id=?').bind(ids.agent).run();
  await forget();

  // ---- deleting the user takes his links with him ---------------------------------------------------------------------------------
  await DB.prepare('INSERT INTO fushati_users(id,email,full_name,role,password_hash,active,must_change_password,session_version,created_at,login_identifier,activated_at) VALUES(?,?,?,?,?,1,0,1,?,?,?)')
    .bind(ids.agent, 'to-delete@example.com', 'To Delete', 'fushati_admin', 'x', new Date().toISOString(), '', new Date().toISOString()).run();
  await asked('to-delete@example.com');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM fushati_password_resets WHERE user_id=?').bind(ids.agent).first()).n, 1, 'he has a link');
  await DB.prepare('DELETE FROM fushati_users WHERE id=?').bind(ids.agent).run();
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM fushati_password_resets WHERE user_id=?').bind(ids.agent).first()).n, 0, 'deleting him is not blocked, and his link went with him');
  await forget();

  // ---- a mail that cannot leave -----------------------------------------------------------------------------------------------------
  relay = {status: 502, body: {code: 'SMTP_AUTH_FAILED'}, throws: false};
  const refused = await asked(MANAGER);
  eq(refused.html, known.html, 'the mailbox refused the password: the very same page');
  eq((await held()).filter((r) => r.used_at === null).length, 0, 'the link that could not be delivered was withdrawn');
  const lines = await issues();
  eq(lines.length, 1, 'one line for the system administrator');
  eq(lines[0].message, 'Password reset e-mail was not sent: SMTP AUTH FAILED', 'naming the safe code');
  ok(!JSON.stringify(lines).includes(MANAGER) && !JSON.stringify(lines).includes('reset-password'), 'with no address and no link');
  relay = {status: 200, body: {}, throws: false};
  for (let i = 0; i < RESET_PER_EMAIL; i++) await asked(MANAGER);
  eq(outbox.length, RESET_PER_EMAIL, 'the failed try did not use up a try of the three: three more mails left');
} finally {
  globalThis.fetch = realFetch;
}
console.log(`cafeteria password reset: ${checks} checks passed`);
process.exit(0);
