// «Forgot password» for the system administrator (lib/password-reset.ts, migration 0062, docs/ACCOUNT-SECURITY.md), through the real gateway on a real database.
//
//   - the same page, the same words, whether or not the address is the administrator's (no account enumeration); the mail goes to his own address only
//   - the link holds a 256-bit token; the database keeps only its hash, tied to the credentials he had; 30 minutes; once; opening it changes nothing
//   - a weak or non-matching password is refused and the link stays usable; a good one is kept in khotwa_admin_credentials, ends every
//     administrator session (session_version + 1), lifts a sign-in lock, and the owner is told by e-mail
//   - any later change of his credentials (a console change, another reset) makes an older link worthless; asking again replaces the older link
//   - a school account with the same address is served first; the owner can switch the administrator's reset off (KHOTWA_ADMIN_EMAIL_RESET=off)
//   - a mail that cannot leave leaves the same one-line reason in Diagnostics and gives the allowance back
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';
import {createHarness, ORIGIN, PASSWORD} from './support/school-harness.mjs';
import {RESET_PER_EMAIL, adminResetEnabled} from '../lib/password-reset.ts';
import {adminCredentials} from '../lib/admin-credentials.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const same = (actual, expected, message) => { assert.deepStrictEqual(actual, expected, message); checks++; };

const harness = await createHarness();
const {gateway, env, DB} = harness;
const ADMIN = 'admin@example.com';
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
const nextIp = () => `203.0.113.${++source}`;
const post = (pathname, payload, {ip = nextIp(), origin = ORIGIN} = {}) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {
  method: 'POST', headers: {origin, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip}, body: new URLSearchParams(payload).toString()
}), env).then((r) => r.response);
const get = (pathname) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {headers: {'cf-connecting-ip': nextIp()}}), env).then((r) => r.response);
const asked = async (email) => { const r = await post('/forgot-password', {email, ui_lang: 'ar'}); return {status: r.status, html: await r.text()}; };
const tokenFrom = (mail) => (mail.text.match(/reset-password\?token=([a-f0-9]{64})/) || [])[1];
const submit = (token, password, confirm = password) => post('/reset-password', {token, password, confirm_password: confirm});
const signIn = async (email, password) => (await post('/login', {identifier: email, password})).status;
const stored = () => DB.prepare('SELECT credential_version,expires_at,used_at,token_hash FROM khotwa_admin_resets').all().then((r) => r.results);
const credentials = () => DB.prepare('SELECT email,password_hash,session_version FROM khotwa_admin_credentials WHERE id=1').first();
const forget = async () => { await DB.prepare('DELETE FROM khotwa_reset_limits').run(); outbox.length = 0; };
const issues = async () => (await DB.prepare("SELECT message, detail, occurrences FROM khotwa_app_issues WHERE route = '/forgot-password' ORDER BY message").all()).results;

