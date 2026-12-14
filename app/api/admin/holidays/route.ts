// The school holidays (lib/school-calendar.ts, docs/LEAVE-REQUESTS.md): the days besides Friday and Saturday when schools are closed.
//
//   GET   every holiday, oldest first
//   POST  {op: 'save', id?, name, nameEn?, start, end}   add a holiday, or change the one with this id
//         {op: 'delete', id}                              remove a holiday
//
// The platform administrator only (the gateway keeps every other role out of /api/admin/). A parent's leave request is refused on these days.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getKhotwaAccess} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {cleanPlainText} from '../../../../lib/plain-text';
import {holidayRangeProblem} from '../../../../lib/school-calendar';
import {loadHolidays} from '../../../../lib/school-calendar-db';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';

const HOLIDAY_LIMITS = {name: {min: 2, max: 80}, rows: 200} as const;
const HOLIDAY_PROBLEMS: Record<string, string> = {
  name: `اكتب اسم الإجازة (من ${HOLIDAY_LIMITS.name.min} إلى ${HOLIDAY_LIMITS.name.max} حرفًا)`,
  dates: 'اكتب تاريخ بداية الإجازة وتاريخ نهايتها صحيحين',
  order: 'يجب ألا يكون تاريخ نهاية الإجازة قبل بدايتها',
  not_found: 'الإجازة غير موجودة',
  limit: 'وصلت قائمة الإجازات إلى حدّها. احذف إجازة قديمة أولًا',
};
const refuse = problemResponder(json, HOLIDAY_PROBLEMS);
const isAdmin = async () => (await getKhotwaAccess())?.role === 'main_admin';

export async function GET() {
  if (!await isAdmin()) return json({error: 'صلاحية مدير النظام فقط'}, 403);
  try {
    return json({holidays: await loadHolidays(env.DB!)});
  } catch {
    return json({error: 'تعذر تحميل الإجازات. تأكد من تطبيق ترحيلات قاعدة البيانات.'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  if (!await isAdmin()) return json({error: 'صلاحية مدير النظام فقط'}, 403);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS, true) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  try {
    const raw = await request.text();
    if (raw.length > 2000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const db = env.DB!;
    const now = new Date().toISOString();

    if (body.op === 'delete') {
      if (typeof body.id !== 'string' || !body.id || body.id.length > 80) return refuse('not_found', 404);
      const done = await db.prepare('DELETE FROM khotwa_holidays WHERE id = ?').bind(body.id).run();
      return done.meta.changes ? json({ok: true}) : refuse('not_found', 404);
    }
    if (body.op !== 'save') return json({error: 'طلب غير صحيح'}, 400);

    const name = cleanPlainText(body.name, HOLIDAY_LIMITS.name.max + 1).replace(/\s+/g, ' ');
    if (name.length < HOLIDAY_LIMITS.name.min || name.length > HOLIDAY_LIMITS.name.max) return refuse('name');
    const nameEn = cleanPlainText(body.nameEn ?? '', HOLIDAY_LIMITS.name.max + 1).replace(/\s+/g, ' ');
    if (nameEn.length > HOLIDAY_LIMITS.name.max) return refuse('name');
    const problem = holidayRangeProblem(body.start, body.end);
    if (problem) return refuse(problem);

    if (typeof body.id === 'string' && body.id) {
      if (body.id.length > 80) return refuse('not_found', 404);
      const done = await db.prepare('UPDATE khotwa_holidays SET name = ?, name_en = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?')
        .bind(name, nameEn, body.start, body.end, now, body.id).run();
      return done.meta.changes ? json({ok: true, id: body.id}) : refuse('not_found', 404);
    }
    const count = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_holidays').first<{n: number}>())?.n ?? 0;
    if (count >= HOLIDAY_LIMITS.rows) return refuse('limit', 409);
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO khotwa_holidays(id, name, name_en, start_date, end_date, created_at, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
      .bind(id, name, nameEn, body.start, body.end, now, now).run();
    return json({ok: true, id});
  } catch (error) {
    console.error('khotwa_holiday_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ الإجازة. حاول مرة أخرى.'}, 503);
  }
}
