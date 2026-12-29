// School buses: tracking today and in the past, and how safely each trip was driven (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»).
//
// The numbers come from lib/bus-safety.ts (pure); this file reads the trail the crew's phone sent (lib/bus-live.ts), keeps one score row for each closed trip, and answers the
// same four questions for every office that may look at a school's buses: where are they now with how safely they drive, which trips were driven in these days, what happened
// on this trip (a replay) and which drivers need a look. The routes decide WHO may ask (the transport manager, Student Affairs, the school manager, the system administrator);
// everything here names the school of the signed session in every query, and nothing here writes except the closing score and the speed limit.
import {LIVE, thinTrail} from './bus-places.ts';
import {liveTrips} from './bus-live.ts';
import type {LiveOut} from './bus-live.ts';
import {trackOf, tripsWithTrack} from './bus-track.ts';
import {SAFETY, analyseTrip, bandOf, cleanLimit, isLimit, rankDrivers, summarise} from './bus-safety.ts';
import type {Band, DriverRank, Place, SafetyCounts, SafetyEvent, SafetyPoint, SafetyReport, Summary, TripScore} from './bus-safety.ts';
import type {BusProblem} from './bus-rules.ts';

/** Scores are kept this long (the trail itself only 30 days, LIVE.keepDays). */
export const SCORE_KEEP_DAYS = 180;
/** The longest period a history or a ranking may ask for. */
export const MAX_PERIOD_DAYS = 92;
const MAX_TRIPS = 300;
const MAX_ANALYSED_LIVE = 40;
const REPLAY_POINTS = 600;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

// ---- the school's speed limit -----------------------------------------------------------------------------------------------------------

export async function limitOf(db: D1Database, schoolId: string): Promise<number> {
  const row = await db.prepare('SELECT speed_limit_kmh FROM khotwa_bus_settings WHERE school_id = ?').bind(schoolId).first<{speed_limit_kmh: number}>();
  return row ? cleanLimit(row.speed_limit_kmh) : SAFETY.defaultLimitKmh;
}

/** The transport manager sets the limit the speeding is measured against: a whole number from 30 to 120. It applies to the trips that close after it; saved scores are not rewritten. */
export async function setLimit(db: D1Database, input: {schoolId: string; limitKmh: unknown; actorId: string; actorName: string; nowIso: string}): Promise<{ok: true; limitKmh: number} | {ok: false; problem: BusProblem}> {
  if (!isLimit(input.limitKmh)) return {ok: false, problem: 'bad_input'};
  await db.prepare(
    `INSERT INTO khotwa_bus_settings(school_id, speed_limit_kmh, updated_at, updated_by, updated_by_name) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(school_id) DO UPDATE SET speed_limit_kmh = excluded.speed_limit_kmh, updated_at = excluded.updated_at, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name`,
  ).bind(input.schoolId, input.limitKmh, input.nowIso, input.actorId, input.actorName.slice(0, 100)).run();
  return {ok: true, limitKmh: input.limitKmh};
}

// ---- the pieces of a trip ---------------------------------------------------------------------------------------------------------------

type PingRow = {trip_id: string; at: string; lat: number; lng: number; speed_kmh: number | null};
const pointOf = (row: PingRow): SafetyPoint => ({lat: row.lat, lng: row.lng, at: row.at, speedKmh: row.speed_kmh});

/** The trail of each trip, in time order. */
async function pingsOf(db: D1Database, schoolId: string, tripIds: readonly string[]): Promise<Map<string, SafetyPoint[]>> {
  const out = new Map<string, SafetyPoint[]>();
  if (!tripIds.length) return out;
  const rows = (await db.prepare(`SELECT trip_id, at, lat, lng, speed_kmh FROM khotwa_bus_pings WHERE school_id = ? AND trip_id IN (${tripIds.map(() => '?').join(',')}) ORDER BY trip_id, at LIMIT 30000`)
    .bind(schoolId, ...tripIds).all<PingRow>()).results;
  for (const row of rows) out.set(row.trip_id, [...(out.get(row.trip_id) ?? []), pointOf(row)]);
  return out;
}

type StopRow = {trip_id: string; seq: number; name: string; lat: number | null; lng: number | null; arrived_at: string; arrived_lat: number | null; arrived_lng: number | null};

