import {env} from 'cloudflare:workers';
import {getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {parentPhone} from '../../../lib/parent-view';
import {
  AUDIENCE_ROLES, LIMITS, audienceMatches, cleanDay, cleanText, draftProblem, isAudienceRole, isCategory, isPriority, notExpired, parentKey, parseList, preview, saudiDay,
} from '../../../lib/notifications';
import type {Audience, Kind, Priority} from '../../../lib/notifications';
import {activeAbsenceOfficerCount} from '../../../lib/absence-officer-account';
import {activeBusStaffCount} from '../../../lib/bus-account';
import {jsonNoSniff as json, errorResponder} from '../../../lib/api-response';
import {announcementPush, broadcastPush, noticePush, sendPush} from '../../../lib/push';

// One inbox for every signed-in role (see drizzle/0036_notifications.sql and lib/notifications.ts).
//   GET                      the account's own notifications (newest first) and how many are unread
//   GET ?count=1             only the unread number (cheap, polled)
//   GET ?id=<id>             one notification in full (the receiver, or the sender who wrote it)
//   GET ?sent=student        what this school's Student Affairs sent (Student Affairs and the system administrator)
//   GET ?sent=announcement   announcements sent (system administrator)
//   GET ?audience=...        how many accounts an announcement would reach (system administrator)
//   POST read / read-all     mark as read (every role)
//   POST send-student        Student Affairs -> the parents of chosen students
//   POST send-announcement   system administrator -> chosen roles and schools
//   POST withdraw            take one back from every inbox (its sender, or the system administrator)
export const dynamic = 'force-dynamic';

const fail = errorResponder(json);
const E = env as unknown as {DB: D1Database; KHOTWA_PUBLIC_ORIGINS?: string};

type Me = {uid: string; role: string; schoolId: string; name: string};
type Row = {id: string; kind: Kind; category: string; priority: Priority; title: string; body: string; school_id: string; school_name: string; student_id: string; student_name: string; sender_uid: string; sender_role: string; sender_name: string; audience_roles: string; audience_schools: string; expires_at: string; created_at: string; withdrawn_at: string; read_at: string | null};

async function whoAmI(): Promise<Me | null> {
  const [access, user] = await Promise.all([getKhotwaAccess(), getChatGPTUser()]);
  if (!access || !user?.userId) return null;
  return {uid: user.userId, role: access.role, schoolId: access.schoolId, name: user.displayName};
}
const isStaff = (me: Me) => me.role === 'deputy' || me.role === 'main_admin';
const isSystemAdmin = (me: Me) => me.role === 'main_admin' && me.uid === 'khotwa-admin';

/** The schools an account belongs to, for matching an announcement's school list. */
async function schoolsOf(me: Me): Promise<string[]> {
  if (me.role === 'parent') {
    const phone = parentPhone(me.uid.replace(/^parent:/, ''));
    if (!phone) return [];
    return ((await E.DB.prepare('SELECT school_id FROM khotwa_parent_memberships WHERE phone=? AND enabled=1').bind(phone).all<{school_id: string}>()).results).map((row) => row.school_id);
  }
  return me.role === 'manager' || me.role === 'deputy' ? [me.schoolId] : [];
}

const COLUMNS = 'n.id,n.kind,n.category,n.priority,n.title,n.body,n.school_id,n.school_name,n.student_id,n.student_name,n.sender_uid,n.sender_role,n.sender_name,n.audience_roles,n.audience_schools,n.expires_at,n.created_at,n.withdrawn_at';

/** Everything this account may read: notices addressed to him, and announcements whose audience includes him. */
async function inboxRows(me: Me, limit: number = LIMITS.inbox): Promise<Row[]> {
  const rows: Row[] = [];
  const direct = await E.DB.prepare(
    `SELECT ${COLUMNS}, r.read_at FROM khotwa_notification_recipients rc
       JOIN khotwa_notifications n ON n.id = rc.notification_id
       LEFT JOIN khotwa_notification_reads r ON r.notification_id = n.id AND r.recipient = rc.recipient
      WHERE rc.recipient = ? AND n.withdrawn_at = '' ORDER BY n.created_at DESC LIMIT ?`,
  ).bind(me.uid, limit).all<Row>();
  rows.push(...direct.results);
  if (me.role !== 'main_admin') {
    const since = new Date(Date.now() - LIMITS.daysBack * 86400_000).toISOString();
    const ads = await E.DB.prepare(
      `SELECT ${COLUMNS}, r.read_at FROM khotwa_notifications n
         LEFT JOIN khotwa_notification_reads r ON r.notification_id = n.id AND r.recipient = ?
        WHERE n.kind = 'announcement' AND n.withdrawn_at = '' AND n.created_at >= ? ORDER BY n.created_at DESC LIMIT 300`,
    ).bind(me.uid, since).all<Row>();
    const today = saudiDay();
    const mine = {role: me.role, schools: await schoolsOf(me)};
    for (const row of ads.results) {
      if (notExpired(row.expires_at, today) && audienceMatches({roles: parseList(row.audience_roles), schools: parseList(row.audience_schools)}, mine)) rows.push(row);
    }
  }
  rows.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  return rows.slice(0, limit);
}

const listItem = (row: Row) => ({
  id: row.id, kind: row.kind, category: row.category, priority: row.priority, title: row.title, preview: preview(row.body), studentName: row.student_name, schoolName: row.school_name,
  createdAt: row.created_at, read: !!row.read_at,
});
const fullItem = (row: Row) => ({...listItem(row), body: row.body, expiresAt: row.expires_at});

/** One notification this account may open: addressed to him, in his audience, or written by him / his school. */
async function visible(me: Me, id: string): Promise<Row | null> {
  const row = await E.DB.prepare(
    `SELECT ${COLUMNS}, (SELECT read_at FROM khotwa_notification_reads WHERE notification_id = n.id AND recipient = ?) AS read_at FROM khotwa_notifications n WHERE n.id = ?`,
  ).bind(me.uid, id).first<Row>();
  if (!row) return null;
  if (isStaff(me) && row.kind === 'student' && row.school_id === me.schoolId) return row;
  if (isSystemAdmin(me) && row.kind === 'announcement') return row;
  if (row.withdrawn_at) return null;
  if (row.kind === 'student') {
    const addressed = await E.DB.prepare('SELECT 1 AS ok FROM khotwa_notification_recipients WHERE notification_id = ? AND recipient = ?').bind(id, me.uid).first();
    return addressed ? row : null;
  }
  if (me.role === 'main_admin') return null;
  const audience: Audience = {roles: parseList(row.audience_roles), schools: parseList(row.audience_schools)};
  return notExpired(row.expires_at, saudiDay()) && audienceMatches(audience, {role: me.role, schools: await schoolsOf(me)}) ? row : null;
}

async function markRead(me: Me, ids: string[]): Promise<number> {
  const unread = new Set((await inboxRows(me, 300)).filter((row) => !row.read_at).map((row) => row.id));
  const chosen = ids.filter((id) => unread.has(id));
  const now = new Date().toISOString();
  for (let index = 0; index < chosen.length; index += 40) {
    await E.DB.batch(chosen.slice(index, index + 40).map((id) => E.DB.prepare('INSERT OR IGNORE INTO khotwa_notification_reads(notification_id, recipient, read_at) VALUES(?,?,?)').bind(id, me.uid, now)));
  }
  return chosen.length;
}

const placeholders = (count: number) => Array.from({length: count}, () => '?').join(',');

/** How many accounts an announcement reaches, per role. */
async function reach(audience: Audience): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const filter = audience.schools.length ? ` AND school_id IN (${placeholders(audience.schools.length)})` : '';
  const bind = audience.schools;
  for (const role of audience.roles) {
    let count = 0;
    if (role === 'parent') {
      count = audience.schools.length
        ? (await E.DB.prepare(`SELECT COUNT(DISTINCT phone) AS n FROM khotwa_parent_memberships WHERE enabled = 1${filter}`).bind(...bind).first<{n: number}>())?.n ?? 0
        : (await E.DB.prepare('SELECT COUNT(*) AS n FROM khotwa_parent_identities').first<{n: number}>())?.n ?? 0;
    } else if (role === 'deputy') {
      count = (await E.DB.prepare(`SELECT COUNT(*) AS n FROM khotwa_accounts WHERE active = 1 AND id NOT IN (SELECT account_id FROM khotwa_manager_accounts)${filter}`).bind(...bind).first<{n: number}>())?.n ?? 0;
      // An absence officer is a school account too, but not a Student Affairs Agent: no announcement for Student Affairs reaches that account.
      count = Math.max(0, count - await activeAbsenceOfficerCount(E.DB, audience.schools) - await activeBusStaffCount(E.DB, audience.schools));
    } else if (role === 'manager') {
      count = (await E.DB.prepare(`SELECT COUNT(*) AS n FROM khotwa_accounts WHERE active = 1 AND id IN (SELECT account_id FROM khotwa_manager_accounts)${filter}`).bind(...bind).first<{n: number}>())?.n ?? 0;
    } else if (role === 'fushati_admin' || role === 'fushati_agent') {
      count = (await E.DB.prepare('SELECT COUNT(*) AS n FROM fushati_users WHERE active = 1 AND role = ?').bind(role).first<{n: number}>())?.n ?? 0;
    }
    out[role] = count;
  }
  return out;
}

