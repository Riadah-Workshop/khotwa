// School buses: the days a history question may be about (docs/SCHOOL-BUS.md «The path, second by second»). The history screen lets the office pick a preset (today, yesterday, the last seven,
// thirty or ninety-two days), one day, or two dates; this is the part that turns the choice into the `from` and `to` the server takes, and says what is wrong when the choice cannot be asked.

/** The longest stretch the server answers for (lib/bus-tracking.ts MAX_PERIOD_DAYS). */
export const HISTORY_MAX_DAYS = 92;

export type RangeMode = '1' | 'yesterday' | '7' | '30' | '92' | 'day' | 'range';
export const RANGE_PRESETS: {id: RangeMode; days: number; ar: string; en: string}[] = [
  {id: '1', days: 1, ar: 'اليوم', en: 'Today'},
  {id: 'yesterday', days: 1, ar: 'أمس', en: 'Yesterday'},
  {id: '7', days: 7, ar: 'آخر ٧ أيام', en: 'Last 7 days'},
  {id: '30', days: 30, ar: 'آخر ٣٠ يومًا', en: 'Last 30 days'},
  {id: '92', days: 92, ar: 'آخر ٩٢ يومًا', en: 'Last 92 days'},
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: string): boolean => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const shift = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const between = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

export type RangeChoice = {from: string; to: string} | {problem: 'bad_date' | 'future' | 'order' | 'too_long' | 'too_old'};

/**
 * The first and last day to ask for. `today` is today in Riyadh. A preset ends today (yesterday ends yesterday); «a day» is one date; «two dates» are both ends, kept in order and within
 * the longest stretch, and not later than today nor earlier than the longest stretch back from today.
 */
export function chooseRange(input: {mode: RangeMode; today: string; day?: string; from?: string; to?: string}): RangeChoice {
  const {mode, today} = input;
  if (mode === 'day' || mode === 'range') {
    const from = mode === 'day' ? input.day ?? '' : input.from ?? '';
    const to = mode === 'day' ? from : input.to ?? '';
    if (!isDay(from) || !isDay(to)) return {problem: 'bad_date'};
    if (from > today || to > today) return {problem: 'future'};
    if (from > to) return {problem: 'order'};
    if (between(from, to) > HISTORY_MAX_DAYS) return {problem: 'too_long'};
    if (from < shift(today, 1 - HISTORY_MAX_DAYS)) return {problem: 'too_old'};
    return {from, to};
  }
  if (mode === 'yesterday') { const day = shift(today, -1); return {from: day, to: day}; }
  const days = RANGE_PRESETS.find((preset) => preset.id === mode)?.days ?? 7;
  return {from: shift(today, 1 - days), to: today};
}

export const RANGE_PROBLEMS: Record<Exclude<RangeChoice, {from: string}>['problem'], {ar: string; en: string}> = {
  bad_date: {ar: 'اختر تاريخًا صحيحًا.', en: 'Pick a valid date.'},
  future: {ar: 'لا يمكن اختيار تاريخ بعد اليوم.', en: 'A date after today cannot be picked.'},
  order: {ar: 'تاريخ البداية بعد تاريخ النهاية.', en: 'The first date is after the last.'},
  too_long: {ar: `أطول فترة ${HISTORY_MAX_DAYS} يومًا.`, en: `The longest period is ${HISTORY_MAX_DAYS} days.`},
  too_old: {ar: `السجل يعود إلى ${HISTORY_MAX_DAYS} يومًا فقط.`, en: `The history goes back ${HISTORY_MAX_DAYS} days only.`},
};

/** The earliest day that can be picked, for the date input's `min`. */
export const earliestDay = (today: string): string => shift(today, 1 - HISTORY_MAX_DAYS);
