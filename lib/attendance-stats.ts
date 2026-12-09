// Attendance and absence statistics for Student Affairs (docs/ATTENDANCE-REPORTS.md).
//
// Pure rules, tested in scripts/test-attendance-reports.mjs. The route (app/api/attendance-report) asks the database for counts and nothing
// else; the screen draws what this file computes. A day is a school day when somebody was recorded on it; "unmarked" is never counted.
//
//   recorded        present + late + absent
//   attendance rate (present + late) / recorded
//   absence rate    absent / recorded
//   late rate       late / recorded
//
// Rates are percentages with one decimal, and null (never 0) when nothing was recorded.
import {sortStudents} from './student-import.ts';

export type Counts = {present: number; late: number; absent: number};
export type DayRow = Counts & {date: string};
export type ClassRow = Counts & {grade: string; classroom: string; students: number};
export type StudentRow = Counts & {id: string; name: string; grade: string; classroom: string};
export type Text = {ar: string; en: string};

export const REPORT_LIMITS = {maxDays: 400, grades: 12, classes: 60, students: 50, name: 50, id: 64, studentRows: 3000, search: 40, searchResults: 20, bodyBytes: 4000} as const;
export const REPORT_PROBLEMS = {
  range: 'تاريخ البداية والنهاية غير صحيحين',
  span: 'الفترة أطول من المسموح (أكثر من 400 يوم)',
  mode: 'نوع التقرير غير صحيح',
  scope: 'اختيار الصفوف أو الفصول أو الطلاب غير صحيح',
  limit: 'عدد الطلاب كبير: اختر صفاً أو فصلاً أو طلاباً محددين',
  calendar: 'التقويم الدراسي غير صحيح',
  busy: 'تعذر تحميل التقرير',
} as const;
export type ReportProblem = keyof typeof REPORT_PROBLEMS;

// ---- Days ------------------------------------------------------------------------------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function isIsoDay(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
/** 0 = Sunday ... 6 = Saturday. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
/** How many days from `from` to `to`, both included. */
export const spanDays = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000) + 1;
export const WEEKDAY_NAME: Text[] = [
  {ar: 'الأحد', en: 'Sunday'}, {ar: 'الاثنين', en: 'Monday'}, {ar: 'الثلاثاء', en: 'Tuesday'}, {ar: 'الأربعاء', en: 'Wednesday'}, {ar: 'الخميس', en: 'Thursday'}, {ar: 'الجمعة', en: 'Friday'}, {ar: 'السبت', en: 'Saturday'},
];
export const MONTH_NAME: Text[] = [
  {ar: 'يناير', en: 'January'}, {ar: 'فبراير', en: 'February'}, {ar: 'مارس', en: 'March'}, {ar: 'أبريل', en: 'April'}, {ar: 'مايو', en: 'May'}, {ar: 'يونيو', en: 'June'},
  {ar: 'يوليو', en: 'July'}, {ar: 'أغسطس', en: 'August'}, {ar: 'سبتمبر', en: 'September'}, {ar: 'أكتوبر', en: 'October'}, {ar: 'نوفمبر', en: 'November'}, {ar: 'ديسمبر', en: 'December'},
];
const monthOf = (day: string) => Number(day.slice(5, 7)) - 1;
const dayNo = (day: string) => Number(day.slice(8, 10));
/** "7 ديسمبر" */
export const shortDay = (day: string): Text => ({ar: `${dayNo(day)} ${MONTH_NAME[monthOf(day)].ar}`, en: `${dayNo(day)} ${MONTH_NAME[monthOf(day)].en.slice(0, 3)}`});
/** "7 ديسمبر – 13 ديسمبر 2026" (the year once when both ends are in it). */
export function formatRange(from: string, to: string): Text {
  const year = (day: string) => day.slice(0, 4);
  const one = (day: string, withYear: boolean): Text => ({ar: `${dayNo(day)} ${MONTH_NAME[monthOf(day)].ar}${withYear ? ` ${year(day)}` : ''}`, en: `${dayNo(day)} ${MONTH_NAME[monthOf(day)].en}${withYear ? ` ${year(day)}` : ''}`});
  if (from === to) return one(from, true);
  const same = year(from) === year(to);
  const a = one(from, !same), b = one(to, true);
  return {ar: `${a.ar} – ${b.ar}`, en: `${a.en} – ${b.en}`};
}

