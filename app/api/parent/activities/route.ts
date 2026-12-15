// Activity approvals, the parent's side (lib/activity-offers.ts, docs/ACTIVITY-APPROVALS.md).
//
//   GET   the activities and trips the school has asked this parent about, for every child and school the account is linked to
//   POST  {op: 'answer', answerId, answer: 'approved' | 'declined', declineKind?, note?}   accept, or decline with a reason; the answer can be changed
//         until the day before the activity
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed
// session, never from the request. A child counts only while the parent's own grant in that school names him and the number on his record is the
// parent's, so a number that changed hands stops seeing the activity.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild, writeTripAnswer} from '../../../../lib/parent-child';
import {ACTIVITY_LIMITS, ACTIVITY_PROBLEMS, DECLINE_LABELS, answerWindow, declineReason, parentOfferView} from '../../../../lib/activity-offers';
import type {AnswerRow, OfferRow} from '../../../../lib/activity-offers';
import {addDays, saudiNow} from '../../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, ACTIVITY_PROBLEMS);

/** An offer stays on the list a week after its day, and a cancelled one for two weeks, so «what did the school ask me» is still there the day after. */
const KEEP_AFTER_DAY = 7;
const KEEP_CANCELLED = 14;

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const phone = access.parentPhone;
    const today = saudiNow(new Date()).day;
    const linked = new Set((await parentLinkedSchools(env.DB!, phone)).map((school) => school.id));
    const answers = (await env.DB!.prepare('SELECT * FROM khotwa_activity_answers WHERE parent_phone = ? ORDER BY created_at DESC LIMIT ?').bind(phone, ACTIVITY_LIMITS.list).all<AnswerRow>()).results
      .filter((row) => linked.has(row.school_id));
    const offers = new Map(((await env.DB!.prepare(
      'SELECT o.*, s.name AS school_name FROM khotwa_activity_offers o JOIN khotwa_schools s ON s.id = o.school_id WHERE o.id IN (SELECT value FROM json_each(?))',
    ).bind(JSON.stringify([...new Set(answers.map((row) => row.offer_id))])).all<OfferRow & {school_name: string}>()).results).map((offer) => [offer.id, offer] as const));
    const oldest = addDays(today, -KEEP_AFTER_DAY);
    const cancelledSince = addDays(today, -KEEP_CANCELLED);
    const checked = new Map<string, boolean>();
    const items: ReturnType<typeof parentOfferView>[] = [];
    for (const answer of answers) {
      const offer = offers.get(answer.offer_id);
      if (!offer) continue;
      const stale = offer.status === 'open' ? offer.event_date < oldest : offer.cancelled_at.slice(0, 10) < cancelledSince;
      if (stale) continue;
      const key = `${answer.school_id}:${answer.student_id}`;
      if (!checked.has(key)) checked.set(key, Boolean(await parentChild(answer.school_id, phone, answer.student_id)));
      if (!checked.get(key)) continue;
      items.push(parentOfferView(offer, answer, today));
    }
    const rank = (item: {window: string; answer: string}) => (item.window === 'open' && item.answer === 'pending' ? 0 : item.window === 'open' ? 1 : 2);
    items.sort((a, b) => rank(a) - rank(b) || a.offer.date.localeCompare(b.offer.date));
    return json({today, waiting: items.filter((item) => rank(item) === 0).length, items});
  } catch {
    return json({error: 'تعذر تحميل الأنشطة'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_activity_refused', refusal);
    return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  }
  const phone = access.parentPhone;
  try {
    const raw = await request.text();
    if (raw.length > 4000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.op !== 'answer') return json({error: 'طلب غير صحيح'}, 400);
    if (typeof body.answerId !== 'string' || !body.answerId || body.answerId.length > 80) return refuse('not_found', 404);
    const answer = body.answer;
    if (answer !== 'approved' && answer !== 'declined') return refuse('answer');

    const row = await env.DB!.prepare('SELECT * FROM khotwa_activity_answers WHERE id = ? AND parent_phone = ?').bind(body.answerId, phone).first<AnswerRow>();
    if (!row) return refuse('not_found', 404);
    const offer = await env.DB!.prepare('SELECT * FROM khotwa_activity_offers WHERE id = ?').bind(row.offer_id).first<OfferRow>();
    if (!offer) return refuse('not_found', 404);
    const now = new Date();
    const window = answerWindow(offer, saudiNow(now).day);
    if (window !== 'open') return refuse(window, 409);
    // The platform's own membership records say the parent is linked to the school, and the grant says the child is his.
    const school = (await parentLinkedSchools(env.DB!, phone)).find((entry) => entry.id === row.school_id);
    if (!school || !(await parentChild(school.id, phone, row.student_id))) return refuse('child', 403);

    let kind = '';
    let note = '';
    if (answer === 'declined') {
      const reason = declineReason(body.declineKind, body.note);
      if (!reason.ok) return refuse(reason.problem);
      kind = reason.kind;
      note = reason.note;
    }
    const stamp = now.toISOString();
    // The school's own list first (it also says whether the trip is still open for answers); the platform copy follows. A retry repeats both safely.
    const text = kind ? `${DECLINE_LABELS[kind as keyof typeof DECLINE_LABELS].ar}${note ? `: ${note}` : ''}` : '';
    const written = await writeTripAnswer(row.school_id, phone, row.trip_id, row.student_id, answer, text, stamp);
    if (!written) return refuse('school_closed', 409);
    await env.DB!.prepare("UPDATE khotwa_activity_answers SET answer = ?, decline_kind = ?, decline_note = ?, answered_at = ?, updated_at = ? WHERE id = ? AND parent_phone = ?")
      .bind(answer, kind, note, stamp, stamp, row.id, phone).run();
    return json({ok: true, answer});
  } catch (error) {
    console.error('khotwa_activity_answer_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ ردك. حاول مرة أخرى.'}, 503);
  }
}
