// Sign-in, forgot password, reset password and the shared password rule, through the real gateway on a real database.
//
//   - the sign-in page has show/hide, a caps-lock hint and a forgot-password link, and its one script is named by hash in the CSP
//   - the answer to «forgot password» is the same page whether or not the address is registered (no account enumeration)
//   - the mailed link holds a 256-bit token, the database keeps only its hash, it lasts 30 minutes and works once
//   - opening the link changes nothing; a weak or non-matching password is refused and the link stays usable
//   - a good password changes the account, ends its sessions, lifts a sign-in lock, cancels a pending e-mail change and tells the owner
//   - asking again replaces the older link; requests are limited per e-mail and per network source; unusable accounts get no mail
//   - a cross-site POST is refused; the first-password page applies the same rule
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import crypto from 'node:crypto';
import {createHarness, ORIGIN, PASSWORD} from './support/school-harness.mjs';
import {PASSWORD_SCRIPT, PASSWORD_SCRIPT_CSP_HASH, authHeaders} from '../lib/auth-pages.ts';
import {checkPassword, PASSWORD_MAX, PASSWORD_MIN} from '../lib/password-policy.ts';
import {RESET_LIFETIME_MS, RESET_PER_EMAIL, RESET_PER_SOURCE} from '../lib/password-reset.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });

// ---- the policy on its own ---------------------------------------------------------------------------------------------------
const bad = (password, problem, context) => { const c = checkPassword(password, context); ok(!c.ok && c.problems.includes(problem), `${JSON.stringify(password)} refused as ${problem} (got ${c.problems})`); eq(c.score, 0, 'a refused password scores 0'); };
const good = (password, context) => { const c = checkPassword(password, context); ok(c.ok, `${JSON.stringify(password)} accepted (got ${c.problems})`); return c; };
bad('short', 'short');
bad('x'.repeat(PASSWORD_MAX + 1), 'long');
bad('aaaaaaaaaaaaaa', 'repeated');
bad('abababababababab', 'repeated');
bad('123456789012', 'sequence');
bad('١٢٣٤٥٦٧٨٩٠١٢', 'sequence');
bad('qwertyuiopas', 'sequence');
bad('abcdefghijkl', 'sequence');
bad('Password12345', 'common');
bad('PASSWORD-2026-!!', 'common');
bad('passwordpassword', 'common');
bad('Khotwa@123456', 'common');
bad('كلمةالمرور١٢٣٤٥', 'common');
bad('ahmed.ali2025!!ahmed', 'personal', {email: 'ahmed.ali@school.sa', name: 'Ahmed Ali'});
good('blue river quietly crosses', {email: 'ahmed@school.sa'});
bad('المدرسة الجميلة تفتح صباحا', 'characters'); // since H-11 the alphabet is English only (scripts/test-password-alphabet.mjs)
good('my-dog-eats-green-apples!');
good('correct horse battery staple', {email: 'someone@school.sa', name: 'Some One'});
// no composition rules: a long plain phrase is as good as one full of symbols, and the person's own surname inside a long phrase is fine
ok(good('only lowercase words here').ok, 'no capital or symbol is demanded');
ok(good('Khadija walks to the old market daily', {name: 'Khadija Noor'}).ok, 'a detail inside a long phrase is allowed');
eq(checkPassword('twelve chars').ok, true, `exactly ${PASSWORD_MIN} characters is enough`);
ok(checkPassword('blue river quietly crosses').score >= 3 && checkPassword('correct horse battery staple').score === 4, 'longer scores higher');
ok(checkPassword('😀'.repeat(6) + 'abcdwxyz').problems.every((p) => p !== 'short'), 'characters are counted as characters, not bytes');

// ---- the sign-in page and its script ----------------------------------------------------------------------------------
const hashOf = 'sha256-' + crypto.createHash('sha256').update(PASSWORD_SCRIPT).digest('base64');
eq(PASSWORD_SCRIPT_CSP_HASH, hashOf, 'the CSP hash names exactly the script that is sent (edit the script, update the hash)');
ok(authHeaders['Content-Security-Policy'].includes(`script-src '${hashOf}'`), 'the CSP allows that one script by hash');
ok(!/script-src[^;]*unsafe-inline/.test(authHeaders['Content-Security-Policy']), 'inline scripts in general stay blocked');
ok(!PASSWORD_SCRIPT.includes('eval(') && !PASSWORD_SCRIPT.includes('innerHTML'), 'the script writes text only');

