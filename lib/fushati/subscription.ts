// The cafeteria administrator's subscription: the rules, with no database and no imports, so they can be read,
// tested and reused by the route and the screens.
//
// Only the cafeteria administrator pays (monthly or yearly, by bank transfer that the system administrator approves).
// The school manager, the Student Affairs agent, the cafeteria agents and the parents are never charged and never warned.
//
// A subscription is a last covered day (`paidUntil`, a calendar day in Saudi time, written YYYY-MM-DD). Nothing here ever
// blocks anything: past the last day there is a grace period set by the system administrator, and after that the warning
// simply stays.

export const PLANS = ['monthly', 'yearly'] as const;
export type Plan = (typeof PLANS)[number];

/** The most periods one payment may buy: 12 months or 5 years. */
export const MAX_QUANTITY: Record<Plan, number> = {monthly: 12, yearly: 5};
/** The most free days the system administrator may grant at once. */
export const MAX_FREE_DAYS = 366;
/** Longest grace period and reminder window the system administrator may set. */
export const MAX_SETTING_DAYS = 365;

export const isPlan = (value: unknown): value is Plan => value === 'monthly' || value === 'yearly';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** A real calendar day written YYYY-MM-DD between 2020 and 2100. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DAY.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return year >= 2020 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

const toMs = (day: string) => {
  const match = DAY.exec(day)!;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => Math.round((toMs(to) - toMs(from)) / MS_PER_DAY);

export const addDays = (day: string, count: number): string => fromMs(toMs(day) + count * MS_PER_DAY);

/** Calendar months later, on the same day number, or the last day of a shorter month (31 January + 1 month = 28 February). */
export function addMonths(day: string, count: number): string {
  const match = DAY.exec(day)!;
  const [year, month, dayNumber] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const total = year * 12 + (month - 1) + count;
  const newYear = Math.floor(total / 12);
  const newMonth = (total % 12) + 1;
  const newDay = Math.min(dayNumber, daysInMonth(newYear, newMonth));
  return `${String(newYear).padStart(4, '0')}-${String(newMonth).padStart(2, '0')}-${String(newDay).padStart(2, '0')}`;
}

/** The first day a new period starts: today, or the day after the current period ends if that is later (paying early loses nothing). */
export const nextStart = (paidUntil: string, today: string): string => (paidUntil && isDay(paidUntil) && paidUntil >= today ? addDays(paidUntil, 1) : today);

/** The last day covered by `quantity` months or years that start on `start`. */
export function periodEnd(start: string, plan: Plan, quantity: number): string {
  return addDays(addMonths(start, quantity * (plan === 'yearly' ? 12 : 1)), -1);
}

/** What one approved payment (or a manual extension) does to the subscription. */
export function extension(paidUntil: string, today: string, plan: Plan, quantity: number): {start: string; end: string} {
  const start = nextStart(paidUntil, today);
  return {start, end: periodEnd(start, plan, quantity)};
}

/** A free period of `days` days, counted the same way. */
export function freePeriod(paidUntil: string, today: string, days: number): {start: string; end: string} {
  const start = nextStart(paidUntil, today);
  return {start, end: addDays(start, days - 1)};
}

/** What a plan costs for `quantity` periods, in halalas. */
export const priceFor = (prices: {monthlyMinor: number; yearlyMinor: number}, plan: Plan, quantity: number): number =>
  (plan === 'yearly' ? prices.yearlyMinor : prices.monthlyMinor) * quantity;

export type SubscriptionState =
  | 'off' // the system administrator has not turned subscriptions on: nobody sees anything
  | 'exempt' // never charged (set by the system administrator)
  | 'none' // subscriptions are on and this administrator has never been covered
  | 'active' // covered, end date still far
  | 'ending' // covered, but the end is within the reminder window
  | 'grace' // the end date has passed, inside the grace period
  | 'expired'; // the grace period is over: the warning stays, nothing is blocked

export type SubscriptionStatus = {
  state: SubscriptionState;
  paidUntil: string;
  /** Days from today to the last covered day (0 on the last day); null when not covered. */
  daysLeft: number | null;
  /** Days since the last covered day; null while covered. */
  daysOver: number | null;
  /** Grace days still left (0 on the last grace day); null outside the grace period. */
  graceLeft: number | null;
  /** Whether the administrator is shown a warning at all. */
  notice: boolean;
  tone: 'green' | 'blue' | 'amber' | 'red' | 'slate';
};

export type StatusInput = {enabled: boolean; exempt: boolean; paidUntil: string; today: string; graceDays: number; reminderDays: number};

export function subscriptionStatus(input: StatusInput): SubscriptionStatus {
  const paidUntil = isDay(input.paidUntil) ? input.paidUntil : '';
  const base = {paidUntil, daysLeft: null, daysOver: null, graceLeft: null, notice: false} as const;
  if (!input.enabled) return {...base, state: 'off', tone: 'slate'};
  if (input.exempt) return {...base, state: 'exempt', tone: 'blue'};
  if (!paidUntil) return {...base, state: 'none', notice: true, tone: 'amber'};
  if (paidUntil >= input.today) {
    const daysLeft = daysBetween(input.today, paidUntil);
    const ending = daysLeft <= input.reminderDays;
    return {...base, state: ending ? 'ending' : 'active', daysLeft, notice: ending, tone: ending ? 'amber' : 'green'};
  }
  const daysOver = daysBetween(paidUntil, input.today);
  if (daysOver <= input.graceDays) return {...base, state: 'grace', daysOver, graceLeft: input.graceDays - daysOver, notice: true, tone: 'amber'};
  return {...base, state: 'expired', daysOver, notice: true, tone: 'red'};
}
