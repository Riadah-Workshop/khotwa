// The school bus, the parent's side (docs/SCHOOL-BUS.md).
//
//   GET   for each of the parent's children who rides a school bus: which bus and stop, today's boardings and leavings with their times, and the child's card
//         (the code the QR holds, so a lost card can be shown from the phone)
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
import {jsonPrivate as json} from '../../../../lib/api-response';
import {cardCode} from '../../../../lib/bus-card';
import {cardNonces} from '../../../../lib/bus-setup';
import {parentBus} from '../../../../lib/bus-school';

export const dynamic = 'force-dynamic';
const E = env as unknown as {DB: D1Database; KHOTWA_SESSION_SECRET?: string};

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const phone = parentPhone(access.parentPhone);
    const day = saudiNow(new Date(Date.now())).day;
    const schools = [];
    for (const school of await parentLinkedSchools(E.DB, phone)) {
      const children = [];
      for (const child of await parentChildren(school.id, phone)) {
        const bus = await parentBus(E.DB, school.id, child.id, day);
        if (!bus.assignments.length && !bus.today.lines.length) continue;
        let code = '';
        if (E.KHOTWA_SESSION_SECRET && bus.assignments.length) {
          const card = (await cardNonces(E.DB, school.id, [child.id])).get(child.id);
          if (card && !card.revoked) code = await cardCode(E.KHOTWA_SESSION_SECRET, school.id, child.id, card.nonce);
        }
        children.push({id: child.id, name: child.name, grade: child.grade, classroom: child.classroom, bus, cardCode: code});
      }
      if (children.length) schools.push({id: school.id, name: school.name, children});
    }
    return json({day, schools});
  } catch (error) {
    console.error('khotwa_parent_bus_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل بيانات الحافلة'}, 503);
  }
}
