// Complaints a parent raises with Student Affairs about his child (the rules, with no database). Imports only lib/plain-text.ts and
// lib/school-calendar.ts (which have none of their own), so scripts can load this file on their own.
//
//   A parent opens a ticket for one of his children: what happened (the child was hit, someone said bad words to him, bullying, a belonging taken or
//   damaged, a safety worry, anything else), what, when and where, and who was involved as far as he knows. Student Affairs sees it as new, looks into
//   it and replies on the same ticket; the parent can answer back; the agent can keep private notes the parent never sees; either side can close it.
//   Statuses: open (waiting for the school) → investigating (the school is looking into it) → answered (the school replied) → closed. A reply of the
//   parent on an answered ticket puts it back to open; nothing can be added to a closed ticket (the parent opens a new one).
//
// docs/COMPLAINTS.md describes the screens; drizzle/0052_complaints.sql the tables.

import {cleanPlainText} from './plain-text.ts';
import {isRealDay} from './school-calendar.ts';

export const COMPLAINT_KINDS = ['hit', 'verbal', 'bullying', 'property', 'safety', 'transport', 'other'] as const;
export type ComplaintKind = (typeof COMPLAINT_KINDS)[number];
export const isComplaintKind = (value: unknown): value is ComplaintKind => typeof value === 'string' && (COMPLAINT_KINDS as readonly string[]).includes(value);

export const KIND_LABELS: Record<ComplaintKind, {ar: string; en: string}> = {
  hit: {ar: 'اعتداء بالضرب', en: 'Was hit'},
  verbal: {ar: 'ألفاظ سيئة أو إساءة لفظية', en: 'Bad words or verbal abuse'},
  bullying: {ar: 'تنمر أو مضايقة متكررة', en: 'Bullying or repeated harassment'},
  property: {ar: 'أخذ أو إتلاف أغراضه', en: 'Belongings taken or damaged'},
  safety: {ar: 'قلق على السلامة', en: 'A safety worry'},
  transport: {ar: 'النقل المدرسي (الحافلة أو السائق)', en: 'School transport (the bus or its driver)'},
  other: {ar: 'شكوى أخرى', en: 'Another complaint'},
};

export const COMPLAINT_STATUSES = ['open', 'investigating', 'answered', 'closed'] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export const isComplaintStatus = (value: unknown): value is ComplaintStatus => typeof value === 'string' && (COMPLAINT_STATUSES as readonly string[]).includes(value);

export const STATUS_LABELS: Record<ComplaintStatus, {ar: string; en: string}> = {
  open: {ar: 'بانتظار المدرسة', en: 'Waiting for the school'},
  investigating: {ar: 'قيد التحقيق', en: 'Being investigated'},
  answered: {ar: 'تم الرد', en: 'Answered'},
  closed: {ar: 'مغلقة', en: 'Closed'},
};

export const COMPLAINT_LIMITS = {
  details: {min: 10, max: 2000},
  /** One message on a ticket, from the parent or the school. */
  message: {min: 2, max: 2000},
  place: {max: 80},
  people: {max: 200},
  /** New tickets one parent may open in a day, over all children and schools. */
  perParentPerDay: 5,
  /** Messages one parent may write in a day, over all tickets. */
  messagesPerParentPerDay: 40,
  /** Tickets of one child that are not closed yet. */
  openPerChild: 5,
  /** Messages on one ticket (the parent's, the school's and the private notes together). */
  messagesPerTicket: 200,
  /** Private notes of the school on one ticket. */
  notesPerTicket: 50,
  /** Rows a list returns. */
  list: 300,
} as const;

export type ComplaintInput = {kind: ComplaintKind; details: string; eventDay: string; place: string; people: string};
/**
 * A new complaint: the kind, what happened, and optionally the day (a real day, not in the future), the place and the people involved. `today` is
 * the Saudi day the request is made on.
 */
export function complaintInput(body: Record<string, unknown>, today: string): {ok: true; value: ComplaintInput} | {ok: false; problem: string} {
  if (!isComplaintKind(body.kind)) return {ok: false, problem: 'kind'};
  const details = cleanPlainText(body.details, COMPLAINT_LIMITS.details.max + 1);
  if (details.length < COMPLAINT_LIMITS.details.min) return {ok: false, problem: 'details_short'};
  if (details.length > COMPLAINT_LIMITS.details.max) return {ok: false, problem: 'details_long'};
  let eventDay = '';
  if (body.eventDay !== undefined && body.eventDay !== null && body.eventDay !== '') {
    if (typeof body.eventDay !== 'string' || !isRealDay(body.eventDay)) return {ok: false, problem: 'event_day'};
    if (body.eventDay > today) return {ok: false, problem: 'event_day_future'};
    eventDay = body.eventDay;
  }
  const place = cleanPlainText(body.place, COMPLAINT_LIMITS.place.max + 1);
  if (place.length > COMPLAINT_LIMITS.place.max) return {ok: false, problem: 'place'};
  const people = cleanPlainText(body.people, COMPLAINT_LIMITS.people.max + 1);
  if (people.length > COMPLAINT_LIMITS.people.max) return {ok: false, problem: 'people'};
  return {ok: true, value: {kind: body.kind, details, eventDay, place: place.replace(/\s*\n+\s*/g, ' '), people: people.replace(/\s*\n+\s*/g, ' ')}};
}

