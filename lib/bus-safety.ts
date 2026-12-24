// School buses: how safely a trip was driven (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»). Pure functions, no database and no DOM: the server (to keep a
// score when a trip closes and to replay a trip), the website (to explain the score) and the tests all use these same rules.
//
// What it can and cannot see. The only data is the position the crew's phone sends about every 10 seconds (lib/bus-live.ts) with the phone's own speed. From that it can
// tell, honestly: how fast the bus went, for how long above the limit, a very sudden change of speed between two points, a long stop away from every stop of the route, and
// a stretch with no points. It cannot see a harsh brake that lasts two seconds (that needs the phone's motion sensor, which is not used), so a «sudden change of speed» is
// a flag for a person to look at, never proof, and the screens say so.
import {distanceMeters} from './fushati/location.ts';
import {LIVE} from './bus-places.ts';

export const SAFETY = {
  /** The speed limit a school starts with, in km/h. The transport manager may change it between MIN and MAX (khotwa_bus_settings). */
  defaultLimitKmh: 80,
  minLimitKmh: 30,
  maxLimitKmh: 120,
  /** Above the limit by this much or less is «minor», up to the second figure «moderate», more is «severe». */
  overModerateKmh: 10,
  overSevereKmh: 25,
  /** Points above the limit that are farther apart than this (seconds) are two episodes. */
  episodeGapSec: 40,
  /** One single point is a speeding episode only when it is this far above the limit (a GPS jump is not). */
  singlePointKmh: 25,
  /** A sudden change of speed between two points: at least this many km/h, at least this fast (metres per second squared), between points at most this far apart in time. */
  suddenDeltaKmh: 35,
  suddenRateMps2: 1.8,
  suddenWithinSec: 20,
  /** A long stop: still (under this speed and not moving more than this far from where it began) for this long. */
  stopSpeedKmh: 3,
  stopRadiusM: 40,
  stopMinSec: 300,
  /** A stop is expected within this distance of a place of the route (a stop, or where the driver said «arrived»). */
  stopNearM: 150,
  /** Longer than this between two points while the trip is open is a gap in the tracking (the same figure that shows a bus as «not updating»). */
  gapSec: LIVE.staleSec,
  /** A speed worked out from two points is believed only up to this (km/h); above it the point is a GPS jump. */
  impossibleKmh: 200,
  /** Fewer points or less followed time than this and the trip gets no score (nothing fair can be said). */
  minPoints: 6,
  minTrackedSec: 120,
  /** What each thing costs the score, and the most each kind may cost. The score is 100 minus these. */
  weight: {minor: 3, moderate: 8, severe: 15, sudden: 4, unplannedStop: 5, gap: 2},
  cap: {overspeed: 50, sudden: 30, stops: 15, gaps: 10},
  /** The bands: this score or more. */
  excellentFrom: 90,
  goodFrom: 75,
  watchFrom: 60,
  /** How many events a replay lists at most. */
  maxEvents: 200,
} as const;

export type SafetyPoint = {lat: number; lng: number; at: string; speedKmh: number | null};
export type Place = {lat: number; lng: number};

export type SafetyKind = 'overspeed' | 'sudden_brake' | 'sudden_accel' | 'long_stop' | 'gap';
export type Severity = 'minor' | 'moderate' | 'severe' | 'info';
export type Band = 'excellent' | 'good' | 'watch' | 'risk' | 'unknown';

export type SafetyEvent = {
  kind: SafetyKind;
  severity: Severity;
  /** When it began and ended (the same for a single moment). */
  at: string;
  endAt: string;
  lat: number;
  lng: number;
  /** Whole seconds. */
  durationSec: number;
  /** The highest speed of an overspeed episode; the speed before and after for a sudden change; otherwise null. */
  speedKmh: number | null;
  fromKmh: number | null;
  toKmh: number | null;
};

export type SafetyCounts = {overspeed: number; severeOverspeed: number; suddenBrake: number; suddenAccel: number; unplannedStop: number; longStop: number; gap: number};
export type SafetyPenalties = {overspeed: number; sudden: number; stops: number; gaps: number};