async function stopsOf(db: D1Database, schoolId: string, tripIds: readonly string[]): Promise<Map<string, StopRow[]>> {
  const out = new Map<string, StopRow[]>();
  if (!tripIds.length) return out;
  const rows = (await db.prepare(
    `SELECT s.trip_id, s.seq, s.name, s.lat, s.lng, s.arrived_at, s.arrived_lat, s.arrived_lng FROM khotwa_bus_trip_stops s JOIN khotwa_bus_trips t ON t.id = s.trip_id
      WHERE t.school_id = ? AND s.trip_id IN (${tripIds.map(() => '?').join(',')}) ORDER BY s.trip_id, s.seq`,
  ).bind(schoolId, ...tripIds).all<StopRow>()).results;
  for (const row of rows) out.set(row.trip_id, [...(out.get(row.trip_id) ?? []), row]);
  return out;
}

/** The places of the route a long stop is judged against: where each stop is, and where the driver said «arrived». */
function placesOfStops(stops: readonly StopRow[]): Place[] {
  const places: Place[] = [];
  for (const stop of stops) {
    if (stop.lat !== null && stop.lng !== null) places.push({lat: stop.lat, lng: stop.lng});
    if (stop.arrived_lat !== null && stop.arrived_lng !== null) places.push({lat: stop.arrived_lat, lng: stop.arrived_lng});
  }
  return places;
}

export type Person = {id: string; name: string};

/**
 * Who drove each trip. The driver who started it; when the escort or the operator started it, the bus's one assigned driver; when that cannot be told (no driver, or two) nobody, and
 * the trip belongs to its bus only. A trip is never put on a driver's record by guessing between two.
 */
async function driversOf(db: D1Database, schoolId: string, trips: readonly {id: string; busId: string; startedBy: string}[]): Promise<Map<string, Person>> {
  const out = new Map<string, Person>();
  if (!trips.length) return out;
  const [staff, crew] = await db.batch([
    db.prepare("SELECT b.account_id, b.kind, a.full_name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ? AND a.school_id = ? AND b.kind = 'driver'").bind(schoolId, schoolId),
    db.prepare('SELECT bus_id, account_id FROM khotwa_bus_crew WHERE school_id = ?').bind(schoolId),
  ]);
  const drivers = new Map((staff.results as {account_id: string; full_name: string}[]).map((row) => [row.account_id, row.full_name]));
  const onBus = new Map<string, string[]>();
  for (const row of crew.results as {bus_id: string; account_id: string}[]) if (drivers.has(row.account_id)) onBus.set(row.bus_id, [...(onBus.get(row.bus_id) ?? []), row.account_id]);
  for (const trip of trips) {
    const assigned = onBus.get(trip.busId) ?? [];
    const id = drivers.has(trip.startedBy) ? trip.startedBy : assigned.length === 1 ? assigned[0] : '';
    if (id) out.set(trip.id, {id, name: drivers.get(id) as string});
  }
  return out;
}

const countsOf = (report: SafetyReport) => ({
  overspeed: report.counts.overspeed, severeOverspeed: report.counts.severeOverspeed, sudden: report.counts.suddenBrake + report.counts.suddenAccel,
  unplannedStop: report.counts.unplannedStop, gap: report.counts.gap,
});

// ---- the score of a closed trip ---------------------------------------------------------------------------------------------------------

type TripRow = {id: string; school_id: string; bus_id: string; bus_name: string; route_name: string; direction: string; service_date: string; started_at: string; started_by: string; status: string; closed_at: string};

/**
 * Called when a trip closes (a failure here never undoes the close): analyses the trail the phone sent, keeps one row of figures, and removes the scores older than 180 days.
 * Returns null when the trip is not the school's or is not closed.
 */
