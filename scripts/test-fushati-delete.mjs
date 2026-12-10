// Deleting cafeteria (Fushati) data from the administrator console (docs/FUSHATI-DELETE.md).
//   1. The rules and the schema: every table that hangs on an account, a cafeteria, a menu item or a staff account is deleted, children
//      first, and a new fushati_ table has to be classified here before it can ship
//   2. The route, through the real gateway on a real database: preview writes nothing, a typed confirmation, the money shown and checked
//      again, receipt files deleted with their rows, one school and one cafeteria never touching another, all or nothing
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHarness} from './support/school-harness.mjs';
import {seedCafeterias} from './support/cafeteria-seed.mjs';
import {FUSHATI_LIMITS, KEPT_TABLES, STEPS, STEP_TABLES, confirmMatches, countStep, deleteStep, filesStep, moneySql} from '../lib/fushati-cleanup.ts';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; });

// ---- 1. The rules and the schema -----------------------------------------------------------------------------------------------------------

const reference = new DatabaseSync(':memory:');
for (const file of fs.readdirSync('drizzle').filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort()) reference.exec(fs.readFileSync(path.join('drizzle', file), 'utf8'));
const fushatiTables = reference.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'fushati_%' ORDER BY name").all().map((row) => row.name);
const parentsOf = (table) => reference.prepare(`PRAGMA foreign_key_list(${table})`).all().map((fk) => fk.table);

await check('every fushati_ table is either deleted by a step or kept on purpose, with a reason', () => {
  for (const table of fushatiTables) assert.ok(STEP_TABLES.includes(table) || KEPT_TABLES[table], `${table} is new: add it to a list of steps in lib/fushati-cleanup.ts, or to KEPT_TABLES with the reason it stays`);
  for (const table of STEP_TABLES) assert.ok(table.startsWith('khotwa_') || fushatiTables.includes(table), `${table} no longer exists`);
  for (const [table, reason] of Object.entries(KEPT_TABLES)) assert.ok(fushatiTables.includes(table) && reason.length > 10, `${table} is kept without a reason or no longer exists`);
});

await check('every table that hangs on what is deleted is deleted too, and before it (the foreign keys refuse the other order)', () => {
  for (const [kind, steps] of Object.entries(STEPS)) {
    const tables = steps.map((step) => step.table);
    for (const table of fushatiTables) {
      for (const parent of parentsOf(table)) {
        if (!tables.includes(parent)) continue;
        assert.ok(tables.includes(table), `${kind}: ${table} references ${parent}, so it has to be deleted with it`);
        assert.ok(tables.indexOf(table) < tables.indexOf(parent), `${kind}: ${table} has to be deleted before ${parent}`);
      }
    }
  }
});

await check('every step holds exactly one bound value, each kind has exactly one primary step, and the statements are valid on the real tables', () => {
  for (const [kind, steps] of Object.entries(STEPS)) {
    assert.equal(steps.filter((step) => step.primary).length, 1, kind);
    for (const step of steps) {
      assert.equal((step.where.match(/\?/g) || []).length, 1, `${kind}/${step.table}`);
      const param = kind === 'accounts' || kind === 'menu' ? '["x"]' : 'x';
      assert.equal(reference.prepare(countStep(step)).get(param).n, 0);
      reference.prepare(deleteStep(step)).run(param);
      const files = filesStep(step);
      if (files) reference.prepare(files).all(param);
    }
  }
  for (const kind of ['accounts', 'cafeteria']) {
    const money = moneySql(kind);
    assert.equal(reference.prepare(money.balance).get(kind === 'accounts' ? '["x"]' : 'x').n, 0);
    assert.equal(reference.prepare(money.transfers).get(kind === 'accounts' ? '["x"]' : 'x').n, 0);
  }
  assert.equal(moneySql('menu'), null);
  assert.equal(moneySql('user'), null);
});

await check('the typed confirmation ignores case and extra spaces, and an empty answer or an empty expectation never matches', () => {
  assert.ok(confirmMatches('  amal-01 ', 'AMAL-01'));
  assert.ok(confirmMatches('محمد   علي', 'محمد علي'));
  assert.ok(!confirmMatches('', ''));
  assert.ok(!confirmMatches(undefined, 'AMAL-01'));
  assert.ok(!confirmMatches('AMAL-02', 'AMAL-01'));
  assert.ok(!confirmMatches(['AMAL-01'], 'AMAL-01'));
});

