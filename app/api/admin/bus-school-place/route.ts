// Where each school is, for its transport (lib/bus-company.ts, lib/school-place-search.ts, docs/SCHOOL-BUS.md «Where the school is»): the end of the morning route and the start of
// the afternoon route. The owner and the operations manager of a school can set it from inside the school; this is the system administrator's own way, for every school from one list.
//
//   GET                       every school (not the legacy MAIN section) with its place, or none, and how many buses it runs
//   GET ?q=<words>            places to choose from: coordinates or a long map link are read here; a name is looked up on OpenStreetMap (only the words typed leave)
//   POST {schoolId, lat, lng} save the place of one school (a place inside the region only); the school is looked up, so an id that is not a school is refused
//
// The platform administrator only (the gateway keeps every other role out of /api/admin/, and the route checks again). The school named in the request is only the one being changed.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getKhotwaAccess} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {jsonPrivate as json} from '../../../../lib/api-response';
import {schoolPlacesOf, setSchoolPlace} from '../../../../lib/bus-company';
import {cleanPlaceOf} from '../../../../lib/bus-places';
import {searchPlaces} from '../../../../lib/school-place-search';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'main_admin') return json({error: 'صلاحية مدير النظام فقط'}, 403);
  const db = env.DB;
  if (!db) return json({error: 'Database unavailable'}, 503);
  const query = new URL(request.url).searchParams.get('q');
  if (query !== null) return json(await searchPlaces(query));
  try {
    return json({schools: await schoolPlacesOf(db)});
  } catch (error) {
    console.error('khotwa_admin_school_places_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل مواقع المدارس. تأكد من تطبيق ترحيلات قاعدة البيانات.', problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const access = await getKhotwaAccess();
  if (access?.role !== 'main_admin') return json({error: 'صلاحية مدير النظام فقط'}, 403);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS, true) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  const db = env.DB;
  if (!db) return json({error: 'Database unavailable'}, 503);
  try {
    const raw = await request.text();
    if (raw.length > 1000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const schoolId = body.schoolId;
    const school = typeof schoolId === 'string' && /^[\w-]{1,80}$/.test(schoolId) && schoolId !== 'default'
      ? await db.prepare('SELECT id, name FROM khotwa_schools WHERE id = ?').bind(schoolId).first<{id: string; name: string}>() : null;
    if (!school) return json({error: 'المدرسة غير موجودة', problem: 'not_found'}, 404);
    const place = cleanPlaceOf(body.lat, body.lng);
    if (!place) return json({error: 'اختر مكانًا صحيحًا على الخريطة داخل المنطقة', problem: 'bad_place'}, 400);
    const saved = await setSchoolPlace(db, {schoolId: school.id, lat: place.lat, lng: place.lng, actor: {id: 'main_admin', name: 'مدير النظام'}, nowIso: new Date().toISOString()});
    if (!saved.ok) return json({error: 'اختر مكانًا صحيحًا على الخريطة داخل المنطقة', problem: 'bad_place'}, 400);
    return json({ok: true, school: {id: school.id, name: school.name}, place});
  } catch (error) {
    console.error('khotwa_admin_school_place_save_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ مكان المدرسة', problem: 'busy'}, 503);
  }
}
