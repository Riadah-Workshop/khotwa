// Leave requests, the school's side (lib/leave-requests.ts, docs/LEAVE-REQUESTS.md).
//
//   GET   ?count=1                       how many requests wait for an answer (the number on the menu)
//   GET   ?status=pending|approved|declined|cancelled|all   the school's requests, waiting ones first
//   POST  {op: 'decide', id, decision: 'approved'|'declined', note?}   answer a request; the parent is told
//         {op: 'hours', start, end}                                  the school's hours for parents' requests («08:00», «12:30»)
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, never the request's, and a
// request of another school is simply "not found".
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {parentKey} from '../../../lib/notifications';
import {LEAVE_LIMITS, LEAVE_PROBLEMS, cleanLeaveText, decisionNotice, isLeaveDecision, isLeaveStatus, staffLeaveView} from '../../../lib/leave-requests';
import type {LeaveRow} from '../../../lib/leave-requests';
import {HOURS_KEYS, hoursFromSettings, hoursProblem} from '../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {leavePush, sendPush} from '../../../lib/push';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, LEAVE_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';

/** Of these student ids, the ones that are still active students of this school. */
async function activeIds(ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const db = getTenantDb();
  for (let index = 0; index < ids.length; index += 50) {
    const part = ids.slice(index, index + 50);
    const rows = (await db.prepare(`SELECT id FROM students WHERE active = 1 AND id IN (${part.map(() => '?').join(',')})`).bind(...part).all<{id: string}>()).results;
    for (const row of rows) found.add(row.id);
  }
  return found;
}

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    const counts = Object.fromEntries((await env.DB!.prepare('SELECT status, COUNT(*) AS n FROM khotwa_leave_requests WHERE school_id = ? GROUP BY status').bind(access.schoolId).all<{status: string; n: number}>()).results.map((row) => [row.status, row.n]));
    if (url.searchParams.get('count') === '1') return json({pending: counts.pending ?? 0});
    const wanted = url.searchParams.get('status') ?? 'pending';
    if (wanted !== 'all' && !isLeaveStatus(wanted)) return json({error: 'حالة غير صحيحة'}, 400);
    const rows = (await env.DB!.prepare(
      `SELECT * FROM khotwa_leave_requests WHERE school_id = ?1 AND (?2 = 'all' OR status = ?2)
        ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, CASE WHEN status = 'pending' THEN leave_date END ASC, CASE WHEN status = 'pending' THEN leave_time END ASC, created_at DESC LIMIT ?3`,
    ).bind(access.schoolId, wanted, LEAVE_LIMITS.list).all<LeaveRow>()).results;
    // A child who is no longer an active student of the school drops out of the list.
    const active = await activeIds([...new Set(rows.map((row) => row.student_id))]);
    // The hours a parent may send a request in (this school's own setting, else 8:00 to 12:30).
    const hours = hoursFromSettings((await getTenantDb().prepare('SELECT id, value FROM settings WHERE id IN (?, ?)').bind(HOURS_KEYS.start, HOURS_KEYS.end).all<{id: string; value: string}>()).results);
    return json({
      hours,
      counts: {pending: counts.pending ?? 0, approved: counts.approved ?? 0, declined: counts.declined ?? 0, cancelled: counts.cancelled ?? 0},
      requests: rows.filter((row) => active.has(row.student_id)).map(staffLeaveView),
    });
  } catch {
    return json({error: 'تعذر تحميل طلبات الاستئذان'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (!user || !access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  try {
    const raw = await request.text();
    if (raw.length > 4000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || (body.op !== 'decide' && body.op !== 'hours')) return json({error: 'طلب غير صحيح'}, 400);
    if (body.op === 'hours') {
      const problem = hoursProblem(body.start, body.end);
      if (problem) return refuse(problem === 'order' ? 'hours_order' : 'hours_format');
      const db = getTenantDb();
      const save = (id: string, value: string) => db.prepare('INSERT INTO settings(id, value) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').bind(id, value);
      await db.batch([save(HOURS_KEYS.start, body.start as string), save(HOURS_KEYS.end, body.end as string)]);
      return json({ok: true, hours: {start: body.start, end: body.end}});
    }
    if (typeof body.id !== 'string' || !body.id || body.id.length > 80) return refuse('not_found', 404);
    if (!isLeaveDecision(body.decision)) return refuse('decision');
    const note = cleanLeaveText(body.note, LEAVE_LIMITS.note.max + 1);
    if (note.length > LEAVE_LIMITS.note.max) return refuse('note');

    const row = await env.DB!.prepare('SELECT * FROM khotwa_leave_requests WHERE id = ? AND school_id = ?').bind(body.id, access.schoolId).first<LeaveRow>();
    if (!row) return refuse('not_found', 404);
    const now = new Date().toISOString();
    const name = (user.fullName || user.displayName || '').slice(0, 120);
    // Only a request that is still waiting is answered, and only once: the update is the check.
    const done = await env.DB!.prepare("UPDATE khotwa_leave_requests SET status = ?, decided_at = ?, decided_by = ?, decided_by_name = ?, decision_note = ? WHERE id = ? AND school_id = ? AND status = 'pending'")
      .bind(body.decision, now, user.userId, name, note, row.id, access.schoolId).run();
    if (!done.meta.changes) return refuse('answered', 409);

    // The parent is told. The answer stands even if the notice cannot be written.
    let notified = true;
    try {
      const school = await env.DB!.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(access.schoolId).first<{name: string}>();
      const notice = decisionNotice({decision: body.decision, studentName: row.student_name, date: row.leave_date, time: row.leave_time, note});
      const notificationId = crypto.randomUUID();
      await env.DB!.batch([
        env.DB!.prepare(
          `INSERT INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
           VALUES(?, 'student', 'exit', 'normal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(notificationId, notice.title, notice.body, access.schoolId, school?.name ?? '', row.student_id, row.student_name, user.userId, access.role, name, now),
        env.DB!.prepare('INSERT INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(notificationId, parentKey(row.parent_phone), now),
      ]);
      // The parent's phone is told the answer is in (lib/push.ts); the answer and the notice are saved whether or not the push goes out.
      await sendPush(env, [row.parent_phone], leavePush(notificationId));
    } catch (error) {
      notified = false;
      console.error('khotwa_leave_notice_failed', error instanceof Error ? error.name : 'unknown');
    }
    return json({ok: true, status: body.decision, notified});
  } catch (error) {
    console.error('khotwa_leave_decision_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ القرار. حاول مرة أخرى.'}, 503);
  }
}
