// Push notifications for parents (docs/PUSH-NOTIFICATIONS.md).
//
// The rules and the sender in one place. A parent's phone registers its token once (app/api/parent/push): an iPhone's Apple token or an Android
// phone's Firebase token. When the school writes something a parent should see (a notice from Student Affairs, the answer to a leave request, an
// announcement, a child marked absent) the site asks the private relay (scripts/smtp-relay.mjs, the same local process that sends the invitation
// e-mails) to hand a short message to Apple (iPhones) or to Firebase Cloud Messaging (Android). The relay holds the Apple key and the Google
// service account; the website never sees either. Every function that sends is best-effort: a push that cannot be sent never fails the work it
// reports (the notice, the answer, the attendance), and it never throws.
//
// What a push says is kept short on purpose. A lock screen can be read by anybody holding the phone, so a push never carries a child's name,
// the reason for an absence or the text of a notice: it says that something is waiting and which kind, and the details are inside the app.
// The one phone rule, copied here on purpose: this file is reached by routes whose tests load modules one by one without file extensions, and it is
// also loaded directly by scripts/test-push.mjs, so it imports nothing. scripts/test-push.mjs checks that it gives the same answer as lib/parent-view.ts.
export function pushPhone(v: unknown): string {
  if (typeof v !== 'string') return '';
  const p = v.replace(/[٠-٩]/g, (x) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[۰-۹]/g, (x) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).replace(/[\s()+-]/g, '').replace(/^00966|^966/, '0');
  return /^05\d{8}$/.test(p) ? p : '';
}

export const PUSH_LIMITS = {devicesPerParent: 8, perSend: 400, lookup: 50, keepSentDays: 14, relayTimeoutMs: 5000, broadcastPages: 25} as const;
export type PushEnvironment = 'production' | 'sandbox';
export type PushPlatform = 'ios' | 'android';
export type PushKind = 'notice' | 'leave' | 'announcement' | 'absence';
export type PushMessage = {title: string; body: string; kind: PushKind; notificationId?: string; /** How long Apple or Firebase keep the alert for a phone that cannot be reached (30 s to a day); the relay's half a day when empty. */ ttlSec?: number};
export type PushResult = {devices: number; sent: number; removed: number; failed: number};
export type PushEnv = {DB?: D1Database; KHOTWA_PUSH_RELAY_URL?: string; KHOTWA_SMTP_RELAY_URL?: string; KHOTWA_SMTP_RELAY_TOKEN?: string};

const NOTHING: PushResult = {devices: 0, sent: 0, removed: 0, failed: 0};

/**
 * A phone's push token, by platform.
 *   ios       Apple's device token: 32 bytes written as hex today (64 characters); the longer limit leaves room if Apple makes it longer. Stored lower-case.
 *   android   a Firebase Cloud Messaging registration token: letters, digits, '-', '_' and ':' (about 150 to 300 characters today; the limits leave
 *             room). It is case-sensitive, so it is stored exactly as the phone sent it (only trimmed).
 */
export function cleanDeviceToken(value: unknown, platform: PushPlatform = 'ios'): string | null {
  if (typeof value !== 'string') return null;
  if (platform === 'android') {
    const token = value.trim();
    return /^[A-Za-z0-9_:-]{32,1024}$/.test(token) ? token : null;
  }
  const token = value.trim().toLowerCase();
  return /^[0-9a-f]{64,200}$/.test(token) ? token : null;
}
export const isPushEnvironment = (value: unknown): value is PushEnvironment => value === 'production' || value === 'sandbox';
export const isPushPlatform = (value: unknown): value is PushPlatform => value === 'ios' || value === 'android';
/** The app version is only shown to the administrator when something goes wrong; it is plain, short and never trusted. */
export const cleanAppVersion = (value: unknown): string => (typeof value === 'string' ? value.replace(/[^0-9A-Za-z._-]/g, '').slice(0, 20) : '');

// ---- what each push says ----------------------------------------------------------------------------------------------------------------

