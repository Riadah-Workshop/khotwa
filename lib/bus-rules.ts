// School buses: the rules, with no database. The routes and the apps' tests load this file on its own (docs/SCHOOL-BUS.md).
//
// The idea in one paragraph. A trip is one run of a route on one day. Every child on the route is either waiting, on the bus, off the bus or
// marked «not riding today» (with the reason). Every change is a row in an evidence log that is never edited; a mistake is taken back by another
// row. A trip can be closed only when nobody is on the bus, nobody is unaccounted for, and the driver has scanned the sticker behind the bus
// after the last change, which makes the driver walk to the back of the bus. That is how a child is not forgotten, and how the driver can show
// afterwards what was done and when.
//
// What is NOT here: the database (lib/bus-data.ts), the signed card and sticker codes (lib/bus-card.ts) and the push wording (lib/push.ts).
import {cleanPlainText} from './plain-text.ts';

// ---- who works with the buses ---------------------------------------------------------------------------------------------------------

export const BUS_KINDS = ['owner', 'operator', 'driver', 'escort'] as const;
export type BusKind = (typeof BUS_KINDS)[number];
export const isBusKind = (value: unknown): value is BusKind => typeof value === 'string' && (BUS_KINDS as readonly string[]).includes(value);
export const KIND_LABELS: Record<BusKind, {ar: string; en: string}> = {
  owner: {ar: 'صاحب النقل المدرسي', en: 'Transport owner'},
  operator: {ar: 'مدير العمليات', en: 'Operations manager'},
  driver: {ar: 'سائق', en: 'Driver'},
  escort: {ar: 'مرافق', en: 'Escort'},
};
/** What the invitation e-mail and the screens call each kind: «تم تعيينك <this> في <school>». */
export const KIND_POSITION: Record<BusKind, string> = {owner: 'صاحب النقل المدرسي', operator: 'مدير عمليات النقل المدرسي', driver: 'سائق الحافلة', escort: 'مرافق الحافلة'};
/** The driver and the escort run a bus's trips; the operator (the operations manager) sets everything up and watches. */
export const runsTrips = (kind: BusKind): boolean => kind === 'driver' || kind === 'escort';
/**
 * The transport's office: the owner, who is above the operations manager, and the operations manager himself. Both set the buses up and watch them and neither runs a trip; only
 * the owner (and the system administrator inside the school) makes the operations manager, sets the monthly fee and sees the money.
 */
export const isOffice = (kind: BusKind): boolean => kind === 'owner' || kind === 'operator';

export const DIRECTIONS = ['to_school', 'from_school'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export const isDirection = (value: unknown): value is Direction => value === 'to_school' || value === 'from_school';
export const DIRECTION_LABELS: Record<Direction, {ar: string; en: string}> = {
  to_school: {ar: 'ذهاب إلى المدرسة', en: 'To school'},
  from_school: {ar: 'عودة من المدرسة', en: 'From school'},
};

export const BUS_LIMITS = {
  staffPerSchool: 100, buses: 60, routesPerBus: 4, stopsPerRoute: 40, ridersPerRoute: 100, devicesPerBus: 3, crewPerBus: 6,
  name: {min: 2, max: 60}, person: {min: 3, max: 100}, plate: 20, note: 120, reason: 200, search: 60, history: 200, schoolList: 50,
} as const;

/** How long after the bus reaches a stop the system looks at who has not used the card yet. */
export const DWELL_MINUTES = 3;
/** The same card shown again within this many seconds is the same boarding, not a leaving. */
export const DOUBLE_SCAN_SECONDS = 60;
/** What is believed of a time the phone or the reader says: a little in the future, or too old, is not believed (the server's clock is used). */
export const EVENT_TIME = {futureMs: 5 * 60_000, lateMs: 5 * 60_000, oldestMs: 24 * 3600_000} as const;
/** A reader or a phone may send this many boardings and leavings a minute; more is a fault or an attack. */
export const EVENTS_PER_MINUTE = 90;
/** A notice to a parent that could not be sent is tried again this many times, for this long. */
export const NOTICE_RETRY = {attempts: 5, windowMs: 2 * 3600_000, perSweep: 20} as const;

// ---- what people type -----------------------------------------------------------------------------------------------------------------

/** A name or a label: plain text on one line, at least `min` and at most `max` characters, else null. */
export function cleanLabel(value: unknown, min: number, max: number): string | null {
  const text = cleanPlainText(value, max * 2).replace(/\s+/g, ' ').trim().slice(0, max);
  return text.length >= min ? text : null;
}
export const cleanPlate = (value: unknown): string => cleanPlainText(value, BUS_LIMITS.plate * 2).replace(/\s+/g, ' ').trim().slice(0, BUS_LIMITS.plate);
export const validClock = (value: unknown): value is string => typeof value === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);

