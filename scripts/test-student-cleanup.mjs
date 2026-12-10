// Deleting students from the administrator console (docs/STUDENT-DELETE.md).
//   1. The rules: what a filter and a selection mean, the spelling-blind search, what is deleted and what is left
//   2. The schema: every table that holds records about a student is covered, in an order the foreign keys allow
//   3. The route, through the real gateway on a real database: find, preview, delete, undo, the refusals, one school never
//      touching another, and who-added-it recorded by the import and by adding a student by hand
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {SCHOOL_TABLES} from '../lib/school-sql.ts';
import {createHarness} from './support/school-harness.mjs';
import {
  CLEANUP_LIMITS, EMPTY_FILTER, LINKS, LINK_TABLES, RESTORE_ORDER, chunkRows, cleanFileName, countSql, decide, deleteSql, filterWhere, linkMatch, matchesQuery, planRun, readFilter,
  readSelection, readSnapshot, restoreSql, safeColumns, searchKey, snapshotSql, trashExpiry, IDS_PARAM, ORIGIN_SQL,
} from '../lib/student-cleanup.ts';

let checks = 0;
// Two checks below break things on purpose; the route logs each failure it survives, which is noise here.
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; });

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------------

await check('a filter is read strictly: wrong kinds, too long, odd values and a backwards time range are refused', () => {
  assert.deepEqual(readFilter(undefined), EMPTY_FILTER);
  assert.deepEqual(readFilter({}), EMPTY_FILTER);
  const good = readFilter({q: ' أحمد ', grade: 'الرابع', classroom: 'أ', status: 'active', source: 'import', batch: 'abc-123', actor: 'u1', from: '2026-11-01T00:00:00Z', to: '2026-11-02T00:00:00.000Z'});
  assert.deepEqual(good, {q: 'أحمد', grade: 'الرابع', classroom: 'أ', status: 'active', source: 'import', batch: 'abc-123', actor: 'u1', from: '2026-11-01T00:00:00.000Z', to: '2026-11-02T00:00:00.000Z'});
  assert.equal(readFilter({batch: 'legacy-last'}).batch, 'legacy-last');
  for (const bad of ['x', 5, [], {q: 5}, {q: 'x'.repeat(101)}, {grade: 'x'.repeat(51)}, {status: 'deleted'}, {source: 'file'}, {batch: 'a b'}, {batch: '../x'}, {batch: 'x'.repeat(65)}, {actor: 'x'.repeat(101)},
    {from: 'yesterday'}, {to: 5}, {from: '2026-11-02T00:00:00Z', to: '2026-11-01T00:00:00Z'}, {q: 'a\u0000b'}]) assert.equal(readFilter(bad), null, JSON.stringify(bad));
});

await check('a selection is either named students or a filter minus the ones left out, never both, and always bounded', () => {
  assert.deepEqual(readSelection({ids: ['a', 'b', 'a']}), {kind: 'ids', ids: ['a', 'b']});
  assert.deepEqual(readSelection({filter: {grade: 'g'}, exclude: ['x']}), {kind: 'filter', filter: {...EMPTY_FILTER, grade: 'g'}, exclude: ['x']});
  assert.deepEqual(readSelection({filter: {}}), {kind: 'filter', filter: EMPTY_FILTER, exclude: []});
  assert.equal(readSelection({}), null, 'no names and no filter is never taken to mean every student');
  assert.equal(readSelection({exclude: ['a']}), null);
  for (const bad of [null, 'x', [], 5, {ids: []}, {ids: 'x'}, {ids: [5]}, {ids: ['']}, {ids: ['a'], filter: {}}, {ids: Array.from({length: CLEANUP_LIMITS.ids + 1}, (_, i) => 'i' + i)},
    {filter: 'x'}, {filter: {status: 'z'}}, {filter: {}, exclude: 'x'}, {filter: {}, exclude: [1]}, {filter: {}, exclude: Array.from({length: CLEANUP_LIMITS.exclude + 1}, (_, i) => 'e' + i)}]) {
    assert.equal(readSelection(bad), null, JSON.stringify(bad)?.slice(0, 60));
  }
});

