// Khutwa is for registered schools only: accounts are made and looked after by the people who run them. Through the real gateway on a real SQLite
// database with every migration applied, plus the routes and screens that use it (read as source: they need the platform to run).
//
//   A  the sign-in lock (five wrong passwords lock a name or number for a quarter of an hour) can be lifted: lib/login-lock.ts names the lock the
//      way the sign-in does for an e-mail, a parent's mobile and a cafeteria agent's mobile or national ID; the system administrator lifts any of
//      them, the Student Affairs Agent a parent or an absence officer of the own school; a new invitation link or temporary password lifts it too
//   B  a parent's number linked to several schools is reset by the system administrator only; the agent is told to ask the administrator
//   C  a parent on a temporary password reaches only the password change: pages go to /parent/password, APIs answer 403 password_change_required,
//      the app is told mustChangePassword and opens its password screen; changing the password clears it
//   D  the activation page names the absence officer as such
//   E  the terms and the privacy policy say there is no public sign-up, include cafeteria accounts and give the real session lengths
//   G  the mobile app notes say how to publish to registered schools only
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {assertions} from './support/checks.mjs';
import {hashPassword} from '../lib/account-security.ts';
import {handleKhotwaAuthentication as gateway} from '../lib/standalone-auth.ts';
import {issueDeputyInvite} from '../lib/deputy-invites.ts';
import {cafeteriaLockKeys, liftLoginLock, loginLockKey, loginLockedUntil, parentLockKeys, staffLockKeys} from '../lib/login-lock.ts';
import {PARENT_PASSWORD_PAGE, PASSWORD_CHANGE_REQUIRED, parentMustChangePassword, parentPasswordWall, parentResetRefusal} from '../lib/parent-password.ts';
import {PRIVACY, TERMS} from '../lib/legal-pages.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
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
const SECRET = 'school-only-accounts-test-secret-0123456789-abcdef';
const PASSWORD = 'quiet river crosses the valley';
const WRONG = 'not the password at all 123';
const PARENT = '0501234567';
const AGENT_PHONE = '0559876543';
const now = new Date().toISOString();
sqlite.prepare("INSERT OR IGNORE INTO khotwa_schools(id,code,name,active,created_at) VALUES('default','DEFAULT','School',1,?)").run(now);
sqlite.prepare("UPDATE khotwa_schools SET active=1,name='School' WHERE id='default'").run();
const hash = await hashPassword(PASSWORD);
sqlite.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at,password_set_at) VALUES('deputy-1','default','deputy@example.com','Huda Saleh','deputy',?,1,1,?,?,?)").run(hash, now, now, now);
sqlite.prepare("INSERT INTO khotwa_parent_identities(phone,password_hash,session_version,created_at) VALUES(?,?,1,?)").run(PARENT, hash, now);
sqlite.prepare("INSERT INTO khotwa_parent_memberships(phone,school_id,enabled,updated_at) VALUES(?,'default',1,?)").run(PARENT, now);
sqlite.prepare("INSERT INTO parent_grants(phone,student_ids,enabled,updated_at,actor) VALUES(?,'[]',1,?,'test')").run(PARENT, now);
sqlite.prepare("INSERT INTO fushati_users(id,email,full_name,role,active,session_version,activated_at,password_hash,login_identifier,must_change_password,created_at) VALUES('agent-1','agent-1@fushati.invalid','Cafe Agent','fushati_agent',1,1,?,?,?,0,?)").run(now, hash, 'phone:+966' + AGENT_PHONE.slice(1), now);

