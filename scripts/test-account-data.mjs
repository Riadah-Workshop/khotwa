// «تنزيل بياناتي» and «حسابي» for every school staff role (docs/ACCOUNT-SECURITY.md, «Your data; no self-service deletion»).
// Through the real gateway on a real SQLite database with every migration applied.
//
//   - /account/data answers every signed-in role except the system administrator; a visitor who is not signed in is sent to the sign-in
//     page and brought back
//   - the data file holds the account, its sign-ins and its changes, and never a password hash
//   - there is no self-service deletion (Khotwa's records are kept for audit): no /account/delete, no deletion-request table, API or
//     panel, and no «حذف الحساب» link on any own-account screen; the administrator's existing tools still deactivate and delete accounts
//   - «حسابي» is open to the school manager and the absence officer too, with the name editable; every screen links to the data download
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {assertions} from './support/checks.mjs';
import {hashPassword} from '../lib/account-security.ts';
import {handleKhotwaAuthentication as gateway} from '../lib/standalone-auth.ts';
import {accountKey, exportAccountData} from '../lib/account-data.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');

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
const SECRET = 'account-data-test-secret-0123456789-abcdef';
const PASSWORD = 'quiet river crosses the valley';
const ADMIN_PASSWORD = 'admin river crosses the valley';
const PARENT = '0501234567';
const now = new Date().toISOString();
sqlite.prepare("INSERT OR IGNORE INTO khotwa_schools(id,code,name,active,created_at) VALUES('default','DEFAULT','School',1,?)").run(now);
sqlite.prepare("UPDATE khotwa_schools SET active=1,name='Al Noor School' WHERE id='default'").run();
const hash = await hashPassword(PASSWORD);
const staff = (id, email, name) => sqlite.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at,password_set_at,first_login_at) VALUES(?,'default',?,?,'deputy',?,1,1,?,?,?,?)").run(id, email, name, hash, now, now, now, now);
staff('deputy-1', 'deputy@example.com', 'Huda Saleh');
staff('manager-1', 'manager@example.com', 'Mona Principal');
sqlite.prepare("INSERT INTO khotwa_manager_accounts(account_id) VALUES('manager-1')").run();
staff('officer-1', 'officer@example.com', 'Omar Officer');
sqlite.prepare("INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES('officer-1','default','seed','Seed',?)").run(now);
sqlite.prepare("INSERT INTO khotwa_parent_identities(phone,password_hash,session_version,created_at) VALUES(?,?,1,?)").run(PARENT, hash, now);
sqlite.prepare("INSERT INTO khotwa_parent_memberships(phone,school_id,enabled,updated_at) VALUES(?,'default',1,?)").run(PARENT, now);
sqlite.prepare("INSERT INTO parent_grants(phone,student_ids,enabled,updated_at,actor) VALUES(?,'[]',1,?,'test')").run(PARENT, now);
sqlite.prepare("INSERT INTO khotwa_push_devices(token,parent_phone,platform,environment,app_version,created_at,last_seen_at) VALUES('tok-secret',?,'ios','production','1.2.0',?,?)").run(PARENT, now, now);
sqlite.prepare("INSERT INTO fushati_users(id,email,full_name,role,active,must_change_password,session_version,activated_at,password_hash,login_identifier,created_at) VALUES('fa-1','cafe@example.com','Cafe Admin','fushati_admin',1,0,1,?,?,'',?)").run(now, hash, now);