// ---- The school calendar ---------------------------------------------------------------------------------------------------------------

export type Term = {from: string; to: string};
export type Calendar = {year: Term; terms: Term[]};
export type CalendarProblem = 'shape' | 'dates' | 'order' | 'outside' | 'long';

/**
 * The calendar used until the school saves its own: the school year from 1 August to 31 July of the year `today` is in, in three terms of about
 * four months. These dates are an ASSUMPTION, not the Ministry's calendar. The school corrects them in «التقويم الدراسي». Days with nobody recorded
 * (summer, holidays) never count, so a generous start costs nothing.
 */
export function defaultCalendar(today: string): Calendar {
  const month = monthOf(today) + 1;
  const start = Number(today.slice(0, 4)) - (month >= 8 ? 0 : 1);
  return {
    year: {from: `${start}-08-01`, to: `${start + 1}-07-31`},
    terms: [{from: `${start}-08-01`, to: `${start}-11-15`}, {from: `${start}-11-16`, to: `${start + 1}-03-01`}, {from: `${start + 1}-03-02`, to: `${start + 1}-07-31`}],
  };
}

/** A calendar a person typed: the year, and one to four terms inside it, in order and not overlapping. */
export function checkCalendar(input: unknown): {calendar: Calendar} | {problem: CalendarProblem} {
  const term = (value: unknown): Term | null => {
    if (!value || typeof value !== 'object') return null;
    const {from, to} = value as {from?: unknown; to?: unknown};
    return isIsoDay(from) && isIsoDay(to) ? {from, to} : null;
  };
  if (!input || typeof input !== 'object') return {problem: 'shape'};
  const raw = input as {year?: unknown; terms?: unknown};
  const year = term(raw.year);
  if (!year || !Array.isArray(raw.terms) || raw.terms.length < 1 || raw.terms.length > 4) return {problem: 'shape'};
  const terms: Term[] = [];
  for (const entry of raw.terms) {
    const parsed = term(entry);
    if (!parsed) return {problem: 'shape'};
    terms.push(parsed);
  }
  if (year.from > year.to || terms.some((t) => t.from > t.to)) return {problem: 'dates'};
  if (spanDays(year.from, year.to) > REPORT_LIMITS.maxDays) return {problem: 'long'};
  if (terms.some((t) => t.from < year.from || t.to > year.to)) return {problem: 'outside'};
  for (let index = 1; index < terms.length; index++) if (terms[index].from <= terms[index - 1].to) return {problem: 'order'};
  return {calendar: {year, terms}};
}

/** The saved calendar when it is good and the school year is not over; otherwise the default (and `stale` says the saved one is out of date). */
export function activeCalendar(saved: unknown, today: string): {calendar: Calendar; custom: boolean; stale: boolean} {
  let parsed: unknown = saved;
  if (typeof saved === 'string') { try { parsed = JSON.parse(saved); } catch { parsed = null; } }
  const checked = parsed ? checkCalendar(parsed) : null;
  if (checked && 'calendar' in checked) {
    if (checked.calendar.year.to >= today) return {calendar: checked.calendar, custom: true, stale: false};
    return {calendar: defaultCalendar(today), custom: false, stale: true};
  }
  return {calendar: defaultCalendar(today), custom: false, stale: false};
}

// ---- Periods ---------------------------------------------------------------------------------------------------------------------------

export type PeriodKind = 'week' | 'month' | 'term' | 'year' | 'custom';
export type Period = {kind: PeriodKind; from: string; to: string; label: Text};
export type PeriodOptions = {offset?: number; term?: number; from?: string; to?: string};

/**
 * One of the periods a report is asked for. A week starts on Sunday, a month is the calendar month, a term and the year come from the school
 * calendar. `offset` goes back (0 = this one, -1 = the one before). A period never reaches past today, and a period that has not begun is null.
 */
