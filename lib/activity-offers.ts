// Activity approvals ("موافقة الأنشطة والرحلات"): the rules, with no database. Imports only lib/plain-text.ts and lib/school-calendar.ts (which have
// none of their own), so scripts can load this file on their own.
//
//   Student Affairs takes a trip, project or activity that is already on the school's list and sends it to the parents of the children on it,
//   with the price, the place, the times, who goes with the children, what to bring and how to pay. Each parent accepts or declines for his own
//   child; a decline says why: the price, the kind of activity, or something else. The answer is written back to the school's list, so the
//   paper form and the app end in the same place.
//
// docs/ACTIVITY-APPROVALS.md describes the screens; drizzle/0050_activity_offers.sql the tables.

import {cleanPlainText} from './plain-text.ts';
import {isRealDay} from './school-calendar.ts';

export const ACTIVITY_LIMITS = {
  /** The most expensive activity a school can ask for, in riyals. A typing slip («10000» for «100») is refused instead of sent to every parent. */
  maxPriceRiyals: 5000,
  details: 1000,
  bring: 500,
  paymentNote: 300,
  declineNote: 300,
  declineOtherMin: 3,
  /** Rows a list returns. */
  list: 400,
  /** Children one offer may reach (the same bound as the school's own trip list). */
  roster: 500,
} as const;

export const DECLINE_KINDS = ['price', 'type', 'other'] as const;
export type DeclineKind = (typeof DECLINE_KINDS)[number];
export const isDeclineKind = (value: unknown): value is DeclineKind => typeof value === 'string' && (DECLINE_KINDS as readonly string[]).includes(value);

export const DECLINE_LABELS: Record<DeclineKind, {ar: string; en: string}> = {
  price: {ar: 'السعر غير مناسب', en: 'The price does not suit me'},
  type: {ar: 'نوع النشاط غير مناسب', en: 'The kind of activity does not suit me'},
  other: {ar: 'سبب آخر', en: 'Another reason'},
};

export const ANSWERS = ['pending', 'approved', 'declined'] as const;
export type Answer = (typeof ANSWERS)[number];

/**
 * The price a school typed, in riyals ("45", "45.5", "٤٥"), as whole halalas. Nothing or 0 is free. Negative, more than two decimals, more than
 * the limit, or not a number is refused.
 */
export function priceHalalas(value: unknown): {ok: true; halalas: number} | {ok: false; problem: 'price'} {
  if (value === undefined || value === null || value === '') return {ok: true, halalas: 0};
  const text = (typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/٫/g, '.')
    .trim();
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(text)) return {ok: false, problem: 'price'};
  const halalas = Math.round(Number(text) * 100);
  if (!Number.isFinite(halalas) || halalas < 0 || halalas > ACTIVITY_LIMITS.maxPriceRiyals * 100) return {ok: false, problem: 'price'};
  return {ok: true, halalas};
}

/** «مجاني» or «45 ريال» (with the halalas only when there are some). */
export function formatPrice(halalas: number, language: 'ar' | 'en' = 'ar'): string {
  if (!halalas) return language === 'ar' ? 'مجاني' : 'Free';
  const riyals = halalas % 100 ? (halalas / 100).toFixed(2) : String(halalas / 100);
  return language === 'ar' ? `${riyals} ريال` : `${riyals} SAR`;
}

/** A free-text field, cleaned and limited. */
export function offerText(value: unknown, max: number): {ok: true; text: string} | {ok: false} {
  if (value === undefined || value === null) return {ok: true, text: ''};
  const text = cleanPlainText(value, max + 1);
  return text.length > max ? {ok: false} : {ok: true, text};
}

export type OfferInput = {halalas: number; paymentNote: string; bring: string; replyBy: string};
/**
 * What the school adds to the trip when it sends it to parents. The trip already has the place, the times, the supervisor and the details;
 * the offer adds the price, how to pay, what to bring and the day the school would like the answers by (not after the activity, not before today).
 */
