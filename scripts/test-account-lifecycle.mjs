// «حذف الحساب», «تنزيل بياناتي» and «حسابي» for every school staff role (docs/ACCOUNT-SECURITY.md, «Deleting an account and your data»).
// Through the real gateway on a real SQLite database with every migration applied.
//
//   - /account/delete and /account/data answer every signed-in role except the system administrator; a visitor who is not signed in is
//     sent to the sign-in page and brought back (the address the App Store and Google Play are given)
//   - a request needs the box ticked and the current password, is counted with the account's own password tries, is one per account,
//     can be cancelled while open, and tells the person and the system administrator by e-mail
//   - the data file holds the account, its sign-ins, its requests and its changes, and never a password hash
//   - the administrator lists and closes requests; deleting the account with the existing tools closes its request; a missing table never
//     breaks a deletion
//   - «حسابي» is open to the school manager and the absence officer too, with the name editable; every screen links to the two pages
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {assertions} from './support/checks.mjs';
import {hashPassword} from '../lib/account-security.ts';
import {handleKhotwaAuthentication as gateway} from '../lib/standalone-auth.ts';
import {accountKey, deletionAdminMail, deletionOutcomeMail, deletionReceiptMail, exportAccountData, listDeletionRequests, markDeletionDone, resolveDeletionRequest} from '../lib/account-lifecycle.ts';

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
const SECRET = 'account-lifecycle-test-secret-0123456789-abcdef';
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

  // ---- 1. reaching the pages ----------------------------------------------------------------------------------------------------
  let r = await get('/account/delete');
  eq(r.response.status, 303, 'not signed in: sent to sign in');
  eq(r.response.headers.get('location'), '/login?return_to=%2Faccount%2Fdelete', 'and brought back to «delete account» afterwards');
  for (const [who, identifier] of [['deputy', 'deputy@example.com'], ['parent', PARENT], ['cafeteria administrator', 'cafe@example.com'], ['manager', 'manager@example.com'], ['absence officer', 'officer@example.com']]) {
    eq((await signIn(identifier, PASSWORD, {return_to: '/account/delete'})).location, '/account/delete', `the ${who} lands on the page after signing in`);
  }
  eq((await signIn('deputy@example.com', PASSWORD, {return_to: '/account/data'})).location, '/account/data', 'and on the data download');
  eq((await signIn('admin@example.com', ADMIN_PASSWORD, {return_to: '/account/delete'})).location, '/admin', 'the system administrator goes to the console');

  for (const [who, cookie] of Object.entries({deputy, manager, officer, parent, cafe})) {
    r = await get('/account/delete', cookie);
    const html = await r.response.text();
    eq(r.response.status, 200, `${who}: the page opens`);
    ok(html.includes('حذف الحساب') && /name="password"[^>]*autocomplete="current-password"/.test(html) && /name="confirm" type="checkbox" value="1" required/.test(html), `${who}: password and an unticked confirmation box`);
    ok(html.includes('30') && html.includes('href="/account/data"'), `${who}: says when and offers the data first`);
    ok(r.response.headers.get('content-security-policy'), `${who}: served with the sign-in pages' security policy`);
  }
  ok((await (await get('/account/delete?lang=en', parent)).response.text()).includes('Send the deletion request'), 'in English too');
  ok((await (await get('/account/delete', parent)).response.text()).includes('رقم جوالك في ملف ابنك'), 'the parent is told what the school keeps');
  r = await get('/account/delete', admin);
  ok((await r.response.text()).includes('KHOTWA_ADMIN_EMAIL') && r.response.status === 200, 'the system administrator is told the account is managed in the server settings');
  eq((await get('/account/data', admin)).response.status, 404, 'and has no data file here');

  // ---- 2. asking for deletion ---------------------------------------------------------------------------------------------------
  r = await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1'}, deputy, {origin: 'https://evil.example'});
  eq(r.response.status, 403, 'another site cannot post the form');
  r = await form('/account/delete', {op: 'request', password: PASSWORD}, deputy);
  eq(r.response.status, 400, 'the box must be ticked');
  r = await form('/account/delete', {op: 'request', password: 'wrong password entirely', confirm: '1'}, deputy);
  ok(r.response.status === 400 && (await r.response.text()).includes('كلمة المرور الحالية غير صحيحة'), 'a wrong password is refused');
  eq(rows('SELECT * FROM khotwa_account_deletion_requests').length, 0, 'nothing filed so far');

  outbox.length = 0;
  r = await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1', reason: 'Leaving the school\u0007 at the end of term'}, deputy, {});
  let html = await r.response.text();
  ok(r.response.status === 200 && html.includes('طلب حذف الحساب مفتوح') && html.includes('إلغاء طلب الحذف'), 'filed: the page says it is open and can be cancelled');
  let filed = rows("SELECT * FROM khotwa_account_deletion_requests WHERE account_key='deputy-1'");
  eq(filed.length, 1, 'one request');
  ok(filed[0].status === 'pending' && filed[0].role === 'deputy' && filed[0].school_id === 'default' && filed[0].contact_email === 'deputy@example.com' && filed[0].channel === 'web', 'with the role, school, address and channel');
  eq(filed[0].reason, 'Leaving the school at the end of term', 'the reason, without control characters');
  eq(outbox.map((m) => m.to).sort().join(','), 'admin@example.com,deputy@example.com', 'the person and the system administrator are told');
  const adminMail = outbox.find((m) => m.to === 'admin@example.com');
  ok(adminMail.html.includes('Huda Saleh') && adminMail.html.includes('Al Noor School') && adminMail.html.includes(ORIGIN + '/admin'), 'the administrator\'s mail says who, which school, and where to act');
  ok(outbox.find((m) => m.to === 'deputy@example.com').text.includes('غيّر كلمة المرور'), 'the receipt says what to do if it was not them');

  r = await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1'}, deputy);
  eq(rows("SELECT * FROM khotwa_account_deletion_requests WHERE account_key='deputy-1'").length, 1, 'asking again keeps one open request');
  let threw = false;
  try { sqlite.prepare("INSERT INTO khotwa_account_deletion_requests(id,account_key,role,requested_at) VALUES('x','deputy-1','deputy',?)").run(now); } catch { threw = true; }
  ok(threw, 'the database itself allows one open request per account');
  ok((await (await get('/account/delete', deputy)).response.text()).includes('طلب حذف الحساب مفتوح'), 'opening the page again shows the open request');

  r = await form('/account/delete', {op: 'cancel'}, deputy);
  eq(r.response.status, 200, 'cancelled');
  eq(rows("SELECT status,resolved_by FROM khotwa_account_deletion_requests WHERE account_key='deputy-1'")[0].status, 'cancelled', 'the request is closed as cancelled by its owner');
  r = await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1'}, deputy);
  eq(rows("SELECT * FROM khotwa_account_deletion_requests WHERE account_key='deputy-1' AND status='pending'").length, 1, 'and can be asked again');

  // The parent has no e-mail: the administrator is told, the parent is answered on the page.
  outbox.length = 0;
  r = await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1'}, parent, {});
  filed = rows("SELECT * FROM khotwa_account_deletion_requests WHERE account_key=?", 'parent:' + PARENT);
  ok(r.response.status === 200 && filed.length === 1 && filed[0].contact_phone === PARENT && filed[0].role === 'parent', 'a parent\'s request is filed under the mobile');
  eq(outbox.map((m) => m.to).join(','), 'admin@example.com', 'only the administrator is mailed');

  // Wrong passwords spend the same allowance as the account's own password form.
  for (let i = 0; i < 10; i++) await form('/account/delete', {op: 'request', password: 'not the password at all', confirm: '1'}, cafe);
  r = await form('/account/delete', {op: 'request', password: PASSWORD, confirm: '1'}, cafe);
  ok((await r.response.text()).includes('محاولات كثيرة'), 'after ten wrong tries even the right password waits');
  eq(rows("SELECT requests FROM khotwa_reset_limits WHERE id='acct:fushati:fa-1'")[0]?.requests >= 10, true, 'counted on the cafeteria password form\'s own counter');

  // ---- 3. the data file ---------------------------------------------------------------------------------------------------------
  r = await get('/account/data', deputy);
  const disposition = r.response.headers.get('content-disposition');
  ok(r.response.status === 200 && /^attachment; filename="khotwa-my-data-\d{4}-\d{2}-\d{2}\.json"$/.test(disposition), 'the data downloads as a file');
  eq(r.response.headers.get('cache-control'), 'no-store', 'never cached');
  const body = await r.response.text(), data = JSON.parse(body);
  ok(data.account.email === 'deputy@example.com' && data.account.name === 'Huda Saleh' && data.account.schools[0] === 'Al Noor School', 'it holds who the account is');
  ok(data.signIns.length >= 3 && data.signIns.every((s) => s.channel === 'web'), 'its sign-ins');
  ok(data.deletionRequests.length === 2, 'its deletion requests');
  ok(!body.includes('pbkdf2$') && !body.includes(hash), 'never the password hash');
  r = await get('/account/data', parent);
  const parentData = JSON.parse(await r.response.text());
  ok(parentData.account.mobile === PARENT && parentData.notificationDevices.length === 1 && !JSON.stringify(parentData).includes('tok-secret'), 'a parent\'s file holds the phone and its notification devices, not the device token');
  eq((await gateway(new Request(ORIGIN + '/account/data', {method: 'POST', headers: {cookie: deputy, origin: ORIGIN}}), env)).response.status, 405, 'the data address only reads');
  eq(await exportAccountData(DB, {e: 'x', uid: 'gone', role: 'deputy', sid: 'default'}), null, 'an account that is gone has no file');

  // ---- 4. the administrator's side ----------------------------------------------------------------------------------------------
  let open = await listDeletionRequests(DB, 'pending');
  eq(open.length, 2, 'two open requests');
  ok(open.every((x) => x.school_name === 'Al Noor School' || x.role === 'parent'), 'with the school name');
  eq((await listDeletionRequests(DB, 'all')).length, 3, 'the cancelled one is in the full list');
  outbox.length = 0;
  const parentRequest = open.find((x) => x.role === 'parent');
  ok(await resolveDeletionRequest(DB, env, parentRequest.id, 'declined', 'admin@example.com', 'Please ask the school office'), 'the administrator declines one');
  eq(outbox.length, 0, 'a parent without an address gets no mail');
  ok(!await resolveDeletionRequest(DB, env, parentRequest.id, 'completed', 'admin@example.com', ''), 'a closed request is not closed twice');
  const deputyRequest = open.find((x) => x.role === 'deputy');
  await markDeletionDone(DB, 'deputy-1', 'admin@example.com', env);
  const closed = rows('SELECT status,resolved_by FROM khotwa_account_deletion_requests WHERE id=?', deputyRequest.id)[0];
  ok(closed.status === 'completed' && closed.resolved_by === 'admin@example.com', 'deleting the account with the existing tools closes its request');
  ok(outbox.length === 1 && outbox[0].to === 'deputy@example.com' && outbox[0].subject.includes('Account deleted'), 'and tells the person');
  await markDeletionDone(DB, 'nobody', 'admin', env);
  await markDeletionDone({prepare() { throw new Error('no such table'); }}, 'deputy-1', 'admin', env);
  ok(true, 'a deletion with no request, or before the migration, goes on');
  eq(accountKey({e: '', uid: 'parent:' + PARENT, role: 'parent', sid: 'default', phone: PARENT}), 'parent:' + PARENT, 'a parent\'s key is the mobile, as the sign-in stamps write it');
  ok(deletionOutcomeMail('a@example.com', '<b>', 'declined', '<i>').html.includes('&lt;b&gt;') && !deletionOutcomeMail('a@example.com', '<b>', 'declined', '<i>').html.includes('<i>'), 'names and notes are escaped in mails');
  ok(deletionReceiptMail('a@example.com', 'x').subject.includes('Account deletion request received'), 'the receipt is bilingual');
  ok(deletionAdminMail('a@example.com', {role: 'parent', full_name: '', contact_email: '', contact_phone: PARENT, school_name: '', reason: ''}, '').text.includes(PARENT), 'the administrator sees the parent\'s mobile');

  // ---- 5. «حسابي» for every school staff role ------------------------------------------------------------------------------------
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

  // ---- 6. the code that is not run here (routes and screens) ----------------------------------------------------------------------
  const profile = read('app/api/account/profile/route.ts');
  ok(profile.includes("STAFF={deputy:'وكيل شؤون الطلاب',manager:'مدير المدرسة',absence_officer:'مسؤول الغياب'}") && !profile.includes('khotwa_manager_accounts'), 'the profile route serves the three staff roles');
  ok(profile.includes("z.literal('name'),fullName:NAME") && /UPDATE "\$\{tableName\(row\.school_id,'settings'\)\}" SET value=\? WHERE id=\? AND value=\?/.test(profile), 'the name can be changed, and the school\'s signature name follows it');
  ok(profile.includes("if(user.role!=='absence_officer')"), 'an absence officer\'s name is not a signature name');
  ok(!read('lib/account-profile.ts').includes('khotwa_manager_accounts'), 'the manager can confirm a new e-mail too');
  const adminRoute = read('app/api/admin/route.ts');
  ok(/completeAudit\(\);\n[^\n]*\n\s*await markDeletionDone\(db,v\.id,/.test(adminRoute), 'deleting a school account closes its request');
  ok(adminRoute.includes("if(!linked)await markDeletionDone(db,'parent:'+phone,"), 'deleting a parent\'s last school closes theirs');
  ok(read('app/api/fushati/route.ts').includes('await markDeletionDone(db(),v.id,access.userId,env);'), 'deleting a cafeteria user closes theirs');
  const requestsRoute = read('app/api/admin/account-requests/route.ts');
  ok(requestsRoute.includes("(await getKhotwaAccess())?.role==='main_admin'") && requestsRoute.includes('trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS,true)'), 'the requests API is the administrator\'s, same-origin');
  ok(read('lib/change-log.ts').includes("'/api/admin/account-requests': ['طلبات حذف الحسابات', 'Account deletion requests']") && read('lib/change-log.ts').includes("'/api/account/profile:name'"), 'the change log names the new writes');
  ok(read('lib/app-diagnostics.ts').includes("['khotwa_account_deletion_requests']"), 'the server health check knows the new table');
  ok(/CREATE UNIQUE INDEX IF NOT EXISTS khotwa_account_deletion_one_open ON khotwa_account_deletion_requests \(account_key\) WHERE status = 'pending'/.test(read('drizzle/0046_account_deletion_requests.sql').replaceAll('`', '')), 'the migration keeps one open request per account');
  ok(read('app/admin/admin-console.tsx').includes("<AccountRequestsPanel lang={lang} active={section === 'users'}/>"), 'the administrator sees the requests under Users');
  const page = read('app/account/page.tsx');
  ok(page.includes('href="/account/delete"') && page.includes('href="/account/data"') && page.includes("send('name'"), '«حسابي» links to both pages and edits the name');
  ok(page.includes("const HOME: Record<string, string> = {deputy: '/', manager: '/manager', absence_officer: '/absence'}"), 'and goes back to each role\'s own home');
  for (const file of ['app/manager/school-manager-dashboard.tsx', 'app/absence/absence-officer.tsx']) ok(read(file).includes('href="/account"'), `${file} links to «حسابي»`);
  ok(read('app/parent/parent-portal.tsx').includes("href: language === 'en' ? '/account/delete?lang=en' : '/account/delete'") && read('app/parent/parent-portal.tsx').includes("href: '/account/data'"), 'the parent portal menu has both');
  ok(read('app/fushati/fushati-dashboard.tsx').includes('href="/account/data" download') && read('app/fushati/fushati-dashboard.tsx').includes("'/account/delete?lang=en':'/account/delete'"), 'the cafeteria dashboard has both');
  const ios = read('ios/Khotwa/Features/Common/AccountView.swift');
  ok(ios.includes('webPage("account/delete")') && ios.includes('حذف الحساب') && ios.includes('if account.kind != .mainAdmin'), 'the iPhone app\'s «حسابي» opens «delete account» (App Store 5.1.1(v))');
  ok(read('scripts/test-role-matrix.mjs').includes("'/account': ['deputy', 'deputyDefault', 'manager', 'absenceOfficer']"), 'the role matrix expects the same');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
if (!process.exitCode) console.log(`account deletion, data and «حسابي» for every role: ${checks} checks passed`);
