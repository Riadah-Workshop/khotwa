// Absence notices ("إبلاغ غياب") from the Parent Portal: the rules, with no database. Imports only lib/plain-text.ts and lib/school-calendar.ts
// (which have none of their own), so scripts can load this file on their own.
//
//   A parent sends the school an absence excuse the way Madrasati takes it (docs/ABSENCE-NOTICES.md): she picks the child, the kind of absence, the first
//   and last day, may attach one report (a PDF or a JPG of at most 2 MB) and may write the reason; saving puts it «under review». An absence that is already
//   behind may be excused until the fifth school day after it; a future absence may be announced up to 30 school days ahead.
//   The notice can be cancelled until its last day; once it has started the parent can only end it (the days still to come are cancelled, the days
//   already gone stay on record). Student Affairs sees the day's notices, the absence officer's class list starts with those children already absent,
//   and nobody has to phone the family.
//
// docs/ABSENCE-NOTICES.md describes the screens; drizzle/0049_absence_notices.sql the table.

import {cleanPlainText} from './plain-text.ts';
import {addDays, isRealDay, isSchoolDay} from './school-calendar.ts';
import type {Holiday} from './school-calendar.ts';

export const ABSENCE_KINDS = ['hospital', 'sick', 'travel', 'family', 'other'] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];
export const isAbsenceKind = (value: unknown): value is AbsenceKind => typeof value === 'string' && (ABSENCE_KINDS as readonly string[]).includes(value);

export const KIND_LABELS: Record<AbsenceKind, {ar: string; en: string}> = {
  hospital: {ar: 'موعد في المستشفى أو العيادة', en: 'Hospital or clinic appointment'},
  sick: {ar: 'إجازة مرضية', en: 'Sick leave'},
  travel: {ar: 'سفر', en: 'Travel'},
  family: {ar: 'ظرف عائلي', en: 'Family matter'},
  other: {ar: 'سبب آخر', en: 'Another reason'},
};

export const ABSENCE_LIMITS = {
  /** The longest reason, in characters. The reason is always optional (Madrasati: «سبب الغياب (اختياري)»). */
  note: {max: 500},
  /** How far ahead a notice may reach, counted in school days (Friday, Saturday and holidays do not count). */
  schoolDaysAhead: 30,
  /** How long after the day of an absence it may still be excused: until this many school days have passed since that day (Madrasati: 5). */
  pastSchoolDays: 5,
  /** Notices one parent may make in a day, over all children and schools. */
  perParentPerDay: 20,
  /** Rows a list returns. */
  list: 200,
  /** The largest attachment, in bytes (Madrasati: one PDF or JPG file up to 2 MB). */
  fileBytes: 2 * 1024 * 1024,
} as const;

/** The two kinds of file an attachment may be, read from the file's own first bytes by the route. */
export const ABSENCE_FILE_TYPES = ['application/pdf', 'image/jpeg'] as const;

/** What is wrong with a chosen attachment, or null: its size first (cheap), then its type. */
export function noticeFileProblem(mime: string, size: number): 'no_file' | 'file_big' | 'file_type' | null {
  if (!size) return 'no_file';
  if (size > ABSENCE_LIMITS.fileBytes) return 'file_big';
  return (ABSENCE_FILE_TYPES as readonly string[]).includes(mime) ? null : 'file_type';
}

export {NOTIFIED_NOTE} from './notified-note.ts';

export const isAbsenceStatus = (value: unknown): value is 'active' | 'cancelled' => value === 'active' || value === 'cancelled';

/** The reason, cleaned (plain text, limited). It is optional for every kind of absence. */
export function absenceNote(value: unknown): {ok: true; text: string} | {ok: false; problem: 'note'} {
  const text = cleanPlainText(value, ABSENCE_LIMITS.note.max + 1);
  if (text.length > ABSENCE_LIMITS.note.max) return {ok: false, problem: 'note'};
  return {ok: true, text};
}