function audienceFrom(source: {roles?: unknown; schoolIds?: unknown}): Audience | string {
  const roles = Array.isArray(source.roles) ? [...new Set(source.roles)] : [];
  if (!roles.length || !roles.every(isAudienceRole)) return 'اختر من تصله الرسالة';
  const schools = Array.isArray(source.schoolIds) ? [...new Set(source.schoolIds)] : [];
  if (schools.length > LIMITS.schools || !schools.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 80)) return 'قائمة المدارس غير صحيحة';
  return {roles: AUDIENCE_ROLES.filter((role) => roles.includes(role)), schools: schools as string[]};
}

export async function GET(req: Request) {
  const me = await whoAmI();
  if (!me) return fail('يرجى تسجيل الدخول', 401);
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get('id');
    if (id) {
      const row = await visible(me, id.slice(0, 80));
      return row ? json({item: fullItem(row), withdrawn: !!row.withdrawn_at}) : fail('الإشعار غير موجود', 404);
    }
    if (url.searchParams.has('audience')) {
      if (!isSystemAdmin(me)) return fail('مدير النظام فقط', 403);
      const audience = audienceFrom({roles: (url.searchParams.get('roles') || '').split(',').filter(Boolean), schoolIds: (url.searchParams.get('schools') || '').split(',').filter(Boolean)});
      if (typeof audience === 'string') return fail(audience, 400);
      const counts = await reach(audience);
      return json({counts, total: Object.values(counts).reduce((sum, n) => sum + n, 0)});
    }
    const sent = url.searchParams.get('sent');
    if (sent === 'student') {
      if (!isStaff(me)) return fail('غير مسموح', 403);
      const rows = (await E.DB.prepare(
        `SELECT n.id, n.category, n.priority, n.title, n.body, n.student_id, n.student_name, n.sender_name, n.created_at, n.withdrawn_at,
                (SELECT r.read_at FROM khotwa_notification_recipients rc JOIN khotwa_notification_reads r ON r.notification_id = rc.notification_id AND r.recipient = rc.recipient WHERE rc.notification_id = n.id LIMIT 1) AS read_at,
                (SELECT COUNT(*) FROM khotwa_notification_recipients rc JOIN khotwa_parent_identities p ON ('parent:' || p.phone) = rc.recipient WHERE rc.notification_id = n.id) AS has_account
           FROM khotwa_notifications n WHERE n.kind = 'student' AND n.category <> 'bus' AND n.school_id = ? ORDER BY n.created_at DESC LIMIT 100`,
      ).bind(me.schoolId).all<Row & {has_account: number}>()).results;
      return json({items: rows.map((row) => ({id: row.id, category: row.category, priority: row.priority, title: row.title, preview: preview(row.body), studentId: row.student_id, studentName: row.student_name, senderName: row.sender_name, createdAt: row.created_at, withdrawn: !!row.withdrawn_at, read: !!row.read_at, parentHasAccount: row.has_account > 0}))});
    }
    if (sent === 'announcement') {
      if (!isSystemAdmin(me)) return fail('مدير النظام فقط', 403);
      const rows = (await E.DB.prepare(
        `SELECT n.id, n.category, n.priority, n.title, n.body, n.audience_roles, n.audience_schools, n.expires_at, n.created_at, n.withdrawn_at,
                (SELECT COUNT(*) FROM khotwa_notification_reads r WHERE r.notification_id = n.id) AS reads
           FROM khotwa_notifications n WHERE n.kind = 'announcement' ORDER BY n.created_at DESC LIMIT 60`,
      ).all<Row & {reads: number}>()).results;
      return json({items: rows.map((row) => ({id: row.id, category: row.category, priority: row.priority, title: row.title, preview: preview(row.body), roles: parseList(row.audience_roles), schoolCount: parseList(row.audience_schools).length, expiresAt: row.expires_at, createdAt: row.created_at, withdrawn: !!row.withdrawn_at, reads: row.reads}))});
    }
    const rows = await inboxRows(me);
    const unread = rows.filter((row) => !row.read_at).length;
    if (url.searchParams.has('count')) return json({unread});
    return json({items: rows.map(listItem), unread});
  } catch {
    return fail('تعذر تحميل الإشعارات', 500);
  }
}

