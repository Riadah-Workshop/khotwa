// The change log: every successful change a signed-in person makes is written with who made it; only the system administrator reads it.
//
//   - what counts as a change (writes under /api/ that succeeded, for a signed-in role) and what never does
//   - what a row holds (name, e-mail, role, school, action, ids) and what it never holds (passwords, names of students, messages, IP)
//   - the body copy, the row written after the answer, a database that refuses, the old-row clean-up
//   - the admin API: the filters, the pages, the administrator-only rule
//   - the wiring: the worker, the table, the admin console, the documentation
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
import {assertions} from './support/checks.mjs';
import {
  CHANGE_LOG_RETENTION_DAYS, CHANGE_PAGE, CHANGE_PAGE_MAX, CHANGE_OP_LABEL, CHANGE_ROLES, CHANGE_ROLE_LABEL, CHANGE_ROUTE_LABEL, actorOf, captureChange, changeLabel,
  describeChange, listChanges, logChange, purgeOldChanges, recordChange, summarizeBody, validChangeFilter
} from '../lib/change-log.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const require = createRequire(import.meta.url);
const {Miniflare} = createRequire(require.resolve('wrangler/package.json'))('miniflare');

const signed = (over = {}) => {
  const h = new Headers({'oai-authenticated-user-id': 'acc-1', 'oai-authenticated-user-email': 'agent@school.example', 'oai-authenticated-user-role': 'deputy', 'oai-authenticated-user-school-id': 'abc123def456'});
  h.set('oai-authenticated-user-full-name', encodeURIComponent('محمد العتيبي')); h.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
  for (const [k, v] of Object.entries(over)) { if (v === null) h.delete(k); else h.set(k, v); }
  return h;
};
const body = (op, data) => JSON.stringify({op, data});
const describe = (over = {}) => describeChange({method: 'POST', url: 'https://khotwa.test/api/data', status: 200, headers: signed(), body: body('case-edit', {id: 'case-1', studentId: 'stu-1', details: 'سري'}), ...over});

// ---- what counts as a change -------------------------------------------------------------------------------------------------
ok(describe(), 'a successful POST by a signed-in agent is a change');
for (const method of ['PUT', 'PATCH', 'DELETE']) ok(describe({method}), `${method} is a change`);
for (const method of ['GET', 'HEAD', 'OPTIONS']) eq(describe({method}), null, `${method} is a read: not logged`);
for (const status of [100, 199, 301, 302, 400, 401, 403, 404, 409, 413, 429, 500, 503]) eq(describe({status}), null, `status ${status}: nothing changed, not logged`);
for (const status of [200, 201, 204, 299]) ok(describe({status}), `status ${status} is a success`);
eq(describe({url: 'https://khotwa.test/admin'}), null, 'a page is not an API change');
eq(describe({url: 'https://khotwa.test/login'}), null, 'sign-in is the sign-in stamp\'s job');
eq(describe({url: 'not a url'}), null, 'a broken address is ignored, not thrown');
eq(describe({headers: signed({'oai-authenticated-user-id': null})}), null, 'no signed identity: not logged (webhooks, public forms)');
eq(describe({headers: signed({'oai-authenticated-user-role': 'visitor'})}), null, 'an unknown role is not logged');
eq(describe({url: 'https://khotwa.test/api/app/report', body: body('x', {})}), null, 'the apps\' problem reports are telemetry, not changes');
eq(describe({url: 'https://khotwa.test/api/inbox', body: body('read', {id: 'n1'})}), null, 'marking a notice read is not logged');
eq(describe({url: 'https://khotwa.test/api/inbox', body: body('read-all', {})}), null, 'marking all read is not logged');
ok(describe({url: 'https://khotwa.test/api/inbox', body: body('send-announcement', {})}), 'sending an announcement is');
eq(CHANGE_ROLES.length, 7, 'seven roles can sign in');