/**
 * The last day a notice may reach: the 30th school day after today. Today does not count against the 30 (a notice for today is allowed when today is
 * a school day), and a day off never does, so a long holiday does not shorten what a parent can plan.
 */
export function lastNoticeDay(today: string, holidays: readonly Holiday[] = []): string {
  let day = today;
  let counted = 0;
  for (let step = 0; step < 800 && counted < ABSENCE_LIMITS.schoolDaysAhead; step++) {
    day = addDays(day, 1);
    if (isSchoolDay(day, holidays)) counted += 1;
  }
  return day;
}

/**
 * The earliest day an absence can still be excused: an absence on day D may be sent until `pastSchoolDays` school days have passed since D (D itself
 * does not count; today counts when it is a school day). From a Sunday the Sunday a week later is the last day; from a Thursday it is the Thursday
 * after. Walked back from today, so a holiday in between does not shorten the time a parent has.
 */
export function earliestNoticeDay(today: string, holidays: readonly Holiday[] = []): string {
  let earliest = today;
  let after = 0;
  let day = today;
  for (let step = 0; step < 800 && after <= ABSENCE_LIMITS.pastSchoolDays; step++) {
    if (isSchoolDay(day, holidays)) { earliest = day; after += 1; }
    day = addDays(day, -1);
  }
  return earliest;
}

/**
 * The days of a notice: both ends real school days, the end not before the start, the start not before the earliest day that can still be excused
 * (five school days back from today), the end not past the 30th school day. The days in between may include a weekend or a holiday (a Thursday to
 * a Sunday is two days of school).
 */
export function noticeDaysProblem(from: unknown, to: unknown, today: string, holidays: readonly Holiday[] = []): 'format' | 'order' | 'past' | 'far' | 'school_day' | null {
  if (!isRealDay(from) || !isRealDay(to)) return 'format';
  if (to < from) return 'order';
  if (from < earliestNoticeDay(today, holidays)) return 'past';
  if (to > lastNoticeDay(today, holidays)) return 'far';
  if (!isSchoolDay(from, holidays) || !isSchoolDay(to, holidays)) return 'school_day';
  return null;
}

/** School days from `from` to `to`, both included. Bounded so a damaged row cannot loop for long. */
export function schoolDaysIn(from: string, to: string, holidays: readonly Holiday[] = []): number {
  let count = 0;
  let day = from;
  for (let step = 0; step < 800 && day <= to; step++) {
    if (isSchoolDay(day, holidays)) count += 1;
    day = addDays(day, 1);
  }
  return count;
}

export type NoticeDays = {from_day: string; to_day: string; status: string};
/** Does this notice cover `day`? Only an active one does. */
export const noticeCovers = (row: NoticeDays, day: string): boolean => row.status === 'active' && row.from_day <= day && row.to_day >= day;

/**
 * What a parent may still do with a notice on `today`:
 *   change (move it to other days, change the reason or the note) only before its first day;
 *   cancel until its last day: before its first day the whole notice is cancelled, once it has started only the days still to come are
 *   (the days already gone stay on record), so «cancel» then shortens it to yesterday.
 */
export function noticeAbilities(row: NoticeDays, today: string): {change: boolean; cancel: boolean; end: 'cancel' | 'shorten' | null; attach: boolean} {
  const live = row.status === 'active' && row.to_day >= today;
  const notStarted = live && row.from_day > today;
  return {change: notStarted, cancel: live, end: !live ? null : row.from_day >= today ? 'cancel' : 'shorten', attach: live};
}

