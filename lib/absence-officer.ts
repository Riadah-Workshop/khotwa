// The absence officer ("مسؤول الغياب"): a school account that may only mark students absent, present or late for TODAY, until 10:00, and take the
// absence list in the shape the Noor system expects. Rules only (no screens, no routes): app/api/absence-officer holds the officer's API,
// app/api/absence-officers the Student Affairs side that gives and takes away the permission, docs/ABSENCE-OFFICER.md the whole picture.
import {CLASS_LETTERS, findNoor, gradeCode, gradeNumber, normText, sortStudents, classCode} from './student-import.ts';

/** The three things an absence officer can say about a student. They are the site's own attendance statuses, so every report already reads them. */
export const OFFICER_STATUSES = ['absent', 'present', 'late'] as const;
export type OfficerStatus = (typeof OFFICER_STATUSES)[number];
export const isOfficerStatus = (value: unknown): value is OfficerStatus => typeof value === 'string' && (OFFICER_STATUSES as readonly string[]).includes(value);

export const STATUS_TEXT: Record<OfficerStatus | 'unmarked', {ar: string; en: string}> = {
  absent: {ar: 'غائب', en: 'Absent'},
  present: {ar: 'حاضر', en: 'Present'},
  late: {ar: 'حضر متأخراً للفصول', en: 'Arrived late to classes'},
  unmarked: {ar: 'لم يُحدَّد', en: 'Not marked'},
};

/** The officer may change a status until this time (Asia/Riyadh); after it only the Student Affairs Agent can. */
export const EDIT_CUTOFF = {hour: 10, minute: 0} as const;
export const CUTOFF_TEXT = '10:00';
/** Saudi Arabia has no daylight saving: Riyadh is always three hours ahead of UTC. */
const RIYADH_OFFSET_MS = 3 * 3600_000;

export const OFFICER_LIMITS = {
  /** Officers one school may have. */
  perSchool: 10,
  /** Students in one class the route will read (a class is far smaller; this only bounds a damaged school). */
  classSize: 200,
  /** Students the roster returns in all. */
  students: 3000,
  name: {min: 3, max: 150},
} as const;

export type Window = {day: string; open: boolean; opensAt: string; closesAt: string; minutesLeft: number};
/** The school day and whether the officer may still change statuses at this moment (milliseconds since 1970). */
export function editWindow(nowMs: number): Window {
  const local = new Date(nowMs + RIYADH_OFFSET_MS);
  const day = local.toISOString().slice(0, 10);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const limit = EDIT_CUTOFF.hour * 60 + EDIT_CUTOFF.minute;
  return {day, open: minutes < limit, opensAt: '00:00', closesAt: CUTOFF_TEXT, minutesLeft: Math.max(0, limit - minutes)};
}

export const OFFICER_PROBLEMS = {
  locked: 'انتهى وقت التعديل (الساعة 10:00 صباحًا). يعدّل وكيل شؤون الطلاب الحالات بعد ذلك.',
  status: 'اختر غائب أو حاضر أو حضر متأخرًا.',
  student: 'الطالب غير موجود في مدرسة هذا الحساب.',
  class: 'الفصل غير موجود أو لا يضم طلابًا.',
  busy: 'تغيّرت قائمة الفصل أثناء الحفظ. حدّث الصفحة وأعد المحاولة.',
  other: 'هذا الطالب محصور في فصل آخر اليوم. راجع وكيل شؤون الطلاب.',
} as const;
export type OfficerProblem = keyof typeof OFFICER_PROBLEMS;

/** What the officer is shown about a student. Nothing else is read: no mobile, guardian, notes, cases or contacts. */
/** `notified`: the child's parent told the school (an absence notice covers today), so the child starts the day absent instead of unmarked. */
export type OfficerStudent = {id: string; name: string; status: OfficerStatus | 'unmarked'; notified?: boolean};
export type OfficerClass = {grade: string; classroom: string; revision: number; students: OfficerStudent[]};
export function officerStatus(value: unknown): OfficerStatus | 'unmarked' {
  return isOfficerStatus(value) ? value : 'unmarked';
}
export function countStatuses(students: readonly {status: string}[]): Record<OfficerStatus | 'unmarked', number> {
  const counts = {absent: 0, present: 0, late: 0, unmarked: 0};
  for (const student of students) counts[officerStatus(student.status)] += 1;
  return counts;
}

/**
 * The class after one change by the officer: the student gets the new status, everybody else keeps theirs. Nobody becomes "present" by
 * accident. (The officer closes the class with `settleClass`, which is the only step that turns the unmarked into present.)
 */
export function changeStatus(students: readonly OfficerStudent[], studentId: string, status: OfficerStatus): OfficerStudent[] | null {
  if (!students.some((student) => student.id === studentId)) return null;
  return students.map((student) => (student.id === studentId ? {...student, status} : student));
}
/**
 * The class closed: every student who was not marked is present, except a child whose parent told the school he is away (an absence notice),
 * who is absent. Absent and late stay as they are. Without this, closing the class would turn a notified absence into a present child.
 */