// ---- who -----------------------------------------------------------------------------------------------------------------------
const row = describe();
eq(row.actorName, 'محمد العتيبي', 'the name is decoded');
eq(row.actorEmail, 'agent@school.example', 'the e-mail');
eq(row.actorRole, 'deputy', 'the role');
eq(row.actorId, 'acc-1', 'the account');
eq(row.schoolId, 'abc123def456', 'the school');
eq(row.action, '/api/data:case-edit', 'the action is the route and the operation');
eq(row.method, 'POST', 'the method');
eq(row.status, 200, 'the status');
ok(/^\d{4}-\d{2}-\d{2}$/.test(row.day) && !Number.isNaN(Date.parse(row.at)), 'the time and the Saudi day');
const adminRow = describe({headers: new Headers({'oai-authenticated-user-id': 'khotwa-admin', 'oai-authenticated-user-email': 'owner@khotwa.example', 'oai-authenticated-user-role': 'main_admin', 'oai-authenticated-user-school-id': 'default'})});
eq(adminRow.actorName, '', 'the system administrator has no name, only an e-mail');
eq(adminRow.actorEmail, 'owner@khotwa.example', '…which is shown');
eq(adminRow.schoolId, '', 'the default school is «no school»');
const parentRow = describe({headers: new Headers({'oai-authenticated-user-id': 'parent:+966512345678', 'oai-authenticated-user-email': 'parent:+966512345678', 'oai-authenticated-user-role': 'parent', 'oai-authenticated-user-school-id': 'default', 'oai-authenticated-user-parent-phone': '+966512345678', 'oai-authenticated-user-full-name': encodeURIComponent('ولي الأمر')})});
eq(parentRow.actorName, '', 'the placeholder «ولي الأمر» is not stored as a name');
eq(parentRow.actorEmail, '', 'a parent has no e-mail (the header only repeats the mobile)');
ok(parentRow.actorPhone.includes('•••') && !parentRow.actorPhone.includes('512345'), 'a parent\'s mobile is masked');
const actorAsAdmin = actorOf(signed({'oai-authenticated-user-role': 'main_admin', 'oai-authenticated-user-school-id': 'abc123def456'}));
eq(actorAsAdmin.schoolId, 'abc123def456', 'an administrator who opened a school is logged against that school');
eq(actorOf(signed({'oai-authenticated-user-full-name': '%E0%A4%A'})).name, '', 'a damaged name header does not throw');
const app = describe({headers: (() => { const h = signed(); h.set('user-agent', 'KhotwaApp/1.2.0 (android)'); return h; })()});
ok(app.channel === 'android' && app.appVersion === '1.2.0', 'the app is told apart from the website');
eq(describe().channel, 'web', 'the website is the default');

