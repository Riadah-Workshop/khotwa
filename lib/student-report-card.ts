// The student report («تقرير الطالب»): one child, one period, drawn from what the school already records. It follows the layout of the Ministry's
// Madrasati student report (docs/STUDENT-REPORT.md): the school and the child, the general numbers, a one-line summary of how he is doing, the
// shares of positive and negative records and of attendance, the log of records with their dates, the school's notes, the attendance and absence
// table with each day, and the signatures.
//
// Pure rules with no database, so the server, the scripts and the apps' tests load this file on its own. The routes give it rows and it gives back
// plain data (`StudentReportCard`) that the website prints and the iPhone draws; nothing is worked out twice.
//
// Madrasati's report has points and a subject; Khotwa has neither (it is Student Affairs' record, not the classroom's). What replaces them:
//   * positive records   = «السلوك الإيجابي»
//   * negative records   = «المخالفات السلوكية», grouped by the violation chosen from the school's list
//   * lateness           = the morning lateness and the lateness to a lesson, shown apart (they are not behaviour), and the late days of the roll
//   * «مستأذن»           = the days the child left with permission («الاستئذان»)
//   * excused absence    = an absent day covered by an absence excuse the parent sent (or marked so by the roll when it was taken)
//
// A parent's copy never carries the free text staff wrote (the details, the action, a violation typed by hand, the roll's notes): it is built from
// the closed lists the forms offer (the violation, the action, the reason, the kind of incident), so it says what happened and not who else was there.

import {addDays, isRealDay} from './school-calendar.ts';
import {NOTIFIED_NOTE} from './notified-note.ts';

export type Text = {ar: string; en: string};
export type Audience = 'staff' | 'parent';
/** good = positive behaviour, bad = a violation, warn = lateness, info = anything else the school noted. */
export type Tone = 'good' | 'bad' | 'warn' | 'info';
export type DayText = {day: string; hijri: string};

export const REPORT_RULES = {
  /** Attendance at or above this (and no violation, lateness or unexcused absence) is «excellent». */
  excellentAttendance: 95,
  /** Below this the child «needs a little follow-up». */
  goodAttendance: 90,
  /** Below this he «needs support and follow-up». */
  lowAttendance: 85,
  /** Fewer recorded school days than this and the attendance share says too little to judge on. */
  minDaysForRate: 5,
  /** This many late days (or more) is mentioned. */
  lateDays: 3,
  /** This many unexcused absent days is a «watch» (the support level is at `supportAbsent`). */
  watchAbsent: 3,
  supportAbsent: 5,
  /** Violations: this many, and more than the positive records, is «support». */
  supportViolations: 2,
} as const;

export const REPORT_LIMITS = {detailRows: 120, noteRows: 60, groupDays: 60, text: 300} as const;

export const CASE = {
  positive: 'السلوك الإيجابي', violation: 'المخالفات السلوكية', morning: 'التأخر الصباحي', classLate: 'التأخر عن دخول الحصة',
  leave: 'الاستئذان', note: 'الملاحظات', incident: 'الوقائع والإسعافات',
} as const;

