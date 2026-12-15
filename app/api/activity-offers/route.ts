// Activity approvals, the school's side (lib/activity-offers.ts, docs/ACTIVITY-APPROVALS.md).
//
//   GET   ?trip=<id>                    the offer of one trip (the open one), who answered what and why, and how many said what
//   GET                                 the school's offers, newest first, each with its counts
//   POST  {op: 'send', tripId, price, paymentNote, bring, replyBy}   send a trip or activity from the school's list to the parents of its children
//         {op: 'remind', offerId}                                    a reminder to the parents who have not answered (once a day)
//         {op: 'cancel', offerId}                                    take the offer back; the answers that came through the app are cleared
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, never the request's, and an
// offer of another school is simply "not found". The family's phone is not part of what the lists carry.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {parentKey} from '../../../lib/notifications';
import {parentPhone} from '../../../lib/parent-view';
import {clearTripAppAnswers} from '../../../lib/parent-child';
import {ACTIVITY_LIMITS, ACTIVITY_PROBLEMS, answerCounts, offerInput, offerNotice, offerView, staffAnswerView} from '../../../lib/activity-offers';
import type {AnswerRow, OfferRow} from '../../../lib/activity-offers';
import {saudiNow} from '../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {activityPush, sendPush} from '../../../lib/push';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, ACTIVITY_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';

type TripRow = {
  id: string; kind: string; title: string; destination: string; event_date: string; meeting_time: string; departure_time: string; return_time: string;
  supervisor: string; details: string; status: string; execution_status: string;
};
type Rosterer = {id: string; name: string; grade: string; classroom: string; phone: string};