// ---- what a row never holds -----------------------------------------------------------------------------------------------------
const secret = describe({
  url: 'https://khotwa.test/api/account/profile',
  headers: (() => { const h = signed(); h.set('cf-connecting-ip', '203.0.113.77'); h.set('x-forwarded-for', '198.51.100.9'); h.set('cookie', 'khotwa_session=TOPSECRETCOOKIE'); h.set('authorization', 'Bearer TOPSECRETTOKEN'); return h; })(),
  body: body('password', {currentPassword: 'OldPassw0rd!OLDSECRET', newPassword: 'NewPassw0rd!NEWSECRET', confirmPassword: 'NewPassw0rd!NEWSECRET', id: 'acc-1'})
});
const dump = JSON.stringify(secret);
for (const needle of ['OLDSECRET', 'NEWSECRET', 'Passw0rd', '203.0.113.77', '198.51.100.9', 'TOPSECRET', 'Bearer']) ok(!dump.includes(needle), `the row never contains ${needle}`);
ok(!/\bip\b|address|device/i.test(Object.keys(secret).join(' ')), 'the row has no field for an address or a device');
eq(JSON.stringify(secret.targets), '{"id":"acc-1"}', 'only the id-like field of the body was read');
const student = summarizeBody(body('student', {id: 'st-1', name: 'طالب سري', phone: '0500000000', guardian: 'ولي', notes: 'ملاحظة سرية', email: 'a@b.c', message: 'نص رسالة', password: 'x'}));
eq(JSON.stringify(student.targets), '{"id":"st-1"}', 'a student\'s name, mobile, notes, e-mails and messages are never copied');
eq(JSON.stringify(summarizeBody(body('x', {studentId: 'a b', caseId: 'x@y.z', roundId: '<script>', id: 'ok-1', date: '2026-12-10'})).targets), '{"id":"ok-1","date":"2026-12-10"}', 'values that are not id-like are dropped');
eq(summarizeBody(body('x', {id: 'a'.repeat(65)})).targets.id, undefined, 'a long value is dropped');
eq(summarizeBody(JSON.stringify({op: 'delete-record', data: {schoolId: 'abc123def456', table: 'cases', key: 'k-1'}})).targets.table, 'cases', 'the admin\'s delete names the table');
eq(summarizeBody(body('case-batch', {ids: ['a', 'b', 'c'], students: [1, 2]})).count, 3, 'a batch records how many items it had, not which');
eq(summarizeBody(JSON.stringify({op: 'ok', studentId: 'top-1'})).targets.studentId, 'top-1', 'ids at the top level of the body are read too');
eq(summarizeBody(body('bad op!', {})).op, '', 'an operation that is not a plain word is dropped');
for (const text of [null, '', 'not json', '[]', '"x"', 'null', '{"data":5}']) eq(summarizeBody(text).op, '', `${JSON.stringify(text)}: no operation, no error`);
eq(describe({body: null}).action, '/api/data', 'a request with no readable body is logged by its route alone');
eq(describe({url: 'https://khotwa.test/api/evidence-file', body: null}).action, '/api/evidence-file', 'uploads are logged by route');

// ---- words ---------------------------------------------------------------------------------------------------------------------
eq(changeLabel('/api/data:case-edit'), 'تعديل حالة', 'a known operation has its name');
eq(changeLabel('/api/data:case-edit', 'en'), 'Edit a case', '…in English');
ok(changeLabel('/api/data:something-new').startsWith('بيانات المدرسة'), 'a new operation of a known route shows the route and the operation');
eq(changeLabel('/api/unknown:thing'), '/api/unknown:thing', 'an unknown route is shown as it is');
for (const role of CHANGE_ROLES) ok(CHANGE_ROLE_LABEL[role]?.length === 2, `${role} has an Arabic and an English name`);
for (const [action, [ar, english]] of Object.entries(CHANGE_OP_LABEL)) ok(ar && english && CHANGE_ROUTE_LABEL[action.split(':')[0]], `${action} has both texts and its route is named`);
// every route that has POST or PUT/PATCH/DELETE is named, so the administrator reads words and not paths
const routes = [];
const walk = (dir) => { for (const e of fs.readdirSync(dir, {withFileTypes: true})) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'route.ts') routes.push(p); } };
walk('app/api');
const unnamed = routes.filter((file) => /export (?:async function (?:POST|PUT|PATCH|DELETE)|const (?:POST|PUT|PATCH|DELETE))/.test(read(file))).map((file) => '/' + path.dirname(file).split(path.sep).slice(1).join('/')).filter((route) => !CHANGE_ROUTE_LABEL[route] && !['/api/app/report', '/api/webhooks/resend', '/api/webhooks/moyasar', '/api/admin/change-log'].includes(route));
assert.deepEqual(unnamed, [], 'every write route has a name in CHANGE_ROUTE_LABEL: ' + unnamed.join(', ')); checks++;

