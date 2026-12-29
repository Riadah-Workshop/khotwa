// The change log («سجل التغييرات»): who changed what, and when. The system administrator reads it in the admin console.
//
// One place sees every request: build/sites-worker.ts. After the app has answered, it hands the request and the response to
// logChange(). When a signed-in person's request changed something (a POST, PUT, PATCH or DELETE under /api/ that was answered with a
// 2xx), one row is written with the person's name, e-mail, role and school, what was done and to which ids. Nothing in a route has to
// remember to log, so a route added next year is logged too.
//
// What a row holds, and what it never holds:
//   - holds: the time (and the Saudi day), the person (account id, name, e-mail, role, school; a parent is shown by a masked mobile),
//     the route and its operation («/api/data:case-edit»), the opaque ids the operation named («studentId», «caseId»…), how many items a
//     batch had, the HTTP status, and whether it came from the website or the app;
//   - never: an IP address, a position, a device identifier (same rule as lib/login-stamps.ts), and no content: no password, message,
//     note, phone number or student name is ever copied from a request. Only a short allow-list of id-like fields is read from the body.
//   - failed attempts are not changes and are not logged; reads are not logged; signing in is the sign-in stamp's job.
//
// Writing a row must never slow down or break the request: it runs after the answer (ctx.waitUntil) and swallows its own errors.
import {maskBusLoginEmail} from './bus-rules.ts';
import {channelOf, maskPhone, stampDay} from './login-stamps.ts';

export const CHANGE_LOG_RETENTION_DAYS = 365;
export const CHANGE_BODY_LIMIT = 65_536;
export const CHANGE_PAGE = 50;
export const CHANGE_PAGE_MAX = 500;

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Roles the gateway signs in (lib/standalone-auth.ts). A request from anything else is not logged. */
export const CHANGE_ROLES = ['main_admin', 'manager', 'deputy', 'absence_officer', 'bus_staff', 'parent', 'fushati_admin', 'fushati_agent'] as const;
const KNOWN_ROLES = new Set<string>(CHANGE_ROLES);
/** Writes that are not changes of the school's data: telemetry from the apps, a phone registering for notifications (every launch), and marking an inbox message as read. */
const QUIET: Record<string, true | Set<string>> = {'/api/app/report': true, '/api/parent/push': true, '/api/inbox': new Set(['read', 'read-all']),
  // The bus: a reader's boardings and the trip's own steps are already kept, row by row and unchangeable, in khotwa_bus_events; the change log keeps the setting-up.
  // The bus's position (every ten seconds while a trip is open) is telemetry kept in its own tables for 30 days, not a change of the school's data.
  '/api/bus-device': true, '/api/bus': new Set(['poll', 'start', 'arrive', 'scan', 'skip', 'void', 'rear-check', 'close', 'place', 'position', 'breakdown'])};
/** The only fields read from a request: id-like or short enumerated values. Everything else in a body is ignored. */
const TARGET_KEYS = ['id', 'studentId', 'caseId', 'accountId', 'userId', 'schoolId', 'cafeteriaId', 'menuId', 'itemId', 'roundId', 'familyId', 'siblingId', 'visitId', 'paperId', 'templateId', 'transferId', 'messageId', 'recordId', 'table', 'key', 'date', 'day', 'status', 'type', 'kind', 'role', 'active', 'stage'];
const COUNT_KEYS = ['ids', 'studentIds', 'students', 'rows', 'items', 'cases', 'records', 'recipients'];
const VALUE = /^[A-Za-z0-9_.:-]{1,64}$/;

export type ChangeActor = {id: string; name: string; email: string; role: string; schoolId: string; phone: string};
export type ChangeRow = {
  id: string; at: string; day: string; actorId: string; actorName: string; actorEmail: string; actorRole: string; actorPhone: string;
  schoolId: string; schoolName: string; method: string; path: string; op: string; action: string; targets: Record<string, string>;
  count: number; status: number; channel: string; appVersion: string;
};
export type ChangeView = ChangeRow & {actorPhone: string};

