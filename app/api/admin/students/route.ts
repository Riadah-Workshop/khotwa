import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getKhotwaAccess, getChatGPTUser} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {tableName} from '../../../../lib/school-tenancy';
import {
  CLEANUP_LIMITS, LINKS, RESTORE_ORDER, chunkRows, countSql, decide, deleteSql, filterWhere, matchesQuery, planRun, readFilter, readSelection,
  readSnapshot, restoreSql, safeColumns, snapshotSql, trashExpiry, type Link, type Mode, type Selection,
} from '../../../../lib/student-cleanup';
import {jsonPrivate as json, errorResponder} from '../../../../lib/api-response';
import {deleteStudentStatements, parentFileKeys} from '../../../../lib/parent-data';

// Deleting students, for the system administrator only (docs/STUDENT-DELETE.md). Operations: overview, find, preview, delete, restore.
// Everything is decided here: the screen only says what the administrator picked, and the server finds the students again every time.
export const dynamic = 'force-dynamic';
const fail = errorResponder(json);

const envelope = z.object({
  op: z.enum(['overview', 'find', 'preview', 'delete', 'restore']),
  schoolId: z.string().regex(/^(?:default|[a-f0-9]{12})$/),
}).passthrough();
const modeSchema = z.enum(['empty-only', 'with-records']);

type Ctx = {db: D1Database; schoolId: string; name: (table: string) => string};
type Row = {id: string; name: string; grade: string; classroom: string; guardian: string; phone: string; active: number; createdAt: string; source: string | null; batchId: string | null; fileName: string | null; actorId: string | null; actorName: string | null};
type History = {total: number; cases: number; attendance: number; other: number; files: boolean; fushati: boolean; byTable: Record<string, number>};

const HISTORY_CHUNK = 1500;

/** The legacy "last import": the moment (and the person) the school's settings remember for an import made before origins were kept. */
async function legacyImport(c: Ctx): Promise<{at: string; actor: string}> {
  const row = await c.db.prepare(`SELECT value FROM ${c.name('settings')} WHERE id = 'lastStudentImport'`).first<{value: string}>();
  try {
    const note = JSON.parse(row?.value ?? '') as {at?: unknown; actor?: unknown};
    return typeof note.at === 'string' && Number.isFinite(Date.parse(note.at)) ? {at: note.at, actor: typeof note.actor === 'string' ? note.actor.slice(0, 120) : ''} : {at: '', actor: ''};
  } catch { return {at: '', actor: ''}; }
}

/** Finds the students a selection names, newest first, with how each was added. `tooMany` when a search is wider than one screen may hold. */
async function resolve(c: Ctx, selection: Selection): Promise<{rows: Row[]; tooMany: boolean}> {
  const columns = `s.id, s.name, s.grade, s.classroom, s.guardian, s.phone, s.active, s.created_at AS createdAt, o.source, o.batch_id AS batchId, o.file_name AS fileName, o.actor_id AS actorId, o.actor_name AS actorName`;
  const from = `FROM ${c.name('students')} s LEFT JOIN khotwa_student_origins o ON o.school_id = ? AND o.student_id = s.id`;
  const limit = CLEANUP_LIMITS.matched + 1;
  let result: Row[];
  if (selection.kind === 'ids') {
    result = (await c.db.prepare(`SELECT ${columns} ${from} WHERE s.id IN (SELECT value FROM json_each(?)) ORDER BY s.created_at DESC, s.id LIMIT ?`).bind(c.schoolId, JSON.stringify(selection.ids), limit).all<Row>()).results;
  } else {
    const where = filterWhere(selection.filter, (await legacyImport(c)).at);
    result = (await c.db.prepare(`SELECT ${columns} ${from} WHERE ${where.sql} ORDER BY s.created_at DESC, s.id LIMIT ?`).bind(c.schoolId, ...where.args, limit).all<Row>()).results;
  }
  const tooMany = result.length > CLEANUP_LIMITS.matched;
  let rows = tooMany ? result.slice(0, CLEANUP_LIMITS.matched) : result;
  if (selection.kind === 'filter') {
    const left = new Set(selection.exclude);
    rows = rows.filter((row) => !left.has(row.id) && matchesQuery(selection.filter.q, row));
  }
  return {rows, tooMany};
}