// English for the closed lists of lib/case-fields.ts (a test keeps them in step with it).
export const VIOLATION_EN: Record<string, string> = {
  'مشاجرة أو اعتداء على زميل': 'Fighting or assaulting a classmate', 'التلفظ بألفاظ غير لائقة': 'Inappropriate language',
  'إزعاج الحصة أو تعطيل الدرس': 'Disrupting the lesson', 'عدم الالتزام بتعليمات المعلم': "Not following the teacher's instructions",
  'العبث بممتلكات المدرسة': 'Damaging school property', 'العبث بممتلكات الزملاء': "Damaging classmates' belongings",
  'الخروج من الفصل دون إذن': 'Leaving the class without permission', 'التنمر أو الإساءة إلى زميل': 'Bullying or insulting a classmate',
  'الغش في مهمة أو اختبار': 'Cheating in a task or an exam', 'عدم الالتزام بالزي الرسمي السعودي': 'Not wearing the official Saudi uniform',
  'أخرى': 'Another violation',
};
export const ACTION_EN: Record<string, string> = {
  'تنبيه شفهي': 'Verbal warning', 'توجيه وإرشاد': 'Guidance and counselling', 'التواصل مع ولي الأمر': 'Contact with the parent',
  'إحالة إلى الموجه الطلابي': 'Referral to the student counsellor', 'مقابلة وكيل شؤون الطلاب': 'Meeting with the Student Affairs agent',
  'توقيع تعهد': 'A pledge signed', 'أخرى': 'Other',
};
export const LATE_REASON_EN: Record<string, string> = {
  'التأخر في الاستيقاظ': 'Woke up late', 'ازدحام الطريق': 'Traffic', 'تأخر وسيلة النقل': 'Transport was late', 'ظرف أسري': 'Family circumstance',
  'عارض صحي': 'Health issue', 'أخرى': 'Other',
};
export const LEAVE_REASON_EN: Record<string, string> = {'مريض': 'Sick', 'موعد': 'An appointment', 'ظرف خاص': 'A personal circumstance', 'أخرى': 'Other'};
export const INCIDENT_EN: Record<string, string> = {'سقوط': 'A fall', 'إصابة': 'An injury', 'عارض صحي': 'A health episode', 'أخرى': 'Another incident'};
export const KIND_EN: Record<string, string> = {
  hospital: 'Hospital or clinic appointment', sick: 'Sick leave', travel: 'Travel', family: 'Family matter', other: 'Another reason',
};
export const KIND_AR: Record<string, string> = {
  hospital: 'موعد في المستشفى أو العيادة', sick: 'إجازة مرضية', travel: 'سفر', family: 'ظرف عائلي', other: 'سبب آخر',
};

export type ReportAttendanceRow = {date: string; status: string; notes?: string};
export type ReportCaseRow = {id: string; type: string; occurredAt: string; details?: string; action?: string; extra?: unknown};
export type ReportNoticeRow = {from_day: string; to_day: string; kind: string; status: string};

export type ReportInput = {
  audience: Audience;
  school: string;
  student: {name: string; grade: string; classroom: string};
  period: {kind: string; from: string; to: string; label: Text};
  /** The period before, to compare with; its rows are in the same arrays. */
  previous?: {from: string; to: string; label: Text} | null;
  now: Date;
  attendance: readonly ReportAttendanceRow[];
  cases: readonly ReportCaseRow[];
  notices: readonly ReportNoticeRow[];
  signatures: {deputy: string; principal: string};
};

export type LogRow = {key: string; label: Text; tone: Tone; count: number; days: DayText[]};
export type NoteRow = DayText & {time: string; tone: Tone; label: Text; text: Text | null};
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused' | 'leave';
export type AttendanceGroup = {status: AttendanceStatus; count: number; days: DayText[]};
export type AttendanceDetail = DayText & {status: Exclude<AttendanceStatus, 'present'>; note: Text | null};
export type SummaryLevel = 'none' | 'excellent' | 'good' | 'watch' | 'support';

export type StudentReportCard = {
  version: 1;
  audience: Audience;
  school: string;
  student: {name: string; grade: string; classroom: string};
  period: {kind: string; from: string; to: string; label: Text; fromHijri: string; toHijri: string};
  issued: {day: string; time: string; hijri: string};
  stats: {records: number; positive: number; negative: number; warnings: number; daysWithRecords: number; leaves: number; notes: number};
  summary: {level: SummaryLevel; text: Text; reasons: Text[]};
  indicators: {
    positivePct: number | null; negativePct: number | null; attendancePct: number | null;
    lastRecord: DayText | null; mostFrequent: {label: Text; tone: Tone; count: number} | null;
  };
  log: LogRow[];
  notes: NoteRow[];
  attendance: {recorded: number; present: number; late: number; absent: number; excused: number; leaves: number; groups: AttendanceGroup[]; detail: AttendanceDetail[]};
  previous: {label: Text; attendancePct: number | null; positive: number; negative: number; attendanceChange: number | null} | null;
  signatures: {deputy: string; principal: string};
};