/** Who the gateway says is signed in. Null when the request has no signed identity (login pages, webhooks, public assets). */
export function actorOf(headers: Headers): ChangeActor | null {
  const id = (headers.get('oai-authenticated-user-id') || '').slice(0, 80);
  const role = headers.get('oai-authenticated-user-role') || '';
  if (!id || !KNOWN_ROLES.has(role)) return null;
  let name = '';
  const raw = headers.get('oai-authenticated-user-full-name');
  if (raw && role !== 'parent') { try { name = decodeURIComponent(raw); } catch { name = ''; } }
  const parentPhone = headers.get('oai-authenticated-user-parent-phone') || '';
  const school = headers.get('oai-authenticated-user-school-id') || '';
  return {
    id, role, name: name.trim().slice(0, 120), email: role === 'parent' ? '' : maskBusLoginEmail((headers.get('oai-authenticated-user-email') || '').slice(0, 200)),
    schoolId: school === 'default' ? '' : school.slice(0, 80), phone: parentPhone ? maskPhone(parentPhone) : ''
  };
}

/** The operation name and the id-like fields a JSON body names; nothing else is kept. */
export function summarizeBody(text: string | null): {op: string; targets: Record<string, string>; count: number} {
  const empty = {op: '', targets: {} as Record<string, string>, count: 0};
  if (!text) return empty;
  let body: unknown;
  try { body = JSON.parse(text); } catch { return empty; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return empty;
  const top = body as Record<string, unknown>;
  const inner = top.data && typeof top.data === 'object' && !Array.isArray(top.data) ? (top.data as Record<string, unknown>) : {};
  const op = typeof top.op === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(top.op) ? top.op : '';
  const targets: Record<string, string> = {};
  for (const key of TARGET_KEYS) {
    const value = key in inner ? inner[key] : top[key];
    const shown = typeof value === 'string' ? value : typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : typeof value === 'boolean' ? String(value) : '';
    if (shown && VALUE.test(shown)) targets[key] = shown;
  }
  let count = 0;
  for (const key of COUNT_KEYS) {
    for (const source of [inner, top]) {
      const list = source[key];
      if (Array.isArray(list)) count = Math.max(count, Math.min(list.length, 1_000_000));
    }
  }
  return {op, targets, count};
}

export type ChangeInput = {method: string; url: string; status: number; headers: Headers; body: string | null; now?: Date};

/** The row for a request, or null when it is not a change to log. Pure: no database. */
export function describeChange(input: ChangeInput): ChangeRow | null {
  if (!WRITE_METHODS.has(input.method.toUpperCase()) || input.status < 200 || input.status > 299) return null;
  let path = '';
  try { path = new URL(input.url).pathname; } catch { return null; }
  if (!path.startsWith('/api/')) return null;
  const actor = actorOf(input.headers);
  if (!actor) return null;
  const {op, targets, count} = summarizeBody(input.body);
  const quiet = QUIET[path];
  if (quiet === true || (quiet && quiet.has(op))) return null;
  const now = input.now || new Date();
  const {channel, version} = channelOf(input.headers.get('user-agent'));
  const shortPath = path.slice(0, 120);
  return {
    id: crypto.randomUUID(), at: now.toISOString(), day: stampDay(now), actorId: actor.id, actorName: actor.name, actorEmail: actor.email,
    actorRole: actor.role, actorPhone: actor.phone, schoolId: actor.schoolId, schoolName: '', method: input.method.toUpperCase(),
    path: shortPath, op, action: shortPath + (op ? ':' + op : ''), targets, count, status: input.status, channel, appVersion: version
  };
}

/** Writes a row. Returns false (and writes nothing) when the database refuses; it never throws. */
export async function recordChange(db: D1Database, row: ChangeRow): Promise<boolean> {
  try {
    let schoolName = row.schoolName, phone = row.actorPhone;
    if (row.schoolId && !schoolName) {
      try { schoolName = (await db.prepare('SELECT name FROM khotwa_schools WHERE id=?').bind(row.schoolId).first<{name: string}>())?.name || ''; } catch { schoolName = ''; }
    }
    if (!phone && (row.actorRole === 'fushati_admin' || row.actorRole === 'fushati_agent')) {
      try { const found = (await db.prepare('SELECT phone FROM fushati_users WHERE id=?').bind(row.actorId).first<{phone: string | null}>())?.phone; phone = found ? maskPhone(found) : ''; } catch { phone = ''; }
    }
    await db.prepare('INSERT INTO khotwa_change_log(id,at,day_key,actor_id,actor_name,actor_email,actor_role,actor_phone,school_id,school_name,method,path,op,action,targets,item_count,status,channel,app_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(row.id, row.at, row.day, row.actorId, row.actorName, row.actorEmail, row.actorRole, phone, row.schoolId, schoolName.slice(0, 180), row.method, row.path, row.op, row.action, JSON.stringify(row.targets), row.count, row.status, row.channel, row.appVersion)
      .run();
    // No scheduled job exists in this deployment: old rows are removed a few at a time as new ones arrive.
    if (Math.random() < 1 / 16) await purgeOldChanges(db, new Date(row.at));
    return true;
  } catch {
    return false;
  }
}

/** Removes (at most 200 of) the rows older than the retention period. */
export async function purgeOldChanges(db: D1Database, now: Date = new Date()): Promise<number> {
  try {
    const cutoff = new Date(now.getTime() - CHANGE_LOG_RETENTION_DAYS * 86_400_000).toISOString();
    const result = await db.prepare('DELETE FROM khotwa_change_log WHERE id IN (SELECT id FROM khotwa_change_log WHERE at<? LIMIT 200)').bind(cutoff).run();
    return result.meta?.changes ?? 0;
  } catch {
    return 0;
  }
}

// ---- the worker's side -----------------------------------------------------------------------------------------------------------
export type ChangeCapture = {body: Promise<string | null>};

/**
 * Called before the app handles a request: for a signed-in write it keeps a copy of a small JSON body (so the operation name and ids can
 * be read after the app has consumed the original). Returns null for requests that can never be logged (reads, pages, sign-in).
 */
export function captureChange(request: Request): ChangeCapture | null {
  if (!WRITE_METHODS.has(request.method.toUpperCase())) return null;
  let path = '';
  try { path = new URL(request.url).pathname; } catch { return null; }
  if (!path.startsWith('/api/') || !request.headers.get('oai-authenticated-user-id')) return null;
  const declared = request.headers.get('content-length');
  const length = declared === null ? 0 : Number(declared);
  if (!(request.headers.get('content-type') || '').includes('application/json') || !(length >= 0 && length <= CHANGE_BODY_LIMIT)) return {body: Promise.resolve(null)};
  try {
    return {body: readLimited(request.clone().body).catch(() => null)};
  } catch {
    return {body: Promise.resolve(null)};
  }
}

/** The text of a body up to CHANGE_BODY_LIMIT bytes; null when it is longer (the rest is not read) or empty. */
async function readLimited(stream: ReadableStream<Uint8Array> | null): Promise<string | null> {
  const reader = stream?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    // Not awaited: the answer of cancel() on one half of a split stream waits for the other half (the app's own) to finish.
    if (size > CHANGE_BODY_LIMIT) { void reader.cancel().catch(() => undefined); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
  return size ? new TextDecoder().decode(all) : null;
}

/** After the answer: writes the row when the request was a change. Safe to hand to ctx.waitUntil. */
export async function logChange(db: D1Database | undefined, request: Request, capture: ChangeCapture | null, response: Response): Promise<void> {
  try {
    if (!db || !capture || response.status < 200 || response.status > 299) return;
    const row = describeChange({method: request.method, url: request.url, status: response.status, headers: request.headers, body: await capture.body});
    if (row) await recordChange(db, row);
  } catch { /* the log must never disturb a request */ }
}

// ---- the administrator's side ----------------------------------------------------------------------------------------------------
export type ChangeFilter = {from?: string; to?: string; role?: string; schoolId?: string; actor?: string; q?: string; action?: string; cursor?: string; limit?: number};
export type ChangePage = {rows: ChangeView[]; next: string | null; total: number; actors: number};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True when a filter value is acceptable (the route answers 400 otherwise). */
export function validChangeFilter(filter: ChangeFilter): boolean {
  if (filter.from && !DAY.test(filter.from)) return false;
  if (filter.to && !DAY.test(filter.to)) return false;
  if (filter.role && !KNOWN_ROLES.has(filter.role)) return false;
  if (filter.schoolId && !/^[A-Za-z0-9_-]{1,80}$/.test(filter.schoolId)) return false;
  if (filter.actor && filter.actor.length > 80) return false;
  if (filter.q && filter.q.length > 100) return false;
  if (filter.action && !/^\/api\/[A-Za-z0-9/_-]{1,110}(?::[A-Za-z0-9_-]{1,48})?$/.test(filter.action)) return false;
  if (filter.cursor && !/^[0-9T:.\-Z]{20,30}\|[A-Za-z0-9-]{8,64}$/.test(filter.cursor)) return false;
  return true;
}
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => '\\' + c);

export async function listChanges(db: D1Database, filter: ChangeFilter): Promise<ChangePage> {
  const where: string[] = [], args: unknown[] = [];
  if (filter.from) { where.push('l.day_key>=?'); args.push(filter.from); }
  if (filter.to) { where.push('l.day_key<=?'); args.push(filter.to); }
  if (filter.role) { where.push('l.actor_role=?'); args.push(filter.role); }
  if (filter.schoolId) { where.push('l.school_id=?'); args.push(filter.schoolId === 'none' ? '' : filter.schoolId); }
  if (filter.actor) { where.push('l.actor_id=?'); args.push(filter.actor); }
  if (filter.action) { where.push('(l.action=? OR l.path=?)'); args.push(filter.action, filter.action); }
  if (filter.q) {
    const like = '%' + escapeLike(filter.q.trim()) + '%';
    where.push("(l.actor_name LIKE ? ESCAPE '\\' OR l.actor_email LIKE ? ESCAPE '\\' OR l.school_name LIKE ? ESCAPE '\\' OR l.action LIKE ? ESCAPE '\\' OR l.targets LIKE ? ESCAPE '\\' OR l.actor_phone LIKE ? ESCAPE '\\')");
    args.push(like, like, like, like, like, like);
  }
  const base = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const totals = await db.prepare('SELECT COUNT(*) AS total, COUNT(DISTINCT l.actor_id) AS actors FROM khotwa_change_log l' + base).bind(...args).first<{total: number; actors: number}>();
  const paged = [...where], pagedArgs = [...args];
  if (filter.cursor) { const [at, id] = filter.cursor.split('|'); paged.push('(l.at<? OR (l.at=? AND l.id<?))'); pagedArgs.push(at, at, id); }
  const limit = Math.max(1, Math.min(filter.limit || CHANGE_PAGE, CHANGE_PAGE_MAX));
  const found = (await db.prepare(
    "SELECT l.*, COALESCE(NULLIF(l.school_name,''), s.name, '') AS shown_school FROM khotwa_change_log l LEFT JOIN khotwa_schools s ON s.id=l.school_id" +
    (paged.length ? ' WHERE ' + paged.join(' AND ') : '') + ' ORDER BY l.at DESC, l.id DESC LIMIT ?'
  ).bind(...pagedArgs, limit + 1).all<Record<string, unknown>>()).results;
  const rows = found.slice(0, limit).map((r): ChangeView => {
    let targets: Record<string, string> = {};
    try { const parsed = JSON.parse(String(r.targets || '{}')); if (parsed && typeof parsed === 'object') targets = parsed; } catch { /* a damaged row still lists */ }
    return {
      id: String(r.id), at: String(r.at), day: String(r.day_key), actorId: String(r.actor_id), actorName: String(r.actor_name), actorEmail: String(r.actor_email),
      actorRole: String(r.actor_role), actorPhone: String(r.actor_phone), schoolId: String(r.school_id), schoolName: String(r.shown_school || ''),
      method: String(r.method), path: String(r.path), op: String(r.op), action: String(r.action), targets, count: Number(r.item_count) || 0,
      status: Number(r.status), channel: String(r.channel), appVersion: String(r.app_version)
    };
  });
  const last = rows[rows.length - 1];
  return {rows, next: found.length > limit && last ? `${last.at}|${last.id}` : null, total: totals?.total || 0, actors: totals?.actors || 0};
}

// ---- words ---------------------------------------------------------------------------------------------------------------------------
export const CHANGE_ROLE_LABEL: Record<string, [string, string]> = {
  main_admin: ['مدير النظام', 'System administrator'], manager: ['مدير المدرسة', 'School manager'], deputy: ['وكيل شؤون الطلاب', 'Student Affairs agent'],
  absence_officer: ['مسؤول الغياب', 'Absence officer'], bus_staff: ['طاقم النقل المدرسي', 'School transport staff'], parent: ['ولي أمر', 'Parent'], fushati_admin: ['مدير فسحتي', 'Cafeteria administrator'], fushati_agent: ['موظف المقصف', 'Cafeteria agent']
};
/** What each route does, and the operations of the routes that take an `op`. A route or operation not listed here is shown by its name. */
export const CHANGE_ROUTE_LABEL: Record<string, [string, string]> = {
  '/api/data': ['بيانات المدرسة', 'School data'], '/api/admin': ['إدارة النظام', 'System administration'], '/api/admin/students': ['تنظيف الطلاب', 'Student clean-up'],
  '/api/admin/restore': ['استعادة نسخة', 'Backup restore'], '/api/admin/holidays': ['إجازات المدارس', 'School holidays'], '/api/admin/bus-school-place': ['مكان المدرسة للنقل', 'School place for transport'], '/api/admin/fushati': ['إدارة فسحتي', 'Cafeteria administration'], '/api/admin/diagnostics': ['التشخيص والإصدارات', 'Diagnostics and releases'],
  '/api/account/profile': ['حساب المستخدم', 'User account'], '/api/fushati': ['فسحتي (المقصف)', 'Fushati (cafeteria)'], '/api/fushati/presence': ['حضور فسحتي', 'Cafeteria presence'],
  '/api/fushati/inventory': ['مخزون المقصف', 'Cafeteria stock'], '/api/fushati/subscription': ['اشتراك المقصف', 'Cafeteria subscription'], '/api/fushati/receipts': ['إيصالات التحويل', 'Transfer receipts'], '/api/fushati/topup': ['الشحن الإلكتروني', 'Online top-up'],
  '/api/inbox': ['الإشعارات', 'Notifications'], '/api/parents': ['حسابات أولياء الأمور', 'Parent accounts'], '/api/parent/password': ['كلمة مرور ولي الأمر', 'Parent password'], '/api/parent/email': ['بريد ولي الأمر', 'Parent e-mail'],
  '/api/parent/leave': ['استئذان ولي الأمر', 'Parent leave request'], '/api/parent/absence': ['عذر غياب ولي الأمر', 'Parent absence excuse'], '/api/parent/absence/file': ['مرفق إبلاغ الغياب', 'Absence notice attachment'], '/api/parent/bus': ['مكان صعود الحافلة', 'Bus pick-up place'], '/api/absence-notices': ['إبلاغات الغياب', 'Absence notices'], '/api/parent/activities': ['رد ولي الأمر على الأنشطة', 'Parent activity answer'], '/api/activity-offers': ['موافقات الأنشطة', 'Activity approvals'], '/api/parent/child-info': ['جهات الطوارئ وملاحظات ولي الأمر', 'Parent emergency contacts and notes'], '/api/child-info': ['ملاحظات الأسر', 'Family notes'], '/api/parent/complaints': ['شكاوى ولي الأمر', 'Parent complaints'], '/api/complaints': ['الشكاوى', 'Complaints'], '/api/parent/push': ['إشعارات هاتف ولي الأمر', 'Parent phone notifications'], '/api/leave': ['الاستئذان', 'Leave requests'], '/api/absence-officer': ['تحضير مسؤول الغياب', 'Absence officer roll'],
  '/api/absence-officers': ['مسؤولو الغياب', 'Absence officers'], '/api/bus': ['النقل المدرسي', 'School transport'], '/api/bus/documents': ['مستندات الحافلات والسائقين', 'Bus and driver papers'], '/api/bus/my-documents': ['مستنداتي الرقمية (السائق)', 'My digital papers (driver)'], '/api/bus/company': ['شركة النقل (صاحب النقل)', 'Transport company (owner)'], '/api/admin/bus-companies': ['شركات النقل المدرسي', 'School transport companies'], '/api/bus-staff': ['حسابات النقل المدرسي', 'School transport accounts'], '/api/bus-school': ['متابعة النقل المدرسي', 'School transport follow-up'], '/api/bus-device': ['قارئ الحافلة', 'Bus reader'], '/api/attendance-report': ['تقويم الحضور', 'Attendance calendar'], '/api/siblings': ['الإخوة', 'Siblings'],
  '/api/student-care': ['رعاية الطلاب', 'Student care'], '/api/student-care/import': ['استيراد الرعاية', 'Care import'], '/api/student-import': ['استيراد الطلاب', 'Student import'],
  '/api/student-movements': ['حركة الطلاب', 'Student movements'], '/api/school-work': ['أعمال المدرسة', 'School work'], '/api/reply-templates': ['قوالب الرد', 'Reply templates'],
  '/api/family': ['الحضانة والأفكار', 'Custody records and ideas'], '/api/parent/family': ['الحضانة والأفكار (ولي الأمر)', 'Parent custody record and ideas'], '/api/parent/family/file': ['مرفقات ولي الأمر', 'Parent attachments'],
  '/api/platform-papers': ['أوراق المنصة', 'Platform papers'], '/api/compatibility': ['سجل التوافق', 'Compatibility log'], '/api/evidence-file': ['مرفقات الشواهد', 'Evidence files'],
  '/api/visits': ['الزيارات', 'Visits'], '/api/visit': ['الزيارات', 'Visits'], '/api/visitors': ['بوابة الزوار', 'Visitor portal'], '/api/messages': ['الرسائل', 'Messages'],
  '/api/trip-cleanup': ['تنظيف الرحلات', 'Trip clean-up'], '/api/initial-import': ['الاستيراد الأولي', 'Initial import'], '/api/parents/service': ['خدمة أولياء الأمور', 'Parent service']
};
export const CHANGE_OP_LABEL: Record<string, [string, string]> = {
  '/api/data:student': ['إضافة أو تعديل طالب', 'Add or edit a student'], '/api/data:archive': ['أرشفة أو استعادة طالب', 'Archive or restore a student'],
  '/api/data:case': ['تسجيل حالة', 'Record a case'], '/api/data:case-edit': ['تعديل حالة', 'Edit a case'], '/api/data:case-delete': ['حذف حالة', 'Delete a case'],
  '/api/data:case-batch': ['تسجيل حالات دفعة واحدة', 'Record cases in a batch'], '/api/data:contact': ['تسجيل تواصل', 'Record a contact'], '/api/data:follow': ['متابعة حالة', 'Follow up a case'],
  '/api/data:absence-follow': ['متابعة غياب', 'Absence follow-up'], '/api/data:attendance': ['اعتماد حضور', 'Save attendance'], '/api/data:attendance-late': ['تسجيل تأخر', 'Record late arrival'],
  '/api/data:attendance-notification': ['إشعار حضور', 'Attendance notification'], '/api/data:attendance-roster-sync': ['تحديث قوائم الحضور', 'Refresh attendance rosters'],
  '/api/data:attendance-scan': ['مسح باركود حضور', 'Attendance barcode scan'], '/api/data:restore': ['استعادة نسخة احتياطية', 'Restore a backup'], '/api/data:settings': ['تعديل الإعدادات', 'Change settings'],
  '/api/data:school-start': ['بدء اليوم الدراسي', 'Start the school day'],
  '/api/admin:create-school': ['إنشاء مدرسة', 'Create a school'], '/api/admin:edit-school': ['تعديل مدرسة', 'Edit a school'], '/api/admin:delete-school': ['حذف مدرسة', 'Delete a school'],
  '/api/admin:create-deputy': ['إنشاء حساب وكيل', 'Create an agent account'], '/api/admin:create-manager': ['إنشاء حساب مدير مدرسة', 'Create a manager account'], '/api/admin:create-absence-officer': ['إنشاء حساب مسؤول غياب', 'Create an absence officer'],
  '/api/admin:create-bus-account': ['إنشاء حساب نقل مدرسي', 'Create a school transport account'], '/api/admin:set-bus-account-active': ['تفعيل أو إيقاف حساب نقل مدرسي', 'Switch a school transport account on or off'],
  '/api/admin:set-bus-account-password': ['تعيين كلمة سر لحساب نقل مدرسي', 'Set a password for a school transport account'], '/api/bus:set-staff-password': ['تعيين كلمة سر لسائق أو مرافق', 'Set a driver\'s or escort\'s password'], '/api/bus:rename-staff': ['تعديل اسم سائق أو مرافق', 'Rename a driver or escort'], '/api/bus:move-bus': ['نقل حافلة إلى مدرسة أخرى', 'Move a bus to another school'], '/api/bus:move-driver': ['نقل سائق إلى مدرسة أخرى', 'Move a driver to another school'], '/api/bus:set-staff-login': ['تغيير رقم دخول سائق أو مرافق', 'Change a driver\'s or escort\'s sign-in number'], '/api/bus:delete-staff': ['حذف حساب سائق أو مرافق', 'Delete a driver\'s or escort\'s account'], '/api/bus-staff:set-password': ['تعيين كلمة سر لحساب نقل مدرسي', 'Set a password for a school transport account'],
  '/api/admin:edit-deputy': ['تعديل حساب وكيل', 'Edit an agent account'], '/api/admin:edit-account': ['تعديل حساب', 'Edit an account'], '/api/admin:delete-account': ['حذف حساب', 'Delete an account'],
  '/api/admin:delete-parent': ['حذف حساب ولي أمر', 'Delete a parent account'], '/api/admin:delete-record': ['حذف سجل', 'Delete a record'], '/api/admin:resend-account': ['إعادة إرسال دعوة', 'Resend an invitation'],
  '/api/admin:resend-deputy': ['إعادة إرسال دعوة', 'Resend an invitation'], '/api/admin:reset-deputy': ['إعادة تعيين كلمة مرور', 'Reset a password'], '/api/admin:switch-school': ['الدخول إلى مدرسة بصلاحية المدير', 'Open a school as administrator'],
  '/api/admin:update-admin-security': ['تغيير بريد أو كلمة مرور مدير النظام', 'Change administrator e-mail or password'],
  '/api/account/profile:name': ['تعديل الاسم', 'Change name'],
  '/api/account/profile:password': ['تغيير كلمة المرور', 'Change password'], '/api/account/profile:email': ['تغيير البريد الإلكتروني', 'Change e-mail'], '/api/account/profile:signout-all': ['إنهاء كل الجلسات', 'Sign out everywhere'],
  '/api/fushati:change-password': ['تغيير كلمة المرور', 'Change password'], '/api/fushati:purchase': ['عملية بيع', 'A sale'], '/api/fushati:stock-adjust': ['تعديل مخزون', 'Stock adjustment'],
  '/api/fushati:create-cafeteria': ['إنشاء مقصف', 'Create a cafeteria'], '/api/fushati:edit-cafeteria': ['تعديل مقصف', 'Edit a cafeteria'], '/api/fushati:delete-cafeteria': ['حذف مقصف', 'Delete a cafeteria'],
  '/api/fushati:create-user': ['إنشاء مستخدم مقصف', 'Create a cafeteria user'], '/api/fushati:edit-user': ['تعديل مستخدم مقصف', 'Edit a cafeteria user'], '/api/fushati:delete-user': ['حذف مستخدم مقصف', 'Delete a cafeteria user'],
  '/api/fushati:reset-user': ['إعادة تعيين مستخدم مقصف', 'Reset a cafeteria user'], '/api/fushati:review-transfer': ['مراجعة حوالة', 'Review a transfer'], '/api/fushati:set-daily-limit': ['تعديل الحد اليومي', 'Change the daily limit'],
  '/api/fushati:create-menu': ['إضافة صنف', 'Add a menu item'], '/api/fushati:edit-menu': ['تعديل صنف', 'Edit a menu item'], '/api/fushati:delete-menu': ['حذف صنف', 'Delete a menu item'],
  '/api/inbox:send-announcement': ['إرسال إعلان', 'Send an announcement'], '/api/inbox:send-student': ['إرسال إشعار عن طالب', 'Send a student notice'], '/api/inbox:withdraw': ['سحب إشعار', 'Withdraw a notice'],
  '/api/parents:activate': ['تفعيل حساب ولي أمر', 'Activate a parent account'], '/api/parents:disable': ['إيقاف حساب ولي أمر', 'Disable a parent account'],
  '/api/siblings:link': ['ربط إخوة', 'Link siblings'], '/api/siblings:unlink': ['فك ربط إخوة', 'Unlink siblings'],
  '/api/attendance-report:calendar': ['حفظ تقويم الحضور', 'Save the attendance calendar'], '/api/attendance-report:reset-calendar': ['إعادة تقويم الحضور', 'Reset the attendance calendar']
};
/** «ما الذي حدث»: the operation's name, else the route's name with the operation, else the raw action. */
export function changeLabel(action: string, language: 'ar' | 'en' = 'ar'): string {
  const index = language === 'en' ? 1 : 0;
  if (CHANGE_OP_LABEL[action]) return CHANGE_OP_LABEL[action][index];
  const colon = action.indexOf(':');
  const path = colon < 0 ? action : action.slice(0, colon), op = colon < 0 ? '' : action.slice(colon + 1);
  const route = CHANGE_ROUTE_LABEL[path]?.[index];
  return route ? (op ? `${route} · ${op}` : route) : action;
}
