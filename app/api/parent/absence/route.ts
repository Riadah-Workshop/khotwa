// Absence notices, the parent's side (lib/absence-notices.ts, docs/ABSENCE-NOTICES.md).
//
//   GET   the parent's own notices over every school the account is linked to, and what the form needs (today, the last day, the holidays)
//   POST  {op: 'create', schoolId, studentId, from, to, kind, note}   tell the school a child will be away from one school day to another
//         {op: 'update', id, from, to, kind, note}                    move the notice to other days or change the reason (before its first day)
//         {op: 'cancel', id}                                          take it back (before its first day), or end it (the days still to come)
//         {op: 'remove_file', id}                                     take the attachment off
//   The attachment itself goes through ./file (a multipart upload).
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed
// session, never from the request. A child can be reported only when the parent's own grant in that school names the child and the number on the
// child's record is the parent's.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild} from '../../../../lib/parent-child';
import {ABSENCE_LIMITS, ABSENCE_PROBLEMS, absenceNote, isAbsenceKind, lastNoticeDay, noticeAbilities, noticeDaysProblem, parentNoticeView} from '../../../../lib/absence-notices';
import type {NoticeRow} from '../../../../lib/absence-notices';
import {addDays, saudiNow} from '../../../../lib/school-calendar';
import {loadHolidays} from '../../../../lib/school-calendar-db';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, ABSENCE_PROBLEMS);

type Bucket = {delete(key: string): Promise<void>};
const bucket = (): Bucket | null => (env as unknown as {BUCKET?: Bucket}).BUCKET ?? null;
/** The attachment is deleted from storage when its notice no longer needs it; a failure leaves an unreachable file, never a broken notice. */
async function dropFile(key: string): Promise<void> {
  if (!key) return;
  try { await bucket()?.delete(key); } catch (error) { console.warn('khotwa_absence_file_not_deleted', error instanceof Error ? error.name : 'unknown'); }
}