/** What each student has: rows in every link table, a file kept outside the database, a cafeteria account. */
async function historyOf(c: Ctx, ids: string[]): Promise<Map<string, History>> {
  const out = new Map<string, History>(ids.map((id) => [id, {total: 0, cases: 0, attendance: 0, other: 0, files: false, fushati: false, byTable: {}}]));
  for (let at = 0; at < ids.length; at += HISTORY_CHUNK) {
    const list = JSON.stringify(ids.slice(at, at + HISTORY_CHUNK));
    for (const link of LINKS) {
      const count = countSql(link, c.name);
      const rows = (await c.db.prepare(count.sql).bind(...Array<string>(count.binds).fill(list)).all<{sid: string | null; n: number}>()).results;
      for (const r of rows) {
        const h = out.get(r.sid ?? '');
        if (!h) continue;
        h.total += r.n; h[link.kind] += r.n; h.byTable[link.table] = (h.byTable[link.table] ?? 0) + r.n;
      }
      if (link.files) {
        const withFiles = countSql(link, c.name, true);
        for (const r of (await c.db.prepare(withFiles.sql).bind(...Array<string>(withFiles.binds).fill(list)).all<{sid: string | null; n: number}>()).results) {
          const h = out.get(r.sid ?? '');
          if (h && r.n > 0) h.files = true;
        }
      }
    }
    // A cafeteria account is a financial record kept outside the school's own tables: its student is never deleted here.
    for (const r of (await c.db.prepare('SELECT DISTINCT student_id AS id FROM fushati_accounts WHERE school_id = ? AND student_id IN (SELECT value FROM json_each(?))').bind(c.schoolId, list).all<{id: string}>()).results) {
      const h = out.get(r.id);
      if (h) h.fushati = true;
    }
  }
  return out;
}

async function plan(c: Ctx, selection: Selection, mode: Mode) {
  const found = await resolve(c, selection);
  const history = await historyOf(c, found.rows.map((row) => row.id));
  const skipped = {has_records: 0, fushati: 0, files: 0, too_large: 0};
  const deletable: {row: Row; history: number}[] = [];
  for (const row of found.rows) {
    const h = history.get(row.id)!;
    const why = decide(mode, h.total, h.fushati, h.files);
    if (why === 'delete') deletable.push({row, history: h.total}); else skipped[why]++;
  }
  const {run, later} = planRun(deletable);
  return {matched: found.rows.length, tooMany: found.tooMany, run, later, skipped, history};
}

async function columnsOf(c: Ctx, table: string): Promise<string[]> {
  const info = await c.db.prepare(`PRAGMA table_info(${c.name(table)})`).all<{name: string}>();
  return safeColumns(info.results.map((column) => column.name));
}

