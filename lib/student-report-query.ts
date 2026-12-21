// Which period a student report is asked for (docs/STUDENT-REPORT.md): the same periods as the attendance reports (a week, a month, a term, the school
// year, or two dates), taken from the school's own calendar, and the period before to compare with. Pure, so scripts can load it on its own.
import {activeCalendar, currentTerm, formatRange, previousOptions, resolvePeriod, REPORT_LIMITS as RANGE_LIMITS} from './attendance-stats.ts';
import type {Calendar, Period, PeriodKind, PeriodOptions} from './attendance-stats.ts';
import {previousRange} from './student-report-card.ts';
import type {Text} from './student-report-card.ts';

export const CARD_KINDS: readonly PeriodKind[] = ['week', 'month', 'term', 'year', 'custom'];
export const CARD_LIMITS = {
  /** Students in one class print. */
  classStudents: 80,
  /** Rows of one table read for a student (attendance days, records). */
  rows: 2000,
} as const;
export const CARD_PROBLEMS = {
  period: 'الفترة غير صحيحة',
  not_found: 'الطالب غير موجود',
  class: 'اختر الصف والفصل',
  many: 'عدد طلاب الفصل أكبر من المسموح للطباعة دفعة واحدة',
  busy: 'تعذر تحميل التقرير',
} as const;
export type CardProblem = keyof typeof CARD_PROBLEMS;

const whole = (value: string | null, low: number, high: number): number | undefined => {
  if (value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isInteger(n) && n >= low && n <= high ? n : NaN;
};

/**
 * `?kind=week|month|term|year|custom` (default the school year), with `offset` (0, -1, … for a week or a month), `term` (1 to 4, default the current one)
 * or `from` and `to` for custom. The period never reaches past today; a period that has not begun is a problem, not an empty report.
 */
export function parseCardPeriod(params: URLSearchParams, today: string, savedCalendar: unknown):
  {period: Period; previous: {from: string; to: string; label: Text} | null; calendar: Calendar; custom: boolean} | {problem: 'period'} {
  const {calendar, custom} = activeCalendar(savedCalendar, today);
  const kind = (params.get('kind') || 'year') as PeriodKind;
  if (!CARD_KINDS.includes(kind)) return {problem: 'period'};
  const offset = whole(params.get('offset'), -RANGE_LIMITS.maxDays, 0);
  const term = whole(params.get('term'), 1, calendar.terms.length);
  if (Number.isNaN(offset) || Number.isNaN(term)) return {problem: 'period'};
  const options: PeriodOptions = {offset: offset ?? 0, term: term ?? currentTerm(calendar, today), from: params.get('from') ?? undefined, to: params.get('to') ?? undefined};
  const period = resolvePeriod(kind, today, calendar, options);
  if (!period) return {problem: 'period'};
  let previous: {from: string; to: string; label: Text} | null = null;
  const before = previousOptions(kind, options);
  if (before) {
    const found = resolvePeriod(kind, today, calendar, before);
    if (found) previous = {from: found.from, to: found.to, label: found.label};
  } else if (kind === 'custom') {
    const range = previousRange(period.from, period.to);
    previous = {...range, label: formatRange(range.from, range.to)};
  }
  return {period, previous, calendar, custom};
}