// ---- Days ------------------------------------------------------------------------------------------------------------------------------

/** The Hijri (Umm al-Qura) date of a day as Madrasati writes it on this report: «1448/6/21» (no leading zeros). Empty if the runtime has no such calendar. */
export function hijriShort(day: string): string {
  if (!isRealDay(day)) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC'}).formatToParts(new Date(`${day}T12:00:00Z`));
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
    return part('year') && part('month') && part('day') ? `${part('year')}/${Number(part('month'))}/${Number(part('day'))}` : '';
  } catch {
    return '';
  }
}
const dayText = (day: string): DayText => ({day, hijri: hijriShort(day)});

/** The Riyadh day and clock time of a stored moment: a whole ISO instant, or a bare day (then there is no time). Null if it is neither. */
export function riyadhMoment(value: unknown): {day: string; time: string} | null {
  if (typeof value !== 'string') return null;
  if (value.length === 10) return isRealDay(value) ? {day: value, time: ''} : null;
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return null;
  const local = new Date(at.getTime() + 3 * 3_600_000).toISOString();
  return {day: local.slice(0, 10), time: local.slice(11, 16)};
}

/** «9:07 ص» / «9:07 AM» from «09:07»; empty for anything else. */
export function formatClock(time: string, language: 'ar' | 'en' = 'ar'): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return '';
  const hour = Number(match[1]);
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  const mark = hour < 12 ? (language === 'en' ? 'AM' : 'ص') : (language === 'en' ? 'PM' : 'م');
  return `${twelve}:${match[2]} ${mark}`;
}

// ---- Reading the rows ------------------------------------------------------------------------------------------------------------------

const EXTRA_KEYS = ['violation', 'customViolation', 'actionChoice', 'reason', 'customReason', 'arrivalTime', 'exitTime', 'incidentKind', 'lesson', 'lateTime'] as const;
type Extra = Partial<Record<(typeof EXTRA_KEYS)[number], string>>;
function readExtra(value: unknown): Extra {
  let parsed: unknown = value;
  if (typeof value === 'string') { try { parsed = JSON.parse(value || '{}'); } catch { parsed = {}; } }
  const out: Extra = {};
  if (parsed && typeof parsed === 'object') for (const key of EXTRA_KEYS) { const v = (parsed as Record<string, unknown>)[key]; if (typeof v === 'string' && v.trim()) out[key] = v.trim(); }
  return out;
}
const pair = (ar: string, english: Record<string, string>): Text => ({ar, en: english[ar] ?? ar});
const oneLine = (value: unknown): string => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > REPORT_LIMITS.text ? `${text.slice(0, REPORT_LIMITS.text - 1)}…` : text;
};
const unique = (days: readonly string[]): string[] => [...new Set(days)].sort();
const byDayThenTime = (a: {day: string; time: string}, b: {day: string; time: string}) => (b.day === a.day ? b.time.localeCompare(a.time) : b.day.localeCompare(a.day));

type Counted = {day: string; time: string; tone: Tone; key: string; label: Text; type: string; extra: Extra; row: ReportCaseRow};