// ---- the filter -----------------------------------------------------------------------------------------------------------------
ok(validChangeFilter({}) && validChangeFilter({from: '2026-12-01', to: '2026-12-10', role: 'deputy', schoolId: 'none', q: 'case', action: '/api/data:case-edit'}), 'good filters');
for (const bad of [{from: '10-12-2026'}, {to: '2026-12-1'}, {role: 'root'}, {schoolId: "x'; DROP TABLE"}, {actor: 'a'.repeat(81)}, {q: 'q'.repeat(101)}, {action: 'DROP'}, {cursor: 'x'}, {cursor: "2026-12-10T00:00:00.000Z|'; --"}]) ok(!validChangeFilter(bad), `refused: ${JSON.stringify(bad)}`);

// ---- the body copy and the row written after the answer ---------------------------------------------------------------------------
const request = (init = {}) => new Request('https://khotwa.test/api/data', {method: 'POST', headers: signed({'content-type': 'application/json'}), body: body('case-edit', {id: 'case-9'}), ...init});
eq(captureChange(new Request('https://khotwa.test/api/data')), null, 'a GET is never captured');
eq(captureChange(new Request('https://khotwa.test/admin', {method: 'POST', headers: signed(), body: 'x'})), null, 'a page POST is never captured');
eq(captureChange(new Request('https://khotwa.test/api/data', {method: 'POST', body: 'x'})), null, 'an unsigned request is never captured');
{
  const r = request();
  const capture = captureChange(r);
  ok(capture, 'a signed JSON write is captured');
  eq(JSON.parse(await r.text()).op, 'case-edit', 'the app still reads the whole body after the copy was taken');
  eq(JSON.parse(await capture.body).data.id, 'case-9', 'and the copy has it too');
}
{
  const big = JSON.stringify({op: 'student', data: {notes: 'x'.repeat(70_000)}});
  eq(await captureChange(request({body: big})).body, null, 'a big body is not copied (imports, backups): the route is logged without ids');
  eq(await captureChange(request({body: big, headers: signed({'content-type': 'application/json', 'content-length': String(big.length)})})).body, null, 'a declared big body is not even read');
  const chunked = new Request('https://khotwa.test/api/data', {method: 'POST', headers: signed({'content-type': 'application/json'}), body: new ReadableStream({start(c) { c.enqueue(new TextEncoder().encode(body('case', {id: 'chunk-1'}))); c.close(); }}), duplex: 'half'});
  eq(JSON.parse(await captureChange(chunked).body).data.id, 'chunk-1', 'a body without a length is copied up to the limit');
  eq(await captureChange(request({headers: signed({'content-type': 'multipart/form-data; boundary=x'})})).body, null, 'an upload is not copied');
}

