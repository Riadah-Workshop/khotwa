// The student report, the school's side (lib/student-report-card.ts, docs/STUDENT-REPORT.md).
//
//   GET ?studentId=[&kind=…]            the report of one student, with what staff wrote (the details, the action, the roll's notes)
//   GET ?grade=&classroom=[&kind=…]     the reports of every active student of a class, for printing them together
//   (the period is the same as the attendance reports: kind=week|month|term|year|custom, offset, term, from and to; the school year by default)
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, never the request's.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {saudiNow} from '../../../lib/school-calendar';
import {CARD_LIMITS, CARD_PROBLEMS, parseCardPeriod} from '../../../lib/student-report-query';
import {loadStudentCards, reportSchoolText} from '../../../lib/student-report-data';
import type {ReportStudent} from '../../../lib/student-report-data';
import {sortStudents} from '../../../lib/student-import';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, CARD_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    const tenant = getTenantDb();
    const now = new Date();
    const today = saudiNow(now).day;
    const saved = await tenant.prepare("SELECT value FROM settings WHERE id = 'academicCalendar'").first<{value: string}>();
    const parsed = parseCardPeriod(url.searchParams, today, saved?.value ?? null);
    if ('problem' in parsed) return refuse('period');

    const studentId = url.searchParams.get('studentId');
    const grade = url.searchParams.get('grade');
    const classroom = url.searchParams.get('classroom');
    let students: ReportStudent[];
    if (studentId !== null) {
      if (!studentId || studentId.length > 80) return refuse('not_found', 404);
      const one = await tenant.prepare('SELECT id, name, grade, classroom FROM students WHERE id = ?').bind(studentId).first<ReportStudent>();
      if (!one) return refuse('not_found', 404);
      students = [one];
    } else {
      if (!grade || !classroom || grade.length > 60 || classroom.length > 60) return refuse('class');
      const rows = (await tenant.prepare('SELECT id, name, grade, classroom FROM students WHERE active = 1 AND grade = ? AND classroom = ? LIMIT ?')
        .bind(grade, classroom, CARD_LIMITS.classStudents + 1).all<ReportStudent>()).results;
      if (rows.length > CARD_LIMITS.classStudents) return refuse('many', 413);
      if (!rows.length) return refuse('not_found', 404);
      students = sortStudents(rows.map((row) => ({name: row.name, grade: row.grade, classroom: row.classroom, row}))).map((wrapped) => wrapped.row);
    }

    const schoolRow = await env.DB!.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(access.schoolId).first<{name: string}>();
    const text = await reportSchoolText(tenant, schoolRow?.name ?? '');
    const cards = await loadStudentCards({
      tenant, platform: env.DB!, schoolId: access.schoolId, audience: 'staff', students, window: {period: parsed.period, previous: parsed.previous}, text, now,
    });
    return json({cards, today, custom: parsed.custom, calendar: {year: parsed.calendar.year, terms: parsed.calendar.terms}});
  } catch {
    return refuse('busy', 503);
  }
}
