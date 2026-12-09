import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getKhotwaAccess, getChatGPTUser} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {tableName} from '../../../../lib/school-tenancy';
import {restoreSql, safeColumns} from '../../../../lib/student-cleanup';
import {
  RESTORE_LIMITS, SECTIONS, SECTION_BY_KEY, camelOf, columnMap, diffRow, emptyCheck, isFill, mapRow, matchStudents, studentColumns,
  type CheckResult, type Row, type Section, type StudentReport, type Target, type Why,
} from '../../../../lib/backup-restore';

// Bringing a backup file back into one school, for the system administrator only (docs/BACKUP-RESTORE.md). The screen cuts the file into
// requests and sends them one by one; nothing is kept between requests, every request is checked here on its own.
// Operations: overview, check (reads only), begin (typed school code, opens the audit entry), apply (adds the missing rows), finish.
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'private, no-store'}});
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => json({error, ...extra}, status);

/** A request the server refuses, with what to tell the screen. */
class Refuse extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(message: string, status: number, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra; }
}

const envelope = z.object({
  op: z.enum(['overview', 'check', 'begin', 'apply', 'finish']),
  schoolId: z.string().regex(/^(?:default|[a-f0-9]{12})$/),
}).passthrough();
const cell = z.union([z.string(), z.number().finite(), z.null()]);
const idText = z.string().min(1).max(RESTORE_LIMITS.idBytes);
const chunkSchema = z.object({
  section: z.string().max(40),
  rows: z.array(z.record(z.string().max(80), cell)).min(1).max(RESTORE_LIMITS.chunkRows + RESTORE_LIMITS.group),
  map: z.record(idText, idText).optional(),
  fileIds: z.array(idText).max(RESTORE_LIMITS.ids).optional(),
});
const beginSchema = z.object({
  confirmCode: z.string().max(60),
  file: z.object({name: z.string().max(200), exportedAt: z.string().max(40), total: z.number().int().min(0).max(RESTORE_LIMITS.rows)}),
});
const runSchema = z.object({runId: z.string().regex(/^[a-f0-9-]{36}$/)});

type Ctx = {db: D1Database; schoolId: string; name: (table: string) => string};
type TableColumn = {name: string; notnull: number; dflt_value: string | null; pk: number};
type Chunk = z.infer<typeof chunkSchema>;
type Bucket = {head(key: string): Promise<unknown>};

const COLUMN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FILE_CHECKS = 40;

async function describe(c: Ctx, table: string): Promise<TableColumn[]> {
  const info = await c.db.prepare(`PRAGMA table_info(${c.name(table)})`).all<TableColumn>();
  return info.results.filter((column) => COLUMN.test(column.name));
}
const toFile = (row: Record<string, unknown>): Row => Object.fromEntries(Object.entries(row).map(([column, value]) => [camelOf(column), value as Row[string]]));
const jsonIds = (ids: readonly string[]) => JSON.stringify(ids);

async function audit(db: D1Database, schoolId: string, key: string): Promise<string> {
  const user = await getChatGPTUser();
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO khotwa_admin_delete_audit(id, actor_email, operation, school_id, record_key, stage, created_at) VALUES(?, ?, 'restore-backup', ?, ?, 'requested', ?)")
    .bind(id, user?.email || 'unknown', schoolId, key.slice(0, 300), new Date().toISOString()).run();
  return id;
}
/** Rows may be sent only inside a restore that was started here, by the same administrator, for the same school, a short while ago. */
async function openRun(db: D1Database, schoolId: string, runId: string): Promise<void> {
  const user = await getChatGPTUser();
  const run = await db.prepare("SELECT actor_email AS actor, created_at AS createdAt FROM khotwa_admin_delete_audit WHERE id = ? AND school_id = ? AND operation = 'restore-backup' AND stage = 'requested'")
    .bind(runId, schoolId).first<{actor: string; createdAt: string}>();
  const fresh = run && Date.parse(run.createdAt) > Date.now() - RESTORE_LIMITS.runHours * 3_600_000;
  if (!run || !fresh || run.actor !== (user?.email || 'unknown')) throw new Refuse('انتهت جلسة الاستعادة أو لم تبدأ. ابدأ الاستعادة من جديد.', 403);
}

/** `insert` are the rows to add, `keys` the file's names of the columns they carry and `columns` the table's column for each of them. */
type Prepared = {section: Section; result: CheckResult; insert: Row[]; keys: string[]; columns: Map<string, string>};