const OPEN = 'افتح تطبيق خطوة للاطلاع على التفاصيل.';
/** Student Affairs wrote to the parent. Every category gets the same words: a lock screen must not say "behaviour" or "health" about a child. */
export function noticePush(notificationId?: string): PushMessage {
  return {title: 'إشعار من المدرسة', body: `لديك إشعار جديد من المدرسة. ${OPEN}`, kind: 'notice', notificationId};
}
export function leavePush(notificationId?: string): PushMessage {
  return {title: 'طلب الاستئذان', body: `تم الرد على طلب الاستئذان. ${OPEN}`, kind: 'leave', notificationId};
}
/** A trip or activity waits for the parent's answer. It names no child and no place; the kind stays «notice» so the app opens the inbox. */
export function activityPush(notificationId?: string): PushMessage {
  return {title: 'رحلة أو نشاط', body: `لديك نشاط بانتظار موافقتك. ${OPEN}`, kind: 'notice', notificationId};
}
/** The school replied on a complaint, or changed its state. It names no child and says nothing about what happened; the kind stays «notice» so the app opens the inbox. */
export function complaintPush(notificationId?: string): PushMessage {
  return {title: 'الشكاوى', body: `لديك تحديث على شكوى. ${OPEN}`, kind: 'notice', notificationId};
}
/**
 * A child boarded or left the school bus. It says which, and not who or when: a lock screen names no child (the rule above). The details (the name, the bus, the
 * stop, the time) are in the inbox. The kind stays «notice» so the app opens the inbox, on the notice itself.
 */
export type BusPushEvent = 'board' | 'alight' | 'correction' | 'wrong' | 'late' | 'breakdown' | 'near' | 'door' | 'here' | 'arrived' | 'offSchool';
const BUS_PUSH_TEXT: Record<BusPushEvent, string> = {
  board: 'صعد أحد أبنائك إلى الحافلة.',
  alight: 'نزل أحد أبنائك من الحافلة.',
  correction: 'لديك تصحيح على تسجيل الحافلة.',
  // Said at once and plainly, and still without a name: «a child tried a bus that is not his», «a bus is late», «a bus broke down» (the inbox has which child and which bus).
  wrong: 'تنبيه: حاول أحد أبنائك ركوب حافلة ليست حافلته.',
  late: 'حافلة أحد أبنائك متأخرة عن موعدها.',
  breakdown: 'تعطّلت حافلة أحد أبنائك.',
  // The journey: the bus is in the neighbourhood, it is about thirty seconds from the stop, and the child got off at the school (confirmed by where the bus was) or when it was far from it.
  near: 'وصلت حافلة أحد أبنائك إلى الحي.',
  door: 'ستصل حافلة أحد أبنائك بعد نحو 30 ثانية.',
  here: 'وصلت حافلة أحد أبنائك إلى نقطته الآن.',
  arrived: 'وصل أحد أبنائك إلى المدرسة ونزل من الحافلة.',
  offSchool: 'تنبيه: نزل أحد أبنائك من الحافلة وهي ليست عند المدرسة.',
};
/**
 * How long a bus alert is worth reading when the phone cannot be reached at the moment (switched off, no signal): Apple and Firebase keep it and hand it over when the phone is back,
 * but «the bus is at your stop» an hour later is only noise, so the alerts about where the bus is now expire in minutes. Everything that happened (he boarded, he got off, a breakdown, a
 * correction, a wrong bus) is still true hours later and keeps the relay's half a day.
 */
export const BUS_PUSH_TTL_SEC: Partial<Record<BusPushEvent, number>> = {near: 30 * 60, door: 5 * 60, here: 5 * 60};
export function busPush(event: BusPushEvent, notificationId?: string): PushMessage {
  const ttlSec = BUS_PUSH_TTL_SEC[event];
  return {title: 'الحافلة المدرسية', body: `${BUS_PUSH_TEXT[event]} ${OPEN}`, kind: 'notice', notificationId, ...(ttlSec ? {ttlSec} : {})};
}
export function announcementPush(notificationId?: string): PushMessage {
  return {title: 'إعلان جديد', body: `لديك إعلان جديد من خطوة. ${OPEN}`, kind: 'announcement', notificationId};
}
/** Said plainly because it is what a parent wants to know at once; it still names no child. */
export function absencePush(): PushMessage {
  return {title: 'الحضور والغياب', body: `تم تسجيل غياب أحد أبنائك اليوم. ${OPEN}`, kind: 'absence'};
}

// ---- the relay --------------------------------------------------------------------------------------------------------------------------

