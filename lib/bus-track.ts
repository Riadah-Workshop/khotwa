// School buses: the path, second by second (docs/SCHOOL-BUS.md «The path, second by second»). While a trip is open the driver's phone records its place about once a second and sends the
// points in batches (`op: "track"`); this file cleans a batch, packs it, keeps it, merges a batch that arrives late and reads the path back for the map, the replay and the history.
//
// The live row (`khotwa_bus_live`) and the thinned trail (`khotwa_bus_pings`, what the safe-driving score reads) stay as they were and are fed by the newest point of each batch: this file
// adds the detailed path beside them and changes nothing they do.
//
// Storage. One row of `khotwa_bus_track` is a chunk of up to CHUNK points of one trip. A point is written as the change from the one before it: the milliseconds that passed, the
// change of latitude and of longitude in millionths of a degree (about 11 cm), the speed in kilometres an hour, the heading in two degrees and the accuracy in metres, each in one byte
// where it fits, then the whole chunk is base64. A moving bus costs about nine bytes a point; a trip of an hour is about forty kilobytes.
//
// Everything names the school of the signed session in every query. A path is never read for a trip that is not the school's.
import type {BusProblem} from './bus-rules.ts';

export const TRACK = {
  /** The most points one batch may carry. */
  maxBatch: 400,
  /** Two points closer in time than this are one point: the phone's second is not exactly a second, and a second phone must not double the path. */
  minGapMs: 800,
  /** A point less sure than this (metres) is left out: it would put the bus on the wrong street. */
  maxAccuracyM: 150,
  /** A trip's points are accepted from this long before it started (the phone began a moment early) and, once it is closed, until this long after it closed. */
  slackMs: 2 * 60_000,
  /** A phone with no signal keeps its points and sends them when it can; a closed trip takes them for this long after it closed. */
  graceAfterCloseMs: 2 * 3_600_000,
  /** A point later than the server's clock by more than this is a wrong clock on the phone. */
  futureMs: 60_000,
  /** Points in one stored chunk. */
  chunk: 300,
  keepDays: 90,
  /** The most points one read returns (a trip of eight hours at one a second is 28 800). */
  maxRead: 40_000,
} as const;

/** One point of the path. `kmh`, `heading` and `acc` are null when the phone did not know them. */
export type TrackPoint = {at: number; lat: number; lng: number; kmh: number | null; heading: number | null; acc: number | null};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * A batch as a phone sends it: a list of `[milliseconds since 1970, latitude, longitude, speed in metres a second, heading in degrees, accuracy in metres]`, the last three -1 (or missing)
 * when the phone does not know them. Cleans it: a point with a wrong shape, a place off the earth, the sea at 0,0, a time outside the window or an accuracy worse than TRACK.maxAccuracyM
 * is left out, the rest is put in order of time and thinned so no two are closer than TRACK.minGapMs. Never throws.
 */
export function cleanBatch(raw: unknown, window: {fromMs: number; toMs: number}): TrackPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: TrackPoint[] = [];
  for (const item of raw.slice(0, TRACK.maxBatch)) {
    if (!Array.isArray(item) || item.length < 3) continue;
    const [at, lat, lng, speed, heading, accuracy] = item as unknown[];
    if (!finite(at) || !finite(lat) || !finite(lng)) continue;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) continue;
    const time = Math.round(at);
    if (time < window.fromMs || time > window.toMs) continue;
    if (finite(accuracy) && accuracy >= 0 && accuracy > TRACK.maxAccuracyM) continue;
    // Metres a second → km/h; a speed that cannot be a road vehicle (over 250 km/h) or a negative one (the phone does not know) is left empty.
    const kmh = finite(speed) && speed >= 0 && speed * 3.6 <= 250 ? Math.round(speed * 3.6) : null;
    const course = finite(heading) && heading >= 0 && heading < 360 ? Math.round(heading / 2) * 2 % 360 : null;
    const acc = finite(accuracy) && accuracy >= 0 ? Math.min(254, Math.round(accuracy)) : null;
    points.push({at: time, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, kmh, heading: course, acc});
  }
  return thin(points.sort((a, b) => a.at - b.at));
}

/** Points in order of time with none closer than TRACK.minGapMs to the one before it. */
function thin(points: readonly TrackPoint[]): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (const point of points) {
    if (out.length && point.at - out[out.length - 1].at < TRACK.minGapMs) continue;
    out.push(point);
  }
  return out;
}

// ---- packing -----------------------------------------------------------------------------------------------------------------------------

const UNKNOWN = 255;