export async function POST(req: Request) {
  const me = await whoAmI();
  if (!me) return fail('يرجى تسجيل الدخول', 401);
  if (!trustedBrowserOrigin(req, E.KHOTWA_PUBLIC_ORIGINS)) return fail('طلب غير مسموح', 403);
  if (!req.headers.get('content-type')?.includes('application/json')) return fail('صيغة غير صحيحة', 400);
  let body: {op?: unknown; data?: Record<string, unknown>};
  try {
    const text = await req.text();
    if (text.length > 200_000) return fail('الطلب كبير', 413);
    body = JSON.parse(text);
  } catch {
    return fail('بيانات غير صحيحة', 400);
  }
  const data = body.data && typeof body.data === 'object' ? body.data : {};
  try {
    switch (body.op) {
      case 'read': {
        const ids = Array.isArray(data.ids) ? data.ids.filter((x): x is string => typeof x === 'string').slice(0, 100) : [];
        return json({ok: true, marked: ids.length ? await markRead(me, ids) : 0});
      }
      case 'read-all': {
        const unread = (await inboxRows(me, 300)).filter((row) => !row.read_at).map((row) => row.id);
        return json({ok: true, marked: unread.length ? await markRead(me, unread) : 0});
      }
      case 'send-student':
        return await sendToParents(me, data);
      case 'send-announcement':
        return await sendAnnouncement(me, data);
      case 'withdraw': {
        const id = typeof data.id === 'string' ? data.id.slice(0, 80) : '';
        const row = id ? await E.DB.prepare('SELECT id, kind, school_id, sender_uid FROM khotwa_notifications WHERE id = ?').bind(id).first<{id: string; kind: string; school_id: string; sender_uid: string}>() : null;
        if (!row) return fail('الإشعار غير موجود', 404);
        const allowed = row.kind === 'student' ? isStaff(me) && row.school_id === me.schoolId : isSystemAdmin(me);
        if (!allowed) return fail('غير مسموح', 403);
        await E.DB.prepare("UPDATE khotwa_notifications SET withdrawn_at = ?, withdrawn_by = ? WHERE id = ? AND withdrawn_at = ''").bind(new Date().toISOString(), me.uid, id).run();
        return json({ok: true});
      }
      default:
        return fail('عملية غير معروفة', 400);
    }
  } catch {
    return fail('تعذر تنفيذ العملية', 500);
  }
}