// ---- 2. The route --------------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, gate, DB, env, schoolByKey, seeded, fushatiIds} = harness;
  const A = schoolByKey.a, B = schoolByKey.b, MAIN = schoolByKey.default;
  const {cafe, assign} = await seedCafeterias({DB, seeded, schoolByKey});
  const codeOf = async (school) => (await DB.prepare('SELECT code FROM khotwa_schools WHERE id=?').bind(school.id).first()).code;
  const CODE = {a: await codeOf(A), b: await codeOf(B), main: await codeOf(MAIN)};
  const tbl = (school, name) => (school.id === 'default' ? name : `tenant_${school.id}_${name}`);
  const global = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const count = async (table, where = '1=1', ...params) => (await global(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, ...params))[0].n;
  const admin = async (body, cookie = sessions.admin.default, init = {}) => {
    const response = await serve(cookie, '/api/admin/fushati', {method: 'POST', body, ...init});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const preview = (target, cookie) => admin({op: 'preview', target}, cookie);
  const remove = (target, expect, confirmCode, cookie) => admin({op: 'delete', target, expect, confirmCode}, cookie);

  // A fake private file store that remembers what was deleted. Without one the route cannot delete receipts.
  let deletedFiles = [];
  const store = (behaviour = 'ok') => { env.BUCKET = {delete: async (keys) => { if (behaviour === 'fail') throw new Error('store down'); deletedFiles.push(...[].concat(keys)); }}; };
  store();

  const T = '2026-11-20T08:00:00.000Z';
  let seq = 0;
  const nid = (prefix) => `${prefix}-${++seq}`;
  const addStudent = (school, id, name, phone = '') => DB.prepare(`INSERT INTO "${tbl(school, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,'الرابع','أ','',?,'',1,?,?)`).bind(id, name, phone, T, T).run();
  /** A student's cafeteria account, with what parents and the cafeteria do on it: a top-up (with its receipt), a purchase, an absence alert. */
  async function account(cafeId, school, studentId, {credit = 0, receipt = '', status = 'approved', buy = 0, item = null, alert = false} = {}) {
    const id = nid('acct');
    await DB.prepare('INSERT INTO fushati_accounts(id,school_id,cafeteria_id,student_id,balance_minor,created_at) VALUES(?,?,?,?,0,?)').bind(id, school.id, cafeId, studentId, T).run();
    if (credit) {
      const transfer = nid('tr');
      await DB.prepare('INSERT INTO fushati_transfers(id,account_id,cafeteria_id,parent_phone,amount_minor,bank_reference,destination_iban,receipt_key,receipt_mime,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(transfer, id, cafeId, '0500000000', credit, `${transfer}-ref`, `SA-${transfer}`, receipt || `receipts/${transfer}`, 'image/png', status, T).run();
      if (status === 'approved') await DB.prepare("INSERT INTO fushati_ledger(id,account_id,amount_minor,entry_type,reference_id,description,day_key,month_key,created_at) VALUES(?,?,?,'transfer',?,'top-up','2026-11-20','2026-11',?)").bind(nid('lg'), id, credit, transfer, T).run();
    }
    if (buy) {
      const purchase = nid('pu');
      await DB.prepare("INSERT INTO fushati_purchases(id,account_id,cafeteria_id,agent_id,items_json,total_minor,day_key,month_key,posted,created_at) VALUES(?,?,?,?,?,?,'2026-11-20','2026-11',1,?)").bind(purchase, id, cafeId, 'agent-x', JSON.stringify(item ? [{id: item, name: 'صنف', quantity: 1, price_minor: buy}] : []), buy, T).run();
      await DB.prepare("INSERT INTO fushati_ledger(id,account_id,amount_minor,entry_type,reference_id,description,day_key,month_key,created_at) VALUES(?,?,?,'purchase',?,'purchase','2026-11-20','2026-11',?)").bind(nid('lg'), id, -buy, purchase, T).run();
    }
    if (alert) await DB.prepare("INSERT INTO fushati_attendance_alerts(id,cafeteria_id,school_id,student_id,parent_phone,agent_id,day_key,detail,created_at) VALUES(?,?,?,?,'0500000000','agent-x','2026-11-20','absent_checkout_denied',?)").bind(nid('al'), cafeId, school.id, studentId, T).run();
    return id;
  }
  const balanceOf = async (id) => (await global('SELECT balance_minor AS n FROM fushati_accounts WHERE id=?', id))[0]?.n;
  const tableCounts = async () => Object.fromEntries(await Promise.all(STEP_TABLES.filter((t) => !t.startsWith('khotwa_')).map(async (t) => [t, await count(t)])));

  // The world: school A's cafeteria has the seeded account plus these; school B's and the default school's cafeterias have only the seeded data.
  await addStudent(A, 'f1', 'أحمد خالد', '0501110001');
  await addStudent(A, 'f2', 'أحمد سالم', '0501110002');
  await addStudent(A, 'f3', 'ليلى ناصر', '0501110003');
  await DB.prepare('INSERT INTO fushati_menu_items(id,cafeteria_id,name,category,price_minor,active,available,created_by,created_at) VALUES(?,?,?,?,?,1,1,?,?)').bind('mi-1', cafe.a, 'ساندوتش جبن', 'عام', 300, 'agent-x', T).run();
  await DB.prepare('INSERT INTO fushati_menu_items(id,cafeteria_id,name,category,price_minor,active,available,created_by,created_at) VALUES(?,?,?,?,?,1,1,?,?)').bind('mi-2', cafe.a, 'عصير', 'عام', 200, 'agent-x', T).run();
  await DB.prepare("INSERT INTO fushati_stock_movements(id,menu_item_id,delta,reason,reference_id,actor_id,created_at) VALUES('sm-1','mi-1',5,'opening','open','agent-x',?)").bind(T).run();
  const f1 = await account(cafe.a, A, 'f1', {credit: 2500, receipt: 'receipts/f1', buy: 300, item: 'mi-1', alert: true});
  const f2 = await account(cafe.a, A, 'f2', {credit: 1000, receipt: 'receipts/f2'});
  const f3 = await account(cafe.a, A, 'f3');
  const ghost = await account(cafe.a, A, 'student-that-is-gone', {credit: 500, status: 'pending', receipt: 'receipts/ghost'});
  const seededAccount = 'acct-a';
  assert.equal(await balanceOf(f1), 2200);

  await check('only the system administrator reaches it; everyone else is stopped before anything is read', async () => {
    const cookies = {anonymous: '', 'deputy A': sessions.deputy.a, 'manager A': sessions.manager.a, 'parent A': sessions.parent.a, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent};
    const before = await tableCounts();
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/admin/fushati', {method: 'POST'})).allowed, false, who);
      const r = await admin({op: 'delete', target: {kind: 'cafeteria', id: cafe.a}, expect: {primary: 1, balanceMinor: 0}, confirmCode: CODE.a}, cookie);
      assert.ok([401, 403].includes(r.status) || r.status === 302 || r.status === 307, `${who} -> ${r.status}`);
      assert.ok(!r.text.includes(A.marker), `${who}: nothing about the cafeteria`);
    }
    for (const cookie of [sessions.admin.default, sessions.admin.a]) assert.equal((await gate(cookie, '/api/admin/fushati', {method: 'POST'})).allowed, true);
    assert.equal((await admin({op: 'overview'}, sessions.admin.default, {headers: {origin: 'https://evil.example'}})).status, 403);
    assert.deepEqual(await tableCounts(), before, 'nothing was touched');
  });

  await check('malformed requests are refused and change nothing', async () => {
    const before = await tableCounts();
    const bad = [
      {op: 'nope'}, {}, {op: 'preview'}, {op: 'preview', target: {kind: 'accounts', cafeteriaId: cafe.a}},
      {op: 'preview', target: {kind: 'accounts', cafeteriaId: cafe.a, ids: [f1], all: true}}, {op: 'preview', target: {kind: 'accounts', cafeteriaId: cafe.a, ids: []}},
      {op: 'preview', target: {kind: 'accounts', cafeteriaId: cafe.a, ids: ["x' OR '1'='1"]}}, {op: 'preview', target: {kind: 'cafeteria', id: cafe.a, extra: true}},
      {op: 'preview', target: {kind: 'school', id: A.id}}, {op: 'preview', target: {kind: 'menu', cafeteriaId: cafe.a, ids: []}}, {op: 'list', kind: 'users', cafeteriaId: cafe.a},
      {op: 'list', kind: 'accounts'}, {op: 'list', kind: 'accounts', cafeteriaId: cafe.a, page: -1},
    ];
    for (const body of bad) assert.equal((await admin(body)).status, 400, JSON.stringify(body));
    assert.equal((await admin({op: 'preview', target: {kind: 'cafeteria', id: 'no-such-cafeteria'}})).status, 404);
    assert.equal((await admin({op: 'preview', target: {kind: 'user', id: 'no-such-user'}})).status, 404);
    assert.equal((await serve(sessions.admin.default, '/api/admin/fushati', {method: 'POST', body: {op: 'overview', pad: 'x'.repeat(FUSHATI_LIMITS.body)}})).status, 413);
    assert.equal((await serve(sessions.admin.default, '/api/admin/fushati', {method: 'POST', body: 'op=overview', headers: {'content-type': 'text/plain'}})).status, 400);
    assert.deepEqual(await tableCounts(), before);
  });

  await check('the overview names every cafeteria of every school with what is in it, and the staff', async () => {
    const r = await admin({op: 'overview'});
    assert.equal(r.status, 200, r.text);
    const a = r.json.cafeterias.find((c) => c.id === cafe.a);
    assert.equal(a.schoolCode, CODE.a);
    assert.equal(a.accounts, 5, 'the seeded account and four more');
    assert.equal(a.balanceMinor, 5000 + 2200 + 1000, 'the pending transfer of the account without a student is not money in it yet');
    assert.equal(a.menuItems, 2 + 1);
    assert.equal(a.transfers, 1 + 3);
    assert.deepEqual(r.json.cafeterias.map((c) => c.id).sort(), [cafe.a, cafe.b, cafe.default].sort());
    assert.ok(r.json.users.some((u) => u.id === fushatiIds.admin1 && u.role === 'fushati_admin'));
    assert.ok(!r.text.includes('password') && !r.text.includes('token_hash'), 'no secret in the list');
  });

  await check('the account list shows the student of each account, finds them in any spelling, and says when the student is gone', async () => {
    const all = await admin({op: 'list', kind: 'accounts', cafeteriaId: cafe.a});
    assert.equal(all.json.total, 5);
    assert.ok(all.json.rows.some((row) => row.id === ghost && row.name === null), 'an account whose student was deleted is still listed');
    const row1 = all.json.rows.find((row) => row.id === f1);
    assert.equal(row1.name, 'أحمد خالد');
    assert.deepEqual([row1.balanceMinor, row1.transfers, row1.purchases], [2200, 1, 1]);
    const spelled = await admin({op: 'list', kind: 'accounts', cafeteriaId: cafe.a, q: 'احمد'});
    assert.deepEqual(spelled.json.rows.map((row) => row.id).sort(), [f1, f2].sort(), 'أحمد is found without the hamza');
    assert.equal((await admin({op: 'list', kind: 'accounts', cafeteriaId: cafe.a, q: '0501110003'})).json.rows[0].id, f3, 'by mobile');
    const menu = await admin({op: 'list', kind: 'menu', cafeteriaId: cafe.a});
    assert.deepEqual(menu.json.rows.map((row) => row.id).sort(), ['mi-1', 'mi-2', cafe.menu?.a ?? menu.json.rows.find((r) => r.name.endsWith(':menu')).id].sort());
    assert.equal((await admin({op: 'list', kind: 'accounts', cafeteriaId: cafe.b})).json.rows.every((row) => !row.name || !row.name.includes('Account')), true);
  });

  await check('a preview says what would go, the money in it and the files, and writes nothing', async () => {
    const before = await tableCounts();
    const r = await preview({kind: 'accounts', cafeteriaId: cafe.a, ids: [f1, f2]});
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.primary, 2);
    assert.equal(r.json.balanceMinor, 2200 + 1000);
    assert.equal(r.json.transfersMinor, 2500 + 1000, 'what parents paid in through approved transfers');
    assert.equal(r.json.files, 2, 'two bank receipts');
    assert.deepEqual(r.json.confirm, {type: 'school', expected: CODE.a});
    const lines = Object.fromEntries(r.json.lines.map((line) => [line.table, line.count]));
    assert.deepEqual(lines, {fushati_ledger: 3, fushati_purchases: 1, fushati_transfers: 2, fushati_attendance_alerts: 1, fushati_accounts: 2});
    assert.deepEqual(r.json.sample.sort(), ['أحمد خالد', 'أحمد سالم']);
    assert.deepEqual(await tableCounts(), before);
    assert.equal(deletedFiles.length, 0);
    assert.equal(await count('khotwa_admin_delete_audit', "operation LIKE 'delete-fushati:%'"), 0, 'a preview is not an attempt to delete');
  });

  await check('a wrong code, a stale count or a stale balance deletes nothing', async () => {
    const before = await tableCounts();
    const target = {kind: 'accounts', cafeteriaId: cafe.a, ids: [f1, f2]};
    assert.equal((await remove(target, {primary: 2, balanceMinor: 3200}, 'WRONG')).status, 400);
    assert.equal((await remove(target, {primary: 2, balanceMinor: 3200}, undefined)).status, 400);
    assert.equal((await remove(target, {primary: 2, balanceMinor: 3200}, '')).status, 400);
    assert.equal((await remove(target, {primary: 3, balanceMinor: 3200}, CODE.a)).status, 409, 'the count changed');
    assert.equal((await remove(target, {primary: 2, balanceMinor: 3000}, CODE.a)).status, 409, 'a parent topped up since the preview');
    assert.equal((await remove(target, undefined, CODE.a)).status, 409);
    assert.equal((await remove(target, {primary: '2', balanceMinor: 3200}, CODE.a)).status, 409);
    assert.equal((await remove({kind: 'accounts', cafeteriaId: cafe.a, ids: ['no-such-account']}, {primary: 0, balanceMinor: 0}, CODE.a)).status, 409, 'nothing to delete');
    assert.equal((await remove({kind: 'accounts', cafeteriaId: cafe.b, ids: [f1]}, {primary: 1, balanceMinor: 2200}, CODE.b)).status, 409, 'an account of another cafeteria is not found through this one');
    assert.deepEqual(await tableCounts(), before);
    assert.deepEqual(deletedFiles, []);
  });

  await check('a student blocked from deletion by a cafeteria account can be deleted once the account is deleted', async () => {
    const students = (ids) => serve(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'preview', schoolId: A.id, selection: {ids}, mode: 'empty-only'}}).then((r) => r.json());
    const blocked = await students(['f1']);
    assert.equal(blocked.willDelete, 0);
    assert.equal(blocked.skipped.fushati, 1, 'the student tool refuses a student with a cafeteria account');
  });

  await check('deleting accounts removes them with their ledger, purchases, transfers, alerts and receipt files, and nothing else', async () => {
    const before = await tableCounts();
    const otherSchools = {b: await count('fushati_accounts', 'cafeteria_id=?', cafe.b), d: await count('fushati_accounts', 'cafeteria_id=?', cafe.default)};
    const students = await count(`"${tbl(A, 'students')}"`);
    const r = await remove({kind: 'accounts', cafeteriaId: cafe.a, ids: [f1, f2]}, {primary: 2, balanceMinor: 3200}, ` ${CODE.a.toLowerCase()} `);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual([r.json.deleted, r.json.balanceMinor, r.json.files, r.json.filesFailed], [2, 3200, 2, 0]);
    assert.deepEqual(deletedFiles.sort(), ['receipts/f1', 'receipts/f2']);
    const after = await tableCounts();
    assert.deepEqual({
      accounts: before.fushati_accounts - after.fushati_accounts, ledger: before.fushati_ledger - after.fushati_ledger, purchases: before.fushati_purchases - after.fushati_purchases,
      transfers: before.fushati_transfers - after.fushati_transfers, alerts: before.fushati_attendance_alerts - after.fushati_attendance_alerts,
    }, {accounts: 2, ledger: 3, purchases: 1, transfers: 2, alerts: 1});
    for (const table of ['fushati_menu_items', 'fushati_inventory', 'fushati_stock_movements', 'fushati_cafeterias', 'fushati_users', 'fushati_assignments']) assert.equal(after[table], before[table], table);
    assert.ok(await balanceOf(seededAccount) === 5000 && await balanceOf(f3) === 0 && await balanceOf(ghost) === 0, 'the other accounts and their money are as they were');
    assert.equal(await count(`"${tbl(A, 'students')}"`), students, 'the students themselves are not deleted by this');
    assert.deepEqual({b: await count('fushati_accounts', 'cafeteria_id=?', cafe.b), d: await count('fushati_accounts', 'cafeteria_id=?', cafe.default)}, otherSchools);
    const audit = await global("SELECT operation, school_id, stage FROM khotwa_admin_delete_audit WHERE operation LIKE 'delete-fushati:%'");
    assert.deepEqual(audit.map((row) => [row.operation, row.school_id, row.stage]), [['delete-fushati:accounts', A.id, 'completed']]);
    assert.equal(await count('fushati_audit', "operation='admin-delete-accounts'"), 1);
  });

  await check('and then the student is deletable by the student tool', async () => {
    const r = await serve(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'preview', schoolId: A.id, selection: {ids: ['f1']}, mode: 'empty-only'}}).then((x) => x.json());
    assert.equal(r.willDelete, 1);
    assert.equal(r.skipped.fushati, 0);
  });

  await check('all the accounts that a search matches, minus the ones left out, are deleted in runs of at most 500', async () => {
    // School B's cafeteria gets 520 accounts for students nobody has listed (their names are gone), on top of its seeded one.
    await DB.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<520) INSERT INTO fushati_accounts(id,school_id,cafeteria_id,student_id,balance_minor,created_at) SELECT 'bulk-'||i, ?, ?, 'bulk-student-'||i, 0, ? FROM n").bind(B.id, cafe.b, T).run();
    const total = await count('fushati_accounts', 'cafeteria_id=?', cafe.b);
    assert.equal(total, 521);
    const target = {kind: 'accounts', cafeteriaId: cafe.b, all: true, exclude: ['acct-b', 'bulk-1']};
    const p = await preview(target);
    assert.equal(p.json.primary, 500, 'one run');
    assert.equal(p.json.later, 19, '519 matched, 500 in this run');
    const first = await remove(target, {primary: 500, balanceMinor: 0}, CODE.b);
    assert.equal(first.status, 200, first.text);
    assert.equal(first.json.later, 19);
    assert.equal(await count('fushati_accounts', 'cafeteria_id=?', cafe.b), 21);
    const second = await remove(target, {primary: 19, balanceMinor: 0}, CODE.b);
    assert.equal(second.status, 200, second.text);
    assert.deepEqual((await global('SELECT id FROM fushati_accounts WHERE cafeteria_id=? ORDER BY id', cafe.b)).map((row) => row.id), ['acct-b', 'bulk-1'], 'the two left out stay');
  });

  await check('without a private file store nothing is deleted when there are receipts, and a file that will not delete is counted, not hidden', async () => {
    const lone = await account(cafe.a, A, 'f3', {credit: 700, receipt: 'receipts/lone'}).catch(() => null);
    assert.equal(lone, null, 'one account per student and cafeteria');
    const g = await account(cafe.a, A, 'student-gone-2', {credit: 700, receipt: 'receipts/g2'});
    const before = await tableCounts();
    delete env.BUCKET;
    const target = {kind: 'accounts', cafeteriaId: cafe.a, ids: [g]};
    assert.equal((await remove(target, {primary: 1, balanceMinor: 700}, CODE.a)).status, 503);
    assert.deepEqual(await tableCounts(), before, 'the rows stay when the receipts cannot be deleted');
    store('fail');
    const r = await quiet(() => remove(target, {primary: 1, balanceMinor: 700}, CODE.a));
    assert.equal(r.status, 200, r.text);
    assert.deepEqual([r.json.files, r.json.filesFailed], [1, 1], 'the rows are gone; the one file that could not be deleted is said');
    assert.equal(await count('fushati_accounts', 'id=?', g), 0);
    store();
    // Without receipts a missing store does not matter.
    const plain = await account(cafe.a, A, 'student-gone-3');
    delete env.BUCKET;
    assert.equal((await remove({kind: 'accounts', cafeteriaId: cafe.a, ids: [plain]}, {primary: 1, balanceMinor: 0}, CODE.a)).status, 200);
    store();
  });

  await check('all or nothing: when the deletion cannot finish, nothing is half deleted', async () => {
    const g = await account(cafe.a, A, 'student-gone-4', {credit: 400, receipt: 'receipts/g4', buy: 100});
    const before = await tableCounts();
    const files = deletedFiles.length;
    await quiet(async () => {
      await DB.prepare("CREATE TRIGGER stop_account_delete BEFORE DELETE ON fushati_accounts BEGIN SELECT RAISE(ABORT, 'refused for the test'); END").run();
      try {
        const r = await remove({kind: 'accounts', cafeteriaId: cafe.a, ids: [g]}, {primary: 1, balanceMinor: 300}, CODE.a);
        assert.equal(r.status, 503, r.text);
      } finally { await DB.prepare('DROP TRIGGER stop_account_delete').run(); }
    });
    assert.deepEqual(await tableCounts(), before, 'the ledger, purchases and transfers were not deleted either');
    assert.equal(deletedFiles.length, files, 'no file was deleted');
    assert.equal(await count('khotwa_admin_delete_audit', "operation='delete-fushati:accounts' AND stage='requested'"), 1, 'the attempt that failed is on record, unfinished');
    const done = await remove({kind: 'accounts', cafeteriaId: cafe.a, ids: [g]}, {primary: 1, balanceMinor: 300}, CODE.a);
    assert.equal(done.status, 200, done.text);
  });

  await check('menu items are deleted with their stock, and the purchases that sold them keep what they sold', async () => {
    const purchasesBefore = await count('fushati_purchases');
    const sold = await account(cafe.a, A, 'student-gone-5', {credit: 1000, buy: 300, item: 'mi-1'});
    const p = await preview({kind: 'menu', cafeteriaId: cafe.a, ids: ['mi-1', 'mi-2']});
    assert.equal(p.status, 200, p.text);
    assert.equal(p.json.primary, 2);
    assert.equal(p.json.purchasesWithItems, 1, 'a past purchase sold mi-1');
    assert.deepEqual(Object.fromEntries(p.json.lines.map((line) => [line.table, line.count])), {fushati_stock_movements: 1, fushati_inventory: 2, fushati_menu_items: 2});
    const r = await remove({kind: 'menu', cafeteriaId: cafe.a, ids: ['mi-1', 'mi-2', 'not-in-this-cafeteria']}, {primary: 2, balanceMinor: 0}, CODE.a);
    assert.equal(r.status, 200, r.text);
    assert.equal(await count('fushati_menu_items', 'id IN (?,?)', 'mi-1', 'mi-2'), 0);
    assert.equal(await count('fushati_stock_movements', 'menu_item_id=?', 'mi-1'), 0);
    assert.equal(await count('fushati_inventory', 'menu_item_id IN (?,?)', 'mi-1', 'mi-2'), 0);
    assert.equal(await count('fushati_purchases'), purchasesBefore + 1, 'no purchase was deleted');
    assert.match((await global('SELECT items_json FROM fushati_purchases WHERE account_id=?', sold))[0].items_json, /"id":"mi-1"/);
    assert.equal(await count('fushati_menu_items', 'cafeteria_id=?', cafe.a), 1, 'the seeded item of the cafeteria stays');
    assert.equal(await count('fushati_menu_items', 'cafeteria_id=?', cafe.b), 1, 'another cafeteria keeps its menu');
  });

  await check('a staff account is deleted with its sign-in history, visits, invitations and subscription payments, and what it did stays', async () => {
    const user = fushatiIds.admin3, other = fushatiIds.admin2;
    await assign(user, cafe.a, ['*']);
    await assign(other, cafe.a, ['*']);
    await DB.prepare("INSERT INTO fushati_subscriptions(user_id,paid_until,exempt,note,updated_at,updated_by) VALUES(?,'2027-01-01',0,'','','')").bind(user).run();
    await DB.prepare("INSERT INTO fushati_subscriptions(user_id,paid_until,exempt,note,updated_at,updated_by) VALUES(?,'2027-01-01',0,'','','')").bind(other).run();
    for (const [uid, key] of [[user, 'subs/mine'], [other, 'subs/other']]) await DB.prepare("INSERT INTO fushati_subscription_payments(id,user_id,plan,quantity,price_minor,amount_minor,bank_reference,destination_iban,receipt_key,receipt_mime,created_at) VALUES(?,?,'monthly',1,5000,5000,?,?,?,'image/png',?)").bind(nid('sp'), uid, `ref-${uid}`, `SA-${uid}`, key, T).run();
    await DB.prepare('INSERT INTO fushati_invites(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)').bind(nid('inv'), user, `hash-${user}`, 9999999999, T).run();
    await DB.prepare("INSERT INTO fushati_visits(id,user_id,cafeteria_id,day_key,arrived_at,arrive_lat,arrive_lng,arrive_accuracy_m,arrive_distance_m,last_lat,last_lng,last_accuracy_m,last_seen_at,left_at,leave_reason) VALUES(?,?,?,'2026-11-20',?,1,1,5,5,1,1,5,?,?,'manual')").bind(nid('vi'), user, cafe.a, T, T, T).run();
    for (const uid of [user, other]) await DB.prepare("INSERT INTO khotwa_login_stamps(id,role,account_key,school_id,signed_in_at,day_key,channel) VALUES(?,'fushati_admin',?,'', ?,'2026-11-20','web')").bind(nid('ls'), uid, T).run();
    await DB.prepare("INSERT INTO fushati_menu_items(id,cafeteria_id,name,category,price_minor,active,available,created_by,created_at) VALUES('made-by-user',?,'صنف','عام',100,1,1,?,?)").bind(cafe.a, user, T).run();
    const name = (await global('SELECT full_name AS n FROM fushati_users WHERE id=?', user))[0].n;
    const otherStamps = await count('khotwa_login_stamps', 'account_key=?', other);
    const p = await preview({kind: 'user', id: user});
    assert.equal(p.status, 200, p.text);
    assert.deepEqual(p.json.confirm, {type: 'name', expected: name});
    assert.equal(p.json.files, 1);
    assert.deepEqual(Object.fromEntries(p.json.lines.map((line) => [line.table, line.count])), {fushati_visits: 1, fushati_invites: 1, fushati_assignments: 1, fushati_subscription_payments: 1, fushati_subscriptions: 1, khotwa_login_stamps: 2, fushati_users: 1}); // 2 stamps: the real sign-in of the harness and the one added here
    const before = await tableCounts();
    assert.equal((await remove({kind: 'user', id: user}, {primary: 1, balanceMinor: 0}, 'someone else')).status, 400);
    assert.equal((await remove({kind: 'user', id: user}, {primary: 1, balanceMinor: 0}, CODE.a)).status, 400, 'a school code is not how a person is confirmed');
    assert.deepEqual(await tableCounts(), before);
    const files = deletedFiles.length;
    const r = await remove({kind: 'user', id: user}, {primary: 1, balanceMinor: 0}, `  ${name.toUpperCase()}  `);
    assert.equal(r.status, 200, r.text);
    for (const [table, column] of [['fushati_users', 'id'], ['fushati_assignments', 'user_id'], ['fushati_subscriptions', 'user_id'], ['fushati_subscription_payments', 'user_id'], ['fushati_invites', 'user_id'], ['fushati_visits', 'user_id'], ['khotwa_login_stamps', 'account_key']]) assert.equal(await count(table, `${column}=?`, user), 0, table);
    assert.deepEqual(deletedFiles.slice(files), ['subs/mine']);
    for (const [table, column] of [['fushati_users', 'id'], ['fushati_assignments', 'user_id'], ['fushati_subscriptions', 'user_id'], ['fushati_subscription_payments', 'user_id']]) assert.equal(await count(table, `${column}=?`, other), 1, `${table} of another person`);
    assert.equal(await count('khotwa_login_stamps', 'account_key=?', other), otherStamps, 'the sign-in history of another person');
    assert.equal(await count('fushati_menu_items', 'id=?', 'made-by-user'), 1, 'what the person created stays');
    assert.equal((await serve(sessions.fushatiAdmin3, '/api/fushati', {method: 'POST', body: {op: 'bootstrap'}})).status === 200, false, 'the deleted person can no longer use the cafeteria');
  });

  await check('deleting a cafeteria removes everything under it, including money records the cafeteria screens refuse to delete, and nothing of another cafeteria', async () => {
    // The cafeteria's own screen refuses: it has money records.
    const refused = await serve(sessions.admin.default, '/api/fushati', {method: 'POST', body: {op: 'delete-cafeteria', data: {id: cafe.default}}});
    assert.equal(refused.status, 409, await refused.clone().text());
    const before = await tableCounts();
    const mine = async (table, where) => count(table, where, cafe.default);
    const inside = {
      accounts: await mine('fushati_accounts', 'cafeteria_id=?'), transfers: await mine('fushati_transfers', 'cafeteria_id=?'), purchases: await mine('fushati_purchases', 'cafeteria_id=?'),
      menu: await mine('fushati_menu_items', 'cafeteria_id=?'),
    };
    assert.ok(inside.accounts > 0 && inside.transfers > 0 && inside.purchases > 0 && inside.menu > 0);
    await assign(fushatiIds.agent1, cafe.default, ['pos']);
    const p = await preview({kind: 'cafeteria', id: cafe.default});
    assert.equal(p.status, 200, p.text);
    assert.equal(p.json.primary, 1);
    assert.deepEqual(p.json.confirm, {type: 'school', expected: CODE.main});
    assert.equal(p.json.balanceMinor, 5000);
    assert.equal(p.json.files, 1);
    assert.equal((await remove({kind: 'cafeteria', id: cafe.default}, {primary: 1, balanceMinor: 5000}, CODE.a)).status, 400, "another school's code does not confirm");
    const files = deletedFiles.length;
    const r = await remove({kind: 'cafeteria', id: cafe.default}, {primary: 1, balanceMinor: 5000}, CODE.main);
    assert.equal(r.status, 200, r.text);
    for (const [table, column] of [['fushati_cafeterias', 'id'], ['fushati_accounts', 'cafeteria_id'], ['fushati_transfers', 'cafeteria_id'], ['fushati_purchases', 'cafeteria_id'], ['fushati_menu_items', 'cafeteria_id'], ['fushati_assignments', 'cafeteria_id'], ['fushati_attendance_alerts', 'cafeteria_id'], ['fushati_visits', 'cafeteria_id']]) assert.equal(await count(table, `${column}=?`, cafe.default), 0, table);
    assert.equal(await count('fushati_ledger', 'account_id=?', 'acct-default'), 0);
    assert.equal(await count('fushati_stock_movements', 'menu_item_id=?', cafe.menu?.default ?? 'x'), 0);
    assert.equal(deletedFiles.length, files + 1);
    const after = await tableCounts();
    assert.equal(after.fushati_cafeterias, before.fushati_cafeterias - 1);
    assert.equal(after.fushati_accounts, before.fushati_accounts - inside.accounts);
    assert.equal(await count('fushati_cafeterias', 'id IN (?,?)', cafe.a, cafe.b), 2, 'the other cafeterias are there');
    assert.ok(await balanceOf(seededAccount) === 5000, 'and so is the money in them');
    assert.equal(await count('fushati_users', 'id=?', fushatiIds.agent1), 1, 'staff accounts stay; only their assignment to it goes');
    assert.equal(await count('khotwa_schools', 'id=?', MAIN.id), 1, 'the school is not touched');
    assert.equal(await count('khotwa_admin_delete_audit', "operation='delete-fushati:cafeteria' AND stage='completed'"), 1);
  });

  await check('a school with a cafeteria cannot be deleted; once its cafeteria is deleted here, it can', async () => {
    const deleteSchool = () => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: CODE.b.toUpperCase()}}});
    // The school route upper-cases what is typed, so the harness's lower-case code is made upper-case for this check.
    await DB.prepare('UPDATE khotwa_schools SET code=upper(code) WHERE id=?').bind(B.id).run();
    const blocked = await deleteSchool();
    assert.equal(blocked.status, 409, await blocked.clone().text());
    assert.equal(await count('khotwa_schools', 'id=? AND active=1', B.id), 1, 'the refused attempt did not disable the school');
    const r = await remove({kind: 'cafeteria', id: cafe.b}, {primary: 1, balanceMinor: await balanceOf('acct-b')}, CODE.b);
    assert.equal(r.status, 200, r.text);
    assert.equal(await count('fushati_cafeterias', 'school_id=?', B.id), 0);
    assert.equal(await count('fushati_accounts', 'school_id=?', B.id), 0);
    // The school's evidence files are kept outside the database; the seeded row names one, which the fake store accepts.
    const done = await deleteSchool();
    assert.equal(done.status, 200, await done.clone().text());
    assert.equal(await count('khotwa_schools', 'id=?', B.id), 0);
  });

  console.log(`Fushati delete: ${checks} checks passed`);
} finally {
  await harness.close?.();
}