/** Where the relay's push door is: set on its own, or next to the mail door of the same private relay. Nothing is sent when neither is set. */
export function pushRelayUrl(env: PushEnv): string | null {
  const own = env.KHOTWA_PUSH_RELAY_URL;
  if (own && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/internal\/push$/.test(own)) return own;
  const mail = env.KHOTWA_SMTP_RELAY_URL;
  if (mail && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/internal\/mail$/.test(mail)) return mail.replace(/\/internal\/mail$/, '/internal/push');
  return null;
}

type Device = {token: string; environment: PushEnvironment; platform: PushPlatform};
type DeviceResult = {token: string; status: 'sent' | 'gone' | 'failed'};

const placeholders = (count: number) => Array.from({length: count}, () => '?').join(',');

/** The phones (of the ones asked about) that have at least one switched-on device. */
export async function phonesWithDevices(db: D1Database, phones: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const list = [...new Set(phones.filter(Boolean))];
  for (let index = 0; index < list.length; index += PUSH_LIMITS.lookup) {
    const part = list.slice(index, index + PUSH_LIMITS.lookup);
    const rows = (await db.prepare(`SELECT DISTINCT parent_phone FROM khotwa_push_devices WHERE disabled_at IS NULL AND parent_phone IN (${placeholders(part.length)})`).bind(...part).all<{parent_phone: string}>()).results;
    for (const row of rows) found.add(row.parent_phone);
  }
  return found;
}

/** Hand one batch of devices to the relay and switch off the ones Apple or Firebase says are gone. Never throws. */
async function deliver(env: PushEnv, devices: readonly Device[], message: PushMessage): Promise<PushResult> {
  try {
    const url = pushRelayUrl(env);
    const db = env.DB;
    const token = env.KHOTWA_SMTP_RELAY_TOKEN;
    if (!url || !db || !token || !devices.length) return NOTHING;
    const answer = await fetch(url, {
      method: 'POST',
      headers: {'content-type': 'application/json', 'x-khotwa-relay-token': token},
      body: JSON.stringify({devices, message: {title: message.title, body: message.body, kind: message.kind, notificationId: message.notificationId ?? '', ...(message.ttlSec ? {ttlSec: message.ttlSec} : {})}}),
      signal: AbortSignal.timeout(PUSH_LIMITS.relayTimeoutMs),
    });
    if (!answer.ok) return {...NOTHING, devices: devices.length, failed: devices.length};
    const data = (await answer.json()) as {results?: DeviceResult[]};
    const results = Array.isArray(data.results) ? data.results : [];
    const gone = results.filter((result) => result.status === 'gone' && typeof result.token === 'string').map((result) => result.token);
    if (gone.length) {
      const now = new Date().toISOString();
      for (let index = 0; index < gone.length; index += PUSH_LIMITS.lookup) {
        const part = gone.slice(index, index + PUSH_LIMITS.lookup);
        await db.prepare(`UPDATE khotwa_push_devices SET disabled_at = ? WHERE token IN (${placeholders(part.length)})`).bind(now, ...part).run();
      }
    }
    return {
      devices: devices.length,
      sent: results.filter((result) => result.status === 'sent').length,
      removed: gone.length,
      failed: results.filter((result) => result.status === 'failed').length,
    };
  } catch (error) {
    console.error('khotwa_push_failed', error instanceof Error ? error.name : 'unknown');
    return NOTHING;
  }
}

/**
 * Send one message to every switched-on device of the given parents (by phone). Best-effort: it returns what happened and never throws.
 * A device Apple or Firebase says is gone is switched off, so it is not tried again.
 */
export async function sendPush(env: PushEnv, phones: readonly string[], message: PushMessage): Promise<PushResult> {
  try {
    const db = env.DB;
    if (!db || !pushRelayUrl(env) || !phones.length) return NOTHING;
    const devices: Device[] = [];
    const list = [...new Set(phones.filter(Boolean))];
    for (let index = 0; index < list.length && devices.length < PUSH_LIMITS.perSend; index += PUSH_LIMITS.lookup) {
      const part = list.slice(index, index + PUSH_LIMITS.lookup);
      const rows = (await db.prepare(`SELECT token, environment, platform FROM khotwa_push_devices WHERE disabled_at IS NULL AND parent_phone IN (${placeholders(part.length)}) ORDER BY last_seen_at DESC LIMIT ?`).bind(...part, PUSH_LIMITS.perSend - devices.length).all<Device>()).results;
      devices.push(...rows);
    }
    return await deliver(env, devices, message);
  } catch (error) {
    console.error('khotwa_push_failed', error instanceof Error ? error.name : 'unknown');
    return NOTHING;
  }
}

