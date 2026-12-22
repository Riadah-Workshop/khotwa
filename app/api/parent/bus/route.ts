// The school bus, the parent's side (docs/SCHOOL-BUS.md).
//
//   GET   for each of the parent's children who rides a school bus: which bus and stop, today's boardings and leavings with their times, and the child's card
//         (the code the QR holds, so a lost card can be shown from the phone), the pick-up place the parent put on the map, and where the bus is now while the
//         child is waiting for it or on it
//   POST  {op: 'save-home', schoolId, studentId, lat, lng, label, consent: true}   put the child's pick-up place on the map (the consent is the parent's, in so many words)
//         {op: 'remove-home', schoolId, studentId}                                 take it away (the row is deleted)
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed session, never
// from the request. A child appears only when the parent's own grant in that school names him and the number on his record is the parent's. Nothing about other
// children, drivers or other trips is read: the notices the parent got are in the inbox like every other notice.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {parentChildren} from '../../../../lib/parent-child';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentPhone} from '../../../../lib/parent-view';
import {saudiNow} from '../../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';
import {originRefusal} from '../../../../lib/request-origin';
import {parentChild} from '../../../../lib/parent-child';
import {cardCode} from '../../../../lib/bus-card';
import {cardNonces} from '../../../../lib/bus-setup';
import {parentBus} from '../../../../lib/bus-school';
import {homeOf, removeHome, saveHome} from '../../../../lib/bus-homes';
import {BUS_PROBLEMS} from '../../../../lib/bus-rules';

export const dynamic = 'force-dynamic';
const E = env as unknown as {DB: D1Database; KHOTWA_SESSION_SECRET?: string; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const phone = parentPhone(access.parentPhone);
    const nowMs = Date.now();
    const day = saudiNow(new Date(nowMs)).day;
    const schools = [];
    for (const school of await parentLinkedSchools(E.DB, phone)) {
      const children = [];
      for (const child of await parentChildren(school.id, phone)) {
        const bus = await parentBus(E.DB, school.id, child.id, day, nowMs);
        if (!bus.assignments.length && !bus.today.lines.length) continue;
        let code = '';
        if (E.KHOTWA_SESSION_SECRET && bus.assignments.length) {
          const card = (await cardNonces(E.DB, school.id, [child.id])).get(child.id);
          if (card && !card.revoked) code = await cardCode(E.KHOTWA_SESSION_SECRET, school.id, child.id, card.nonce);
        }
        children.push({id: child.id, name: child.name, grade: child.grade, classroom: child.classroom, bus, cardCode: code, home: await homeOf(E.DB, school.id, child.id)});
      }
      if (children.length) schools.push({id: school.id, name: school.name, children});
    }
    return json({day, now: new Date(nowMs).toISOString(), schools});
  } catch (error) {
    console.error('khotwa_parent_bus_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل بيانات الحافلة'}, 503);
  }
}

/** The parent's pick-up place for his own child: only a child of this parent, in a school this parent is linked to. */
export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const contentType = request.headers.get('content-type') ?? '';
  const refusal = originRefusal(request, E.KHOTWA_PUBLIC_ORIGINS) ?? (contentType.includes('application/json') ? null : 'content_type');
  if (refusal) return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  try {
    const raw = await request.text();
    if (raw.length > 2000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const op = body.op;
    if (op !== 'save-home' && op !== 'remove-home') return refuse('bad_input');
    const phone = parentPhone(access.parentPhone);
    if (typeof body.schoolId !== 'string' || typeof body.studentId !== 'string' || !body.studentId || body.studentId.length > 100) return refuse('no_student', 404);
    // The school must be one this parent is linked to, and the child one of his in it: never just what the request names.
    const school = (await parentLinkedSchools(E.DB, phone)).find((entry) => entry.id === body.schoolId);
    const child = school ? await parentChild(school.id, phone, body.studentId) : null;
    if (!school || !child) return refuse('no_student', 404);
    if (op === 'remove-home') {
      await removeHome(E.DB, school.id, child.id);
      return json({ok: true});
    }
    const saved = await saveHome(E.DB, {schoolId: school.id, studentId: child.id, lat: body.lat, lng: body.lng, label: body.label, consent: body.consent, phone, nowIso: new Date().toISOString()});
    return saved.ok ? json({ok: true, home: saved.home}) : refuse(saved.problem, 400);
  } catch (error) {
    console.error('khotwa_parent_bus_write_failed', error instanceof Error ? error.name : 'unknown');
    return refuse('busy', 503);
  }
}
