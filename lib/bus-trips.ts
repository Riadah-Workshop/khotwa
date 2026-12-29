// School buses: a trip from its start to its close, on the platform database (docs/SCHOOL-BUS.md). The rules are in lib/bus-rules.ts; this file reads and
// writes the rows and never decides anything the rules decide.
//
// Everything here takes the school from the signed session, never from the request, and names it in every query. The routes check who the caller is
// and which buses are theirs; this file checks the trip belongs to the school.
import {
  EVENTS_PER_MINUTE, alightsAt, boardsAt, closeProblems, dueChecks, effectiveEvents, eventTime, joinFlags, reasonParts, recentScan, scanDecision, splitFlags, statusesOf, tripState,
} from './bus-rules.ts';
import type {BusProblem, CloseProblem, Direction, EventKind, EventMethod, ReadBy, RiderStatus, ScanWish, TripCounts, TripEvent, TripRider, TripStop} from './bus-rules.ts';
import {excusedOn} from './bus-absence.ts';
import {dayPlan, tripSeed} from './bus-plan.ts';
import {plannedAt} from './bus-late.ts';
import {alightPlace} from './bus-near-read.ts';
import type {RouteProvider} from './bus-planner.ts';

export type Actor = {kind: 'account' | 'device'; id: string; name: string};
export type Student = {id: string; name: string; grade: string; classroom: string};

type TripRow = {
  id: string; school_id: string; route_id: string; bus_id: string; direction: Direction; service_date: string; bus_name: string; route_name: string; status: 'open' | 'closed';
  started_at: string; started_by: string; started_by_name: string; rear_check_at: string; rear_check_by: string; closed_at: string; closed_by: string; closed_by_name: string;
  boarded: number; alighted: number; skipped: number; breakdown_at: string; breakdown_by_name: string;
};
type StopRow = {stop_id: string; seq: number; name: string; lat: number | null; lng: number | null; arrived_at: string; arrived_by: string; arrived_lat: number | null; arrived_lng: number | null; planned_at: string};
type RiderDb = {student_id: string; student_name: string; grade: string; classroom: string; stop_id: string};
type EventDb = {
  id: string; request_id: string; kind: EventKind; student_id: string; student_name: string; stop_id: string; method: EventMethod; reason: string; voids_event_id: string; flags: string;
  actor_kind: 'account' | 'device'; actor_id: string; actor_name: string; occurred_at: string; received_at: string; device_at: string;
};
export type LoadedTrip = {trip: TripRow; stops: StopRow[]; riders: RiderDb[]; events: EventDb[]};

const TRIP_COLUMNS = `id, school_id, route_id, bus_id, direction, service_date, bus_name, route_name, status, started_at, started_by, started_by_name, rear_check_at, rear_check_by,
  closed_at, closed_by, closed_by_name, boarded, alighted, skipped, breakdown_at, breakdown_by_name`;
const EVENT_COLUMNS = 'id, request_id, kind, student_id, student_name, stop_id, method, reason, voids_event_id, flags, actor_kind, actor_id, actor_name, occurred_at, received_at, device_at';

const toEvent = (row: EventDb): TripEvent => ({
  id: row.id, kind: row.kind, studentId: row.student_id, stopId: row.stop_id, method: row.method, reason: row.reason, voidsEventId: row.voids_event_id, flags: row.flags,
  occurredAt: row.occurred_at, receivedAt: row.received_at, actorName: row.actor_name,
});

export async function loadTrip(db: D1Database, schoolId: string, tripId: string): Promise<LoadedTrip | null> {
  const trip = await db.prepare(`SELECT ${TRIP_COLUMNS} FROM khotwa_bus_trips WHERE id = ? AND school_id = ?`).bind(tripId, schoolId).first<TripRow>();
  if (!trip) return null;
  const [stops, riders, events] = await db.batch([
    db.prepare('SELECT stop_id, seq, name, lat, lng, arrived_at, arrived_by, arrived_lat, arrived_lng, planned_at FROM khotwa_bus_trip_stops WHERE trip_id = ? ORDER BY seq').bind(tripId),
    db.prepare('SELECT student_id, student_name, grade, classroom, stop_id FROM khotwa_bus_trip_riders WHERE trip_id = ? ORDER BY student_name').bind(tripId),
    db.prepare(`SELECT ${EVENT_COLUMNS} FROM khotwa_bus_events WHERE trip_id = ? ORDER BY occurred_at, received_at, id`).bind(tripId),
  ]);
  return {trip, stops: stops.results as StopRow[], riders: riders.results as RiderDb[], events: events.results as EventDb[]};
}

// ---- what the apps are shown ----------------------------------------------------------------------------------------------------------

export type LogOut = {
  id: string; kind: EventKind; studentId: string; studentName: string; stopName: string; method: EventMethod; reason: string; flags: string[]; at: string; actorName: string; voided: boolean;
};
export type TripOut = {
  id: string; busId: string; busName: string; routeId: string; routeName: string; direction: Direction; date: string; status: 'open' | 'closed';
  startedAt: string; startedByName: string; rearCheckAt: string; closedAt: string; closedByName: string;
  /** When the crew pressed the breakdown button (empty: the bus has not broken down) and who pressed it. */
  breakdownAt: string; breakdownByName: string;
  /** Who reads the children on this bus: the driver's phone, or the readers fixed in it. On a bus with fixed readers the driver's screen keeps the camera shut for children (the sticker and the hand entry stay). Filled by `tripView`. */
  readBy: ReadBy;
  /** Children who showed their card on this bus, are still on it, and are not on its list: the driver's screen asks him to take each off. Filled by `tripView` (it asks the database where each belongs). */
  wrong: WrongBus[];
  stops: {id: string; seq: number; name: string; arrivedAt: string; riders: number; lat: number | null; lng: number | null}[];
  riders: {studentId: string; name: string; grade: string; classroom: string; stopId: string; status: RiderStatus; lastAt: string; method: string; flags: string[]; onList: boolean}[];
  counts: TripCounts;
  /** Everybody on the trip's list has a row (on the bus, off it, or not riding): the count is complete. False while anybody is still unaccounted for. */
  allAccounted: boolean;
  due: {studentId: string; name: string; stopId: string; stopName: string; need: 'board' | 'alight'; since: string}[];
  problems: {code: CloseProblem['code']; students: {studentId: string; name: string}[]}[];
  log: LogOut[];
};

