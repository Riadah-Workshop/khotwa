// School buses: what the school and the parents read (docs/SCHOOL-BUS.md). Alerts, the day's trips, one child's history (the answer to «was he on the bus
// at 7:40?»), and what a parent sees of his child's bus. Everything names the school, and all of it is read-only except settling an alert.
import {clockText, effectiveEvents, isAlertKind, splitFlags, statusesOf} from './bus-rules.ts';
import type {AlertKind, BusProblem, Direction, TripEvent} from './bus-rules.ts';
import {cleanPlainText} from './plain-text.ts';
import {tripOut, loadTrip} from './bus-trips.ts';
import {ageSeconds, isStale} from './bus-places.ts';
import {estimateFor} from './bus-late-read.ts';

const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

// ---- alerts ----------------------------------------------------------------------------------------------------------------------------

export type AlertOut = {id: string; tripId: string; kind: AlertKind; studentId: string; studentName: string; detail: string; createdAt: string; resolvedAt: string; resolvedByName: string; resolution: string};
type AlertRow = {id: string; trip_id: string; kind: string; student_id: string; student_name: string; detail: string; created_at: string; resolved_at: string; resolved_by_name: string; resolution: string};
const alertOut = (row: AlertRow): AlertOut | null => (isAlertKind(row.kind)
  ? {id: row.id, tripId: row.trip_id, kind: row.kind, studentId: row.student_id, studentName: row.student_name, detail: row.detail, createdAt: row.created_at, resolvedAt: row.resolved_at, resolvedByName: row.resolved_by_name, resolution: row.resolution}
  : null);

/** The alerts nobody has settled yet, newest first, then (when asked) the last few that were settled. */
export async function loadAlerts(db: D1Database, schoolId: string, input: {open?: number; settled?: number} = {}): Promise<{open: AlertOut[]; settled: AlertOut[]}> {
  const columns = 'id, trip_id, kind, student_id, student_name, detail, created_at, resolved_at, resolved_by_name, resolution';
  const read = async (sql: string, limit: number): Promise<AlertOut[]> => (limit > 0
    ? (await db.prepare(`SELECT ${columns} FROM khotwa_bus_alerts WHERE school_id = ? AND ${sql} LIMIT ?`).bind(schoolId, limit).all<AlertRow>()).results.map(alertOut).filter((row): row is AlertOut => row !== null)
    : []);
  return {
    open: await read("resolved_at = '' ORDER BY created_at DESC", input.open ?? 50),
    settled: await read("resolved_at <> '' ORDER BY resolved_at DESC", input.settled ?? 0),
  };
}

/** A person read the alert and says what was done. The words are kept with the alert, with who wrote them. */
export async function resolveAlert(db: D1Database, input: {schoolId: string; alertId: unknown; actorId: string; actorName: string; resolution: unknown; nowIso?: string}): Promise<{ok: true} | {ok: false; problem: BusProblem}> {
  if (!idOk(input.alertId)) return {ok: false, problem: 'not_found'};
  const text = cleanPlainText(input.resolution, 400).replace(/\s+/g, ' ').trim().slice(0, 200);
  if (text.length < 3) return {ok: false, problem: 'note'};
  const done = await db.prepare("UPDATE khotwa_bus_alerts SET resolved_at = ?, resolved_by = ?, resolved_by_name = ?, resolution = ? WHERE id = ? AND school_id = ? AND resolved_at = ''")
    .bind(input.nowIso ?? new Date().toISOString(), input.actorId, input.actorName.slice(0, 120), text, input.alertId, input.schoolId).run();
  return done.meta.changes ? {ok: true} : {ok: false, problem: 'not_found'};
}

// ---- the day's trips -------------------------------------------------------------------------------------------------------------------

export type TripLine = {
  id: string; busName: string; routeName: string; direction: Direction; status: 'open' | 'closed'; startedAt: string; startedByName: string; closedAt: string;
  boarded: number; onBus: number; pending: number; skipped: number; riders: number; problems: string[];
};

