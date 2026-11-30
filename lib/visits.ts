// Visitor portal rules (see docs/VISITOR-PORTAL.md). Pure: no imports, so the public form, the routes and the tests share it.

/** The reasons a visitor can choose. The Visitors screen of Student Affairs shows the same words. */
export const VISIT_REASONS = ['سؤال عن طالب', 'تسجيل طالب', 'استئذان طالب', 'خلل في منصة مدرستي أو نور', 'استدعاء إدارة المدرسة', 'متابعة مستوى الطالب', 'مقابلة معلم', 'أخرى'] as const;
export const VISIT_REASONS_EN: Record<string, string> = {
  'سؤال عن طالب': 'Asking about a student', 'تسجيل طالب': 'Registering a student', 'استئذان طالب': 'Taking a student out of school', 'خلل في منصة مدرستي أو نور': 'A problem with Madrasati or Noor',
  'استدعاء إدارة المدرسة': 'Called in by the school', 'متابعة مستوى الطالب': 'Following up on a student’s progress', 'مقابلة معلم': 'Meeting a teacher', 'أخرى': 'Something else',
};
/** To take a student out of school the visitor must name the student. */
export const TAKE_STUDENT_REASON = 'استئذان طالب';

export const VISIT_STATUSES = ['waiting', 'inside', 'met', 'left', 'cancelled'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
export const STATUS_LABELS: Record<VisitStatus, string> = {waiting: 'بانتظار الدخول', inside: 'داخل المدرسة', met: 'تمت المقابلة', left: 'غادر المدرسة', cancelled: 'أُلغي الطلب'};
const NEXT: Record<VisitStatus, readonly VisitStatus[]> = {waiting: ['inside', 'cancelled'], inside: ['met', 'left'], met: ['left'], left: [], cancelled: []};
export const isStatus = (value: unknown): value is VisitStatus => typeof value === 'string' && (VISIT_STATUSES as readonly string[]).includes(value);
/** A visit only moves forward: waiting, inside, met, left (or cancelled while still waiting). */
export const canMove = (from: VisitStatus, to: VisitStatus): boolean => NEXT[from].includes(to);

export const LIMITS = {
  name: {min: 2, max: 120}, target: 200, childName: 120, childClass: 50, details: 300, notes: 3000,
  /** More than this many unattended requests, or this many in a day, and the public form asks the visitor to go to the gate. */
  waitingPerSchool: 300, perDayPerSchool: 1500,
  /** Per visitor address and per school, in ten minutes. */
  windowMs: 10 * 60_000, createsPerIp: 6, readsPerIp: 60, createsPerSchool: 80,
  /** The same visitor asking for the same thing again while the first request still waits is not a second request. */
  duplicateMinutes: 30,
  /** A request nobody handled for this long no longer counts as waiting in the badge. */
  staleHours: 24,
} as const;

/** Control characters and the invisible direction overrides that can disguise text are dropped; tabs and line breaks stay. */
function withoutControls(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const control = (code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159);
    const invisible = (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff;
    if (!control && !invisible) out += char;
  }
  return out;
}

/** One line of plain text: no control or direction-override characters, white space collapsed, cut to `max`. */
export function line(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return withoutControls(value.normalize('NFC')).replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Plain text that may have line breaks (notes). */
export function paragraph(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return withoutControls(value.normalize('NFC').replace(/\r\n?/g, '\n')).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

/** A mobile number as digits: Saudi numbers become 05xxxxxxxx; other countries keep their digits (8 to 15). '' when it is not a number. */
export function visitorPhone(value: unknown): string {
  if (typeof value !== 'string') return '';
  const digits = value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[\s()+.\-]/g, '');
  if (!/^\d+$/.test(digits)) return '';
  const saudi = digits.replace(/^00966|^966/, '0');
  if (/^05\d{8}$/.test(saudi)) return saudi;
  if (/^5\d{8}$/.test(digits)) return `0${digits}`;
  return digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0') ? digits : '';
}

export type VisitInput = {name: string; phone: string; reason: string; target: string; hasChild: boolean; childName: string; childClass: string; details: string};
export type VisitProblem = 'name' | 'phone' | 'reason' | 'child' | 'format';
export const PROBLEM_TEXT: Record<VisitProblem, string> = {
  name: 'اكتب الاسم (حرفان على الأقل)', phone: 'اكتب رقم جوال صحيح', reason: 'اختر سبب الزيارة', child: 'اكتب اسم الطالب', format: 'بيانات غير صحيحة',
};

/**
 * What a visitor (or the gate) wrote, checked and cleaned. The public form needs a number (Student Affairs must be able to reach the
 * visitor) and, to take a student out, the student's name. A person who stands in front of Student Affairs may be registered without
 * either: the staff member sees them.
 */
export function parseVisit(input: unknown, options: {publicForm: boolean}): {ok: true; value: VisitInput} | {ok: false; problem: VisitProblem} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {ok: false, problem: 'format'};
  const data = input as Record<string, unknown>;
  const name = line(data.name, LIMITS.name.max);
  if (name.length < LIMITS.name.min) return {ok: false, problem: 'name'};
  const rawPhone = typeof data.phone === 'string' ? data.phone.trim() : '';
  const phone = visitorPhone(rawPhone);
  if ((options.publicForm || rawPhone) && !phone) return {ok: false, problem: 'phone'};
  const reason = typeof data.reason === 'string' ? data.reason : '';
  if (!(VISIT_REASONS as readonly string[]).includes(reason)) return {ok: false, problem: 'reason'};
  const takesStudent = options.publicForm && reason === TAKE_STUDENT_REASON;
  const hasChild = data.hasChild === true || data.hasChild === 1 || takesStudent;
  const childName = hasChild ? line(data.childName, LIMITS.childName) : '';
  if ((takesStudent || (hasChild && !options.publicForm)) && childName.length < 2) return {ok: false, problem: 'child'};
  return {ok: true, value: {name, phone, reason, target: line(data.target, LIMITS.target), hasChild, childName, childClass: hasChild ? line(data.childClass, LIMITS.childClass) : '', details: paragraph(data.details, LIMITS.details)}};
}

/** The link in the QR code carries an unguessable token (16 random bytes), not the school's id. */
export const PORTAL_TOKEN = /^[A-Za-z0-9_-]{22}$/;
export function newPortalToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const isPortalToken = (value: unknown): value is string => typeof value === 'string' && PORTAL_TOKEN.test(value);

/** The address visitors scan. `base` is the public address of the site, without a trailing slash. */
export const portalPath = (token: string): string => `/visit?k=${token}`;

/** A short reference the visitor can show at the gate: the last six characters of the request's id. */
export const visitRef = (id: string): string => id.replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase();

/** The day (Saudi time) a moment falls on, as YYYY-MM-DD. */
export function saudiDay(instant: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).format(instant);
}
/** The first instant of a Saudi day, as an ISO string (Saudi Arabia has no daylight saving time). */
export const saudiDayStart = (day: string): string => new Date(`${day}T00:00:00+03:00`).toISOString();
export const saudiDayEnd = (day: string): string => new Date(`${day}T23:59:59.999+03:00`).toISOString();
/** A real calendar day written YYYY-MM-DD (the 30th of February is not one: the date is written back and compared). */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

type VisitRow = {id: string; name: string; phone: string; reason: string; target: string; has_child: number; child_name: string; child_class: string; details: string; status: string; created_at: string; entered_at: string; meeting_at: string; left_at: string; notes: string; student_id: string; revision: number; source: string};
/** A stored row in the shape the Visitors screen reads. */
export const visitView = (row: VisitRow) => ({
  id: row.id, name: row.name, phone: row.phone, reason: row.reason, target: row.target, hasChild: row.has_child, childName: row.child_name, childClass: row.child_class, details: row.details,
  status: row.status, createdAt: row.created_at, enteredAt: row.entered_at, meetingAt: row.meeting_at, leftAt: row.left_at, notes: row.notes, studentId: row.student_id, revision: row.revision, source: row.source,
});
