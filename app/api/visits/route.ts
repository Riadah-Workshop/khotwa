import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {registrarDisplay, registrarName} from '../../../lib/registrar-name';
import {LIMITS, STATUS_LABELS, canMove, isDay, isStatus, newPortalToken, paragraph, parseVisit, portalPath, PROBLEM_TEXT, saudiDayEnd, saudiDayStart, visitView} from '../../../lib/visits';

// The Visitors screen of Student Affairs, for the school's own visitor portal (rules in lib/visits.ts, public side in
// app/api/visit/route.ts). The school always comes from the signed session, never from the request.
//   GET ?count=1        how many requests are waiting
//   GET ?from=&to=      the visits of those days (Saudi time), newest first, with the portal's state and address
//   GET ?events=<id>    the history of one visit
//   GET ?backup=1       every visit and its history, for download
//   GET ?report=1&from=&to=&source=&basis=&cursor=&snapshot=   the visitors report, in pages that belong to one moment (snapshot)
//   POST create         register a visitor standing at the gate
//   POST update         confirm entry, mark met or left, cancel, write notes, match the child to a student
//   POST portal-enable / portal-rotate / portal-disable   the public QR link
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
const fail = (message: string, status: number) => json({error: message}, status);
const E = env as unknown as {DB: D1Database; KHOTWA_PUBLIC_ORIGINS?: string; KHOTWA_APP_URL?: string};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = 'id,name,phone,reason,target,has_child,child_name,child_class,details,status,created_at,entered_at,meeting_at,left_at,notes,student_id,revision,source';

type Me = {schoolId: string; actor: string};
type PortalRow = {school_id: string; token: string; enabled: number; created_at: string; rotated_at: string};

async function whoAmI(): Promise<Me | Response> {
  const [access, user] = await Promise.all([getKhotwaAccess(), getChatGPTUser()]);
  if (!access || !user) return fail('يرجى تسجيل الدخول', 401);
  if (access.role !== 'deputy' && access.role !== 'main_admin') return fail('غير مسموح', 403);
  return {schoolId: access.schoolId, actor: registrarName(user.displayName, user.email).slice(0, 120)};
}

/** The address of the public form: the site's own address when it is configured, otherwise the screen builds it from where it is open. */
function portalInfo(portal: PortalRow | null) {
  const base = (E.KHOTWA_APP_URL || E.KHOTWA_PUBLIC_ORIGINS?.split(',')[0] || '').trim().replace(/\/+$/, '');
  if (!portal?.enabled) return {portal: {exists: !!portal, enabled: false, rotatedAt: portal?.rotated_at ?? ''}, portalUrl: '', portalPath: ''};
  const path = portalPath(portal.token);
  return {portal: {exists: true, enabled: true, rotatedAt: portal.rotated_at}, portalUrl: base ? `${base}${path}` : '', portalPath: path};
}
const portalOf = (schoolId: string) => E.DB.prepare('SELECT school_id,token,enabled,created_at,rotated_at FROM khotwa_visitor_portals WHERE school_id = ?').bind(schoolId).first<PortalRow>();