/** Every trip of a day. An open one is counted from its rows now; a closed one from the counts written when it closed. */
export async function tripLines(db: D1Database, schoolId: string, day: string, nowMs: number): Promise<TripLine[]> {
  const rows = (await db.prepare(
    `SELECT id, bus_name, route_name, direction, status, started_at, started_by_name, closed_at, boarded, alighted, skipped,
            (SELECT COUNT(*) FROM khotwa_bus_trip_riders r WHERE r.trip_id = t.id) AS riders
       FROM khotwa_bus_trips t WHERE school_id = ? AND service_date = ? ORDER BY started_at DESC LIMIT 150`,
  ).bind(schoolId, day).all<{id: string; bus_name: string; route_name: string; direction: Direction; status: 'open' | 'closed'; started_at: string; started_by_name: string; closed_at: string; boarded: number; alighted: number; skipped: number; riders: number}>()).results;
  const out: TripLine[] = [];
  for (const row of rows) {
    const base = {id: row.id, busName: row.bus_name, routeName: row.route_name, direction: row.direction, status: row.status, startedAt: row.started_at, startedByName: row.started_by_name, closedAt: row.closed_at, riders: row.riders};
    if (row.status === 'closed') {
      out.push({...base, boarded: row.boarded, onBus: Math.max(0, row.boarded - row.alighted), pending: Math.max(0, row.riders - row.boarded - row.skipped), skipped: row.skipped, problems: []});
      continue;
    }
    const loaded = await loadTrip(db, schoolId, row.id);
    if (!loaded) continue;
    const view = tripOut(loaded, nowMs);
    out.push({...base, boarded: view.counts.onBus + view.counts.off, onBus: view.counts.onBus, pending: view.counts.pending, skipped: view.counts.skipped, problems: view.problems.map((problem) => problem.code)});
  }
  return out;
}

// ---- one child ---------------------------------------------------------------------------------------------------------------------------

export type HistoryLine = {id: string; day: string; busName: string; routeName: string; direction: Direction; kind: 'board' | 'alight' | 'skip'; at: string; stopName: string; method: string; reason: string; flags: string[]; actorName: string; voided: boolean};

/** What the bus kept about one child, newest first: every row, with the ones that were taken back marked. The school's answer when a parent asks. */
export async function studentHistory(db: D1Database, schoolId: string, studentId: string, limit = 80): Promise<HistoryLine[]> {
  if (!idOk(studentId)) return [];
  const rows = (await db.prepare(
    `SELECT e.id, e.kind, e.method, e.reason, e.flags, e.occurred_at, e.actor_name, e.voids_event_id, t.service_date, t.bus_name, t.route_name, t.direction,
            (SELECT s.name FROM khotwa_bus_trip_stops s WHERE s.trip_id = e.trip_id AND s.stop_id = e.stop_id) AS stop_name
       FROM khotwa_bus_events e JOIN khotwa_bus_trips t ON t.id = e.trip_id
      WHERE e.school_id = ? AND e.student_id = ? ORDER BY e.occurred_at DESC, e.received_at DESC LIMIT ?`,
  ).bind(schoolId, studentId, Math.min(200, limit)).all<{id: string; kind: string; method: string; reason: string; flags: string; occurred_at: string; actor_name: string; voids_event_id: string; service_date: string; bus_name: string; route_name: string; direction: Direction; stop_name: string | null}>()).results;
  const taken = new Set(rows.filter((row) => row.kind === 'void').map((row) => row.voids_event_id));
  return rows.filter((row) => row.kind === 'board' || row.kind === 'alight' || row.kind === 'skip').map((row) => ({
    id: row.id, day: row.service_date, busName: row.bus_name, routeName: row.route_name, direction: row.direction, kind: row.kind as 'board' | 'alight' | 'skip', at: row.occurred_at,
    stopName: row.stop_name ?? '', method: row.method, reason: row.reason, flags: splitFlags(row.flags), actorName: row.actor_name, voided: taken.has(row.id),
  }));
}

