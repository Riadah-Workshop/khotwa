// The bus screens' own logic, with no React and no network (docs/SCHOOL-BUS.md): the words for each state, what an answer to a scan says, how a trip's children are
// grouped by stop, and the queue of scans a phone keeps when it has no signal and sends when it has. Tested in scripts/test-bus-client.mjs.
import {firstName} from './bus-rules.ts';
import type {RiderStatus, ScanWish} from './bus-rules.ts';
import type {EventOut, TripOut} from './bus-trips.ts';

export type Language = 'ar' | 'en';
type Text = {ar: string; en: string};
export const say = (text: Text, language: Language): string => text[language];

export const STATUS_LABELS: Record<RiderStatus, Text> = {
  pending: {ar: 'لم يصعد بعد', en: 'Not on yet'},
  on_bus: {ar: 'في الحافلة', en: 'On the bus'},
  off: {ar: 'نزل', en: 'Got off'},
  skipped: {ar: 'لا يركب اليوم', en: 'Not riding today'},
};
export const STATUS_TONE: Record<RiderStatus, 'slate' | 'green' | 'blue' | 'amber'> = {pending: 'slate', on_bus: 'green', off: 'blue', skipped: 'amber'};

export const WISH_LABELS: Record<ScanWish, Text> = {
  toggle: {ar: 'تلقائي', en: 'Automatic'},
  board: {ar: 'صعود', en: 'Boarding'},
  alight: {ar: 'نزول', en: 'Leaving'},
};

/** Why a trip is not ready to close, in words a driver acts on. */
export const CLOSE_PROBLEM_LABELS: Record<TripOut['problems'][number]['code'], Text> = {
  still_on_bus: {ar: 'لا يزال في الحافلة', en: 'Still on the bus'},
  unaccounted: {ar: 'لم يُمسح ولم يُسجَّل غيابه', en: 'Not scanned and not marked absent'},
  no_rear_check: {ar: 'لم تمسح ملصق مؤخرة الحافلة بعد', en: 'You have not scanned the sticker behind the bus yet'},
  rear_check_old: {ar: 'تغيّر شيء بعد مسح ملصق المؤخرة. امسحه من جديد', en: 'Something changed after the sticker was scanned. Scan it again'},
};

export const DUE_LABELS: Record<'board' | 'alight', Text> = {
  board: {ar: 'لم يمسح بطاقته بعد، نبّهه ليصعد', en: 'Has not used the card yet. Remind him to board'},
  alight: {ar: 'لا يزال في الحافلة عند محطته، نبّهه لينزل', en: 'Still on the bus at his stop. Remind him to get off'},
};

