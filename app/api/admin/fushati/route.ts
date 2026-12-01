import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getKhotwaAccess, getChatGPTUser} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {tableName} from '../../../../lib/school-tenancy';
import {audit as fushatiAudit} from '../../../../lib/fushati/core';
import {matchesQuery} from '../../../../lib/student-cleanup';
import {
  FUSHATI_LIMITS, REQUEST_ID, STEPS, confirmMatches, countStep, deleteStep, filesStep, moneySql, type Kind,
} from '../../../../lib/fushati-cleanup';

// Deleting cafeteria (Fushati) data, for the system administrator only (docs/FUSHATI-DELETE.md). Operations: overview, list, preview, delete.
// The cafeteria's own screens refuse to delete anything that has money records; this is the one place that does, after a preview that
// says what the money is, and a typed confirmation. Everything is decided here: the screen only says what the administrator picked.
export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'private, no-store'}});
const fail = (error: string, status: number) => json({error}, status);

const id = z.string().regex(REQUEST_ID);
const envelope = z.object({op: z.enum(['overview', 'list', 'preview', 'delete'])}).passthrough();
const target = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('accounts'), cafeteriaId: id, ids: z.array(id).min(1).max(FUSHATI_LIMITS.run).optional(), all: z.literal(true).optional(), q: z.string().max(FUSHATI_LIMITS.text).optional(), exclude: z.array(id).max(FUSHATI_LIMITS.exclude).optional()}).strict(),
  z.object({kind: z.literal('cafeteria'), id}).strict(),
  z.object({kind: z.literal('menu'), cafeteriaId: id, ids: z.array(id).min(1).max(FUSHATI_LIMITS.run)}).strict(),
  z.object({kind: z.literal('user'), id}).strict(),
]);
const listing = z.object({kind: z.enum(['accounts', 'menu']), cafeteriaId: id, q: z.string().max(FUSHATI_LIMITS.text).optional(), page: z.number().int().min(0).max(100000).optional()});

type Cafeteria = {id: string; name: string; schoolId: string; schoolName: string; schoolCode: string};
type AccountRow = {id: string; studentId: string; balanceMinor: number; active: number; name: string | null; grade: string | null; classroom: string | null; phone: string | null; guardian: string | null; transfers: number; purchases: number};

/** The cafeteria with its school, or null. Reads the cafeteria row, never a school id from the request. */
async function cafeteriaOf(db: D1Database, cafeteriaId: string): Promise<Cafeteria | null> {
  return db.prepare('SELECT c.id, c.name, c.school_id AS schoolId, s.name AS schoolName, s.code AS schoolCode FROM fushati_cafeterias c JOIN khotwa_schools s ON s.id = c.school_id WHERE c.id = ?').bind(cafeteriaId).first<Cafeteria>();
}

/** The accounts of one cafeteria with the student each belongs to (the student may be gone: the name is then null), newest names first by name. */
async function accountsOf(db: D1Database, cafe: Cafeteria, only?: string[]): Promise<{rows: AccountRow[]; tooMany: boolean}> {
  const students = `"${tableName(cafe.schoolId, 'students')}"`;
  const columns = `a.id, a.student_id AS studentId, a.balance_minor AS balanceMinor, a.active, s.name, s.grade, s.classroom, s.phone, s.guardian,
    (SELECT COUNT(*) FROM fushati_transfers t WHERE t.account_id = a.id) AS transfers, (SELECT COUNT(*) FROM fushati_purchases p WHERE p.account_id = a.id) AS purchases`;
  const from = `FROM fushati_accounts a LEFT JOIN ${students} s ON s.id = a.student_id WHERE a.cafeteria_id = ?`;
  const limit = FUSHATI_LIMITS.matched + 1;
  const result = only
    ? (await db.prepare(`SELECT ${columns} ${from} AND a.id IN (SELECT value FROM json_each(?)) ORDER BY s.name, a.id LIMIT ?`).bind(cafe.id, JSON.stringify(only), limit).all<AccountRow>()).results
    : (await db.prepare(`SELECT ${columns} ${from} ORDER BY s.name, a.id LIMIT ?`).bind(cafe.id, limit).all<AccountRow>()).results;
  const tooMany = result.length > FUSHATI_LIMITS.matched;
  return {rows: tooMany ? result.slice(0, FUSHATI_LIMITS.matched) : result, tooMany};
}

