// School buses: places on the map, with no database and no DOM (docs/SCHOOL-BUS.md). The server (to accept or refuse a position or a pick-up place), the website, and the
// tests all use these same rules. A place is two numbers; it is rounded to about a metre before it is kept, and a link a parent pastes from a map app is read here.
import {distanceMeters} from './fushati/location.ts';
import type {LatLng} from './fushati/location.ts';

export type Place = LatLng;

/** A rough box around the Kingdom and its neighbours. It exists to refuse a typo, a swapped pair or the (0, 0) a broken GPS reports, not to draw a border. */
export const PLACE_BOX = {latMin: 15, latMax: 33, lngMin: 34, lngMax: 56} as const;

export const inPlaceBox = (lat: number, lng: number): boolean => lat >= PLACE_BOX.latMin && lat <= PLACE_BOX.latMax && lng >= PLACE_BOX.lngMin && lng <= PLACE_BOX.lngMax;
/** About a metre. */
export const roundPlace = (value: number): number => Math.round(value * 1e5) / 1e5;

/** A place from two unknown values, or null when it is not a real place in the box. */
export function cleanPlaceOf(lat: unknown, lng: unknown): Place | null {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!inPlaceBox(lat, lng)) return null;
  return {lat: roundPlace(lat), lng: roundPlace(lng)};
}

const NUMBER = '-?\\d{1,3}(?:\\.\\d+)?';
const PAIR = `(${NUMBER})\\s*,\\s*(${NUMBER})`;
const SHAPES = [
  // https://www.google.com/maps/@24.7136,46.6753,15z   and   .../place/Name/@24.71,46.67,17z
  new RegExp(`@${PAIR}`),
  // the pin Google puts in a shared place: ...!3d24.7136!4d46.6753
  new RegExp(`!3d(${NUMBER})!4d(${NUMBER})`),
  // ?q=24.71,46.67   &ll=24.71,46.67   ?query=24.71,46.67   &destination=...   &center=...
  new RegExp(`[?&](?:q|ll|query|destination|center|sll|daddr)=${PAIR}`),
  // /maps/place/24.71,46.67  or  /maps/dir//24.71,46.67
  new RegExp(`/(?:place|dir/+|search)/${PAIR}`),
];

/**
 * What a parent pastes: the coordinates themselves («24.7136, 46.6753»), or a long link from Google Maps, Apple Maps or OpenStreetMap. A shortened link
 * (maps.app.goo.gl, goo.gl/maps) cannot be read without opening it, so it gives null and the screen says to use the long address or the button for his position.
 */
export function parsePlaceText(text: unknown): Place | null {
  if (typeof text !== 'string') return null;
  const value = text.trim().slice(0, 600);
  if (!value) return null;
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { /* keep the raw text */ }
  const found = new RegExp(`^${PAIR}$`).exec(decoded);
  const attempts: (string[] | null)[] = [found ? [decoded, found[1], found[2]] : null];
  for (const shape of SHAPES) {
    const hit = shape.exec(decoded);
    attempts.push(hit ? [...hit] : null);
  }
  // OpenStreetMap: the marker (?mlat=24.71&mlon=46.67) is the place the link is about; the centre of the view (#map=17/24.71/46.67) is the next best.
  const marker = /[?&]mlat=(-?\d{1,3}(?:\.\d+)?)&mlon=(-?\d{1,3}(?:\.\d+)?)/.exec(decoded);
  attempts.push(marker ? [...marker] : null);
  const osm = /#map=\d{1,2}\/(-?\d{1,3}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)/.exec(decoded);
  attempts.push(osm ? [...osm] : null);
  for (const attempt of attempts) {
    if (!attempt) continue;
    const place = cleanPlaceOf(Number(attempt[1]), Number(attempt[2]));
    if (place) return place;
  }
  return null;
}