export async function scoreTrip(db: D1Database, schoolId: string, tripId: string, nowMs: number): Promise<{score: number | null; band: Band} | null> {
  const trip = await db.prepare('SELECT id, school_id, bus_id, bus_name, route_name, direction, service_date, started_at, started_by, status, closed_at FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(tripId, schoolId).first<TripRow>();
  if (!trip || trip.status !== 'closed') return null;
  const [pings, stops, limit, drivers] = await Promise.all([pingsOf(db, schoolId, [tripId]), stopsOf(db, schoolId, [tripId]), limitOf(db, schoolId), driversOf(db, schoolId, [{id: tripId, busId: trip.bus_id, startedBy: trip.started_by}])]);
  const report = analyseTrip({points: pings.get(tripId) ?? [], limitKmh: limit, knownPlaces: placesOfStops(stops.get(tripId) ?? []), startMs: Date.parse(trip.started_at), endMs: Date.parse(trip.closed_at)});
  const driver = drivers.get(tripId);
  const own = countsOf(report);
  const cutoff = new Date(nowMs - SCORE_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  await db.batch([
    db.prepare(
      `INSERT OR REPLACE INTO khotwa_bus_trip_scores(trip_id, school_id, service_date, bus_id, bus_name, route_name, direction, driver_id, driver_name, started_at, closed_at, limit_kmh, points, tracked_sec, distance_m,
         max_speed_kmh, score, overspeed, severe_overspeed, sudden, unplanned_stop, gap, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(tripId, schoolId, trip.service_date, trip.bus_id, trip.bus_name, trip.route_name, trip.direction, driver?.id ?? '', driver?.name ?? '', trip.started_at, trip.closed_at, report.limitKmh, report.points, report.trackedSec,
      report.distanceM, report.maxSpeedKmh, report.score, own.overspeed, own.severeOverspeed, own.sudden, own.unplannedStop, own.gap, new Date(nowMs).toISOString()),
    db.prepare('DELETE FROM khotwa_bus_trip_scores WHERE school_id = ? AND service_date < ?').bind(schoolId, cutoff),
  ]);
  return {score: report.score, band: report.band};
}

// ---- now: the open trips with how they are being driven ---------------------------------------------------------------------------------

export type SafetyBrief = {score: number | null; band: Band; limitKmh: number; maxSpeedKmh: number; distanceM: number; counts: SafetyCounts; /** The speed in the newest point, against the limit. */ speeding: boolean};
export type LiveSafe = LiveOut & {driver: Person | null; safety: SafetyBrief | null};

const brief = (report: SafetyReport, lastSpeed: number | null): SafetyBrief => ({
  score: report.score, band: report.band, limitKmh: report.limitKmh, maxSpeedKmh: report.maxSpeedKmh, distanceM: report.distanceM, counts: report.counts, speeding: lastSpeed !== null && lastSpeed > report.limitKmh,
});

/** The open trips of the school, each with where it is, who drives it and the safe-driving figures of the trip so far. */
export async function liveSafe(db: D1Database, schoolId: string, nowMs: number): Promise<LiveSafe[]> {
  const live = await liveTrips(db, schoolId, null, nowMs);
  if (!live.length) return [];
  const analysed = live.slice(0, MAX_ANALYSED_LIVE);
  const ids = analysed.map((trip) => trip.tripId);
  const marks = ids.map(() => '?').join(',');
  const [limit, pings, stops, trips] = await Promise.all([
    limitOf(db, schoolId), pingsOf(db, schoolId, ids), stopsOf(db, schoolId, ids),
    db.prepare(`SELECT id, bus_id, started_by, started_at FROM khotwa_bus_trips WHERE school_id = ? AND id IN (${marks})`).bind(schoolId, ...ids).all<{id: string; bus_id: string; started_by: string; started_at: string}>(),
  ]);
  const drivers = await driversOf(db, schoolId, trips.results.map((row) => ({id: row.id, busId: row.bus_id, startedBy: row.started_by})));
  const started = new Map(trips.results.map((row) => [row.id, Date.parse(row.started_at)]));
  return live.map((trip) => {
    if (!ids.includes(trip.tripId)) return {...trip, driver: drivers.get(trip.tripId) ?? null, safety: null};
    const points = pings.get(trip.tripId) ?? [];
    const report = analyseTrip({points, limitKmh: limit, knownPlaces: placesOfStops(stops.get(trip.tripId) ?? []), startMs: started.get(trip.tripId) ?? null});
    return {...trip, driver: drivers.get(trip.tripId) ?? null, safety: brief(report, trip.position && !trip.position.stale ? trip.position.speedKmh : null)};
  });
}

/** Every open trip of every school, for the system administrator's map (no safety analysis: it is the school's own screen that shows that). */
export async function liveEverywhere(db: D1Database, nowMs: number): Promise<(LiveOut & {schoolId: string; schoolName: string})[]> {
  const rows = (await db.prepare(
    `SELECT t.school_id, s.name AS school_name, t.id AS trip_id, t.bus_id, t.bus_name, t.route_name, t.direction, t.started_at, l.lat, l.lng, l.speed_kmh, l.heading, l.accuracy_m, l.at
       FROM khotwa_bus_trips t JOIN khotwa_schools s ON s.id = t.school_id LEFT JOIN khotwa_bus_live l ON l.trip_id = t.id AND l.school_id = t.school_id
      WHERE t.status = 'open' AND t.school_id <> 'default' ORDER BY s.name, t.started_at LIMIT 400`,
  ).all<{school_id: string; school_name: string; trip_id: string; bus_id: string; bus_name: string; route_name: string; direction: LiveOut['direction']; started_at: string; lat: number | null; lng: number | null; speed_kmh: number | null; heading: number | null; accuracy_m: number | null; at: string | null}>()).results;
  return rows.map((row) => {
    const has = row.lat !== null && row.lng !== null && !!row.at;
    const age = has ? Math.max(0, Math.round((nowMs - Date.parse(row.at as string)) / 1000)) : 0;
    return {
      schoolId: row.school_id, schoolName: row.school_name, tripId: row.trip_id, busId: row.bus_id, busName: row.bus_name, routeName: row.route_name, direction: row.direction, startedAt: row.started_at,
      position: has ? {lat: row.lat as number, lng: row.lng as number, speedKmh: row.speed_kmh, heading: row.heading, accuracyM: row.accuracy_m, at: row.at as string, ageSec: age, stale: age > LIVE.staleSec} : null,
    };
  });
}

// ---- the past: the trips of some days, one trip replayed, the drivers ranked --------------------------------------------------------------

export type HistoryTrip = {
  tripId: string; day: string; busId: string; busName: string; routeName: string; direction: string; startedAt: string; closedAt: string; open: boolean;
  driver: Person | null; score: number | null; band: Band; limitKmh: number | null; distanceM: number; maxSpeedKmh: number;
  overspeed: number; severeOverspeed: number; sudden: number; unplannedStop: number; gap: number;
  /** The trail is still kept, so the trip can be replayed on the map. */
  replayable: boolean;
  /** The path was kept point by point (about one a second): the replay is smooth and exact. Older trips only have the thinned trail. */
  detailed: boolean;
};

type HistoryRow = {
  id: string; bus_id: string; bus_name: string; route_name: string; direction: string; service_date: string; started_at: string; closed_at: string; status: string;
  driver_id: string | null; driver_name: string | null; score: number | null; limit_kmh: number | null; distance_m: number | null; max_speed_kmh: number | null;
  overspeed: number | null; severe_overspeed: number | null; sudden: number | null; unplanned_stop: number | null; gap: number | null; has_trail: number;
};

export async function historyOf(db: D1Database, schoolId: string, input: {from: string; to: string; busId?: string}): Promise<HistoryTrip[]> {
  const bus = input.busId ? ' AND t.bus_id = ?' : '';
  const rows = (await db.prepare(
    `SELECT t.id, t.bus_id, t.bus_name, t.route_name, t.direction, t.service_date, t.started_at, t.closed_at, t.status,
            s.driver_id, s.driver_name, s.score, s.limit_kmh, s.distance_m, s.max_speed_kmh, s.overspeed, s.severe_overspeed, s.sudden, s.unplanned_stop, s.gap,
            EXISTS(SELECT 1 FROM khotwa_bus_pings p WHERE p.trip_id = t.id AND p.school_id = t.school_id) AS has_trail
       FROM khotwa_bus_trips t LEFT JOIN khotwa_bus_trip_scores s ON s.trip_id = t.id AND s.school_id = t.school_id
      WHERE t.school_id = ? AND t.service_date BETWEEN ? AND ?${bus} ORDER BY t.started_at DESC LIMIT ${MAX_TRIPS}`,
  ).bind(schoolId, input.from, input.to, ...(input.busId ? [input.busId] : [])).all<HistoryRow>()).results;
  const detailed = await tripsWithTrack(db, schoolId, rows.map((row) => row.id));
  return rows.map((row) => ({
    tripId: row.id, day: row.service_date, busId: row.bus_id, busName: row.bus_name, routeName: row.route_name, direction: row.direction, startedAt: row.started_at, closedAt: row.closed_at, open: row.status === 'open',
    driver: row.driver_id ? {id: row.driver_id, name: row.driver_name ?? ''} : null, score: row.score, band: bandOf(row.score), limitKmh: row.limit_kmh, distanceM: row.distance_m ?? 0, maxSpeedKmh: row.max_speed_kmh ?? 0,
    overspeed: row.overspeed ?? 0, severeOverspeed: row.severe_overspeed ?? 0, sudden: row.sudden ?? 0, unplannedStop: row.unplanned_stop ?? 0, gap: row.gap ?? 0, replayable: row.has_trail === 1 || detailed.has(row.id), detailed: detailed.has(row.id),
  }));
}

export type Replay = {
  trip: {tripId: string; day: string; busId: string; busName: string; routeName: string; direction: string; startedAt: string; closedAt: string; open: boolean};
  driver: Person | null;
  /** The path, thinned to what the screen can draw. Empty when the trail is no longer kept (30 days). */
  points: SafetyPoint[];
  trailKept: boolean;
  /** The path is also kept point by point: ask for it with `track=samples`. */
  detailed: boolean;
  stops: {name: string; seq: number; lat: number | null; lng: number | null; arrivedAt: string}[];
  events: SafetyEvent[];
  report: Omit<SafetyReport, 'events'>;
  /** The score saved when the trip closed (it was judged against the limit of that day). */
  saved: {score: number | null; band: Band; limitKmh: number} | null;
};

/** One trip of the school replayed: the path, the stops, and the events found in it. Null when the trip is not the school's. */
export async function replayOf(db: D1Database, schoolId: string, tripId: string): Promise<Replay | null> {
  if (!idOk(tripId)) return null;
  const trip = await db.prepare('SELECT id, school_id, bus_id, bus_name, route_name, direction, service_date, started_at, started_by, status, closed_at FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(tripId, schoolId).first<TripRow>();
  if (!trip) return null;
  const [pings, stops, limit, drivers, saved] = await Promise.all([
    pingsOf(db, schoolId, [tripId]), stopsOf(db, schoolId, [tripId]), limitOf(db, schoolId), driversOf(db, schoolId, [{id: tripId, busId: trip.bus_id, startedBy: trip.started_by}]),
    db.prepare('SELECT score, limit_kmh, driver_id, driver_name FROM khotwa_bus_trip_scores WHERE trip_id = ? AND school_id = ?').bind(tripId, schoolId).first<{score: number | null; limit_kmh: number; driver_id: string; driver_name: string}>(),
  ]);
  const points = pings.get(tripId) ?? [];
  const detailed = await tripsWithTrack(db, schoolId, [tripId]);
  const open = trip.status === 'open';
  // A closed trip is shown against the limit it was judged by, so the replay and the saved score never disagree.
  const report = analyseTrip({points, limitKmh: saved?.limit_kmh ?? limit, knownPlaces: placesOfStops(stops.get(tripId) ?? []), startMs: Date.parse(trip.started_at), endMs: open ? null : Date.parse(trip.closed_at)});
  const {events, ...figures} = report;
  const driver = saved?.driver_id ? {id: saved.driver_id, name: saved.driver_name} : drivers.get(tripId) ?? null;
  return {
    trip: {tripId, day: trip.service_date, busId: trip.bus_id, busName: trip.bus_name, routeName: trip.route_name, direction: trip.direction, startedAt: trip.started_at, closedAt: trip.closed_at, open},
    driver, points: thinTrail(points, REPLAY_POINTS), trailKept: points.length > 0 || detailed.has(tripId), detailed: detailed.has(tripId),
    stops: (stops.get(tripId) ?? []).map((stop) => ({name: stop.name, seq: stop.seq, lat: stop.arrived_lat ?? stop.lat, lng: stop.arrived_lng ?? stop.lng, arrivedAt: stop.arrived_at})),
    events, report: figures, saved: saved ? {score: saved.score, band: bandOf(saved.score), limitKmh: saved.limit_kmh} : null,
  };
}

type ScoreRow = {trip_id: string; service_date: string; bus_id: string; bus_name: string; driver_id: string; driver_name: string; score: number | null; distance_m: number; max_speed_kmh: number; overspeed: number; severe_overspeed: number; sudden: number; unplanned_stop: number; gap: number};
const scoreOf = (row: ScoreRow): TripScore => ({
  tripId: row.trip_id, day: row.service_date, busId: row.bus_id, busName: row.bus_name, driverId: row.driver_id, driverName: row.driver_name, score: row.score, distanceM: row.distance_m, maxSpeedKmh: row.max_speed_kmh,
  overspeed: row.overspeed, severeOverspeed: row.severe_overspeed, sudden: row.sudden, unplannedStop: row.unplanned_stop, gap: row.gap,
});

export type Ranking = {
  /** The whole school over the period. */
  school: Summary;
  drivers: DriverRank[];
  buses: (Summary & {busId: string; busName: string})[];
};

export async function rankingOf(db: D1Database, schoolId: string, input: {from: string; to: string; busId?: string}): Promise<Ranking> {
  const bus = input.busId ? ' AND bus_id = ?' : '';
  const rows = (await db.prepare(
    `SELECT trip_id, service_date, bus_id, bus_name, driver_id, driver_name, score, distance_m, max_speed_kmh, overspeed, severe_overspeed, sudden, unplanned_stop, gap
       FROM khotwa_bus_trip_scores WHERE school_id = ? AND service_date BETWEEN ? AND ?${bus} ORDER BY service_date, trip_id LIMIT 10000`,
  ).bind(schoolId, input.from, input.to, ...(input.busId ? [input.busId] : [])).all<ScoreRow>()).results.map(scoreOf);
  return rankingFrom(rows);
}

export function rankingFrom(rows: readonly TripScore[]): Ranking {
  const byBus = new Map<string, TripScore[]>();
  for (const row of rows) byBus.set(row.busId, [...(byBus.get(row.busId) ?? []), row]);
  const buses = [...byBus.entries()].map(([busId, own]) => ({...summarise(own), busId, busName: own[own.length - 1].busName}))
    .sort((a, b) => (a.score === null ? 1 : 0) - (b.score === null ? 1 : 0) || (a.score ?? 0) - (b.score ?? 0) || a.busName.localeCompare(b.busName, 'ar'));
  return {school: summarise(rows), drivers: rankDrivers(rows), buses};
}

// ---- the system administrator: all the schools --------------------------------------------------------------------------------------

export type SchoolFleet = Summary & {schoolId: string; schoolName: string; buses: number; openTrips: number; stale: number};
export type Fleet = {schools: SchoolFleet[]; live: Awaited<ReturnType<typeof liveEverywhere>>; attention: (DriverRank & {schoolId: string; schoolName: string})[]};

/** Every school that has buses: how many are on the road, how they are driven over the period, and the drivers who need a look first. */
export async function fleetOf(db: D1Database, input: {from: string; to: string; nowMs: number}): Promise<Fleet> {
  const [schools, counts, scores, live] = await Promise.all([
    db.prepare("SELECT id, name FROM khotwa_schools WHERE id <> 'default' AND active = 1 ORDER BY name LIMIT 500").all<{id: string; name: string}>(),
    db.prepare('SELECT school_id, COUNT(*) AS n FROM khotwa_buses WHERE active = 1 GROUP BY school_id').all<{school_id: string; n: number}>(),
    db.prepare(
      `SELECT school_id, trip_id, service_date, bus_id, bus_name, driver_id, driver_name, score, distance_m, max_speed_kmh, overspeed, severe_overspeed, sudden, unplanned_stop, gap
         FROM khotwa_bus_trip_scores WHERE service_date BETWEEN ? AND ? ORDER BY service_date, trip_id LIMIT 20000`,
    ).bind(input.from, input.to).all<ScoreRow & {school_id: string}>(),
    liveEverywhere(db, input.nowMs),
  ]);
  const buses = new Map(counts.results.map((row) => [row.school_id, row.n]));
  const rowsOf = new Map<string, TripScore[]>();
  for (const row of scores.results) rowsOf.set(row.school_id, [...(rowsOf.get(row.school_id) ?? []), scoreOf(row)]);
  const fleet: SchoolFleet[] = [];
  const attention: Fleet['attention'] = [];
  for (const school of schools.results) {
    const own = rowsOf.get(school.id) ?? [];
    const openHere = live.filter((trip) => trip.schoolId === school.id);
    if (!buses.get(school.id) && !own.length && !openHere.length) continue;
    fleet.push({...summarise(own), schoolId: school.id, schoolName: school.name, buses: buses.get(school.id) ?? 0, openTrips: openHere.length, stale: openHere.filter((trip) => !trip.position || trip.position.stale).length});
    for (const driver of rankDrivers(own)) if (driver.score !== null && driver.score < SAFETY.goodFrom) attention.push({...driver, schoolId: school.id, schoolName: school.name});
  }
  attention.sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || b.severeOverspeed - a.severeOverspeed);
  return {schools: fleet.sort((a, b) => b.openTrips - a.openTrips || (a.score === null ? 1 : 0) - (b.score === null ? 1 : 0) || (a.score ?? 0) - (b.score ?? 0) || a.schoolName.localeCompare(b.schoolName, 'ar')), live, attention: attention.slice(0, 20)};
}

// ---- the question, read from the address ------------------------------------------------------------------------------------------------

/** A day «YYYY-MM-DD» that is a real date. */
export const isDay = (value: unknown): value is string => typeof value === 'string' && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export type Period = {from: string; to: string};

/** The days asked for: both given and in order and no longer than 92 days; otherwise the last seven days ending today. Never later than today. */
export function periodOf(params: URLSearchParams, today: string): Period & {clamped: boolean} {
  const given = params.get('to') ?? '';
  const to = isDay(given) && given <= today ? given : today;
  const defaultFrom = new Date(Date.parse(`${to}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const asked = params.get('from') ?? '';
  let from = isDay(asked) ? asked : defaultFrom;
  let clamped = false;
  if (from > to) { from = defaultFrom; clamped = true; }
  const earliest = new Date(Date.parse(`${to}T00:00:00Z`) - (MAX_PERIOD_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  if (from < earliest) { from = earliest; clamped = true; }
  return {from, to, clamped};
}

export type TrackAnswer = {status: number; body: Record<string, unknown>} | null;

/**
 * The read side, the same for every office that may look at one school's buses. `track` says what is asked:
 *   live      the open trips with where each is, who drives it and how it is being driven
 *   history   the trips of a period (from, to, optionally bus) with their scores
 *   replay    one trip (trip) with its path, stops and events
 *   samples   the path of one trip point by point (trip), or only what came after a time (after, milliseconds): the live map follows a trip with it
 *   ranking   the drivers, the buses and the school over a period
 * Returns null when the request does not ask for any of them, so the route goes on with its own business.
 */
export async function trackRead(db: D1Database, input: {schoolId: string; params: URLSearchParams; nowMs: number; today: string}): Promise<TrackAnswer> {
  const track = input.params.get('track');
  if (!track) return null;
  const nowIso = new Date(input.nowMs).toISOString();
  const limitKmh = await limitOf(db, input.schoolId);
  if (track === 'live') return {status: 200, body: {live: await liveSafe(db, input.schoolId, input.nowMs), limitKmh, now: nowIso}};
  if (track === 'replay') {
    const replay = await replayOf(db, input.schoolId, input.params.get('trip') ?? '');
    return replay ? {status: 200, body: {replay, now: nowIso}} : {status: 404, body: {error: 'غير موجود', problem: 'not_found'}};
  }
  if (track === 'samples') {
    const trip = input.params.get('trip') ?? '';
    const after = Number(input.params.get('after') ?? '0');
    const path = idOk(trip) && Number.isFinite(after) && after >= 0 ? await trackOf(db, input.schoolId, trip, Math.floor(after)) : null;
    return path ? {status: 200, body: {track: path, now: nowIso}} : {status: 404, body: {error: 'غير موجود', problem: 'not_found'}};
  }
  if (track === 'history' || track === 'ranking') {
    const period = periodOf(input.params, input.today);
    const bus = input.params.get('bus') ?? '';
    const driver = input.params.get('driver') ?? '';
    const direction = input.params.get('direction') ?? '';
    if ((bus && !idOk(bus)) || (driver && !idOk(driver)) || (direction && direction !== 'to_school' && direction !== 'from_school')) return {status: 400, body: {error: 'بيانات غير صحيحة', problem: 'bad_input'}};
    const filter = {from: period.from, to: period.to, busId: bus || undefined};
    // A driver and a direction narrow the history only (the ranking is of every driver; a school's morning and afternoon are one drive to it).
    const trips = track === 'history' ? (await historyOf(db, input.schoolId, filter)).filter((trip) => (!driver || trip.driver?.id === driver) && (!direction || trip.direction === direction)) : [];
    const body = track === 'history' ? {trips} : {ranking: await rankingOf(db, input.schoolId, filter)};
    return {status: 200, body: {...body, from: period.from, to: period.to, limitKmh, now: nowIso}};
  }
  return {status: 400, body: {error: 'بيانات غير صحيحة', problem: 'bad_input'}};
}
