// Leave requests ("Istithan") from the Parent Portal: the rules, with no database, and one import (lib/plain-text.ts, which has none), so scripts can load this file on their own.
//
//   A parent picks a child, a date and a reason and sends the request. Student Affairs approves or declines it, and the parent gets a
//   notification with the answer. The parent may take back a request that has not been answered yet.
//
// docs/LEAVE-REQUESTS.md describes the screens; drizzle/0039_leave_requests.sql the table.

import {cleanPlainText} from './plain-text.ts';
export const LEAVE_STATUSES = ['pending', 'approved', 'declined', 'cancelled'] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export type LeaveDecision = 'approved' | 'declined';

export const LEAVE_LIMITS = {
  reason: {min: 3, max: 500},
  note: {max: 300},
  /** How far ahead a request may be made, in days. */
  daysAhead: 30,
  /**
   * A request for TODAY is taken until this hour (Riyadh, 24 h, so 12 is noon). From then until midnight the earliest day is tomorrow, and at
   * midnight today opens again. A request for tomorrow or later is taken at any hour. The wording of the «late» answer says noon: change both.
   */
  sameDayUntilHour: 12,
  /** Requests one parent may send in a day, over all children and schools. */
  perParentPerDay: 20,
  /** Rows a list returns. */
  list: 200,
} as const;

export const STATUS_LABELS: Record<LeaveStatus, {ar: string; en: string}> = {
  pending: {ar: 'بانتظار الرد', en: 'Waiting for a reply'},
  approved: {ar: 'تمت الموافقة', en: 'Approved'},
  declined: {ar: 'لم تتم الموافقة', en: 'Declined'},
  cancelled: {ar: 'ألغاه ولي الأمر', en: 'Cancelled by the parent'},
};

export const isLeaveStatus = (value: unknown): value is LeaveStatus => typeof value === 'string' && (LEAVE_STATUSES as readonly string[]).includes(value);
export const isLeaveDecision = (value: unknown): value is LeaveDecision => value === 'approved' || value === 'declined';

/** Plain text only (see lib/plain-text.ts): control characters and direction marks go, line breaks stay, runs of blank lines collapse, ends are trimmed. */
export const cleanLeaveText = cleanPlainText;

/** The reason, cleaned, or the problem with it. */
export function leaveReason(value: unknown): {ok: true; text: string} | {ok: false; problem: 'reason'} {
  const text = cleanLeaveText(value, LEAVE_LIMITS.reason.max + 1);
  if (text.length < LEAVE_LIMITS.reason.min || text.length > LEAVE_LIMITS.reason.max) return {ok: false, problem: 'reason'};
  return {ok: true, text};
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date written YYYY-MM-DD. */
export function isRealDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
/** Adds days to a YYYY-MM-DD day. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
/** The hour of the day in Riyadh (0 to 23) at a moment. Riyadh has no daylight saving: it is always UTC+3. */
export function saudiHour(moment: Date): number {
  return new Date(moment.getTime() + 3 * 3_600_000).getUTCHours();
}

/** The first day a parent may ask for: today until LEAVE_LIMITS.sameDayUntilHour (Riyadh), then tomorrow. */
export function earliestLeaveDay(today: string, hour: number): string {
  return hour >= LEAVE_LIMITS.sameDayUntilHour ? addDays(today, 1) : today;
}

/**
 * A leave date must be a real day, not before today, not further ahead than LEAVE_LIMITS.daysAhead, and, when the hour is given (the parent's
 * request), not today once the same-day hour has passed. `today` and `hour` are the school's own (Riyadh). Without an hour only the date is judged.
 */
export function leaveDateProblem(date: unknown, today: string, hour?: number): 'format' | 'past' | 'late' | 'far' | null {
  if (!isRealDay(date)) return 'format';
  if (date < today) return 'past';
  if (hour !== undefined && date === today && hour >= LEAVE_LIMITS.sameDayUntilHour) return 'late';
  if (date > addDays(today, LEAVE_LIMITS.daysAhead)) return 'far';
  return null;
}

export const LEAVE_PROBLEMS: Record<string, string> = {
  format: 'اختر تاريخًا صحيحًا',
  past: 'لا يمكن طلب استئذان لتاريخ مضى',
  late: `لا يمكن طلب استئذان لليوم بعد الساعة ${LEAVE_LIMITS.sameDayUntilHour} ظهرًا. اختر يوم الغد أو ما بعده`,
  far: `يمكن طلب الاستئذان حتى ${LEAVE_LIMITS.daysAhead} يومًا من اليوم`,
  reason: `اكتب سبب الاستئذان (من ${LEAVE_LIMITS.reason.min} إلى ${LEAVE_LIMITS.reason.max} حرفًا)`,
  child: 'اختر أحد أبنائك',
  duplicate: 'لديك طلب استئذان قائم لهذا الابن في هذا التاريخ',
  limit: 'تجاوزت الحد اليومي لطلبات الاستئذان. حاول غدًا أو تواصل مع المدرسة',
  not_found: 'الطلب غير موجود',
  answered: 'تم الرد على هذا الطلب مسبقًا',
  note: `الملاحظة أطول من ${LEAVE_LIMITS.note.max} حرفًا`,
  decision: 'اختر الموافقة أو الرفض',
};

/** The notification the parent gets when the request is answered. */
export function decisionNotice(input: {decision: LeaveDecision; studentName: string; date: string; note?: string}): {title: string; body: string} {
  const approved = input.decision === 'approved';
  const title = approved ? `تمت الموافقة على استئذان ${input.studentName}` : `لم تتم الموافقة على استئذان ${input.studentName}`;
  const lines = [approved ? `وافقت شؤون الطلاب على استئذان ابنكم ${input.studentName} بتاريخ ${input.date}.` : `تعذرت الموافقة على استئذان ابنكم ${input.studentName} بتاريخ ${input.date}.`];
  const note = cleanLeaveText(input.note, LEAVE_LIMITS.note.max);
  if (note) lines.push(`ملاحظة شؤون الطلاب: ${note}`);
  if (approved) lines.push('عند الحضور لاستلام الابن، يُرجى إبراز هذا الإشعار للمدرسة.');
  return {title, body: lines.join('\n')};
}

export type LeaveRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string;
  leave_date: string; reason: string; status: string; created_at: string; decided_at: string; decided_by: string; decided_by_name: string; decision_note: string;
};

/** What the parent is shown of a request (never the phone numbers of others, never the account that answered). */
export function parentLeaveView(row: LeaveRow & {school_name?: string}) {
  return {
    id: row.id, schoolId: row.school_id, schoolName: row.school_name ?? '', studentId: row.student_id, studentName: row.student_name,
    grade: row.grade, classroom: row.classroom, date: row.leave_date, reason: row.reason, status: row.status,
    createdAt: row.created_at, decidedAt: row.decided_at, note: row.decision_note,
  };
}
/** What Student Affairs is shown. */
export function staffLeaveView(row: LeaveRow) {
  return {
    id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, phone: row.parent_phone,
    date: row.leave_date, reason: row.reason, status: row.status, createdAt: row.created_at, decidedAt: row.decided_at, decidedBy: row.decided_by_name, note: row.decision_note,
  };
}