// ---- the account page and its route (static: what the screen offers and what the server enforces) --------------------------
import fs from 'node:fs';
const read = (file) => fs.readFileSync(file, 'utf8');
const page = read('app/account/page.tsx'), route = read('app/api/account/profile/route.ts'), field = read('app/ui/password-field.tsx');
ok(page.includes('PasswordField') && page.includes('strength') && page.includes('checkPassword'), 'the account page uses the shared password box and rule');
ok(page.includes("send('signout-all'") && page.includes('الخروج من كل الأجهزة'), 'the account page can end every session');
ok(page.includes('recentSignIns') && page.includes('href="/forgot-password"'), 'recent sign-ins and a way to recover a forgotten password');
ok(/تأكيد كلمة المرور الجديدة/.test(page) && /canSavePassword/.test(page), 'a typed confirmation gates the save button');
ok(field.includes("type={shown ? 'text' : 'password'}") && field.includes('CapsLock') && field.includes('aria-pressed'), 'show/hide and the caps-lock hint, announced to screen readers');
ok(!/onPaste|preventDefault\(\)[^;]*paste/i.test(field), 'pasting is never blocked (password managers work)');
ok(route.includes('checkPassword(body.newPassword') && route.includes('spendAllowance(') && route.includes('passwordChangedMail'), 'the route applies the rule, limits attempts and tells the owner');
ok(route.includes("op==='signout-all'") && route.includes('session_version=session_version+1'), 'the route can end every session');
ok(/DELETE FROM khotwa_account_email_changes WHERE account_id=\?/.test(route), 'a password change cancels a pending e-mail change');
ok(route.includes("if(!await verifyPassword(body.currentPassword,row.password_hash))"), 'the current password is still required');
const policy = read('lib/password-policy.ts'), authPages = read('lib/auth-pages.ts'), gatewaySource = read('lib/standalone-auth.ts');
ok(/PASSWORD_MIN = 12/.test(policy) && /PASSWORD_MAX = 128/.test(policy), 'the length rule is 12 to 128');
ok(!/(uppercase|[A-Z]\]\{|\[A-Z\]|requireSymbol|special character)/.test(policy), 'no capital/symbol composition rule (NIST 800-63B)');
ok(gatewaySource.includes("path==='/forgot-password'") && gatewaySource.includes("path==='/reset-password'"), 'the gateway serves both pages before sign-in');
ok(gatewaySource.indexOf("path==='/forgot-password'") < gatewaySource.indexOf('adminCredentials(env)'), 'and before any credential is required');
ok(authPages.includes('autocomplete="${o.autocomplete}"') && authPages.includes('autocapitalize="none"'), 'the sign-in pages help password managers');

const harness = await createHarness();
const {gateway, env, DB} = harness;
Object.assign(env, {
  KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', KHOTWA_SMTP_USER: 'noreply@example.com', KHOTWA_SMTP_PASSWORD: 'smtp-secret-for-test',
  KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: 'r'.repeat(40)
});
const outbox = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === 'http://127.0.0.1/internal/mail') { outbox.push(JSON.parse(init.body)); return new Response('{}', {status: 200}); }
  return realFetch(url, init);
};
let source = 0;
const nextIp = () => `198.51.100.${++source}`;
const post = (pathname, payload, {ip = nextIp(), origin = ORIGIN, headers = {}} = {}) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {
  method: 'POST', headers: {origin, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip, ...headers}, body: new URLSearchParams(payload).toString()
}), env).then((r) => r.response);
const get = (pathname) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + pathname, {headers: {'cf-connecting-ip': nextIp()}}), env).then((r) => r.response);
const tokenFrom = (mail) => (mail.text.match(/reset-password\?token=([a-f0-9]{64})/) || [])[1];
const account = (id) => DB.prepare('SELECT password_hash,session_version,password_set_at FROM khotwa_accounts WHERE id=?').bind(id).first();
const signIn = async (email, password) => (await post('/login', {identifier: email, password})).status;