/** A link the phone opens in its map app: no key, no account. */
export const mapLink = (place: Place): string => `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
export const directionsLink = (place: Place): string => `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}&travelmode=driving`;

// ---- the bus's own position ---------------------------------------------------------------------------------------------------------------

/** The longest description a parent may give of his child's pick-up place. */
export const HOME_LABEL_MAX = 40;

export const LIVE = {
  /** The server keeps one point at most this often from one trip; faster ones are acknowledged and dropped. */
  minGapMs: 4_000,
  /** The trail keeps one point at most this often. */
  trailGapMs: 10_000,
  /** A position less sure than this (metres) is not used: it would put the bus on the wrong street. */
  maxAccuracyM: 300,
  /** A position older than this when it arrives is not «now». */
  oldestMs: 5 * 60_000,
  futureMs: 60_000,
  /** After this long without a point the bus is shown as «not updating». */
  staleSec: 120,
  /** The phone sends about this often. */
  sendEverySec: 10,
  keepDays: 30,
  maxTrailPoints: 400,
} as const;

export type Ping = {lat: number; lng: number; speedKmh: number | null; heading: number | null; accuracyM: number | null; at: string};
export type PingProblem = 'bad' | 'inaccurate' | 'old';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * A position from a phone, as the server accepts it. `speed` is metres per second (as both the browser and the iPhone give it) and is kept as km/h.
 * Missing or silly speed, heading or accuracy are left empty rather than refused: the place is what matters.
 */
export function cleanPing(raw: {lat?: unknown; lng?: unknown; speed?: unknown; heading?: unknown; accuracy?: unknown; at?: unknown}, nowMs: number): {ok: true; ping: Ping} | {ok: false; problem: PingProblem} {
  const place = cleanPlaceOf(raw.lat, raw.lng);
  if (!place) return {ok: false, problem: 'bad'};
  const accuracy = finite(raw.accuracy) && raw.accuracy >= 0 ? Math.round(raw.accuracy) : null;
  if (accuracy !== null && accuracy > LIVE.maxAccuracyM) return {ok: false, problem: 'inaccurate'};
  let atMs = nowMs;
  if (typeof raw.at === 'string' && raw.at) {
    const said = Date.parse(raw.at);
    if (!Number.isFinite(said)) return {ok: false, problem: 'bad'};
    if (said < nowMs - LIVE.oldestMs) return {ok: false, problem: 'old'};
    atMs = said > nowMs + LIVE.futureMs ? nowMs : said;
  }
  const speedKmh = finite(raw.speed) && raw.speed >= 0 && raw.speed < 70 ? Math.round(raw.speed * 3.6 * 10) / 10 : null;
  const heading = finite(raw.heading) && raw.heading >= 0 && raw.heading <= 360 ? Math.round(raw.heading) : null;
  return {ok: true, ping: {lat: place.lat, lng: place.lng, speedKmh, heading, accuracyM: accuracy, at: new Date(atMs).toISOString()}};
}

/** How old a position is, in whole seconds (never negative). */
export const ageSeconds = (at: string, nowMs: number): number => Math.max(0, Math.round((nowMs - Date.parse(at)) / 1000));
export const isStale = (ageSec: number): boolean => ageSec > LIVE.staleSec;

/** The trail with at most `max` points: every n-th, always keeping the first and the last. */
export function thinTrail<T>(points: readonly T[], max: number = LIVE.maxTrailPoints): T[] {
  if (points.length <= max || max < 2) return [...points];
  const step = (points.length - 1) / (max - 1);
  const out: T[] = [];
  for (let index = 0; index < max; index += 1) out.push(points[Math.round(index * step)]);
  return out;
}

/** How far the trail went, in metres. */
export function trailLength(points: readonly Place[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) total += distanceMeters(points[index - 1], points[index]);
  return Math.round(total);
}

/** «5 د» / «3 min»: how long ago, for a position's label. */
export function agoText(ageSec: number, en = false): string {
  if (ageSec < 15) return en ? 'now' : 'الآن';
  if (ageSec < 90) return en ? `${ageSec} s ago` : `قبل ${ageSec} ث`;
  const minutes = Math.round(ageSec / 60);
  return en ? `${minutes} min ago` : `قبل ${minutes} د`;
}