async function audit(db: D1Database, operation: string, schoolId: string, key: string) {
  const user = await getChatGPTUser();
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO khotwa_admin_delete_audit(id, actor_email, operation, school_id, record_key, stage, created_at) VALUES(?, ?, ?, ?, ?, 'requested', ?)")
    .bind(id, user?.email || 'unknown', operation, schoolId, key, new Date().toISOString()).run();
  return async () => { await db.prepare("UPDATE khotwa_admin_delete_audit SET stage = 'completed', completed_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run(); };
}

const labelOf = new Map<string, Link>(LINKS.map((link) => [link.table, link]));
function recordTotals(history: Map<string, History>, ids: string[]) {
  const totals: Record<string, number> = {};
  for (const id of ids) for (const [table, n] of Object.entries(history.get(id)?.byTable ?? {})) totals[table] = (totals[table] ?? 0) + n;
  return Object.entries(totals).map(([table, count]) => ({table, ar: labelOf.get(table)?.ar ?? table, en: labelOf.get(table)?.en ?? table, count}));
}

export async function POST(req: Request) {
  if ((await getKhotwaAccess())?.role !== 'main_admin') return fail('صلاحية مدير النظام فقط', 403);
  if (!trustedBrowserOrigin(req, (env as unknown as {KHOTWA_PUBLIC_ORIGINS?: string}).KHOTWA_PUBLIC_ORIGINS, true)) return fail('طلب غير مسموح', 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return fail('صيغة غير صحيحة', 400);
  if (Number(req.headers.get('content-length')) > CLEANUP_LIMITS.body * 3) return fail('الطلب كبير', 413);
  let body: z.infer<typeof envelope>;
  try {
    const raw = await req.text();
    if (raw.length > CLEANUP_LIMITS.body) return fail('الطلب كبير', 413);
    body = envelope.parse(JSON.parse(raw));
  } catch { return fail('طلب غير صالح', 400); }

  try {
    const db = env.DB!;
    const school = await db.prepare('SELECT id, name, code FROM khotwa_schools WHERE id = ?').bind(body.schoolId).first<{id: string; name: string; code: string}>();
    if (!school) return fail('المدرسة غير موجودة', 404);
    const c: Ctx = {db, schoolId: body.schoolId, name: (table) => `"${tableName(body.schoolId, table)}"`};
    const now = new Date();

    if (body.op === 'overview') {
      await db.prepare('DELETE FROM khotwa_student_trash WHERE expires_at <= ?').bind(now.toISOString()).run();
      const students = c.name('students');
      const [counts, grades, actors, unknown, batches, trash, legacy] = await Promise.all([
        db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(active), 0) AS active FROM ${students}`).first<{total: number; active: number}>(),
        db.prepare(`SELECT grade, classroom, COUNT(*) AS n FROM ${students} GROUP BY grade, classroom`).all<{grade: string; classroom: string; n: number}>(),
        db.prepare(`SELECT o.actor_id AS id, MAX(o.actor_name) AS name, COUNT(*) AS n FROM khotwa_student_origins o JOIN ${students} s ON s.id = o.student_id WHERE o.school_id = ? AND o.actor_id <> '' GROUP BY o.actor_id ORDER BY n DESC LIMIT 50`).bind(c.schoolId).all<{id: string; name: string; n: number}>(),
        db.prepare(`SELECT COUNT(*) AS n FROM ${students} s LEFT JOIN khotwa_student_origins o ON o.school_id = ? AND o.student_id = s.id WHERE o.student_id IS NULL`).bind(c.schoolId).first<{n: number}>(),
        db.prepare(`SELECT o.batch_id AS id, MAX(o.file_name) AS file, MAX(o.actor_name) AS actor, MIN(o.created_at) AS importedAt, COUNT(*) AS n FROM khotwa_student_origins o JOIN ${students} s ON s.id = o.student_id WHERE o.school_id = ? AND o.source = 'import' AND o.batch_id <> '' GROUP BY o.batch_id ORDER BY importedAt DESC LIMIT 20`).bind(c.schoolId).all<{id: string; file: string; actor: string; importedAt: string; n: number}>(),
        db.prepare("SELECT run_id AS id, student_name AS name, deleted_at AS deletedAt, deleted_by AS deletedBy, expires_at AS expiresAt FROM khotwa_student_trash WHERE school_id = ? AND restored_at = '' AND expires_at > ? ORDER BY deleted_at DESC, student_name LIMIT 400").bind(c.schoolId, now.toISOString()).all<{id: string; name: string; deletedAt: string; deletedBy: string; expiresAt: string}>(),
        legacyImport(c),
      ]);
      const batchList = batches.results.map((b) => ({id: b.id, file: b.file, actor: b.actor, at: b.importedAt, count: b.n}));
      if (legacy.at) {
        const left = await db.prepare(`SELECT COUNT(*) AS n FROM ${students} s LEFT JOIN khotwa_student_origins o ON o.school_id = ? AND o.student_id = s.id WHERE o.student_id IS NULL AND s.created_at = ?`).bind(c.schoolId, legacy.at).first<{n: number}>();
        if (left?.n) batchList.unshift({id: 'legacy-last', file: '', actor: legacy.actor, at: legacy.at, count: left.n});
      }
      const runs = new Map<string, {id: string; at: string; by: string; expiresAt: string; count: number; names: string[]}>();
      for (const row of trash.results) {
        const run = runs.get(row.id) ?? {id: row.id, at: row.deletedAt, by: row.deletedBy, expiresAt: row.expiresAt, count: 0, names: []};
        run.count++;
        if (run.names.length < 3) run.names.push(row.name);
        runs.set(row.id, run);
      }
      return json({
        ok: true, school: {name: school.name, code: school.code}, counts: {total: counts?.total ?? 0, active: counts?.active ?? 0},
        grades: grades.results.map((g) => ({grade: g.grade, classroom: g.classroom, count: g.n})),
        actors: actors.results.map((a) => ({id: a.id, name: a.name, count: a.n})), unknown: unknown?.n ?? 0,
        batches: batchList, trash: [...runs.values()].slice(0, 10), limits: {run: CLEANUP_LIMITS.run, days: CLEANUP_LIMITS.trashDays},
      });
    }

    if (body.op === 'find') {
      const filter = readFilter((body as Record<string, unknown>).filter);
      const page = Number((body as Record<string, unknown>).page ?? 0);
      if (!filter || !Number.isSafeInteger(page) || page < 0 || page > 1000) return fail('طلب غير صالح', 400);
      const found = await resolve(c, {kind: 'filter', filter, exclude: []});
      const shown = found.rows.slice(page * CLEANUP_LIMITS.page, (page + 1) * CLEANUP_LIMITS.page);
      const history = await historyOf(c, shown.map((row) => row.id));
      return json({
        ok: true, total: found.rows.length, tooMany: found.tooMany, page, pageSize: CLEANUP_LIMITS.page,
        rows: shown.map((row) => {
          const h = history.get(row.id)!;
          return {
            id: row.id, name: row.name, grade: row.grade, classroom: row.classroom, active: row.active === 1, createdAt: row.createdAt,
            source: row.source ?? '', actor: row.actorName ?? '', file: row.fileName ?? '',
            records: {cases: h.cases, attendance: h.attendance, other: h.other}, blocked: h.fushati ? 'fushati' : h.files ? 'files' : '',
          };
        }),
      });
    }

    if (body.op === 'preview' || body.op === 'delete') {
      const selection = readSelection((body as Record<string, unknown>).selection);
      const mode = modeSchema.safeParse((body as Record<string, unknown>).mode);
      if (!selection || !mode.success) return fail('طلب غير صالح', 400);
      const planned = await plan(c, selection, mode.data);
      if (planned.tooMany) return fail(`البحث يطابق أكثر من ${CLEANUP_LIMITS.matched} طالب. ضيّق البحث ثم أعد المحاولة.`, 400);
      const ids = planned.run.map((item) => item.row.id);
      if (body.op === 'preview') {
        return json({
          ok: true, matched: planned.matched, willDelete: ids.length, later: planned.later, skipped: planned.skipped,
          withRecords: planned.run.filter((item) => item.history > 0).length, records: recordTotals(planned.history, ids),
          sample: planned.run.slice(0, 10).map((item) => ({name: item.row.name, grade: item.row.grade, classroom: item.row.classroom})),
        });
      }
      // ---- delete ----
      const data = body as Record<string, unknown>;
      if (typeof data.confirmCode !== 'string' || data.confirmCode.trim().toUpperCase() !== school.code.toUpperCase()) return fail('تأكيد رمز المدرسة غير مطابق', 400);
      if (!ids.length) return fail('لا يوجد طلاب قابلون للحذف في هذا الاختيار.', 409);
      if (data.expect !== ids.length) return fail('تغيّر عدد الطلاب منذ المعاينة. راجع المعاينة ثم أعد المحاولة.', 409);
      const completeAudit = await audit(db, 'delete-students:' + mode.data, c.schoolId, 'run');
      const runId = crypto.randomUUID(), at = now.toISOString(), list = JSON.stringify(ids);
      const user = await getChatGPTUser();
      const columns: Record<string, string[]> = {students: await columnsOf(c, 'students')};
      for (const link of LINKS) columns[link.table] = await columnsOf(c, link.table);
      const statements: D1PreparedStatement[] = [
        db.prepare(snapshotSql(c.name, columns)).bind(list, runId, c.schoolId, c.schoolId, user?.email || 'unknown', at, trashExpiry(now)),
      ];
      // A round of attendance keeps how many students it holds: take away the ones deleted with the student.
      if (planned.run.some((item) => planned.history.get(item.row.id)!.attendance > 0)) {
        statements.push(db.prepare(`UPDATE ${c.name('attendance_rounds')} SET total = total - (SELECT COUNT(*) FROM ${c.name('attendance')} a WHERE a.round_id = ${c.name('attendance_rounds')}.id AND a.student_id IN (SELECT value FROM json_each(?))) WHERE id IN (SELECT round_id FROM ${c.name('attendance')} WHERE student_id IN (SELECT value FROM json_each(?)))`).bind(list, list));
      }
      for (const link of LINKS) {
        const statement = deleteSql(link, c.name);
        statements.push(db.prepare(statement.sql).bind(...Array<string>(statement.binds).fill(list)));
      }
      // A parent's leave requests for a deleted student go with him (docs/LEAVE-REQUESTS.md). This stays before the two statements the result below counts from the end.
      statements.push(db.prepare('DELETE FROM khotwa_leave_requests WHERE school_id = ? AND student_id IN (SELECT value FROM json_each(?))').bind(c.schoolId, list));
      // So do their absence notices and the notices' attachments (docs/ABSENCE-NOTICES.md): the files are deleted after the rows are.
      const parentFiles = await parentFileKeys(db, c.schoolId, list);
      statements.push(...deleteStudentStatements(db, c.schoolId, list));
      statements.push(db.prepare(`DELETE FROM ${c.name('students')} WHERE id IN (SELECT value FROM json_each(?))`).bind(list));
      statements.push(db.prepare('DELETE FROM khotwa_student_origins WHERE school_id = ? AND student_id IN (SELECT value FROM json_each(?))').bind(c.schoolId, list));
      let results: D1Result[];
      try { results = await db.batch(statements); } catch (error) {
        if (/FOREIGN KEY constraint/i.test(String(error instanceof Error ? error.message : ''))) return fail('ظهرت سجلات جديدة لطالب أثناء الحذف، فلم يُحذف أي شيء. أعد المعاينة ثم حاول مرة أخرى.', 409);
        throw error;
      }
      // The attachments of the deleted notices (best effort: a file that stays behind is unreachable, no row points to it).
      const files = (env as unknown as {BUCKET?: {delete(key: string): Promise<void>}}).BUCKET;
      for (const key of parentFiles) { try { await files?.delete(key); } catch { /* nothing else to do */ } }
      const deleted = results[results.length - 2]?.meta?.changes ?? ids.length;
      await completeAudit();
      return json({ok: true, runId, deleted, later: planned.later, skipped: planned.skipped});
    }

    // ---- restore ----
    const data = body as Record<string, unknown>;
    const runId = typeof data.runId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(data.runId) ? data.runId : '';
    if (!runId) return fail('طلب غير صالح', 400);
    const kept = (await db.prepare("SELECT student_id AS id, snapshot, origin FROM khotwa_student_trash WHERE school_id = ? AND run_id = ? AND restored_at = '' AND expires_at > ?").bind(c.schoolId, runId, now.toISOString()).all<{id: string; snapshot: string; origin: string}>()).results;
    if (!kept.length) return fail('لا توجد نسخة محفوظة لهذا الحذف، أو انتهت مدة حفظها.', 404);
    const byTable: Record<string, Record<string, unknown>[]> = {};
    for (const item of kept) for (const [table, rows] of Object.entries(readSnapshot(item.snapshot))) (byTable[table] ??= []).push(...rows);
    if (!byTable.students) return fail('النسخة المحفوظة غير صالحة', 409);
    const statements: D1PreparedStatement[] = [];
    for (const table of RESTORE_ORDER) {
      const rows = byTable[table];
      if (!rows) continue;
      const present = new Set(Object.keys(rows[0]));
      const columns = (await columnsOf(c, table)).filter((column) => present.has(column));
      for (const chunk of chunkRows(rows)) {
        statements.push(db.prepare(restoreSql(table, c.name, columns)).bind(JSON.stringify(chunk)));
        if (table === 'attendance') {
          statements.push(db.prepare(`UPDATE ${c.name('attendance_rounds')} SET total = (SELECT COUNT(*) FROM ${c.name('attendance')} a WHERE a.round_id = ${c.name('attendance_rounds')}.id) WHERE id IN (SELECT DISTINCT json_extract(value, '$.round_id') FROM json_each(?))`).bind(JSON.stringify(chunk)));
        }
      }
    }
    for (const item of kept) {
      try {
        const origin = JSON.parse(item.origin) as Record<string, unknown>;
        if (origin.source === 'import' || origin.source === 'manual') {
          statements.push(db.prepare('INSERT OR IGNORE INTO khotwa_student_origins(school_id, student_id, source, batch_id, file_name, actor_id, actor_name, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(c.schoolId, item.id, origin.source, String(origin.batch_id ?? '').slice(0, 64), String(origin.file_name ?? '').slice(0, 120), String(origin.actor_id ?? '').slice(0, 100), String(origin.actor_name ?? '').slice(0, 120), String(origin.created_at ?? now.toISOString())));
        }
      } catch { /* no origin was kept for this student */ }
    }
    statements.push(db.prepare("UPDATE khotwa_student_trash SET restored_at = ? WHERE school_id = ? AND run_id = ? AND restored_at = '' AND student_id IN (SELECT value FROM json_each(?))").bind(now.toISOString(), c.schoolId, runId, JSON.stringify(kept.map((item) => item.id))));
    const completeAudit = await audit(db, 'restore-students', c.schoolId, runId);
    try { await db.batch(statements); } catch { return fail('تعذرت الاستعادة، ولم يتغير شيء. إن تكرر ذلك فاحتفظ برقم العملية وراجع المطور.', 409); }
    await completeAudit();
    return json({ok: true, restored: kept.length});
  } catch {
    console.error('khotwa_student_cleanup_failed');
    return fail('تعذر تنفيذ العملية. تأكد من تطبيق ترحيلات قاعدة البيانات ثم أعد المحاولة.', 503);
  }
}