try {
  const login = await get('/login');
  const loginHtml = await login.text();
  eq(login.status, 200, 'sign-in page opens');
  ok(loginHtml.includes('data-toggle') && loginHtml.includes('data-caps') && loginHtml.includes('href="/forgot-password"'), 'show/hide, caps-lock hint and the forgot-password link are on the sign-in page');
  ok(loginHtml.includes(`<script>${PASSWORD_SCRIPT}</script>`), 'the page carries the hashed script unchanged');
  ok(/autocomplete="current-password"/.test(loginHtml), 'the sign-in password is offered to password managers');
  ok(!/\son[a-z]+=/.test(loginHtml), 'no inline event handlers (the CSP would block them)');
  eq(login.headers.get('content-security-policy'), authHeaders['Content-Security-Policy'], 'served with the shared CSP');
  const english = await (await get('/login?lang=en')).text();
  ok(english.includes('Forgot your password?') && english.includes('data-show="Show"'), 'English sign-in page too');

  // ---- forgot password: the same answer for everyone ---------------------------------------------------------------------
  const page = await get('/forgot-password');
  eq(page.status, 200, 'forgot-password page opens');
  const asked = async (email) => { const r = await post('/forgot-password', {email, ui_lang: 'ar'}); return {status: r.status, html: await r.text()}; };
  const known = await asked('deputy-a@example.com');
  const mailsAfterKnown = outbox.length;
  eq(mailsAfterKnown, 1, 'a registered address gets one mail');
  const unknown = await asked('nobody-here@example.com');
  const malformed = await asked('not an email');
  const empty = await asked('');
  eq(outbox.length, 1, 'an unknown or malformed address gets no mail');
  eq(known.status, 200, 'the answer is a normal page');
  eq(unknown.html, known.html, 'unknown address: the very same page (no account enumeration)');
  eq(malformed.html, known.html, 'malformed address: the very same page');
  eq(empty.html, known.html, 'empty address: the very same page');
  ok(known.html.includes('إن كان هذا البريد مسجلًا'), 'the page says «if registered»');
  ok(!known.html.includes('deputy-a@example.com'), 'the page never repeats the address');
  eq(outbox[0].to, 'deputy-a@example.com', 'the mail goes to the account address only');
  const link = tokenFrom(outbox[0]);
  ok(/^[a-f0-9]{64}$/.test(link), 'the link holds a 256-bit token');
  ok(outbox[0].html.includes(`${ORIGIN}/reset-password?token=${link}`), 'the button opens the reset page on the public origin');
  ok(outbox[0].html.includes('30 دقيقة'), 'the mail states the 30-minute limit');

  const stored = await DB.prepare('SELECT token_hash,expires_at,used_at FROM khotwa_password_resets WHERE account_id=?').bind('deputy-a').all();
  eq(stored.results.length, 1, 'one link is held per account');
  const row = stored.results[0];
  eq(row.token_hash, crypto.createHash('sha256').update(link).digest('hex'), 'only the SHA-256 of the token is stored');
  ok(row.token_hash !== link, 'the token itself is not stored');
  ok(Math.abs(row.expires_at - (Date.now() + RESET_LIFETIME_MS)) < 60_000, 'it expires in 30 minutes');

  // opening the link changes nothing
  const before = await account('deputy-a');
  for (let i = 0; i < 2; i++) {
    const opened = await get('/reset-password?token=' + link);
    const html = await opened.text();
    eq(opened.status, 200, 'the link opens');
    ok(html.includes('name="password"') && html.includes('autocomplete="new-password"') && html.includes('data-meter'), 'the form has the new-password box and the length bar');
  }
  eq((await DB.prepare('SELECT used_at FROM khotwa_password_resets WHERE account_id=?').bind('deputy-a').first()).used_at, null, 'opening the link did not spend it');
  assert.deepEqual(await account('deputy-a'), before); checks++;

  const forged = await get('/reset-password?token=' + 'a'.repeat(64));
  eq(forged.status, 400, 'an unknown token is refused');
  eq((await get('/reset-password?token=zzz')).status, 400, 'a malformed token is refused');
  eq((await get('/reset-password')).status, 400, 'no token is refused');

  // ---- a refused password keeps the link usable --------------------------------------------------------------------------
  const submit = (password, confirm = password, token = link) => post('/reset-password', {token, password, confirm_password: confirm});
  for (const [password, confirm, why] of [['short', 'short', 'too short'], ['Password12345', 'Password12345', 'common'], ['deputya2025deputya', 'deputya2025deputya', 'built from the e-mail'], ['blue river quietly crosses', 'another river quietly crosses', 'not matching'], ['كلمة مرور طويلة وقوية جدا', 'كلمة مرور طويلة وقوية جدا', 'Arabic letters'], ['اسکول کی لمبی پاس ورڈ ہے', 'اسکول کی لمبی پاس ورڈ ہے', 'Urdu letters']]) {
    const r = await submit(password, confirm);
    const html = await r.text();
    eq(r.status, 400, `${why}: refused`);
    ok(html.includes('class="error"') && html.includes('name="password"'), `${why}: the form is shown again with the reason`);
    ok(html.includes(`value="${link}"`), `${why}: the same link is kept in the form`);
  }
  assert.deepEqual(await account('deputy-a'), before); checks++;
  eq((await DB.prepare('SELECT used_at FROM khotwa_password_resets WHERE account_id=?').bind('deputy-a').first()).used_at, null, 'refused attempts did not spend the link');

  // ---- a good password ---------------------------------------------------------------------------------------------------
  const oldSession = harness.sessions.deputy.a;
  eq((await harness.gate(oldSession, '/api/data')).allowed, true, 'before the reset the session works');
  await DB.prepare('INSERT INTO khotwa_account_email_changes(token_hash,account_id,new_email,expires_at,created_at) VALUES(?,?,?,?,?)').bind('f'.repeat(64), 'deputy-a', 'attacker@example.com', Date.now() + 60_000, new Date().toISOString()).run();
  await DB.prepare('INSERT INTO khotwa_login_limits(id,attempts,blocked_until,updated_at) VALUES(?,?,?,?)').bind('login:deputy-a@example.com', 5, Date.now() + 600_000, Date.now()).run();
  eq(await signIn('deputy-a@example.com', PASSWORD), 401, 'the account is locked after failures, even with the right password');

  const NEW = 'blue river quietly crosses';
  const done = await submit(NEW);
  const doneHtml = await done.text();
  eq(done.status, 200, 'a good password is accepted');
  ok(doneHtml.includes('تم تغيير كلمة المرور') && doneHtml.includes('href="/login"'), 'the page confirms and links to sign-in');
  const after = await account('deputy-a');
  ok(after.password_hash !== before.password_hash && after.password_hash.startsWith('pbkdf2-sha256$'), 'the stored hash changed (PBKDF2-SHA-256)');
  eq(after.session_version, before.session_version + 1, 'every open session of the account ended');
  eq((await harness.gate(oldSession, '/api/data')).allowed, false, 'the old session is refused');
  eq((await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_account_email_changes WHERE account_id=?').bind('deputy-a').first()).n, 0, 'a pending e-mail change was cancelled');
  eq((await DB.prepare("SELECT COUNT(*) AS n FROM khotwa_login_limits WHERE id='login:deputy-a@example.com'").first()).n, 0, 'the sign-in lock was lifted');
  eq(await signIn('deputy-a@example.com', PASSWORD), 401, 'the old password no longer works');
  eq(await signIn('deputy-a@example.com', NEW), 303, 'the new password signs in');
  const notice = outbox.at(-1);
  ok(notice.to === 'deputy-a@example.com' && notice.subject.includes('تم تغيير كلمة المرور'), 'the owner is told by e-mail');
  ok(!notice.text.includes(NEW) && !notice.html.includes(NEW), 'the notice never holds the password');

  // single use
  const again = await submit('another long phrase for tests');
  eq(again.status, 400, 'the link works once');
  ok((await again.text()).includes('/forgot-password'), 'a spent link offers to ask for a new one');
  eq(await signIn('deputy-a@example.com', NEW), 303, 'the second attempt changed nothing');

  // ---- expiry and replacement --------------------------------------------------------------------------------------------
  await asked('deputy-a@example.com');
  const first = tokenFrom(outbox.at(-1));
  await asked('deputy-a@example.com');
  const second = tokenFrom(outbox.at(-1));
  ok(first && second && first !== second, 'asking again mails a fresh link');
  eq((await get('/reset-password?token=' + first)).status, 400, 'the older link no longer works');
  eq((await get('/reset-password?token=' + second)).status, 200, 'the newest link works');
  await DB.prepare('UPDATE khotwa_password_resets SET expires_at=? WHERE account_id=?').bind(Date.now() - 1000, 'deputy-a').run();
  eq((await get('/reset-password?token=' + second)).status, 400, 'an expired link does not open');
  eq((await submit('yet another long phrase here', undefined, second)).status, 400, 'an expired link cannot be spent');

  // ---- limits ------------------------------------------------------------------------------------------------------------
  // deputy-a has now asked three times in the hour (RESET_PER_EMAIL): the next request sends nothing and looks the same
  const mailsBefore = outbox.length;
  const limited = await asked('deputy-a@example.com');
  eq(outbox.length, mailsBefore, 'a fourth request in the hour sends no mail');
  eq(limited.html, known.html, 'and the page is still the same');
  ok(RESET_PER_EMAIL === 3, 'three requests an hour per e-mail');
  const sameIp = '203.0.113.9';
  let sent = 0;
  for (let i = 0; i < RESET_PER_SOURCE + 3; i++) {
    const was = outbox.length;
    await post('/forgot-password', {email: i === 0 ? 'manager-a@example.com' : `unknown-${i}@example.com`}, {ip: sameIp});
    sent += outbox.length - was;
  }
  eq(sent, 1, 'one mail from the first request; the rest of that source were unknown addresses');
  const blockedSource = outbox.length;
  await post('/forgot-password', {email: 'manager-b@example.com'}, {ip: sameIp});
  eq(outbox.length, blockedSource, `a source past ${RESET_PER_SOURCE} requests an hour gets no more mail`);

  // ---- accounts that must not get a link -----------------------------------------------------------------------------------
  const mailsNow = outbox.length;
  await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES('pending-1','default','pending@example.com','Pending Person','deputy','x',1,1,?,NULL)").bind(new Date().toISOString()).run();
  await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES('off-1','default','off@example.com','Off Person','deputy','x',0,1,?,?)").bind(new Date().toISOString(), new Date().toISOString()).run();
  await asked('pending@example.com');
  await asked('off@example.com');
  await asked('ADMIN@EXAMPLE.COM');
  eq(outbox.length, mailsNow, 'not yet activated, deactivated, and the system administrator (whose password lives in the server settings) get no link');
  await asked('  Manager-B@Example.com ');
  eq(outbox.length, mailsNow + 1, 'the address is matched without regard to case or surrounding blanks');

  // ---- origin and method -------------------------------------------------------------------------------------------------
  eq((await post('/forgot-password', {email: 'deputy-b@example.com'}, {origin: 'https://evil.example'})).status, 403, 'a cross-site forgot-password POST is refused');
  eq((await post('/reset-password', {token: 'a'.repeat(64), password: NEW, confirm_password: NEW}, {origin: 'https://evil.example'})).status, 403, 'a cross-site reset POST is refused');
  eq((await gateway.handleKhotwaAuthentication(new Request(ORIGIN + '/reset-password', {method: 'PUT'}), env)).response.status, 405, 'other methods are refused');

  // ---- the first-password page uses the same rule ------------------------------------------------------------------------
  const inviteToken = crypto.randomBytes(32).toString('hex');
  await DB.prepare('INSERT INTO khotwa_deputy_invites(id,account_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(), 'pending-1', crypto.createHash('sha256').update(inviteToken).digest('hex'), Date.now() + 3_600_000, new Date().toISOString()).run();
  const activation = await (await get('/activate?token=' + inviteToken)).text();
  ok(activation.includes('data-meter') && activation.includes('data-same') && activation.includes('data-toggle'), 'the first-password page has the show/hide box, the length bar and the match line');
  const weak = await post('/activate', {token: inviteToken, password: 'Password12345', confirm_password: 'Password12345'});
  const weakHtml = await weak.text();
  eq(weak.status, 400, 'a common password is refused at activation');
  ok(weakHtml.includes('name="password"') && weakHtml.includes(`value="${inviteToken}"`), 'the form comes back with the same link');
  const mismatch = await post('/activate', {token: inviteToken, password: 'blue river quietly crosses', confirm_password: 'blue river quietly crossed'});
  eq(mismatch.status, 400, 'a mismatch is refused at activation');
  const activated = await post('/activate', {token: inviteToken, password: 'blue river quietly crosses', confirm_password: 'blue river quietly crosses'});
  eq(activated.status, 200, 'a good first password activates the account');
  eq(await signIn('pending@example.com', 'blue river quietly crosses'), 303, 'and signs in');
  // ---- the account page's route -------------------------------------------------------------------------------------------
  const serve = (cookie, method, body) => harness.serve(cookie, '/api/account/profile', {method, body});
  const jsonOf = async (response) => ({status: response.status, body: await response.json()});
  await DB.prepare('UPDATE khotwa_accounts SET first_login_at=? WHERE id IN (?,?)').bind(new Date().toISOString(), 'deputy-b', 'deputy-default').run();
  const me = await jsonOf(await serve(harness.sessions.deputy.b, 'GET'));
  eq(me.status, 200, 'the agent reads their own account');
  ok(me.body.email === 'deputy-b@example.com' && me.body.schoolName === 'School MARKBBBB' && me.body.roleLabel === 'وكيل شؤون الطلاب', 'name, school and role are shown');
  ok(Array.isArray(me.body.recentSignIns) && me.body.recentSignIns.length >= 1 && me.body.recentSignIns[0].channel === 'web', 'the latest sign-ins are listed (time and website/app only)');
  ok(!JSON.stringify(me.body).includes('password_hash') && !JSON.stringify(me.body).includes('pbkdf2'), 'no hash leaves the server');
  eq(me.body.pendingEmail, '', 'no pending e-mail change');
  eq((await serve(harness.sessions.manager.b, 'GET')).status, 200, 'the school manager reads their own account too («حسابي» serves every school staff role)');
  eq((await serve(harness.sessions.parent.b, 'GET')).status, 403, 'a parent does not use this page');
  eq((await serve('', 'GET')).status, 401, 'nobody signed out reaches it');

  const change = async (newPassword, extra = {}) => jsonOf(await serve(harness.sessions.deputy.b, 'POST', {op: 'password', currentPassword: PASSWORD, newPassword, ...extra}));
  eq((await jsonOf(await serve(harness.sessions.deputy.b, 'POST', {op: 'password', currentPassword: 'wrong password entirely', newPassword: 'sunny harbour wakes slowly'}))).status, 403, 'a wrong current password is refused');
  const weakChange = await change('Password12345');
  ok(weakChange.status === 400 && weakChange.body.error.includes('شائعة'), 'a common password is refused with the reason');
  eq((await change('short')).status, 400, 'a short password is refused');
  const arabicChange = await change('كلمة مرور طويلة وقوية جدا');
  ok(arabicChange.status === 400 && arabicChange.body.error.includes('الحروف الإنجليزية'), 'a password in Arabic letters is refused with the reason');
  eq((await change('١٢٣٤٥٦٧٨٩٠١٢٣٤٥')).status, 400, 'Arabic-Indic digits are refused too');
  eq((await change('deputyb2025deputyb')).status, 400, 'a password built from the e-mail is refused');
  eq((await change('sunny harbour wakes slowly', {confirmPassword: 'sunny harbour wakes slowl'})).body.error, 'كلمتا المرور غير متطابقتين', 'a mismatch is refused');
  eq((await change(PASSWORD)).body.error, 'اختر كلمة مرور جديدة مختلفة', 'the same password is refused');
  const beforeB = await account('deputy-b');
  assert.deepEqual(await account('deputy-b'), beforeB); checks++;
  const noticesBefore = outbox.length;
  const changed = await change('sunny harbour wakes slowly', {confirmPassword: 'sunny harbour wakes slowly'});
  ok(changed.status === 200 && changed.body.relogin === true, 'a good password is saved and the person is signed out');
  const afterB = await account('deputy-b');
  ok(afterB.password_hash !== beforeB.password_hash && afterB.session_version === beforeB.session_version + 1, 'new hash, old sessions ended');
  eq((await harness.gate(harness.sessions.deputy.b, '/api/data')).allowed, false, 'the session that changed it is ended too');
  eq(outbox.length, noticesBefore + 1, 'one e-mail tells the owner');
  ok(outbox.at(-1).to === 'deputy-b@example.com' && outbox.at(-1).subject.includes('تم تغيير كلمة المرور'), 'to the account address');
  const fresh = await harness.login('/login', {email: 'deputy-b@example.com', password: 'sunny harbour wakes slowly'});
  const ended = await jsonOf(await serve(fresh, 'POST', {op: 'signout-all'}));
  ok(ended.status === 200 && ended.body.relogin === true, 'ending every session needs no password');
  eq((await harness.gate(fresh, '/api/data')).allowed, false, 'and ends the session that asked');
  eq((await jsonOf(await serve(harness.sessions.parent.b, 'POST', {op: 'signout-all'}))).status, 403, 'a parent cannot use it');

  // wrong-password guessing on the change forms is limited
  let last = 0;
  for (let i = 0; i < 11; i++) last = (await serve(harness.sessions.deputy.default, 'POST', {op: 'password', currentPassword: 'guess number ' + i + ' of many', newPassword: 'another long phrase here'})).status;
  eq(last, 429, 'the eleventh try in a quarter of an hour is stopped');
  eq((await serve(harness.sessions.deputy.default, 'POST', {op: 'password', currentPassword: PASSWORD, newPassword: 'another long phrase here'})).status, 429, 'even with the right password while stopped');

  console.log(`account security: ${checks} checks passed`);
} finally {
  globalThis.fetch = realFetch;
  await harness.close();
}