export function offerInput(body: Record<string, unknown>, today: string, eventDate: string): {ok: true; value: OfferInput} | {ok: false; problem: string} {
  const price = priceHalalas(body.price);
  if (!price.ok) return price;
  const payment = offerText(body.paymentNote, ACTIVITY_LIMITS.paymentNote);
  if (!payment.ok) return {ok: false, problem: 'payment_note'};
  const bring = offerText(body.bring, ACTIVITY_LIMITS.bring);
  if (!bring.ok) return {ok: false, problem: 'bring'};
  let replyBy = '';
  if (body.replyBy !== undefined && body.replyBy !== null && body.replyBy !== '') {
    if (!isRealDay(body.replyBy)) return {ok: false, problem: 'reply_by'};
    replyBy = body.replyBy;
    if (replyBy < today || replyBy > eventDate) return {ok: false, problem: 'reply_by'};
  }
  return {ok: true, value: {halalas: price.halalas, paymentNote: payment.text, bring: bring.text, replyBy}};
}

/** A parent's decline: the kind, and a note that is required for «سبب آخر» and optional otherwise. */
export function declineReason(kind: unknown, note: unknown): {ok: true; kind: DeclineKind; note: string} | {ok: false; problem: 'decline_kind' | 'decline_note' | 'decline_note_needed'} {
  if (!isDeclineKind(kind)) return {ok: false, problem: 'decline_kind'};
  const text = cleanPlainText(note, ACTIVITY_LIMITS.declineNote + 1);
  if (text.length > ACTIVITY_LIMITS.declineNote) return {ok: false, problem: 'decline_note'};
  if (kind === 'other' && text.length < ACTIVITY_LIMITS.declineOtherMin) return {ok: false, problem: 'decline_note_needed'};
  return {ok: true, kind, note: text};
}

export type OfferState = {status: string; event_date: string};
/**
 * Can a parent still answer (or change his answer) on `today`? Only while the offer stands and the activity day has not come: on the day itself
 * the school already knows who goes.
 */
export function answerWindow(offer: OfferState, today: string): 'open' | 'cancelled' | 'past' {
  if (offer.status !== 'open') return 'cancelled';
  return today < offer.event_date ? 'open' : 'past';
}

export const ACTIVITY_PROBLEMS: Record<string, string> = {
  format: 'طلب غير صحيح',
  price: `اكتب السعر بالريال (من 0 إلى ${ACTIVITY_LIMITS.maxPriceRiyals}) وبحد أقصى خانتين عشريتين`,
  payment_note: `طريقة الدفع أطول من ${ACTIVITY_LIMITS.paymentNote} حرفًا`,
  bring: `قائمة ما يحضره الطالب أطول من ${ACTIVITY_LIMITS.bring} حرفًا`,
  reply_by: 'اختر يوم الرد من اليوم إلى يوم النشاط',
  trip: 'اختر رحلة أو نشاطًا من القائمة',
  trip_closed: 'الرحلة أو النشاط مغلق أو منفذ. أعد فتحه أولًا',
  event_past: 'يوم النشاط مضى. لا يمكن إرساله لأولياء الأمور',
  no_students: 'لا يوجد طلاب في هذه الرحلة',
  already_sent: 'أُرسل هذا النشاط لأولياء الأمور. ألغِه أولًا إن أردت إرساله بسعر أو تفاصيل جديدة',
  not_found: 'الطلب غير موجود',
  cancelled: 'أُلغي هذا النشاط. لا حاجة للرد',
  past: 'جاء يوم النشاط، فلا يمكن تغيير الرد الآن',
  answer: 'اختر موافق أو غير موافق',
  decline_kind: 'اختر سبب عدم الموافقة',
  decline_note: `الملاحظة أطول من ${ACTIVITY_LIMITS.declineNote} حرفًا`,
  decline_note_needed: 'اكتب السبب عند اختيار «سبب آخر»',
  child: 'اختر أحد أبنائك',
  remind_soon: 'أُرسل تذكير اليوم. حاول غدًا',
  nobody_waiting: 'لا يوجد أولياء أمور لم يردوا',
  school_closed: 'أغلقت المدرسة هذا النشاط ولم يعد يقبل الرد. تواصل مع المدرسة',
};

