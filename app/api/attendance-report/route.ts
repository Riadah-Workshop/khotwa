// Attendance and absence reports for Student Affairs (lib/attendance-stats.ts, docs/ATTENDANCE-REPORTS.md).
//
//   GET  ?op=setup                      today, the school calendar, the grades and classes
//   GET  ?op=students&q=&grade=&classroom=   a few active students by name, to pick one for a detailed report
//   GET  ?from=&to=&mode=detail|brief&grades=&classes=&students=    the report: counts only, by day, by class, and how many students have how many absences
//   POST {op:'calendar', calendar:{year:{from,to}, terms:[{from,to}...]}}   save the school calendar
//   POST {op:'reset-calendar'}          go back to the default calendar
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's. A brief report never has a
// student's name in it: the names are not even read from the result.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {saudiDay} from '../../../lib/notifications';
import {normText, sortStudents} from '../../../lib/student-import';
import {REPORT_LIMITS, REPORT_PROBLEMS, absenceDistribution, activeCalendar, briefOnly, checkCalendar, parseReportQuery, scopeSql} from '../../../lib/attendance-stats';
import type {ClassRow, DayRow, ReportData, ReportProblem, StudentRow} from '../../../lib/attendance-stats';

export const dynamic = 'force-dynamic';
const CALENDAR_KEY = 'academicCalendar';
const json = (value: unknown, status = 200) => Response.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const refuse = (problem: ReportProblem, status = 400) => json({error: REPORT_PROBLEMS[problem], problem}, status);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';
const count = (value: unknown) => Math.max(0, Math.trunc(Number(value) || 0));
const COUNTS = "SUM(a.status = 'present') AS present, SUM(a.status = 'late') AS late, SUM(a.status = 'absent') AS absent";

async function savedCalendar(): Promise<unknown> {
  const row = await getTenantDb().prepare('SELECT value FROM settings WHERE id = ?').bind(CALENDAR_KEY).first<{value: string}>();
  return row?.value ?? null;
}

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    const today = saudiDay(new Date(Date.now()));
    const op = url.searchParams.get('op') ?? 'report';
    const db = getTenantDb();

    if (op === 'setup') {
      const rows = (await db.prepare('SELECT grade, classroom FROM students WHERE active = 1 GROUP BY grade, classroom').all<{grade: string; classroom: string}>()).results;
      const grades = new Map<string, string[]>();
      for (const row of sortStudents(rows.map((entry) => ({name: '', grade: entry.grade, classroom: entry.classroom})))) grades.set(row.grade, [...(grades.get(row.grade) ?? []), row.classroom]);
      return json({today, ...activeCalendar(await savedCalendar(), today), grades: [...grades].map(([grade, classes]) => ({grade, classes})), limits: {maxDays: REPORT_LIMITS.maxDays}});
    }

    if (op === 'students') {
      const q = normText(url.searchParams.get('q') ?? '');
      if (q.length < 2 || q.length > REPORT_LIMITS.search) return json({students: []});
      const grade = url.searchParams.get('grade') ?? '', classroom = url.searchParams.get('classroom') ?? '';
      const rows = (await db.prepare('SELECT id, name, grade, classroom FROM students WHERE active = 1').all<{id: string; name: string; grade: string; classroom: string}>()).results;
      const found = rows.filter((row) => normText(row.name).includes(q) && (!grade || row.grade === grade) && (!classroom || row.classroom === classroom));
      return json({students: sortStudents(found).slice(0, REPORT_LIMITS.searchResults)});
    }

    if (op !== 'report') return json({error: 'طلب غير صحيح'}, 400);
    const parsed = parseReportQuery(url.searchParams, today);
    if ('problem' in parsed) return refuse(parsed.problem);
    const {query} = parsed;
    const scope = scopeSql(query);
    const where = `FROM attendance a WHERE a.date >= ? AND a.date <= ? AND a.status IN ('present', 'late', 'absent')${scope.sql}`;
    const bind = [query.from, query.to, ...scope.params];

    const cube = (await db.prepare(`SELECT a.date AS date, a.grade AS grade, a.classroom AS classroom, ${COUNTS} ${where} GROUP BY a.date, a.grade, a.classroom`).bind(...bind).all<{date: string; grade: string; classroom: string; present: number; late: number; absent: number}>()).results;
    // One row per student, with the class the student was last recorded in. (SQLite gives the bare columns of the row that has MAX(date).)
    // A brief report does not read the names at all.
    const nameColumn = query.mode === 'detail' ? 'a.name' : "''";
    const people = (await db.prepare(`SELECT a.student_id AS id, ${nameColumn} AS name, a.grade AS grade, a.classroom AS classroom, MAX(a.date) AS last_date, ${COUNTS} ${where} GROUP BY a.student_id LIMIT ?`)
      .bind(...bind, REPORT_LIMITS.studentRows + 1).all<{id: string; name: string; grade: string; classroom: string; present: number; late: number; absent: number}>()).results;
    if (people.length > REPORT_LIMITS.studentRows) return refuse('limit', 413);

    const days = new Map<string, DayRow>();
    const classes = new Map<string, ClassRow>();
    for (const row of cube) {
      const day = days.get(row.date) ?? {date: row.date, present: 0, late: 0, absent: 0};
      day.present += count(row.present); day.late += count(row.late); day.absent += count(row.absent);
      days.set(row.date, day);
      const key = JSON.stringify([row.grade, row.classroom]);
      const entry = classes.get(key) ?? {grade: row.grade, classroom: row.classroom, students: 0, present: 0, late: 0, absent: 0};
      entry.present += count(row.present); entry.late += count(row.late); entry.absent += count(row.absent);
      classes.set(key, entry);
    }
    for (const person of people) { const entry = classes.get(JSON.stringify([person.grade, person.classroom])); if (entry) entry.students += 1; }
    const students: StudentRow[] = query.mode === 'detail'
      ? people.map((row) => ({id: row.id, name: row.name, grade: row.grade, classroom: row.classroom, present: count(row.present), late: count(row.late), absent: count(row.absent)}))
      : [];
    const report: ReportData = {
      range: {from: query.from, to: query.to}, mode: query.mode,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      classes: [...classes.values()],
      bands: absenceDistribution(people.map((row) => count(row.absent))),
      ...(query.mode === 'detail' ? {students} : {}),
    };
    return json(query.mode === 'brief' ? briefOnly(report) : report);
  } catch (error) {
    console.error('khotwa_attendance_report_failed', error instanceof Error ? error.name : 'unknown');
    return refuse('busy', 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  try {
    const raw = await request.text();
    if (raw.length > REPORT_LIMITS.bodyBytes) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const db = getTenantDb();
    if (body.op === 'calendar') {
      const checked = checkCalendar(body.calendar);
      if ('problem' in checked) return refuse('calendar');
      await db.prepare('INSERT INTO settings(id, value) VALUES(?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').bind(CALENDAR_KEY, JSON.stringify(checked.calendar)).run();
    } else if (body.op === 'reset-calendar') {
      await db.prepare('DELETE FROM settings WHERE id = ?').bind(CALENDAR_KEY).run();
    } else {
      return json({error: 'طلب غير صحيح'}, 400);
    }
    return json({ok: true, ...activeCalendar(await savedCalendar(), saudiDay(new Date(Date.now())))});
  } catch (error) {
    console.error('khotwa_attendance_calendar_failed', error instanceof Error ? error.name : 'unknown');
    return refuse('busy', 503);
  }
}
