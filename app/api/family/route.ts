// What parents added about the family, the school's side (lib/family-portal.ts, lib/family-read.ts, docs/FAMILY-PORTAL.md): the custody records and the ideas box.
//
//   GET   ?count=1                       the numbers on the menu: custody records waiting for a look, ideas nobody has opened
//   GET   ?student=<id>                  one student's custody record, ideas and every file kept for him (his file)
//   GET   ?scope=custody (default)       the school's custody records, those waiting first, with their files
//   GET   ?scope=ideas                   the school's ideas, those nobody has opened first
//   POST  {op: 'custody_review', id, status: 'verified' | 'needs_changes', note?}   check a record against the deed: verified, or sent back with what is missing
//         {op: 'custody_seen', ids}                                                   mark records as read
//         {op: 'idea_reply', id, reply, status?: 'review' | 'adopted' | 'declined'}   answer an idea (being looked at when the status is left out)
//         {op: 'idea_seen', ids}                                                      mark ideas as read
//
// The Student Affairs Agent and the system administrator (inside a school) only; the school manager reads the same things through /api/manager/family.
// The school is the signed session's, never the request's, and a row of another school is simply not there.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {FAMILY_PORTAL_PROBLEMS, ideaReplyInput, reviewInput} from '../../../lib/family-portal';
import {readCounts, readCustody, readIdeas, readStudent} from '../../../lib/family-read';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PORTAL_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('count') === '1') return json(await readCounts(env.DB!, access.schoolId));
    const studentId = url.searchParams.get('student');
    if (studentId !== null) {
      if (!studentId || studentId.length > 100) return refuse('not_found', 404);
      return json(await readStudent(env.DB!, access.schoolId, studentId));
    }
    if (url.searchParams.get('scope') === 'ideas') return json({scope: 'ideas', ...(await readIdeas(env.DB!, access.schoolId))});
    return json({scope: 'custody', ...(await readCustody(env.DB!, access.schoolId))});
  } catch {
    return json({error: 'تعذر تحميل بيانات الأسر'}, 503);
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
    if (raw.length > 8000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.op !== 'string') return json({error: 'طلب غير صحيح'}, 400);
    const name = (user.fullName || user.displayName || '').toString().slice(0, 100);
    const stamp = new Date().toISOString();
    const id = typeof body.id === 'string' && body.id.length > 0 && body.id.length <= 80 ? body.id : '';
    const ids = Array.isArray(body.ids) ? body.ids.filter((value): value is string => typeof value === 'string' && value.length > 0 && value.length <= 80).slice(0, 100) : [];

    if (body.op === 'custody_review') {
      const input = reviewInput(body);
      if (!input.ok) return refuse(input.problem);
      if (!id) return refuse('not_found', 404);
      // Only this school's record changes; the first reader stays the reader.
      const done = await env.DB!.prepare(
        `UPDATE khotwa_family_status SET review_status = ?, review_note = ?, reviewed_by_name = ?, reviewed_at = ?, seen_at = CASE WHEN seen_at = '' THEN ? ELSE seen_at END WHERE id = ? AND school_id = ?`,
      ).bind(input.status, input.note, name, stamp, stamp, id, access.schoolId).run();
      if (!done.meta.changes) return refuse('not_found', 404);
      return json({ok: true});
    }

    if (body.op === 'idea_reply') {
      const input = ideaReplyInput(body);
      if (!input.ok) return refuse(input.problem);
      if (!id) return refuse('not_found', 404);
      const done = await env.DB!.prepare('UPDATE khotwa_ideas SET status = ?, reply = ?, replied_by_name = ?, replied_at = ?, staff_unread = 0, parent_unread = 1, updated_at = ? WHERE id = ? AND school_id = ?')
        .bind(input.status, input.reply, name, stamp, stamp, id, access.schoolId).run();
      if (!done.meta.changes) return refuse('not_found', 404);
      return json({ok: true});
    }

    if (body.op === 'custody_seen' || body.op === 'idea_seen') {
      if (!ids.length) return refuse('not_found', 400);
      const marks = ids.map(() => '?').join(',');
      if (body.op === 'custody_seen') await env.DB!.prepare(`UPDATE khotwa_family_status SET seen_at = ? WHERE school_id = ? AND seen_at = '' AND id IN (${marks})`).bind(stamp, access.schoolId, ...ids).run();
      else await env.DB!.prepare(`UPDATE khotwa_ideas SET staff_unread = 0 WHERE school_id = ? AND staff_unread = 1 AND id IN (${marks})`).bind(access.schoolId, ...ids).run();
      return json({ok: true});
    }

    return json({error: 'طلب غير صحيح'}, 400);
  } catch (error) {
    console.error('khotwa_family_review_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ الطلب'}, 503);
  }
}