/** The trip as the apps read it, worked out from the rows and the clock. A closed trip has nothing due and nothing blocking. */
export function tripOut(loaded: LoadedTrip, nowMs: number): TripOut {
  const {trip} = loaded;
  const events = loaded.events.map(toEvent);
  const effective = effectiveEvents(events);
  const riders: TripRider[] = loaded.riders.map((row) => ({studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, stopId: row.stop_id}));
  const names = new Map(loaded.events.filter((row) => row.student_name).map((row) => [row.student_id, row.student_name] as const));
  const {rows, counts} = tripState(riders, effective, names);
  const stops: TripStop[] = loaded.stops.map((row) => ({stopId: row.stop_id, seq: row.seq, name: row.name, arrivedAt: row.arrived_at}));
  const open = trip.status === 'open';
  const due = open ? dueChecks({direction: trip.direction, stops, riders, statuses: statusesOf(effective), nowMs}) : [];
  const problems = open ? closeProblems({rows, effective, rearCheckAt: trip.rear_check_at}) : [];
  const stopName = new Map(loaded.stops.map((row) => [row.stop_id, row.name] as const));
  const taken = new Set(events.filter((event) => event.kind === 'void').map((event) => event.voidsEventId));
  const log = loaded.events.map((row): LogOut => ({
    id: row.id, kind: row.kind, studentId: row.student_id, studentName: row.student_name, stopName: stopName.get(row.stop_id) ?? '', method: row.method, reason: row.reason,
    flags: splitFlags(row.flags), at: row.occurred_at, actorName: row.actor_name, voided: taken.has(row.id),
  })).reverse().slice(0, 120);
  return {
    id: trip.id, busId: trip.bus_id, busName: trip.bus_name, routeId: trip.route_id, routeName: trip.route_name, direction: trip.direction, date: trip.service_date, status: trip.status,
    startedAt: trip.started_at, startedByName: trip.started_by_name, rearCheckAt: trip.rear_check_at, closedAt: trip.closed_at, closedByName: trip.closed_by_name,
    breakdownAt: trip.breakdown_at, breakdownByName: trip.breakdown_by_name, readBy: 'phone', wrong: [],
    stops: loaded.stops.map((row) => ({id: row.stop_id, seq: row.seq, name: row.name, arrivedAt: row.arrived_at, riders: loaded.riders.filter((rider) => rider.stop_id === row.stop_id).length, lat: row.lat, lng: row.lng})),
    riders: rows.map((row) => ({studentId: row.studentId, name: row.studentName, grade: row.grade, classroom: row.classroom, stopId: row.stopId, status: row.status, lastAt: row.lastAt, method: row.method, flags: splitFlags(row.flags), onList: row.onList})),
    counts,
    allAccounted: open && counts.riders > 0 && counts.pending === 0,
    due: due.map((item) => ({studentId: item.studentId, name: item.studentName, stopId: item.stopId, stopName: item.stopName, need: item.need, since: item.since})),
    problems: problems.map((problem) => ({code: problem.code, students: problem.students.map((student) => ({studentId: student.studentId, name: student.studentName}))})),
    log,
  };
}