// ---- a parent's view -----------------------------------------------------------------------------------------------------------------------

export type ParentBusOut = {
  studentId: string;
  assignments: {routeName: string; direction: Direction; busName: string; plate: string; stopName: string; plannedTime: string}[];
  today: {state: 'none' | 'waiting' | 'on_bus' | 'off' | 'not_riding'; lines: {kind: 'board' | 'alight' | 'skip'; at: string; clock: string; busName: string; stopName: string; /** The card was shown on a bus that is not his. */ wrong?: boolean; /** The card was read (by the driver's phone or a reader in the bus) and not written by hand. */ byCard?: boolean; /** He got off and the system checked where the bus was: `school` (the school's place, in the morning), `stop` (his own stop, in the afternoon), or `far` (the bus was far from the school). */ placeCheck?: 'school' | 'stop' | 'far'}[]};
  /** The bus now, only while this child's trip is open and he is waiting for the bus or on it. `position` is null until the driver's phone sends the first point. */
  live: {
    direction: Direction; busName: string; position: {lat: number; lng: number; speedKmh: number | null; at: string; ageSec: number; stale: boolean} | null;
    /** About how many minutes until the bus is at his stop (null when it cannot be worked out), and how late it is against its usual time (0 when it is not). Worked again every time the parent's screen asks. */
    expectedInMin: number | null; lateByMin: number;
    /** The crew pressed the breakdown button: a replacement is on its way and there is no arrival to give. */
    brokenDown: boolean;
    /** The bus is in his neighbourhood (`neighbourhood`) or about thirty seconds from his stop (`door`): the same figures the notices were sent from. */
    nearBy: 'none' | 'neighbourhood' | 'door';
  } | null;
};

/** What the system found out about where the bus was when he got off (the flags written when the card was read, lib/bus-trips.ts recordScan). */
function placeCheckOf(event: {kind: string; flags: string}): {placeCheck?: 'school' | 'stop' | 'far'} {
  if (event.kind !== 'alight') return {};
  const flags = splitFlags(event.flags);
  return flags.includes('at_school') ? {placeCheck: 'school'} : flags.includes('at_stop') ? {placeCheck: 'stop'} : flags.includes('off_school') ? {placeCheck: 'far'} : {};
}