const outbox = [];
globalThis.fetch = async (url, init) => {
  if (String(url) === 'https://api.resend.com/emails') { const body = JSON.parse(init.body); outbox.push({to: body.to[0], subject: body.subject, html: body.html, text: body.text}); return Response.json({id: 'x'}); }
  throw new Error('unexpected network call ' + url);
};
const env = {DB, KHOTWA_ADMIN_EMAIL: 'admin@example.com', KHOTWA_ADMIN_PASSWORD_HASH: await hashPassword(ADMIN_PASSWORD), KHOTWA_SESSION_SECRET: SECRET, KHOTWA_PUBLIC_ORIGINS: ORIGIN, KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', RESEND_API_KEY: 'test-key'};
let ip = 0;
const form = (path, data, cookie = '', {origin = ORIGIN} = {}) => gateway(new Request(ORIGIN + path, {method: 'POST', headers: {origin, 'content-type': 'application/x-www-form-urlencoded', cookie, 'cf-connecting-ip': '198.51.100.' + (++ip)}, body: new URLSearchParams(data).toString()}), env);
const get = (path, cookie = '') => gateway(new Request(ORIGIN + path, {headers: {cookie}}), env);
const SESSION = '__Host-khotwa_session';
const signIn = async (identifier, password = PASSWORD, extra = {}) => {
  const r = await form('/login', {identifier, password, ...extra});
  const line = r.response.headers.getSetCookie().find((c) => c.startsWith(SESSION + '=') && !c.startsWith(SESSION + '=;'));
  return {cookie: line ? line.split(';')[0] : '', location: r.response.headers.get('location'), status: r.response.status};
};
const rows = (sql, ...args) => sqlite.prepare(sql).all(...args);

try {
  const deputy = (await signIn('deputy@example.com')).cookie, manager = (await signIn('manager@example.com')).cookie;
  const officer = (await signIn('officer@example.com')).cookie, parent = (await signIn(PARENT)).cookie;
  const cafe = (await signIn('cafe@example.com')).cookie, admin = (await signIn('admin@example.com', ADMIN_PASSWORD)).cookie;
  ok(deputy && manager && officer && parent && cafe && admin, 'every kind of account signs in');

  // ---- 1. reaching the data download ----------------------------------------------------------------------------------------------
  let r = await get('/account/data');
  eq(r.response.status, 303, 'not signed in: sent to sign in');
  eq(r.response.headers.get('location'), '/login?return_to=%2Faccount%2Fdata', 'and brought back to «تنزيل بياناتي» afterwards');
  for (const [who, identifier] of [['deputy', 'deputy@example.com'], ['parent', PARENT], ['cafeteria administrator', 'cafe@example.com'], ['manager', 'manager@example.com'], ['absence officer', 'officer@example.com']]) {
    eq((await signIn(identifier, PASSWORD, {return_to: '/account/data'})).location, '/account/data', `the ${who} lands on the data download after signing in`);
  }
  eq((await signIn('admin@example.com', ADMIN_PASSWORD, {return_to: '/account/data'})).location, '/admin', 'the system administrator goes to the console');
  eq((await get('/account/data', admin)).response.status, 404, 'and has no data file here');

  // ---- 2. no self-service deletion --------------------------------------------------------------------------------------------------
  // Khotwa is used for audit: nobody deletes their own account. The gateway does not answer /account/delete for anyone, and a signed-in
  // person is not brought back to it after signing in.
  for (const [who, cookie] of Object.entries({deputy, manager, officer, parent, cafe})) {
    const answer = (await get('/account/delete', cookie)).response;
    ok(!answer || answer.status !== 200 || !(await answer.text()).includes('name="confirm"'), `${who}: no deletion page`);
    eq((await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1'}, cookie)).response?.status === 200, false, `${who}: no deletion form takes a request`);
  }
  for (const [who, identifier] of [['parent', PARENT], ['cafeteria administrator', 'cafe@example.com'], ['manager', 'manager@example.com'], ['absence officer', 'officer@example.com']]) {
    ok((await signIn(identifier, PASSWORD, {return_to: '/account/delete'})).location !== '/account/delete', `the ${who} is not brought to a deletion page after signing in`);
  }
  eq(rows("SELECT name FROM sqlite_master WHERE name LIKE '%deletion%'").length, 0, 'no deletion-request table in the migrations');
  for (const file of ['app/account/delete', 'app/api/admin/account-requests', 'app/admin/account-requests-panel.tsx', 'lib/account-lifecycle.ts']) ok(!fs.existsSync(file), `${file} does not exist`);

  // ---- 3. the data file ---------------------------------------------------------------------------------------------------------
  r = await get('/account/data', deputy);
  const disposition = r.response.headers.get('content-disposition');
  ok(r.response.status === 200 && /^attachment; filename="khotwa-my-data-\d{4}-\d{2}-\d{2}\.json"$/.test(disposition), 'the data downloads as a file');
  eq(r.response.headers.get('cache-control'), 'no-store', 'never cached');
  const body = await r.response.text(), data = JSON.parse(body);
  ok(data.account.email === 'deputy@example.com' && data.account.name === 'Huda Saleh' && data.account.schools[0] === 'Al Noor School', 'it holds who the account is');
  ok(data.signIns.length >= 2 && data.signIns.every((s) => s.channel === 'web'), 'its sign-ins');
  ok(!('deletionRequests' in data), 'and no deletion requests');
  ok(!body.includes('pbkdf2$') && !body.includes(hash), 'never the password hash');
  for (const [who, cookie] of Object.entries({manager, officer, cafe})) {
    r = await get('/account/data', cookie);
    ok(r.response.status === 200 && JSON.parse(await r.response.text()).account.email, `${who}: the file downloads`);
  }
  r = await get('/account/data', parent);
  const parentData = JSON.parse(await r.response.text());
  ok(parentData.account.mobile === PARENT && parentData.notificationDevices.length === 1 && !JSON.stringify(parentData).includes('tok-secret'), 'a parent\'s file holds the phone and its notification devices, not the device token');
  eq((await gateway(new Request(ORIGIN + '/account/data', {method: 'POST', headers: {cookie: deputy, origin: ORIGIN}}), env)).response.status, 405, 'the data address only reads');
  eq(await exportAccountData(DB, {e: 'x', uid: 'gone', role: 'deputy', sid: 'default'}), null, 'an account that is gone has no file');
  eq(accountKey({e: '', uid: 'parent:' + PARENT, role: 'parent', sid: 'default', phone: PARENT}), 'parent:' + PARENT, 'a parent\'s key is the mobile, as the sign-in stamps write it');

  // ---- 4. «حسابي» for every school staff role ------------------------------------------------------------------------------------
  for (const [who, cookie] of Object.entries({deputy, manager, officer})) {
    eq((await get('/account', cookie)).response, undefined, `${who}: «حسابي» opens`);
    eq((await get('/api/account/profile', cookie)).response, undefined, `${who}: its API opens`);
    eq((await gateway(new Request(ORIGIN + '/api/account/profile', {method: 'POST', headers: {cookie, origin: ORIGIN, 'content-type': 'application/json'}, body: '{}'}), env)).response, undefined, `${who}: and takes changes (its own account only)`);
  }
  eq((await signIn('manager@example.com', PASSWORD, {return_to: '/account'})).location, '/account', 'the manager is brought back to «حسابي» after signing in');
  for (const [who, cookie, home] of [['parent', parent, '/parent'], ['cafeteria administrator', cafe, '/fushati/admin'], ['system administrator', admin, '/admin']]) {
    eq((await get('/account', cookie)).response.headers.get('location'), home, `${who}: «حسابي» sends them home`);
    eq((await get('/api/account/profile', cookie)).response.status, 403, `${who}: its API is refused`);
  }
  eq((await get('/api/manager/overview', manager)).response, undefined, 'the manager still reaches the reports');
  eq((await gateway(new Request(ORIGIN + '/api/manager/overview', {method: 'POST', headers: {cookie: manager, origin: ORIGIN}}), env)).response.status, 403, 'and still writes nothing else');

  // ---- 5. the code that is not run here (routes and screens) ----------------------------------------------------------------------
  const profile = read('app/api/account/profile/route.ts');
  ok(profile.includes("STAFF={deputy:'وكيل شؤون الطلاب',manager:'مدير المدرسة',absence_officer:'مسؤول الغياب',bus_staff:'طاقم النقل المدرسي'}") && !profile.includes('khotwa_manager_accounts'), 'the profile route serves the staff roles');
  ok(profile.includes("z.literal('name'),fullName:NAME") && /UPDATE "\$\{tableName\(row\.school_id,'settings'\)\}" SET value=\? WHERE id=\? AND value=\?/.test(profile), 'the name can be changed, and the school\'s signature name follows it');
  ok(profile.includes("if(user.role==='deputy'||user.role==='manager')"), 'only the agent\'s and the manager\'s names are signature names (not the absence officer\'s or the bus staff\'s)');
  ok(!read('lib/account-profile.ts').includes('khotwa_manager_accounts'), 'the manager can confirm a new e-mail too');
  ok(read('lib/change-log.ts').includes("'/api/account/profile:name'") && !read('lib/change-log.ts').includes('account-requests'), 'the change log names the name change, and no deletion requests');
  ok(!read('lib/app-diagnostics.ts').includes('deletion'), 'the server health check expects no deletion-request table');
  ok(!read('app/admin/admin-console.tsx').includes('AccountRequestsPanel'), 'the administrator console has no deletion-request panel');
  const adminRoute = read('app/api/admin/route.ts');
  ok(adminRoute.includes("body.op==='edit-deputy'||body.op==='edit-account'") && adminRoute.includes("body.op==='delete-account'") && adminRoute.includes("body.op==='delete-parent'") && !adminRoute.includes('markDeletionDone'), 'the administrator\'s own deactivate and delete tools are unchanged');
  ok(!read('app/api/fushati/route.ts').includes('markDeletionDone'), 'and so is the cafeteria\'s');
  const page = read('app/account/page.tsx');
  ok(page.includes('href="/account/data"') && page.includes("send('name'"), '«حسابي» links to the data download and edits the name');
  ok(page.includes("const HOME: Record<string, string> = {deputy: '/', manager: '/manager', absence_officer: '/absence', bus_staff: '/bus'}"), 'and goes back to each role\'s own home');
  for (const file of ['app/manager/school-manager-dashboard.tsx', 'app/absence/absence-officer.tsx']) ok(read(file).includes('href="/account"'), `${file} links to «حسابي»`);
  ok(read('app/parent/parent-portal.tsx').includes("href: '/account/data'"), 'the parent portal menu has the data download');
  ok(read('app/fushati/fushati-dashboard.tsx').includes('href="/account/data" download'), 'the cafeteria dashboard has the data download');
  const ios = read('ios/Khotwa/Features/Common/AccountView.swift');
  ok(ios.includes('webPage("account/data")') && ios.includes('if account.kind != .mainAdmin'), 'the iPhone app\'s «حسابي» opens the data download');
  for (const file of ['app/account/page.tsx', 'app/parent/parent-portal.tsx', 'ios/Khotwa/Features/Common/AccountView.swift', 'lib/standalone-auth.ts', 'lib/account-data.ts']) {
    const text = read(file);
    ok(!text.includes('account/delete') && !text.includes('حذف الحساب') && !text.includes('Delete account'), `${file}: no «delete account» link`);
  }
  // The cafeteria dashboard keeps the administrator's own «delete this user» action (its confirmation says «حذف الحساب»), but no self-service link.
  ok(!read('app/fushati/fushati-dashboard.tsx').includes('account/delete') && !read('app/fushati/fushati-dashboard.tsx').includes("'Delete account'"), 'app/fushati/fushati-dashboard.tsx: no «delete account» link');
  ok(read('scripts/test-role-matrix.mjs').includes("'/account': ['deputy', 'deputyDefault', 'manager', 'absenceOfficer', 'busStaff']") && !read('scripts/test-role-matrix.mjs').includes('account-requests'), 'the role matrix expects the same');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
if (!process.exitCode) console.log(`account data, «حسابي» for every role, and no self-service deletion: ${checks} checks passed`);