export const ABSENCE_PROBLEMS: Record<string, string> = {
  format: 'اختر تاريخًا صحيحًا',
  order: 'يجب ألا يكون يوم العودة قبل يوم البداية',
  past: `يمكن تقديم عذر الغياب السابق خلال ${ABSENCE_LIMITS.pastSchoolDays} أيام دراسية من يوم الغياب فقط`,
  far: `يمكن الإبلاغ عن الغياب حتى ${ABSENCE_LIMITS.schoolDaysAhead} يوم دراسة من اليوم`,
  school_day: 'اختر أيام دراسة (من الأحد إلى الخميس، دون الإجازات الرسمية)',
  kind: 'اختر سبب الغياب',
  note: `الملاحظة أطول من ${ABSENCE_LIMITS.note.max} حرفًا`,
  child: 'اختر أحد أبنائك',
  overlap: 'لديك إبلاغ غياب قائم لهذا الابن في هذه الأيام. عدّل الإبلاغ الموجود أو ألغه',
  limit: 'تجاوزت الحد اليومي لإبلاغات الغياب. حاول غدًا أو تواصل مع المدرسة',
  not_found: 'الإبلاغ غير موجود',
  locked: 'بدأ يوم الغياب، فلا يمكن تعديل الإبلاغ. يمكنك إنهاؤه فقط',
  finished: 'انتهت أيام هذا الإبلاغ',
  no_file: 'اختر ملف PDF أو JPG لا يتجاوز 2 ميجابايت',
  file_type: 'المرفق يجب أن يكون ملف PDF أو JPG واحدًا',
  file_big: 'الحد الأقصى للمرفق 2 ميجابايت',
  file_exists: 'يوجد مرفق محفوظ. احذفه أولًا ثم أرفق الجديد',
  files_off: 'تعذر حفظ المرفق الآن. حاول لاحقًا',
};

export type NoticeRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string;
  from_day: string; to_day: string; kind: string; note: string; file_key: string; file_name: string; file_mime: string; file_size: number;
  status: string; seen_at: string; seen_by_name: string; created_at: string; updated_at: string; cancelled_at: string;
};

/** Where a request stands for the parent: «under review» from the moment she saves it until Student Affairs has read it. */
export const reviewState = (row: {status: string; seen_at: string}): 'under_review' | 'reviewed' | 'cancelled' => (row.status === 'cancelled' ? 'cancelled' : row.seen_at ? 'reviewed' : 'under_review');

/** The Hijri (Umm al-Qura) date of a day as «1448/07/06», the way Madrasati shows dates. Empty if the runtime has no such calendar. */
export function hijriDay(day: string): string {
  if (!isRealDay(day)) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC'}).formatToParts(new Date(`${day}T12:00:00Z`));
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
    return part('year') && part('month') && part('day') ? `${part('year')}/${part('month')}/${part('day')}` : '';
  } catch {
    return '';
  }
}

/** What the parent is shown of a notice (never the storage key). `can` says what the buttons may do today. */
export function parentNoticeView(row: NoticeRow & {school_name?: string}, today: string) {
  return {
    id: row.id, schoolId: row.school_id, schoolName: row.school_name ?? '', studentId: row.student_id, studentName: row.student_name,
    grade: row.grade, classroom: row.classroom, from: row.from_day, to: row.to_day, kind: row.kind, note: row.note,
    file: row.file_key ? {name: row.file_name, mime: row.file_mime, size: row.file_size} : null,
    status: row.status, review: reviewState(row), seen: Boolean(row.seen_at), createdAt: row.created_at, updatedAt: row.updated_at, can: noticeAbilities(row, today),
  };
}
/** What Student Affairs is shown: the family's phone is not part of it (the student's own record has it). */
export function staffNoticeView(row: NoticeRow) {
  return {
    id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom,
    from: row.from_day, to: row.to_day, kind: row.kind, note: row.note,
    file: row.file_key ? {name: row.file_name, mime: row.file_mime, size: row.file_size} : null,
    status: row.status, seen: Boolean(row.seen_at), seenBy: row.seen_by_name, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

/** The storage key of an attachment: the school and the notice are in it, a random part makes it unguessable. */
export const noticeFileKey = (schoolId: string, noticeId: string, random: string): string => `absence-notices/${schoolId}/${noticeId}/${random}`;
