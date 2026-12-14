// Leave requests, the parent's side (lib/leave-requests.ts, docs/LEAVE-REQUESTS.md).
//
//   GET   the parent's own requests, over every school the account is linked to
//   POST  {op: 'create', schoolId, studentId, date, time, reason}   ask for a child to leave on a date at a time («10:30») inside school hours
//         {op: 'cancel', id}                                  take back a request nobody has answered yet
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the
// signed session, never from the request. A child can be asked for only when the parent's own grant in that school names the child and the
// number on the child's record is the parent's.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {runWithSchool, getTenantDb} from '../../../../lib/school-tenancy';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentPhone} from '../../../../lib/parent-view';
import {LEAVE_LIMITS, LEAVE_PROBLEMS, leaveDateProblem, leaveReason, parentLeaveView} from '../../../../lib/leave-requests';
import {HOURS_KEYS, earliestLeaveDay, hoursFromSettings, leaveMomentPast, leaveTimeProblem, saudiNow} from '../../../../lib/school-calendar';
import type {SchoolHours} from '../../../../lib/school-calendar';
import {loadHolidays} from '../../../../lib/school-calendar-db';
import type {LeaveRow} from '../../../../lib/leave-requests';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, LEAVE_PROBLEMS);

type Child = {id: string; name: string; grade: string; classroom: string; phone: string; active: number};

/** The school's hours for leave requests (its own setting, else 8:00 to 12:30), read in the school's own tables. */
async function hoursOf(schoolId: string, phone: string): Promise<SchoolHours> {
  return runWithSchool({schoolId, role: 'parent', identity: phone}, async () => {
    const rows = (await getTenantDb().prepare('SELECT id, value FROM settings WHERE id IN (?, ?)').bind(HOURS_KEYS.start, HOURS_KEYS.end).all<{id: string; value: string}>()).results;
    return hoursFromSettings(rows);
  });
}