const outbox = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === 'https://api.resend.com/emails') { const body = JSON.parse(init.body); outbox.push({to: body.to[0], subject: body.subject, html: body.html}); return Response.json({id: 'mail-' + outbox.length}); }
  throw new Error('unexpected network call ' + url);
};
const env = {DB, KHOTWA_ADMIN_EMAIL: 'admin@example.com', KHOTWA_ADMIN_PASSWORD_HASH: await hashPassword('admin river crosses the valley'), KHOTWA_SESSION_SECRET: SECRET, KHOTWA_PUBLIC_ORIGINS: ORIGIN, KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', RESEND_API_KEY: 'test-key'};
const form = (path, data, cookie = '') => gateway(new Request(ORIGIN + path, {method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', cookie}, body: new URLSearchParams(data).toString()}), env);
const get = (path, cookie = '', headers = {}) => gateway(new Request(ORIGIN + path, {headers: {cookie, ...headers}}), env);
const app = (body) => gateway(new Request(ORIGIN + '/api/app/session', {method: 'POST', headers: {'content-type': 'application/json', 'x-khotwa-app': 'ios/1.0.0', 'user-agent': 'KhotwaApp/1.0.0 (ios)'}, body: JSON.stringify(body)}), env);
const session = (result) => result.response.headers.getSetCookie().map((line) => line.split(';')[0]).filter((pair) => pair.startsWith('__Host-khotwa_session=') && !pair.endsWith('=')).join('; ');
const signIn = (identifier, password) => form('/login', {identifier, password});
const opens = async (identifier, password = PASSWORD) => { const r = await signIn(identifier, password); return r.response.status === 303 && !!session(r); };
const lockOut = async (identifier) => { for (let i = 0; i < 5; i++) await signIn(identifier, WRONG); };

try {
  // ---- A. the lock's names ------------------------------------------------------------------------------------------------------------
  eq(loginLockKey('Deputy@Example.com '), 'login:deputy@example.com', 'an e-mail is locked by itself, whatever its case');
  for (const typed of [PARENT, '+966501234567', '00966501234567', '٠٥٠١٢٣٤٥٦٧', '050 123 4567']) eq(loginLockKey(typed), 'login:' + PARENT, `a mobile written as «${typed}» is one lock`);
  eq(loginLockKey('1234567890'), 'login:iqama:1234567890', 'a national ID is its own lock');
  eq(loginLockKey(''), 'login:', 'nothing typed names no account');
  eq(parentLockKeys(PARENT).join(), 'login:' + PARENT, 'a parent is locked by the mobile');
  eq(staffLockKeys('Deputy@Example.com').join(), 'login:deputy@example.com', 'school staff by the e-mail');
  eq(cafeteriaLockKeys({email: 'x@fushati.invalid', login_identifier: 'phone:+966559876543'}).join(), 'login:x@fushati.invalid,login:0559876543', 'cafeteria staff by the e-mail and the mobile as it is typed');
  eq(cafeteriaLockKeys({email: 'y@fushati.invalid', login_identifier: 'iqama:2234567890'})[1], 'login:iqama:2234567890', 'or the national ID');

  // ---- A. locking and lifting, through the real sign-in -------------------------------------------------------------------------------
  ok(await opens(PARENT), 'the parent signs in');
  await lockOut('+966501234567');
  ok(!(await opens(PARENT)), 'five wrong passwords lock the number, however it was written');
  ok(await loginLockedUntil(DB, parentLockKeys(PARENT)) > Date.now(), 'the lock is seen by the screens that offer to lift it');
  eq(await liftLoginLock(DB, parentLockKeys(PARENT)), true, 'lifting says a lock was in place');
  ok(await opens(PARENT), 'the parent signs in again at once with the same password');
  eq(await liftLoginLock(DB, parentLockKeys(PARENT)), false, 'lifting when nothing is locked says so');

  await lockOut('deputy@example.com');
  ok(!(await opens('deputy@example.com')), 'school staff are locked by the e-mail');
  await liftLoginLock(DB, staffLockKeys('DEPUTY@example.com'));
  ok(await opens('deputy@example.com'), 'and lifted');

  await lockOut(AGENT_PHONE);
  ok(!(await opens(AGENT_PHONE)), 'a cafeteria agent is locked by the mobile');
  const agentRow = sqlite.prepare("SELECT email,login_identifier FROM fushati_users WHERE id='agent-1'").get();
  await liftLoginLock(DB, cafeteriaLockKeys(agentRow));
  ok(await opens(AGENT_PHONE), 'the stored «phone:+966…» identifier lifts the lock on the number the agent types');

  // A new invitation (or reset) link lifts the lock on the e-mail.
  await lockOut('deputy@example.com');
  ok(await loginLockedUntil(DB, staffLockKeys('deputy@example.com')) > 0, 'locked before the new link');
  await quiet(() => issueDeputyInvite(DB, env, {id: 'deputy-1', email: 'deputy@example.com', full_name: 'Huda Saleh', school_name: 'School'}));
  eq(await loginLockedUntil(DB, staffLockKeys('deputy@example.com')), 0, 'sending a new sign-in link lifts the lock');
  ok(await opens('deputy@example.com'), 'and the old password works until the link is used');

  // Who may lift it, in the routes.
  const adminRoute = read('app/api/admin/route.ts'), parentsRoute = read('app/api/parents/route.ts'), officersRoute = read('app/api/absence-officers/route.ts'), cafeRoute = read('app/api/fushati/route.ts');
  ok(adminRoute.includes("body.op==='unlock-signin'") && adminRoute.slice(0, adminRoute.indexOf("body.op==='unlock-signin'")).includes("if(!await isAdmin())return json({error:'صلاحية مدير النظام فقط'},403);"), 'the administrator console lifts a lock (system administrator only)');
  ok(/unlock-signin[\s\S]{0,700}staffLockKeys\(row\.email\)[\s\S]{0,300}loginLockKey\(v\.identifier\)/.test(adminRoute), 'by a school account or by what any account types to sign in (parent mobile, cafeteria mobile or ID)');
  ok(adminRoute.includes('signInLocked'), 'the console shows which school accounts are locked');
  const unlockAt = parentsRoute.indexOf("if(v.op==='unlock')"), notOursAt = parentsRoute.indexOf("if(!old)return json({error:'الحساب غير موجود في مدرستك'},404);");
  ok(unlockAt > 0 && notOursAt > 0 && notOursAt < unlockAt, 'Student Affairs lift a parent\'s lock only for a parent of their own school');
  ok(/\['main_admin','deputy'\]\.includes\(access\.role\)/.test(parentsRoute), 'the parents route stays with Student Affairs and the system administrator');
  ok(/WHERE a\.id = \?1 AND o\.school_id = \?2 AND a\.school_id = \?2/.test(officersRoute) && officersRoute.indexOf("body.op === 'unlock'") > officersRoute.indexOf('if (!officer) return json'), 'an absence officer\'s lock only for an officer of the own school');
  ok(/must_change_password=1,session_version=session_version\+1 WHERE id=\?'\)[\s\S]{0,200}liftLoginLock\(db\(\),cafeteriaLockKeys\(row\)\)/.test(cafeRoute), 'a new cafeteria temporary password lifts the lock');
  ok(/issueFushatiInvite\(db\(\),env,\{id:row\.id[\s\S]{0,200}liftLoginLock\(db\(\),cafeteriaLockKeys\(row\)\)/.test(cafeRoute), 'so does a new cafeteria administrator link');
  ok(/must_change_password=1 WHERE phone=\?'\)[\s\S]{0,200}liftLoginLock\(global,parentLockKeys\(phone\)\)/.test(parentsRoute), 'and a parent\'s reset');
  const consoleSource = read('app/admin/admin-console.tsx'), parentScreen = read('app/parent-accounts.tsx'), officerScreen = read('app/absence-officers-panel.tsx');
  ok(consoleSource.includes("save('unlock-signin', {id: u.id})") && consoleSource.includes("save('unlock-signin', {identifier: unlockWho})"), 'the console has the button on each account and a box for any other account');
  ok(parentScreen.includes("save('unlock')") && parentScreen.includes('v.lockedUntil'), 'the agent\'s parent screen offers to lift a parent\'s lock');
  ok(officerScreen.includes("op: 'unlock'") && officerScreen.includes('signInLocked'), 'the absence-officer screen offers to lift an officer\'s lock');

  // ---- B. a number linked to several schools ------------------------------------------------------------------------------------------
  ok(parentResetRefusal('deputy', 2)?.includes('مدير النظام'), 'Student Affairs cannot reset a shared number and are told to ask the system administrator');
  eq(parentResetRefusal('main_admin', 2), null, 'the system administrator can');
  eq(parentResetRefusal('deputy', 1), null, 'a number of one school is reset by its Student Affairs as before');
  ok(parentsRoute.includes('parentResetRefusal(access.role,linked?.total||0)') && !parentsRoute.includes('لا يمكن لوكيل مدرسة إعادة تعيين كلمة مرور مشتركة'), 'the route uses that rule instead of refusing everybody');

  // ---- C. a parent on a temporary password -------------------------------------------------------------------------------------------
  eq(sqlite.prepare('SELECT must_change_password FROM khotwa_parent_identities WHERE phone=?').get(PARENT).must_change_password, 0, 'parents who already had an account are not asked (migration 0046 default)');
  let r = await signIn(PARENT, PASSWORD);
  let parentCookie = session(r);
  ok((await get('/parent', parentCookie)).request, 'an ordinary parent opens the portal');
  sqlite.prepare('UPDATE khotwa_parent_identities SET must_change_password=1 WHERE phone=?').run(PARENT);
  ok(await parentMustChangePassword(DB, PARENT), 'the flag is read');
  r = await get('/parent', parentCookie);
  eq(r.response?.headers.get('location'), PARENT_PASSWORD_PAGE, 'the portal sends the parent to the password change');
  eq((await get('/', parentCookie)).response?.headers.get('location'), PARENT_PASSWORD_PAGE, 'so does the home');
  ok((await get(PARENT_PASSWORD_PAGE, parentCookie)).request, 'the password page opens');
  ok((await gateway(new Request(ORIGIN + '/api/parent/password', {method: 'POST', headers: {cookie: parentCookie, origin: ORIGIN, 'content-type': 'application/json'}, body: '{}'}), env)).request, 'the password change API passes');
  for (const path of ['/api/parent/status', '/api/parent/leave', '/api/fushati', '/api/inbox', '/api/parent/push']) {
    r = await get(path, parentCookie);
    eq(r.response?.status, 403, `${path} is refused`);
    eq((await r.response.json()).code, PASSWORD_CHANGE_REQUIRED, `${path} says why, with a code the app understands`);
  }
  const me = await get('/api/app/me', parentCookie, {'x-khotwa-app': 'ios/1.0.0'});
  eq((await me.response.json()).account.mustChangePassword, true, '«who am I» tells the app');
  const appSignIn = await app({identifier: PARENT, password: PASSWORD});
  eq((await appSignIn.response.json()).account.mustChangePassword, true, 'so does the app\'s sign-in');
  eq((await get('/logout', parentCookie)).response?.status, 303, 'signing out still works');
  ok((await get('/privacy', parentCookie)).response?.status === 200, 'the privacy policy still opens');
  r = await signIn('deputy@example.com', PASSWORD);
  eq((await get(PARENT_PASSWORD_PAGE, session(r))).response?.headers.get('location'), '/', 'the parent password page is the parents\' alone');
  eq((await get('/api/parent/status', session(r))).response?.status, 403, 'and staff still cannot use parent APIs');
  sqlite.prepare('UPDATE khotwa_parent_identities SET must_change_password=0 WHERE phone=?').run(PARENT);
  ok((await get('/parent', parentCookie)).request, 'once changed, the portal opens again');
  ok(!('mustChangePassword' in (await (await get('/api/app/me', parentCookie, {'x-khotwa-app': 'ios/1.0.0'})).response.json()).account), 'and the app is told nothing');
  eq(parentPasswordWall('/parent/password'), 'pass', 'the wall lets the page through');
  eq(parentPasswordWall('/api/parent/password'), 'pass', 'and its API');
  eq(parentPasswordWall('/parent'), 'redirect', 'pages go to the password change');
  eq(parentPasswordWall('/api/parent/status'), 'refuse', 'APIs are refused');
  eq(await parentMustChangePassword({prepare() { throw new Error('no such column: must_change_password'); }}, PARENT), false, 'a database without the new column (migration not yet applied) signs nobody out');
  ok(/INSERT INTO khotwa_parent_identities\(phone,password_hash,session_version,created_at,must_change_password\) VALUES\(\?,\?,1,\?,1\) ON CONFLICT\(phone\) DO NOTHING/.test(parentsRoute), 'a new parent account starts on a temporary password that must be changed (an existing one is left alone)');
  ok(read('app/api/parent/password/route.ts').includes('session_version=session_version+1,must_change_password=0 WHERE phone=?'), 'the parent\'s own change clears it');
  ok(read('drizzle/0046_parent_must_change_password.sql').includes('ALTER TABLE khotwa_parent_identities ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0'), 'migration 0046 adds the column');
  ok(read('app/parent/password/password-change.tsx').includes("fetch('/api/parent/password'") && read('app/parent/password/page.tsx').includes("access?.role!=='parent'"), 'the web page changes the password and is for parents only');
  const models = read('ios/Khotwa/Core/Models.swift'), root = read('ios/Khotwa/Features/Gateway/RootView.swift'), parentSwift = read('ios/Khotwa/Features/Parent/ParentComponents.swift');
  ok(/var mustChangePassword: Bool\? = nil/.test(models), 'the app reads the flag (absent means no)');
  ok(/case \.parent:[\s\S]{0,300}account\.mustChangePassword == true[\s\S]{0,80}ParentPasswordFirst\(account: account\)[\s\S]{0,60}ParentHome\(account: account\)/.test(root), 'and opens the password change instead of the parent\'s home');
  ok(/struct ParentPasswordFirst[\s\S]{0,700}ForcedPasswordView\(account: account[\s\S]{0,400}store\.changePassword\(old: old, new: new\)/.test(parentSwift), 'with the cafeteria staff\'s forced-password screen and the parent password API');

  // ---- D. the activation page names the role -----------------------------------------------------------------------------------------
  sqlite.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,invitation_status) VALUES('officer-1','default','officer@example.com','Sami Ali','deputy','!pending-invitation!',1,1,?,'queued')").run(now);
  sqlite.prepare("INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES('officer-1','default','deputy-1','Huda Saleh',?)").run(now);
  await quiet(() => issueDeputyInvite(DB, env, {id: 'officer-1', email: 'officer@example.com', full_name: 'Sami Ali', school_name: 'School'}, undefined, 'absence_officer'));
  const token = /activate\?token=([a-f0-9]{64})/.exec(outbox.filter((m) => m.to === 'officer@example.com').at(-1).html)[1];
  let page = await (await get('/activate?token=' + token)).response.text();
  ok(page.includes('تفعيل مسؤول الغياب') && !page.includes('تفعيل الوكيل'), 'the activation page of an absence officer says so, not «agent»');
  r = await form('/activate', {token, password: 'a long new officer passphrase', confirm_password: 'a long new officer passphrase'});
  page = await r.response.text();
  ok(page.includes('تم تفعيل حسابك') && page.includes('تسجيل دخول مسؤول الغياب') && !page.includes('وكيل شؤون الطلاب'), 'and its success page signs in as the absence officer');
  await quiet(() => issueDeputyInvite(DB, env, {id: 'deputy-1', email: 'deputy@example.com', full_name: 'Huda Saleh', school_name: 'School'}));
  const deputyToken = /activate\?token=([a-f0-9]{64})/.exec(outbox.filter((m) => m.to === 'deputy@example.com').at(-1).html)[1];
  ok((await (await get('/activate?token=' + deputyToken)).response.text()).includes('تفعيل الوكيل'), 'a Student Affairs Agent\'s page is unchanged');

  // ---- E. the terms and the privacy policy -------------------------------------------------------------------------------------------
  const text = (doc) => JSON.stringify(doc);
  for (const [name, doc] of [['terms', TERMS], ['privacy', PRIVACY]]) {
    ok(text(doc.ar).includes('لا يوجد في خطوة تسجيل عام') && (text(doc.ar).includes('منسوبي المقصف') || text(doc.ar).includes('منسوبو المقصف')), `${name} (Arabic): no public sign-up, accounts made by the school or the operator, cafeteria staff included`);
    ok(text(doc.en).includes('Khotwa has no public sign-up') && text(doc.en).includes('cafeteria staff'), `${name} (English): the same`);
  }
  const accountsAr = text(TERMS.ar.sections.find((s) => s.id === 'accounts')), accountsEn = text(TERMS.en.sections.find((s) => s.id === 'accounts'));
  ok(accountsAr.includes('حسابات موظفي المقصف') && accountsEn.includes('accounts of cafeteria staff'), 'terms § 3 say who creates cafeteria accounts');
  const retentionAr = text(PRIVACY.ar.sections.find((s) => s.id === 'retention')), retentionEn = text(PRIVACY.en.sections.find((s) => s.id === 'retention'));
  ok(retentionAr.includes('30 يومًا') && retentionAr.includes('تذكرني') && retentionAr.includes('12 ساعة'), 'privacy § 7 (Arabic): 30 days with «remember me» or in the app, otherwise 12 hours');
  ok(retentionEn.includes('up to 30 days') && retentionEn.includes('Keep me signed in') && retentionEn.includes('12 hours'), 'privacy § 7 (English): the same');
  const standalone = read('lib/standalone-auth.ts');
  ok(standalone.includes('const SESSION_SECONDS=12*60*60;') && standalone.includes('export const REMEMBER_SECONDS=30*24*60*60;'), 'the numbers are the ones the gateway uses');
  const rightsAr = text(PRIVACY.ar.sections.find((s) => s.id === 'rights')), rightsEn = text(PRIVACY.en.sections.find((s) => s.id === 'rights'));
  ok(rightsAr.includes('مدير المدرسة ومسؤول الغياب') && rightsAr.includes('متى كانت متاحة لحسابه'), 'privacy «حسابي» line covers every school account without claiming the page exists for each');
  ok(rightsEn.includes('the school manager and the absence officer') && rightsEn.includes('where their account has it'), 'and in English');

  // ---- G. publishing to registered schools only --------------------------------------------------------------------------------------
  const mobile = read('docs/MOBILE-APP.md');
  for (const words of ['no public sign-up', 'Unlisted App Distribution', 'Apple Business Manager', 'Managed Google Play', 'App Review notes', 'demo school']) ok(mobile.includes(words), `the mobile notes cover «${words}»`);
} finally {
  globalThis.fetch = realFetch;
  sqlite.close();
}
console.log(`school-only accounts: ${checks} checks passed`);