/** The rows that carry the case types of this report, with their Riyadh day and time. Contacts with the parent and visits are not about the child's conduct, so they are left out. */
function counted(rows: readonly ReportCaseRow[], from: string, to: string): Counted[] {
  const out: Counted[] = [];
  for (const row of rows) {
    const moment = riyadhMoment(row.occurredAt);
    if (!moment || moment.day < from || moment.day > to) continue;
    const extra = readExtra(row.extra);
    const base = {day: moment.day, time: moment.time, type: row.type, extra, row};
    if (row.type === CASE.positive) out.push({...base, tone: 'good', key: 'positive', label: {ar: 'سلوك إيجابي', en: 'Positive behaviour'}});
    else if (row.type === CASE.violation) {
      const title = extra.violation && extra.violation !== 'أخرى' ? extra.violation : 'أخرى';
      out.push({...base, tone: 'bad', key: `violation:${title}`, label: title === 'أخرى' ? {ar: 'مخالفة سلوكية أخرى', en: 'Another behaviour violation'} : pair(title, VIOLATION_EN)});
    } else if (row.type === CASE.morning) out.push({...base, tone: 'warn', key: 'late-morning', label: {ar: 'تأخر صباحي', en: 'Late in the morning'}});
    else if (row.type === CASE.classLate) out.push({...base, tone: 'warn', key: 'late-class', label: {ar: 'تأخر عن الحصة', en: 'Late to a lesson'}});
    else if (row.type === CASE.leave) out.push({...base, tone: 'info', key: 'leave', label: {ar: 'استئذان', en: 'Leave'}});
    else if (row.type === CASE.incident) out.push({...base, tone: 'info', key: 'incident', label: {ar: 'واقعة أو إسعاف', en: 'Incident or first aid'}});
    else if (row.type === CASE.note) out.push({...base, tone: 'info', key: 'note', label: {ar: 'ملاحظة من المدرسة', en: 'A note from the school'}});
  }
  return out;
}

const LOG_TONE_ORDER: Record<Tone, number> = {bad: 0, warn: 1, good: 2, info: 3};

// ---- Attendance ------------------------------------------------------------------------------------------------------------------------