export type OfferRow = {
  id: string; school_id: string; trip_id: string; kind: string; title: string; destination: string; event_date: string; meeting_time: string;
  departure_time: string; return_time: string; supervisor: string; details: string; bring: string; price_halalas: number; payment_note: string;
  reply_by: string; status: string; sent_by_name: string; created_at: string; updated_at: string; cancelled_at: string; reminded_at: string;
};
export type AnswerRow = {
  id: string; offer_id: string; school_id: string; trip_id: string; student_id: string; student_name: string; grade: string; classroom: string;
  parent_phone: string; answer: string; decline_kind: string; decline_note: string; answered_at: string; created_at: string; updated_at: string;
};

/** The details of an offer, as parents and staff both see them. */
export function offerView(row: OfferRow) {
  return {
    id: row.id, tripId: row.trip_id, kind: row.kind, title: row.title, destination: row.destination, date: row.event_date,
    meetingTime: row.meeting_time, departureTime: row.departure_time, returnTime: row.return_time, supervisor: row.supervisor,
    details: row.details, bring: row.bring, priceHalalas: row.price_halalas, paymentNote: row.payment_note, replyBy: row.reply_by,
    status: row.status, sentAt: row.created_at,
  };
}

/** What a parent is shown for one child: the offer, his own answer, and whether he can still change it. */
export function parentOfferView(offer: OfferRow & {school_name?: string}, answer: AnswerRow, today: string) {
  return {
    answerId: answer.id, schoolId: offer.school_id, schoolName: offer.school_name ?? '', studentId: answer.student_id, studentName: answer.student_name,
    grade: answer.grade, classroom: answer.classroom, offer: offerView(offer), answer: answer.answer, declineKind: answer.decline_kind,
    declineNote: answer.decline_note, answeredAt: answer.answered_at, window: answerWindow(offer, today),
  };
}

/** What Student Affairs is shown for one child: the family's phone is not part of it (the student's own record has it). */
export function staffAnswerView(row: AnswerRow) {
  return {
    id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom,
    answer: row.answer, declineKind: row.decline_kind, declineNote: row.decline_note, answeredAt: row.answered_at,
  };
}

/** How many children said what, and how many declined for each reason. */
export function answerCounts(rows: readonly {answer: string; decline_kind: string}[]) {
  const counts = {total: rows.length, pending: 0, approved: 0, declined: 0, price: 0, type: 0, other: 0};
  for (const row of rows) {
    if (row.answer === 'approved') counts.approved += 1;
    else if (row.answer === 'declined') {
      counts.declined += 1;
      if (isDeclineKind(row.decline_kind)) counts[row.decline_kind] += 1;
    } else counts.pending += 1;
  }
  return counts;
}

/** The words of the notification a parent gets: the activity, the day, the price. No child's name (a lock screen shows the title). */
export function offerNotice(offer: {title: string; event_date: string; price_halalas: number; reply_by: string}, studentName: string) {
  const price = formatPrice(offer.price_halalas);
  const by = offer.reply_by ? ` نرجو الرد قبل ${offer.reply_by}.` : '';
  return {
    title: `موافقتك مطلوبة: ${offer.title}`,
    body: `مطلوب رأيك في مشاركة ${studentName} في «${offer.title}» بتاريخ ${offer.event_date}. التكلفة: ${price}.${by} افتح تبويب «الأنشطة» في صفحة ابنك للاطلاع على التفاصيل وللموافقة أو الاعتذار.`,
  };
}
