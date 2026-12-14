// Reading the school calendar from the database: the platform's holiday list. The rules themselves are in lib/school-calendar.ts.
import type {Holiday} from './school-calendar.ts';

type HolidayRow = {id: string; name: string; name_en: string; start_date: string; end_date: string};

/** Every holiday, oldest first. An unreadable table is an error for the caller to report: a calendar that silently has no holidays would take requests on them. */
export async function loadHolidays(db: D1Database): Promise<Holiday[]> {
  const rows = (await db.prepare('SELECT id, name, name_en, start_date, end_date FROM khotwa_holidays ORDER BY start_date, end_date').all<HolidayRow>()).results;
  return rows.map((row) => ({id: row.id, name: row.name, nameEn: row.name_en, start: row.start_date, end: row.end_date}));
}
