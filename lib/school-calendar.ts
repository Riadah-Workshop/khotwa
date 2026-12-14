// The school calendar: which days are school days and which hours a school takes leave requests. Pure rules, no database and no imports,
// so scripts, the server and the apps' tests can load this file on its own. docs/LEAVE-REQUESTS.md says how the screens use it.
//
//   * Friday and Saturday are the weekend.
//   * A holiday is a range of days (National Day, Eid, the school breaks). The platform administrator keeps the list (khotwa_holidays).
//   * A school's day runs from `start` to `end` in Riyadh time (8:00 to 12:30 unless the school sets its own).
//
// A parent's leave request (Istithan) is taken only on a school day, only inside those hours, and only for a school day.

/** Friday (5) and Saturday (6), as Date#getUTCDay numbers. */
export const WEEKEND_DAYS: readonly number[] = [5, 6];

export type SchoolHours = {start: string; end: string};
/** What a school has until it chooses its own: 8:00 to 12:30. */
export const DEFAULT_SCHOOL_HOURS: SchoolHours = {start: '08:00', end: '12:30'};
export const HOURS_KEYS = {start: 'schoolHoursStart', end: 'schoolHoursEnd'} as const;

export type Holiday = {id?: string; name: string; nameEn?: string; start: string; end: string};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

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

/** The day and the minute of the day (0 to 1439) in Riyadh at a moment. Riyadh has no daylight saving: it is always UTC+3. */
export function saudiNow(moment: Date): {day: string; minutes: number} {
  const local = new Date(moment.getTime() + 3 * 3_600_000);
  return {day: local.toISOString().slice(0, 10), minutes: local.getUTCHours() * 60 + local.getUTCMinutes()};
}

export const isClock = (value: unknown): value is string => typeof value === 'string' && CLOCK.test(value);
/** «08:30» as minutes after midnight (510). */
export function minutesOf(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

/** Why a pair of times cannot be a school day: not times, or the end is not after the start. */
export function hoursProblem(start: unknown, end: unknown): 'format' | 'order' | null {
  if (!isClock(start) || !isClock(end)) return 'format';
  return minutesOf(end) > minutesOf(start) ? null : 'order';
}
/** The hours a school has: its own when both are valid, otherwise the default (a school that never chose, or a row that is not usable). */
export function cleanHours(start: unknown, end: unknown): SchoolHours {
  return hoursProblem(start, end) === null ? {start: start as string, end: end as string} : {...DEFAULT_SCHOOL_HOURS};
}

/** Why a holiday's first and last day are not usable: not real dates, or the last day is before the first. */
export function holidayRangeProblem(start: unknown, end: unknown): 'dates' | 'order' | null {
  if (!isRealDay(start) || !isRealDay(end)) return 'dates';
  return end >= start ? null : 'order';
}

/** The hours stored in a school's settings rows (HOURS_KEYS): its own when both are there and usable, otherwise the default. */
export function hoursFromSettings(rows: readonly {id: string; value: string}[]): SchoolHours {
  const value = (id: string) => rows.find((row) => row.id === id)?.value;
  return cleanHours(value(HOURS_KEYS.start), value(HOURS_KEYS.end));
}

/** Friday and Saturday. A date that is not a real day is not a weekend. */
export function isWeekend(day: string): boolean {
  if (!isRealDay(day)) return false;
  return WEEKEND_DAYS.includes(new Date(`${day}T12:00:00Z`).getUTCDay());
}
/** The holiday a day falls in, or null. A holiday is its first and last day and everything between. */
export function holidayOn(day: string, holidays: readonly Holiday[]): Holiday | null {
  return holidays.find((holiday) => holiday.start <= day && day <= holiday.end) ?? null;
}
/** A real day that is neither a weekend nor inside a holiday. */
export function isSchoolDay(day: string, holidays: readonly Holiday[] = []): boolean {
  return isRealDay(day) && !isWeekend(day) && holidayOn(day, holidays) === null;
}
/** The first school day on or after `from`, looking at most `within` days ahead (null if there is none: a very long holiday list). */
export function firstSchoolDay(from: string, holidays: readonly Holiday[] = [], within = 120): string | null {
  for (let step = 0; step <= within; step += 1) {
    const day = addDays(from, step);
    if (isSchoolDay(day, holidays)) return day;
  }
  return null;
}

export type LeaveWindow = {
  /** True when a parent may send a leave request right now. */
  open: boolean;
  /** Why not: the weekend, a holiday, before the school day starts or after it ends. */
  why: 'weekend' | 'holiday' | 'before' | 'after' | null;
  /** The holiday's name when `why` is «holiday». */
  holiday: Holiday | null;
  /** When it opens next (null while open): the day and the clock time. */
  opensDay: string | null;
  opensAt: string | null;
};

/**
 * Whether a parent may send a leave request at this moment: today is a school day and the time is from the start of the school day up to,
 * but not including, its end. `now` is Riyadh's day and minute (saudiNow).
 */
export function leaveWindow(now: {day: string; minutes: number}, hours: SchoolHours, holidays: readonly Holiday[] = []): LeaveWindow {
  const start = minutesOf(hours.start), end = minutesOf(hours.end);
  const holiday = holidayOn(now.day, holidays);
  const schoolDay = isSchoolDay(now.day, holidays);
  if (schoolDay && now.minutes >= start && now.minutes < end) return {open: true, why: null, holiday: null, opensDay: null, opensAt: null};
  const why: LeaveWindow['why'] = !schoolDay ? (holiday ? 'holiday' : 'weekend') : now.minutes < start ? 'before' : 'after';
  // Next opening: later today when the day has not started yet, otherwise the next school day.
  const opensDay = why === 'before' ? now.day : firstSchoolDay(addDays(now.day, 1), holidays);
  return {open: false, why, holiday, opensDay, opensAt: opensDay ? hours.start : null};
}