// ---- the sign-in number of a driver or an escort ---------------------------------------------------------------------------------------

/**
 * A driver or an escort has no e-mail: the person signs in with the national ID (ten digits starting with 1) or the residence number (ten digits
 * starting with 2) and a password the school chose. Kept as «iqama:<10 digits>», the form the cafeteria staff's national ID has
 * (lib/fushati/identifiers.ts), so one lookup key serves the sign-in and the sign-in lock. Anything else, a mobile number included, is null.
 */
export function busLoginIdentifier(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const digits = value
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[\s-]/g, '');
  return /^[12]\d{9}$/.test(digits) ? 'iqama:' + digits : null;
}
/** What is kept in the account's e-mail column when it has none: not an address (no «@»), so no message is ever sent to it and nobody can use it to reset a password. */
export const busLoginEmail = (identifier: string): string => 'bus:' + identifier.slice('iqama:'.length);
/** Is this account e-mail the stand-in of an account that signs in with a number? */
export const isBusLoginEmail = (email: unknown): email is string => typeof email === 'string' && /^bus:[12]\d{9}$/.test(email);
/**
 * What is kept in the e-mail column of a LINK (the account a company's person has in each other school he works in, lib/bus-companies.ts): not an address (no «@»), so nothing is ever
 * sent to it, and different for every person and school, as the column must be.
 */
export const busLinkEmail = (personId: string, schoolId: string): string => `bus-link:${personId}:${schoolId}`;
export const isBusLinkEmail = (email: unknown): email is string => typeof email === 'string' && email.startsWith('bus-link:');
/** The number as a person may see it in a list: the last four digits only. */
export const maskBusLogin = (identifier: string): string => (/^iqama:[12]\d{9}$/.test(identifier) ? '\u2022\u2022\u2022\u2022\u2022\u2022' + identifier.slice(-4) : '');
/** The same for the stand-in e-mail (the change log and the like keep an e-mail; they must not keep the whole number). */
export const maskBusLoginEmail = (email: string): string => (isBusLoginEmail(email) ? 'bus:\u2022\u2022\u2022\u2022\u2022\u2022' + email.slice(-4) : email);

/** A place, from a phone: both numbers or neither. Rounded to five decimals (about a metre); a place outside the earth is refused. */
export function cleanPlace(lat: unknown, lng: unknown): {ok: true; place: {lat: number; lng: number} | null} | {ok: false} {
  const none = (value: unknown) => value === undefined || value === null || value === '';
  if (none(lat) && none(lng)) return {ok: true, place: null};
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return {ok: false};
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return {ok: false};
  const round = (n: number) => Math.round(n * 1e5) / 1e5;
  return {ok: true, place: {lat: round(lat), lng: round(lng)}};
}

export const MANUAL_REASONS = ['card_forgotten', 'card_damaged', 'device_down', 'other'] as const;
export const SKIP_REASONS = ['absent', 'with_parent', 'other'] as const;
export const VOID_REASONS = ['wrong_child', 'double_scan', 'wrong_bus', 'other'] as const;
export const REASON_LABELS: Record<string, {ar: string; en: string}> = {
  card_forgotten: {ar: 'نسي البطاقة', en: 'Forgot the card'},
  card_damaged: {ar: 'البطاقة تالفة', en: 'Card damaged'},
  device_down: {ar: 'عطل في الجهاز أو الكاميرا', en: 'Reader or camera not working'},
  absent: {ar: 'لم يحضر', en: 'Did not come'},
  with_parent: {ar: 'مع ولي الأمر', en: 'With the parent'},
  wrong_child: {ar: 'مسح طالب خطأ', en: 'Wrong child scanned'},
  double_scan: {ar: 'مسح مكرر', en: 'Scanned twice'},
  wrong_bus: {ar: 'أُنزل لأنه في الباص الخطأ', en: 'Taken off: the wrong bus'},
  other: {ar: 'سبب آخر', en: 'Other'},
};
const REASON_CODES = {manual: MANUAL_REASONS, skip: SKIP_REASONS, void: VOID_REASONS} as const;
/** The reason a person gives for a manual entry, a «not riding today» or a taken-back row: a code from the list, and a note (required for «other»). */
export function eventReason(kind: keyof typeof REASON_CODES, code: unknown, note: unknown): {ok: true; reason: string} | {ok: false; problem: 'reason' | 'note'} {
  if (typeof code !== 'string' || !(REASON_CODES[kind] as readonly string[]).includes(code)) return {ok: false, problem: 'reason'};
  const text = cleanPlainText(note, BUS_LIMITS.note * 2).replace(/\s+/g, ' ').trim().slice(0, BUS_LIMITS.note);
  if (code === 'other' && text.length < 3) return {ok: false, problem: 'note'};
  return {ok: true, reason: text ? `${code}: ${text}` : code};
}
/** The two parts of a stored reason. */
export function reasonParts(reason: string): {code: string; note: string} {
  const at = reason.indexOf(': ');
  return at < 0 ? {code: reason, note: ''} : {code: reason.slice(0, at), note: reason.slice(at + 2)};
}
export const reasonText = (reason: string, en = false): string => {
  const {code, note} = reasonParts(reason);
  const label = REASON_LABELS[code]?.[en ? 'en' : 'ar'] ?? code;
  return note ? `${label}: ${note}` : label;
};