function attendanceOf(input: ReportInput, from: string, to: string, leaves: Counted[], morning: Counted[]) {
  const daily = new Map<string, ReportAttendanceRow>();
  for (const row of input.attendance) {
    if (!isRealDay(row.date) || row.date < from || row.date > to) continue;
    if (row.status !== 'present' && row.status !== 'late' && row.status !== 'absent') continue; // a day nobody marked is not a school day for him
    daily.set(row.date, row);
  }
  const excusedOn = (day: string, row: ReportAttendanceRow) =>
    String(row.notes ?? '').includes(NOTIFIED_NOTE) || input.notices.some((n) => n.status === 'active' && n.from_day <= day && n.to_day >= day);
  const present: string[] = [], late: string[] = [], absent: string[] = [], excused: string[] = [];
  for (const [day, row] of daily) {
    if (row.status === 'present') present.push(day);
    else if (row.status === 'late') late.push(day);
    else if (excusedOn(day, row)) excused.push(day);
    else absent.push(day);
  }
  const leaveDays = unique(leaves.map((c) => c.day));
  const sorted = {present: present.sort(), late: late.sort(), absent: absent.sort(), excused: excused.sort()};
  const recorded = daily.size;
  const groups: AttendanceGroup[] = [
    {status: 'present', count: sorted.present.length, days: []},
    {status: 'late', count: sorted.late.length, days: sorted.late.slice(0, REPORT_LIMITS.groupDays).map(dayText)},
    {status: 'absent', count: sorted.absent.length, days: sorted.absent.slice(0, REPORT_LIMITS.groupDays).map(dayText)},
    {status: 'excused', count: sorted.excused.length, days: sorted.excused.slice(0, REPORT_LIMITS.groupDays).map(dayText)},
    {status: 'leave', count: leaveDays.length, days: leaveDays.slice(0, REPORT_LIMITS.groupDays).map(dayText)},
  ];

  const staff = input.audience === 'staff';
  const arrival = new Map(morning.filter((c) => c.extra.arrivalTime).map((c) => [c.day, c.extra.arrivalTime as string]));
  const noticeKind = (day: string) => input.notices.find((n) => n.status === 'active' && n.from_day <= day && n.to_day >= day)?.kind;
  const detail: AttendanceDetail[] = [];
  const noteOf = (day: string, row: ReportAttendanceRow | undefined): string => {
    const own = String(row?.notes ?? '').replace(NOTIFIED_NOTE, '').replace(/^[\s—–-]+|[\s—–-]+$/g, '');
    return staff ? oneLine(own) : '';
  };
  for (const day of sorted.absent) { const note = noteOf(day, daily.get(day)); detail.push({...dayText(day), status: 'absent', note: note ? {ar: note, en: note} : null}); }
  for (const day of sorted.excused) {
    const kind = noticeKind(day);
    const note = noteOf(day, daily.get(day));
    const base: Text = kind ? {ar: `عذر مقدّم: ${KIND_AR[kind] ?? kind}`, en: `Excuse sent: ${KIND_EN[kind] ?? kind}`} : {ar: 'عذر مقدّم من ولي الأمر', en: 'Excuse sent by the parent'};
    detail.push({...dayText(day), status: 'excused', note: note ? {ar: `${base.ar} — ${note}`, en: `${base.en} — ${note}`} : base});
  }
  for (const day of sorted.late) {
    const time = arrival.get(day);
    const note = noteOf(day, daily.get(day));
    detail.push({...dayText(day), status: 'late', note: time ? {ar: `وصل ${formatClock(time, 'ar')}`, en: `Arrived ${formatClock(time, 'en')}`} : note ? {ar: note, en: note} : null});
  }
  for (const leave of leaves) {
    const reason = leave.extra.reason === 'أخرى' ? 'أخرى' : leave.extra.reason;
    const parts: Text[] = [];
    if (leave.extra.exitTime) parts.push({ar: `خرج ${formatClock(leave.extra.exitTime, 'ar')}`, en: `Left ${formatClock(leave.extra.exitTime, 'en')}`});
    if (reason) parts.push(pair(reason, LEAVE_REASON_EN));
    detail.push({...dayText(leave.day), status: 'leave', note: parts.length ? {ar: parts.map((p) => p.ar).join(' • '), en: parts.map((p) => p.en).join(' • ')} : null});
  }
  detail.sort((a, b) => b.day.localeCompare(a.day));
  return {recorded, counts: {present: sorted.present.length, late: sorted.late.length, absent: sorted.absent.length, excused: sorted.excused.length, leaves: leaveDays.length}, groups, detail: detail.slice(0, REPORT_LIMITS.detailRows)};
}

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((100 * part) / whole) : null);

// ---- Notes -----------------------------------------------------------------------------------------------------------------------------

function noteText(item: Counted, audience: Audience): Text | null {
  const {row, extra} = item;
  if (audience === 'staff') {
    const body = oneLine(row.details);
    const custom = item.type === CASE.violation && extra.violation === 'أخرى' && extra.customViolation ? oneLine(extra.customViolation) : '';
    const action = oneLine(row.action);
    const main = [custom, body].filter(Boolean).join(' — ');
    const text = [main, action ? `الإجراء: ${action}` : ''].filter(Boolean).join(' — ');
    const english = [main, action ? `Action: ${action}` : ''].filter(Boolean).join(' — ');
    return text ? {ar: text, en: english} : null;
  }
  const parts: Text[] = [];
  if (item.type === CASE.violation && extra.actionChoice) { const a = pair(extra.actionChoice, ACTION_EN); parts.push({ar: `الإجراء: ${a.ar}`, en: `Action: ${a.en}`}); }
  if ((item.type === CASE.morning || item.type === CASE.classLate) && extra.reason) {
    const r = pair(extra.reason, LATE_REASON_EN); parts.push({ar: `السبب: ${r.ar}`, en: `Reason: ${r.en}`});
  }
  if (item.type === CASE.morning && extra.arrivalTime) parts.push({ar: `وصل ${formatClock(extra.arrivalTime, 'ar')}`, en: `Arrived ${formatClock(extra.arrivalTime, 'en')}`});
  if (item.type === CASE.classLate && extra.lesson) parts.push({ar: `الحصة ${extra.lesson}`, en: `Lesson: ${extra.lesson}`});
  if (item.type === CASE.incident && extra.incidentKind) { const k = pair(extra.incidentKind, INCIDENT_EN); parts.push(k); }
  return parts.length ? {ar: parts.map((p) => p.ar).join(' • '), en: parts.map((p) => p.en).join(' • ')} : null;
}