try {
  // ---- the files ---------------------------------------------------------------------------------------------------------------
  const migration = fs.readFileSync('drizzle/0062_admin_password_resets.sql', 'utf8');
  ok(/CREATE TABLE IF NOT EXISTS `khotwa_admin_resets`/.test(migration) && !/DROP|ALTER|DELETE/i.test(migration.replace(/--[^\n]*/g, '')), 'migration 0062 only adds a table');
  ok(/token_hash/.test(migration) && !/\btoken\b\s+text/i.test(migration), 'the table keeps a hash, never a token');
  const gatewaySource = fs.readFileSync('lib/standalone-auth.ts', 'utf8');
  ok(gatewaySource.includes('resetTarget(env.DB,env,token'), 'the reset page asks whose link it is (a school account or the administrator)');
  ok(fs.readFileSync('lib/auth-pages.ts', 'utf8').includes('ومدير النظام،') && fs.readFileSync('lib/auth-pages.ts', 'utf8').includes('and system administrator accounts'), 'the forgot-password page says it serves the administrator, in both languages');
  ok(fs.readFileSync('lib/app-diagnostics.ts', 'utf8').includes("['khotwa_admin_resets']"), 'Server health names the table when the migration is missing');

  // ---- the off switch, read ----------------------------------------------------------------------------------------------------
  eq(adminResetEnabled({}), true, 'on unless the owner says otherwise');
  for (const value of ['off', 'OFF', ' 0 ', 'false', 'no', 'disabled']) eq(adminResetEnabled({KHOTWA_ADMIN_EMAIL_RESET: value}), false, `${JSON.stringify(value)} switches it off`);
  for (const value of ['', 'on', '1', 'yes']) eq(adminResetEnabled({KHOTWA_ADMIN_EMAIL_RESET: value}), true, `${JSON.stringify(value)} leaves it on`);

  // ---- a school account with the administrator's address is served first (before his credentials are ever saved) -----------------
  eq(await credentials(), null, 'at the start the administrator is only in the server settings');
  env.KHOTWA_ADMIN_EMAIL = 'deputy-a@example.com';
  await asked('deputy-a@example.com');
  eq(outbox.length, 1, 'one mail');
  ok(outbox[0].text.includes('لحسابك في'), 'it is the school account\'s mail');
  eq((await stored()).length, 0, 'no administrator link was made');
  eq((await DB.prepare("SELECT COUNT(*) AS n FROM khotwa_password_resets WHERE account_id='deputy-a'").first()).n, 1, 'the school account has its link');
  env.KHOTWA_ADMIN_EMAIL = ADMIN;
  await DB.prepare('DELETE FROM khotwa_password_resets').run();
  await forget();

  // ---- the same answer for everyone ---------------------------------------------------------------------------------------------
  const known = await asked(ADMIN);
  eq(outbox.length, 1, 'the administrator\'s address gets one mail');
  const unknown = await asked('nobody-here@example.com');
  eq(outbox.length, 1, 'an unknown address gets none');
  eq(known.status, 200, 'a normal page');
  eq(unknown.html, known.html, 'the very same page whether or not it is the administrator (no account enumeration)');
  ok(!known.html.includes(ADMIN), 'the page never repeats the address');
  eq(outbox[0].to, ADMIN, 'the mail goes to the administrator\'s own address only');
  ok(outbox[0].subject.includes('مدير النظام') && outbox[0].text.includes('30 دقيقة'), 'it says whose password and the 30-minute limit');
  const link = tokenFrom(outbox[0]);
  ok(/^[a-f0-9]{64}$/.test(link), 'the link holds a 256-bit token');
  ok(outbox[0].html.includes(`${ORIGIN}/reset-password?token=${link}`), 'the button opens the reset page on the public origin');
  let rows = await stored();
  eq(rows.length, 1, 'one link is held');
  ok(rows[0].token_hash !== link && /^[a-f0-9]{64}$/.test(rows[0].token_hash), 'the database keeps a hash, not the token');
  eq(rows[0].credential_version, 1, 'tied to the credentials he has now');
  ok(rows[0].expires_at > Date.now() + 29 * 60_000 && rows[0].expires_at <= Date.now() + 31 * 60_000, 'it lasts 30 minutes');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_password_resets').first()).n, 0, 'nothing was put in the school accounts\' table');

  // the address is matched in any letter case, like every sign-in address
  const shouted = await asked('  ADMIN@Example.COM ');
  eq(shouted.html, known.html, 'the same page again');
  eq(outbox.length, 2, 'the address is read in any letter case and the older link is replaced');
  eq((await stored()).length, 1, 'still one link');
  eq((await get('/reset-password?token=' + link)).status, 400, 'the older link no longer works');
  const second = tokenFrom(outbox[1]);

  // ---- opening the link changes nothing -----------------------------------------------------------------------------------------
  const opened = await get('/reset-password?token=' + second);
  const openedHtml = await opened.text();
  eq(opened.status, 200, 'the link opens the form');
  ok(openedHtml.includes('مدير النظام') && openedHtml.includes('name="password"'), 'it greets the system administrator and asks for the new password');
  eq((await stored())[0].used_at, null, 'opening the link did not spend it');
  const english = await (await get('/reset-password?lang=en&token=' + second)).text();
  ok(english.includes('System administrator'), 'English page too');
  eq((await get('/reset-password?token=' + 'a'.repeat(64))).status, 400, 'a forged token is refused');

  // ---- a refused password keeps the link usable ---------------------------------------------------------------------------------
  const before = {...(await adminCredentials({DB, KHOTWA_ADMIN_EMAIL: ADMIN, KHOTWA_ADMIN_PASSWORD_HASH: env.KHOTWA_ADMIN_PASSWORD_HASH}))};
  for (const [password, confirm, why] of [['short', 'short', 'too short'], ['Password12345', 'Password12345', 'common'], ['blue river quietly crosses', 'another river quietly crosses', 'not matching']]) {
    const r = await submit(second, password, confirm);
    eq(r.status, 400, `${why}: refused`);
    ok((await r.text()).includes(`value="${second}"`), `${why}: the form comes back with the same link`);
  }
  eq(await credentials(), null, 'refused attempts changed nothing');
  eq((await stored())[0].used_at, null, 'and did not spend the link');

  // ---- a good password -----------------------------------------------------------------------------------------------------------
  const oldSession = harness.sessions.admin.default;
  eq((await harness.gate(oldSession, '/api/admin')).allowed, true, 'before the reset the administrator\'s session works');
  await DB.prepare('INSERT INTO khotwa_login_limits(id,attempts,blocked_until,updated_at) VALUES(?,?,?,?)').bind('login:' + ADMIN, 5, Date.now() + 600_000, Date.now()).run();
  eq(await signIn(ADMIN, PASSWORD), 401, 'the administrator is locked after failures, even with the right password');
  const NEW = 'blue river quietly crosses';
  const done = await submit(second, NEW);
  const doneHtml = await done.text();
  eq(done.status, 200, 'a good password is accepted');
  ok(doneHtml.includes('تم تغيير كلمة المرور') && doneHtml.includes('href="/login"'), 'the page confirms and links to sign-in');
  const saved = await credentials();
  eq(saved.email, ADMIN, 'the address is unchanged');
  eq(saved.session_version, before.version + 1, 'every administrator session ended');
  ok(saved.password_hash.startsWith('pbkdf2-sha256$') && saved.password_hash !== before.passwordHash, 'the new hash (PBKDF2-SHA-256) is kept in the database');
  eq((await adminCredentials({DB, KHOTWA_ADMIN_EMAIL: ADMIN, KHOTWA_ADMIN_PASSWORD_HASH: before.passwordHash})).fromDatabase, true, 'the sign-in reads it before the server settings');
  eq((await harness.gate(oldSession, '/api/admin')).allowed, false, 'the old session is refused');
  eq((await DB.prepare("SELECT COUNT(*) AS n FROM khotwa_login_limits WHERE id=?").bind('login:' + ADMIN).first()).n, 0, 'the sign-in lock was lifted');
  eq(await signIn(ADMIN, PASSWORD), 401, 'the old password no longer works');
  eq(await signIn(ADMIN, NEW), 303, 'the new password signs in');
  const notice = outbox.at(-1);
  ok(notice.to === ADMIN && notice.subject.includes('تم تغيير كلمة مرور مدير النظام'), 'the administrator is told by e-mail');
  ok(!notice.text.includes(NEW) && !notice.html.includes(NEW) && !/reset-password/.test(notice.text), 'the notice holds neither the password nor a link');
  eq((await stored()).filter((r) => r.used_at === null).length, 0, 'no usable link is left');
  const again = await submit(second, 'another long phrase for tests');
  eq(again.status, 400, 'the link works once');
  eq(await signIn(ADMIN, NEW), 303, 'the second attempt changed nothing');
  eq((await credentials()).session_version, before.version + 1, 'and did not end sessions again');

  // ---- a link belongs to the credentials he had -----------------------------------------------------------------------------------
  await forget();
  await asked(ADMIN);
  const stale = tokenFrom(outbox.at(-1));
  eq((await stored())[0].credential_version, before.version + 1, 'the new link is tied to the version he has now');
  eq((await get('/reset-password?token=' + stale)).status, 200, 'it opens');
  await DB.prepare('UPDATE khotwa_admin_credentials SET session_version=session_version+1 WHERE id=1').run(); // a change in the console
  eq((await get('/reset-password?token=' + stale)).status, 400, 'after any change of his credentials the older link does not open');
  const before2 = await credentials();
  eq((await submit(stale, 'a fresh long phrase for tests')).status, 400, 'and cannot be spent');
  same(await credentials(), before2, 'nothing changed');
  await forget();

  // ---- expiry ----------------------------------------------------------------------------------------------------------------------
  await asked(ADMIN);
  const quick = tokenFrom(outbox.at(-1));
  await DB.prepare('UPDATE khotwa_admin_resets SET expires_at=?').bind(Date.now() - 1000).run();
  eq((await get('/reset-password?token=' + quick)).status, 400, 'an expired link does not open');
  eq((await submit(quick, 'yet another long phrase here')).status, 400, 'an expired link cannot be spent');
  await forget();

  // ---- limits (the same ones as every account) ---------------------------------------------------------------------------------------
  for (let i = 0; i < RESET_PER_EMAIL; i++) await asked(ADMIN);
  const mails = outbox.length;
  eq(mails, RESET_PER_EMAIL, 'three requests in the hour are mailed');
  const limited = await asked(ADMIN);
  eq(outbox.length, mails, 'a fourth sends nothing');
  eq(limited.html, known.html, 'and looks the same');
  await forget();

  // ---- the owner's off switch ---------------------------------------------------------------------------------------------------------
  await asked(ADMIN);
  const open = tokenFrom(outbox.at(-1));
  env.KHOTWA_ADMIN_EMAIL_RESET = 'off';
  eq((await get('/reset-password?token=' + open)).status, 400, 'switched off: a link made before does not open');
  eq((await submit(open, 'switched off long phrase here')).status, 400, 'nor can it be spent');
  await forget();
  const off = await asked(ADMIN);
  eq(outbox.length, 0, 'switched off: no mail');
  eq(off.html, known.html, 'and the page looks the same');
  const deputy = await asked('deputy-a@example.com');
  eq(outbox.length, 1, 'the school accounts are not affected');
  eq(deputy.html, known.html, 'with the same page');
  delete env.KHOTWA_ADMIN_EMAIL_RESET;
  await DB.prepare('DELETE FROM khotwa_password_resets').run();
  await forget();

  // ---- a mail that cannot leave ---------------------------------------------------------------------------------------------------------
  relay = {status: 502, body: {code: 'SMTP_AUTH_FAILED'}, throws: false};
  const refused = await asked(ADMIN);
  eq(refused.html, known.html, 'the mailbox refused the password: the very same page');
  eq((await stored()).length, 0, 'the link that could not be delivered was withdrawn');
  const lines = await issues();
  eq(lines.length, 1, 'one line for the system administrator');
  eq(lines[0].message, 'Password reset e-mail was not sent: SMTP AUTH FAILED', 'naming the safe code');
  ok(!JSON.stringify(lines).includes(ADMIN) && !JSON.stringify(lines).includes('reset-password'), 'with no address and no link');
  relay = {status: 200, body: {}, throws: false};
  for (let i = 0; i < RESET_PER_EMAIL; i++) await asked(ADMIN);
  eq(outbox.length, RESET_PER_EMAIL, 'the failed try did not use up a try of the three: three more mails left');
} finally {
  globalThis.fetch = realFetch;
}
console.log(`admin password reset: ${checks} checks passed`);
process.exit(0);