// ---- the evidence ---------------------------------------------------------------------------------------------------------------------

export type EventKind = 'board' | 'alight' | 'skip' | 'void';
export type EventMethod = 'qr' | 'device' | 'manual' | 'system';
/** One row of the evidence log, as the rules read it. `stopId` '' is the school. */
export type TripEvent = {
  id: string; kind: EventKind; studentId: string; stopId: string; method: EventMethod; reason: string; voidsEventId: string; flags: string;
  occurredAt: string; receivedAt: string; actorName: string;
};
const byTime = (a: TripEvent, b: TripEvent) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** What stands: a row that was taken back, and the row that took it back, are both left out. In order of time. */
export function effectiveEvents(events: readonly TripEvent[]): TripEvent[] {
  const taken = new Set(events.filter((event) => event.kind === 'void').map((event) => event.voidsEventId));
  return events.filter((event) => event.kind !== 'void' && !taken.has(event.id)).sort(byTime);
}

export type RiderStatus = 'pending' | 'on_bus' | 'off' | 'skipped';
/** Where each child stands now: the last standing row of the child decides. */
export function statusesOf(effective: readonly TripEvent[]): Map<string, RiderStatus> {
  const out = new Map<string, RiderStatus>();
  for (const event of effective) out.set(event.studentId, event.kind === 'board' ? 'on_bus' : event.kind === 'alight' ? 'off' : 'skipped');
  return out;
}

export type TripRider = {studentId: string; studentName: string; grade: string; classroom: string; stopId: string};
export type TripStop = {stopId: string; seq: number; name: string; arrivedAt: string};
export type RiderRow = TripRider & {status: RiderStatus; lastAt: string; method: EventMethod | ''; flags: string; onList: boolean};
export type TripCounts = {riders: number; pending: number; onBus: number; off: number; skipped: number; extras: number};

/** The trip's list of children with where each stands, and the children who were scanned though they are not on the list (another bus, a friend). */
export function tripState(riders: readonly TripRider[], effective: readonly TripEvent[], names: ReadonlyMap<string, string> = new Map()): {rows: RiderRow[]; counts: TripCounts} {
  const statuses = statusesOf(effective);
  const last = new Map<string, TripEvent>();
  for (const event of effective) last.set(event.studentId, event);
  const listed = new Set(riders.map((rider) => rider.studentId));
  const row = (rider: TripRider, onList: boolean): RiderRow => {
    const event = last.get(rider.studentId);
    return {...rider, status: statuses.get(rider.studentId) ?? 'pending', lastAt: event?.occurredAt ?? '', method: event?.method ?? '', flags: event?.flags ?? '', onList};
  };
  const rows = riders.map((rider) => row(rider, true));
  for (const [studentId] of statuses) {
    if (!listed.has(studentId)) rows.push(row({studentId, studentName: names.get(studentId) ?? '', grade: '', classroom: '', stopId: ''}, false));
  }
  const counts: TripCounts = {riders: riders.length, pending: 0, onBus: 0, off: 0, skipped: 0, extras: rows.filter((r) => !r.onList).length};
  for (const r of rows) {
    if (r.status === 'pending') counts.pending += 1;
    else if (r.status === 'on_bus') counts.onBus += 1;
    else if (r.status === 'off') counts.off += 1;
    else counts.skipped += 1;
  }
  return {rows, counts};
}

export type ScanWish = 'board' | 'alight' | 'toggle';
export const isScanWish = (value: unknown): value is ScanWish => value === 'board' || value === 'alight' || value === 'toggle';

/**
 * What a scan means for this child now. «Board» when he is already on the bus, or «leave» when he is already off, is refused (the card was shown
 * twice). A leaving with no boarding before it is accepted and marked, because the reader may have missed the boarding; the child is off the bus.
 * «Toggle» (one reader for both) boards a child who is not on the bus and takes off one who is.
 */