// ---- Summary ---------------------------------------------------------------------------------------------------------------------------

function summaryOf(f: {positive: number; negative: number; warnings: number; late: number; unexcused: number; recorded: number; attendancePct: number | null; records: number}) {
  const rules = REPORT_RULES;
  const reasons: Text[] = [];
  if (!f.recorded && !f.records) return {level: 'none' as const, text: {ar: 'لا توجد سجلات لهذا الطالب في هذه الفترة.', en: 'There are no records for this student in this period.'}, reasons};
  const judged = f.recorded >= rules.minDaysForRate && f.attendancePct !== null;
  const lowAttendance = judged && (f.attendancePct as number) < rules.lowAttendance;
  const lessAttendance = judged && (f.attendancePct as number) < rules.goodAttendance;
  const behaviourWorse = f.negative >= rules.supportViolations && f.negative > f.positive;
  const manyAbsent = f.unexcused >= rules.supportAbsent;
  const support = behaviourWorse || lowAttendance || manyAbsent;
  const watch = f.negative > 0 || lessAttendance || f.late >= rules.lateDays || f.unexcused >= rules.watchAbsent;

  if (f.negative > 0) reasons.push(behaviourWorse
    ? {ar: `مخالفاته السلوكية (${f.negative}) أكثر من سلوكه الإيجابي (${f.positive}).`, en: `His behaviour violations (${f.negative}) outnumber his positive behaviour (${f.positive}).`}
    : {ar: `سُجّلت عليه ${f.negative} مخالفة سلوكية.`, en: `${f.negative} behaviour violation(s) were recorded.`});
  if (lessAttendance) reasons.push({ar: `نسبة حضوره ${f.attendancePct}٪.`, en: `His attendance is ${f.attendancePct}%.`});
  if (f.unexcused >= rules.watchAbsent) reasons.push({ar: `غاب ${f.unexcused} أيام دون عذر مقدّم.`, en: `He was absent ${f.unexcused} days with no excuse sent.`});
  if (f.late >= rules.lateDays) reasons.push({ar: `تأخر ${f.late} مرات.`, en: `He was late ${f.late} times.`});

  if (support) return {level: 'support' as const, text: {ar: 'يحتاج إلى دعم ومتابعة.', en: 'Needs support and follow-up.'}, reasons};
  if (watch) return {level: 'watch' as const, text: {ar: 'يحتاج إلى متابعة بسيطة.', en: 'Needs a little follow-up.'}, reasons};
  const excellent = f.negative === 0 && f.late === 0 && f.unexcused === 0 && (!judged || (f.attendancePct as number) >= rules.excellentAttendance);
  if (excellent) return {level: 'excellent' as const, text: {ar: 'مستواه ممتاز: لا مخالفات والحضور منتظم.', en: 'Excellent: no violations and regular attendance.'}, reasons};
  return {level: 'good' as const, text: {ar: 'مستواه جيد.', en: 'Doing well.'}, reasons};
}

// ---- The report ------------------------------------------------------------------------------------------------------------------------