/** One message on a ticket (a reply of the parent or the school, or a private note): plain text, 2 to 2000 characters. */
export function messageInput(value: unknown): {ok: true; text: string} | {ok: false; problem: 'message_short' | 'message_long'} {
  const text = cleanPlainText(value, COMPLAINT_LIMITS.message.max + 1);
  if (text.length < COMPLAINT_LIMITS.message.min) return {ok: false, problem: 'message_short'};
  if (text.length > COMPLAINT_LIMITS.message.max) return {ok: false, problem: 'message_long'};
  return {ok: true, text};
}

/**
 * What a reply of the school does to the ticket: it is answered, unless the agent says it is still being investigated or closes it. A closed ticket
 * takes nothing more.
 */
export function afterStaffReply(current: ComplaintStatus, wanted: unknown): ComplaintStatus | null {
  if (current === 'closed') return null;
  if (wanted === undefined || wanted === null || wanted === '') return 'answered';
  return wanted === 'answered' || wanted === 'investigating' || wanted === 'closed' ? wanted : null;
}
/** What a reply of the parent does to the ticket: an answered ticket is open again (the school has to look); a closed one takes nothing more. */
export function afterParentReply(current: ComplaintStatus): ComplaintStatus | null {
  if (current === 'closed') return null;
  return current === 'answered' ? 'open' : current;
}

export const COMPLAINT_PROBLEMS: Record<string, string> = {
  kind: 'اختر نوع الشكوى',
  details_short: `اشرح ما حدث (${COMPLAINT_LIMITS.details.min} أحرف على الأقل)`,
  details_long: `الشرح أطول من ${COMPLAINT_LIMITS.details.max} حرفًا`,
  event_day: 'اختر يومًا صحيحًا',
  event_day_future: 'لا يمكن أن يكون يوم الحادثة في المستقبل',
  place: `المكان أطول من ${COMPLAINT_LIMITS.place.max} حرفًا`,
  people: `الأسماء أطول من ${COMPLAINT_LIMITS.people.max} حرفًا`,
  message_short: 'اكتب رسالتك',
  message_long: `الرسالة أطول من ${COMPLAINT_LIMITS.message.max} حرفًا`,
  child: 'اختر أحد أبنائك',
  status: 'حالة غير صحيحة',
  closed: 'هذه الشكوى مغلقة. افتح شكوى جديدة إن لزم الأمر',
  open_full: `لهذا الطالب ${COMPLAINT_LIMITS.openPerChild} شكاوى مفتوحة. انتظر ردّ المدرسة أو أغلق إحداها`,
  ticket_full: 'بلغت الشكوى الحد الأقصى من الرسائل. افتح شكوى جديدة',
  limit: 'تجاوزت الحد اليومي. حاول غدًا أو تواصل مع المدرسة',
  not_found: 'الشكوى غير موجودة',
};

export type ComplaintRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string; kind: string;
  details: string; event_day: string; place: string; people: string; status: string; staff_unread: number; parent_unread: number; message_count: number;
  last_by: string; closed_by: string; created_at: string; updated_at: string; closed_at: string;
};
export type MessageRow = {id: string; complaint_id: string; school_id: string; student_id: string; parent_phone: string; author: string; author_name: string; body: string; created_at: string};

/** What the parent is shown of a message: his own words and the school's replies. The school's private notes are never part of it. */
export function parentMessageView(row: MessageRow) {
  return {id: row.id, by: row.author === 'parent' ? 'parent' : 'school', name: row.author === 'parent' ? '' : row.author_name, text: row.body, at: row.created_at};
}
/** What Student Affairs is shown of a message, private notes included (the parent's own account phone is not part of it). */
export function staffMessageView(row: MessageRow) {
  return {id: row.id, by: row.author, name: row.author_name, text: row.body, at: row.created_at};
}
function ticketBase(row: ComplaintRow) {
  return {id: row.id, kind: row.kind, status: row.status, details: row.details, eventDay: row.event_day, place: row.place, people: row.people, messages: row.message_count, createdAt: row.created_at, updatedAt: row.updated_at, closedAt: row.closed_at, closedBy: row.closed_by};
}
export function parentComplaintView(row: ComplaintRow) {
  return {...ticketBase(row), schoolId: row.school_id, studentId: row.student_id, unread: row.parent_unread === 1};
}
export function staffComplaintView(row: ComplaintRow) {
  return {...ticketBase(row), studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, unread: row.staff_unread === 1, lastBy: row.last_by};
}
