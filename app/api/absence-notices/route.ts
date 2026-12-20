// Absence notices, the school's side (lib/absence-notices.ts, docs/ABSENCE-NOTICES.md).
//
//   GET   ?count=1                the number on the menu: notices for today, how many nobody has opened yet (today's and the past excuses together) and
//                                 how many of those are past excuses
//   GET   ?day=YYYY-MM-DD         the notices that cover that day (today by default), by class and name, with the day's counts
//   GET   ?scope=upcoming         the notices that start after today
//   GET   ?scope=past             the excuses for days already gone that can still be sent (the last five school days), unread first
//   GET   ?file=<id>[&view=1]     one notice's attachment
//   POST  {op: 'seen', ids}       mark notices as read («قرأتها»)
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, never the request's, and a
// notice of another school is simply "not found". The family's phone is not part of what the list carries.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {ABSENCE_LIMITS, ABSENCE_PROBLEMS, earliestNoticeDay, staffNoticeView} from '../../../lib/absence-notices';
import type {NoticeRow} from '../../../lib/absence-notices';
import {activeStudentIds} from '../../../lib/parent-child';
import {isRealDay, saudiNow} from '../../../lib/school-calendar';
import {loadHolidays} from '../../../lib/school-calendar-db';
import {privateFileResponse} from '../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, ABSENCE_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';
type Store = {get(key: string): Promise<{body: ReadableStream} | null>};

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    const today = saudiNow(new Date()).day;

    const fileId = url.searchParams.get('file');
    if (fileId !== null) {
      if (!fileId || fileId.length > 80) return refuse('not_found', 404);
      const row = await env.DB!.prepare("SELECT file_key, file_name, file_mime FROM khotwa_absence_notices WHERE id = ? AND school_id = ? AND file_key <> ''").bind(fileId, access.schoolId).first<{file_key: string; file_name: string; file_mime: string}>();
      if (!row) return refuse('not_found', 404);
      const object = await (env as unknown as {BUCKET?: Store}).BUCKET?.get(row.file_key);
      if (!object) return refuse('not_found', 404);
      return privateFileResponse(object.body, row.file_name, row.file_mime, url.searchParams.get('view') === '1');
    }

    // A parent may excuse an absence until the fifth school day after it, so the school looks back as far as she may send.
    const earliest = earliestNoticeDay(today, await loadHolidays(env.DB!));

    if (url.searchParams.get('count') === '1') {
      // `unseen` is the number on the menu: today's unread notices and the unread excuses for days gone; `past` says how many of those are the latter.
      const row = await env.DB!.prepare(
        `SELECT COALESCE(SUM(CASE WHEN to_day >= ?2 THEN 1 ELSE 0 END), 0) AS n,
                COALESCE(SUM(CASE WHEN seen_at = '' THEN 1 ELSE 0 END), 0) AS unseen,
                COALESCE(SUM(CASE WHEN seen_at = '' AND to_day < ?2 THEN 1 ELSE 0 END), 0) AS past
           FROM khotwa_absence_notices WHERE school_id = ?1 AND status = 'active' AND from_day <= ?2 AND to_day >= ?3`,
      ).bind(access.schoolId, today, earliest).first<{n: number; unseen: number; past: number}>();
      return json({today: row?.n ?? 0, unseen: row?.unseen ?? 0, past: row?.past ?? 0});
    }

    const day = url.searchParams.get('day') ?? today;
    if (!isRealDay(day)) return refuse('format');
    const scope = url.searchParams.get('scope');
    const upcoming = scope === 'upcoming';
    const past = scope === 'past';
    const rows = (await env.DB!.prepare(
      upcoming
        ? "SELECT * FROM khotwa_absence_notices WHERE school_id = ?1 AND status = 'active' AND from_day > ?2 ORDER BY from_day ASC, grade ASC, classroom ASC, student_name ASC LIMIT ?3"
        : past
          ? "SELECT * FROM khotwa_absence_notices WHERE school_id = ?1 AND status = 'active' AND to_day < ?2 AND to_day >= ?4 ORDER BY seen_at = '' DESC, created_at DESC, grade ASC, classroom ASC, student_name ASC LIMIT ?3"
          : "SELECT * FROM khotwa_absence_notices WHERE school_id = ?1 AND status = 'active' AND from_day <= ?2 AND to_day >= ?2 ORDER BY seen_at = '' DESC, grade ASC, classroom ASC, student_name ASC LIMIT ?3",
    ).bind(...(past ? [access.schoolId, today, ABSENCE_LIMITS.list, earliest] : [access.schoolId, upcoming ? today : day, ABSENCE_LIMITS.list])).all<NoticeRow>()).results;
    // A child who is no longer an active student of the school drops out of the list.
    const active = await activeStudentIds([...new Set(rows.map((row) => row.student_id))]);
    const notices = rows.filter((row) => active.has(row.student_id)).map(staffNoticeView);
    return json({day: upcoming || past ? null : day, today, upcoming, past, counts: {total: notices.length, unseen: notices.filter((notice) => !notice.seen).length}, notices});
  } catch {
    return json({error: 'تعذر تحميل إبلاغات الغياب'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (!user || !access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  try {
    const raw = await request.text();
    if (raw.length > 8000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.op !== 'seen') return json({error: 'طلب غير صحيح'}, 400);
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 80).slice(0, 100) : [];
    if (!ids.length) return json({error: 'طلب غير صحيح'}, 400);
    const name = (user.fullName || user.displayName || '').toString().slice(0, 100);
    const stamp = new Date().toISOString();
    // Only this school's notices change; one already read keeps its first reader.
    await env.DB!.prepare(`UPDATE khotwa_absence_notices SET seen_at = ?, seen_by_name = ? WHERE school_id = ? AND seen_at = '' AND id IN (${ids.map(() => '?').join(',')})`)
      .bind(stamp, name, access.schoolId, ...ids).run();
    return json({ok: true});
  } catch {
    return json({error: 'تعذر حفظ الطلب'}, 503);
  }
}
