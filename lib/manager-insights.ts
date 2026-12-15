// What the school manager reads beside the plain counts (docs/MANAGER-INSIGHTS.md): each month against the month before it, and what Student Affairs
// did in the period as «done out of total» with a percentage and the change from the period before. Pure functions with no imports, so the test can
// load this file on its own; the queries that feed them are in manager-insights-queries.ts.

export type MonthRow = {
  month: string;
  cases: number;
  /** Attendance records of the month (present + late + absent). */
  attendance: number;
  present: number;
  late: number;
  absent: number;
  /** Share of records where the student came (present or late), a whole percent; null when nothing was recorded. */
  attendanceRate: number | null;
  absenceRate: number | null;
  lateRate: number | null;
  /** Percent change of the cases against the month before; null when the month before had none (a percent of zero means nothing). */
  casesChange: number | null;
  /** Rates are already percentages, so their change is in percentage points. */
  attendancePoints: number | null;
  absencePoints: number | null;
  /** The month still running: its cases are compared with the same days of the month before, so a half month never looks like a drop. */
  inProgress: boolean;
  /** Days of the month that have passed (only for the month in progress). */
  daysIn: number | null;
};

export type TaskKey =
  | 'cases' | 'followups' | 'parentNotices' | 'rounds' | 'absenceFollowups' | 'tasks' | 'activities' | 'consents' | 'papers'
  | 'leave' | 'absenceNotices' | 'complaints' | 'familyNotes';

export type TaskCount = {key: TaskKey; total: number; done: number | null};

export type TaskRow = {
  key: TaskKey;
  total: number;
  /** How many of them were dealt with; null for a task that has no «done» (the cases recorded). */
  done: number | null;
  rate: number | null;
  previousTotal: number;
  previousRate: number | null;
  /** Percent change of the volume against the period before; null when that period had none. */
  change: number | null;
  /** Change of the rate in percentage points; null when either period has no rate. */
  ratePoints: number | null;
};

export const TASK_ORDER: TaskKey[] = [
  'cases', 'followups', 'parentNotices', 'rounds', 'absenceFollowups', 'tasks', 'activities', 'consents', 'papers',
  'leave', 'absenceNotices', 'complaints', 'familyNotes',
];

/** The words for each task, and what «done» means for it. */
export const TASK_LABELS: Record<TaskKey, {ar: string; en: string; doneAr: string; doneEn: string}> = {
  cases: {ar: 'الحالات المسجلة', en: 'Cases recorded', doneAr: '', doneEn: ''},
  followups: {ar: 'متابعة الحالات', en: 'Case follow-ups', doneAr: 'أُغلقت', doneEn: 'closed'},
  parentNotices: {ar: 'إشعار أولياء الأمور بالحالات', en: 'Parents notified of cases', doneAr: 'أُشعر وليّ الأمر', doneEn: 'parent notified'},
  rounds: {ar: 'حصر الحضور', en: 'Attendance rounds', doneAr: 'اكتمل', doneEn: 'completed'},
  absenceFollowups: {ar: 'متابعة الغياب المتكرر', en: 'Repeated-absence follow-ups', doneAr: 'أُغلقت', doneEn: 'closed'},
  tasks: {ar: 'مهام المتابعة', en: 'Follow-up tasks', doneAr: 'أُنجزت', doneEn: 'done'},
  activities: {ar: 'الرحلات والأنشطة', en: 'Trips and activities', doneAr: 'نُفذت', doneEn: 'carried out'},
  consents: {ar: 'موافقات أولياء الأمور على الرحلات', en: 'Parent consents for trips', doneAr: 'أجاب وليّ الأمر', doneEn: 'answered'},
  papers: {ar: 'أوراق عدم التفاعل', en: 'Non-participation papers', doneAr: 'أُعيدت', doneEn: 'returned'},
  leave: {ar: 'طلبات الاستئذان', en: 'Leave requests', doneAr: 'أُجيب عنها', doneEn: 'answered'},
  absenceNotices: {ar: 'إبلاغات الغياب من الأولياء', en: 'Absence notices from parents', doneAr: 'اطُّلع عليها', doneEn: 'read'},
  complaints: {ar: 'شكاوى أولياء الأمور', en: 'Parents’ complaints', doneAr: 'رُدّ عليها أو أُغلقت', doneEn: 'answered or closed'},
  familyNotes: {ar: 'ملاحظات الأسر', en: 'Family notes', doneAr: 'اطُّلع عليها', doneEn: 'read'},
};

const isMonth = (value: string) => /^\d{4}-\d{2}$/.test(value);

/** `count` months in order, the last one being the month of `day` («2026-12-15» → «2026-12»). */
export function monthsEnding(day: string, count: number): string[] {
  const match = /^(\d{4})-(\d{2})/.exec(day);
  if (!match || count < 1) return [];
  let year = Number(match[1]);
  let month = Number(match[2]);
  const found: string[] = [];
  for (let step = 0; step < Math.min(count, 24); step += 1) {
    found.unshift(`${year}-${String(month).padStart(2, '0')}`);
    month -= 1;
    if (month < 1) { month = 12; year -= 1; }
  }
  return found;
}

/** The change from `previous` to `current` as a whole percent; null when there is nothing before to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}

/** A share as a whole percent; null when there is no whole to take it of. */
export function percentOf(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null;
  return Math.round((part / whole) * 100);
}