export function resolvePeriod(kind: PeriodKind, today: string, calendar: Calendar, options: PeriodOptions = {}): Period | null {
  const back = Math.min(0, Math.max(-120, Math.trunc(options.offset ?? 0)));
  const clamp = (from: string, to: string, label?: Text): Period | null => {
    const end = to > today ? today : to;
    return from > end ? null : {kind, from, to: end, label: label ?? formatRange(from, end)};
  };
  if (kind === 'week') {
    const start = addDays(today, -weekdayOf(today) + back * 7);
    return clamp(start, addDays(start, 6));
  }
  if (kind === 'month') {
    const total = Number(today.slice(0, 4)) * 12 + monthOf(today) + back;
    const y = Math.floor(total / 12), m = total % 12;
    const from = `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const to = new Date(Date.UTC(y, m + 1, 0, 12)).toISOString().slice(0, 10);
    return clamp(from, to, {ar: `${MONTH_NAME[m].ar} ${y}`, en: `${MONTH_NAME[m].en} ${y}`});
  }
  if (kind === 'term') {
    const index = Math.trunc(options.term ?? 1) - 1;
    const term = calendar.terms[index];
    if (!term) return null;
    return clamp(term.from, term.to, {ar: `الفصل الدراسي ${index + 1}`, en: `Term ${index + 1}`});
  }
  if (kind === 'year') return clamp(calendar.year.from, calendar.year.to, {ar: 'العام الدراسي', en: 'School year'});
  const {from, to} = options;
  if (!isIsoDay(from) || !isIsoDay(to) || from > to || spanDays(from, to) > REPORT_LIMITS.maxDays) return null;
  return clamp(from, to);
}

/** The options of the period before this one, for "this against the one before"; null when there is none to compare with. */
export function previousOptions(kind: PeriodKind, options: PeriodOptions = {}): PeriodOptions | null {
  if (kind === 'week' || kind === 'month') return {offset: Math.trunc(options.offset ?? 0) - 1};
  if (kind === 'term') return (options.term ?? 1) > 1 ? {term: (options.term ?? 1) - 1} : null;
  return null;
}

/** The 1-based number of the term `today` is in; before the first term it is 1, between terms the one that ended last, after the last the last. */
export function currentTerm(calendar: Calendar, today: string): number {
  let found = 1;
  calendar.terms.forEach((term, index) => { if (term.from <= today) found = index + 1; });
  return found;
}

// ---- Totals and rates ------------------------------------------------------------------------------------------------------------------

export type Totals = Counts & {recorded: number; attendanceRate: number | null; absenceRate: number | null; lateRate: number | null};
export const percent = (part: number, whole: number): number | null => (whole > 0 ? Math.round((1000 * part) / whole) / 10 : null);
export const sumCounts = (rows: readonly Counts[]): Counts => rows.reduce((total, row) => ({present: total.present + row.present, late: total.late + row.late, absent: total.absent + row.absent}), {present: 0, late: 0, absent: 0});
export function totalsOf(counts: Counts): Totals {
  const recorded = counts.present + counts.late + counts.absent;
  return {...counts, recorded, attendanceRate: percent(counts.present + counts.late, recorded), absenceRate: percent(counts.absent, recorded), lateRate: percent(counts.late, recorded)};
}

// ---- Trend: days, weeks or months ------------------------------------------------------------------------------------------------------

export type BucketUnit = 'day' | 'week' | 'month';
export type Bucket = Counts & {key: string; from: string; to: string; unit: BucketUnit; label: Text};
/** A short period is drawn day by day, a term week by week, a year month by month. */
export function bucketUnit(from: string, to: string): BucketUnit {
  const days = spanDays(from, to);
  return days <= 31 ? 'day' : days <= 140 ? 'week' : 'month';
}
export function bucketDays(days: readonly DayRow[], from: string, to: string): Bucket[] {
  const unit = bucketUnit(from, to);
  const buckets = new Map<string, Bucket>();
  for (const row of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (row.date < from || row.date > to || row.present + row.late + row.absent === 0) continue;
    const start = unit === 'day' ? row.date : unit === 'week' ? addDays(row.date, -weekdayOf(row.date)) : `${row.date.slice(0, 7)}-01`;
    let bucket = buckets.get(start);
    if (!bucket) {
      const label: Text = unit === 'month' ? {ar: MONTH_NAME[monthOf(start)].ar, en: MONTH_NAME[monthOf(start)].en.slice(0, 3)} : shortDay(start);
      bucket = {key: start, from: start, to: row.date, unit, label, present: 0, late: 0, absent: 0};
      buckets.set(start, bucket);
    }
    bucket.present += row.present; bucket.late += row.late; bucket.absent += row.absent;
    bucket.to = row.date;
  }
  return [...buckets.values()];
}

export type WeekdayRow = Counts & {weekday: number; days: number; name: Text};
/** Sunday to Saturday, only the weekdays somebody was recorded on, with how many school days each had. */
export function weekdayProfile(days: readonly DayRow[]): WeekdayRow[] {
  const rows = new Map<number, WeekdayRow>();
  for (const row of days) {
    if (row.present + row.late + row.absent === 0) continue;
    const weekday = weekdayOf(row.date);
    const entry = rows.get(weekday) ?? {weekday, days: 0, name: WEEKDAY_NAME[weekday], present: 0, late: 0, absent: 0};
    entry.days += 1; entry.present += row.present; entry.late += row.late; entry.absent += row.absent;
    rows.set(weekday, entry);
  }
  return [...rows.values()].sort((a, b) => a.weekday - b.weekday);
}

// ---- Classes and grades ----------------------------------------------------------------------------------------------------------------

export const classKey = (grade: string, classroom: string) => `${grade}|${classroom}`;
export const sortClasses = <T extends {grade: string; classroom: string}>(rows: readonly T[]): T[] => sortStudents(rows.map((row) => ({name: '', grade: row.grade, classroom: row.classroom, row}))).map((wrapped) => wrapped.row);
export type GradeRow = Counts & {grade: string; classes: number; students: number};
export function gradeRows(classes: readonly ClassRow[]): GradeRow[] {
  const grades = new Map<string, GradeRow>();
  for (const row of classes) {
    const entry = grades.get(row.grade) ?? {grade: row.grade, classes: 0, students: 0, present: 0, late: 0, absent: 0};
    entry.classes += 1; entry.students += row.students; entry.present += row.present; entry.late += row.late; entry.absent += row.absent;
    grades.set(row.grade, entry);
  }
  return sortStudents([...grades.values()].map((row) => ({name: '', grade: row.grade, classroom: '', row}))).map((wrapped) => wrapped.row);
}
export type RankBy = 'absenceRate' | 'attendanceRate' | 'lateRate' | 'absent' | 'late';
/** Classes (or grades) from the worst to the best by the chosen measure; a class nobody was recorded in comes last. */
export function rankBy<T extends Counts>(rows: readonly T[], by: RankBy = 'absenceRate'): Array<T & {totals: Totals}> {
  const value = (totals: Totals) => (by === 'absent' ? totals.absent : by === 'late' ? totals.late : by === 'attendanceRate' ? totals.attendanceRate : by === 'lateRate' ? totals.lateRate : totals.absenceRate);
  return rows.map((row) => ({...row, totals: totalsOf(row)})).sort((a, b) => {
    const x = value(a.totals), y = value(b.totals);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return by === 'attendanceRate' ? x - y : y - x;
  });
}

// ---- Students: how many have how many absences (no names) --------------------------------------------------------------------------------

export const ABSENCE_BANDS = [
  {id: '0', min: 0, max: 0, label: {ar: 'بلا غياب', en: 'None'}},
  {id: '1-2', min: 1, max: 2, label: {ar: '1–2 يوم', en: '1–2 days'}},
  {id: '3-5', min: 3, max: 5, label: {ar: '3–5 أيام', en: '3–5 days'}},
  {id: '6-9', min: 6, max: 9, label: {ar: '6–9 أيام', en: '6–9 days'}},
  {id: '10+', min: 10, max: Infinity, label: {ar: '10 أيام فأكثر', en: '10 days or more'}},
] as const;
export type Band = {id: string; label: Text; count: number};
/** From one number per student (how many days that student was absent) to how many students are in each band. */
export function absenceDistribution(perStudent: readonly number[]): Band[] {
  return ABSENCE_BANDS.map((band) => ({id: band.id, label: band.label, count: perStudent.filter((n) => n >= band.min && n <= band.max).length}));
}

// ---- Reading the numbers back to the person -----------------------------------------------------------------------------------------------

export type Insight = {id: string; tone: 'good' | 'warn' | 'info'; text: Text};
/** Keeps a number and its % sign together when it sits inside Arabic text (otherwise the sign can land on the wrong side). */
export const ltr = (text: string | number) => `\u2066${text}\u2069`;
const fmt = (value: number | null) => (value === null ? '—' : ltr(`${value}%`));
export function insights(input: {totals: Totals; classes: readonly ClassRow[]; weekdays: readonly WeekdayRow[]; buckets: readonly Bucket[]; bands: readonly Band[]}): Insight[] {
  const {totals} = input;
  if (!totals.recorded) return [];
  const list: Insight[] = [];
  const rate = totals.attendanceRate ?? 0;
  list.push(rate >= 95
    ? {id: 'rate', tone: 'good', text: {ar: `نسبة الحضور ${fmt(totals.attendanceRate)} في هذه الفترة، وهي مرتفعة.`, en: `Attendance was ${fmt(totals.attendanceRate)} in this period, which is high.`}}
    : rate < 90
      ? {id: 'rate', tone: 'warn', text: {ar: `نسبة الحضور ${fmt(totals.attendanceRate)} فقط في هذه الفترة، وتحتاج إلى متابعة.`, en: `Attendance was only ${fmt(totals.attendanceRate)} in this period and needs follow-up.`}}
      : {id: 'rate', tone: 'info', text: {ar: `نسبة الحضور ${fmt(totals.attendanceRate)} في هذه الفترة.`, en: `Attendance was ${fmt(totals.attendanceRate)} in this period.`}});
  const ranked = rankBy(input.classes.filter((row) => row.present + row.late + row.absent >= 20), 'absenceRate');
  if (ranked.length >= 2) {
    const worst = ranked[0], best = ranked[ranked.length - 1];
    if ((worst.totals.absenceRate ?? 0) - (best.totals.absenceRate ?? 0) >= 1) {
      list.push({id: 'class', tone: 'warn', text: {
        ar: `أعلى نسبة غياب في ${worst.grade} / ${worst.classroom} (${fmt(worst.totals.absenceRate)})، وأقلها في ${best.grade} / ${best.classroom} (${fmt(best.totals.absenceRate)}).`,
        en: `Highest absence in ${worst.grade} / ${worst.classroom} (${fmt(worst.totals.absenceRate)}), lowest in ${best.grade} / ${best.classroom} (${fmt(best.totals.absenceRate)}).`,
      }});
    }
  }
  const byDay = input.weekdays.map((row) => ({row, rate: totalsOf(row).absenceRate ?? 0})).sort((a, b) => b.rate - a.rate);
  if (byDay.length >= 2 && byDay[0].rate - byDay[byDay.length - 1].rate >= 1) {
    list.push({id: 'weekday', tone: 'info', text: {ar: `أكثر الأيام غياباً: ${byDay[0].row.name.ar} (${fmt(byDay[0].rate)}).`, en: `The day with most absence: ${byDay[0].row.name.en} (${fmt(byDay[0].rate)}).`}});
  }
  const heavy = input.bands.filter((band) => band.id === '6-9' || band.id === '10+').reduce((sum, band) => sum + band.count, 0);
  if (heavy > 0) {
    list.push({id: 'heavy', tone: 'warn', text: {ar: `${heavy} ${heavy === 1 ? 'طالب' : heavy <= 10 ? 'طلاب' : 'طالباً'} غابوا 6 أيام أو أكثر في هذه الفترة.`, en: `${heavy} student${heavy === 1 ? '' : 's'} missed 6 days or more in this period.`}});
  }
  if (input.buckets.length >= 4) {
    const half = Math.floor(input.buckets.length / 2);
    const first = totalsOf(sumCounts(input.buckets.slice(0, half))).absenceRate, second = totalsOf(sumCounts(input.buckets.slice(input.buckets.length - half))).absenceRate;
    if (first !== null && second !== null && Math.abs(second - first) >= 1) {
      list.push(second < first
        ? {id: 'trend', tone: 'good', text: {ar: `الغياب في تحسن: من ${fmt(first)} في النصف الأول إلى ${fmt(second)} في النصف الأخير.`, en: `Absence is improving: ${fmt(first)} in the first half, ${fmt(second)} in the last.`}}
        : {id: 'trend', tone: 'warn', text: {ar: `الغياب في ازدياد: من ${fmt(first)} في النصف الأول إلى ${fmt(second)} في النصف الأخير.`, en: `Absence is rising: ${fmt(first)} in the first half, ${fmt(second)} in the last.`}});
    }
  }
  return list;
}

// ---- Comparisons -----------------------------------------------------------------------------------------------------------------------

export type Delta = {before: Totals; after: Totals; attendancePoints: number | null; absencePoints: number | null; latePoints: number | null; absentDays: number; direction: 'better' | 'worse' | 'same' | 'unknown'};
const points = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round((b - a) * 10) / 10);
/** `before` against `after` (a month against the next, a class against another, a student against himself). Fewer absences is better. */
export function compareTotals(before: Counts, after: Counts): Delta {
  const x = totalsOf(before), y = totalsOf(after);
  const absencePoints = points(x.absenceRate, y.absenceRate);
  return {
    before: x, after: y, attendancePoints: points(x.attendanceRate, y.attendanceRate), absencePoints, latePoints: points(x.lateRate, y.lateRate), absentDays: y.absent - x.absent,
    direction: absencePoints === null ? 'unknown' : absencePoints <= -0.1 ? 'better' : absencePoints >= 0.1 ? 'worse' : 'same',
  };
}
export const DIRECTION_TEXT: Record<Delta['direction'], Text> = {
  better: {ar: 'تحسّن', en: 'Better'}, worse: {ar: 'تراجع', en: 'Worse'}, same: {ar: 'مستقر', en: 'Steady'}, unknown: {ar: 'لا توجد بيانات للمقارنة', en: 'Nothing to compare'},
};

/** Classes that were recorded in both periods, with how each changed: the one that got worse first, then the ones that got better. */
export type ClassDelta = {grade: string; classroom: string; delta: Delta};
export function compareClasses(before: readonly ClassRow[], after: readonly ClassRow[]): ClassDelta[] {
  const earlier = new Map(before.map((row) => [classKey(row.grade, row.classroom), row]));
  const rows: ClassDelta[] = [];
  for (const row of after) {
    const other = earlier.get(classKey(row.grade, row.classroom));
    if (other) rows.push({grade: row.grade, classroom: row.classroom, delta: compareTotals(other, row)});
  }
  const order = sortClasses(rows);
  return order.sort((a, b) => (b.delta.absencePoints ?? -Infinity) - (a.delta.absencePoints ?? -Infinity));
}

// ---- What the screen asks the route for -------------------------------------------------------------------------------------------------

export type ReportMode = 'detail' | 'brief';
export type ReportQuery = {from: string; to: string; mode: ReportMode; grades: string[]; classes: Array<{grade: string; classroom: string}>; students: string[]};
const list = (value: string | null) => (value ? value.split(',').map((part) => part.trim()).filter(Boolean) : []);
/**
 * The report asked for in a request's query string: `from`, `to`, `mode` (detail or brief) and at most one kind of selection: `students` (ids),
 * else `classes` (grade|classroom pairs), else `grades`. A brief report never takes students: it has no names, and picking one student out of it
 * would be a report about that student.
 */
export function parseReportQuery(params: URLSearchParams, today: string): {query: ReportQuery} | {problem: ReportProblem} {
  const from = params.get('from'), to = params.get('to');
  if (!isIsoDay(from) || !isIsoDay(to)) return {problem: 'range'};
  const end = to > today ? today : to;
  if (from > end) return {problem: 'range'};
  if (spanDays(from, end) > REPORT_LIMITS.maxDays) return {problem: 'span'};
  const mode = params.get('mode') ?? 'detail';
  if (mode !== 'detail' && mode !== 'brief') return {problem: 'mode'};
  const grades = [...new Set(list(params.get('grades')))];
  const classes = [...new Set(list(params.get('classes')))].map((pair) => pair.split('|'));
  const students = [...new Set(list(params.get('students')))];
  if (grades.length > REPORT_LIMITS.grades || classes.length > REPORT_LIMITS.classes || students.length > REPORT_LIMITS.students) return {problem: 'scope'};
  if (grades.some((grade) => grade.length > REPORT_LIMITS.name)) return {problem: 'scope'};
  if (classes.some((pair) => pair.length !== 2 || !pair[0] || !pair[1] || pair[0].length > REPORT_LIMITS.name || pair[1].length > REPORT_LIMITS.name)) return {problem: 'scope'};
  if (students.some((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id))) return {problem: 'scope'};
  if (mode === 'brief' && students.length) return {problem: 'scope'};
  return {query: {from, to: end, mode, grades, classes: classes.map(([grade, classroom]) => ({grade, classroom})), students}};
}

/** The WHERE part for the chosen selection (table alias `a`): nothing chosen means the whole school. All values are bound, never written into the SQL. */
export function scopeSql(query: Pick<ReportQuery, 'grades' | 'classes' | 'students'>): {sql: string; params: string[]} {
  if (query.students.length) return {sql: ` AND a.student_id IN (${query.students.map(() => '?').join(',')})`, params: [...query.students]};
  if (query.classes.length) return {sql: ` AND (${query.classes.map(() => '(a.grade = ? AND a.classroom = ?)').join(' OR ')})`, params: query.classes.flatMap((row) => [row.grade, row.classroom])};
  if (query.grades.length) return {sql: ` AND a.grade IN (${query.grades.map(() => '?').join(',')})`, params: [...query.grades]};
  return {sql: '', params: []};
}

// ---- What the route sends back ----------------------------------------------------------------------------------------------------------

export type ReportData = {
  range: {from: string; to: string};
  mode: ReportMode;
  days: DayRow[];
  classes: ClassRow[];
  /** How many students are in each band of absence days. Counts only, so a brief report can have it. */
  bands: Band[];
  /** Detail reports only. A brief report never has this key. */
  students?: StudentRow[];
  truncated?: boolean;
};

/** A brief report with every student taken out, however it was built. The route runs this last, so no path can leak a name. */
export function briefOnly(report: ReportData): ReportData {
  const copy: ReportData = {...report, mode: 'brief'};
  delete copy.students;
  delete copy.truncated;
  return copy;
}

/** Everything a screen draws from one report, worked out in one place. */
export function summarizeReport(report: ReportData) {
  const totals = totalsOf(sumCounts(report.days));
  const buckets = bucketDays(report.days, report.range.from, report.range.to);
  const weekdays = weekdayProfile(report.days);
  const classes = sortClasses(report.classes);
  const studentsRecorded = report.bands.reduce((sum, band) => sum + band.count, 0);
  const studentsWithAbsence = studentsRecorded - (report.bands.find((band) => band.id === '0')?.count ?? 0);
  return {
    totals, buckets, weekdays, classes, grades: gradeRows(report.classes), studentsRecorded, studentsWithAbsence,
    schoolDays: report.days.filter((day) => day.present + day.late + day.absent > 0).length,
    notes: insights({totals, classes: report.classes, weekdays, buckets, bands: report.bands}),
  };
}

export type StudentSort = 'absent' | 'late' | 'rate' | 'name';
export function sortStudentRows(rows: readonly StudentRow[], by: StudentSort = 'absent'): StudentRow[] {
  const rate = (row: StudentRow) => totalsOf(row).absenceRate ?? -1;
  const copy = [...rows];
  if (by === 'name') return sortStudents(copy);
  return copy.sort((a, b) => (by === 'late' ? b.late - a.late : by === 'rate' ? rate(b) - rate(a) : b.absent - a.absent) || b.absent - a.absent || a.name.localeCompare(b.name, 'ar'));
}

/** Two sheets for a detail report: the classes, and the students. Rows of text, ready for writeXlsx. */
export function reportSheets(report: ReportData, language: 'ar' | 'en'): Array<{name: string; rows: string[][]}> {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const number = (value: number | null) => (value === null ? '' : String(value));
  const classRows = rankBy(sortClasses(report.classes), 'absenceRate');
  const sheets = [{
    name: t('الفصول', 'Classes'),
    rows: [
      [t('الصف', 'Grade'), t('الفصل', 'Class'), t('الطلاب', 'Students'), t('حاضر', 'Present'), t('متأخر', 'Late'), t('غائب', 'Absent'), t('نسبة الحضور %', 'Attendance %'), t('نسبة الغياب %', 'Absence %')],
      ...classRows.map((row) => [row.grade, row.classroom, String(row.students), String(row.present), String(row.late), String(row.absent), number(row.totals.attendanceRate), number(row.totals.absenceRate)]),
    ],
  }];
  if (report.mode === 'detail' && report.students) {
    sheets.push({
      name: t('الطلاب', 'Students'),
      rows: [
        [t('الاسم', 'Name'), t('الصف', 'Grade'), t('الفصل', 'Class'), t('حاضر', 'Present'), t('متأخر', 'Late'), t('غائب', 'Absent'), t('نسبة الحضور %', 'Attendance %'), t('نسبة الغياب %', 'Absence %')],
        ...sortStudentRows(report.students, 'absent').map((row) => { const totals = totalsOf(row); return [row.name, row.grade, row.classroom, String(row.present), String(row.late), String(row.absent), number(totals.attendanceRate), number(totals.absenceRate)]; }),
      ],
    });
  }
  return sheets;
}
export const reportFileName = (range: {from: string; to: string}, mode: ReportMode) => `attendance-${mode === 'brief' ? 'summary' : 'detail'}-${range.from}_${range.to}.xlsx`;