export async function GET(req: Request) {
  const me = await whoAmI();
  if (me instanceof Response) return me;
  try {
    const url = new URL(req.url);
    if (url.searchParams.has('count')) {
      const since = new Date(Date.now() - LIMITS.staleHours * 3600_000).toISOString();
      const row = await E.DB.prepare("SELECT COUNT(*) AS n FROM khotwa_visits WHERE school_id = ? AND status = 'waiting' AND created_at >= ?").bind(me.schoolId, since).first<{n: number}>();
      return json({waiting: row?.n ?? 0});
    }
    const eventsOf = url.searchParams.get('events');
    if (eventsOf) {
      const rows = (await E.DB.prepare('SELECT id,at,actor,summary FROM khotwa_visit_events WHERE visit_id = ? AND school_id = ? ORDER BY at DESC LIMIT 200').bind(eventsOf.slice(0, 80), me.schoolId).all<{id: string; at: string; actor: string; summary: string}>()).results;
      return json({events: registrarDisplay(rows)});
    }
    if (url.searchParams.has('backup')) {
      const visits = (await E.DB.prepare(`SELECT ${COLUMNS} FROM khotwa_visits WHERE school_id = ? ORDER BY created_at DESC LIMIT 50000`).bind(me.schoolId).all<Parameters<typeof visitView>[0]>()).results.map(visitView);
      const events = (await E.DB.prepare('SELECT id,visit_id,at,actor,summary FROM khotwa_visit_events WHERE school_id = ? ORDER BY at DESC LIMIT 100000').bind(me.schoolId).all()).results;
      return json({exportedAt: new Date().toISOString(), visits, events});
    }
    if (url.searchParams.has('report')) return await report(me, url);
    const from = url.searchParams.get('from') ?? '', to = url.searchParams.get('to') ?? '';
    if ((from && !isDay(from)) || (to && !isDay(to))) return fail('تاريخ غير صحيح', 400);
    const where = ['school_id = ?'], params: unknown[] = [me.schoolId];
    if (from) { where.push('created_at >= ?'); params.push(saudiDayStart(from)); }
    if (to) { where.push('created_at <= ?'); params.push(saudiDayEnd(to)); }
    const rows = (await E.DB.prepare(`SELECT ${COLUMNS} FROM khotwa_visits WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 1001`).bind(...params).all<Parameters<typeof visitView>[0]>()).results;
    const truncated = rows.length > 1000;
    return json({visits: rows.slice(0, 1000).map(visitView), truncated, ...portalInfo(await portalOf(me.schoolId))});
  } catch {
    return fail('تعذر تحميل الزيارات', 500);
  }
}

const REPORT_PAGE = 500;
const CURSOR = /^(\d{4}-\d{2}-\d{2}T[0-9:.]+Z)\|([0-9A-Za-z-]{8,80})$/;
const SNAPSHOT = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/;

/**
 * The visitors report: the same pages the period report screen reads from the visitors service before. `basis` says which moment
 * places a visit in the period (the request, or the confirmed entry). The first page fixes `snapshot`; every later page asks for the
 * same one, so a request that arrives while the report is loading cannot move the pages.
 */
async function report(me: Me, url: URL) {
  const q = url.searchParams;
  const from = q.get('from') ?? '', to = q.get('to') ?? '', source = q.get('source') ?? '', basis = q.get('basis') ?? 'created';
  if ((from && !isDay(from)) || (to && !isDay(to))) return fail('تاريخ غير صحيح', 400);
  if (source && source !== 'qr' && source !== 'gate') return fail('طلب غير صالح', 400);
  if (basis !== 'created' && basis !== 'entered') return fail('طلب غير صالح', 400);
  const snapshot = q.get('snapshot') || new Date().toISOString();
  if (!SNAPSHOT.test(snapshot)) return fail('طلب غير صالح', 400);
  const cursor = q.get('cursor') ?? '';
  const match = cursor ? CURSOR.exec(cursor) : null;
  if (cursor && !match) return fail('طلب غير صالح', 400);

  const column = basis === 'entered' ? 'entered_at' : 'created_at';
  const where = ['school_id = ?', 'created_at <= ?'], params: unknown[] = [me.schoolId, snapshot];
  if (basis === 'entered') where.push("entered_at != ''");
  if (source) { where.push('source = ?'); params.push(source); }
  if (from) { where.push(`${column} >= ?`); params.push(saudiDayStart(from)); }
  if (to) { where.push(`${column} <= ?`); params.push(saudiDayEnd(to)); }
  const total = (await E.DB.prepare(`SELECT COUNT(*) AS n FROM khotwa_visits WHERE ${where.join(' AND ')}`).bind(...params).first<{n: number}>())?.n ?? 0;
  const paged = [...where], pagedParams = [...params];
  if (match) { paged.push(`(${column} < ? OR (${column} = ? AND id < ?))`); pagedParams.push(match[1], match[1], match[2]); }
  const rows = (await E.DB.prepare(`SELECT ${COLUMNS} FROM khotwa_visits WHERE ${paged.join(' AND ')} ORDER BY ${column} DESC, id DESC LIMIT ${REPORT_PAGE + 1}`).bind(...pagedParams).all<Parameters<typeof visitView>[0]>()).results;
  const page = rows.slice(0, REPORT_PAGE);
  const last = page[page.length - 1];
  const nextCursor = rows.length > REPORT_PAGE && last ? `${basis === 'entered' ? last.entered_at : last.created_at}|${last.id}` : null;
  return json({rows: registrarDisplay(page.map(visitView)), total, snapshot, nextCursor});
}

