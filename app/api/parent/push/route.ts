// The parent's phone tells the site where to send push notifications (lib/push.ts, docs/PUSH-NOTIFICATIONS.md).
//
//   GET   {devices: n}                                          how many of this parent's phones are switched on
//   POST  {op: 'register', token, platform?, environment?, appVersion?}   this phone may be sent notifications (called again whenever Apple or
//                                                                          Firebase hands out the token); platform is 'ios' (the default) or 'android'
//         {op: 'unregister', token, platform?}                            this phone is signed out or the parent turned notifications off
//
// The token is checked by platform: an iPhone's is Apple's hex token (stored lower-case), an Android phone's is a Firebase token (letters, digits,
// '-', '_' and ':', stored exactly as sent because it is case-sensitive). An unregister without a platform accepts either form, because the
// Android app does not repeat the platform when it signs out.
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed
// session, never from the request. A token belongs to the parent who registered it last, so a phone handed to another parent stops receiving the
// first one's alerts; a parent can only unregister her own tokens.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {PUSH_LIMITS, cleanAppVersion, cleanDeviceToken, isPushEnvironment, isPushPlatform} from '../../../../lib/push';
import {jsonPrivate as json} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const row = await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_push_devices WHERE parent_phone = ? AND disabled_at IS NULL').bind(access.parentPhone).first<{n: number}>();
    return json({devices: row?.n ?? 0});
  } catch {
    return json({error: 'تعذر قراءة الأجهزة'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  const phone = access.parentPhone;
  try {
    const raw = await request.text();
    if (raw.length > 2000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    if (body.platform !== undefined && !isPushPlatform(body.platform)) return json({error: 'نوع الجهاز غير صحيح'}, 400);
    const now = new Date().toISOString();

    if (body.op === 'unregister') {
      // Without a platform the token may be either kind; a parent can still only remove her own.
      const tokens = [...new Set((body.platform === undefined ? (['ios', 'android'] as const) : [body.platform]).map((kind) => cleanDeviceToken(body.token, kind)).filter((value): value is string => Boolean(value)))];
      if (!tokens.length) return json({error: 'رمز الجهاز غير صحيح'}, 400);
      await env.DB!.prepare(`DELETE FROM khotwa_push_devices WHERE parent_phone = ? AND token IN (${tokens.map(() => '?').join(',')})`).bind(phone, ...tokens).run();
      return json({ok: true});
    }
    const platform = body.platform === undefined ? 'ios' : body.platform;
    const token = cleanDeviceToken(body.token, platform);
    if (!token) return json({error: 'رمز الجهاز غير صحيح'}, 400);
    if (body.op !== 'register') return json({error: 'طلب غير صحيح'}, 400);
    const environment = body.environment === undefined ? 'production' : body.environment;
    if (!isPushEnvironment(environment)) return json({error: 'بيئة غير صحيحة'}, 400);
    await env.DB!.batch([
      // The token is switched on for this parent (and taken from any other parent who had it), with the time she last opened the app.
      env.DB!.prepare(
        `INSERT INTO khotwa_push_devices(token, parent_phone, platform, environment, app_version, created_at, last_seen_at, disabled_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT(token) DO UPDATE SET parent_phone = excluded.parent_phone, platform = excluded.platform, environment = excluded.environment, app_version = excluded.app_version, last_seen_at = excluded.last_seen_at, disabled_at = NULL`,
      ).bind(token, phone, platform, environment, cleanAppVersion(body.appVersion), now, now),
      // A parent keeps her newest phones only.
      env.DB!.prepare(
        `DELETE FROM khotwa_push_devices WHERE parent_phone = ? AND token NOT IN (SELECT token FROM khotwa_push_devices WHERE parent_phone = ? ORDER BY last_seen_at DESC, token LIMIT ?)`,
      ).bind(phone, phone, PUSH_LIMITS.devicesPerParent),
      // Alert markers older than two weeks are not needed any more.
      env.DB!.prepare('DELETE FROM khotwa_push_sent WHERE created_at < ?').bind(new Date(Date.now() - PUSH_LIMITS.keepSentDays * 86_400_000).toISOString()),
    ]);
    return json({ok: true});
  } catch (error) {
    console.error('khotwa_push_register_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ الجهاز'}, 503);
  }
}
