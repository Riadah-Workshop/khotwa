// The student report, the parent's side (lib/student-report-card.ts, docs/STUDENT-REPORT.md).
//
//   GET ?schoolId=&studentId=[&kind=week|month|term|year|custom][&offset=][&term=][&from=&to=]
//       the report of one of her own children for a period (the school year by default), the way Madrasati shows a student's report
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed session.
// The child must be on the parent's own grant in that school and carry her number (parentChild). Her copy has no free text staff wrote: the details
// and the action of a case are not even read from the database.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild} from '../../../../lib/parent-child';
import {getTenantDb, runWithSchool} from '../../../../lib/school-tenancy';
import {saudiNow} from '../../../../lib/school-calendar';
import {CARD_PROBLEMS, parseCardPeriod} from '../../../../lib/student-report-query';
import {loadStudentCards, reportSchoolText} from '../../../../lib/student-report-data';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, CARD_PROBLEMS);

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const phone = access.parentPhone;
  try {
    const url = new URL(request.url);
    const schoolId = url.searchParams.get('schoolId') ?? '';
    const studentId = url.searchParams.get('studentId') ?? '';
    if (!schoolId || !studentId || schoolId.length > 80 || studentId.length > 80) return refuse('not_found', 404);
    const school = (await parentLinkedSchools(env.DB!, phone)).find((linked) => linked.id === schoolId);
    if (!school) return refuse('not_found', 404);
    const child = await parentChild(school.id, phone, studentId);
    if (!child) return refuse('not_found', 404);

    const now = new Date();
    const today = saudiNow(now).day;
    return await runWithSchool({schoolId: school.id, role: 'parent', identity: phone}, async () => {
      const tenant = getTenantDb();
      const saved = await tenant.prepare("SELECT value FROM settings WHERE id = 'academicCalendar'").first<{value: string}>();
      const parsed = parseCardPeriod(url.searchParams, today, saved?.value ?? null);
      if ('problem' in parsed) return refuse('period');
      const text = await reportSchoolText(tenant, school.name);
      const [card] = await loadStudentCards({
        tenant, platform: env.DB!, schoolId: school.id, audience: 'parent', students: [{id: child.id, name: child.name, grade: child.grade, classroom: child.classroom}],
        window: {period: parsed.period, previous: parsed.previous}, text, now,
      });
      return json({
        card, today, custom: parsed.custom,
        calendar: {year: parsed.calendar.year, terms: parsed.calendar.terms},
      });
    });
  } catch {
    return refuse('busy', 503);
  }
}