/** One inbox entry per child (the parent's own inbox), and one push for each parent phone. Best-effort: the offer stands whether or not this works. */
async function tellParents(
  access: {schoolId: string; role: string}, user: {userId: string}, senderName: string, now: string,
  rows: readonly {student_id: string; student_name: string; parent_phone: string}[], text: (row: {student_name: string}) => {title: string; body: string},
): Promise<boolean> {
  if (!rows.length) return true;
  try {
    const school = await env.DB!.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(access.schoolId).first<{name: string}>();
    const statements: D1PreparedStatement[] = [];
    for (const row of rows) {
      const id = crypto.randomUUID();
      const message = text(row);
      statements.push(
        env.DB!.prepare(
          `INSERT INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
           VALUES(?, 'student', 'activity', 'normal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, message.title, message.body, access.schoolId, school?.name ?? '', row.student_id, row.student_name, user.userId, access.role, senderName, now),
        env.DB!.prepare('INSERT INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(id, parentKey(row.parent_phone), now),
      );
    }
    for (let index = 0; index < statements.length; index += 60) await env.DB!.batch(statements.slice(index, index + 60));
    await sendPush(env, [...new Set(rows.map((row) => row.parent_phone))], activityPush());
    return true;
  } catch (error) {
    console.error('khotwa_activity_notice_failed', error instanceof Error ? error.name : 'unknown');
    return false;
  }
}

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const today = saudiNow(new Date()).day;
    const tripId = new URL(request.url).searchParams.get('trip');
    if (tripId !== null) {
      if (!tripId || tripId.length > 80) return refuse('not_found', 404);
      const offer = await env.DB!.prepare("SELECT * FROM khotwa_activity_offers WHERE school_id = ? AND trip_id = ? AND status = 'open'").bind(access.schoolId, tripId).first<OfferRow>();
      if (!offer) return json({today, offer: null, counts: answerCounts([]), answers: []});
      const rows = (await env.DB!.prepare('SELECT * FROM khotwa_activity_answers WHERE offer_id = ? ORDER BY grade ASC, classroom ASC, student_name ASC LIMIT ?').bind(offer.id, ACTIVITY_LIMITS.roster).all<AnswerRow>()).results;
      return json({today, offer: offerView(offer), remindedToday: Boolean(offer.reminded_at) && saudiNow(new Date(offer.reminded_at)).day === today, counts: answerCounts(rows), answers: rows.map(staffAnswerView)});
    }
    const offers = (await env.DB!.prepare('SELECT * FROM khotwa_activity_offers WHERE school_id = ? ORDER BY created_at DESC LIMIT 100').bind(access.schoolId).all<OfferRow>()).results;
    const tally = (await env.DB!.prepare('SELECT offer_id, answer, decline_kind FROM khotwa_activity_answers WHERE offer_id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(offers.map((offer) => offer.id))).all<{offer_id: string; answer: string; decline_kind: string}>()).results;
    return json({today, offers: offers.map((offer) => ({...offerView(offer), counts: answerCounts(tally.filter((row) => row.offer_id === offer.id))}))});
  } catch {
    return json({error: 'تعذر تحميل موافقات الأنشطة'}, 503);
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
    if (raw.length > 6000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const now = new Date();
    const stamp = now.toISOString();
    const today = saudiNow(now).day;
    const name = (user.fullName || user.displayName || '').toString().slice(0, 100);
    const db = getTenantDb();

    if (body.op === 'send') {
      if (typeof body.tripId !== 'string' || !body.tripId || body.tripId.length > 80) return refuse('trip');
      const trip = await db.prepare('SELECT id, kind, title, destination, event_date, meeting_time, departure_time, return_time, supervisor, details, status, execution_status FROM school_trips WHERE id = ?').bind(body.tripId).first<TripRow>();
      if (!trip) return refuse('trip', 404);
      if (trip.status !== 'open' || trip.execution_status !== 'planning') return refuse('trip_closed', 409);
      if (trip.event_date <= today) return refuse('event_past', 409);
      const input = offerInput(body, today, trip.event_date);
      if (!input.ok) return refuse(input.problem);
      const open = await env.DB!.prepare("SELECT COUNT(*) AS n FROM khotwa_activity_offers WHERE school_id = ? AND trip_id = ? AND status = 'open'").bind(access.schoolId, trip.id).first<{n: number}>();
      if ((open?.n ?? 0) > 0) return refuse('already_sent', 409);

      const roster = (await db.prepare(
        'SELECT students.id AS id, students.name AS name, students.grade AS grade, students.classroom AS classroom, students.phone AS phone FROM school_trip_students JOIN students ON students.id = school_trip_students.student_id WHERE school_trip_students.trip_id = ? AND students.active = 1 ORDER BY students.grade, students.classroom, students.name LIMIT ?',
      ).bind(trip.id, ACTIVITY_LIMITS.roster).all<Rosterer>()).results;
      if (!roster.length) return refuse('no_students', 409);
      // A child whose record has no usable parent number cannot be reached through the app: the school's paper form stays for him.
      const reachable = roster.map((child) => ({child, phone: parentPhone(child.phone)})).filter((entry) => entry.phone);
      const noPhone = roster.length - reachable.length;
      if (!reachable.length) return refuse('no_students', 409);

      const offerId = crypto.randomUUID();
      const statements: D1PreparedStatement[] = [env.DB!.prepare(
        `INSERT INTO khotwa_activity_offers(id, school_id, trip_id, kind, title, destination, event_date, meeting_time, departure_time, return_time, supervisor, details, bring,
           price_halalas, payment_note, reply_by, status, sent_by_name, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      ).bind(offerId, access.schoolId, trip.id, trip.kind, trip.title, trip.destination, trip.event_date, trip.meeting_time, trip.departure_time, trip.return_time, trip.supervisor,
        trip.details.slice(0, ACTIVITY_LIMITS.details), input.value.bring, input.value.halalas, input.value.paymentNote, input.value.replyBy, name, stamp, stamp)];
      const answers: AnswerRow[] = reachable.map(({child, phone}) => ({
        id: crypto.randomUUID(), offer_id: offerId, school_id: access.schoolId, trip_id: trip.id, student_id: child.id, student_name: child.name, grade: child.grade,
        classroom: child.classroom, parent_phone: phone, answer: 'pending', decline_kind: '', decline_note: '', answered_at: '', created_at: stamp, updated_at: stamp,
      }));
      for (let index = 0; index < answers.length; index += 7) {
        const part = answers.slice(index, index + 7);
        statements.push(env.DB!.prepare(
          `INSERT INTO khotwa_activity_answers(id, offer_id, school_id, trip_id, student_id, student_name, grade, classroom, parent_phone, created_at, updated_at) VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        ).bind(...part.flatMap((row) => [row.id, row.offer_id, row.school_id, row.trip_id, row.student_id, row.student_name, row.grade, row.classroom, row.parent_phone, row.created_at, row.updated_at])));
      }
      try {
        for (let index = 0; index < statements.length; index += 90) await env.DB!.batch(statements.slice(index, index + 90));
      } catch (error) {
        // A second click at the same moment: the first one already holds the open offer.
        if (error instanceof Error && /UNIQUE/i.test(error.message)) return refuse('already_sent', 409);
        throw error;
      }
      const offerRow = {title: trip.title, event_date: trip.event_date, price_halalas: input.value.halalas, reply_by: input.value.replyBy};
      const notified = await tellParents(access, user, name, stamp, answers, (row) => offerNotice(offerRow, row.student_name));
      return json({ok: true, id: offerId, sent: answers.length, noPhone, notified});
    }

    if (body.op === 'remind' || body.op === 'cancel') {
      if (typeof body.offerId !== 'string' || !body.offerId || body.offerId.length > 80) return refuse('not_found', 404);
      const offer = await env.DB!.prepare("SELECT * FROM khotwa_activity_offers WHERE id = ? AND school_id = ? AND status = 'open'").bind(body.offerId, access.schoolId).first<OfferRow>();
      if (!offer) return refuse('not_found', 404);

      if (body.op === 'remind') {
        if (offer.event_date <= today) return refuse('past', 409);
        if (offer.reminded_at && saudiNow(new Date(offer.reminded_at)).day === today) return refuse('remind_soon', 429);
        const waiting = (await env.DB!.prepare("SELECT * FROM khotwa_activity_answers WHERE offer_id = ? AND answer = 'pending' LIMIT ?").bind(offer.id, ACTIVITY_LIMITS.roster).all<AnswerRow>()).results;
        if (!waiting.length) return refuse('nobody_waiting', 409);
        await env.DB!.prepare('UPDATE khotwa_activity_offers SET reminded_at = ?, updated_at = ? WHERE id = ?').bind(stamp, stamp, offer.id).run();
        const notified = await tellParents(access, user, name, stamp, waiting, (row) => {
          const message = offerNotice(offer, row.student_name);
          return {title: `تذكير: ${message.title}`, body: message.body};
        });
        return json({ok: true, reminded: waiting.length, notified});
      }

      const done = await env.DB!.prepare("UPDATE khotwa_activity_offers SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ? AND school_id = ? AND status = 'open'").bind(stamp, stamp, offer.id, access.schoolId).run();
      if (!done.meta.changes) return refuse('not_found', 404);
      // What parents answered through the app belongs to this offer: the school's list goes back to «waiting» for them (paper answers stay).
      await clearTripAppAnswers(offer.trip_id, stamp, name);
      const everyone = (await env.DB!.prepare('SELECT * FROM khotwa_activity_answers WHERE offer_id = ? LIMIT ?').bind(offer.id, ACTIVITY_LIMITS.roster).all<AnswerRow>()).results;
      const notified = await tellParents(access, user, name, stamp, everyone, () => ({
        title: `تحديث: ${offer.title}`,
        body: `ألغت المدرسة طلب الموافقة على «${offer.title}». إن أُرسل من جديد بتفاصيل أخرى فستصلك رسالة جديدة، ولا حاجة للرد الآن.`,
      }));
      return json({ok: true, notified});
    }

    return json({error: 'طلب غير صحيح'}, 400);
  } catch (error) {
    console.error('khotwa_activity_offer_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ الطلب. حاول مرة أخرى.'}, 503);
  }
}