/** Compares one request's rows with what the school holds. It writes nothing; `insert` is what `apply` would add. */
async function evaluate(c: Ctx, body: Chunk, withFiles: boolean): Promise<Prepared> {
  const section = SECTION_BY_KEY.get(body.section);
  if (!section) throw new Refuse('قسم غير معروف', 400);
  const rows: Row[] = body.rows;
  const described = await describe(c, section.table);
  const columns = columnMap(described.map((column) => column.name));
  const keys = Object.keys(rows[0]);
  const shape = keys.slice().sort().join('\u0000');
  if (rows.some((row) => Object.keys(row).sort().join('\u0000') !== shape)) throw new Refuse('سجلات الطلب لها أعمدة مختلفة', 400);
  const pk = section.pk;
  if (!keys.includes(pk)) throw new Refuse('سجلات بلا معرّف', 400);
  if (rows.some((row) => typeof row[pk] !== 'string' || !row[pk])) throw new Refuse('سجلات بلا معرّف', 400);

  const result = emptyCheck(section.key, rows.length);
  const issue = (id: string, why: Why, fields?: string[]) => {
    result.issueCount++;
    if (result.issues.length < RESTORE_LIMITS.listed) result.issues.push({id, why, ...(fields ? {fields} : {})});
  };
  const unknown = keys.filter((key) => !columns.has(key));
  if (unknown.length) {
    for (const row of rows) issue(String(row[pk]), 'column', unknown);
    return {section, result, insert: [], keys, columns};
  }
  const required = described.filter((column) => column.notnull === 1 && column.dflt_value === null).map((column) => camelOf(column.name));
  const absent = required.filter((column) => !keys.includes(column));
  const usable: Row[] = [];
  for (const row of rows) {
    const empty = [...absent, ...required.filter((column) => keys.includes(column) && row[column] === null)];
    if (empty.length) issue(String(row[pk]), 'required', empty); else usable.push(row);
  }

  // Which of the file's students are the school's own students already (students only): the answer decides the rows of every other section.
  let map: Record<string, string> = {};
  if (section.key === 'students') {
    if (!body.fileIds) throw new Refuse('قائمة طلاب الملف مطلوبة', 400);
    const fileIds = new Set<string>(body.fileIds);
    if (usable.some((row) => !fileIds.has(String(row.id)))) throw new Refuse('قائمة طلاب الملف لا تضم طلاب الطلب', 400);
    const found = await c.db.prepare(`SELECT * FROM ${c.name('students')} WHERE id IN (SELECT value FROM json_each(?))`).bind(jsonIds(usable.map((row) => String(row.id)))).all<Record<string, unknown>>();
    const existing = new Map(found.results.map((row) => [String(row.id), toFile(row)]));
    const everyone = await c.db.prepare(`SELECT id, name, grade, classroom FROM ${c.name('students')} LIMIT 50001`).all<Target>();
    if (everyone.results.length > 50000) throw new Refuse('عدد طلاب المدرسة أكبر مما تقبله الأداة', 409);
    const decisions = matchStudents(usable, new Set(existing.keys()), everyone.results, fileIds);
    const report: StudentReport = {exact: 0, mapped: [], fresh: 0, ambiguous: [], sameName: []};
    result.students = report;
    const insert: Row[] = [];
    usable.forEach((row, index) => {
      const decision = decisions[index], id = String(row.id);
      if (decision.kind === 'id') {
        report.exact++;
        const fields = diffRow(row, existing.get(id));
        if (fields.length) issue(id, 'differs', fields); else result.same++;
      } else if (decision.kind === 'mapped') {
        report.mapped.push({id, to: decision.to, name: String(row.name ?? '')});
      } else {
        result.missing++;
        insert.push(row);
        if (decision.kind === 'ambiguous') report.ambiguous.push({id, name: String(row.name ?? ''), grade: String(row.grade ?? ''), classroom: String(row.classroom ?? ''), why: decision.why});
        else {
          report.fresh++;
          if (decision.sameName && report.sameName.length < RESTORE_LIMITS.listed) {
            report.sameName.push({id, name: String(row.name ?? ''), grade: String(row.grade ?? ''), classroom: String(row.classroom ?? ''), otherGrade: decision.sameName.grade, otherClassroom: decision.sameName.classroom});
          }
        }
      }
    });
    report.fresh += report.ambiguous.length;
    return {section, result, insert, keys, columns};
  }

  const studentCols = studentColumns(section);
  if (studentCols.length && body.map) {
    const used = new Set<string>();
    for (const row of usable) for (const column of studentCols) { const value = row[column]; if (typeof value === 'string' && Object.hasOwn(body.map, value)) used.add(value); }
    if (used.has('__proto__')) throw new Refuse('معرّف غير صالح', 400);
    map = Object.fromEntries([...used].map((id) => [id, body.map![id]]));
    if (used.size) {
      const targets = [...new Set(Object.values(map))];
      const have = await c.db.prepare(`SELECT id FROM ${c.name('students')} WHERE id IN (SELECT value FROM json_each(?))`).bind(jsonIds(targets)).all<{id: string}>();
      if (have.results.length !== targets.length) throw new Refuse('طالب من طلاب المدرسة لم يعد موجودًا. أعد فحص الملف من البداية.', 409);
      const clash = await c.db.prepare(`SELECT id FROM ${c.name('students')} WHERE id IN (SELECT value FROM json_each(?)) LIMIT 1`).bind(jsonIds([...used])).first<{id: string}>();
      if (clash) throw new Refuse('تعارض في مطابقة الطلاب. أعد فحص الملف من البداية.', 409);
    }
  }

  const wanted = usable.map((row) => mapRow(section, row, map));
  const pkColumn = columns.get(pk)!;
  const found = await c.db.prepare(`SELECT * FROM ${c.name(section.table)} WHERE "${pkColumn}" IN (SELECT value FROM json_each(?))`)
    .bind(jsonIds(wanted.map((row) => String(row[pk])))).all<Record<string, unknown>>();
  const held = new Map(found.results.map((row) => { const file = toFile(row); return [String(file[pk]), file] as const; }));
  const pending: Row[] = [];
  for (const row of wanted) {
    const id = String(row[pk]), there = held.get(id);
    if (!there) { pending.push(row); continue; }
    const fields = diffRow(row, there);
    if (!fields.length) result.same++;
    else if (isFill(section)) result.kept++;
    else issue(id, 'differs', fields);
  }

  // A row that is new but would break a unique rule of the school (the same student on the same day, ...) is never written.
  let clear = pending;
  for (const group of section.unique ?? []) {
    if (!clear.length) break;
    const names = group.map((column) => columns.get(column) ?? '');
    if (names.some((name) => !COLUMN.test(name))) continue;
    const idColumn = pkColumn;
    const payload = clear.map((row) => Object.fromEntries(Object.entries(row).map(([column, value]) => [columns.get(column) ?? column, value])));
    const joined = names.map((name) => `t."${name}" = json_extract(j.value, '$."${name}"')`).join(' AND ');
    const clashes = await c.db.prepare(`SELECT json_extract(j.value, '$."${idColumn}"') AS id FROM json_each(?) j JOIN ${c.name(section.table)} t ON ${joined} WHERE t."${idColumn}" <> json_extract(j.value, '$."${idColumn}"')`)
      .bind(JSON.stringify(payload)).all<{id: string}>();
    const blocked = new Set(clashes.results.map((row) => row.id));
    for (const row of clear) if (blocked.has(String(row[pk]))) issue(String(row[pk]), 'unique', [...group]);
    clear = clear.filter((row) => !blocked.has(String(row[pk])));
  }
  result.missing = clear.length;

  if (withFiles && section.files) {
    const keysOfFiles = usable.map((row) => row.fileKey).filter((key): key is string => typeof key === 'string' && !!key);
    if (keysOfFiles.length) {
      const bucket = (env as unknown as {BUCKET?: Bucket}).BUCKET;
      if (!bucket) result.files = null;
      else {
        const look = keysOfFiles.slice(0, FILE_CHECKS);
        const seen = await Promise.all(look.map((key) => bucket.head(key).then((object) => !!object, () => null)));
        result.files = {found: seen.filter((s) => s === true).length, absent: seen.filter((s) => s === false).length, unchecked: keysOfFiles.length - look.length + seen.filter((s) => s === null).length};
      }
    }
  }
  return {section, result, insert: clear, keys, columns};
}