function composed(kind: Kind, data: Record<string, unknown>): {title: string; body: string; category: string; priority: Priority} | string {
  const title = cleanText(data.title, LIMITS.title.max + 1), text = cleanText(data.body, LIMITS.body.max + 1);
  const problem = draftProblem({title, body: text});
  if (problem === 'title') return 'العنوان من 3 إلى 120 حرفاً';
  if (problem === 'body') return 'نص الإشعار من 3 إلى 4000 حرف';
  if (!isCategory(kind, data.category)) return 'اختر نوع الإشعار';
  const priority = data.priority === undefined ? 'normal' : data.priority;
  if (!isPriority(priority)) return 'أولوية غير صحيحة';
  return {title, body: text, category: data.category as string, priority};
}

async function sendToParents(me: Me, data: Record<string, unknown>) {
  if (!isStaff(me)) return fail('وكيل شؤون الطلاب فقط', 403);
  const draft = composed('student', data);
  if (typeof draft === 'string') return fail(draft, 400);
  const ids = Array.isArray(data.studentIds) ? [...new Set(data.studentIds.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80))] : [];
  if (!ids.length) return fail('اختر طالباً واحداً على الأقل', 400);
  if (ids.length > LIMITS.students) return fail(`الحد الأقصى ${LIMITS.students} طالباً في المرة الواحدة`, 400);

  const dayStart = new Date(`${saudiDay()}T00:00:00+03:00`).toISOString();
  const today = (await E.DB.prepare("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE sender_uid = ? AND kind = 'student' AND created_at >= ?").bind(me.uid, dayStart).first<{n: number}>())?.n ?? 0;
  if (today + ids.length > LIMITS.perDay) return fail('تجاوزت الحد اليومي للإشعارات', 429);

  // The students come from THIS school's own database; a student id from another school simply is not found.
  const school = getTenantDb();
  const found = new Map<string, {id: string; name: string; phone: string; active: number}>();
  for (let index = 0; index < ids.length; index += 50) {
    const part = ids.slice(index, index + 50);
    const rows = (await school.prepare(`SELECT id, name, phone, active FROM students WHERE id IN (${placeholders(part.length)})`).bind(...part).all<{id: string; name: string; phone: string; active: number}>()).results;
    for (const row of rows) found.set(row.id, row);
  }
  const since = new Date(Date.now() - 120_000).toISOString();
  const repeated = new Set((await E.DB.prepare("SELECT student_id FROM khotwa_notifications WHERE sender_uid = ? AND kind = 'student' AND title = ? AND body = ? AND created_at >= ? AND withdrawn_at = ''").bind(me.uid, draft.title, draft.body, since).all<{student_id: string}>()).results.map((row) => row.student_id));
  const schoolName = (await E.DB.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(me.schoolId).first<{name: string}>())?.name || '';

  const skipped: {studentId: string; name: string; reason: 'not_found' | 'inactive' | 'no_phone' | 'duplicate'}[] = [];
  const toSend: {id: string; name: string; phone: string}[] = [];
  for (const id of ids) {
    const student = found.get(id);
    if (!student) { skipped.push({studentId: id, name: '', reason: 'not_found'}); continue; }
    if (!student.active) { skipped.push({studentId: id, name: student.name, reason: 'inactive'}); continue; }
    const phone = parentPhone(student.phone);
    if (!phone) { skipped.push({studentId: id, name: student.name, reason: 'no_phone'}); continue; }
    if (repeated.has(id)) { skipped.push({studentId: id, name: student.name, reason: 'duplicate'}); continue; }
    toSend.push({id, name: student.name, phone});
  }
  const now = new Date().toISOString();
  for (let index = 0; index < toSend.length; index += 40) {
    const statements: D1PreparedStatement[] = [];
    for (const student of toSend.slice(index, index + 40)) {
      const id = crypto.randomUUID();
      statements.push(
        E.DB.prepare(
          `INSERT INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
           VALUES(?, 'student', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, draft.category, draft.priority, draft.title, draft.body, me.schoolId, schoolName, student.id, student.name, me.uid, me.role, me.name.slice(0, 120), now),
        E.DB.prepare('INSERT INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(id, parentKey(student.phone), now),
      );
    }
    await E.DB.batch(statements);
  }
  let withoutAccount = 0;
  const phones = [...new Set(toSend.map((student) => student.phone))];
  const accounts = new Set<string>();
  for (let index = 0; index < phones.length; index += 50) {
    const part = phones.slice(index, index + 50);
    for (const row of (await E.DB.prepare(`SELECT phone FROM khotwa_parent_identities WHERE phone IN (${placeholders(part.length)})`).bind(...part).all<{phone: string}>()).results) accounts.add(row.phone);
  }
  for (const student of toSend) if (!accounts.has(student.phone)) withoutAccount += 1;
  // The parents' phones are told there is something to read (lib/push.ts). The notices are already saved; a push that fails changes nothing.
  await sendPush(env, phones, noticePush());
  return json({ok: true, sent: toSend.length, withoutAccount, skipped});
}

async function sendAnnouncement(me: Me, data: Record<string, unknown>) {
  if (!isSystemAdmin(me)) return fail('مدير النظام فقط', 403);
  const draft = composed('announcement', data);
  if (typeof draft === 'string') return fail(draft, 400);
  const audience = audienceFrom({roles: data.roles, schoolIds: data.schoolIds});
  if (typeof audience === 'string') return fail(audience, 400);
  const expiresAt = data.expiresAt === undefined || data.expiresAt === '' ? '' : cleanDay(data.expiresAt);
  if (data.expiresAt !== undefined && data.expiresAt !== '' && (!expiresAt || expiresAt < saudiDay())) return fail('تاريخ الانتهاء غير صحيح', 400);
  if (audience.schools.length) {
    const known = (await E.DB.prepare(`SELECT id FROM khotwa_schools WHERE id IN (${placeholders(audience.schools.length)})`).bind(...audience.schools).all<{id: string}>()).results.length;
    if (known !== audience.schools.length) return fail('إحدى المدارس غير موجودة', 400);
  }
  const dayStart = new Date(`${saudiDay()}T00:00:00+03:00`).toISOString();
  const today = (await E.DB.prepare("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE kind = 'announcement' AND created_at >= ?").bind(dayStart).first<{n: number}>())?.n ?? 0;
  if (today >= 30) return fail('تجاوزت الحد اليومي للإعلانات', 429);
  const since = new Date(Date.now() - 120_000).toISOString();
  const twin = await E.DB.prepare("SELECT id FROM khotwa_notifications WHERE kind = 'announcement' AND title = ? AND body = ? AND created_at >= ? AND withdrawn_at = ''").bind(draft.title, draft.body, since).first();
  if (twin) return fail('أُرسل هذا الإعلان قبل لحظات', 409);
  const id = crypto.randomUUID();
  await E.DB.prepare(
    `INSERT INTO khotwa_notifications(id, kind, category, priority, title, body, sender_uid, sender_role, sender_name, audience_roles, audience_schools, expires_at, created_at)
     VALUES(?, 'announcement', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, draft.category, draft.priority, draft.title, draft.body, me.uid, me.role, me.name.slice(0, 120), JSON.stringify(audience.roles), JSON.stringify(audience.schools), expiresAt, new Date().toISOString()).run();
  const counts = await reach(audience);
  // Parents in the audience get a push as well (the announcement is already saved; a push that fails changes nothing).
  if (audience.roles.includes('parent')) await broadcastPush(env, audience.schools, announcementPush(id));
  return json({ok: true, id, counts, total: Object.values(counts).reduce((sum, n) => sum + n, 0)});
}