export async function tripView(db: D1Database, schoolId: string, tripId: string, nowMs: number): Promise<TripOut | null> {
  const loaded = await loadTrip(db, schoolId, tripId);
  if (!loaded) return null;
  const bus = await db.prepare('SELECT read_by FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(loaded.trip.bus_id, schoolId).first<{read_by: string}>();
  return {...tripOut(loaded, nowMs), readBy: bus?.read_by === 'readers' ? 'readers' : 'phone', wrong: await outstandingWrong(db, loaded)};
}

/** The children on a bus that is not theirs who are still on it (the newest few): a boarding flagged `not_on_route` that nobody took back and that was not followed by his leaving. */
async function outstandingWrong(db: D1Database, loaded: LoadedTrip): Promise<WrongBus[]> {
  if (loaded.trip.status !== 'open' || !loaded.events.some((row) => row.kind === 'board' && row.flags.includes('not_on_route'))) return [];
  const statuses = statusesOf(effectiveEvents(loaded.events.map(toEvent)));
  const taken = new Set(loaded.events.filter((row) => row.kind === 'void').map((row) => row.voids_event_id));
  const seen = new Set<string>();
  const rows = [...loaded.events].reverse().filter((row) => {
    if (row.kind !== 'board' || !splitFlags(row.flags).includes('not_on_route') || taken.has(row.id) || seen.has(row.student_id)) return false;
    seen.add(row.student_id);
    return statuses.get(row.student_id) === 'on_bus';
  }).slice(0, 5);
  const out: WrongBus[] = [];
  for (const row of rows) out.push({eventId: row.id, studentId: row.student_id, studentName: row.student_name, routes: await ownRoutes(db, loaded.trip.school_id, row.student_id, loaded.trip.direction)});
  return out;
}

/** The open trip of each of these buses, if any (the driver's app opens on it). */
export async function openTripsOf(db: D1Database, schoolId: string, busIds: readonly string[]): Promise<{id: string; busId: string}[]> {
  if (!busIds.length) return [];
  return (await db.prepare(`SELECT id, bus_id AS busId FROM khotwa_bus_trips WHERE school_id = ? AND status = 'open' AND bus_id IN (${busIds.map(() => '?').join(',')})`).bind(schoolId, ...busIds).all<{id: string; busId: string}>()).results;
}

// ---- starting -------------------------------------------------------------------------------------------------------------------------

/**
 * Start today's trip of a route. The stops and the children on the route at this moment are copied into the trip, so changing the route later changes
 * nothing about a trip that began. Asking again for a trip that is open returns it (the escort opens the driver's trip); a finished one is refused.
 */
export async function startTrip(db: D1Database, input: {schoolId: string; routeId: string; actor: Actor; day: string; nowIso: string; /** A road network to ask for the order of an auto route's stops; the offline method is used without it or when it cannot answer. */ provider?: RouteProvider | null}): Promise<{ok: true; tripId: string; created: boolean} | {ok: false; problem: BusProblem}> {
  const route = await db.prepare(
    `SELECT r.id, r.name, r.direction, r.bus_id, r.plan_mode, r.planned_start, r.active AS route_active, b.name AS bus_name, b.active AS bus_active
       FROM khotwa_bus_routes r JOIN khotwa_buses b ON b.id = r.bus_id WHERE r.id = ? AND r.school_id = ? AND b.school_id = ?`,
  ).bind(input.routeId, input.schoolId, input.schoolId).first<{id: string; name: string; direction: Direction; bus_id: string; plan_mode: string; planned_start: string; route_active: number; bus_name: string; bus_active: number}>();
  if (!route) return {ok: false, problem: 'not_found'};
  if (!route.route_active || !route.bus_active) return {ok: false, problem: 'inactive'};
  const same = async (): Promise<{ok: true; tripId: string; created: boolean} | {ok: false; problem: BusProblem} | null> => {
    const existing = await db.prepare('SELECT id, status FROM khotwa_bus_trips WHERE route_id = ? AND service_date = ?').bind(route.id, input.day).first<{id: string; status: string}>();
    if (!existing) return null;
    return existing.status === 'open' ? {ok: true, tripId: existing.id, created: false} : {ok: false, problem: 'trip_done'};
  };
  const found = await same();
  if (found) return found;
  if (await db.prepare("SELECT 1 FROM khotwa_bus_trips WHERE bus_id = ? AND status = 'open'").bind(route.bus_id).first()) return {ok: false, problem: 'bus_busy'};
  const tripId = crypto.randomUUID();
  // An auto route has no stops of its own: today's stops come from where the children's parents put the pick-up places, the children who are riding today, and the order that keeps the road short.
  const auto = route.plan_mode === 'auto' ? await dayPlan(db, {schoolId: input.schoolId, routeId: route.id, day: input.day, provider: input.provider ?? null}) : null;
  const seed = auto ? tripSeed(auto) : null;
  try {
    await db.batch([
      db.prepare(
        `INSERT INTO khotwa_bus_trips(id, school_id, route_id, bus_id, direction, service_date, bus_name, route_name, status, started_at, started_by, started_by_name, plan_source, plan_distance_m, plan_minutes)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`,
      ).bind(tripId, input.schoolId, route.id, route.bus_id, route.direction, input.day, route.bus_name, route.name, input.nowIso, input.actor.id, input.actor.name, auto ? auto.plan.source : '', auto ? auto.plan.distanceM : 0, auto ? auto.plan.minutes : 0),
      ...(seed
        ? [
          ...seed.stops.map((stop) => db.prepare('INSERT INTO khotwa_bus_trip_stops(trip_id, stop_id, seq, name, lat, lng) VALUES(?, ?, ?, ?, ?, ?)').bind(tripId, stop.id, stop.seq, stop.name, stop.lat, stop.lng)),
          ...seed.riders.map((rider) => db.prepare('INSERT INTO khotwa_bus_trip_riders(trip_id, student_id, student_name, grade, classroom, stop_id) VALUES(?, ?, ?, ?, ?, ?)').bind(tripId, rider.studentId, rider.name, rider.grade, rider.classroom, rider.stopId)),
        ]
        : [
          db.prepare(
            `INSERT INTO khotwa_bus_trip_stops(trip_id, stop_id, seq, name, lat, lng) SELECT ?, id, seq, name, lat, lng FROM khotwa_bus_stops WHERE route_id = ? AND school_id = ?`,
          ).bind(tripId, route.id, input.schoolId),
          db.prepare(
            `INSERT INTO khotwa_bus_trip_riders(trip_id, student_id, student_name, grade, classroom, stop_id) SELECT ?, student_id, student_name, grade, classroom, stop_id FROM khotwa_bus_riders WHERE route_id = ? AND school_id = ?`,
          ).bind(tripId, route.id, input.schoolId),
        ]),
    ]);
    // The usual time of each stop is kept with the trip, so «the bus is late» is judged against what the route said when it started, whatever is changed in the route later. A route with no
    // times keeps none, and a bus with no usual time is never called late. A failure here never stops the trip from starting.
    try { await keepPlannedTimes(db, {tripId, routeId: route.id, schoolId: input.schoolId, day: input.day, plannedStart: route.planned_start, seed}); } catch (error) { console.error('khotwa_bus_planned_times_failed', error instanceof Error ? error.name : 'unknown'); }
    // A child whose parent sent an absence excuse for today is «not riding» from the first minute; a failure here never stops the trip from starting.
    try { await syncAbsences(db, {schoolId: input.schoolId, day: input.day, nowMs: Date.parse(input.nowIso), tripId}); } catch (error) { console.error('khotwa_bus_absence_sync_failed', error instanceof Error ? error.name : 'unknown'); }
    return {ok: true, tripId, created: true};
  } catch (error) {
    // Two phones started the same trip together: the unique rows allow one, and the other opens it.
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return (await same()) ?? {ok: false, problem: 'bus_busy'};
    throw error;
  }
}

/**
 * Write the usual time of each stop of a trip that just started. A hand-drawn route: the time set on each stop. An automatic route: the route's start time plus the minutes the plan gives the stop.
 * A stop with no time set, an automatic route with no start time, and the stops with no place keep an empty time.
 */
async function keepPlannedTimes(db: D1Database, input: {tripId: string; routeId: string; schoolId: string; day: string; plannedStart: string; seed: {stops: {id: string; etaMin: number | null}[]} | null}): Promise<void> {
  const times: {stopId: string; at: string}[] = [];
  if (input.seed) {
    for (const stop of input.seed.stops) if (stop.etaMin !== null) times.push({stopId: stop.id, at: plannedAt(input.day, input.plannedStart, stop.etaMin)});
  } else {
    const rows = (await db.prepare("SELECT id, planned_time FROM khotwa_bus_stops WHERE route_id = ? AND school_id = ? AND planned_time <> ''").bind(input.routeId, input.schoolId).all<{id: string; planned_time: string}>()).results;
    for (const row of rows) times.push({stopId: row.id, at: plannedAt(input.day, row.planned_time)});
  }
  const statements = times.filter((time) => time.at).map((time) => db.prepare('UPDATE khotwa_bus_trip_stops SET planned_at = ? WHERE trip_id = ? AND stop_id = ?').bind(time.at, input.tripId, time.stopId));
  if (statements.length) await db.batch(statements);
}

/** The bus reached a stop. The first time counts (a second press changes nothing). The place, when the phone gave one, is kept with it. */
export async function arriveAtStop(db: D1Database, input: {schoolId: string; tripId: string; stopId: string; actor: Actor; nowIso: string; place: {lat: number; lng: number} | null}): Promise<{ok: true; arrivedAt: string} | {ok: false; problem: BusProblem}> {
  const trip = await db.prepare('SELECT status FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{status: string}>();
  if (!trip) return {ok: false, problem: 'not_found'};
  if (trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  const stop = await db.prepare('SELECT arrived_at FROM khotwa_bus_trip_stops WHERE trip_id = ? AND stop_id = ?').bind(input.tripId, input.stopId).first<{arrived_at: string}>();
  if (!stop) return {ok: false, problem: 'not_found'};
  if (stop.arrived_at) return {ok: true, arrivedAt: stop.arrived_at};
  await db.prepare("UPDATE khotwa_bus_trip_stops SET arrived_at = ?, arrived_by = ?, arrived_lat = ?, arrived_lng = ? WHERE trip_id = ? AND stop_id = ? AND arrived_at = ''")
    .bind(input.nowIso, input.actor.id, input.place?.lat ?? null, input.place?.lng ?? null, input.tripId, input.stopId).run();
  return {ok: true, arrivedAt: input.nowIso};
}

// ---- boarding, leaving, not riding, taking back ---------------------------------------------------------------------------------------

export type EventOut = {id: string; kind: EventKind; studentId: string; studentName: string; stopId: string; stopName: string; method: EventMethod; reason: string; flags: string[]; occurredAt: string; actorName: string};
const eventOut = (row: EventDb, stops: ReadonlyMap<string, string>): EventOut => ({
  id: row.id, kind: row.kind, studentId: row.student_id, studentName: row.student_name, stopId: row.stop_id, stopName: stops.get(row.stop_id) ?? '', method: row.method, reason: row.reason,
  flags: splitFlags(row.flags), occurredAt: row.occurred_at, actorName: row.actor_name,
});

/** What a writer tells the notice sender: which row, for which child, on which bus, at which stop. */
export type Noticeable = {event: EventOut; busName: string; routeName: string; direction: Direction; voided?: {id: string; kind: 'board' | 'alight'; /** The row taken back was a child on a bus that is not his. */ wrong?: boolean}};

/** A child who showed his card on a bus that is not his: who he is and the bus and route he does ride (the ones of this trip's direction first). Empty `routes` when he rides none. */
export type WrongBus = {eventId: string; studentId: string; studentName: string; routes: {busName: string; routeName: string; direction: Direction}[]};
export type Written = {ok: true; event: EventOut; duplicate: boolean; notice: Noticeable; /** Set when the row is a boarding on a bus that is not the child's and has not been taken back: the driver's app shows it at once. */ wrong?: WrongBus} | {ok: false; problem: BusProblem; trip?: TripRow};

type Common = {schoolId: string; tripId: string; actor: Actor; requestId: string; nowMs: number};

/** Too many rows from one phone or reader in the last minute. */
async function tooFast(db: D1Database, actorId: string, nowMs: number): Promise<boolean> {
  const since = new Date(nowMs - 60_000).toISOString();
  const row = await db.prepare('SELECT COUNT(*) AS n FROM khotwa_bus_events WHERE actor_id = ? AND received_at > ?').bind(actorId, since).first<{n: number}>();
  return (row?.n ?? 0) >= EVENTS_PER_MINUTE;
}

async function insertEvent(db: D1Database, input: Common & {kind: EventKind; student: Student | null; stopId: string; method: EventMethod; reason: string; voids?: string; flags: string; occurredAt: string; deviceAt: string}): Promise<EventDb | 'again' | 'closed'> {
  const id = crypto.randomUUID();
  const row: EventDb = {
    id, request_id: input.requestId, kind: input.kind, student_id: input.student?.id ?? '', student_name: input.student?.name ?? '', stop_id: input.stopId, method: input.method, reason: input.reason,
    voids_event_id: input.voids ?? '', flags: input.flags, actor_kind: input.actor.kind, actor_id: input.actor.id, actor_name: input.actor.name, occurred_at: input.occurredAt,
    received_at: new Date(input.nowMs).toISOString(), device_at: input.deviceAt,
  };
  let changes = 0;
  try {
    const done = await db.prepare(
      `INSERT INTO khotwa_bus_events(id, school_id, trip_id, request_id, kind, student_id, student_name, stop_id, method, reason, voids_event_id, flags, actor_kind, actor_id, actor_name, occurred_at, received_at, device_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM khotwa_bus_trips WHERE id = ? AND school_id = ? AND status = 'open')`,
    ).bind(row.id, input.schoolId, input.tripId, row.request_id, row.kind, row.student_id, row.student_name, row.stop_id, row.method, row.reason, row.voids_event_id, row.flags, row.actor_kind, row.actor_id,
      row.actor_name, row.occurred_at, row.received_at, row.device_at, input.tripId, input.schoolId).run();
    changes = done.meta.changes;
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return 'again';
    throw error;
  }
  // The trip was closed between reading it and writing: nothing was written.
  return changes ? row : 'closed';
}

const stopNames = (loaded: LoadedTrip): Map<string, string> => new Map(loaded.stops.map((row) => [row.stop_id, row.name] as const));
const noticeOf = (loaded: LoadedTrip, row: EventDb, voided?: Noticeable['voided']): Noticeable => ({event: eventOut(row, stopNames(loaded)), busName: loaded.trip.bus_name, routeName: loaded.trip.route_name, direction: loaded.trip.direction, voided});

/** The bus and route a child rides himself (a bus and a route that are active), the ones that run the direction of this trip first. A child who rides none has an empty list. */
async function ownRoutes(db: D1Database, schoolId: string, studentId: string, direction: Direction): Promise<WrongBus['routes']> {
  const rows = (await db.prepare(
    `SELECT b.name AS busName, r.name AS routeName, r.direction AS direction
       FROM khotwa_bus_riders x JOIN khotwa_bus_routes r ON r.id = x.route_id JOIN khotwa_buses b ON b.id = r.bus_id
      WHERE x.school_id = ? AND x.student_id = ? AND r.school_id = ? AND b.school_id = ? AND r.active = 1 AND b.active = 1 ORDER BY r.name LIMIT 6`,
  ).bind(schoolId, studentId, schoolId, schoolId).all<{busName: string; routeName: string; direction: Direction}>()).results;
  return [...rows.filter((row) => row.direction === direction), ...rows.filter((row) => row.direction !== direction)].slice(0, 4);
}

/** A boarding on a bus that is not the child's and that nobody has taken back: what the driver's app is told (the child, and where he belongs). */
async function wrongOf(db: D1Database, loaded: LoadedTrip, row: EventDb, own?: WrongBus['routes']): Promise<WrongBus | undefined> {
  if (row.kind !== 'board' || !splitFlags(row.flags).includes('not_on_route')) return undefined;
  if (loaded.events.some((other) => other.kind === 'void' && other.voids_event_id === row.id)) return undefined;
  return {eventId: row.id, studentId: row.student_id, studentName: row.student_name, routes: own ?? await ownRoutes(db, loaded.trip.school_id, row.student_id, loaded.trip.direction)};
}

/** The row as the writers answer it: written already (`duplicate`) and, for a boarding on the wrong bus, with who he is and where he belongs. */
async function again(db: D1Database, loaded: LoadedTrip, row: EventDb): Promise<Written> {
  const wrong = await wrongOf(db, loaded, row);
  return {ok: true, event: eventOut(row, stopNames(loaded)), duplicate: true, notice: noticeOf(loaded, row), ...(wrong ? {wrong} : {})};
}

/** The row already written for this request (a phone that did not hear the answer asks again). */
async function earlier(db: D1Database, loaded: LoadedTrip, requestId: string): Promise<Written | null> {
  const row = await db.prepare(`SELECT ${EVENT_COLUMNS} FROM khotwa_bus_events WHERE trip_id = ? AND request_id = ?`).bind(loaded.trip.id, requestId).first<EventDb>();
  return row ? again(db, loaded, row) : null;
}

/**
 * A child boards or leaves: a card scanned by a phone, a fixed reader, or a person typing it with a reason. `student` is already known to be an active
 * student of this school (the route asked the school's own records). The same request id twice is one row. The same card shown twice within a minute is one
 * boarding, not a boarding and a leaving. A child who is not on the trip's list is accepted and marked, and an alert is raised for the school.
 */
export async function recordScan(db: D1Database, input: Common & {student: Student; wish: ScanWish; method: 'qr' | 'device' | 'manual'; deviceAt?: unknown; reason?: string; stopId?: string}): Promise<Written> {
  const loaded = await loadTrip(db, input.schoolId, input.tripId);
  if (!loaded) return {ok: false, problem: 'not_found'};
  const before = await earlier(db, loaded, input.requestId);
  if (before) return before;
  if (loaded.trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  if (await tooFast(db, input.actor.id, input.nowMs)) return {ok: false, problem: 'too_fast'};

  const effective = effectiveEvents(loaded.events.map(toEvent));
  const statuses = statusesOf(effective);
  if (input.method !== 'manual') {
    const recent = recentScan(effective, input.student.id, input.nowMs);
    // One card shown twice is one scan. A reader that only boards (or only leaves) never takes a row that is the other way for a second showing of the card: a child who
    // got on the wrong bus and off again within the minute really did both. Only the middle reader, which cannot tell, takes any recent row as the same showing.
    const row = recent && (input.wish === 'toggle' || input.wish === recent.kind) ? loaded.events.find((event) => event.id === recent.id) : undefined;
    if (row) return again(db, loaded, row);
  }
  const decision = scanDecision(statuses.get(input.student.id) ?? 'pending', input.wish);
  if (!decision.ok) return {ok: false, problem: decision.problem};

  const direction = loaded.trip.direction;
  const listed = loaded.riders.find((rider) => rider.student_id === input.student.id);
  const arrived = loaded.stops.filter((stop) => stop.arrived_at).sort((a, b) => (a.arrived_at < b.arrived_at ? -1 : 1));
  const named = input.stopId && loaded.stops.some((stop) => stop.stop_id === input.stopId) ? input.stopId : '';
  const current = named || (arrived.length ? arrived[arrived.length - 1].stop_id : '');
  const atStop = (direction === 'to_school') === (decision.kind === 'board');
  const stopId = atStop ? current : '';
  const flags = [...decision.flags];
  // A child who is not on the trip's list is on the wrong bus unless he rides this route now (he was put on it after the trip started).
  const ofRouteNow = listed ? true : !!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_riders WHERE school_id = ? AND route_id = ? AND student_id = ?').bind(input.schoolId, loaded.trip.route_id, input.student.id).first());
  if (!listed) { if (!ofRouteNow) flags.push('not_on_route'); }
  else if (atStop && current && (decision.kind === 'board' ? boardsAt(direction, {stopId: listed.stop_id}) : alightsAt(direction, {stopId: listed.stop_id})) !== current) flags.push('wrong_stop');
  const time = eventTime(input.deviceAt, input.nowMs);
  // Where was the bus when the child got off? At the school in the morning, at his own stop in the afternoon: the row says so (and the parent's notice with it), or says the bus was far from the
  // school. Nothing is claimed when the school's place is not saved, the bus's position is old, or the row is not about this moment (docs/SCHOOL-BUS.md «The parent's journey»).
  let offSchool: number | null = null;
  if (decision.kind === 'alight') {
    const own = listed ? loaded.stops.find((stop) => stop.stop_id === listed.stop_id) : undefined;
    const seen = await alightPlace(db, {
      schoolId: input.schoolId, tripId: input.tripId, direction, stop: own && own.lat !== null && own.lng !== null ? {lat: own.lat, lng: own.lng} : null, nowMs: input.nowMs, occurredAtMs: Date.parse(time.occurredAt),
    });
    if (seen.flag) flags.push(seen.flag);
    if (seen.flag === 'off_school') offSchool = seen.meters ?? 0;
  }

  const written = await insertEvent(db, {
    ...input, kind: decision.kind, student: input.student, stopId, reason: input.reason ?? '', flags: joinFlags(flags, time.flags), occurredAt: time.occurredAt, deviceAt: time.deviceAt,
  });
  if (written === 'closed') return {ok: false, problem: 'trip_closed'};
  if (written === 'again') return (await earlier(db, loaded, input.requestId)) ?? {ok: false, problem: 'busy'};
  // A child marked off the bus while the bus was far from his school is something the school must read: an alert, once for the child on this trip.
  if (offSchool !== null) {
    await db.prepare("INSERT OR IGNORE INTO khotwa_bus_alerts(id, school_id, trip_id, student_id, student_name, kind, detail, created_at) VALUES(?, ?, ?, ?, ?, 'off_school', ?, ?)")
      .bind(crypto.randomUUID(), input.schoolId, input.tripId, input.student.id, input.student.name, `${loaded.trip.bus_name} / ${loaded.trip.route_name} • على بعد نحو ${offSchool} م من المدرسة`, new Date(input.nowMs).toISOString()).run();
  }
  let wrong: WrongBus | undefined;
  if (!listed && !ofRouteNow && decision.kind === 'board') {
    // The school's alert says which bus the child was on and which one he belongs to, so whoever reads it knows where to send him.
    const own = await ownRoutes(db, input.schoolId, input.student.id, direction);
    const belongs = own.length ? ` • باصه: ${own[0].busName} / ${own[0].routeName}` : ' • لا مسار مسجّل له';
    await db.prepare("INSERT OR IGNORE INTO khotwa_bus_alerts(id, school_id, trip_id, student_id, student_name, kind, detail, created_at) VALUES(?, ?, ?, ?, ?, 'unexpected_rider', ?, ?)")
      .bind(crypto.randomUUID(), input.schoolId, input.tripId, input.student.id, input.student.name, `${loaded.trip.bus_name} / ${loaded.trip.route_name}${belongs}`, new Date(input.nowMs).toISOString()).run();
    wrong = await wrongOf(db, loaded, written, own);
  }
  return {ok: true, event: eventOut(written, stopNames(loaded)), duplicate: false, notice: noticeOf(loaded, written), ...(wrong ? {wrong} : {})};
}

/** «Not riding today», with the reason: the child is on the trip's list and is not on the bus. Takes the place of a scan, so the trip can close. */
export async function recordSkip(db: D1Database, input: Common & {student: Student; reason: string}): Promise<Written> {
  const loaded = await loadTrip(db, input.schoolId, input.tripId);
  if (!loaded) return {ok: false, problem: 'not_found'};
  const before = await earlier(db, loaded, input.requestId);
  if (before) return before;
  if (loaded.trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  if (!loaded.riders.some((rider) => rider.student_id === input.student.id)) return {ok: false, problem: 'not_found'};
  if (await tooFast(db, input.actor.id, input.nowMs)) return {ok: false, problem: 'too_fast'};
  const status = statusesOf(effectiveEvents(loaded.events.map(toEvent))).get(input.student.id) ?? 'pending';
  if (status === 'on_bus') return {ok: false, problem: 'already_on_bus'};
  const time = eventTime(undefined, input.nowMs);
  const written = await insertEvent(db, {...input, kind: 'skip', student: input.student, stopId: '', method: 'manual', reason: input.reason, flags: '', occurredAt: time.occurredAt, deviceAt: ''});
  if (written === 'closed') return {ok: false, problem: 'trip_closed'};
  if (written === 'again') return (await earlier(db, loaded, input.requestId)) ?? {ok: false, problem: 'busy'};
  return {ok: true, event: eventOut(written, stopNames(loaded)), duplicate: false, notice: noticeOf(loaded, written)};
}

/** Take an earlier row back, with the reason. The row stays in the log; a row of kind «void» names it. A row that was taken back, or is itself a void, cannot be. */
export async function voidEvent(db: D1Database, input: Common & {eventId: string; reason: string}): Promise<Written> {
  const loaded = await loadTrip(db, input.schoolId, input.tripId);
  if (!loaded) return {ok: false, problem: 'not_found'};
  const before = await earlier(db, loaded, input.requestId);
  if (before) return before;
  if (loaded.trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  const target = loaded.events.find((row) => row.id === input.eventId);
  if (!target || target.kind === 'void' || loaded.events.some((row) => row.kind === 'void' && row.voids_event_id === target.id)) return {ok: false, problem: 'cannot_void'};
  if (await tooFast(db, input.actor.id, input.nowMs)) return {ok: false, problem: 'too_fast'};
  const time = eventTime(undefined, input.nowMs);
  const written = await insertEvent(db, {
    ...input, kind: 'void', student: {id: target.student_id, name: target.student_name, grade: '', classroom: ''}, stopId: target.stop_id, method: 'manual', reason: input.reason, voids: target.id, flags: '',
    occurredAt: time.occurredAt, deviceAt: '',
  });
  if (written === 'closed') return {ok: false, problem: 'trip_closed'};
  if (written === 'again') return (await earlier(db, loaded, input.requestId)) ?? {ok: false, problem: 'busy'};
  const voided = target.kind === 'board' || target.kind === 'alight'
    ? {id: target.id, kind: target.kind, wrong: reasonParts(input.reason).code === 'wrong_bus' && splitFlags(target.flags).includes('not_on_route')}
    : undefined;
  return {ok: true, event: eventOut(written, stopNames(loaded)), duplicate: false, notice: noticeOf(loaded, written, voided)};
}

// ---- a bus that broke down ---------------------------------------------------------------------------------------------------------------

/**
 * The crew pressed the breakdown button. The trip keeps when and by whom (once: a second press changes nothing), and the school gets an alert that stays until a person reads it and says what
 * was done (a closed trip does not settle it). The parents are told by lib/bus-notify.ts `sendBreakdownNotices`, which the route calls after this.
 */
export async function recordBreakdown(db: D1Database, input: {schoolId: string; tripId: string; actor: Actor; nowMs: number}): Promise<{ok: true; at: string; already: boolean} | {ok: false; problem: BusProblem}> {
  const trip = await db.prepare('SELECT status, bus_name, route_name, breakdown_at FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{status: string; bus_name: string; route_name: string; breakdown_at: string}>();
  if (!trip) return {ok: false, problem: 'not_found'};
  if (trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  if (trip.breakdown_at) return {ok: true, at: trip.breakdown_at, already: true};
  const at = new Date(input.nowMs).toISOString();
  const [marked] = await db.batch([
    db.prepare("UPDATE khotwa_bus_trips SET breakdown_at = ?, breakdown_by_name = ? WHERE id = ? AND school_id = ? AND status = 'open' AND breakdown_at = ''").bind(at, input.actor.name.slice(0, 120), input.tripId, input.schoolId),
    db.prepare("INSERT OR IGNORE INTO khotwa_bus_alerts(id, school_id, trip_id, student_id, student_name, kind, detail, created_at) SELECT ?, ?, ?, '', '', 'breakdown', ?, ? WHERE EXISTS (SELECT 1 FROM khotwa_bus_trips WHERE id = ? AND school_id = ? AND status = 'open')")
      .bind(crypto.randomUUID(), input.schoolId, input.tripId, `${trip.bus_name} / ${trip.route_name} • ${input.actor.name.slice(0, 80)}`, at, input.tripId, input.schoolId),
  ]);
  if (!marked.meta.changes) {
    // Another phone pressed it first, or the trip closed in between.
    const now = await db.prepare('SELECT status, breakdown_at FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{status: string; breakdown_at: string}>();
    return now?.breakdown_at ? {ok: true, at: now.breakdown_at, already: true} : {ok: false, problem: 'trip_closed'};
  }
  return {ok: true, at, already: false};
}

// ---- the sticker behind the bus, and closing ------------------------------------------------------------------------------------------

/** The driver scanned the sticker behind the bus. It must be this bus's current sticker. It counts only if it is later than the last change (checked when closing). */
export async function recordRearCheck(db: D1Database, input: {schoolId: string; tripId: string; busId: string; version: number; actor: Actor; nowIso: string}): Promise<{ok: true; at: string} | {ok: false; problem: BusProblem}> {
  const trip = await db.prepare('SELECT bus_id, status FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{bus_id: string; status: string}>();
  if (!trip) return {ok: false, problem: 'not_found'};
  if (trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  const bus = await db.prepare('SELECT rear_version FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(trip.bus_id, input.schoolId).first<{rear_version: number}>();
  if (!bus || trip.bus_id !== input.busId || bus.rear_version !== input.version) return {ok: false, problem: 'wrong_bus'};
  await db.prepare("UPDATE khotwa_bus_trips SET rear_check_at = ?, rear_check_by = ? WHERE id = ? AND school_id = ? AND status = 'open'").bind(input.nowIso, input.actor.id, input.tripId, input.schoolId).run();
  return {ok: true, at: input.nowIso};
}

export type Closed = {ok: true; trip: TripOut} | {ok: false; problem: BusProblem; problems?: TripOut['problems']};

/**
 * Close the trip, or say why not. Each reason that blocks closing is also written as an alert (once), so the school sees that a trip was about to end with a
 * child still on the bus or unaccounted for. A trip that closes cleanly settles its own alerts of those kinds; an unexpected rider stays for a person to read.
 */
export async function closeTrip(db: D1Database, input: {schoolId: string; tripId: string; actor: Actor; nowMs: number}): Promise<Closed> {
  const loaded = await loadTrip(db, input.schoolId, input.tripId);
  if (!loaded) return {ok: false, problem: 'not_found'};
  if (loaded.trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  const view = tripOut(loaded, input.nowMs);
  const nowIso = new Date(input.nowMs).toISOString();
  if (view.problems.length) {
    const statements: D1PreparedStatement[] = [];
    const raise = (kind: string, studentId: string, studentName: string, detail: string) => statements.push(
      db.prepare("INSERT OR IGNORE INTO khotwa_bus_alerts(id, school_id, trip_id, student_id, student_name, kind, detail, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), input.schoolId, input.tripId, studentId, studentName, kind, detail, nowIso),
    );
    const detail = `${loaded.trip.bus_name} / ${loaded.trip.route_name}`;
    for (const problem of view.problems) {
      if (problem.code === 'still_on_bus') for (const student of problem.students) raise('left_on_bus', student.studentId, student.name, detail);
      else if (problem.code === 'unaccounted') for (const student of problem.students) raise('unaccounted', student.studentId, student.name, detail);
      else raise('no_rear_check', '', '', detail);
    }
    await db.batch(statements);
    return {ok: false, problem: 'cannot_close', problems: view.problems};
  }
  const standing = effectiveEvents(loaded.events.map(toEvent));
  const boarded = standing.filter((row) => row.kind === 'board').length;
  const alighted = standing.filter((row) => row.kind === 'alight').length;
  const skipped = standing.filter((row) => row.kind === 'skip').length;
  const [closed] = await db.batch([
    db.prepare("UPDATE khotwa_bus_trips SET status = 'closed', closed_at = ?, closed_by = ?, closed_by_name = ?, boarded = ?, alighted = ?, skipped = ? WHERE id = ? AND school_id = ? AND status = 'open'")
      .bind(nowIso, input.actor.id, input.actor.name, boarded, alighted, skipped, input.tripId, input.schoolId),
    db.prepare("UPDATE khotwa_bus_alerts SET resolved_at = ?, resolved_by = 'system', resolved_by_name = 'النظام', resolution = 'settled_before_close' WHERE trip_id = ? AND resolved_at = '' AND kind IN ('left_on_bus', 'unaccounted', 'no_rear_check')")
      .bind(nowIso, input.tripId),
  ]);
  if (!closed.meta.changes) return {ok: false, problem: 'trip_closed'};
  const after = await tripView(db, input.schoolId, input.tripId, input.nowMs);
  return after ? {ok: true, trip: after} : {ok: false, problem: 'busy'};
}

/** The text of a sentence that tells why closing was refused (the apps show these in order). */
export const CLOSE_TEXT: Record<CloseProblem['code'], string> = {
  still_on_bus: 'لا يزال في الباص طلاب: أنزلهم وامسح بطاقاتهم، أو سجّل نزولهم يدويًا بسبب.',
  unaccounted: 'طلاب لم تُسجَّل حالتهم: امسح بطاقاتهم أو سجّل «لم يحضر» بسبب.',
  no_rear_check: 'امشِ إلى مؤخرة الباص وامسح الملصق للتأكد أنه فارغ.',
  rear_check_old: 'حدث صعود أو نزول بعد مسح الملصق: امسحه من جديد.',
};

// ---- the parent's absence excuse, on the bus --------------------------------------------------------------------------------------------

const SYSTEM_ACTOR: Actor = {kind: 'account', id: 'system', name: 'النظام (عذر غياب)'};
const ABSENT_NOTE = 'absent: عذر غياب من ولي الأمر';
const ABSENT_TAKEN_BACK = 'other: عُدِّل عذر الغياب';


/**
 * Make the open trips of a day agree with the parents' absence excuses. A child on the trip's list who has an excuse for the day and no row yet gets a «not riding» row
 * written by the system; a child whose excuse was taken back or moved, and whose last row is that system row, gets it taken back, so he is expected again. The rows stay
 * in the log with their reason. `tripId` and `studentId` narrow it (a trip that just started; a parent who just changed one excuse). Returns how many rows were written.
 */
export async function syncAbsences(db: D1Database, input: {schoolId: string; day: string; nowMs: number; tripId?: string; studentId?: string}): Promise<number> {
  const trips = (await db.prepare(`SELECT id FROM khotwa_bus_trips WHERE school_id = ? AND service_date = ? AND status = 'open'${input.tripId ? ' AND id = ?' : ''}`)
    .bind(input.schoolId, input.day, ...(input.tripId ? [input.tripId] : [])).all<{id: string}>()).results;
  let written = 0;
  for (const {id} of trips) {
    const loaded = await loadTrip(db, input.schoolId, id);
    if (!loaded || loaded.trip.status !== 'open') continue;
    const riders = loaded.riders.filter((rider) => !input.studentId || rider.student_id === input.studentId);
    if (!riders.length) continue;
    const excused = await excusedOn(db, input.schoolId, input.day, riders.map((rider) => rider.student_id));
    const events = loaded.events.map(toEvent);
    const effective = effectiveEvents(events);
    const statuses = statusesOf(effective);
    for (const rider of riders) {
      const status = statuses.get(rider.student_id) ?? 'pending';
      const student: Student = {id: rider.student_id, name: rider.student_name, grade: rider.grade, classroom: rider.classroom};
      if (excused.has(rider.student_id) && status === 'pending') {
        const earlierRows = loaded.events.filter((row) => row.student_id === rider.student_id && row.method === 'system').length;
        const row = await insertEvent(db, {
          schoolId: input.schoolId, tripId: id, actor: SYSTEM_ACTOR, requestId: `${`absent-${rider.student_id}`.slice(0, 52)}-${earlierRows + 1}`, nowMs: input.nowMs,
          kind: 'skip', student, stopId: '', method: 'system', reason: ABSENT_NOTE, flags: '', occurredAt: new Date(input.nowMs).toISOString(), deviceAt: '',
        });
        if (typeof row !== 'string') written += 1;
      } else if (!excused.has(rider.student_id) && status === 'skipped') {
        // Only the system's own row is taken back: a driver's «not riding» (the child really did not come) stays.
        const last = [...effective].reverse().find((event) => event.studentId === rider.student_id);
        if (!last || last.kind !== 'skip' || last.method !== 'system') continue;
        const row = await insertEvent(db, {
          schoolId: input.schoolId, tripId: id, actor: SYSTEM_ACTOR, requestId: `${`unabsent-${last.id}`.slice(0, 64)}`, nowMs: input.nowMs,
          kind: 'void', student, stopId: '', method: 'system', reason: ABSENT_TAKEN_BACK, voids: last.id, flags: '', occurredAt: new Date(input.nowMs).toISOString(), deviceAt: '',
        });
        if (typeof row !== 'string') written += 1;
      }
    }
  }
  return written;
}

export type AbsenceOut = {studentId: string; name: string; busName: string; routeName: string; direction: Direction; stopName: string; days: string[]};

/**
 * The children on these buses (null: all of the school's) who will not ride on the given days because their parent sent an excuse. Only the days are given: the kind of
 * absence and the parent's note are the school's and never leave Student Affairs.
 */
export async function upcomingAbsences(db: D1Database, schoolId: string, busIds: readonly string[] | null, days: readonly string[]): Promise<AbsenceOut[]> {
  if (!days.length || (busIds && !busIds.length)) return [];
  const first = [...days].sort()[0];
  const last = [...days].sort().slice(-1)[0];
  const limit = busIds ? ` AND b.id IN (${busIds.map(() => '?').join(',')})` : '';
  const rows = (await db.prepare(
    `SELECT d.student_id, d.student_name, r.name AS route_name, r.direction, b.name AS bus_name, s.name AS stop_name, n.from_day, n.to_day
       FROM khotwa_bus_riders d
       JOIN khotwa_bus_routes r ON r.id = d.route_id AND r.school_id = d.school_id
       JOIN khotwa_buses b ON b.id = r.bus_id AND b.school_id = d.school_id
       JOIN khotwa_bus_stops s ON s.id = d.stop_id AND s.school_id = d.school_id
       JOIN khotwa_absence_notices n ON n.school_id = d.school_id AND n.student_id = d.student_id AND n.status = 'active' AND n.from_day <= ? AND n.to_day >= ?
      WHERE d.school_id = ? AND r.active = 1 AND b.active = 1${limit} ORDER BY b.name, r.direction DESC, d.student_name LIMIT 300`,
  ).bind(last, first, schoolId, ...(busIds ?? [])).all<{student_id: string; student_name: string; route_name: string; direction: Direction; bus_name: string; stop_name: string; from_day: string; to_day: string}>()).results;
  const merged = new Map<string, AbsenceOut>();
  for (const row of rows) {
    const covered = days.filter((day) => row.from_day <= day && day <= row.to_day);
    if (!covered.length) continue;
    const key = `${row.student_id}|${row.bus_name}|${row.route_name}`;
    const have = merged.get(key);
    if (have) have.days = [...new Set([...have.days, ...covered])].sort();
    else merged.set(key, {studentId: row.student_id, name: row.student_name, busName: row.bus_name, routeName: row.route_name, direction: row.direction, stopName: row.stop_name, days: [...covered].sort()});
  }
  return [...merged.values()];
}
