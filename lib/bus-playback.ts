// School buses: playing a path back (docs/SCHOOL-BUS.md «The path, second by second»). The pure part of the replay and of the live follow, kept apart from the screens so it can be tested:
// the points as the server sends them, where the bus was at any moment of the trip (between two points it is drawn between them), how many points are drawn on the map, how the clock
// advances at 1× … 60×, and how new points are added to those already held.

/** One point of the path: the time in milliseconds since 1970, the place, the speed in km/h and the heading in degrees (null when the phone did not know them). */
export type Sample = {at: number; lat: number; lng: number; kmh: number | null; heading: number | null};

/** The speeds of the replay: how many seconds of the trip pass in one real second. */
export const PLAYBACK_SPEEDS = [1, 2, 4, 8, 16, 32, 60] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const PLAYBACK = {
  /** The replay's clock ticks this often. */
  tickMs: 100,
  /** Two points further apart in time than this are a break in the path (no signal, phone off): the bus is held at the first and is not drawn gliding across the gap. */
  gapMs: 15_000,
  /** The most points drawn as the line on the map; more are thinned (the bus itself always moves on the full path). */
  drawMax: 2000,
} as const;

/** The rows of `track=samples` (`[at, lat, lng, kmh, heading]`) as points. Rows that are not rows are left out. */
export function toSamples(rows: readonly (readonly (number | null)[])[]): Sample[] {
  const out: Sample[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== 'number' || typeof row[1] !== 'number' || typeof row[2] !== 'number') continue;
    out.push({at: row[0], lat: row[1], lng: row[2], kmh: typeof row[3] === 'number' ? row[3] : null, heading: typeof row[4] === 'number' ? row[4] : null});
  }
  return out;
}

/** The points of `more` that come after the last of `have`, added in order (what a follow-up read returns may repeat the last point). */
export function appendSamples(have: readonly Sample[], more: readonly Sample[]): Sample[] {
  if (!more.length) return have as Sample[];
  const last = have.length ? have[have.length - 1].at : -Infinity;
  const fresh = more.filter((point) => point.at > last).sort((a, b) => a.at - b.at);
  return fresh.length ? [...have, ...fresh] : (have as Sample[]);
}

/** The index of the last point at or before `atMs`, or -1 when the time is before the first point. */
export function indexAt(samples: readonly Sample[], atMs: number): number {
  let low = 0;
  let high = samples.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (samples[middle].at <= atMs) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  return found;
}

export type PlacedBus = {at: number; lat: number; lng: number; kmh: number | null; heading: number | null; index: number; /** Between two points further apart than `PLAYBACK.gapMs`, or after the last one. */ held: boolean};

/** Where the bus was at `atMs`: on the point at or before it, or between that point and the next when they are close in time. Null when there are no points; before the first, the first. */
export function positionAt(samples: readonly Sample[], atMs: number): PlacedBus | null {
  if (!samples.length) return null;
  const index = indexAt(samples, atMs);
  if (index < 0) { const first = samples[0]; return {at: first.at, lat: first.lat, lng: first.lng, kmh: first.kmh, heading: first.heading, index: 0, held: true}; }
  const from = samples[index];
  const to = samples[index + 1];
  if (!to) return {at: from.at, lat: from.lat, lng: from.lng, kmh: from.kmh, heading: from.heading, index, held: atMs - from.at > PLAYBACK.gapMs};
  const span = to.at - from.at;
  if (span > PLAYBACK.gapMs) return {at: from.at, lat: from.lat, lng: from.lng, kmh: from.kmh, heading: from.heading, index, held: true};
  const share = span > 0 ? (atMs - from.at) / span : 0;
  return {
    at: atMs, lat: from.lat + (to.lat - from.lat) * share, lng: from.lng + (to.lng - from.lng) * share,
    kmh: from.kmh, heading: from.heading, index, held: false,
  };
}

/** The line to draw: all the points when they are few, else about `max` of them spread evenly, the first and the last always kept. */
export function drawn(samples: readonly Sample[], max: number = PLAYBACK.drawMax): {lat: number; lng: number}[] {
  if (samples.length <= max || max < 2) return samples.map(({lat, lng}) => ({lat, lng}));
  const step = (samples.length - 1) / (max - 1);
  const out: {lat: number; lng: number}[] = [];
  for (let i = 0; i < max; i += 1) { const point = samples[Math.round(i * step)]; out.push({lat: point.lat, lng: point.lng}); }
  return out;
}

/** The clock after one tick of `tickMs` real milliseconds at `speed`×, not past `endMs`; `done` when it got there. */
export function advance(atMs: number, speed: number, endMs: number, tickMs: number = PLAYBACK.tickMs): {at: number; done: boolean} {
  const next = atMs + tickMs * speed;
  return next >= endMs ? {at: endMs, done: true} : {at: next, done: false};
}

/** Whole seconds of a stretch as «12:05» or «1:02:05» (a duration, not a time of day). */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${two(minutes)}:${two(seconds)}`;
}

/** «hh:mm:ss» of a time in Riyadh (the replay shows seconds, since the path is second by second). */
export function secondsText(atMs: number): string {
  if (!Number.isFinite(atMs)) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Riyadh', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'}).formatToParts(new Date(atMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}:${get('second')}`;
}

/** The gaps of a path (no points for longer than `PLAYBACK.gapMs`): where the signal was lost, for the replay to say so. */
export function gapsOf(samples: readonly Sample[]): {from: number; to: number}[] {
  const out: {from: number; to: number}[] = [];
  for (let i = 1; i < samples.length; i += 1) if (samples[i].at - samples[i - 1].at > PLAYBACK.gapMs) out.push({from: samples[i - 1].at, to: samples[i].at});
  return out;
}