export type SafetyReport = {
  limitKmh: number;
  points: number;
  trackedSec: number;
  distanceM: number;
  maxSpeedKmh: number;
  /** The mean of the speeds while moving; 0 when it never moved. */
  movingAvgKmh: number;
  events: SafetyEvent[];
  counts: SafetyCounts;
  penalties: SafetyPenalties;
  /** Whether a long stop could be judged against the places of the route (false when the route has no places: long stops are then only listed, never counted against the driver). */
  stopsJudged: boolean;
  /** 0–100, or null when there were too few points to say anything fair. */
  score: number | null;
  band: Band;
};

/** The limit as a whole number between the smallest and the largest the manager may set; anything else is the default. */
export function cleanLimit(value: unknown): number {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return SAFETY.defaultLimitKmh;
  const whole = Math.round(number);
  return whole < SAFETY.minLimitKmh || whole > SAFETY.maxLimitKmh ? SAFETY.defaultLimitKmh : whole;
}

/** True when the value is a limit the manager may set (for a request that must be refused, not corrected). */
export const isLimit = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= SAFETY.minLimitKmh && value <= SAFETY.maxLimitKmh;

export function bandOf(score: number | null): Band {
  if (score === null) return 'unknown';
  if (score >= SAFETY.excellentFrom) return 'excellent';
  if (score >= SAFETY.goodFrom) return 'good';
  if (score >= SAFETY.watchFrom) return 'watch';
  return 'risk';
}

export const BAND_TEXT: Record<Band, {ar: string; en: string}> = {
  excellent: {ar: 'ممتاز', en: 'Excellent'},
  good: {ar: 'جيد', en: 'Good'},
  watch: {ar: 'يحتاج متابعة', en: 'Needs follow-up'},
  risk: {ar: 'خطر', en: 'At risk'},
  unknown: {ar: 'لا تكفي البيانات', en: 'Not enough data'},
};

export const KIND_TEXT: Record<SafetyKind, {ar: string; en: string}> = {
  overspeed: {ar: 'سرعة فوق الحد', en: 'Over the speed limit'},
  sudden_brake: {ar: 'تباطؤ مفاجئ', en: 'Sudden slow-down'},
  sudden_accel: {ar: 'تسارع مفاجئ', en: 'Sudden speed-up'},
  long_stop: {ar: 'توقف طويل', en: 'Long stop'},
  gap: {ar: 'انقطاع التتبع', en: 'Tracking gap'},
};

export const SEVERITY_TEXT: Record<Severity, {ar: string; en: string}> = {
  minor: {ar: 'بسيطة', en: 'Minor'},
  moderate: {ar: 'متوسطة', en: 'Moderate'},
  severe: {ar: 'شديدة', en: 'Severe'},
  info: {ar: 'للعلم', en: 'For information'},
};

const seconds = (from: string, to: string): number => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
const place = (point: SafetyPoint): Place => ({lat: point.lat, lng: point.lng});

/** The speed of each point in km/h: the phone's own, or worked out from the move since the last point when the phone gave none (null when neither can be believed). */
function speedsOf(points: readonly SafetyPoint[]): (number | null)[] {
  return points.map((point, index) => {
    if (point.speedKmh !== null && Number.isFinite(point.speedKmh) && point.speedKmh >= 0) return point.speedKmh;
    if (index === 0) return null;
    const before = points[index - 1];
    const dt = seconds(before.at, point.at);
    if (dt < 1 || dt > SAFETY.gapSec) return null;
    const kmh = (distanceMeters(place(before), place(point)) / dt) * 3.6;
    return kmh > SAFETY.impossibleKmh ? null : Math.round(kmh * 10) / 10;
  });
}

/** Points with a valid time, in time order, one to a moment. */
function tidy(points: readonly SafetyPoint[]): SafetyPoint[] {
  const valid = points.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng) && Number.isFinite(Date.parse(point.at)));
  valid.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return valid.filter((point, index) => index === 0 || point.at !== valid[index - 1].at);
}