export function buildStudentReport(input: ReportInput): StudentReportCard {
  const {from, to} = input.period;
  const items = counted(input.cases, from, to);
  const behaviour = items.filter((c) => c.tone === 'good' || c.tone === 'bad' || c.tone === 'warn');
  const positive = items.filter((c) => c.tone === 'good').length;
  const negative = items.filter((c) => c.tone === 'bad').length;
  const warnings = items.filter((c) => c.tone === 'warn').length;

  const groups = new Map<string, LogRow & {last: string}>();
  for (const item of behaviour) {
    const group = groups.get(item.key) ?? {key: item.key, label: item.label, tone: item.tone, count: 0, days: [], last: ''};
    group.count += 1;
    group.days.push(dayText(item.day));
    if (item.day > group.last) group.last = item.day;
    groups.set(item.key, group);
  }
  const log: LogRow[] = [...groups.values()]
    .sort((a, b) => b.count - a.count || LOG_TONE_ORDER[a.tone] - LOG_TONE_ORDER[b.tone] || b.last.localeCompare(a.last) || a.label.ar.localeCompare(b.label.ar, 'ar'))
    .map(({last: _last, ...row}) => ({...row, days: row.days.sort((a, b) => a.day.localeCompare(b.day)).slice(0, REPORT_LIMITS.groupDays)}));

  const leaveRows = items.filter((c) => c.type === CASE.leave);
  const attendance = attendanceOf(input, from, to, leaveRows, items.filter((c) => c.type === CASE.morning));

  const noteItems = items.filter((c) => c.tone !== 'info' || c.type === CASE.note || c.type === CASE.incident);
  const notes: NoteRow[] = noteItems
    .sort(byDayThenTime)
    .slice(0, REPORT_LIMITS.noteRows)
    .map((c) => ({...dayText(c.day), time: c.time, tone: c.tone, label: c.label, text: noteText(c, input.audience)}));

  const attendancePct = pct(attendance.counts.present + attendance.counts.late, attendance.recorded);
  const behaviourTotal = positive + negative;
  const positivePct = pct(positive, behaviourTotal);
  const negativePct = positivePct === null ? null : 100 - positivePct;
  const records = behaviour.length;
  const last = behaviour.map((c) => c.day).sort().pop();
  const top = log[0] ? {label: log[0].label, tone: log[0].tone, count: log[0].count} : null;

  let previous: StudentReportCard['previous'] = null;
  if (input.previous) {
    const before = counted(input.cases, input.previous.from, input.previous.to);
    const beforeAttendance = attendanceOf(input, input.previous.from, input.previous.to, [], []);
    const beforePct = pct(beforeAttendance.counts.present + beforeAttendance.counts.late, beforeAttendance.recorded);
    previous = {
      label: input.previous.label, attendancePct: beforePct,
      positive: before.filter((c) => c.tone === 'good').length, negative: before.filter((c) => c.tone === 'bad').length,
      attendanceChange: attendancePct !== null && beforePct !== null ? attendancePct - beforePct : null,
    };
  }

  const issuedLocal = new Date(input.now.getTime() + 3 * 3_600_000).toISOString();
  const issuedDay = issuedLocal.slice(0, 10);
  return {
    version: 1,
    audience: input.audience,
    school: input.school,
    student: input.student,
    period: {...input.period, fromHijri: hijriShort(from), toHijri: hijriShort(to)},
    issued: {day: issuedDay, time: issuedLocal.slice(11, 16), hijri: hijriShort(issuedDay)},
    stats: {records, positive, negative, warnings, daysWithRecords: unique(behaviour.map((c) => c.day)).length, leaves: attendance.counts.leaves, notes: items.filter((c) => c.type === CASE.note).length},
    summary: summaryOf({positive, negative, warnings, late: attendance.counts.late, unexcused: attendance.counts.absent, recorded: attendance.recorded, attendancePct, records}),
    indicators: {positivePct, negativePct, attendancePct, lastRecord: last ? dayText(last) : null, mostFrequent: top},
    log,
    notes,
    attendance: {recorded: attendance.recorded, ...attendance.counts, groups: attendance.groups, detail: attendance.detail},
    previous,
    signatures: input.signatures,
  };
}

/** The day before `day`'s period start, for the "period before" of a custom range: the same length straight before it. */
export function previousRange(from: string, to: string): {from: string; to: string} {
  const length = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
  return {from: addDays(from, -length), to: addDays(from, -1)};
}