const points = (current: number | null, previous: number | null) => (current === null || previous === null ? null : current - previous);

type MonthCounts = {present: number; late: number; absent: number};

/**
 * The months, oldest first, each against the month before it. `months` has one more month at the front than is shown: it is only the base the
 * first shown month is compared with. `previousToDate` is the number of cases the month before the running month had by the same day of its own.
 */
export function buildMonthly(
  months: string[],
  cases: Record<string, number>,
  attendance: Record<string, MonthCounts>,
  today: string,
  previousToDate: number | null,
): MonthRow[] {
  const valid = months.filter(isMonth);
  const currentMonth = today.slice(0, 7);
  const dayOfMonth = Number(today.slice(8, 10)) || null;
  const rows = valid.map((month) => {
    const counts = attendance[month] ?? {present: 0, late: 0, absent: 0};
    const total = counts.present + counts.late + counts.absent;
    return {
      month,
      cases: cases[month] ?? 0,
      attendance: total,
      present: counts.present,
      late: counts.late,
      absent: counts.absent,
      attendanceRate: percentOf(counts.present + counts.late, total),
      absenceRate: percentOf(counts.absent, total),
      lateRate: percentOf(counts.late, total),
    };
  });
  return rows.slice(1).map((row, index) => {
    const before = rows[index];
    const inProgress = row.month === currentMonth;
    // A running month is compared with the same days of the month before it, when the server could count them.
    const base = inProgress && previousToDate !== null ? previousToDate : before.cases;
    return {
      ...row,
      casesChange: percentChange(row.cases, base),
      attendancePoints: points(row.attendanceRate, before.attendanceRate),
      absencePoints: points(row.absenceRate, before.absenceRate),
      inProgress,
      daysIn: inProgress ? dayOfMonth : null,
    };
  });
}

const dayNumber = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / 86400000;
const dayText = (number: number) => new Date(number * 86400000).toISOString().slice(0, 10);

/** The period of the same length that ends the day before `from`. */
export function previousPeriod(from: string, to: string): {from: string; to: string} {
  const length = dayNumber(to) - dayNumber(from) + 1;
  const end = dayNumber(from) - 1;
  return {from: dayText(end - length + 1), to: dayText(end)};
}

/** One task's figures for the period and for the one before it. */
export function taskRow(now: TaskCount, before: TaskCount | null): TaskRow {
  const rate = now.done === null ? null : percentOf(now.done, now.total);
  const previousRate = before === null || before.done === null ? null : percentOf(before.done, before.total);
  return {
    key: now.key,
    total: now.total,
    done: now.done,
    rate,
    previousTotal: before?.total ?? 0,
    previousRate,
    change: before === null ? null : percentChange(now.total, before.total),
    ratePoints: points(rate, previousRate),
  };
}

/** The tasks in the order the screen shows them; a task the school could not be asked about (a missing table) is left out. */
export function buildTasks(now: TaskCount[], before: TaskCount[]): TaskRow[] {
  const byKey = new Map(before.map((item) => [item.key, item]));
  const have = new Map(now.map((item) => [item.key, item]));
  return TASK_ORDER.filter((key) => have.has(key)).map((key) => taskRow(have.get(key)!, byKey.get(key) ?? null));
}

/** «▲ 12%» / «▼ 5%» / «—» for a change; the arrow carries the direction so a colour is never the only sign. */
export function changeText(change: number | null, unit = '%'): string {
  if (change === null) return '—';
  if (change === 0) return `= 0${unit}`;
  return `${change > 0 ? '▲' : '▼'} ${Math.abs(change)}${unit}`;
}

/** The extra rows of the manager's CSV: the months against the month before, then the tasks. Empty cells are left for what could not be worked out. */
export function insightsCsvRows(monthly: MonthRow[], tasks: TaskRow[], en: boolean): Array<Array<string | number>> {
  const cell = (value: number | null) => (value === null ? '' : value);
  const rows: Array<Array<string | number>> = [];
  if (monthly.length) {
    rows.push([]);
    rows.push(en
      ? ['Month', 'Cases', 'Cases change %', 'Attendance rate %', 'Attendance change (points)', 'Absence rate %', 'Absence change (points)']
      : ['الشهر', 'الحالات', 'تغير الحالات %', 'نسبة الحضور %', 'تغير الحضور (نقاط)', 'نسبة الغياب %', 'تغير الغياب (نقاط)']);
    for (const row of monthly) rows.push([row.month, row.cases, cell(row.casesChange), cell(row.attendanceRate), cell(row.attendancePoints), cell(row.absenceRate), cell(row.absencePoints)]);
  }
  if (tasks.length) {
    rows.push([]);
    rows.push(en
      ? ['Student Affairs task', 'Total', 'Done', 'Rate %', 'Total before', 'Volume change %']
      : ['مهمة وكيل الشؤون', 'الإجمالي', 'المنجز', 'النسبة %', 'الإجمالي قبلها', 'تغير العدد %']);
    for (const task of tasks) rows.push([en ? TASK_LABELS[task.key].en : TASK_LABELS[task.key].ar, task.total, cell(task.done), cell(task.rate), task.previousTotal, cell(task.change)]);
  }
  return rows;
}