function writeVarint(bytes: number[], value: number): void {
  let rest = Math.floor(value);
  while (rest >= 128) {
    bytes.push((rest % 128) | 128);
    rest = Math.floor(rest / 128);
  }
  bytes.push(rest);
}
const zigzag = (value: number): number => (value >= 0 ? value * 2 : -value * 2 - 1);
const unzigzag = (value: number): number => (value % 2 === 0 ? value / 2 : -(value + 1) / 2);

function readVarint(bytes: Uint8Array, at: {i: number}): number {
  let value = 0;
  let scale = 1;
  for (;;) {
    if (at.i >= bytes.length) throw new Error('track_data_short');
    const byte = bytes[at.i++];
    value += (byte & 127) * scale;
    if (byte < 128) return value;
    scale *= 128;
    if (scale > 2 ** 56) throw new Error('track_data_long');
  }
}

/** Points (at most TRACK.chunk, in order of time) as one base64 text. */
export function encodePoints(points: readonly TrackPoint[]): string {
  const bytes: number[] = [];
  let previous: TrackPoint | null = null;
  for (const point of points) {
    const lat = Math.round(point.lat * 1e6);
    const lng = Math.round(point.lng * 1e6);
    if (!previous) {
      writeVarint(bytes, point.at);
      writeVarint(bytes, zigzag(lat));
      writeVarint(bytes, zigzag(lng));
    } else {
      writeVarint(bytes, point.at - previous.at);
      writeVarint(bytes, zigzag(lat - Math.round(previous.lat * 1e6)));
      writeVarint(bytes, zigzag(lng - Math.round(previous.lng * 1e6)));
    }
    bytes.push(point.kmh === null ? UNKNOWN : Math.min(254, Math.round(point.kmh)));
    bytes.push(point.heading === null ? UNKNOWN : Math.min(179, Math.round(point.heading / 2)));
    bytes.push(point.acc === null ? UNKNOWN : Math.min(254, point.acc));
    previous = point;
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.slice(i, i + 8192));
  return btoa(binary);
}

/** The points of one chunk. A chunk that cannot be read gives no points (and is not allowed to break a page). */
export function decodePoints(data: string, expected: number): TrackPoint[] {
  try {
    const text = atob(data);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const at = {i: 0};
    const out: TrackPoint[] = [];
    let time = 0;
    let lat = 0;
    let lng = 0;
    for (let n = 0; n < expected && at.i < bytes.length; n++) {
      if (n === 0) {
        time = readVarint(bytes, at);
        lat = unzigzag(readVarint(bytes, at));
        lng = unzigzag(readVarint(bytes, at));
      } else {
        time += readVarint(bytes, at);
        lat += unzigzag(readVarint(bytes, at));
        lng += unzigzag(readVarint(bytes, at));
      }
      if (at.i + 3 > bytes.length) throw new Error('track_data_short');
      const kmh = bytes[at.i++];
      const heading = bytes[at.i++];
      const acc = bytes[at.i++];
      out.push({at: time, lat: lat / 1e6, lng: lng / 1e6, kmh: kmh === UNKNOWN ? null : kmh, heading: heading === UNKNOWN ? null : heading * 2, acc: acc === UNKNOWN ? null : acc});
    }
    return out;
  } catch {
    return [];
  }
}

// ---- keeping -----------------------------------------------------------------------------------------------------------------------------

type ChunkRow = {first_at: number; last_at: number; n: number; data: string};

/**
 * A batch from the crew's phone for a trip of this school. Accepted while the trip is open, and for TRACK.graceAfterCloseMs after it closed (a phone that had no signal sends what it kept).
 * The points are cleaned, merged with what is kept for the same moments and written; the answer says how many were new and gives the newest, so the caller can feed the live row with it.
 */