export async function POST(req: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const me = await whoAmI();
  if (me instanceof Response) return me;
  if (!trustedBrowserOrigin(req, E.KHOTWA_PUBLIC_ORIGINS, true)) return fail('طلب غير مسموح', 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return fail('صيغة غير صحيحة', 400);
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 12_000) return fail('الطلب كبير', 413);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('طلب غير صالح', 400);
    body = parsed;
  } catch {
    return fail('بيانات غير صحيحة', 400);
  }
  try {
    switch (body.op) {
      case 'create': return await createAtGate(me, body);
      case 'update': return await update(me, body);
      case 'portal-enable': case 'portal-rotate': case 'portal-disable': return await managePortal(me, body.op);
      default: return fail('طلب غير صالح', 400);
    }
  } catch {
    return fail('تعذر تنفيذ العملية', 500);
  }
}

const eventStatement = (visitId: string, schoolId: string, actor: string, summary: string, at: string) =>
  E.DB.prepare('INSERT INTO khotwa_visit_events(id,visit_id,school_id,at,actor,summary) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(), visitId, schoolId, at, actor, summary);

/** A visitor who walks up to Student Affairs. The same id sent twice (a double tap) is one visit. */
async function createAtGate(me: Me, body: Record<string, unknown>) {
  const parsed = parseVisit(body, {publicForm: false});
  if (!parsed.ok) return fail(PROBLEM_TEXT[parsed.problem], 400);
  const id = typeof body.id === 'string' && UUID.test(body.id) ? body.id.toLowerCase() : crypto.randomUUID();
  const existing = await E.DB.prepare('SELECT school_id FROM khotwa_visits WHERE id = ?').bind(id).first<{school_id: string}>();
  if (existing) return existing.school_id === me.schoolId ? json({ok: true, id, duplicate: true}) : fail('تعذر الحفظ', 409);
  const v = parsed.value, now = new Date().toISOString();
  await E.DB.batch([
    E.DB.prepare(`INSERT INTO khotwa_visits(id,school_id,name,phone,reason,target,has_child,child_name,child_class,details,status,created_at,source) VALUES(?,?,?,?,?,?,?,?,?,?,'waiting',?,'gate')`)
      .bind(id, me.schoolId, v.name, v.phone, v.reason, v.target, v.hasChild ? 1 : 0, v.childName, v.childClass, v.details, now),
    eventStatement(id, me.schoolId, me.actor, 'سُجل الزائر عند البوابة', now),
  ]);
  return json({ok: true, id});
}

async function update(me: Me, body: Record<string, unknown>) {
  const id = typeof body.id === 'string' ? body.id.slice(0, 80) : '';
  const revision = Number(body.revision);
  if (!id || !Number.isInteger(revision)) return fail('طلب غير صالح', 400);
  const row = await E.DB.prepare(`SELECT ${COLUMNS} FROM khotwa_visits WHERE id = ? AND school_id = ?`).bind(id, me.schoolId).first<Parameters<typeof visitView>[0]>();
  if (!row) return fail('الزيارة غير موجودة', 404);
  if (row.revision !== revision) return fail('عُدّلت هذه الزيارة من جهاز آخر. حدّث الصفحة ثم أعد المحاولة.', 409);

  const sets: string[] = [], params: unknown[] = [], summaries: string[] = [], now = new Date().toISOString();
  if (body.status !== undefined && body.status !== row.status) {
    if (!isStatus(body.status) || !isStatus(row.status) || !canMove(row.status, body.status)) return fail('لا يمكن تغيير الحالة بهذا الترتيب', 400);
    sets.push('status = ?'); params.push(body.status);
    if (body.status === 'inside') { sets.push('entered_at = ?'); params.push(now); }
    if (body.status === 'met') { sets.push('meeting_at = ?'); params.push(now); }
    if (body.status === 'left') { sets.push('left_at = ?'); params.push(now); }
    summaries.push(`تغيرت الحالة إلى: ${STATUS_LABELS[body.status]}`);
  }
  if (body.notes !== undefined) {
    const notes = paragraph(body.notes, LIMITS.notes);
    if (notes !== row.notes) { sets.push('notes = ?'); params.push(notes); summaries.push('تم تحديث الملاحظات'); }
  }
  if (body.studentId !== undefined) {
    const studentId = typeof body.studentId === 'string' ? body.studentId.slice(0, 80) : '';
    if (studentId !== row.student_id) {
      if (studentId) {
        // Only a student of this school can be matched: the school's own database is the one that answers.
        const student = await getTenantDb().prepare('SELECT id,name FROM students WHERE id = ?').bind(studentId).first<{id: string; name: string}>();
        if (!student) return fail('اختر طالبًا من دليل المدرسة', 400);
        summaries.push(`تمت مطابقة الابن بالطالب: ${student.name}`);
      } else summaries.push('أُلغيت مطابقة الابن');
      sets.push('student_id = ?'); params.push(studentId);
    }
  }
  if (!sets.length) return json({ok: true, visit: visitView(row), unchanged: true});

  // The revision in the WHERE clause is the lock: of two people who saved from the same screen, only the first changes the row.
  const updated = await E.DB.prepare(`UPDATE khotwa_visits SET ${sets.join(', ')}, revision = revision + 1 WHERE id = ? AND school_id = ? AND revision = ?`).bind(...params, id, me.schoolId, revision).run();
  if ((updated.meta?.changes ?? 0) !== 1) return fail('عُدّلت هذه الزيارة من جهاز آخر. حدّث الصفحة ثم أعد المحاولة.', 409);
  // The history line is written only for the save that won. If it cannot be written the change still stands.
  await eventStatement(id, me.schoolId, me.actor, summaries.join('، '), now).run().catch(() => undefined);
  const fresh = await E.DB.prepare(`SELECT ${COLUMNS} FROM khotwa_visits WHERE id = ? AND school_id = ?`).bind(id, me.schoolId).first<Parameters<typeof visitView>[0]>();
  return json({ok: true, visit: fresh ? visitView(fresh) : null});
}

/** Turn the public link on, change it (the printed QR stops working) or turn it off. */
async function managePortal(me: Me, op: 'portal-enable' | 'portal-rotate' | 'portal-disable') {
  const now = new Date().toISOString();
  const current = await portalOf(me.schoolId);
  if (op === 'portal-disable') {
    if (current) await E.DB.prepare('UPDATE khotwa_visitor_portals SET enabled = 0, updated_by = ? WHERE school_id = ?').bind(me.actor, me.schoolId).run();
  } else if (!current) {
    await E.DB.prepare('INSERT INTO khotwa_visitor_portals(school_id,token,enabled,created_at,updated_by) VALUES(?,?,1,?,?)').bind(me.schoolId, newPortalToken(), now, me.actor).run();
  } else if (op === 'portal-rotate') {
    await E.DB.prepare('UPDATE khotwa_visitor_portals SET token = ?, enabled = 1, rotated_at = ?, updated_by = ? WHERE school_id = ?').bind(newPortalToken(), now, me.actor, me.schoolId).run();
  } else if (!current.enabled) {
    await E.DB.prepare('UPDATE khotwa_visitor_portals SET enabled = 1, updated_by = ? WHERE school_id = ?').bind(me.actor, me.schoolId).run();
  }
  return json({ok: true, ...portalInfo(await portalOf(me.schoolId))});
}

