// School time helpers, written once (group B1 of docs/DUPLICATES-AUDIT.md).
// Every school day is a day in Riyadh (UTC+3, no daylight saving). The functions here used to be copied into
// many screens; each copy that did exactly the same job now imports this file, with the same results.
//
// Not merged on purpose: the `stamp`/`today` copies that differ in what they print (date only, 24-hour clock,
// `toLocaleString`, a different empty value) and the helpers that are loaded alone by a test with no `require`
// (`app/fushati/report-ui.ts`, `lib/leave-requests.ts`, `lib/school-work.ts`).
import {riyadhDay} from './period-reports.ts';

export {riyadhDay};

export type DateLanguage = 'ar' | 'en';

/** Today's school day in Riyadh, `YYYY-MM-DD`. */
export const riyadhToday = (): string => riyadhDay();

/** The Riyadh day (`YYYY-MM-DD`) of an ISO instant; with no argument, today. An invalid instant throws, as the copies did. */
export const riyadhDayOf = (iso: string = new Date().toISOString()): string => riyadhDay(new Date(iso));

/** Now in Riyadh as `YYYY-MM-DDTHH:mm`, the value format of `<input type="datetime-local">`. */
export const riyadhDateTimeLocal = (): string => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 16);

/** Medium date and short time in Riyadh, in the page language: `10 Dec 2026, 08:30` / `١٠ ديسمبر ٢٠٢٦، ٨:٣٠ ص`. */
export function formatDateTime(value: string, language: DateLanguage = 'ar'): string {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short'}).format(new Date(value));
}

/** Short date and short time in Riyadh, in the page language. */
export function formatDateTimeShort(value: string, language: DateLanguage = 'ar'): string {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'short'}).format(new Date(value));
}

/** `day` plus `amount` days (negative goes back), both `YYYY-MM-DD`. Counted in UTC noon, so no clock change can shift it. */
export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
