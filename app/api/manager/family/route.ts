// What the school manager sees of what parents added about the family (docs/FAMILY-PORTAL.md): the custody records, the parents' notes (health, allergy, diet and
// the rest) and the ideas box. Read only, and only this school's: the school is the signed session's, never the request's. The manager role cannot write anything
// (the gateway turns every other method away); checking a record and answering an idea stay Student Affairs'.
//
//   GET ?scope=counts     what waits for a look: custody records, ideas
//   GET ?scope=custody    the custody records with their files
//   GET ?scope=notes      the parents' notes with their files
//   GET ?scope=ideas      the ideas with the school's replies
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {readCounts, readCustody, readIdeas, readNotes} from '../../../../lib/family-read';
import {jsonPrivate as json} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || (access.role !== 'manager' && access.role !== 'main_admin') || access.schoolId === 'default') return json({error: 'Access denied'}, 403);
  try {
    const scope = new URL(request.url).searchParams.get('scope') ?? 'counts';
    if (scope === 'counts') return json(await readCounts(env.DB!, access.schoolId));
    if (scope === 'custody') return json({scope, ...(await readCustody(env.DB!, access.schoolId))});
    if (scope === 'notes') return json({scope, ...(await readNotes(env.DB!, access.schoolId))});
    if (scope === 'ideas') return json({scope, ...(await readIdeas(env.DB!, access.schoolId))});
    return json({error: 'بيانات غير صحيحة', problem: 'bad_input'}, 400);
  } catch (error) {
    console.error('khotwa_manager_family_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل بيانات الأسر', problem: 'busy'}, 503);
  }
}