type Resolved = {
  kind: Kind;
  param: string;
  /** What the administrator types to confirm, and what to call it on screen. */
  confirm: {type: 'school' | 'name'; expected: string};
  title: string;
  school: {name: string; code: string} | null;
  /** The cafeteria or the person; recorded in the audit. */
  subject: {schoolId: string; key: string};
  later: number;
  sample: string[];
  extra: {purchasesWithItems?: number};
};

/** Finds again what the target names. A bad target is a Response; the screen's picture of it is never trusted. */
async function resolve(db: D1Database, t: z.infer<typeof target>): Promise<Resolved | Response> {
  if (t.kind === 'user') {
    const user = await db.prepare('SELECT id, full_name AS name, role FROM fushati_users WHERE id = ?').bind(t.id).first<{id: string; name: string; role: string}>();
    if (!user) return fail('الحساب غير موجود', 404);
    return {kind: 'user', param: user.id, confirm: {type: 'name', expected: user.name}, title: user.name, school: null, subject: {schoolId: '', key: `user:${user.id}`}, later: 0, sample: [user.name], extra: {}};
  }
  const cafe = await cafeteriaOf(db, t.kind === 'cafeteria' ? t.id : t.cafeteriaId);
  if (!cafe) return fail('المقصف غير موجود', 404);
  const school = {name: cafe.schoolName, code: cafe.schoolCode};
  const confirm = {type: 'school' as const, expected: cafe.schoolCode};
  if (t.kind === 'cafeteria') return {kind: 'cafeteria', param: cafe.id, confirm, title: cafe.name, school, subject: {schoolId: cafe.schoolId, key: `cafeteria:${cafe.id}`}, later: 0, sample: [cafe.name], extra: {}};
  if (t.kind === 'menu') {
    const items = (await db.prepare('SELECT id, name FROM fushati_menu_items WHERE cafeteria_id = ? AND id IN (SELECT value FROM json_each(?)) ORDER BY name').bind(cafe.id, JSON.stringify(t.ids)).all<{id: string; name: string}>()).results;
    const list = JSON.stringify(items.map((item) => item.id));
    const sold = await db.prepare("SELECT COUNT(DISTINCT p.id) AS n FROM fushati_purchases p, json_each(p.items_json) line WHERE p.cafeteria_id = ? AND json_extract(line.value, '$.id') IN (SELECT value FROM json_each(?))").bind(cafe.id, list).first<{n: number}>();
    return {kind: 'menu', param: list, confirm, title: cafe.name, school, subject: {schoolId: cafe.schoolId, key: `menu:${cafe.id}:${items.length}`}, later: 0, sample: items.slice(0, 10).map((item) => item.name), extra: {purchasesWithItems: sold?.n ?? 0}};
  }
  // accounts: named, or every account of the cafeteria that a search matches, minus the ones left out
  let rows: AccountRow[];
  if (t.ids) rows = (await accountsOf(db, cafe, t.ids)).rows;
  else if (t.all) {
    const found = await accountsOf(db, cafe);
    if (found.tooMany) return fail(`البحث يطابق أكثر من ${FUSHATI_LIMITS.matched} حساب. ضيّق البحث ثم أعد المحاولة.`, 400);
    const left = new Set(t.exclude ?? []);
    rows = found.rows.filter((row) => !left.has(row.id) && matchesQuery(t.q ?? '', {name: row.name ?? '', phone: row.phone ?? '', guardian: row.guardian ?? ''}));
  } else return fail('طلب غير صالح', 400);
  const run = rows.slice(0, FUSHATI_LIMITS.run);
  return {
    kind: 'accounts', param: JSON.stringify(run.map((row) => row.id)), confirm, title: cafe.name, school, subject: {schoolId: cafe.schoolId, key: `accounts:${cafe.id}:${run.length}`},
    later: rows.length - run.length, sample: run.slice(0, 10).map((row) => row.name ?? '—'), extra: {},
  };
}

/** What the steps would remove right now: rows per table, the money, and the private files. The same WHERE the deletion uses. */
async function measure(db: D1Database, r: Resolved) {
  const lines: {table: string; ar: string; en: string; count: number}[] = [];
  const files: string[] = [];
  let primary = 0;
  for (const step of STEPS[r.kind]) {
    const n = (await db.prepare(countStep(step)).bind(r.param).first<{n: number}>())?.n ?? 0;
    if (step.primary) primary = n;
    if (n > 0) lines.push({table: step.table, ar: step.ar, en: step.en, count: n});
    const sql = filesStep(step);
    if (sql && n > 0) for (const row of (await db.prepare(sql).bind(r.param).all<{file: string}>()).results) files.push(row.file);
  }
  const money = moneySql(r.kind);
  const balanceMinor = money ? (await db.prepare(money.balance).bind(r.param).first<{n: number}>())?.n ?? 0 : 0;
  const transfersMinor = money ? (await db.prepare(money.transfers).bind(r.param).first<{n: number}>())?.n ?? 0 : 0;
  return {lines, files, primary, balanceMinor, transfersMinor};
}