export function scanDecision(status: RiderStatus, wish: ScanWish): {ok: true; kind: 'board' | 'alight'; flags: string[]} | {ok: false; problem: 'already_on_bus' | 'already_off'} {
  if (wish === 'board') return status === 'on_bus' ? {ok: false, problem: 'already_on_bus'} : {ok: true, kind: 'board', flags: []};
  if (wish === 'alight') {
    if (status === 'on_bus') return {ok: true, kind: 'alight', flags: []};
    if (status === 'off') return {ok: false, problem: 'already_off'};
    return {ok: true, kind: 'alight', flags: ['no_board_record']};
  }
  return status === 'on_bus' ? {ok: true, kind: 'alight', flags: []} : {ok: true, kind: 'board', flags: []};
}

/** The child's last standing card or reader scan, when it was this recent: the same card shown again is not a new event. */
export function recentScan(effective: readonly TripEvent[], studentId: string, nowMs: number): TripEvent | null {
  for (let index = effective.length - 1; index >= 0; index -= 1) {
    const event = effective[index];
    if (event.studentId !== studentId || (event.kind !== 'board' && event.kind !== 'alight')) continue;
    if ((event.method === 'qr' || event.method === 'device') && Math.abs(nowMs - Date.parse(event.occurredAt)) <= DOUBLE_SCAN_SECONDS * 1000) return event;
    return null;
  }
  return null;
}

/**
 * When it happened. A phone that was offline sends the time of the scan: it is believed when it is not in the future (beyond a few minutes) and not older
 * than a day, and marked «late_upload» when it reached the server more than a few minutes after. Anything else uses the server's clock and is marked.
 */
export function eventTime(deviceAt: unknown, nowMs: number): {occurredAt: string; deviceAt: string; flags: string[]} {
  const now = new Date(nowMs).toISOString();
  if (typeof deviceAt !== 'string' || !deviceAt) return {occurredAt: now, deviceAt: '', flags: []};
  const at = Date.parse(deviceAt);
  if (!Number.isFinite(at)) return {occurredAt: now, deviceAt: '', flags: ['clock_skew']};
  const said = new Date(at).toISOString();
  if (at > nowMs + EVENT_TIME.futureMs || at < nowMs - EVENT_TIME.oldestMs) return {occurredAt: now, deviceAt: said, flags: ['clock_skew']};
  return {occurredAt: said, deviceAt: said, flags: nowMs - at > EVENT_TIME.lateMs ? ['late_upload'] : []};
}
export const joinFlags = (...lists: readonly (readonly string[])[]): string => [...new Set(lists.flat())].join(',');
export const splitFlags = (flags: string): string[] => (flags ? flags.split(',').filter(Boolean) : []);

// ---- the stops ------------------------------------------------------------------------------------------------------------------------

/** Where a child boards and where he leaves, for the way the route goes. '' is the school. */
export const boardsAt = (direction: Direction, rider: {stopId: string}): string => (direction === 'to_school' ? rider.stopId : '');
export const alightsAt = (direction: Direction, rider: {stopId: string}): string => (direction === 'to_school' ? '' : rider.stopId);

export type DueCheck = {studentId: string; studentName: string; stopId: string; stopName: string; need: 'board' | 'alight'; since: string};

/**
 * The children the driver should ask to use the card: a few minutes after the bus reached a stop (DWELL_MINUTES), the children of that stop who have
 * not boarded (on the way to school) or have not left (on the way home), and are not marked «not riding today».
 */
export function dueChecks(input: {direction: Direction; stops: readonly TripStop[]; riders: readonly TripRider[]; statuses: ReadonlyMap<string, RiderStatus>; nowMs: number; dwellMs?: number}): DueCheck[] {
  const dwell = input.dwellMs ?? DWELL_MINUTES * 60_000;
  const out: DueCheck[] = [];
  for (const stop of [...input.stops].sort((a, b) => a.seq - b.seq)) {
    const arrived = stop.arrivedAt ? Date.parse(stop.arrivedAt) : NaN;
    if (!Number.isFinite(arrived) || input.nowMs < arrived + dwell) continue;
    for (const rider of input.riders) {
      if (rider.stopId !== stop.stopId) continue;
      const status = input.statuses.get(rider.studentId) ?? 'pending';
      const need = input.direction === 'to_school' ? 'board' : 'alight';
      const missing = need === 'board' ? status === 'pending' : status === 'on_bus';
      if (missing) out.push({studentId: rider.studentId, studentName: rider.studentName, stopId: stop.stopId, stopName: stop.name, need, since: new Date(arrived + dwell).toISOString()});
    }
  }
  return out;
}

