import {env} from 'cloudflare:workers';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {LIMITS, PROBLEM_TEXT, VISIT_REASONS, isPortalToken, parseVisit, visitRef} from '../../../lib/visits';

// The public side of the visitor portal: what a visitor reaches by scanning the school's QR code. No account, no session.
// It never reads school records: it knows the school's name and writes one request into khotwa_visits.
//   GET  ?k=<token>   the school's name and the reasons to choose from
//   POST {k, ...}     register a visit request
//
// Protection, because anybody on the internet can call this:
//   * the link carries an unguessable token (16 random bytes) that Student Affairs can change at any time or turn off;
//     a wrong, changed or switched-off token all answer the same "not found"
//   * the same site only (browser origin check), JSON only, small bodies
//   * limits per visitor address and per school; a school with too many unattended requests asks visitors to come to the gate
//   * a hidden field a person never fills: a request that has it is thrown away without a word
//   * the same visitor asking twice for the same thing while the first request waits is one request
//   * nothing about the school, its students or other visitors is ever returned
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
const E = env as unknown as {DB: D1Database; KHOTWA_PUBLIC_ORIGINS?: string};
const NOT_FOUND = () => json({error: 'الرابط غير صالح أو متوقف. اطلب الرمز الحالي من مسؤول البوابة.', code: 'not_found'}, 404);

/** A short, non-reversible name for a visitor address, so no address is stored. */
async function addressKey(request: Request): Promise<string> {
  const raw = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`khotwa-visit:${raw}`));
  return [...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Counts one use of `id` in the current window and says whether it is still within `max`. */
async function allowed(id: string, max: number): Promise<boolean> {
  const now = Date.now(), floor = now - LIMITS.windowMs;
  const row = await E.DB.prepare(
    `INSERT INTO khotwa_visit_limits(id,count,window_start) VALUES(?,1,?)
     ON CONFLICT(id) DO UPDATE SET count = CASE WHEN window_start < ? THEN 1 ELSE count + 1 END, window_start = CASE WHEN window_start < ? THEN ? ELSE window_start END
     RETURNING count`,
  ).bind(id, now, floor, floor, now).first<{count: number}>();
  return (row?.count ?? 1) <= max;
}

async function portalFor(token: unknown): Promise<{schoolId: string; schoolName: string} | null> {
  if (!isPortalToken(token)) return null;
  const row = await E.DB.prepare('SELECT p.school_id AS schoolId, s.name AS schoolName FROM khotwa_visitor_portals p JOIN khotwa_schools s ON s.id = p.school_id WHERE p.token = ? AND p.enabled = 1 AND s.active = 1').bind(token).first<{schoolId: string; schoolName: string}>();
  return row ?? null;
}

export async function GET(req: Request) {
  try {
    if (!(await allowed(`get:${await addressKey(req)}`, LIMITS.readsPerIp))) return json({error: 'محاولات كثيرة. حاول بعد قليل.', code: 'slow_down'}, 429);
    const portal = await portalFor(new URL(req.url).searchParams.get('k'));
    if (!portal) return NOT_FOUND();
    return json({school: portal.schoolName, reasons: VISIT_REASONS});
  } catch {
    return json({error: 'تعذر تحميل النموذج. حاول مرة أخرى.', code: 'error'}, 500);
  }
}

export async function POST(req: Request) {
  if (!trustedBrowserOrigin(req, E.KHOTWA_PUBLIC_ORIGINS)) return json({error: 'طلب غير مسموح', code: 'forbidden'}, 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return json({error: 'صيغة غير صحيحة', code: 'format'}, 400);
  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 6_000) return json({error: 'الطلب كبير', code: 'format'}, 413);
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({error: PROBLEM_TEXT.format, code: 'format'}, 400);
    body = parsed;
  } catch {
    return json({error: PROBLEM_TEXT.format, code: 'format'}, 400);
  }
  try {
    const address = await addressKey(req);
    if (!(await allowed(`post:${address}`, LIMITS.createsPerIp))) return json({error: 'أرسلت طلبات كثيرة. انتظر دقائق أو راجع مسؤول البوابة.', code: 'slow_down'}, 429);
    const portal = await portalFor(body.k);
    if (!portal) return NOT_FOUND();
    // A person never sees this field. A program that fills in every field does, and is answered as if it had worked.
    if (typeof body.website === 'string' && body.website.trim() !== '') return json({ok: true, ref: 'ABC123'});

    const parsed = parseVisit(body, {publicForm: true});
    if (!parsed.ok) return json({error: PROBLEM_TEXT[parsed.problem], code: parsed.problem}, 400);
    const v = parsed.value, now = new Date();

    // The same visitor, the same reason, still waiting: that is the request already made.
    const since = new Date(now.getTime() - LIMITS.duplicateMinutes * 60_000).toISOString();
    const twin = await E.DB.prepare("SELECT id FROM khotwa_visits WHERE school_id = ? AND phone = ? AND reason = ? AND status = 'waiting' AND created_at >= ? LIMIT 1").bind(portal.schoolId, v.phone, v.reason, since).first<{id: string}>();
    if (twin) return json({ok: true, ref: visitRef(twin.id), duplicate: true});

    if (!(await allowed(`school:${portal.schoolId}`, LIMITS.createsPerSchool))) return json({error: 'المدرسة تستقبل طلبات كثيرة الآن. يرجى مراجعة مسؤول البوابة مباشرة.', code: 'busy'}, 429);
    const staleBefore = new Date(now.getTime() - LIMITS.staleHours * 3600_000).toISOString();
    const dayStart = new Date(`${new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh'}).format(now)}T00:00:00+03:00`).toISOString();
    const load = await E.DB.prepare("SELECT (SELECT COUNT(*) FROM khotwa_visits WHERE school_id = ?1 AND status = 'waiting' AND created_at >= ?2) AS waiting, (SELECT COUNT(*) FROM khotwa_visits WHERE school_id = ?1 AND created_at >= ?3) AS today").bind(portal.schoolId, staleBefore, dayStart).first<{waiting: number; today: number}>();
    if ((load?.waiting ?? 0) >= LIMITS.waitingPerSchool || (load?.today ?? 0) >= LIMITS.perDayPerSchool) return json({error: 'المدرسة تستقبل طلبات كثيرة الآن. يرجى مراجعة مسؤول البوابة مباشرة.', code: 'busy'}, 429);

    const id = crypto.randomUUID(), created = now.toISOString();
    await E.DB.batch([
      E.DB.prepare(`INSERT INTO khotwa_visits(id,school_id,name,phone,reason,target,has_child,child_name,child_class,details,status,created_at,source) VALUES(?,?,?,?,?,?,?,?,?,?,'waiting',?,'qr')`)
        .bind(id, portal.schoolId, v.name, v.phone, v.reason, v.target, v.hasChild ? 1 : 0, v.childName, v.childClass, v.details, created),
      E.DB.prepare('INSERT INTO khotwa_visit_events(id,visit_id,school_id,at,actor,summary) VALUES(?,?,?,?,?,?)').bind(crypto.randomUUID(), id, portal.schoolId, created, 'الزائر', 'سُجل الطلب عبر رمز QR'),
    ]);
    // Old counters are of no use; tidy up now and then rather than on every request.
    if (Math.random() < 0.02) await E.DB.prepare('DELETE FROM khotwa_visit_limits WHERE window_start < ?').bind(Date.now() - 24 * 3600_000).run();
    return json({ok: true, ref: visitRef(id)});
  } catch {
    return json({error: 'تعذر تسجيل الطلب. حاول مرة أخرى أو راجع مسؤول البوابة.', code: 'error'}, 500);
  }
}