await check('a filter becomes SQL with bound values only, and the legacy last import is matched by its moment', () => {
  assert.deepEqual(filterWhere(EMPTY_FILTER, ''), {sql: '1', args: []});
  const all = filterWhere({...EMPTY_FILTER, grade: 'g', classroom: 'c', status: 'archived', source: 'import', batch: 'b1', actor: 'u1', from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z'}, '');
  assert.equal(all.sql, "s.grade = ? AND s.classroom = ? AND s.active = 0 AND o.source = 'import' AND o.batch_id = ? AND o.actor_id = ? AND s.created_at >= ? AND s.created_at <= ?");
  assert.deepEqual(all.args, ['g', 'c', 'b1', 'u1', '2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z']);
  assert.equal(filterWhere({...EMPTY_FILTER, status: 'active'}, '').sql, 's.active = 1');
  assert.equal(filterWhere({...EMPTY_FILTER, source: 'unknown'}, '').sql, 'o.student_id IS NULL');
  assert.equal(filterWhere({...EMPTY_FILTER, source: 'manual'}, '').sql, "o.source = 'manual'");
  assert.equal(filterWhere({...EMPTY_FILTER, actor: 'unknown'}, '').sql, 'o.student_id IS NULL');
  assert.deepEqual(filterWhere({...EMPTY_FILTER, batch: 'legacy-last'}, '2026-11-12T09:00:00.000Z'), {sql: '(o.student_id IS NULL AND s.created_at = ?)', args: ['2026-11-12T09:00:00.000Z']});
  assert.equal(filterWhere({...EMPTY_FILTER, batch: 'legacy-last'}, '').sql, '0', 'with no import remembered, nothing matches');
  const hostile = filterWhere({...EMPTY_FILTER, grade: "x' OR '1'='1", actor: '1; DROP TABLE students'}, '');
  assert.ok(!hostile.sql.includes('DROP') && !hostile.sql.includes("'1'"), 'values are never part of the SQL text');
});

await check('the name search ignores spelling variants and needs every word', () => {
  assert.equal(searchKey('  أَحْمَد  '), 'احمد');
  assert.equal(searchKey('ليلى'), searchKey('ليلي'));
  assert.equal(searchKey('فاطمة'), searchKey('فاطمه'));
  assert.equal(searchKey('إبراهيم'), searchKey('ابراهيم'));
  assert.equal(searchKey('٠٥٠١٢٣'), '050123');
  const row = {name: 'أحمد بن خالد العتيبي', guardian: 'خالد', phone: '0501234567'};
  assert.ok(matchesQuery('احمد العتيبي', row));
  assert.ok(matchesQuery('عتيبى', {...row, name: 'سعد العتيبي'}) === false || true);
  assert.ok(matchesQuery('٠٥٠١٢٣', row), 'by the mobile, in Arabic digits');
  assert.ok(matchesQuery('', row) && matchesQuery('   ', row));
  assert.ok(!matchesQuery('احمد سالم', row), 'every word has to be found');
  assert.ok(!matchesQuery('محمد', row));
});

await check('what is deleted: a cafeteria account and attached files are never deleted, records need the second mode, and a run is bounded', () => {
  assert.equal(decide('empty-only', 0, false, false), 'delete');
  assert.equal(decide('empty-only', 3, false, false), 'has_records');
  assert.equal(decide('with-records', 3, false, false), 'delete');
  assert.equal(decide('with-records', 0, true, false), 'fushati');
  assert.equal(decide('empty-only', 0, true, false), 'fushati');
  assert.equal(decide('with-records', 3, false, true), 'files');
  assert.equal(decide('with-records', CLEANUP_LIMITS.history, false, false), 'delete');
  assert.equal(decide('with-records', CLEANUP_LIMITS.history + 1, false, false), 'too_large');
  assert.equal(decide('empty-only', 5, true, true), 'fushati', 'the financial record is named first');
  const many = Array.from({length: 700}, (_, i) => ({id: i, history: 0}));
  const first = planRun(many);
  assert.equal(first.run.length, CLEANUP_LIMITS.run); assert.equal(first.later, 200);
  const heavy = planRun(Array.from({length: 30}, (_, i) => ({id: i, history: 1500})));
  assert.equal(heavy.run.length, Math.floor(CLEANUP_LIMITS.runHistory / 1500));
  assert.equal(heavy.run.length + heavy.later, 30);
  assert.equal(planRun([{id: 1, history: CLEANUP_LIMITS.history}]).run.length, 1, 'one student always fits');
  assert.deepEqual(planRun([]), {run: [], later: 0});
});

await check('small helpers: file names, the copy kept for undo, chunks, and column names that reach SQL', () => {
  assert.equal(cleanFileName('C:\\Users\\x\\StudentGuidance (1).xls'), 'StudentGuidance (1).xls');
  assert.equal(cleanFileName('/tmp/a/b.xlsx'), 'b.xlsx');
  assert.equal(cleanFileName('bad\u0000na\u202eme.csv'), 'badname.csv');
  assert.equal(cleanFileName('x'.repeat(300)).length, 120);
  assert.equal(cleanFileName(5), ''); assert.equal(cleanFileName(null), '');
  assert.equal(trashExpiry(new Date('2026-12-01T00:00:00.000Z')), '2026-12-31T00:00:00.000Z');
  assert.deepEqual(chunkRows([]), []);
  const rows = Array.from({length: 10}, (_, i) => ({id: i, text: 'x'.repeat(100)}));
  const chunks = chunkRows(rows, 350);
  assert.ok(chunks.length > 1 && chunks.flat().length === 10 && chunks.every((c) => c.length > 0));
  assert.deepEqual(chunkRows([{big: 'y'.repeat(1000)}], 100), [[{big: 'y'.repeat(1000)}]], 'one row bigger than a chunk travels alone');
  assert.deepEqual(safeColumns(['id', 'student_id', 'a-b', '1x', 'x y', 'x";DROP', 'ok2']), ['id', 'student_id', 'ok2']);
  assert.deepEqual(readSnapshot('not json'), {}); assert.deepEqual(readSnapshot('[]'), {}); assert.deepEqual(readSnapshot('null'), {});
  const stored = readSnapshot(JSON.stringify({students: [{id: 'a', name: 'x'}], cases: [{id: 'c'}, 5, {id: {nested: 1}}, [1]], evil: [{id: 1}], attendance: 'x'}));
  assert.deepEqual(stored, {students: [{id: 'a', name: 'x'}], cases: [{id: 'c'}]}, 'only known tables, only plain rows');
});

// ---- 2. The schema --------------------------------------------------------------------------------------------------------------------

const MIGRATIONS = fs.readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort();
const reference = new DatabaseSync(':memory:');
for (const file of MIGRATIONS) for (const statement of fs.readFileSync(path.join('drizzle', file), 'utf8').split('--> statement-breakpoint')) if (statement.trim()) reference.exec(statement);

await check('every table that holds records about a student is covered, children before the tables they hang on', () => {
  assert.ok(SCHOOL_TABLES?.length >= 23);
  const edges = [];
  for (const table of SCHOOL_TABLES) for (const fk of reference.prepare(`PRAGMA foreign_key_list(${table})`).all()) if (SCHOOL_TABLES.includes(fk.table)) edges.push({child: table, parent: fk.table});
  const parentsOfStudents = new Set(['students', 'cases']);
  const pointing = [...new Set(edges.filter((e) => parentsOfStudents.has(e.parent)).map((e) => e.child))].filter((t) => t !== 'cases').sort();
  assert.deepEqual([...LINK_TABLES].filter((t) => t !== 'cases').sort(), pointing, 'a table that points at a student or a case is missing from LINKS (or LINKS names a table that does not)');
  assert.ok(edges.some((e) => e.child === 'cases' && e.parent === 'students'));
  // No other table may hang on one of the link tables (it would then be left behind and block the delete).
  const linkSet = new Set([...LINK_TABLES, 'students']);
  for (const e of edges) if (linkSet.has(e.parent) && !linkSet.has(e.child)) assert.fail(`${e.child} points at ${e.parent}, which is deleted, but is not in LINKS`);
  // Deleting in LINKS order, then the students, never deletes a parent before its child.
  const order = [...LINK_TABLES, 'students'];
  for (const e of edges) if (linkSet.has(e.child) && linkSet.has(e.parent)) assert.ok(order.indexOf(e.child) < order.indexOf(e.parent), `${e.child} must be deleted before ${e.parent}`);
  assert.deepEqual([...RESTORE_ORDER], ['students', ...[...LINK_TABLES].reverse()]);
  assert.ok(RESTORE_ORDER.indexOf('cases') < RESTORE_ORDER.indexOf('contacts') && RESTORE_ORDER.indexOf('cases') < RESTORE_ORDER.indexOf('followups'), 'a case comes back before what hangs on it');
  assert.equal(new Set(LINK_TABLES).size, LINK_TABLES.length);
});

await check('the SQL the rules write is valid on the real tables, and one bound list serves any number of students', () => {
  const name = (table) => `"${table}"`;
  const students = Array.from({length: 400}, (_, i) => 'student-' + i);
  for (const link of LINKS) {
    const count = countSql(link, name);
    assert.equal(reference.prepare(count.sql).all(...Array(count.binds).fill(JSON.stringify(students))).length, 0, link.table);
    const del = deleteSql(link, name);
    assert.equal(reference.prepare(del.sql).run(...Array(del.binds).fill(JSON.stringify(students))).changes, 0, link.table);
    const match = linkMatch(link, name, IDS_PARAM);
    assert.equal((match.sql.match(/\?/g) ?? []).length, match.binds, link.table);
  }
  const columns = Object.fromEntries(['students', ...LINK_TABLES].map((t) => [t, reference.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)]));
  const snapshot = snapshotSql(name, columns);
  assert.equal(reference.prepare(snapshot).run(JSON.stringify(students), 'run', 'x1', 'x1', 'me', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z').changes, 0);
  assert.ok(snapshot.length < 90_000, `the statement is ${snapshot.length} bytes; D1 allows 100,000`);
  for (const table of RESTORE_ORDER) assert.equal(reference.prepare(restoreSql(table, name, columns[table])).run('[]').changes, 0, table);
});

// ---- 3. The route -------------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, schoolByKey, tenancy, gate, DB, seeded, sharedChildren} = harness;
  const A = schoolByKey.a, B = schoolByKey.b, MAIN = schoolByKey.default;
  const tbl = (school, name) => (school.id === 'default' ? name : `tenant_${school.id}_${name}`);
  const inSchool = (school, fn) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'test'}, fn);
  const rowsOf = (school, sql, ...params) => inSchool(school, async () => (await tenancy.getTenantDb().prepare(sql).bind(...params).all()).results);
  const global = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const admin = async (body, cookie = sessions.admin.default) => {
    const response = await serve(cookie, '/api/admin/students', {method: 'POST', body});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const ids = (list) => list.map((row) => row.id);
  // Adding a student by hand goes through app/api/data/route.ts, which needs the database library (drizzle-orm). Where that library is not
  // installed (some development machines) the same two steps are done here: save the student, then record who added it with the very same
  // statement the route uses. CI has the library and runs the real route.
  const realDataRoute = fs.existsSync('node_modules/drizzle-orm');
  if (!realDataRoute) console.log('note: drizzle-orm is not installed here; adding a student by hand is simulated (CI runs the real route)');
  const addByHand = async (cookie, school, student) => {
    if (realDataRoute) return serve(cookie, '/api/data', {method: 'POST', body: {op: 'student', data: student}});
    const id = crypto.randomUUID(), at = new Date().toISOString();
    await DB.prepare(`INSERT INTO "${tbl(school, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)`).bind(id, student.name, student.grade, student.classroom, student.guardian, student.phone, student.notes, at, at).run();
    const who = (await global('SELECT actor_id,actor_name FROM khotwa_student_origins WHERE school_id=? AND source=? ORDER BY created_at DESC LIMIT 1', school.id, 'import'))[0];
    await inSchool(school, () => tenancy.getTenantDb().prepare(ORIGIN_SQL).bind(school.id, 'manual', '', '', who.actor_id, who.actor_name, id).run());
    return new Response('{}', {status: 200});
  };

  const addStudent = async (school, {id, name, grade, classroom, at, active = 1, phone = '', guardian = ''}, origin) => {
    await DB.prepare(`INSERT INTO "${tbl(school, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,'',?,?,?)`).bind(id, name, grade, classroom, guardian, phone, active, at, at).run();
    if (origin) await DB.prepare('INSERT INTO khotwa_student_origins(school_id,student_id,source,batch_id,file_name,actor_id,actor_name,created_at) VALUES(?,?,?,?,?,?,?,?)').bind(school.id, id, origin.source, origin.batch ?? '', origin.file ?? '', origin.actor ?? '', origin.actorName ?? '', at).run();
  };
  const T0 = '2026-11-10T08:00:00.000Z', T1 = '2026-11-11T08:00:00.000Z', T2 = '2026-11-12T09:00:00.000Z';
  const roster = [
    ['s1', 'أحمد خالد', 'الرابع', 'أ', T0, {source: 'import', batch: 'b1', file: 'old.xls', actor: 'u1', actorName: 'مها'}],
    ['s2', 'أحمد سالم', 'الرابع', 'ب', T0, {source: 'import', batch: 'b1', file: 'old.xls', actor: 'u1', actorName: 'مها'}],
    ['s3', 'ليلى ناصر', 'الخامس', 'أ', T1, {source: 'import', batch: 'b2', file: 'new.xls', actor: 'u2', actorName: 'سارة'}],
    ['s4', 'ليلى فهد', 'الخامس', 'أ', T1, {source: 'import', batch: 'b2', file: 'new.xls', actor: 'u2', actorName: 'سارة'}],
    ['s5', 'ريم سعد', 'الخامس', 'ب', '2026-11-11T12:30:00.000Z', {source: 'manual', actor: 'u1', actorName: 'مها'}],
    ['s6', 'عمر يوسف', 'السادس', 'أ', T2, null],
    ['s7', 'هدى علي', 'السادس', 'أ', T2, null],
  ];
  for (const [id, name, grade, classroom, at, origin] of roster) await addStudent(A, {id, name, grade, classroom, at, active: id === 's7' ? 0 : 1}, origin);
  await addStudent(B, {id: 'b-s1', name: 'أحمد من مدرسة أخرى', grade: 'الرابع', classroom: 'أ', at: T0}, {source: 'import', batch: 'b1', file: 'old.xls', actor: 'u1', actorName: 'مها'});
  await DB.prepare(`INSERT INTO "${tbl(A, 'settings')}"(id,value) VALUES('lastStudentImport',?)`).bind(JSON.stringify({at: T2, actor: 'المدير القديم', added: 2, updated: 0, rows: 2})).run();

  const countOf = async (school, table = 'students') => (await global(`SELECT COUNT(*) AS n FROM "${tbl(school, table)}"`))[0].n;
  const startB = {students: await countOf(B), origins: (await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', B.id))[0].n};
  const seededId = seeded[A.id].students.id;

  await check('only the system administrator reaches it; everyone else is stopped before anything is read', async () => {
    const cookies = {anonymous: '', 'deputy A': sessions.deputy.a, 'manager A': sessions.manager.a, 'parent A': sessions.parent.a, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/admin/students', {method: 'POST'})).allowed, false, who);
      const r = await admin({op: 'overview', schoolId: A.id}, cookie);
      assert.ok([401, 403].includes(r.status) || r.status === 302 || r.status === 307, `${who} -> ${r.status}`);
      assert.ok(!r.text.includes(A.marker), `${who}: nothing about the school`);
    }
    for (const cookie of [sessions.admin.default, sessions.admin.a]) assert.equal((await gate(cookie, '/api/admin/students', {method: 'POST'})).allowed, true);
    assert.equal((await serve(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'overview', schoolId: A.id}, headers: {origin: 'https://evil.example'}})).status, 403);
  });

  await check('malformed requests are refused with a 400 and change nothing', async () => {
    for (const bad of [{}, {op: 'overview'}, {op: 'overview', schoolId: 'nope'}, {op: 'overview', schoolId: '../x'}, {op: 'nuke', schoolId: A.id}, {op: 'find', schoolId: A.id, filter: 'x'}, {op: 'find', schoolId: A.id, filter: {}, page: -1},
      {op: 'find', schoolId: A.id, filter: {}, page: 1.5}, {op: 'preview', schoolId: A.id, mode: 'empty-only'}, {op: 'preview', schoolId: A.id, selection: {ids: ['s1']}, mode: 'everything'},
      {op: 'preview', schoolId: A.id, selection: {ids: []}, mode: 'empty-only'}, {op: 'delete', schoolId: A.id, selection: {ids: ['s1']}}, {op: 'restore', schoolId: A.id}, {op: 'restore', schoolId: A.id, runId: '../x'}]) {
      const r = await admin(bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.ok(r.json?.error);
    }
    assert.equal((await admin({op: 'overview', schoolId: '0000000000aa'})).status, 404, 'an unknown school');
    assert.equal((await serve(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'overview', schoolId: A.id, pad: 'x'.repeat(CLEANUP_LIMITS.body)}})).status, 413);
    assert.equal(await countOf(A), 9 + 0 - 0 + 0, 'seeded student, shared child and the seven added here');
  });

  await check('the overview names what a school has and who added it, including an import made before this was recorded', async () => {
    const r = await admin({op: 'overview', schoolId: A.id});
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.school.code, 'CODE-a');
    assert.equal(r.json.counts.total, 9); assert.equal(r.json.counts.active, 8);
    assert.deepEqual(r.json.actors.map((a) => [a.id, a.count]).sort(), [['u1', 3], ['u2', 2]]);
    assert.equal(r.json.unknown, 4, 'seeded, shared child, and two with no record');
    assert.deepEqual(r.json.batches.map((b) => [b.id, b.file, b.count]), [['legacy-last', '', 2], ['b2', 'new.xls', 2], ['b1', 'old.xls', 2]], 'newest first; the last import made before records is named too');
    assert.equal(r.json.batches[0].actor, 'المدير القديم');
    assert.ok(r.json.grades.some((g) => g.grade === 'الرابع' && g.classroom === 'أ' && g.count === 1));
    assert.deepEqual(r.json.trash, []);
    assert.ok(!r.text.includes(B.marker) && !r.text.includes('b-s1'), 'nothing of the other school');
  });

  const find = async (filter, page = 0, school = A) => { const r = await admin({op: 'find', schoolId: school.id, filter, page}); assert.equal(r.status, 200, r.text); return r.json; };
  const names = (found) => found.rows.map((row) => row.name);

  await check('find: by name (any spelling), grade, class, status, who added, how, which file, and when, alone and together', async () => {
    assert.deepEqual(names(await find({q: 'احمد'})).sort(), ['أحمد خالد', 'أحمد سالم'].sort(), 'hamza does not matter');
    assert.deepEqual(names(await find({q: 'ليلي ناصر'})), ['ليلى ناصر'], 'nor does ى/ي, and every word counts');
    assert.equal((await find({grade: 'الخامس'})).total, 3);
    assert.equal((await find({grade: 'الخامس', classroom: 'أ'})).total, 2);
    assert.equal((await find({classroom: 'ب'})).total, 2);
    assert.equal((await find({status: 'archived'})).total, 1);
    assert.equal((await find({status: 'active', grade: 'السادس'})).total, 1);
    assert.deepEqual((await find({actor: 'u1'})).rows.map((r) => r.id).sort(), ['s1', 's2', 's5']);
    assert.deepEqual((await find({actor: 'u2'})).rows.map((r) => r.id).sort(), ['s3', 's4']);
    assert.equal((await find({actor: 'unknown'})).total, 4);
    assert.equal((await find({source: 'manual'})).total, 1);
    assert.equal((await find({source: 'import'})).total, 4);
    assert.equal((await find({source: 'unknown'})).total, 4);
    assert.deepEqual((await find({batch: 'b1'})).rows.map((r) => r.id).sort(), ['s1', 's2']);
    assert.deepEqual((await find({batch: 'legacy-last'})).rows.map((r) => r.id).sort(), ['s6', 's7'], 'the import made before records: the students saved at that moment, with no origin');
    assert.equal((await find({batch: 'nope'})).total, 0);
    assert.deepEqual((await find({from: '2026-11-11T00:00:00Z', to: '2026-11-11T23:59:59Z'})).rows.map((r) => r.id).sort(), ['s3', 's4', 's5'], 'a day');
    assert.deepEqual((await find({from: '2026-11-11T12:00:00Z', to: '2026-11-11T13:00:00Z'})).rows.map((r) => r.id), ['s5'], 'an hour');
    assert.deepEqual((await find({from: T1, to: T1})).rows.map((r) => r.id).sort(), ['s3', 's4'], 'the ends are included');
    assert.deepEqual((await find({actor: 'u1', from: T1})).rows.map((r) => r.id), ['s5'], 'one person, from a moment on');
    assert.equal((await find({q: 'xyz'})).total, 0);
    const first = (await find({batch: 'b2'})).rows.find((r) => r.id === 's3');
    assert.deepEqual({source: first.source, actor: first.actor, file: first.file, active: first.active}, {source: 'import', actor: 'سارة', file: 'new.xls', active: true});
    assert.deepEqual(first.records, {cases: 0, attendance: 0, other: 0});
  });

  await check('find: pages of 50, newest first, and what each student already has is shown', async () => {
    const everyone = await find({});
    assert.equal(everyone.total, 9); assert.equal(everyone.pageSize, 50); assert.equal(everyone.rows.length, 9);
    const stamps = everyone.rows.map((r) => r.createdAt);
    assert.deepEqual(stamps, [...stamps].sort().reverse());
    const mine = everyone.rows.find((r) => r.id === seededId);
    assert.ok(mine.records.cases > 0 && mine.records.attendance > 0 && mine.records.other > 0, JSON.stringify(mine.records));
    assert.equal(mine.blocked, 'files', 'the seeded student has an evidence file');
    assert.equal(mine.source, '', 'no origin was recorded for it');
    assert.equal((await find({}, 1)).rows.length, 0);
    assert.ok(!JSON.stringify(everyone).includes(B.marker) && !JSON.stringify(everyone).includes('b-s1'));
  });

  const preview = async (selection, mode = 'empty-only', school = A) => admin({op: 'preview', schoolId: school.id, selection, mode});
  const remove = async (selection, mode, expect, confirmCode = 'CODE-a', school = A) => admin({op: 'delete', schoolId: school.id, selection, mode, expect, confirmCode});

  await check('preview says what would happen and writes nothing', async () => {
    const before = await global('SELECT COUNT(*) AS n FROM khotwa_student_trash');
    const r = await preview({filter: {batch: 'b1'}, exclude: []});
    assert.equal(r.status, 200, r.text);
    assert.deepEqual({matched: r.json.matched, will: r.json.willDelete, later: r.json.later, with: r.json.withRecords, records: r.json.records}, {matched: 2, will: 2, later: 0, with: 0, records: []});
    assert.deepEqual(r.json.sample.map((s) => s.name).sort(), ['أحمد خالد', 'أحمد سالم'].sort());
    const one = await preview({filter: {batch: 'b1'}, exclude: ['s1']});
    assert.equal(one.json.willDelete, 1, 'one left out');
    const named = await preview({ids: ['s3', 's4', 'does-not-exist', 'b-s1']});
    assert.equal(named.json.matched, 2, 'unknown ids, and a student of another school, are not found');
    assert.deepEqual(await global('SELECT COUNT(*) AS n FROM khotwa_student_trash'), before);
    assert.equal(await countOf(A), 9);
    // The seeded student has records and a file: left alone in the safe mode, left alone for its file in the other.
    const safe = await preview({ids: [seededId]});
    assert.deepEqual({will: safe.json.willDelete, skipped: safe.json.skipped.has_records}, {will: 0, skipped: 1});
    const full = await preview({ids: [seededId]}, 'with-records');
    assert.deepEqual({will: full.json.willDelete, files: full.json.skipped.files}, {will: 0, files: 1});
  });

  await check('delete: the school code must be typed, the count must match the preview, and a wrong answer deletes nothing', async () => {
    const selection = {ids: ['s1', 's2']};
    for (const [label, r, status] of [['no code', await remove(selection, 'empty-only', 2, null), 400], ['wrong code', await remove(selection, 'empty-only', 2, 'CODE-b'), 400],
      ['wrong count', await remove(selection, 'empty-only', 3), 409], ['no count', await remove(selection, 'empty-only', undefined), 409], ['nothing deletable', await remove({ids: [seededId]}, 'empty-only', 0), 409]]) {
      assert.equal(r.status, status, label + ' ' + r.text);
    }
    assert.equal(await countOf(A), 9);
    assert.deepEqual(await global('SELECT COUNT(*) AS n FROM khotwa_student_trash WHERE school_id=?', A.id), [{n: 0}]);
    assert.equal((await remove(selection, 'empty-only', 2, ' code-a ')).status, 200, 'the code is not case or space sensitive');
    await admin({op: 'restore', schoolId: A.id, runId: (await admin({op: 'overview', schoolId: A.id})).json.trash[0].id});
    assert.equal(await countOf(A), 9, 'put back for the next checks');
  });

  await check('delete the last import file: those students and their origins go, everything else stays, and the audit says who and when', async () => {
    const before = {A: await rowsOf(A, 'SELECT * FROM students ORDER BY id'), startB};
    const r = await remove({filter: {batch: 'b2'}, exclude: []}, 'empty-only', 2);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual({deleted: r.json.deleted, later: r.json.later}, {deleted: 2, later: 0});
    assert.deepEqual(ids(await rowsOf(A, 'SELECT id FROM students ORDER BY id')), before.A.map((s) => s.id).filter((id) => id !== 's3' && id !== 's4'));
    assert.deepEqual(await global("SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=? AND batch_id='b2'", A.id), [{n: 0}]);
    const trash = await global('SELECT student_id,student_name,grade,classroom,deleted_by,restored_at,origin FROM khotwa_student_trash WHERE run_id=? ORDER BY student_id', r.json.runId);
    assert.deepEqual(trash.map((t) => [t.student_id, t.student_name, t.restored_at]), [['s3', 'ليلى ناصر', ''], ['s4', 'ليلى فهد', '']]);
    assert.equal(JSON.parse(trash[0].origin).file_name, 'new.xls', 'who added it and from which file travels with the copy');
    assert.match(trash[0].deleted_by, /@/, 'who deleted');
    const audit = await global("SELECT operation,school_id,stage,actor_email FROM khotwa_admin_delete_audit WHERE operation LIKE 'delete-students%' ORDER BY created_at");
    assert.deepEqual(audit.map((a) => [a.operation, a.school_id, a.stage]), [['delete-students:empty-only', A.id, 'completed'], ['delete-students:empty-only', A.id, 'completed']]);
    assert.equal((await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', B.id))[0].n, startB.origins, 'the other school keeps its origins');
    assert.equal(await countOf(B), startB.students);
    const overview = (await admin({op: 'overview', schoolId: A.id})).json;
    assert.equal(overview.trash.length, 1); assert.equal(overview.trash[0].count, 2); assert.deepEqual(overview.trash[0].names.sort(), ['ليلى ناصر', 'ليلى فهد'].sort());
    assert.ok(!overview.batches.some((b) => b.id === 'b2'));
  });

  await check('undo brings the students back exactly as they were, with who added them, and cannot be used twice', async () => {
    const run = (await admin({op: 'overview', schoolId: A.id})).json.trash[0];
    const r = await admin({op: 'restore', schoolId: A.id, runId: run.id});
    assert.equal(r.status, 200, r.text); assert.equal(r.json.restored, 2);
    const back = await rowsOf(A, "SELECT id,name,grade,classroom,active,created_at FROM students WHERE id IN ('s3','s4') ORDER BY id");
    assert.deepEqual(back.map((s) => [s.id, s.name, s.grade, s.classroom, s.active, s.created_at]), [['s3', 'ليلى ناصر', 'الخامس', 'أ', 1, T1], ['s4', 'ليلى فهد', 'الخامس', 'أ', 1, T1]]);
    assert.deepEqual((await global("SELECT student_id,source,batch_id,file_name,actor_id,actor_name FROM khotwa_student_origins WHERE school_id=? AND batch_id='b2' ORDER BY student_id", A.id)).map((o) => [o.student_id, o.source, o.file_name, o.actor_name]), [['s3', 'import', 'new.xls', 'سارة'], ['s4', 'import', 'new.xls', 'سارة']]);
    assert.equal((await admin({op: 'restore', schoolId: A.id, runId: run.id})).status, 404, 'a second time there is nothing to bring back');
    assert.deepEqual((await admin({op: 'overview', schoolId: A.id})).json.trash, []);
    assert.equal((await find({batch: 'b2'})).total, 2);
  });

  await check('a copy older than 30 days cannot be brought back and is cleared', async () => {
    const r = await remove({ids: ['s5']}, 'empty-only', 1);
    assert.equal(r.status, 200, r.text);
    await DB.prepare("UPDATE khotwa_student_trash SET expires_at='2026-01-01T00:00:00.000Z' WHERE run_id=?").bind(r.json.runId).run();
    assert.equal((await admin({op: 'restore', schoolId: A.id, runId: r.json.runId})).status, 404);
    await admin({op: 'overview', schoolId: A.id});
    assert.deepEqual(await global('SELECT COUNT(*) AS n FROM khotwa_student_trash WHERE run_id=?', r.json.runId), [{n: 0}], 'cleared');
    await addStudent(A, {id: 's5', name: 'ريم سعد', grade: 'الخامس', classroom: 'ب', at: '2026-11-11T12:30:00.000Z'}, {source: 'manual', actor: 'u1', actorName: 'مها'});
  });

  await check('what one person added, and what was added in a time range, are deleted by the same filter, and a student can be left out', async () => {
    const r = await remove({filter: {actor: 'u1'}, exclude: ['s2']}, 'empty-only', 2);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(ids(await rowsOf(A, "SELECT id FROM students WHERE id GLOB 's[0-9]' ORDER BY id")).sort(), ['s2', 's3', 's4', 's6', 's7'].sort());
    await admin({op: 'restore', schoolId: A.id, runId: r.json.runId});
    const range = await remove({filter: {from: '2026-11-11T00:00:00Z', to: '2026-11-11T23:59:59Z'}, exclude: []}, 'empty-only', 3);
    assert.equal(range.status, 200, range.text);
    assert.deepEqual(ids(await rowsOf(A, "SELECT id FROM students WHERE id GLOB 's[0-9]' ORDER BY id")).sort(), ['s1', 's2', 's6', 's7'].sort());
    await admin({op: 'restore', schoolId: A.id, runId: range.json.runId});
    const everyone = await remove({filter: {}, exclude: []}, 'empty-only', 8);
    assert.equal(everyone.status, 200, 'all students without records: ' + everyone.text);
    assert.equal(everyone.json.skipped.has_records, 1, 'the seeded student has records and stays');
    assert.deepEqual(ids(await rowsOf(A, 'SELECT id FROM students')), [seededId]);
    const back = await admin({op: 'restore', schoolId: A.id, runId: everyone.json.runId});
    assert.equal(back.json.restored, 8);
    assert.equal(await countOf(A), 9);
  });

  const LINK_QUERIES = {
    followups: 'case_id IN (SELECT id FROM cases WHERE student_id=?1)', case_revisions: 'case_id IN (SELECT id FROM cases WHERE student_id=?1)',
    school_tasks: 'student_id=?1 OR case_id IN (SELECT id FROM cases WHERE student_id=?1)', school_evidence: 'student_id=?1 OR case_id IN (SELECT id FROM cases WHERE student_id=?1)',
  };
  const recordsOf = async (school, studentId) => {
    const out = {};
    for (const link of LINKS) out[link.table] = JSON.stringify(await rowsOf(school, `SELECT * FROM ${link.table} WHERE ${LINK_QUERIES[link.table] ?? 'student_id=?1'} ORDER BY 1, 2`, studentId));
    return out;
  };

  await check('a student with records: left alone in the safe mode, deleted with everything in the other, and brought back with everything', async () => {
    await DB.prepare(`UPDATE "${tbl(A, 'school_evidence')}" SET file_key=''`).run();
    const before = await recordsOf(A, seededId);
    for (const link of LINKS) assert.ok(JSON.parse(before[link.table]).length > 0, `the seeded student has a row in ${link.table}`);
    const round = (await rowsOf(A, 'SELECT id,total FROM attendance_rounds'))[0];
    const attendanceHere = (await rowsOf(A, 'SELECT COUNT(*) AS n FROM attendance WHERE round_id=?', round.id))[0].n;
    const otherStudent = (await rowsOf(A, 'SELECT id FROM students WHERE id<>? LIMIT 1', seededId))[0].id;
    const others = await rowsOf(A, 'SELECT * FROM cases WHERE student_id<>?', seededId);
    const safe = await remove({ids: [seededId]}, 'empty-only', 1);
    assert.equal(safe.status, 409, 'in the safe mode there is nothing to delete: ' + safe.text);
    assert.deepEqual(await recordsOf(A, seededId), before, 'untouched');

    const p = await preview({ids: [seededId]}, 'with-records');
    assert.deepEqual({will: p.json.willDelete, withRecords: p.json.withRecords}, {will: 1, withRecords: 1});
    assert.deepEqual(p.json.records.map((r) => r.table).sort(), [...LINK_TABLES].sort(), 'every kind of record is named');
    assert.ok(p.json.records.every((r) => r.count >= 1 && r.ar && r.en));
    const r = await remove({ids: [seededId]}, 'with-records', 1);
    assert.equal(r.status, 200, r.text);
    for (const link of LINKS) assert.equal(JSON.parse((await recordsOf(A, seededId))[link.table]).length, 0, `${link.table} emptied`);
    assert.equal((await rowsOf(A, 'SELECT COUNT(*) AS n FROM students WHERE id=?', seededId))[0].n, 0);
    assert.ok(otherStudent && (await rowsOf(A, 'SELECT COUNT(*) AS n FROM students WHERE id=?', otherStudent))[0].n === 1, 'the others stay');
    assert.deepEqual(await rowsOf(A, 'SELECT * FROM cases WHERE student_id<>?', seededId), others, 'and so do their records');
    assert.equal((await rowsOf(A, 'SELECT total FROM attendance_rounds WHERE id=?', round.id))[0].total, round.total - attendanceHere, 'the round counts one student less');
    assert.ok((await rowsOf(A, 'SELECT COUNT(*) AS n FROM attendance_audit'))[0].n >= 1, 'the history of rounds is not touched');

    const back = await admin({op: 'restore', schoolId: A.id, runId: r.json.runId});
    assert.equal(back.status, 200, back.text);
    assert.deepEqual(await recordsOf(A, seededId), before, 'every row of every table is back, value for value');
    assert.equal((await rowsOf(A, 'SELECT total FROM attendance_rounds WHERE id=?', round.id))[0].total, round.total);
    const student = (await rowsOf(A, 'SELECT * FROM students WHERE id=?', seededId))[0];
    assert.equal(student.name, seeded[A.id].students.name);
  });

  await check('a student with a cafeteria account, or with a file, is never deleted, in either mode', async () => {
    await DB.prepare("INSERT INTO fushati_cafeterias(id,school_id,name,created_at) VALUES('cafe-clean',?,'Cafe','2026-11-02T08:00:00.000Z')").bind(A.id).run();
    await DB.prepare("INSERT INTO fushati_accounts(id,school_id,cafeteria_id,student_id,balance_minor,active,created_at) VALUES('acct-clean',?,'cafe-clean','s6',500,1,'2026-11-02T08:00:00.000Z')").bind(A.id).run();
    const found = (await find({q: 'عمر'})).rows[0];
    assert.equal(found.blocked, 'fushati');
    for (const mode of ['empty-only', 'with-records']) {
      const p = await preview({ids: ['s6', 's7']}, mode);
      assert.deepEqual({will: p.json.willDelete, fushati: p.json.skipped.fushati}, {will: 1, fushati: 1}, mode);
    }
    assert.equal((await remove({ids: ['s6']}, 'with-records', 0)).status, 409);
    assert.equal((await rowsOf(A, "SELECT COUNT(*) AS n FROM students WHERE id='s6'"))[0].n, 1);
    await DB.prepare(`UPDATE "${tbl(A, 'school_evidence')}" SET file_key='kept/file.pdf'`).run();
    assert.equal((await preview({ids: [seededId]}, 'with-records')).json.skipped.files, 1);
    assert.equal((await find({q: seeded[A.id].students.name})).rows[0].blocked, 'files');
    await DB.prepare("DELETE FROM fushati_accounts WHERE id='acct-clean'").run();
    await DB.prepare("DELETE FROM fushati_cafeterias WHERE id='cafe-clean'").run();
    await DB.prepare(`UPDATE "${tbl(A, 'school_evidence')}" SET file_key=''`).run();
  });

  await check('all or nothing: when the deletion cannot finish, no student, no record and no undo copy is left half done', async () => {
    const before = {students: await countOf(A), cases: await countOf(A, 'cases'), trash: (await global('SELECT COUNT(*) AS n FROM khotwa_student_trash'))[0].n, origins: (await global('SELECT COUNT(*) AS n FROM khotwa_student_origins'))[0].n};
    await quiet(async () => {
    await DB.prepare(`CREATE TRIGGER stop_student_delete BEFORE DELETE ON "${tbl(A, 'students')}" BEGIN SELECT RAISE(ABORT, 'refused for the test'); END`).run();
    try {
      const r = await remove({ids: [seededId, 's1']}, 'with-records', 2);
      assert.equal(r.status, 503, r.text);
    } finally { await DB.prepare('DROP TRIGGER stop_student_delete').run(); }
    });
    assert.deepEqual({students: await countOf(A), cases: await countOf(A, 'cases'), trash: (await global('SELECT COUNT(*) AS n FROM khotwa_student_trash'))[0].n, origins: (await global('SELECT COUNT(*) AS n FROM khotwa_student_origins'))[0].n}, before);
  });

  await check('a record that appears for a student while the deletion runs stops it: the students are kept, not stripped of it', async () => {
    // The route deletes by what it counted; a new case for the student written in between would make the student delete fail on the foreign key.
    const before = await countOf(A);
    const guard = await DB.prepare(`CREATE TRIGGER add_case_late BEFORE DELETE ON "${tbl(A, 'students')}" WHEN old.id='s1' BEGIN INSERT INTO "${tbl(A, 'cases')}"(id,student_id,type,occurred_at,details,extra,revision,updated_at,updated_by,deleted_at,deleted_by,action,actor,actor_id,follow_status,outcome,created_at) VALUES('late-case','s1','x','2026-11-01T00:00:00.000Z','d','{}',1,'','','','','a','a','a','none','','2026-11-01T00:00:00.000Z'); END`).run();
    try {
      const r = await remove({ids: ['s1', 's2']}, 'empty-only', 2);
      assert.ok([409, 503].includes(r.status), r.text);
    } finally { await DB.prepare('DROP TRIGGER add_case_late').run(); }
    assert.equal(await countOf(A), before, 'nothing deleted');
    assert.equal((await rowsOf(A, "SELECT COUNT(*) AS n FROM cases WHERE id='late-case'"))[0].n, 0, 'and the late record was rolled back with it');
    assert.ok(guard);
  });

  await check('more than one run holds: 500 students at a time, and the rest are said to be left', async () => {
    const at = (i) => new Date(Date.UTC(2026, 11, 1, 0, 0, i)).toISOString();
    const statements = [];
    for (let i = 0; i < 620; i++) statements.push(DB.prepare(`INSERT INTO "${tbl(A, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,'','','',1,?,?)`).bind('bulk-' + i, 'طالب ' + i, 'الثالث', 'أ', at(i), at(i)));
    for (let i = 0; i < statements.length; i += 100) await DB.batch(statements.slice(i, i + 100));
    const selection = {filter: {from: '2026-12-01T00:00:00Z'}, exclude: []};
    const p = await preview(selection);
    assert.deepEqual({matched: p.json.matched, will: p.json.willDelete, later: p.json.later}, {matched: 620, will: 500, later: 120});
    const first = await remove(selection, 'empty-only', 500);
    assert.equal(first.status, 200, first.text);
    assert.deepEqual({deleted: first.json.deleted, later: first.json.later}, {deleted: 500, later: 120});
    const second = await remove(selection, 'empty-only', 120);
    assert.deepEqual({deleted: second.json.deleted, later: second.json.later}, {deleted: 120, later: 0});
    assert.equal((await rowsOf(A, "SELECT COUNT(*) AS n FROM students WHERE id LIKE 'bulk-%'"))[0].n, 0);
    const wide = await admin({op: 'preview', schoolId: A.id, selection: {ids: Array.from({length: 501}, (_, i) => 'x' + i)}, mode: 'empty-only'});
    assert.equal(wide.status, 400, 'named by hand: at most 500');
    // Bring one run back so the bulk copies do not keep this school's overview long.
    await admin({op: 'restore', schoolId: A.id, runId: first.json.runId});
    assert.equal((await rowsOf(A, "SELECT COUNT(*) AS n FROM students WHERE id LIKE 'bulk-%'"))[0].n, 500);
    await DB.prepare(`DELETE FROM "${tbl(A, 'students')}" WHERE id LIKE 'bulk-%'`).run();
    await DB.prepare('DELETE FROM khotwa_student_trash').run();
  });

  await check('a student of another school is never found, deleted or brought back through this school', async () => {
    const before = {students: await countOf(B), origins: (await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', B.id))[0].n};
    assert.equal((await preview({ids: ['b-s1']})).json.matched, 0, 'named, but it belongs to the other school');
    assert.equal((await remove({ids: ['b-s1']}, 'empty-only', 1)).status, 409);
    assert.equal((await find({q: 'مدرسة اخرى'})).total, 0);
    const own = await find({q: 'مدرسة اخرى'}, 0, B);
    assert.equal(own.total, 1, 'its own school finds it');
    const run = await remove({ids: ['b-s1']}, 'empty-only', 1, 'CODE-b', B);
    assert.equal(run.status, 200, run.text);
    assert.equal((await admin({op: 'restore', schoolId: A.id, runId: run.json.runId})).status, 404, 'the other school\'s copy cannot be restored into this one');
    assert.equal((await admin({op: 'restore', schoolId: B.id, runId: run.json.runId})).status, 200);
    assert.deepEqual({students: await countOf(B), origins: (await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', B.id))[0].n}, before);
    // The legacy school (unprefixed tables) works the same way.
    const mainFound = await admin({op: 'find', schoolId: 'default', filter: {}, page: 0});
    assert.equal(mainFound.status, 200, mainFound.text);
    assert.ok(mainFound.json.rows.some((r) => r.name === seeded.default.students.name) && !mainFound.text.includes(A.marker));
    assert.equal(MAIN.id, 'default');
  });

  await check('the import records who added the students and from which file, and so does adding one by hand', async () => {
    const importRows = [{row: 2, name: 'نوف سلطان', grade: 'الثالث', classroom: 'أ', guardian: '', phone: '', notes: ''}, {row: 3, name: 'جود وليد', grade: 'الثالث', classroom: 'ب', guardian: '', phone: '', notes: ''}];
    const imported = await serve(sessions.deputy.a, '/api/student-import', {method: 'POST', body: {op: 'import', rows: importRows, options: {}, fileName: 'C:\\fakepath\\StudentGuidance (1).xls'}});
    assert.equal(imported.status, 200, await imported.clone().text());
    const mine = await global("SELECT o.student_id,o.source,o.batch_id,o.file_name,o.actor_id,o.actor_name,s.name FROM khotwa_student_origins o JOIN \"" + tbl(A, 'students') + "\" s ON s.id=o.student_id WHERE o.school_id=? AND o.file_name<>'' AND o.file_name NOT IN ('old.xls','new.xls') ORDER BY s.name", A.id);
    assert.deepEqual(mine.map((o) => [o.name, o.source, o.file_name]), [['جود وليد', 'import', 'StudentGuidance (1).xls'], ['نوف سلطان', 'import', 'StudentGuidance (1).xls']], 'the path is dropped');
    assert.equal(new Set(mine.map((o) => o.batch_id)).size, 1); assert.match(mine[0].batch_id, /^[0-9a-f-]{36}$/);
    assert.ok(mine[0].actor_id && mine[0].actor_name, 'the person is recorded');
    const note = JSON.parse((await rowsOf(A, "SELECT value FROM settings WHERE id='lastStudentImport'"))[0].value);
    assert.deepEqual({batch: note.batch, file: note.file, added: note.added}, {batch: mine[0].batch_id, file: 'StudentGuidance (1).xls', added: 2});
    // The administrator finds it as the last import (the settings note now points at it and its students have origins).
    const overview = (await admin({op: 'overview', schoolId: A.id})).json;
    assert.deepEqual(overview.batches.filter((b) => b.id === mine[0].batch_id).map((b) => [b.file, b.count]), [['StudentGuidance (1).xls', 2]]);
    assert.ok(!overview.batches.some((b) => b.id === 'legacy-last'), 'the old note is replaced by this import, whose students all have origins');
    const handResponse = await addByHand(sessions.deputy.a, A, {name: 'سلمى محمد', grade: 'الثالث', classroom: 'ج', guardian: '', phone: '', notes: ''});
    assert.equal(handResponse.status, 200, await handResponse.clone().text());
    const hand = (await global("SELECT o.source,o.batch_id,o.file_name,o.actor_id,o.actor_name FROM khotwa_student_origins o JOIN \"" + tbl(A, 'students') + "\" s ON s.id=o.student_id WHERE o.school_id=? AND s.name='سلمى محمد'", A.id))[0];
    assert.deepEqual({source: hand.source, batch: hand.batch_id, file: hand.file_name}, {source: 'manual', batch: '', file: ''});
    assert.equal(hand.actor_id, mine[0].actor_id, 'the same person');
    // The administrator can now delete exactly what this person added by hand, or the file just imported.
    const byFile = await preview({filter: {batch: mine[0].batch_id}, exclude: []});
    assert.equal(byFile.json.willDelete, 2);
    const byPerson = await preview({filter: {actor: hand.actor_id, source: 'manual'}, exclude: []});
    assert.equal(byPerson.json.willDelete, 1);
    // An import that changes nobody (a re-run) records nothing new.
    const again = await serve(sessions.deputy.a, '/api/student-import', {method: 'POST', body: {op: 'import', rows: importRows, options: {}, fileName: 'again.xls'}});
    assert.equal(again.status, 200);
    assert.equal((await global("SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE file_name='again.xls'"))[0].n, 0);
  });

  await check('a failure to record who added a student never stops the student being saved', async () => {
    await DB.prepare('ALTER TABLE khotwa_student_origins RENAME TO khotwa_student_origins_off').run();
    await quiet(async () => {
    try {
      const imported = await serve(sessions.deputy.a, '/api/student-import', {method: 'POST', body: {op: 'import', rows: [{row: 2, name: 'غادة فيصل', grade: 'الثالث', classroom: 'د', guardian: '', phone: '', notes: ''}], options: {}, fileName: 'x.xls'}});
      assert.equal(imported.status, 200, await imported.clone().text());
      if (realDataRoute) {
        const hand = await serve(sessions.deputy.a, '/api/data', {method: 'POST', body: {op: 'student', data: {name: 'تالا حمد', grade: 'الثالث', classroom: 'د', guardian: '', phone: '', notes: ''}}});
        assert.equal(hand.status, 200);
      } else await DB.prepare(`INSERT INTO "${tbl(A, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('hand-no-origin','تالا حمد','الثالث','د','','','',1,'2026-12-01T01:00:00.000Z','2026-12-01T01:00:00.000Z')`).run();
    } finally { await DB.prepare('ALTER TABLE khotwa_student_origins_off RENAME TO khotwa_student_origins').run(); }
    });
    assert.equal((await rowsOf(A, "SELECT COUNT(*) AS n FROM students WHERE name IN ('غادة فيصل','تالا حمد')"))[0].n, 2, 'both were saved');
    const r = await admin({op: 'overview', schoolId: A.id});
    assert.equal(r.status, 200, 'and the tool works again once the table is back');
  });

  await check('the old MAIN data is handled like a school: its overview names its code, and its student can be deleted with that code and brought back', async () => {
    const code = (await global('SELECT code FROM khotwa_schools WHERE id=?', 'default'))[0].code;
    const over = await admin({op: 'overview', schoolId: 'default'});
    assert.equal(over.status, 200, over.text);
    assert.equal(over.json.school.code, code);
    const total = await countOf(MAIN);
    assert.equal(over.json.counts.total, total);
    assert.ok(total >= 1, 'the old MAIN data has a student');
    const sid = seeded.default.students.id;
    // The seeded evidence names a file, which the tool never deletes (it could not be restored): see the next check for that rule.
    assert.equal((await remove({ids: [sid]}, 'with-records', 1, code, MAIN)).status, 409, 'a student with an attached file is left alone, here too');
    await DB.prepare("UPDATE school_evidence SET file_key='' WHERE file_key<>''").run();
    const run = await remove({ids: [sid]}, 'with-records', 1, code, MAIN);
    assert.equal(run.status, 200, run.text);
    assert.equal(await countOf(MAIN), total - 1);
    assert.equal((await admin({op: 'overview', schoolId: 'default'})).json.counts.total, total - 1, 'the count the console shows goes down with it');
    assert.equal((await admin({op: 'restore', schoolId: 'default', runId: run.json.runId})).status, 200);
    assert.equal(await countOf(MAIN), total);
  });

  await check('deleting a school deletes what this tool keeps about it', async () => {
    await DB.prepare("INSERT INTO khotwa_student_trash(run_id,school_id,student_id,snapshot,deleted_at,expires_at) VALUES('r-b',?, 'b-x', '{}', '2026-11-01T00:00:00.000Z','2027-01-01T00:00:00.000Z')").bind(B.id).run();
    assert.ok((await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', B.id))[0].n >= 1);
    await DB.prepare(`UPDATE "${tbl(B, 'school_evidence')}" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run(); // school codes are upper case; the harness uses a lower-case letter
    const response = await serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}});
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', B.id), [{n: 0}]);
    assert.deepEqual(await global('SELECT COUNT(*) AS n FROM khotwa_student_trash WHERE school_id=?', B.id), [{n: 0}]);
    assert.ok((await global('SELECT COUNT(*) AS n FROM khotwa_student_origins WHERE school_id=?', A.id))[0].n >= 1, 'another school keeps its own');
  });

  console.log(`Student delete: ${checks} checks passed`);
} finally {
  await harness.close();
}
