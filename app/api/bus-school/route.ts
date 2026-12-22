// What the school sees of its buses (docs/SCHOOL-BUS.md): for Student Affairs and the system administrator (inside the school they opened).
//
//   GET                    today: every trip with its counts and what blocks it, and the alerts nobody has settled
//   GET ?day=YYYY-MM-DD    the same for another day
//   GET ?trip=<id>         one trip in full: who boarded and left, when, how, the log with every correction
//   GET ?student=<id>      one child's bus history, newest first (the answer when a parent asks «was he on the bus?»)
//   GET ?alerts=1          the open alerts and the last settled ones
//   POST {op:'resolve-alert', alertId, resolution}   a person read an alert and says what was done
//
// The records are never changed from here: a correction is a row that takes an earlier row back, written by the crew or the operator during the trip.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {saudiNow} from '../../../lib/school-calendar';
import {BUS_PROBLEMS} from '../../../lib/bus-rules';
import type {BusProblem} from '../../../lib/bus-rules';
import {idOf, readBody, statusOf, textOf} from '../../../lib/bus-http';
import {loadAlerts, resolveAlert, studentHistory, tripLines} from '../../../lib/bus-school';
import {tripView} from '../../../lib/bus-trips';

export const dynamic = 'force-dynamic';
const E = env as unknown as {DB: D1Database; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));

async function school(): Promise<{schoolId: string; accountId: string; name: string} | null> {
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (!access || !user || (access.role !== 'deputy' && access.role !== 'main_admin') || access.schoolId === 'default') return null;
  return {schoolId: access.schoolId, accountId: user.userId, name: user.displayName};
}

export async function GET(request: Request) {
  const me = await school();
  if (!me) return json({error: 'يرجى تسجيل الدخول واختيار مدرسة'}, 401);
  try {
    const url = new URL(request.url);
    const nowMs = Date.now();
    const tripId = url.searchParams.get('trip');
    if (tripId) {
      const trip = await tripView(E.DB, me.schoolId, idOf(tripId), nowMs);
      return trip ? json({trip}) : fail('not_found');
    }
    const studentId = url.searchParams.get('student');
    if (studentId) {
      const id = idOf(studentId);
      const child = id ? await getTenantDb().prepare('SELECT id, name, grade, classroom FROM students WHERE id = ?').bind(id).first<{id: string; name: string; grade: string; classroom: string}>() : null;
      if (!child) return fail('no_student');
      return json({student: child, history: await studentHistory(E.DB, me.schoolId, child.id, 120)});
    }
    if (url.searchParams.get('alerts')) return json(await loadAlerts(E.DB, me.schoolId, {open: 100, settled: 30}));
    const asked = url.searchParams.get('day') ?? '';
    const today = saudiNow(new Date(nowMs)).day;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
    return json({day, today, trips: await tripLines(E.DB, me.schoolId, day, nowMs), alerts: (await loadAlerts(E.DB, me.schoolId, {open: 50})).open});
  } catch (error) {
    console.error('khotwa_bus_school_read_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const me = await school();
  if (!me) return json({error: 'يرجى تسجيل الدخول واختيار مدرسة'}, 401);
  if (!trustedBrowserOrigin(request, E.KHOTWA_PUBLIC_ORIGINS, true)) return json({error: 'طلب غير مسموح'}, 403);
  const read = await readBody(request, 2000);
  if (!read.ok) return json({error: 'طلب غير صحيح', problem: 'bad_input'}, read.why === 'big' ? 413 : 400);
  try {
    if (textOf(read.body.op, 20) !== 'resolve-alert') return refuse('bad_input');
    const done = await resolveAlert(E.DB, {schoolId: me.schoolId, alertId: read.body.alertId, actorId: me.accountId, actorName: me.name, resolution: read.body.resolution});
    return done.ok ? json({ok: true}) : fail(done.problem);
  } catch (error) {
    console.error('khotwa_bus_school_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
