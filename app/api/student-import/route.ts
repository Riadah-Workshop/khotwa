import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {FIELDS, IMPORT_LIMITS, WRITES, classify, groupCounts, summarize, type ExistingStudent, type Options, type RawRow} from '../../../lib/student-import';
import {ORIGIN_SQL, cleanFileName} from '../../../lib/student-cleanup';

// Import students from a file the screen has already read (app/student-transfer.tsx reads Excel and CSV in the browser and sends rows).
//   POST {op:'preview', rows, options}   what would happen to every row (and how many students go to each grade and class); nothing is written
//   POST {op:'import',  rows, options}   the same decision, then the rows that are new are added and (when asked) the guardian
//                                        name and number of students that are already there are updated
// The decision is made here, again, from the school's own students: the preview on the screen is never trusted. Only the school's
// Student Affairs agent and the system administrator may import; the school comes from the signed session.
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
const fail = (message: string, status: number) => json({error: message}, status);
const E = env as unknown as {KHOTWA_PUBLIC_ORIGINS?: string};
const CELL = 6000;

function readRows(value: unknown): RawRow[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > IMPORT_LIMITS.rows) return null;
  const rows: RawRow[] = [];
  const seen = new Set<number>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const data = item as Record<string, unknown>;
    const number = data.row;
    if (typeof number !== 'number' || !Number.isInteger(number) || number < 1 || number > 1_000_000 || seen.has(number)) return null;
    seen.add(number);
    const row = {row: number} as RawRow;
    for (const field of FIELDS) row[field] = typeof data[field] === 'string' ? (data[field] as string).slice(0, CELL) : '';
    rows.push(row);
  }
  return rows;
}
function readOptions(value: unknown): Options {
  const data = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  return {updateExisting: data.updateExisting === true, sameName: data.sameName === 'add' ? 'add' : 'skip', noor: data.noor === true};
}

export async function POST(req: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const [access, user] = await Promise.all([getKhotwaAccess(), getChatGPTUser()]);
  if (!access || !user) return fail('يرجى تسجيل الدخول', 401);
  if (access.role !== 'deputy' && access.role !== 'main_admin') return fail('غير مسموح', 403);
  if (!trustedBrowserOrigin(req, E.KHOTWA_PUBLIC_ORIGINS, true)) return fail('طلب غير مسموح', 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return fail('صيغة غير صحيحة', 400);
  // Refuse a body that says it is huge before reading any of it (3 bytes cover one character of Arabic text).
  if (Number(req.headers.get('content-length')) > IMPORT_LIMITS.body * 3) return fail('الملف كبير. قسّمه إلى ملفات أصغر.', 413);
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > IMPORT_LIMITS.body) return fail('الملف كبير. قسّمه إلى ملفات أصغر.', 413);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('طلب غير صالح', 400);
    body = parsed;
  } catch {
    return fail('بيانات غير صحيحة', 400);
  }
  if (body.op !== 'preview' && body.op !== 'import') return fail('طلب غير صالح', 400);
  const rows = readRows(body.rows);
  if (!rows) return fail(`أرسل من صف واحد إلى ${IMPORT_LIMITS.rows} صف`, 400);
  const options = readOptions(body.options);

  try {
    const db = getTenantDb();
    const existing = (await db.prepare('SELECT id,name,grade,classroom,guardian,phone,active FROM students').all<ExistingStudent>()).results;
    const results = classify(rows, existing, options);
    const summary = summarize(results);
    // `shown` is the row as it will be saved (a Noor code already read as a grade and a class), for the rows the screen lists.
    const slim = results.map(({row, status, problems, warnings, changes, clean}) => {
      const listed = (status !== 'add' && status !== 'update') || warnings.length > 0;
      return {row, status, problems, warnings, ...(changes?.length ? {changes} : {}), ...(listed ? {shown: {name: clean.name, grade: clean.grade, classroom: clean.classroom}} : {})};
    });
    const groups = groupCounts(results);
    if (body.op === 'preview') return json({ok: true, summary, groups, results: slim});

    const now = new Date().toISOString();
    const statements: D1PreparedStatement[] = [];
    const addedIds: string[] = [];
    for (const r of results) {
      if (!WRITES.includes(r.status)) continue;
      if (r.status === 'add') {
        const studentId = crypto.randomUUID();
        addedIds.push(studentId);
        statements.push(db.prepare('INSERT INTO students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)')
          .bind(studentId, r.clean.name, r.clean.grade, r.clean.classroom, r.clean.guardian, r.clean.phone, r.clean.notes, now, now));
      } else if (r.existingId && r.changes?.length) {
        // Only the guardian's name and number, and only what the file actually has (an empty cell never erases anything).
        const set: string[] = [], values: string[] = [];
        if (r.changes.includes('guardian')) { set.push('guardian = ?'); values.push(r.clean.guardian); }
        if (r.changes.includes('phone')) { set.push('phone = ?'); values.push(r.clean.phone); }
        statements.push(db.prepare(`UPDATE students SET ${set.join(', ')}, updated_at = ? WHERE id = ? AND active = 1`).bind(...values, now, r.existingId));
      }
    }
    // One batch per 100 statements: a batch is all or nothing, so a failed chunk leaves its rows out entirely.
    for (let at = 0; at < statements.length; at += 100) await db.batch(statements.slice(at, at + 100));
    if (statements.length) {
      const batchId = crypto.randomUUID();
      const fileName = cleanFileName(body.fileName);
      const note = JSON.stringify({at: now, actor: user.displayName.slice(0, 120), added: summary.add, updated: summary.update, rows: summary.total, batch: batchId, file: fileName});
      await db.prepare("INSERT INTO settings(id,value) VALUES('lastStudentImport',?) ON CONFLICT(id) DO UPDATE SET value = excluded.value").bind(note).run();
      // Who added these students and from which file, so the administrator can later delete "the last import" or what one person added.
      // Best effort and after the students are saved: a failure here (for example the migration is not applied yet) never blocks an import.
      try {
        const origin = addedIds.map((id) => db.prepare(ORIGIN_SQL).bind(access.schoolId, 'import', batchId, fileName, user.userId.slice(0, 100), user.displayName.slice(0, 120), id));
        for (let at = 0; at < origin.length; at += 100) await db.batch(origin.slice(at, at + 100));
      } catch { console.error('khotwa_student_origin_failed'); }
    }
    return json({ok: true, summary, groups, results: slim, written: {added: summary.add, updated: summary.update}});
  } catch {
    return fail('تعذر إتمام الاستيراد. لم يُحفظ شيء أو حُفظ جزء منه؛ افتح دليل الطلاب وراجعه ثم أعد المحاولة.', 500);
  }
}