/** The child, when this parent may ask for him in this school (the school comes from the parent's own links, read by the caller). */
async function childOf(schoolId: string, phone: string, studentId: string): Promise<Child | null> {
  return runWithSchool({schoolId, role: 'parent', identity: phone}, async () => {
    const db = getTenantDb();
    const grant = await db.prepare('SELECT student_ids FROM parent_grants WHERE phone = ? AND enabled = 1').bind(phone).first<{student_ids: string}>();
    let ids: unknown = [];
    try { ids = JSON.parse(grant?.student_ids ?? '[]'); } catch { return null; }
    if (!Array.isArray(ids) || !ids.includes(studentId)) return null;
    const child = await db.prepare('SELECT id, name, grade, classroom, phone, active FROM students WHERE id = ?').bind(studentId).first<Child>();
    if (!child?.active || parentPhone(child.phone) !== phone) return null;
    return child;
  });
}

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const linked = new Set((await parentLinkedSchools(env.DB!, access.parentPhone)).map((school) => school.id));
    const rows = (await env.DB!.prepare(
      `SELECT r.*, s.name AS school_name FROM khotwa_leave_requests r JOIN khotwa_schools s ON s.id = r.school_id
        WHERE r.parent_phone = ? ORDER BY r.created_at DESC LIMIT ?`,
    ).bind(access.parentPhone, LEAVE_LIMITS.list).all<LeaveRow & {school_name: string}>()).results;
    const moment = new Date();
    const now = saudiNow(moment);
    const today = now.day;
    const holidays = await loadHolidays(env.DB!);
    // For each school the account is linked to: the hours a leave time must fall in, and the first day a leave can still be asked for there
    // (a parent may send at any hour, so after the school day is over the first day is the next school day).
    const schools: Record<string, {start: string; end: string; earliest: string}> = {};
    for (const school of await parentLinkedSchools(env.DB!, access.parentPhone)) {
      const hours = await hoursOf(school.id, access.parentPhone);
      schools[school.id] = {start: hours.start, end: hours.end, earliest: earliestLeaveDay(now, hours, holidays) ?? today};
    }
    const upcoming = holidays.filter((holiday) => holiday.end >= today).map((holiday) => ({name: holiday.name, nameEn: holiday.nameEn ?? '', start: holiday.start, end: holiday.end}));
    return json({now: moment.toISOString(), today, daysAhead: LEAVE_LIMITS.daysAhead, schools, holidays: upcoming, requests: rows.filter((row) => linked.has(row.school_id)).map(parentLeaveView)});
  } catch {
    return json({error: 'تعذر تحميل طلبات الاستئذان'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  // Same rule as before (the origin check, and a JSON body), but a refusal now says which check failed. The words after «طلب غير مسموح» are only
  // a reason code (origin_not_allowed, no_origin, cross_site, bad_origin, content_type) so a parent's screenshot shows what to fix; no data is in it.
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_leave_refused', refusal);
    return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  }
  const phone = access.parentPhone;
  try {
    const raw = await request.text();
    if (raw.length > 4000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const now = new Date();

    if (body.op === 'cancel') {
      if (typeof body.id !== 'string' || body.id.length > 80) return refuse('not_found', 404);
      const done = await env.DB!.prepare("UPDATE khotwa_leave_requests SET status = 'cancelled', decided_at = ?, decided_by = 'parent' WHERE id = ? AND parent_phone = ? AND status = 'pending'")
        .bind(now.toISOString(), body.id, phone).run();
      if (done.meta.changes) return json({ok: true});
      const row = await env.DB!.prepare('SELECT status FROM khotwa_leave_requests WHERE id = ? AND parent_phone = ?').bind(body.id, phone).first<{status: string}>();
      return row ? refuse('answered', 409) : refuse('not_found', 404);
    }

    if (body.op !== 'create') return json({error: 'طلب غير صحيح'}, 400);
    const clock = saudiNow(now);
    const today = clock.day;
    const holidays = await loadHolidays(env.DB!);
    const problem = leaveDateProblem(body.date, today, holidays);
    if (problem) return refuse(problem);
    const reason = leaveReason(body.reason);
    if (!reason.ok) return refuse('reason');
    if (typeof body.schoolId !== 'string' || typeof body.studentId !== 'string' || !body.studentId || body.studentId.length > 100) return refuse('child');
    // The school must be one this parent is linked to (the platform's own membership records), never just one the request names.
    const school = (await parentLinkedSchools(env.DB!, phone)).find((entry) => entry.id === body.schoolId);
    if (!school) return refuse('child');
    const child = await childOf(school.id, phone, body.studentId);
    if (!child) return refuse('child');
    // A request may be sent at any hour, but the time the child leaves has to be inside the school's hours (its own setting, else 8:00 to
    // 12:30), and for today not already gone.
    const timeProblem = leaveTimeProblem(body.time, await hoursOf(school.id, phone));
    if (timeProblem) return refuse(timeProblem);
    if (leaveMomentPast(body.date as string, body.time as string, clock)) return refuse('time_past');

    const dayStart = new Date(`${today}T00:00:00+03:00`).toISOString();
    const sentToday = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_leave_requests WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
    if (sentToday >= LEAVE_LIMITS.perParentPerDay) return refuse('limit', 429);

    const id = crypto.randomUUID();
    try {
      await env.DB!.prepare(
        `INSERT INTO khotwa_leave_requests(id, school_id, student_id, student_name, grade, classroom, parent_phone, leave_date, leave_time, reason, status, created_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      ).bind(id, school.id, child.id, child.name, child.grade, child.classroom, phone, body.date, body.time, reason.text, now.toISOString()).run();
    } catch (error) {
      if (/UNIQUE/i.test(String(error instanceof Error ? error.message : ''))) return refuse('duplicate', 409);
      throw error;
    }
    return json({ok: true, id});
  } catch (error) {
    console.error('khotwa_leave_request_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ طلب الاستئذان. حاول مرة أخرى.'}, 503);
  }
}