/** Every switched-on device of the parents of the given schools (all schools when none is named), in pages of PUSH_LIMITS.perSend. */
export async function broadcastPush(env: PushEnv, schoolIds: readonly string[], message: PushMessage): Promise<PushResult> {
  const total: PushResult = {devices: 0, sent: 0, removed: 0, failed: 0};
  try {
    const db = env.DB;
    if (!db || !pushRelayUrl(env)) return total;
    const scope = schoolIds.length ? ` AND parent_phone IN (SELECT phone FROM khotwa_parent_memberships WHERE enabled = 1 AND school_id IN (${placeholders(schoolIds.length)}))` : '';
    let after = '';
    for (let page = 0; page < PUSH_LIMITS.broadcastPages; page++) {
      const rows = (await db.prepare(`SELECT token, environment, platform FROM khotwa_push_devices WHERE disabled_at IS NULL AND token > ?${scope} ORDER BY token LIMIT ?`).bind(after, ...schoolIds, PUSH_LIMITS.perSend).all<Device>()).results;
      if (!rows.length) break;
      const result = await deliver(env, rows, message);
      total.devices += result.devices; total.sent += result.sent; total.removed += result.removed; total.failed += result.failed;
      after = rows[rows.length - 1].token;
      if (rows.length < PUSH_LIMITS.perSend) break;
    }
  } catch (error) {
    console.error('khotwa_push_failed', error instanceof Error ? error.name : 'unknown');
  }
  return total;
}

/** The day's alert for one child is sent once: true for the first caller, false for every later one. */
export async function claimOnce(db: D1Database, key: string): Promise<boolean> {
  const done = await db.prepare('INSERT OR IGNORE INTO khotwa_push_sent(dedupe_key, created_at) VALUES(?, ?)').bind(key, new Date().toISOString()).run();
  return done.meta.changes === 1;
}

export const sentKey = (schoolId: string, studentId: string, day: string): string => `absent:${schoolId}:${studentId}:${day}`;

/**
 * Tell the parents of children newly marked absent TODAY. `tenant` is the school's own database (the parents' phones are on the student records),
 * `studentIds` are the children whose mark just became "absent". A child is announced once per day, and only to a parent who has a device.
 * Best-effort, like every push: it never throws and never delays the save by more than the relay's time limit.
 */
export async function pushAbsences(env: PushEnv, tenant: D1Database, input: {schoolId: string; day: string; today: string; studentIds: readonly string[]}): Promise<PushResult> {
  try {
    const db = env.DB;
    if (!db || !pushRelayUrl(env) || input.day !== input.today || !input.studentIds.length) return NOTHING;
    const phoneOf = new Map<string, string>();
    const ids = [...new Set(input.studentIds)].slice(0, 500);
    for (let index = 0; index < ids.length; index += PUSH_LIMITS.lookup) {
      const part = ids.slice(index, index + PUSH_LIMITS.lookup);
      const rows = (await tenant.prepare(`SELECT id, phone FROM students WHERE active = 1 AND id IN (${placeholders(part.length)})`).bind(...part).all<{id: string; phone: string}>()).results;
      for (const row of rows) {
        const phone = pushPhone(row.phone);
        if (phone) phoneOf.set(row.id, phone);
      }
    }
    const reachable = await phonesWithDevices(db, [...phoneOf.values()]);
    const phones = new Set<string>();
    for (const [studentId, phone] of phoneOf) {
      if (!reachable.has(phone)) continue;
      if (await claimOnce(db, sentKey(input.schoolId, studentId, input.day))) phones.add(phone);
    }
    return phones.size ? await sendPush(env, [...phones], absencePush()) : NOTHING;
  } catch (error) {
    console.error('khotwa_push_absence_failed', error instanceof Error ? error.name : 'unknown');
    return NOTHING;
  }
}
