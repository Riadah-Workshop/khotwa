// Absence notices, the parent's side (lib/absence-notices.ts, docs/ABSENCE-NOTICES.md).
//
//   GET   the parent's own notices over every school the account is linked to, and what the form needs (today, the earliest and the last day, the
//         holidays, the attachment's limits)
//   POST  {op: 'create', schoolId, studentId, from, to, kind, note}   send the school an absence excuse for a child, from one school day to another
//         the same as multipart/form-data with an optional `file` (one PDF or JPG of at most 2 MB): the request and its attachment are saved together
//         {op: 'update', id, from, to, kind, note}                    move the notice to other days or change the reason (before its first day)
//         {op: 'cancel', id}                                          take it back (before its first day), or end it (the days still to come)
//         {op: 'remove_file', id}                                     take the attachment off
//   An attachment can also be added to a saved notice through ./file (a multipart upload).
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed
// session, never from the request. A child can be reported only when the parent's own grant in that school names the child and the number on the
// child's record is the parent's.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild} from '../../../../lib/parent-child';
import {evidenceFileName, evidenceMime} from '../../../../lib/evidence-files';
import {ABSENCE_FILE_TYPES, ABSENCE_LIMITS, ABSENCE_PROBLEMS, absenceNote, earliestNoticeDay, isAbsenceKind, lastNoticeDay, noticeAbilities, noticeDaysProblem, noticeFileKey, noticeFileProblem, parentNoticeView} from '../../../../lib/absence-notices';
import type {NoticeRow} from '../../../../lib/absence-notices';
import {addDays, saudiNow} from '../../../../lib/school-calendar';
import {syncAbsences} from '../../../../lib/bus-trips';
import {loadHolidays} from '../../../../lib/school-calendar-db';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, ABSENCE_PROBLEMS);

type Bucket = {put(key: string, value: Uint8Array, options: {httpMetadata: {contentType: string}}): Promise<unknown>; delete(key: string): Promise<void>};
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
    // A notice stays on the list until its last day has passed by a week, so «what did I tell the school» is still there the day after. An excuse for
    // an absence that is already behind starts further back than a week, so the list reaches back to the earliest day that can still be excused.
    const earliest = earliestNoticeDay(today, holidays);
    const since = earliest < addDays(today, -7) ? earliest : addDays(today, -7);
    const rows = (await env.DB!.prepare(
      `SELECT n.*, s.name AS school_name FROM khotwa_absence_notices n JOIN khotwa_schools s ON s.id = n.school_id
        WHERE n.parent_phone = ? AND n.to_day >= ? ORDER BY n.from_day ASC, n.created_at DESC LIMIT ?`,
    ).bind(access.parentPhone, since, ABSENCE_LIMITS.list).all<NoticeRow & {school_name: string}>()).results;
    const upcoming = holidays.filter((holiday) => holiday.end >= today).map((holiday) => ({name: holiday.name, nameEn: holiday.nameEn ?? '', start: holiday.start, end: holiday.end}));
    return json({
      now: moment.toISOString(), today, earliestDay: earliest, lastDay: lastNoticeDay(today, holidays), schoolDaysAhead: ABSENCE_LIMITS.schoolDaysAhead,
      pastSchoolDays: ABSENCE_LIMITS.pastSchoolDays, fileBytes: ABSENCE_LIMITS.fileBytes, fileTypes: ABSENCE_FILE_TYPES, holidays: upcoming,
      notices: rows.filter((row) => linked.has(row.school_id)).map((row) => parentNoticeView(row, today)),
    });
  } catch {
    return json({error: 'تعذر تحميل إبلاغات الغياب'}, 503);
  }
}

