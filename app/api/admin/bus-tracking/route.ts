// The system administrator's view of every school's buses (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»). Read only.
//
//   GET                       every school that has buses: how many are on the road now, how they were driven over the period (from, to; the last seven days by default) and the
//                             drivers who need a look first, with every open trip on one map
//   GET ?school=<id>&track=…  the same four answers a school's own offices get (live, history, replay, ranking), for one school the administrator names. The school is looked up,
//                             so an id that is not a school is refused; nothing here writes.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {jsonPrivate as json} from '../../../../lib/api-response';
import {saudiNow} from '../../../../lib/school-calendar';
import {fleetOf, periodOf, trackRead} from '../../../../lib/bus-tracking';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if ((await getKhotwaAccess())?.role !== 'main_admin') return json({error: 'صلاحية مدير النظام فقط'}, 403);
  const db = env.DB;
  if (!db) return json({error: 'Database unavailable'}, 503);
  try {
    const nowMs = Date.now();
    const params = new URL(request.url).searchParams;
    const today = saudiNow(new Date(nowMs)).day;
    const schoolId = params.get('school');
    if (schoolId !== null) {
      const school = /^[\w-]{1,80}$/.test(schoolId) && schoolId !== 'default' ? await db.prepare('SELECT id, name FROM khotwa_schools WHERE id = ?').bind(schoolId).first<{id: string; name: string}>() : null;
      if (!school) return json({error: 'غير موجود', problem: 'not_found'}, 404);
      const answer = await trackRead(db, {schoolId: school.id, params, nowMs, today});
      return answer ? json({...answer.body, school}, answer.status) : json({error: 'بيانات غير صحيحة', problem: 'bad_input'}, 400);
    }
    const period = periodOf(params, today);
    return json({...(await fleetOf(db, {from: period.from, to: period.to, nowMs})), from: period.from, to: period.to, now: new Date(nowMs).toISOString()});
  } catch (error) {
    console.error('khotwa_admin_bus_tracking_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل بيانات الباصات', problem: 'busy'}, 503);
  }
}