export function settleClass(students: readonly OfficerStudent[]): OfficerStudent[] {
  return students.map((student) => (student.status === 'unmarked' ? {...student, status: student.notified ? 'absent' : 'present'} : student));
}

/** The status a child starts the day with: the recorded one, else absent when the parent told the school, else not marked. */
export function startingStatus(recorded: unknown, notified: boolean): OfficerStatus | 'unmarked' {
  const status = officerStatus(recorded);
  return status === 'unmarked' && notified ? 'absent' : status;
}

/** The note kept with an absence the parent had announced, when the officer's save is what records it (lib/absence-notices.ts). */
export {NOTIFIED_NOTE} from './notified-note.ts';

// ---- The Noor absence list ------------------------------------------------------------------------------------------------------------
// The Ministry's Noor system takes absence on its own screen; there is no public bulk file for it. What a school needs is the list of the
// day's absent students laid out the way Noor's own student file is (student number, name, grade number, class number), sorted by grade and
// class, so each one can be found in Noor at once. The site does not keep students' national or student numbers (by the owner's decision), so
// that column is filled only from a Noor student file the officer opens on the screen, in the browser, and is never sent anywhere.

export const NOOR_REPORT_HEADING = ['رقم الطالب', 'اسم الطالب', 'رقم الصف', 'الفصل', 'الصف', 'الشعبة', 'الحالة', 'التاريخ'] as const;
export const NOOR_REPORT_WIDTHS = [16, 34, 12, 8, 18, 10, 22, 12];
export type NoorStudent = {name: string; grade: string; classroom: string; status: string};

/** The Noor grade code of a grade written the school's way ("الرابع" and "الصف الرابع" are both "0430"); '' when it is not one of the six primary grades. */
export function noorGradeCode(grade: string): string {
  const number = gradeNumber(grade);
  return number >= 1 && number <= 6 ? `0${number}30` : '';
}
/** The Noor class number of a class letter ("أ" is 1, "هـ" is 5); '' when the class is not one of the ten letters. */
export function noorClassNumber(classroom: string): string {
  const wanted = normText(classroom);
  const index = CLASS_LETTERS.findIndex((letter) => normText(letter) === wanted);
  return index >= 0 ? String(index + 1) : '';
}

export type NoorReportOptions = {day: string; includeLate: boolean; numbers?: ReadonlyMap<string, string>};
/** The key a student is found by in a Noor file: name, grade number and class letter, each ignoring spelling variants. */
export function noorKey(name: string, grade: string, classroom: string): string {
  return `${normText(name)}|${gradeNumber(grade)}|${normText(classroom)}`;
}

/** The rows of the Noor absence list: a heading, then the absent students (and the late ones when asked), by grade, class and name. */
export function noorReportRows(students: readonly NoorStudent[], options: NoorReportOptions): string[][] {
  const wanted = students.filter((student) => student.status === 'absent' || (options.includeLate && student.status === 'late'));
  const rows = sortStudents(wanted).map((student) => [
    options.numbers?.get(noorKey(student.name, student.grade, student.classroom)) ?? '',
    student.name,
    noorGradeCode(student.grade) || student.grade,
    noorClassNumber(student.classroom) || student.classroom,
    student.grade,
    student.classroom,
    student.status === 'late' ? 'حضر متأخراً للفصول' : 'غائب',
    options.day,
  ]);
  return [[...NOOR_REPORT_HEADING], ...rows];
}
export const noorReportFileName = (day: string): string => `noor-absence-${day}.xlsx`;

/**
 * The student numbers of a Noor student file, by the key above. Read from the tables the browser already parsed; a student that appears
 * twice in the file under one key is left out (it cannot be told apart), and `ambiguous` counts them.
 */
export function noorNumbers(tables: readonly (readonly (readonly string[])[])[]): {numbers: Map<string, string>; rows: number; ambiguous: number} | null {
  const layout = findNoor(tables);
  if (!layout) return null;
  const table = tables[layout.sheet];
  const heading = table[layout.headerRow].map(normText);
  const numberColumn = heading.indexOf(normText('رقم الطالب'));
  if (numberColumn < 0) return null;
  const found = new Map<string, string>();
  const repeated = new Set<string>();
  let rows = 0;
  for (const row of table.slice(layout.headerRow + 1)) {
    const name = (row[layout.mapping.name] ?? '').trim();
    const grade = gradeCode((row[layout.mapping.grade] ?? '').trim());
    const letter = classCode((row[layout.mapping.classroom] ?? '').trim());
    const number = (row[numberColumn] ?? '').trim();
    if (!name || !grade || !letter || !/^\d{4,20}$/.test(number)) continue;
    rows += 1;
    const key = `${normText(name)}|${grade}|${normText(letter)}`;
    if (found.has(key)) repeated.add(key);
    else found.set(key, number);
  }
  for (const key of repeated) found.delete(key);
  return {numbers: found, rows, ambiguous: repeated.size};
}