/** The school bus follows the excuse: a child on an open trip today is «not riding» (or expected again when the excuse was taken back). It never fails the excuse. */
async function followOnBus(schoolId: string, studentId: string): Promise<void> {
  try {
    const nowMs = Date.now();
    await syncAbsences(env.DB!, {schoolId, studentId, day: saudiNow(new Date(nowMs)).day, nowMs});
  } catch (error) {
    console.error('khotwa_absence_bus_follow_failed', error instanceof Error ? error.name : 'unknown');
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const contentType = request.headers.get('content-type') ?? '';
  const multipart = contentType.includes('multipart/form-data');
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (multipart || contentType.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_absence_refused', refusal);
    return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  }
  if (multipart && Number(request.headers.get('content-length') || 0) > ABSENCE_LIMITS.fileBytes + 100_000) return refuse('file_big', 413);
  const phone = access.parentPhone;
  let storedKey = '';
  try {
    let body: Record<string, unknown>;
    // The request with its attachment (the form of the picture): the fields are text, `file` is optional. Only «create» takes a file.
    let upload: File | null = null;
    if (multipart) {
      const form = await request.formData();
      body = {};
      for (const name of ['op', 'schoolId', 'studentId', 'from', 'to', 'kind', 'note']) {
        const value = form.get(name);
        if (typeof value !== 'string') continue;
        if (value.length > 4000) return json({error: 'الطلب كبير'}, 413);
        body[name] = value;
      }
      const chosen = form.get('file');
      if (chosen instanceof File && chosen.size) upload = chosen;
      if (body.op !== 'create') return json({error: 'طلب غير صحيح'}, 400);
    } else {
      const raw = await request.text();
      if (raw.length > 4000) return json({error: 'الطلب كبير'}, 413);
      try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    }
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
        await followOnBus(row.school_id, row.student_id);
        return json({ok: true, result: 'cancelled'});
      }
      // It has started: the days already gone stay on record, the rest are taken back.
      const done = await env.DB!.prepare("UPDATE khotwa_absence_notices SET to_day = ?, updated_at = ? WHERE id = ? AND parent_phone = ? AND status = 'active' AND from_day < ? AND to_day >= ?")
        .bind(addDays(today, -1), stamp, row.id, phone, today, today).run();
      if (!done.meta.changes) return refuse('finished', 409);
      await followOnBus(row.school_id, row.student_id);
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
    const note = absenceNote(body.note);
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
      await followOnBus(row.school_id, row.student_id);
      return json({ok: true, id: row.id});
    }

    if (typeof body.schoolId !== 'string' || typeof body.studentId !== 'string' || !body.studentId || body.studentId.length > 100) return refuse('child');
    // The attachment is checked before anything is stored: one PDF or JPG, read from its own first bytes, at most 2 MB.
    const bytes = upload ? new Uint8Array(await upload.arrayBuffer()) : null;
    const mime = bytes ? evidenceMime(bytes) : '';
    if (upload && bytes) {
      const fileProblem = noticeFileProblem(mime, bytes.length);
      if (fileProblem) return refuse(fileProblem, fileProblem === 'file_big' ? 413 : 400);
      if (!bucket()) return refuse('files_off', 503);
    }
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
    // The file goes to storage last, after every check, and is taken back out if the row cannot be written, so a refused request leaves nothing behind.
    if (upload && bytes) {
      storedKey = noticeFileKey(school.id, id, crypto.randomUUID());
      await bucket()!.put(storedKey, bytes, {httpMetadata: {contentType: mime}});
    }
    await env.DB!.prepare(
      `INSERT INTO khotwa_absence_notices(id, school_id, student_id, student_name, grade, classroom, parent_phone, from_day, to_day, kind, note, file_key, file_name, file_mime, file_size, status, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).bind(id, school.id, child.id, child.name, child.grade, child.classroom, phone, from, to, body.kind, note.text, storedKey, upload ? evidenceFileName(upload.name) : '', upload ? mime : '', upload ? upload.size : 0, stamp, stamp).run();
    storedKey = '';
    await followOnBus(school.id, child.id);
    return json({ok: true, id});
  } catch (error) {
    await dropFile(storedKey);
    console.error('khotwa_absence_notice_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ طلب العذر. حاول مرة أخرى.'}, 503);
  }
}