// ---- closing a trip -------------------------------------------------------------------------------------------------------------------

export type CloseProblem = {code: 'still_on_bus' | 'unaccounted' | 'no_rear_check' | 'rear_check_old'; students: {studentId: string; studentName: string}[]};

/**
 * Why the trip cannot be closed yet. Empty means it can. Every child must be accounted for (off the bus, or marked «not riding today»), nobody may be
 * on the bus, and the sticker behind the bus must have been scanned after the last boarding, leaving or «not riding» (the driver walked to the back).
 */
export function closeProblems(input: {rows: readonly RiderRow[]; effective: readonly TripEvent[]; rearCheckAt: string}): CloseProblem[] {
  const out: CloseProblem[] = [];
  const named = (status: RiderStatus) => input.rows.filter((row) => row.status === status).map((row) => ({studentId: row.studentId, studentName: row.studentName}));
  const onBus = named('on_bus');
  if (onBus.length) out.push({code: 'still_on_bus', students: onBus});
  const pending = named('pending');
  if (pending.length) out.push({code: 'unaccounted', students: pending});
  if (!input.rearCheckAt) out.push({code: 'no_rear_check', students: []});
  else {
    const lastChange = input.effective.length ? input.effective[input.effective.length - 1].occurredAt : '';
    if (lastChange && input.rearCheckAt < lastChange) out.push({code: 'rear_check_old', students: []});
  }
  return out;
}

// ---- what is told to people -----------------------------------------------------------------------------------------------------------

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? '';