/** What one parent sees of one child: where he rides, and today's boardings and leavings in order. Nothing of other children, drivers or other trips. */
export async function parentBus(db: D1Database, schoolId: string, studentId: string, day: string, nowMs: number = Date.now()): Promise<ParentBusOut> {
  const assignments = (await db.prepare(
    `SELECT r.name AS route_name, r.direction, b.name AS bus_name, b.plate, s.name AS stop_name, s.planned_time
       FROM khotwa_bus_riders d JOIN khotwa_bus_routes r ON r.id = d.route_id JOIN khotwa_buses b ON b.id = r.bus_id JOIN khotwa_bus_stops s ON s.id = d.stop_id
      WHERE d.school_id = ? AND d.student_id = ? AND r.active = 1 AND b.active = 1 ORDER BY r.direction DESC, r.name`,
  ).bind(schoolId, studentId).all<{route_name: string; direction: Direction; bus_name: string; plate: string; stop_name: string; planned_time: string}>()).results;
  const rows = (await db.prepare(
    `SELECT e.id, e.kind, e.stop_id, e.method, e.reason, e.flags, e.voids_event_id, e.occurred_at, e.received_at, e.actor_name, e.trip_id, t.bus_name,
            (SELECT s.name FROM khotwa_bus_trip_stops s WHERE s.trip_id = e.trip_id AND s.stop_id = e.stop_id) AS stop_name
       FROM khotwa_bus_events e JOIN khotwa_bus_trips t ON t.id = e.trip_id WHERE e.school_id = ? AND e.student_id = ? AND t.service_date = ? ORDER BY e.occurred_at, e.received_at`,
  ).bind(schoolId, studentId, day).all<{id: string; kind: TripEvent['kind']; stop_id: string; method: TripEvent['method']; reason: string; flags: string; voids_event_id: string; occurred_at: string; received_at: string; actor_name: string; trip_id: string; bus_name: string; stop_name: string | null}>()).results;
  const events: TripEvent[] = rows.map((row) => ({id: row.id, kind: row.kind, studentId, stopId: row.stop_id, method: row.method, reason: row.reason, voidsEventId: row.voids_event_id, flags: row.flags, occurredAt: row.occurred_at, receivedAt: row.received_at, actorName: row.actor_name}));
  const standing = effectiveEvents(events);
  const byId = new Map(rows.map((row) => [row.id, row] as const));
  const last = statusesOf(standing).get(studentId);
  // The bus is shown to the parent only during the trip of his own child, and only until the child is off the bus or is not riding: he does not follow a bus that has
  // nothing more to do with him.
  let live: ParentBusOut['live'] = null;
  const open = await db.prepare(
    `SELECT t.id, t.direction, t.bus_name, l.lat, l.lng, l.speed_kmh, l.at
       FROM khotwa_bus_trip_riders tr JOIN khotwa_bus_trips t ON t.id = tr.trip_id LEFT JOIN khotwa_bus_live l ON l.trip_id = t.id AND l.school_id = t.school_id
      WHERE tr.student_id = ? AND t.school_id = ? AND t.service_date = ? AND t.status = 'open' ORDER BY t.started_at DESC LIMIT 1`,
  ).bind(studentId, schoolId, day).first<{id: string; direction: Direction; bus_name: string; lat: number | null; lng: number | null; speed_kmh: number | null; at: string | null}>();
  if (open) {
    const own = effectiveEvents(events.filter((_, index) => rows[index].trip_id === open.id));
    const status = statusesOf(own).get(studentId) ?? 'pending';
    if (status === 'pending' || status === 'on_bus') {
      const point = open.lat !== null && open.lng !== null && open.at;
      const age = point ? ageSeconds(open.at as string, nowMs) : 0;
      // Where the bus is expected and how late it is: the same position and arithmetic the late notice was worked from (a failure here only leaves the figures out).
      let estimate: Awaited<ReturnType<typeof estimateFor>> = null;
      try { estimate = await estimateFor(db, {schoolId, tripId: open.id, studentId, nowMs}); } catch (error) { console.error('khotwa_bus_estimate_failed', error instanceof Error ? error.name : 'unknown'); }
      live = {
        direction: open.direction, busName: open.bus_name, position: point ? {lat: open.lat as number, lng: open.lng as number, speedKmh: open.speed_kmh, at: open.at as string, ageSec: age, stale: isStale(age)} : null,
        expectedInMin: estimate?.expectedInMin ?? null, lateByMin: estimate?.lateByMin ?? 0, brokenDown: estimate?.brokenDown ?? false, nearBy: estimate?.nearBy ?? 'none',
      };
    }
  }
  return {
    studentId,
    live,
    assignments: assignments.map((row) => ({routeName: row.route_name, direction: row.direction, busName: row.bus_name, plate: row.plate, stopName: row.stop_name, plannedTime: row.planned_time})),
    today: {
      state: last === 'on_bus' ? 'on_bus' : last === 'off' ? 'off' : last === 'skipped' ? 'not_riding' : assignments.length ? 'waiting' : 'none',
      lines: standing.map((event) => ({kind: event.kind as 'board' | 'alight' | 'skip', at: event.occurredAt, clock: clockText(event.occurredAt), busName: byId.get(event.id)?.bus_name ?? '', stopName: byId.get(event.id)?.stop_name ?? '', ...(event.kind === 'board' && splitFlags(event.flags).includes('not_on_route') ? {wrong: true} : {}), ...((event.kind === 'board' || event.kind === 'alight') && (event.method === 'qr' || event.method === 'device') ? {byCard: true} : {}), ...placeCheckOf(event)})),
    },
  };
}
