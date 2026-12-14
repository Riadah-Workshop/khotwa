// The school calendar: which days are school days and which hours a school's day has. Pure rules, no database and no imports,
// so scripts, the server and the apps' tests can load this file on its own. docs/LEAVE-REQUESTS.md says how the screens use it.
//
//   * Friday and Saturday are the weekend.
//   * A holiday is a range of days (National Day, Eid, the school breaks). The platform administrator keeps the list (khotwa_holidays).
//   * A school's day runs from `start` to `end` in Riyadh time (8:00 to 12:30 unless the school sets its own).
//
// A parent may send a leave request (Istithan) at any hour. The leave itself has to be on a school day and at a time inside those hours.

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

/** Minutes after midnight (510) as «08:30». */
export function clockOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
/** The last time a child can leave: the minute before the school day ends («12:29» for a day that ends at 12:30). */
export function lastLeaveTime(hours: SchoolHours): string {
  return clockOf(minutesOf(hours.end) - 1);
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

/**
 * Why a time of day cannot be the time a child leaves: not a clock time, or outside the school's hours. The school day runs from its start up
 * to, but not including, its end (a leave at the closing minute is no leave). 'time' is not a «HH:MM»; 'out_of_hours' is before the start or
 * from the end on.
 */
export function leaveTimeProblem(time: unknown, hours: SchoolHours): 'time' | 'out_of_hours' | null {
  if (!isClock(time)) return 'time';
  const minutes = minutesOf(time);
  return minutes >= minutesOf(hours.start) && minutes < minutesOf(hours.end) ? null : 'out_of_hours';
}

/**
 * For a leave on `date` at `time`, is that moment already gone? Only today can be: a later day never is. `now` is Riyadh's day and minute
 * (saudiNow). The time has to be after the present minute.
 */
export function leaveMomentPast(date: string, time: string, now: {day: string; minutes: number}): boolean {
  return date === now.day && minutesOf(time) <= now.minutes;
}

/**
 * The first day a leave can still be asked for, from `now`: today when it is a school day with a minute left inside the hours (after the
 * present one), otherwise the next school day. A request is judged on the leave's own time, so a parent may send at any hour; this only
 * tells the apps where to start the date field. Null when the holiday list leaves no school day within the look-ahead.
 */
export function earliestLeaveDay(now: {day: string; minutes: number}, hours: SchoolHours, holidays: readonly Holiday[] = []): string | null {
  const today = isSchoolDay(now.day, holidays) && now.minutes + 1 < minutesOf(hours.end);
  return today ? now.day : firstSchoolDay(addDays(now.day, 1), holidays);
}