/** Writes the rows the check found missing, in one statement (all or nothing). Rows that exist are never touched. */
async function write(c: Ctx, prepared: Prepared): Promise<number> {
  if (!prepared.insert.length) return 0;
  const snake = safeColumns(prepared.keys.map((key) => prepared.columns.get(key) ?? ''));
  if (snake.length !== prepared.keys.length) throw new Refuse('عمود غير صالح', 400);
  const payload = prepared.insert.map((row) => Object.fromEntries(prepared.keys.map((key) => [prepared.columns.get(key)!, row[key] ?? null])));
  const out = await c.db.batch([c.db.prepare(restoreSql(prepared.section.table, c.name, snake)).bind(JSON.stringify(payload))]);
  return out[0]?.meta?.changes ?? 0;
}

export async function POST(req: Request) {
  if ((await getKhotwaAccess())?.role !== 'main_admin') return fail('صلاحية مدير النظام فقط', 403);
  if (!trustedBrowserOrigin(req, (env as unknown as {KHOTWA_PUBLIC_ORIGINS?: string}).KHOTWA_PUBLIC_ORIGINS, true)) return fail('طلب غير مسموح', 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return fail('صيغة غير صحيحة', 400);
  if (Number(req.headers.get('content-length')) > RESTORE_LIMITS.body * 2) return fail('الطلب كبير', 413);
  let body: z.infer<typeof envelope>;
  try {
    const raw = await req.text();
    if (raw.length > RESTORE_LIMITS.body) return fail('الطلب كبير', 413);
    body = envelope.parse(JSON.parse(raw));
  } catch { return fail('طلب غير صالح', 400); }

  try {
    const db = env.DB!;
    const school = await db.prepare('SELECT id, name, code FROM khotwa_schools WHERE id = ?').bind(body.schoolId).first<{id: string; name: string; code: string}>();
    if (!school) return fail('المدرسة غير موجودة', 404);
    const c: Ctx = {db, schoolId: body.schoolId, name: (table) => `"${tableName(body.schoolId, table)}"`};

    if (body.op === 'overview') {
      const counted = await db.batch(SECTIONS.map((section) => db.prepare(`SELECT COUNT(*) AS n FROM ${c.name(section.table)}`)));
      const counts = Object.fromEntries(SECTIONS.map((section, index) => [section.key, (counted[index].results[0] as {n: number} | undefined)?.n ?? 0]));
      return json({ok: true, school: {name: school.name, code: school.code}, counts, storage: !!(env as unknown as {BUCKET?: Bucket}).BUCKET});
    }

    if (body.op === 'check') {
      const chunk = chunkSchema.safeParse(body);
      if (!chunk.success) return fail('طلب غير صالح', 400);
      const prepared = await evaluate(c, chunk.data, true);
      return json({ok: true, result: prepared.result});
    }

    if (body.op === 'begin') {
      const data = beginSchema.safeParse(body);
      if (!data.success) return fail('طلب غير صالح', 400);
      if (data.data.confirmCode.trim().toUpperCase() !== school.code.toUpperCase()) return fail('تأكيد رمز المدرسة غير مطابق', 400);
      const runId = await audit(db, c.schoolId, `${data.data.file.name} | ${data.data.file.exportedAt} | ${data.data.file.total}`);
      return json({ok: true, runId});
    }

    if (body.op === 'apply') {
      const chunk = chunkSchema.safeParse(body), run = runSchema.safeParse(body);
      if (!chunk.success || !run.success) return fail('طلب غير صالح', 400);
      await openRun(db, c.schoolId, run.data.runId);
      const prepared = await evaluate(c, chunk.data, false);
      if (prepared.result.issueCount) return fail('في هذا الجزء سجلات لا يمكن كتابتها كما هي، ولم يُكتب شيء منه.', 409, {result: prepared.result});
      const inserted = await write(c, prepared);
      if (inserted !== prepared.insert.length) return fail('لم تُكتب كل سجلات هذا الجزء. أعد فحص الملف.', 409, {result: prepared.result, inserted});
      return json({ok: true, inserted, result: prepared.result});
    }

    // finish
    const run = runSchema.safeParse(body);
    if (!run.success) return fail('طلب غير صالح', 400);
    await openRun(db, c.schoolId, run.data.runId);
    await db.prepare("UPDATE khotwa_admin_delete_audit SET stage = 'completed', completed_at = ? WHERE id = ?").bind(new Date().toISOString(), run.data.runId).run();
    return json({ok: true});
  } catch (error) {
    if (error instanceof Refuse) return fail(error.message, error.status, error.extra);
    console.error('khotwa_backup_restore_failed');
    return fail('تعذر تنفيذ العملية، ولم يُكتب شيء من هذا الجزء. إن تكرر ذلك فأعد المحاولة بعد قليل.', 503);
  }
}