async function audit(db: D1Database, operation: string, schoolId: string, key: string) {
  const user = await getChatGPTUser();
  const row = crypto.randomUUID();
  await db.prepare("INSERT INTO khotwa_admin_delete_audit(id, actor_email, operation, school_id, record_key, stage, created_at) VALUES(?, ?, ?, ?, ?, 'requested', ?)")
    .bind(row, user?.email || 'unknown', operation, schoolId, key.slice(0, 200), new Date().toISOString()).run();
  return async () => { await db.prepare("UPDATE khotwa_admin_delete_audit SET stage = 'completed', completed_at = ? WHERE id = ?").bind(new Date().toISOString(), row).run(); };
}

export async function POST(req: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'main_admin') return fail('صلاحية مدير النظام فقط', 403);
  if (!trustedBrowserOrigin(req, (env as unknown as {KHOTWA_PUBLIC_ORIGINS?: string}).KHOTWA_PUBLIC_ORIGINS, true)) return fail('طلب غير مسموح', 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return fail('صيغة غير صحيحة', 400);
  let body: z.infer<typeof envelope>;
  try {
    const raw = await req.text();
    if (raw.length > FUSHATI_LIMITS.body) return fail('الطلب كبير', 413);
    body = envelope.parse(JSON.parse(raw));
  } catch { return fail('طلب غير صالح', 400); }

  try {
    const db = env.DB!;

    if (body.op === 'overview') {
      const [cafeterias, users] = await Promise.all([
        db.prepare(`SELECT c.id, c.name, c.active, c.school_id AS schoolId, s.name AS schoolName, s.code AS schoolCode,
            (SELECT COUNT(*) FROM fushati_accounts a WHERE a.cafeteria_id = c.id) AS accounts,
            (SELECT COALESCE(SUM(a.balance_minor), 0) FROM fushati_accounts a WHERE a.cafeteria_id = c.id) AS balanceMinor,
            (SELECT COUNT(*) FROM fushati_transfers t WHERE t.cafeteria_id = c.id) AS transfers,
            (SELECT COUNT(*) FROM fushati_purchases p WHERE p.cafeteria_id = c.id) AS purchases,
            (SELECT COUNT(*) FROM fushati_menu_items m WHERE m.cafeteria_id = c.id) AS menuItems,
            (SELECT COUNT(*) FROM fushati_assignments x WHERE x.cafeteria_id = c.id) AS staff
          FROM fushati_cafeterias c JOIN khotwa_schools s ON s.id = c.school_id ORDER BY s.name, c.name LIMIT 500`).all(),
        db.prepare(`SELECT u.id, u.full_name AS name, u.role, u.active, u.phone,
            (SELECT COUNT(*) FROM fushati_assignments x WHERE x.user_id = u.id) AS cafeterias,
            (SELECT COUNT(*) FROM fushati_subscription_payments p WHERE p.user_id = u.id) AS payments
          FROM fushati_users u ORDER BY u.role, u.full_name LIMIT 500`).all(),
      ]);
      return json({ok: true, cafeterias: cafeterias.results, users: users.results, limits: {run: FUSHATI_LIMITS.run, page: FUSHATI_LIMITS.page}});
    }

    if (body.op === 'list') {
      const parsed = listing.safeParse(body);
      if (!parsed.success) return fail('طلب غير صالح', 400);
      const {kind, cafeteriaId, q = '', page = 0} = parsed.data;
      const cafe = await cafeteriaOf(db, cafeteriaId);
      if (!cafe) return fail('المقصف غير موجود', 404);
      if (kind === 'menu') {
        const rows = (await db.prepare('SELECT id, name, category, price_minor AS priceMinor, active FROM fushati_menu_items WHERE cafeteria_id = ? ORDER BY name LIMIT 1000').bind(cafe.id).all<{id: string; name: string; category: string; priceMinor: number; active: number}>()).results;
        return json({ok: true, total: rows.length, page: 0, pageSize: rows.length, rows});
      }
      const found = await accountsOf(db, cafe);
      const matching = found.rows.filter((row) => matchesQuery(q, {name: row.name ?? '', phone: row.phone ?? '', guardian: row.guardian ?? ''}));
      const start = page * FUSHATI_LIMITS.page;
      return json({
        ok: true, total: matching.length, tooMany: found.tooMany, page, pageSize: FUSHATI_LIMITS.page,
        rows: matching.slice(start, start + FUSHATI_LIMITS.page).map((row) => ({
          id: row.id, name: row.name, grade: row.grade, classroom: row.classroom, balanceMinor: row.balanceMinor, active: row.active === 1, transfers: row.transfers, purchases: row.purchases,
        })),
      });
    }

    // ---- preview and delete ----
    const parsedTarget = target.safeParse((body as Record<string, unknown>).target);
    if (!parsedTarget.success) return fail('طلب غير صالح', 400);
    if (parsedTarget.data.kind === 'accounts' && Boolean(parsedTarget.data.ids) === Boolean(parsedTarget.data.all)) return fail('طلب غير صالح', 400);
    const resolved = await resolve(db, parsedTarget.data);
    if (resolved instanceof Response) return resolved;
    const measured = await measure(db, resolved);

    if (body.op === 'preview') {
      return json({
        ok: true, kind: resolved.kind, title: resolved.title, school: resolved.school, confirm: resolved.confirm,
        primary: measured.primary, later: resolved.later, balanceMinor: measured.balanceMinor, transfersMinor: measured.transfersMinor,
        files: measured.files.length, lines: measured.lines, sample: resolved.sample, purchasesWithItems: resolved.extra.purchasesWithItems ?? 0,
      });
    }

    // ---- delete ----
    const data = body as Record<string, unknown>;
    if (!confirmMatches(data.confirmCode, resolved.confirm.expected)) return fail(resolved.confirm.type === 'school' ? 'تأكيد رمز المدرسة غير مطابق' : 'تأكيد الاسم غير مطابق', 400);
    if (measured.primary === 0) return fail('لا يوجد ما يُحذف في هذا الاختيار.', 409);
    const expect = z.object({primary: z.number(), balanceMinor: z.number()}).safeParse(data.expect);
    if (!expect.success || expect.data.primary !== measured.primary || expect.data.balanceMinor !== measured.balanceMinor) {
      return fail('تغيّر ما سيُحذف منذ المعاينة (عدد الحسابات أو الأرصدة). راجع المعاينة ثم أعد المحاولة.', 409);
    }
    const bucket = (env as unknown as {BUCKET?: R2Bucket}).BUCKET;
    if (measured.files.length && !bucket) return fail('تعذر الحذف: ملفات الإيصالات الخاصة غير متاحة. لم يُحذف شيء.', 503);

    const completeAudit = await audit(db, `delete-fushati:${resolved.kind}`, resolved.subject.schoolId, resolved.subject.key);
    try {
      await db.batch(STEPS[resolved.kind].map((step) => db.prepare(deleteStep(step)).bind(resolved.param)));
    } catch (error) {
      if (/FOREIGN KEY constraint/i.test(String(error instanceof Error ? error.message : ''))) return fail('ظهرت سجلات جديدة أثناء الحذف، فلم يُحذف أي شيء. أعد المعاينة ثم حاول مرة أخرى.', 409);
      throw error;
    }
    // The rows are gone for good now; the private receipt files go with them. A file that cannot be deleted is counted, not hidden.
    let filesFailed = 0;
    for (let at = 0; at < measured.files.length; at += FUSHATI_LIMITS.fileChunk) {
      try { await bucket!.delete(measured.files.slice(at, at + FUSHATI_LIMITS.fileChunk)); } catch { filesFailed += Math.min(FUSHATI_LIMITS.fileChunk, measured.files.length - at); console.error('khotwa_fushati_receipt_cleanup_failed'); }
    }
    // The deletion is done; a failure to write the history must not report it as failed.
    try {
      await completeAudit();
      const who = await getChatGPTUser();
      await fushatiAudit(who?.userId || who?.email || 'main_admin', `admin-delete-${resolved.kind}`, resolved.kind === 'user' ? 'user' : 'cafeteria', resolved.subject.key, JSON.stringify({primary: measured.primary, balanceMinor: measured.balanceMinor, files: measured.files.length, filesFailed}));
    } catch { console.error('khotwa_fushati_cleanup_audit_failed'); }
    return json({ok: true, deleted: measured.primary, later: resolved.later, balanceMinor: measured.balanceMinor, files: measured.files.length, filesFailed});
  } catch (error) {
    console.error('khotwa_fushati_cleanup_failed', String(error));
    return fail('تعذر تنفيذ العملية. تأكد من تطبيق ترحيلات قاعدة البيانات ثم أعد المحاولة.', 503);
  }
}