function overspeedEvents(points: readonly SafetyPoint[], speeds: readonly (number | null)[], limit: number): SafetyEvent[] {
  const events: SafetyEvent[] = [];
  let run: number[] = [];
  const close = () => {
    if (!run.length) return;
    let peak = run[0];
    for (const index of run) if ((speeds[index] as number) > (speeds[peak] as number)) peak = index;
    const top = speeds[peak] as number;
    const over = top - limit;
    if (run.length >= 2 || over >= SAFETY.singlePointKmh) {
      const severity: Severity = over > SAFETY.overSevereKmh ? 'severe' : over > SAFETY.overModerateKmh ? 'moderate' : 'minor';
      events.push({
        kind: 'overspeed', severity, at: points[run[0]].at, endAt: points[run[run.length - 1]].at, lat: points[peak].lat, lng: points[peak].lng,
        durationSec: seconds(points[run[0]].at, points[run[run.length - 1]].at), speedKmh: Math.round(top), fromKmh: null, toKmh: null,
      });
    }
    run = [];
  };
  for (let index = 0; index < points.length; index += 1) {
    const speed = speeds[index];
    if (speed === null || speed <= limit) { close(); continue; }
    if (run.length && seconds(points[run[run.length - 1]].at, points[index].at) > SAFETY.episodeGapSec) close();
    run.push(index);
  }
  close();
  return events;
}

function suddenEvents(points: readonly SafetyPoint[], speeds: readonly (number | null)[]): SafetyEvent[] {
  const events: SafetyEvent[] = [];
  for (let index = 1; index < points.length; index += 1) {
    const before = speeds[index - 1];
    const after = speeds[index];
    if (before === null || after === null) continue;
    const dt = seconds(points[index - 1].at, points[index].at);
    if (dt < 1 || dt > SAFETY.suddenWithinSec) continue;
    const delta = after - before;
    if (Math.abs(delta) < SAFETY.suddenDeltaKmh || Math.abs(delta) / 3.6 / dt < SAFETY.suddenRateMps2) continue;
    const braking = delta < 0;
    events.push({
      kind: braking ? 'sudden_brake' : 'sudden_accel', severity: Math.abs(delta) >= SAFETY.suddenDeltaKmh * 1.6 ? 'severe' : 'moderate',
      at: points[index - 1].at, endAt: points[index].at, lat: points[index].lat, lng: points[index].lng, durationSec: dt,
      speedKmh: null, fromKmh: Math.round(before), toKmh: Math.round(after),
    });
  }
  return events;
}

function stopEvents(points: readonly SafetyPoint[], speeds: readonly (number | null)[], known: readonly Place[]): SafetyEvent[] {
  const events: SafetyEvent[] = [];
  const still = (index: number, anchor: number): boolean => {
    const speed = speeds[index];
    return (speed === null || speed < SAFETY.stopSpeedKmh) && distanceMeters(place(points[anchor]), place(points[index])) <= SAFETY.stopRadiusM;
  };
  let start = 0;
  while (start < points.length) {
    const first = speeds[start];
    if (first !== null && first >= SAFETY.stopSpeedKmh) { start += 1; continue; }
    let end = start;
    while (end + 1 < points.length && still(end + 1, start) && seconds(points[end].at, points[end + 1].at) <= SAFETY.gapSec) end += 1;
    const length = seconds(points[start].at, points[end].at);
    // Waiting at the very start (before leaving) or at the very end (parked) of the trip is not a stop on the way.
    const inside = start > 0 && end < points.length - 1;
    if (inside && length >= SAFETY.stopMinSec) {
      const here = place(points[start]);
      const planned = known.some((spot) => distanceMeters(spot, here) <= SAFETY.stopNearM);
      if (!planned) {
        events.push({kind: 'long_stop', severity: known.length ? 'moderate' : 'info', at: points[start].at, endAt: points[end].at, lat: here.lat, lng: here.lng, durationSec: length, speedKmh: null, fromKmh: null, toKmh: null});
      }
    }
    start = end + 1;
  }
  return events;
}

function gapEvents(points: readonly SafetyPoint[], span: {startMs?: number | null; endMs?: number | null}): SafetyEvent[] {
  const events: SafetyEvent[] = [];
  const add = (fromIso: string, toIso: string, where: SafetyPoint) => events.push({
    kind: 'gap', severity: 'minor', at: fromIso, endAt: toIso, lat: where.lat, lng: where.lng, durationSec: seconds(fromIso, toIso), speedKmh: null, fromKmh: null, toKmh: null,
  });
  for (let index = 1; index < points.length; index += 1) {
    if (seconds(points[index - 1].at, points[index].at) > SAFETY.gapSec) add(points[index - 1].at, points[index].at, points[index - 1]);
  }
  if (points.length && span.startMs && (Date.parse(points[0].at) - span.startMs) / 1000 > SAFETY.gapSec) add(new Date(span.startMs).toISOString(), points[0].at, points[0]);
  const last = points[points.length - 1];
  if (last && span.endMs && (span.endMs - Date.parse(last.at)) / 1000 > SAFETY.gapSec) add(last.at, new Date(span.endMs).toISOString(), last);
  return events;
}

