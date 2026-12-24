// What the school manager sees of the school's buses (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»). Read only, and only this school's buses: the school is the signed
// session's, never the request's. The manager role cannot write anything (the gateway turns every other method away), and the speed limit stays the transport manager's to set.
//
//   GET ?track=live      the open trips with where each bus is, who drives it and how it is being driven so far
//   GET ?track=history   the trips of a period (from, to, optionally bus) with their safe-driving scores
//   GET ?track=replay    one trip (trip) with its path, its stops and the events found in it
//   GET ?track=ranking   the drivers, the buses and the school over a period
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {jsonPrivate as json} from '../../../../lib/api-response';
import {saudiNow} from '../../../../lib/school-calendar';
import {trackRead} from '../../../../lib/bus-tracking';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || (access.role !== 'manager' && access.role !== 'main_admin') || access.schoolId === 'default') return json({error: 'Access denied'}, 403);
  try {
    const nowMs = Date.now();
    const answer = await trackRead(env.DB!, {schoolId: access.schoolId, params: new URL(request.url).searchParams, nowMs, today: saudiNow(new Date(nowMs)).day});
    return answer ? json(answer.body, answer.status) : json({error: 'بيانات غير صحيحة', problem: 'bad_input'}, 400);
  } catch (error) {
    console.error('khotwa_manager_bus_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل بيانات الباصات', problem: 'busy'}, 503);
  }
}
