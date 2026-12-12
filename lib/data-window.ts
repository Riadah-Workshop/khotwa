// A time window for GET /api/data (docs/DATA-WINDOW.md).
//
// The school's whole data used to be sent on every refresh. Attendance is one row per student per school day, so that answer grows
// all year. A caller may now ask for «?days=N»: only the last N days of the day-by-day tables are sent. Everything that is small
// or whose meaning does not depend on the date (students, cases and their contacts and follow-ups, settings, absence follow-ups
// and events) is still sent whole. Nobody who does not ask for a window gets a different answer.

export const DATA_WINDOW_MAX_DAYS = 366;

/** Reads the `days` query value. null = no window asked for; 'invalid' = something that is not a whole number from 1 to 366. */
export function parseWindowDays(raw: string | null | undefined): number | null | 'invalid' {
  if (raw === null || raw === undefined || raw === '') return null;
  if (!/^\d{1,4}$/.test(raw)) return 'invalid';
  const days = Number(raw);
  return days >= 1 && days <= DATA_WINDOW_MAX_DAYS ? days : 'invalid';
}

/** The Saudi calendar day of a moment as YYYY-MM-DD. */
export function saudiDay(moment: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(moment);
  const item = (type: string) => parts.find((part) => part.type === type)?.value || '';
  return `${item('year')}-${item('month')}-${item('day')}`;
}

/** The first day inside a window of `days` days that ends today (Saudi time): days=1 is today only. */
export function windowSince(days: number, moment: Date = new Date()): string {
  const today = Date.parse(`${saudiDay(moment)}T00:00:00.000Z`);
  return new Date(today - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}