/** Another active notice of the same child on any of these days (not counting `except`). */
async function overlapping(schoolId: string, studentId: string, from: string, to: string, except: string): Promise<boolean> {
  const row = await env.DB!.prepare(
    "SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE school_id = ? AND student_id = ? AND status = 'active' AND from_day <= ? AND to_day >= ? AND id <> ?",
  ).bind(schoolId, studentId, to, from, except).first<{n: number}>();
  return (row?.n ?? 0) > 0;
}

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const schools = await parentLinkedSchools(env.DB!, access.parentPhone);
    const linked = new Set(schools.map((school) => school.id));
    const moment = new Date();
    const today = saudiNow(moment).day;
    const holidays = await loadHolidays(env.DB!);
    // A notice stays on the list until its last day has passed by a week, so «what did I tell the school» is still there the day after.
    const since = addDays(today, -7);
    const rows = (await env.DB!.prepare(
      `SELECT n.*, s.name AS school_name FROM khotwa_absence_notices n JOIN khotwa_schools s ON s.id = n.school_id
        WHERE n.parent_phone = ? AND n.to_day >= ? ORDER BY n.from_day ASC, n.created_at DESC LIMIT ?`,
    ).bind(access.parentPhone, since, ABSENCE_LIMITS.list).all<NoticeRow & {school_name: string}>()).results;
    const upcoming = holidays.filter((holiday) => holiday.end >= today).map((holiday) => ({name: holiday.name, nameEn: holiday.nameEn ?? '', start: holiday.start, end: holiday.end}));
    return json({
      now: moment.toISOString(), today, lastDay: lastNoticeDay(today, holidays), schoolDaysAhead: ABSENCE_LIMITS.schoolDaysAhead, holidays: upcoming,
      notices: rows.filter((row) => linked.has(row.school_id)).map((row) => parentNoticeView(row, today)),
    });
  } catch {
    return json({error: 'تعذر تحميل إبلاغات الغياب'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_absence_refused', refusal);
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
    const today = saudiNow(now).day;
    const holidays = await loadHolidays(env.DB!);

    // One notice of this parent's, by id.
    const mine = async (): Promise<NoticeRow | null> => {
      if (typeof body.id !== 'string' || body.id.length > 80) return null;
      return env.DB!.prepare('SELECT * FROM khotwa_absence_notices WHERE id = ? AND parent_phone = ?').bind(body.id, phone).first<NoticeRow>();
    };

    if (body.op === 'cancel') {
      const row = await mine();
      if (!row) return refuse('not_found', 404);
      const can = noticeAbilities(row, today);
      if (!can.end) return refuse('finished', 409);
      const stamp = now.toISOString();
      if (can.end === 'cancel') {
        // Nothing of it has happened: the whole notice goes, and its attachment with it.
        const done = await env.DB!.prepare("UPDATE khotwa_absence_notices SET status = 'cancelled', cancelled_at = ?, updated_at = ?, file_key = '', file_name = '', file_mime = '', file_size = 0 WHERE id = ? AND parent_phone = ? AND status = 'active'")
          .bind(stamp, stamp, row.id, phone).run();
        if (!done.meta.changes) return refuse('finished', 409);
        await dropFile(row.file_key);
        return json({ok: true, result: 'cancelled'});
      }
      // It has started: the days already gone stay on record, the rest are taken back.
      const done = await env.DB!.prepare("UPDATE khotwa_absence_notices SET to_day = ?, updated_at = ? WHERE id = ? AND parent_phone = ? AND status = 'active' AND from_day < ? AND to_day >= ?")
        .bind(addDays(today, -1), stamp, row.id, phone, today, today).run();
      if (!done.meta.changes) return refuse('finished', 409);
      return json({ok: true, result: 'ended'});
    }

    if (body.op === 'remove_file') {
      const row = await mine();
      if (!row) return refuse('not_found', 404);
      if (!noticeAbilities(row, today).attach) return refuse('finished', 409);
      await env.DB!.prepare("UPDATE khotwa_absence_notices SET file_key = '', file_name = '', file_mime = '', file_size = 0, updated_at = ? WHERE id = ? AND parent_phone = ?").bind(now.toISOString(), row.id, phone).run();
      await dropFile(row.file_key);
      return json({ok: true});
    }

    if (body.op !== 'create' && body.op !== 'update') return json({error: 'طلب غير صحيح'}, 400);
    const problem = noticeDaysProblem(body.from, body.to, today, holidays);
    if (problem) return refuse(problem);
    if (!isAbsenceKind(body.kind)) return refuse('kind');
    const note = absenceNote(body.kind, body.note);
    if (!note.ok) return refuse(note.problem);
    const from = body.from as string;
    const to = body.to as string;
    const stamp = now.toISOString();

    if (body.op === 'update') {
      const row = await mine();
      if (!row) return refuse('not_found', 404);
      if (row.status !== 'active' || row.to_day < today) return refuse('finished', 409);
      if (!noticeAbilities(row, today).change) return refuse('locked', 409);
      if (await overlapping(row.school_id, row.student_id, from, to, row.id)) return refuse('overlap', 409);
      // Changed notices are new to Student Affairs again (seen_at is cleared).
      const done = await env.DB!.prepare("UPDATE khotwa_absence_notices SET from_day = ?, to_day = ?, kind = ?, note = ?, seen_at = '', seen_by_name = '', updated_at = ? WHERE id = ? AND parent_phone = ? AND status = 'active' AND from_day > ?")
        .bind(from, to, body.kind, note.text, stamp, row.id, phone, today).run();
      if (!done.meta.changes) return refuse('locked', 409);
      return json({ok: true, id: row.id});
    }

    if (typeof body.schoolId !== 'string' || typeof body.studentId !== 'string' || !body.studentId || body.studentId.length > 100) return refuse('child');
    // The school must be one this parent is linked to (the platform's own membership records), never just one the request names.
    const school = (await parentLinkedSchools(env.DB!, phone)).find((entry) => entry.id === body.schoolId);
    if (!school) return refuse('child');
    const child = await parentChild(school.id, phone, body.studentId);
    if (!child) return refuse('child');
    const dayStart = new Date(`${today}T00:00:00+03:00`).toISOString();
    const madeToday = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
    if (madeToday >= ABSENCE_LIMITS.perParentPerDay) return refuse('limit', 429);
    if (await overlapping(school.id, child.id, from, to, '')) return refuse('overlap', 409);
    const id = crypto.randomUUID();
    await env.DB!.prepare(
      `INSERT INTO khotwa_absence_notices(id, school_id, student_id, student_name, grade, classroom, parent_phone, from_day, to_day, kind, note, status, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).bind(id, school.id, child.id, child.name, child.grade, child.classroom, phone, from, to, body.kind, note.text, stamp, stamp).run();
    return json({ok: true, id});
  } catch (error) {
    console.error('khotwa_absence_notice_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ إبلاغ الغياب. حاول مرة أخرى.'}, 503);
  }
}