/** The time of a stamp as the people on the bus read it: Riyadh time, 24 hours, no date. */
export function timeText(iso: string): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date(at));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}`;
}

/** What one row of the trip's log says, for the line on the driver's screen. */
export function eventText(event: Pick<EventOut, 'kind' | 'studentName' | 'stopName'>, language: Language): string {
  const name = firstName(event.studentName) || event.studentName;
  const where = event.stopName ? (language === 'en' ? ` at ${event.stopName}` : ` عند ${event.stopName}`) : '';
  if (event.kind === 'board') return language === 'en' ? `${name} got on${where}` : `صعد ${name}${where}`;
  if (event.kind === 'alight') return language === 'en' ? `${name} got off${where}` : `نزل ${name}${where}`;
  if (event.kind === 'skip') return language === 'en' ? `${name} is not riding today` : `${name} لا يركب اليوم`;
  return language === 'en' ? `A row for ${name} was taken back` : `أُلغي تسجيل ${name}`;
}

/** The line shown after a scan: what was recorded, or that the same card was just read. */
export function scanSummary(answer: {duplicate?: boolean; event: Pick<EventOut, 'kind' | 'studentName' | 'stopName'>}, language: Language): string {
  const line = eventText(answer.event, language);
  return answer.duplicate ? (language === 'en' ? `Already recorded: ${line}` : `سُجّل قبل لحظات: ${line}`) : line;
}

// ---- the children of a trip, by stop ----------------------------------------------------------------------------------------------------

export type StopGroup = {stopId: string; name: string; arrivedAt: string; riders: TripOut['riders']};

/**
 * The trip's children under the stop where they board (or, on the way home, leave), in the order of the route; a child who is not on the list comes last in a group
 * of his own. A child whose stop is no longer on the trip is shown there too, never dropped.
 */
export function groupByStop(trip: Pick<TripOut, 'stops' | 'riders'>): StopGroup[] {
  const known = new Set(trip.stops.map((stop) => stop.id));
  const groups: StopGroup[] = trip.stops.map((stop) => ({stopId: stop.id, name: stop.name, arrivedAt: stop.arrivedAt, riders: trip.riders.filter((rider) => rider.onList && rider.stopId === stop.id)}));
  const loose = trip.riders.filter((rider) => rider.onList && !known.has(rider.stopId));
  if (loose.length) groups.push({stopId: '', name: '', arrivedAt: '', riders: loose});
  const extras = trip.riders.filter((rider) => !rider.onList);
  if (extras.length) groups.push({stopId: '#extras', name: '', arrivedAt: '', riders: extras});
  return groups;
}

/** The next stop the bus has not reached yet, or null when it has reached them all. */
export function nextStop(trip: Pick<TripOut, 'stops'>): TripOut['stops'][number] | null {
  return trip.stops.find((stop) => !stop.arrivedAt) ?? null;
}

/** «3 of 12 on the bus»-style counts for the head of the trip. */
export function headCounts(trip: Pick<TripOut, 'counts'>): {onBus: number; pending: number; off: number; skipped: number; total: number} {
  const counts = trip.counts;
  return {onBus: counts.onBus, pending: counts.pending, off: counts.off, skipped: counts.skipped, total: counts.riders + counts.extras};
}

// ---- scans kept on the phone when there is no signal -----------------------------------------------------------------------------------

export type QueuedScan = {requestId: string; tripId: string; code: string; wish: ScanWish; stopId: string; deviceAt: string};
/** How many scans a phone keeps, and how long. The server believes a time at most a day old, so an older scan is not worth sending as if it were fresh. */
export const QUEUE_LIMIT = 150;
export const QUEUE_MAX_AGE_MS = 24 * 3600_000;
export const QUEUE_KEY = 'khotwa:bus-queue';
const REQUEST_ID = /^[\w-]{8,64}$/;

export function readQueue(raw: string | null): QueuedScan[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const out: QueuedScan[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const {requestId, tripId, code, wish, stopId, deviceAt} = entry;
    if (typeof requestId !== 'string' || !REQUEST_ID.test(requestId) || seen.has(requestId)) continue;
    if (typeof tripId !== 'string' || !tripId || typeof code !== 'string' || !code || code.length > 300) continue;
    if (wish !== 'board' && wish !== 'alight' && wish !== 'toggle') continue;
    if (typeof deviceAt !== 'string' || !Number.isFinite(Date.parse(deviceAt))) continue;
    seen.add(requestId);
    out.push({requestId, tripId, code, wish, stopId: typeof stopId === 'string' ? stopId : '', deviceAt});
  }
  return out.slice(-QUEUE_LIMIT);
}

export const writeQueue = (queue: readonly QueuedScan[]): string => JSON.stringify(queue.slice(-QUEUE_LIMIT));

/** Add a scan; the same request id is never kept twice, and the oldest is dropped when the phone holds too many. */
export function addToQueue(queue: readonly QueuedScan[], item: QueuedScan): QueuedScan[] {
  if (queue.some((entry) => entry.requestId === item.requestId)) return [...queue];
  return [...queue, item].slice(-QUEUE_LIMIT);
}

export const dropFromQueue = (queue: readonly QueuedScan[], requestId: string): QueuedScan[] => queue.filter((entry) => entry.requestId !== requestId);

/** What can still be sent, and what has waited too long (the person is told about those, they are not sent as if they had just happened). */
export function splitStale(queue: readonly QueuedScan[], nowMs: number): {fresh: QueuedScan[]; stale: QueuedScan[]} {
  const fresh: QueuedScan[] = [];
  const stale: QueuedScan[] = [];
  for (const item of queue) (nowMs - Date.parse(item.deviceAt) > QUEUE_MAX_AGE_MS ? stale : fresh).push(item);
  return {fresh, stale};
}

/** Whether a failed request means «no signal» (keep the scan) or an answer from the server (do not keep it: it will not get better by sending it again). */
export const isNetworkFailure = (error: unknown): boolean => error instanceof TypeError || (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'NetworkError'));