// ---- the database ----------------------------------------------------------------------------------------------------------------
const mf = new Miniflare({modules: true, script: 'export default {fetch(){return new Response("test")}}', compatibilityDate: '2026-05-15', d1Databases: ['DB']});
try {
  const DB = await mf.getD1Database('DB');
  for (const f of fs.readdirSync('drizzle').filter((x) => x.endsWith('.sql')).sort()) for (const s of fs.readFileSync('drizzle/' + f, 'utf8').split('--> statement-breakpoint')) if (s.trim()) await DB.prepare(s).run();
  const tables = (await DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='khotwa_change_log'").all()).results;
  eq(tables.length, 1, 'the migration creates the table');
  const columns = (await DB.prepare('PRAGMA table_info(khotwa_change_log)').all()).results.map((c) => c.name);
  ok(!columns.some((c) => /(^|_)ip($|_)|address|device|agent|content|body|message|password/.test(c)), 'the table has no column for an address, device, content or secret: ' + columns.join(','));
  await DB.prepare("INSERT INTO khotwa_schools(id,code,name,active,created_at) VALUES('abc123def456','AB-1','مدرسة الأمل',1,?)").bind(new Date().toISOString()).run();
  await DB.prepare("INSERT INTO fushati_users(id,email,full_name,role,password_hash,active,must_change_password,session_version,created_at,phone) VALUES('fu-1','cafe@example.com','سارة','fushati_agent','x',1,0,1,?,'+966555123456')").bind(new Date().toISOString()).run();

  const answered = async (headers, url, op, data, status = 200, extra = {}) => {
    const req = new Request('https://khotwa.test' + url, {method: 'POST', headers: (() => { const h = new Headers(headers); h.set('content-type', 'application/json'); return h; })(), body: body(op, data)});
    const capture = captureChange(req);
    await req.text(); // the app consumes the request
    await logChange(DB, req, capture, new Response('{}', {status}));
    return req;
  };
  const count = async (where = '') => (await DB.prepare('SELECT COUNT(*) AS n FROM khotwa_change_log ' + where).first()).n;

  await answered(signed(), '/api/data', 'case-edit', {id: 'c-1', studentId: 's-1', details: 'سري'});
  eq(await count(), 1, 'a successful change writes one row');
  const stored = await DB.prepare('SELECT * FROM khotwa_change_log').first();
  eq(stored.actor_name, 'محمد العتيبي', 'the stored name');
  eq(stored.actor_email, 'agent@school.example', 'the stored e-mail');
  eq(stored.school_name, 'مدرسة الأمل', 'the school\'s name at that moment is stored');
  eq(stored.action, '/api/data:case-edit', 'the stored action');
  eq(JSON.parse(stored.targets).studentId, 's-1', 'the stored ids');
  ok(!JSON.stringify(stored).includes('سري'), 'the stored row has no content');
  await answered(signed(), '/api/data', 'case-edit', {id: 'c-1'}, 409);
  await answered(signed(), '/api/data', 'case-edit', {id: 'c-1'}, 403);
  eq(await count(), 1, 'a refused or conflicting change is not logged');
  await logChange(DB, new Request('https://khotwa.test/api/data'), null, new Response('{}'));
  await logChange(undefined, request(), captureChange(request()), new Response('{}'));
  eq(await count(), 1, 'no capture or no database: nothing, and no error');

  // more people over several days
  // Times are relative to today at 12:00 Riyadh (09:00 UTC) so the test is true on any day the suite runs.
  const base = new Date(); base.setUTCHours(9, 0, 0, 0);
  const at = (days, minutes = 0) => new Date(base.getTime() - days * 86_400_000 + minutes * 60_000);
  const first = await DB.prepare('SELECT id FROM khotwa_change_log').first();
  const long = at(50);
  await DB.prepare('UPDATE khotwa_change_log SET at=?, day_key=? WHERE id=?').bind(long.toISOString(), long.toISOString().slice(0, 10), first.id).run();
  const put = async (headers, url, op, data, when) => {
    const r = describeChange({method: 'POST', url: 'https://khotwa.test' + url, status: 200, headers: new Headers(headers), body: body(op, data), now: when});
    ok(await recordChange(DB, r), 'a row is written'); return r;
  };
  const cafe = {'oai-authenticated-user-id': 'fu-1', 'oai-authenticated-user-email': 'cafe@example.com', 'oai-authenticated-user-role': 'fushati_agent', 'oai-authenticated-user-school-id': 'default', 'oai-authenticated-user-full-name': encodeURIComponent('سارة')};
  const owner = {'oai-authenticated-user-id': 'khotwa-admin', 'oai-authenticated-user-email': 'owner@khotwa.example', 'oai-authenticated-user-role': 'main_admin', 'oai-authenticated-user-school-id': 'default'};
  for (let i = 0; i < 60; i++) await put(signed(), '/api/data', 'case', {studentId: 's-' + i}, at(0, i));
  await put(cafe, '/api/fushati', 'purchase', {cafeteriaId: 'caf-1'}, at(1));
  await put(owner, '/api/admin', 'create-school', {}, at(2));
  await put(owner, '/api/admin', 'delete-account', {accountId: 'acc-77'}, at(3));
  await put(signed(), '/api/data', 'student', {id: 'old'}, at(40));
  const phoneRow = await DB.prepare("SELECT actor_phone FROM khotwa_change_log WHERE actor_id='fu-1'").first();
  ok(phoneRow.actor_phone.includes('•••') && !phoneRow.actor_phone.includes('555123'), 'a cafeteria user\'s mobile is looked up and masked');

  const all = await listChanges(DB, {});
  eq(all.total, 65, 'the total counts everything');
  eq(all.actors, 3, 'and the people');
  eq(all.rows.length, CHANGE_PAGE, 'a page is 50 rows');
  ok(all.next, 'there is a next page');
  ok(all.rows.every((r, i, a) => i === 0 || a[i - 1].at >= r.at), 'newest first');
  const second = await listChanges(DB, {cursor: all.next});
  eq(second.rows.length, 15, 'the next page has the rest');
  eq(second.next, null, 'and no further page');
  eq(new Set([...all.rows, ...second.rows].map((r) => r.id)).size, 65, 'no row twice, none missing');
  const sameInstant = at(5);
  for (let i = 0; i < 3; i++) await put(owner, '/api/admin', 'edit-school', {schoolId: 'abc123def456'}, sameInstant);
  const tie = await listChanges(DB, {from: sameInstant.toISOString().slice(0, 10), to: sameInstant.toISOString().slice(0, 10), limit: 2});
  const tie2 = await listChanges(DB, {from: sameInstant.toISOString().slice(0, 10), to: sameInstant.toISOString().slice(0, 10), limit: 2, cursor: tie.next});
  eq(new Set([...tie.rows, ...tie2.rows].map((r) => r.id)).size, 3, 'rows with the same time are neither skipped nor repeated across pages');

  eq((await listChanges(DB, {role: 'main_admin'})).total, 5, 'by role');
  eq((await listChanges(DB, {role: 'fushati_agent'})).total, 1, 'by role: cafeteria');
  eq((await listChanges(DB, {schoolId: 'abc123def456', role: 'deputy'})).total, 62, 'by school (and role)');
  eq((await listChanges(DB, {schoolId: 'none'})).total, 6, 'by «no school»');
  eq((await listChanges(DB, {actor: 'fu-1'})).total, 1, 'by person');
  eq((await listChanges(DB, {q: 'سارة'})).total, 1, 'search by name');
  eq((await listChanges(DB, {q: 'owner@khotwa'})).total, 5, 'search by e-mail');
  eq((await listChanges(DB, {q: 'مدرسة الأمل'})).total, 62, 'search by school name');
  eq((await listChanges(DB, {q: 'acc-77'})).total, 1, 'search by id');
  eq((await listChanges(DB, {q: 'create-school'})).total, 1, 'search by action');
  eq((await listChanges(DB, {q: '%'})).total, 0, 'a percent sign is a character, not a wildcard');
  eq((await listChanges(DB, {action: '/api/admin:delete-account'})).total, 1, 'by exact action');
  eq((await listChanges(DB, {action: '/api/admin'})).total, 5, 'by route');
  const today = at(0).toISOString().slice(0, 10);
  eq((await listChanges(DB, {from: today, to: today})).total, 60, 'by day');
  eq((await listChanges(DB, {to: at(30).toISOString().slice(0, 10)})).total, 2, 'by end day');
  eq((await listChanges(DB, {limit: 5})).rows.length, 5, 'a smaller page');
  eq((await listChanges(DB, {limit: 100000})).rows.length, 68, 'a limit above the maximum is held to it (and here everything fits)');
  ok(CHANGE_PAGE_MAX === 500, 'the maximum page is 500');
  const view = (await listChanges(DB, {q: 'delete-account'})).rows[0];
  eq(view.actorEmail, 'owner@khotwa.example', 'the view has the e-mail');
  eq(view.targets.accountId, 'acc-77', 'the view has the ids');
  eq(view.schoolName, '', 'the system administrator has no school');
  const withSchool = (await listChanges(DB, {q: 's-0'})).rows[0];
  eq(withSchool.schoolName, 'مدرسة الأمل', 'the view has the school');
  await DB.prepare("UPDATE khotwa_change_log SET school_name='' WHERE school_id='abc123def456'").run();
  eq((await listChanges(DB, {q: 's-0'})).rows[0].schoolName, 'مدرسة الأمل', 'a row without a stored school name is shown with the school\'s current name');

  // clean-up of old rows
  const old = describeChange({method: 'POST', url: 'https://khotwa.test/api/data', status: 200, headers: signed(), body: body('student', {id: 'ancient'}), now: new Date(Date.now() - (CHANGE_LOG_RETENTION_DAYS + 5) * 86_400_000)});
  await recordChange(DB, old);
  const before = await count();
  const removed = await purgeOldChanges(DB);
  ok(removed >= 1 && await count() === before - removed, 'rows older than the retention are removed');
  eq(await count("WHERE id='" + old.id + "'"), 0, 'the old one is gone');
  eq(await count("WHERE action='/api/data:student'"), 1, 'the 40-day-old one stays (retention is a year)');
  eq(CHANGE_LOG_RETENTION_DAYS, 365, 'a year');

  // a database that refuses must not throw
  const broken = {prepare() { throw new Error('boom'); }};
  eq(await recordChange(broken, describe()), false, 'a refusing database: false, no throw');
  await logChange(broken, request(), captureChange(request()), new Response('{}'));
  eq(await purgeOldChanges(broken), 0, 'clean-up with a refusing database: 0, no throw');
  ok(await recordChange({prepare: (sql) => (/khotwa_schools|fushati_users/.test(sql) ? {bind() { throw new Error('no table'); }} : DB.prepare(sql))}, describe()), 'a failing school or phone lookup does not stop the row');

  // ---- the admin API -----------------------------------------------------------------------------------------------------------
  const cache = new Map();
  const load = (file) => {
    const abs = path.resolve(file);
    if (cache.has(abs)) return cache.get(abs);
    const exports = {}; cache.set(abs, exports);
    const ts = require('typescript');
    const js = ts.transpileModule(read(abs), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
    new Function('require', 'exports', 'crypto', js)((name) => {
      if (name === 'cloudflare:workers') return {env: {DB}};
      if (name.endsWith('chatgpt-auth')) return {getKhotwaAccess: async () => access};
      if (name.startsWith('.')) { const target = path.resolve(path.dirname(abs), name); return load(target.endsWith('.ts') ? target : target + '.ts'); }
      throw new Error('Unexpected import ' + name);
    }, exports, webcrypto);
    return exports;
  };
  let access = {role: 'main_admin', schoolId: 'default'};
  const route = load('app/api/admin/change-log/route.ts');
  eq(Object.keys(route).filter((k) => /^(POST|PUT|PATCH|DELETE)$/.test(k)).length, 0, 'the route can only read');
  const ask = async (query = '') => { const r = await route.GET(new Request('https://khotwa.test/api/admin/change-log' + query)); return {status: r.status, headers: r.headers, body: await r.json()}; };
  for (const who of [null, {role: 'deputy', schoolId: 'abc123def456'}, {role: 'manager', schoolId: 'abc123def456'}, {role: 'parent', schoolId: 'default'}, {role: 'fushati_admin', schoolId: 'default'}, {role: 'absence_officer', schoolId: 'abc123def456'}]) {
    access = who; const r = await ask(); eq(r.status, 403, `${who?.role || 'nobody'} cannot read the log`); ok(!JSON.stringify(r.body).includes('owner@khotwa'), 'and gets nothing from it');
  }
  access = {role: 'main_admin', schoolId: 'default'};
  const page = await ask();
  eq(page.status, 200, 'the administrator reads it');
  ok(/no-store/.test(page.headers.get('cache-control') || ''), 'and it is never cached');
  ok(page.body.rows.length === 50 && page.body.total > 0 && page.body.next && page.body.retentionDays === 365, 'rows, total, next page, retention');
  ok(page.body.schools.some((s) => s.id === 'abc123def456') && !page.body.schools.some((s) => s.id === 'default'), 'the school list for the filter');
  eq((await ask('?role=fushati_agent')).body.total, 1, 'the filter reaches the database');
  eq((await ask('?limit=5')).body.rows.length, 5, 'the limit is honoured');
  for (const bad of ['?role=root', '?from=yesterday', '?limit=501', '?limit=-1', '?limit=abc', '?from=2026-12-10&to=2026-12-01', "?q=" + 'x'.repeat(101), '?cursor=zzz', '?schoolId=%27%3B--']) eq((await ask(bad)).status, 400, `refused: ${bad}`);
  access = {role: 'main_admin', schoolId: 'default'};
  await DB.prepare('ALTER TABLE khotwa_change_log RENAME TO khotwa_change_log_off').run();
  const missing = await ask();
  eq(missing.status, 503, 'a missing table answers 503');
  ok(/0042/.test(missing.body.error), 'and names the migration');
  await DB.prepare('ALTER TABLE khotwa_change_log_off RENAME TO khotwa_change_log').run();
} finally {
  await mf.dispose();
}

// ---- the wiring -------------------------------------------------------------------------------------------------------------------
const worker = read('build/sites-worker.ts');
ok(worker.includes('captureChange(request)') && worker.includes('ctx.waitUntil(logChange(env.DB, request, capture, response))'), 'the worker captures a write and logs it after the answer, off the request\'s path');
ok(worker.indexOf('captureChange(request)') < worker.indexOf('handler.fetch(request, env, ctx)'), 'the copy is taken before the app consumes the request');
ok(worker.indexOf('handler.fetch(request, env, ctx)') < worker.indexOf('logChange(env.DB'), 'and the row is written after the app answered');
eq((worker.match(/export default/g) || []).length, 1, 'the worker still has one exit');
const schoolSql = read('lib/school-sql.ts');
ok(!schoolSql.includes('khotwa_change_log'), 'the log is a platform table, not one of a school\'s tenant tables: deleting a school keeps its history');
const migration = read('drizzle/0042_change_log.sql');
ok(/CREATE TABLE IF NOT EXISTS khotwa_change_log/.test(migration) && !/DROP|ALTER|DELETE/i.test(migration.replace(/--.*$/gm, '')), 'the migration only adds');
const consoleSource = read('app/admin/admin-console.tsx');
ok(consoleSource.includes("import ChangeLogPanel from './change-log-panel'") && consoleSource.includes("id: 'changes'") && consoleSource.includes('<ChangeLogPanel lang={lang} active={section === \'changes\'}/>'), 'the admin console has the section');
ok(consoleSource.includes("'diagnostics', 'changes', 'security'].includes(value)"), 'and it can be opened from a link');
const panel = read('app/admin/change-log-panel.tsx');
ok(panel.includes('/api/admin/change-log') && /method: 'POST'|method:'POST'/.test(panel) === false, 'the panel only reads');
ok(/Asia\/Riyadh/.test(panel) && panel.includes('exportCsv') && panel.includes('csvQuote'), 'times are Saudi time and the list can be exported (cells guarded against formulas)');
ok(fs.existsSync('docs/CHANGE-LOG.md') && /سجل التغييرات/.test(read('docs/CHANGE-LOG.md')), 'it is documented');
const policy = read('scripts/test-role-matrix.mjs');
ok(policy.includes("POLICY['/api/admin/change-log']"), 'the access matrix classifies the route');

console.log(`change log: ${checks} checks passed`);