export async function recordTrack(db: D1Database, input: {schoolId: string; tripId: string; raw: unknown; nowMs: number}): Promise<{ok: true; kept: number; newest: TrackPoint | null; open: boolean} | {ok: false; problem: BusProblem}> {
  const trip = await db.prepare('SELECT status, started_at, closed_at FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{status: string; started_at: string; closed_at: string}>();
  if (!trip) return {ok: false, problem: 'not_found'};
  const open = trip.status === 'open';
  const closedMs = open ? NaN : Date.parse(trip.closed_at);
  if (!open && !(Number.isFinite(closedMs) && input.nowMs - closedMs <= TRACK.graceAfterCloseMs)) return {ok: false, problem: 'trip_closed'};
  const startedMs = Date.parse(trip.started_at);
  const window = {fromMs: (Number.isFinite(startedMs) ? startedMs : 0) - TRACK.slackMs, toMs: open ? input.nowMs + TRACK.futureMs : closedMs + TRACK.slackMs};
  if (!Array.isArray(input.raw)) return {ok: false, problem: 'bad_input'};
  const incoming = cleanBatch(input.raw, window);
  if (!incoming.length) return {ok: true, kept: 0, newest: null, open};
  const from = incoming[0].at;
  const to = incoming[incoming.length - 1].at;
  // The chunks this batch touches (almost always none: the batch comes after everything kept). A late or doubled batch is merged into them and they are written again.
  const touched = (await db.prepare('SELECT first_at, last_at, n, data FROM khotwa_bus_track WHERE trip_id = ? AND school_id = ? AND last_at >= ? AND first_at <= ? ORDER BY first_at')
    .bind(input.tripId, input.schoolId, from - TRACK.minGapMs, to + TRACK.minGapMs).all<ChunkRow>()).results;
  const before = touched.flatMap((row) => decodePoints(row.data, row.n));
  const merged = thin([...before, ...incoming].sort((a, b) => a.at - b.at));
  const fresh = merged.length - before.length;
  if (fresh <= 0) return {ok: true, kept: 0, newest: null, open};
  const received = new Date(input.nowMs).toISOString();
  const statements = touched.map((row) => db.prepare('DELETE FROM khotwa_bus_track WHERE trip_id = ? AND first_at = ?').bind(input.tripId, row.first_at));
  for (let i = 0; i < merged.length; i += TRACK.chunk) {
    const part = merged.slice(i, i + TRACK.chunk);
    statements.push(db.prepare('INSERT INTO khotwa_bus_track(trip_id, school_id, first_at, last_at, n, data, received_at) VALUES(?, ?, ?, ?, ?, ?, ?)')
      .bind(input.tripId, input.schoolId, part[0].at, part[part.length - 1].at, part.length, encodePoints(part), received));
  }
  await db.batch(statements);
  return {ok: true, kept: fresh, newest: incoming[incoming.length - 1], open};
}

/** Paths older than the keeping time go. Called when a trip closes, like the thinned trail. */
export async function sweepTracks(db: D1Database, schoolId: string, nowMs: number): Promise<void> {
  await db.prepare('DELETE FROM khotwa_bus_track WHERE school_id = ? AND last_at < ?').bind(schoolId, nowMs - TRACK.keepDays * 86_400_000).run();
}

// ---- reading -----------------------------------------------------------------------------------------------------------------------------

export type TrackOut = {
  tripId: string;
  /** Points as `[milliseconds since 1970, latitude, longitude, km/h or null, heading or null]`, in order of time. */
  points: (number | null)[][];
  total: number;
  /** True when the path is longer than one read returns, so the rest is asked for with `after`. */
  more: boolean;
  /** The time of the newest point kept for the trip, so a screen that follows a trip asks only for what came after. */
  lastAt: number | null;
};

/** The path of one trip of the school, optionally only the points after a time. Null when the trip is not the school's. */
export async function trackOf(db: D1Database, schoolId: string, tripId: string, afterMs = 0): Promise<TrackOut | null> {
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(tripId, schoolId).first())) return null;
  const rows = (await db.prepare('SELECT first_at, last_at, n, data FROM khotwa_bus_track WHERE trip_id = ? AND school_id = ? AND last_at > ? ORDER BY first_at').bind(tripId, schoolId, afterMs).all<ChunkRow>()).results;
  const points: (number | null)[][] = [];
  let more = false;
  for (const row of rows) {
    for (const point of decodePoints(row.data, row.n)) {
      if (point.at <= afterMs) continue;
      if (points.length >= TRACK.maxRead) { more = true; break; }
      points.push([point.at, point.lat, point.lng, point.kmh, point.heading]);
    }
    if (more) break;
  }
  const last = await db.prepare('SELECT MAX(last_at) AS at FROM khotwa_bus_track WHERE trip_id = ? AND school_id = ?').bind(tripId, schoolId).first<{at: number | null}>();
  return {tripId, points, total: points.length, more, lastAt: last?.at ?? null};
}

/** The trips of the school that have a detailed path, among the given ones. */
export async function tripsWithTrack(db: D1Database, schoolId: string, tripIds: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const ids = [...new Set(tripIds)];
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const rows = (await db.prepare(`SELECT DISTINCT trip_id FROM khotwa_bus_track WHERE school_id = ? AND trip_id IN (${part.map(() => '?').join(',')})`).bind(schoolId, ...part).all<{trip_id: string}>()).results;
    for (const row of rows) found.add(row.trip_id);
  }
  return found;
}