export type AnalyseInput = {
  points: readonly SafetyPoint[];
  limitKmh?: number;
  /** The places of the route (its stops, and where the driver said «arrived»). Empty or missing: long stops are listed but not counted against the driver. */
  knownPlaces?: readonly Place[];
  /** When the trip started and (for a closed trip) ended, so that a phone that never sent, or stopped sending early, shows as a gap. */
  startMs?: number | null;
  endMs?: number | null;
};

const EMPTY_COUNTS: SafetyCounts = {overspeed: 0, severeOverspeed: 0, suddenBrake: 0, suddenAccel: 0, unplannedStop: 0, longStop: 0, gap: 0};

/** Everything about one trip: the events, the figures and the score. */
export function analyseTrip(input: AnalyseInput): SafetyReport {
  const limit = cleanLimit(input.limitKmh ?? SAFETY.defaultLimitKmh);
  const points = tidy(input.points);
  const speeds = speedsOf(points);
  const known = (input.knownPlaces ?? []).filter((spot) => Number.isFinite(spot.lat) && Number.isFinite(spot.lng));

  let distanceM = 0;
  let trackedSec = 0;
  for (let index = 1; index < points.length; index += 1) {
    const dt = seconds(points[index - 1].at, points[index].at);
    if (dt < 1 || dt > SAFETY.gapSec) continue;
    const metres = distanceMeters(place(points[index - 1]), place(points[index]));
    if ((metres / dt) * 3.6 > SAFETY.impossibleKmh) continue;
    distanceM += metres;
    trackedSec += dt;
  }
  const moving = speeds.filter((speed): speed is number => speed !== null && speed >= SAFETY.stopSpeedKmh);
  const maxSpeedKmh = Math.round(Math.max(0, ...speeds.filter((speed): speed is number => speed !== null)));

  const events = [
    ...overspeedEvents(points, speeds, limit), ...suddenEvents(points, speeds), ...stopEvents(points, speeds, known),
    ...gapEvents(points, {startMs: input.startMs, endMs: input.endMs}),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const counts: SafetyCounts = {...EMPTY_COUNTS};
  let overspeed = 0;
  let sudden = 0;
  let stops = 0;
  let gaps = 0;
  for (const event of events) {
    if (event.kind === 'overspeed') {
      counts.overspeed += 1;
      if (event.severity === 'severe') counts.severeOverspeed += 1;
      overspeed += SAFETY.weight[event.severity === 'info' ? 'minor' : event.severity];
    } else if (event.kind === 'sudden_brake') { counts.suddenBrake += 1; sudden += SAFETY.weight.sudden; }
    else if (event.kind === 'sudden_accel') { counts.suddenAccel += 1; sudden += SAFETY.weight.sudden; }
    else if (event.kind === 'long_stop') {
      counts.longStop += 1;
      if (event.severity !== 'info') { counts.unplannedStop += 1; stops += SAFETY.weight.unplannedStop; }
    } else { counts.gap += 1; gaps += SAFETY.weight.gap; }
  }
  const penalties: SafetyPenalties = {
    overspeed: Math.min(SAFETY.cap.overspeed, overspeed), sudden: Math.min(SAFETY.cap.sudden, sudden),
    stops: Math.min(SAFETY.cap.stops, stops), gaps: Math.min(SAFETY.cap.gaps, gaps),
  };
  const enough = points.length >= SAFETY.minPoints && trackedSec >= SAFETY.minTrackedSec;
  const score = enough ? Math.max(0, Math.round(100 - penalties.overspeed - penalties.sudden - penalties.stops - penalties.gaps)) : null;

  return {
    limitKmh: limit, points: points.length, trackedSec, distanceM: Math.round(distanceM), maxSpeedKmh,
    movingAvgKmh: moving.length ? Math.round(moving.reduce((sum, speed) => sum + speed, 0) / moving.length) : 0,
    events: events.slice(0, SAFETY.maxEvents), counts, penalties, stopsJudged: known.length > 0, score, band: bandOf(score),
  };
}

// ---- a driver, a bus, a school over many trips ---------------------------------------------------------------------------------------------

/** What is kept of one closed trip (khotwa_bus_trip_scores) and what a ranking is made from. */
export type TripScore = {
  tripId: string; day: string; busId: string; busName: string; driverId: string; driverName: string;
  score: number | null; distanceM: number; maxSpeedKmh: number; overspeed: number; severeOverspeed: number; sudden: number; unplannedStop: number; gap: number;
};

export type Summary = {trips: number; scored: number; score: number | null; band: Band; distanceM: number; maxSpeedKmh: number; overspeed: number; severeOverspeed: number; sudden: number; unplannedStop: number; gap: number};

/** The mean score of the scored trips (a trip without a score does not count for or against), and the totals. */
export function summarise(rows: readonly TripScore[]): Summary {
  const scored = rows.filter((row) => row.score !== null);
  const mean = scored.length ? Math.round(scored.reduce((sum, row) => sum + (row.score as number), 0) / scored.length) : null;
  return {
    trips: rows.length, scored: scored.length, score: mean, band: bandOf(mean),
    distanceM: rows.reduce((sum, row) => sum + row.distanceM, 0), maxSpeedKmh: Math.max(0, ...rows.map((row) => row.maxSpeedKmh)),
    overspeed: rows.reduce((sum, row) => sum + row.overspeed, 0), severeOverspeed: rows.reduce((sum, row) => sum + row.severeOverspeed, 0),
    sudden: rows.reduce((sum, row) => sum + row.sudden, 0), unplannedStop: rows.reduce((sum, row) => sum + row.unplannedStop, 0), gap: rows.reduce((sum, row) => sum + row.gap, 0),
  };
}

export type DriverRank = Summary & {driverId: string; driverName: string; busNames: string[]};

/**
 * The drivers of a set of trips, the ones who need a look first: lowest score first, a driver with no scored trip last, ties by more severe speeding and then by name.
 * A trip with no known driver is not ranked (it belongs to its bus only).
 */
export function rankDrivers(rows: readonly TripScore[]): DriverRank[] {
  const by = new Map<string, TripScore[]>();
  for (const row of rows) {
    if (!row.driverId) continue;
    by.set(row.driverId, [...(by.get(row.driverId) ?? []), row]);
  }
  const ranks = [...by.entries()].map(([driverId, own]) => ({
    ...summarise(own), driverId, driverName: own[own.length - 1].driverName, busNames: [...new Set(own.map((row) => row.busName).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar')),
  }));
  return ranks.sort((a, b) => (a.score === null ? 1 : 0) - (b.score === null ? 1 : 0) || (a.score ?? 0) - (b.score ?? 0) || b.severeOverspeed - a.severeOverspeed || a.driverName.localeCompare(b.driverName, 'ar'));
}

/** Meters as «12.4 كم» / «350 م». */
export function distanceText(metres: number, en = false): string {
  if (metres < 1000) return en ? `${Math.round(metres)} m` : `${Math.round(metres)} م`;
  const km = Math.round(metres / 100) / 10;
  return en ? `${km} km` : `${km} كم`;
}

/** «4 د 10 ث» / «45 s». */
export function durationText(sec: number, en = false): string {
  if (sec < 60) return en ? `${sec} s` : `${sec} ث`;
  const minutes = Math.floor(sec / 60);
  const rest = sec % 60;
  if (minutes >= 60) return en ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${Math.floor(minutes / 60)} س ${minutes % 60} د`;
  return en ? `${minutes} min${rest ? ` ${rest} s` : ''}` : `${minutes} د${rest ? ` ${rest} ث` : ''}`;
}

/** One line for an event, in Arabic or English, for the list under the map. */
export function eventLine(event: SafetyEvent, limitKmh: number, en = false): string {
  const kind = KIND_TEXT[event.kind][en ? 'en' : 'ar'];
  if (event.kind === 'overspeed') return en ? `${kind}: ${event.speedKmh} km/h (limit ${limitKmh}) for ${durationText(event.durationSec, true)}` : `${kind}: ${event.speedKmh} كم/س (الحد ${limitKmh}) لمدة ${durationText(event.durationSec)}`;
  if (event.kind === 'sudden_brake' || event.kind === 'sudden_accel') return en ? `${kind}: ${event.fromKmh} → ${event.toKmh} km/h in ${event.durationSec} s` : `${kind}: من ${event.fromKmh} إلى ${event.toKmh} كم/س خلال ${event.durationSec} ث`;
  return en ? `${kind}: ${durationText(event.durationSec, true)}` : `${kind}: ${durationText(event.durationSec)}`;
}