/** The time in Riyadh (UTC+3, no daylight saving), twelve hours with ص / م, plain digits: «07:25 ص». */
export function clockText(iso: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const local = new Date(at + 3 * 3600_000);
  const hours = local.getUTCHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${String(hour12).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')} ${hours < 12 ? 'ص' : 'م'}`;
}

export const BUS_NOTICE_TITLE = 'الحافلة المدرسية';

/** What the parent reads in the inbox. The stop is named only when the child boarded or left at a stop (the school is '' and says «المدرسة»). */
export type NoticeKind = 'board' | 'alight' | 'void' | 'wrong' | 'void_wrong';
export function noticeBody(input: {kind: NoticeKind; studentName: string; busName: string; stopName: string; occurredAt: string; voidedKind?: 'board' | 'alight'; method?: string; flags?: readonly string[]; schoolName?: string}): string {
  const name = firstName(input.studentName) || 'ابنك';
  const clock = clockText(input.occurredAt);
  const bus = input.busName ? ` (${input.busName})` : '';
  const place = input.stopName ? input.stopName : 'المدرسة';
  // How the row was made, said in the parent's words: his card was read (by the driver's phone or a reader in the bus), or the driver wrote it by hand.
  const how = input.method === 'qr' || input.method === 'device' ? ' بمسح بطاقته (الباركود)' : input.method === 'manual' ? ' (سجّله السائق يدويًا)' : '';
  const flags = input.flags ?? [];
  if (input.kind === 'board') return `صعد ${name} إلى الحافلة${bus} من ${place} الساعة ${clock}${how}.`;
  if (input.kind === 'alight') {
    // Where the bus was when the card was read (lib/bus-near.ts): at the school in the morning, at his own stop in the afternoon, or far from the school when it should have been there.
    if (flags.includes('off_school')) return `نزل ${name} من الحافلة${bus} الساعة ${clock}${how} بينما الحافلة ليست عند المدرسة. إن لم يكن هذا متوقعًا فتواصل مع المدرسة فورًا.`;
    if (flags.includes('at_school')) return `وصل ${name} إلى ${input.schoolName ? `مدرسته (${input.schoolName})` : 'مدرسته'} ونزل من الحافلة${bus} الساعة ${clock}${how}. تأكّد النظام من أن الحافلة كانت عند المدرسة وقت النزول.`;
    if (flags.includes('at_stop')) return `نزل ${name} من الحافلة${bus} عند ${place} الساعة ${clock}${how}، وتأكّد النظام من أن الحافلة كانت عند نقطة نزوله.`;
    return `نزل ${name} من الحافلة${bus} عند ${place} الساعة ${clock}${how}.`;
  }
  // A card shown on a bus that is not the child's: told at once, in words that say what the school did and what it asks of the parent.
  if (input.kind === 'wrong') return `حاول ${name} ركوب حافلة${bus} ليست حافلته الساعة ${clock}، وتم تنبيه السائق لإنزاله قبل انطلاقها. إن لم يكن هذا متوقعًا فتواصل مع المدرسة.`;
  if (input.kind === 'void_wrong') return `أُنزل ${name} من الحافلة${bus} التي ليست حافلته، وهو الآن خارجها. للاستفسار تواصل مع المدرسة.`;
  const what = input.voidedKind === 'alight' ? 'نزوله' : 'صعوده';
  return `تصحيح: أُلغي تسجيل ${what} الذي وصلك قبل قليل عن ${name}${bus}. نعتذر عن الخطأ.`;
}

// ---- a late bus and a broken-down bus ---------------------------------------------------------------------------------------------------

/**
 * When the parent is told the bus is late (docs/SCHOOL-BUS.md «A late bus»). `thresholdMin` is how much later than its usual time the bus must be expected before anybody is told:
 * ten minutes, so that a parent who is told is told for a reason and does not learn to switch the notices off. A child is told at most `maxPerChild` times on one trip, and the
 * second only when the delay has grown by `growStepMin` since the first. The check runs from the crew's position points, at most once in `checkEveryMs`; a position older than
 * `freshPositionSec` is not used, and without one nobody is told (the notice carries the time the bus is expected, and a phone that is not sending is not a bus that is out). A delay
 * above `maxLateMin` is no delay but a trip that was started at the wrong time, and tells nobody.
 */
export const BUS_LATE = {thresholdMin: 10, maxPerChild: 2, growStepMin: 15, checkEveryMs: 60_000, freshPositionSec: 120, maxLateMin: 120} as const;

/** «The bus is late»: with the time it is now expected when there is one (about, in whole minutes), and else by how much it is late. */
export function lateBody(input: {studentName: string; busName: string; expectedInMin: number | null; lateByMin: number}): string {
  const name = firstName(input.studentName) || 'ابنك';
  const bus = input.busName ? ` (${input.busName})` : '';
  if (input.expectedInMin !== null) return `حافلة ${name}${bus} متأخرة عن موعدها المعتاد، والوصول المتوقع بعد ${Math.max(1, Math.round(input.expectedInMin))} دقيقة تقريبًا. يتغيّر هذا الوقت تلقائيًا في صفحة الحافلة.`;
  return `حافلة ${name}${bus} متأخرة عن موعدها المعتاد بنحو ${Math.max(1, Math.round(input.lateByMin))} دقيقة. سيظهر الوقت المتوقع في صفحة الحافلة حين يصل موقعها.`;
}
/** The crew pressed the breakdown button. A child who is already on the bus is told that too; a child who is waiting is told his bus will not come as it was. */
export function breakdownBody(input: {studentName: string; busName: string; onBus: boolean}): string {
  const name = firstName(input.studentName) || 'ابنك';
  const bus = input.busName ? ` (${input.busName})` : '';
  return input.onBus
    ? `تعطّلت الحافلة${bus} و${name} على متنها مع طاقمها، وجارٍ إرسال حافلة بديلة. للاستفسار تواصل مع المدرسة.`
    : `تعطّلت حافلة ${name}${bus}، وجارٍ إرسال حافلة بديلة. للاستفسار تواصل مع المدرسة.`;
}

// ---- the bus reaches the neighbourhood, and is about thirty seconds away -----------------------------------------------------------------------

/**
 * The parent's journey (docs/SCHOOL-BUS.md «The parent's journey»). Worked from the bus's own position, in a straight line, so nothing here needs a road map:
 *  - `neighbourhoodM`: the bus is «in the neighbourhood» when it is within this many metres of the child's stop and that stop is one of its next `nextStops` stops (a bus that only
 *    passes near a stop it will reach much later tells nobody);
 *  - `doorSeconds`: the parent is told when the bus is expected at the stop in this many seconds or fewer. The expected time is the straight line made longer by the road factor of the
 *    route planner, at the bus's own speed held between `minKmh` and `maxKmh` (a bus in a queue or at a stop is not «standing», and a fast one is not a rocket);
 *  - the child gets off at school: the bus is «at the school» within `schoolConfirmM` of the school's place on the map (a school gate, a queue of buses), and «far from the school» beyond
 *    `schoolFarM`; in between nothing is claimed. At his own stop in the afternoon the bus is «at his stop» within `stopConfirmM`. A position older than `positionSec` (or older than the
 *    row it is compared with) is never used.
 */
export const BUS_NEAR = {neighbourhoodM: 1000, doorSeconds: 30, hereM: 75, minKmh: 15, maxKmh: 50, nextStops: 2, schoolConfirmM: 400, schoolFarM: 1000, stopConfirmM: 300, positionSec: 120} as const;

/** «The bus is in the neighbourhood»: with the minutes it is expected in when there is a figure. `onBus` is the afternoon, when the child is on the bus and gets off at his stop. */
export function nearBody(input: {studentName: string; busName: string; expectedInMin: number | null; onBus: boolean}): string {
  const name = firstName(input.studentName) || 'ابنك';
  const bus = input.busName ? ` (${input.busName})` : '';
  const when = input.expectedInMin !== null ? `خلال نحو ${Math.max(1, Math.round(input.expectedInMin))} دقيقة تقريبًا` : 'خلال دقائق';
  return input.onBus
    ? `وصلت حافلة ${name}${bus} إلى حيّكم، وستكون عند نقطة نزوله ${when}. يرجى استقباله عند النقطة.`
    : `وصلت حافلة ${name}${bus} إلى حيّكم، وستكون عند نقطة صعوده ${when}. يرجى تجهيزه.`;
}
/** «About thirty seconds away»: the parent goes down to the stop. */
export function doorBody(input: {studentName: string; busName: string; onBus: boolean}): string {
  const name = firstName(input.studentName) || 'ابنك';
  const bus = input.busName ? ` (${input.busName})` : '';
  return input.onBus
    ? `حافلة ${name}${bus} ستصل إلى نقطة نزوله بعد نحو ${BUS_NEAR.doorSeconds} ثانية. يرجى أن تكون عند النقطة لاستقباله.`
    : `حافلة ${name}${bus} ستصل إلى نقطة صعوده بعد نحو ${BUS_NEAR.doorSeconds} ثانية. يرجى أن يكون ${name} جاهزًا في الأسفل.`;
}

/** «The bus has arrived»: it is at the child's stop (within `BUS_NEAR.hereM` of it). The parent is at the stop, or the child is on his way down. */
export function hereBody(input: {studentName: string; busName: string; onBus: boolean}): string {
  const name = firstName(input.studentName) || 'ابنك';
  const bus = input.busName ? ` (${input.busName})` : '';
  return input.onBus
    ? `وصلت حافلة ${name}${bus} إلى نقطة نزوله الآن.`
    : `وصلت حافلة ${name}${bus} إلى نقطة صعوده الآن.`;
}

// ---- alerts and problems --------------------------------------------------------------------------------------------------------------

export const ALERT_KINDS = ['left_on_bus', 'unaccounted', 'unexpected_rider', 'no_rear_check', 'breakdown', 'off_school'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export const isAlertKind = (value: unknown): value is AlertKind => typeof value === 'string' && (ALERT_KINDS as readonly string[]).includes(value);
export const ALERT_LABELS: Record<AlertKind, {ar: string; en: string}> = {
  left_on_bus: {ar: 'طالب لا يزال في الباص عند محاولة إغلاق الرحلة', en: 'A child is still on the bus when the trip was about to close'},
  unaccounted: {ar: 'طالب لم يُمسح ولم يُسجَّل غيابه عند محاولة إغلاق الرحلة', en: 'A child was neither scanned nor marked absent when the trip was about to close'},
  unexpected_rider: {ar: 'طالب صعد في باص ليس باصه', en: 'A child boarded a bus that is not his'},
  no_rear_check: {ar: 'لم يُمسح ملصق مؤخرة الباص بعد آخر صعود أو نزول', en: 'The sticker behind the bus was not scanned after the last boarding or leaving'},
  breakdown: {ar: 'تعطّل الباص أثناء الرحلة', en: 'The bus broke down during the trip'},
  off_school: {ar: 'طالب سُجّل نزوله والباص بعيد عن المدرسة', en: 'A child was marked as off the bus while the bus was far from the school'},
};

/** Who reads the children on a bus: the driver's phone, or the readers fixed in the bus (one or the other). */
export const READ_BY = ['phone', 'readers'] as const;
export type ReadBy = (typeof READ_BY)[number];
export const isReadBy = (value: unknown): value is ReadBy => value === 'phone' || value === 'readers';
export const READ_BY_LABELS: Record<ReadBy, {ar: string; en: string}> = {phone: {ar: 'جوال السائق', en: 'The driver\'s phone'}, readers: {ar: 'أجهزة قراءة ثابتة', en: 'Fixed readers'}};

export const BUS_PROBLEMS = {
  not_found: 'غير موجود',
  not_allowed: 'غير مسموح لهذا الحساب',
  busy: 'تعذر تنفيذ الطلب الآن، حاول بعد قليل',
  bad_input: 'بيانات غير صحيحة',
  name: 'الاسم قصير أو طويل',
  limit: 'بلغت الحد الأعلى المسموح',
  duplicate: 'موجود مسبقًا بالاسم نفسه',
  inactive: 'الباص أو المسار غير فعّال',
  not_crew: 'هذا الباص ليس ضمن باصاتك',
  trip_closed: 'الرحلة مغلقة',
  trip_done: 'أُنجزت رحلة هذا المسار اليوم',
  bus_busy: 'للباص رحلة مفتوحة أخرى',
  no_open_trip: 'لا توجد رحلة مفتوحة لهذا الباص',
  phone_scan_off: 'هذه الحافلة تقرأ الطلاب بأجهزة قراءة ثابتة، فلا يُسجَّل المسح بجوال السائق. استعمل الإضافة اليدوية إن تعطل الجهاز.',
  reader_scan_off: 'هذه الحافلة تقرأ الطلاب بجوال السائق، فلا تُسجَّل قراءة الأجهزة الثابتة فيها.',
  phone_mode: 'هذه الحافلة تقرأ الطلاب بجوال السائق. اختر لها «أجهزة قراءة ثابتة» أولًا ثم أضف الجهاز.',
  not_today: 'هذه الرحلة ليست رحلة اليوم',
  bad_code: 'الرمز غير صالح',
  other_school: 'الرمز لمدرسة أخرى',
  card_revoked: 'هذه البطاقة أُلغيت',
  wrong_bus: 'الملصق لباص آخر',
  already_on_bus: 'الطالب داخل الباص مسبقًا',
  already_off: 'الطالب نازل مسبقًا',
  no_student: 'الطالب غير موجود في المدرسة',
  reason: 'اختر السبب',
  note: 'اكتب ملاحظة لا تقل عن ثلاثة أحرف',
  cannot_void: 'لا يمكن إلغاء هذا التسجيل',
  has_history: 'لا يمكن الحذف لأن له رحلات سابقة؛ أوقفه بدلًا من ذلك',
  has_riders: 'لا يمكن الحذف لأن عليه طلابًا؛ انقلهم أولًا',
  too_fast: 'عدد كبير من الطلبات، حاول بعد قليل',
  cannot_close: 'لا يمكن إغلاق الرحلة قبل استيفاء الشروط',
  no_consent: 'يلزم الموافقة على حفظ الموقع ومشاركته مع النقل المدرسي',
  bad_place: 'الموقع غير صحيح أو خارج المنطقة',
  bad_id: 'رقم الهوية أو الإقامة غير صحيح: عشرة أرقام تبدأ بـ 1 للهوية أو 2 للإقامة',
  id_taken: 'هذا الرقم مسجّل لحساب نقل آخر',
  password: 'كلمة السر لا تحقق الشروط',
  auto_route: 'هذا مسار تلقائي: محطاته تُبنى كل يوم من مواقع أولياء الأمور ولا تُضاف ولا تُرتَّب يدويًا',
  bad_fleet: 'اختر الماركة والنوع وعدد المقاعد من القوائم، وأدخل رقم اللوحة',
  bad_expiry: 'تاريخ الانتهاء غير صحيح',
  bad_fee: 'الرسم الشهري غير صحيح: رقم صحيح من 0 إلى 20000 ريال',
  no_file: 'اختر ملفًا',
  file_big: 'الملف أكبر من 2 ميغابايت',
  file_type: 'الملف يجب أن يكون PDF أو JPG',
  files_off: 'تخزين الملفات غير مفعّل الآن',
  expiry_old: 'تاريخ الانتهاء الجديد يجب أن يكون بعد التاريخ المسجّل في المستند المنتهي',
  bad_company: 'اسم الشركة من 2 إلى 80 حرفًا',
  company_taken: 'يوجد شركة نقل بهذا الاسم',
  school_taken: 'هذه المدرسة تتبع شركة نقل أخرى',
  school_busy: 'في هذه المدرسة صاحب نقل أو مدير عمليات فعّال من خارج الشركة: أوقف حسابه أولًا',
  home_school: 'لا تُزال مدرسة الحساب الأصلية: حسابه فيها هو حسابه الأصلي',
  not_company: 'الحساب أو المدرسة ليست ضمن هذه الشركة',
  same_school: 'اختر مدرسة غير المدرسة الحالية',
  trip_open: 'هناك رحلة مفتوحة الآن. أغلقها أولًا ثم أعد النقل.',
  has_company: 'الحساب مرتبط بشركة نقل بالفعل',
  linked: 'هذا حساب تابع لشركة النقل: يُدار من حساب صاحبه الأصلي',
  cap_off: 'أوقف صاحب النقل هذا الإجراء لحسابك',
  doc_locked: 'هذا المستند محفوظ ومقفل: يمكنك مسحه من جديد بعد انتهائه أو إذا طلبت منك الإدارة ذلك',
} as const;
export type BusProblem = keyof typeof BUS_PROBLEMS;
