// School buses: reading what the late check needs (docs/SCHOOL-BUS.md «A late bus»): the trip's stops with their usual times, the newest position of the bus, the children still waiting and what each
// parent was told. Read only, so the parent's own screen can show the expected time with the same numbers the notice was worked from (lib/bus-late-run.ts sends the notices).
import {BUS_LATE, effectiveEvents, statusesOf} from './bus-rules.ts';
import type {EventKind, EventMethod} from './bus-rules.ts';
import {liveEstimate} from './bus-late.ts';
import {nearOf} from './bus-near.ts';
import type {LateChild, LateStop, Where} from './bus-late.ts';

type TripHead = {direction: 'to_school' | 'from_school'; bus_name: string; breakdown_at: string; status: string};
type StopRow = {stop_id: string; seq: number; lat: number | null; lng: number | null; arrived_at: string; planned_at: string};
type RiderRow = {student_id: string; student_name: string; stop_id: string};
type EventRow = {id: string; kind: EventKind; student_id: string; method: EventMethod; reason: string; voids_event_id: string; flags: string; occurred_at: string; received_at: string; actor_name: string; stop_id: string};

/** The newest position of the trip's bus when it is recent enough to work an arrival from; otherwise null. */
export async function freshPosition(db: D1Database, schoolId: string, tripId: string, nowMs: number): Promise<(Where & {speedKmh: number | null}) | null> {
  const row = await db.prepare('SELECT lat, lng, speed_kmh, at FROM khotwa_bus_live WHERE trip_id = ? AND school_id = ?').bind(tripId, schoolId).first<{lat: number; lng: number; speed_kmh: number | null; at: string}>();
  if (!row) return null;
  const age = (nowMs - Date.parse(row.at)) / 1000;
  return Number.isFinite(age) && age <= BUS_LATE.freshPositionSec ? {lat: row.lat, lng: row.lng, speedKmh: row.speed_kmh} : null;
}

/** What the late check needs about one trip: its stops with their usual times, the children still waiting (to school) or still to be dropped (home), and what each was told. */
export async function loadLate(db: D1Database, schoolId: string, tripId: string): Promise<{head: TripHead; stops: LateStop[]; children: LateChild[]} | null> {
  const head = await db.prepare('SELECT direction, bus_name, breakdown_at, status FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(tripId, schoolId).first<TripHead>();
  if (!head || head.status !== 'open') return null;
  const [stops, riders, events, notices] = await db.batch([
    db.prepare('SELECT stop_id, seq, lat, lng, arrived_at, planned_at FROM khotwa_bus_trip_stops WHERE trip_id = ? ORDER BY seq').bind(tripId),
    db.prepare('SELECT student_id, student_name, stop_id FROM khotwa_bus_trip_riders WHERE trip_id = ?').bind(tripId),
    db.prepare('SELECT id, kind, student_id, method, reason, voids_event_id, flags, occurred_at, received_at, actor_name, stop_id FROM khotwa_bus_events WHERE trip_id = ? ORDER BY occurred_at, received_at, id').bind(tripId),
    db.prepare("SELECT student_id, kind, n, delay_min FROM khotwa_bus_trip_notices WHERE trip_id = ? AND kind IN ('late', 'near', 'door', 'here')").bind(tripId),
  ]);
  const statuses = statusesOf(effectiveEvents((events.results as EventRow[]).map((row) => ({
    id: row.id, kind: row.kind, studentId: row.student_id, stopId: row.stop_id, method: row.method, reason: row.reason, voidsEventId: row.voids_event_id, flags: row.flags,
    occurredAt: row.occurred_at, receivedAt: row.received_at, actorName: row.actor_name,
  }))));
  // To school, the child who has not boarded yet is the one waiting for the bus; home, the child on the bus is the one whose parent waits at the stop. Nobody else is told.
  const wanted = head.direction === 'to_school' ? 'pending' : 'on_bus';
  const told = new Map<string, {n: number; delayMin: number}[]>();
  const seen = new Map<string, ('near' | 'door' | 'here')[]>();
  for (const row of notices.results as {student_id: string; kind: 'late' | 'near' | 'door' | 'here'; n: number; delay_min: number}[]) {
    if (row.kind === 'late') told.set(row.student_id, [...(told.get(row.student_id) ?? []), {n: row.n, delayMin: row.delay_min}]);
    else seen.set(row.student_id, [...(seen.get(row.student_id) ?? []), row.kind]);
  }
  const children = (riders.results as RiderRow[])
    .filter((rider) => (statuses.get(rider.student_id) ?? 'pending') === wanted)
    .map((rider): LateChild => ({studentId: rider.student_id, studentName: rider.student_name, stopId: rider.stop_id, told: told.get(rider.student_id) ?? [], seen: seen.get(rider.student_id) ?? []}));
  return {
    head, children,
    stops: (stops.results as StopRow[]).map((row): LateStop => ({stopId: row.stop_id, seq: row.seq, lat: row.lat, lng: row.lng, arrivedAt: row.arrived_at, plannedAt: row.planned_at})),
  };
}

/**
 * For a parent's screen: where the bus of this trip is expected at the child's stop and how late it is, worked from the same position and the same arithmetic as the notice. Null when the
 * trip is closed, the child is not waiting for it, or there is nothing to say (no usual time and no position).
 */
export async function estimateFor(db: D1Database, input: {schoolId: string; tripId: string; studentId: string; nowMs: number}): Promise<{expectedInMin: number | null; lateByMin: number; brokenDown: boolean; nearBy: 'none' | 'neighbourhood' | 'door'} | null> {
  const loaded = await loadLate(db, input.schoolId, input.tripId);
  if (!loaded) return null;
  if (loaded.head.breakdown_at) return {expectedInMin: null, lateByMin: 0, brokenDown: true, nearBy: 'none'};
  const child = loaded.children.find((row) => row.studentId === input.studentId);
  if (!child) return null;
  const position = await freshPosition(db, input.schoolId, input.tripId, input.nowMs);
  const estimate = liveEstimate({nowMs: input.nowMs, stops: loaded.stops, stopId: child.stopId, position});
  // The same arithmetic as the notices «in your neighbourhood» and «about thirty seconds» (lib/bus-near.ts), so the screen and the notice never disagree.
  const near = position ? nearOf({position, speedKmh: position.speedKmh, stops: loaded.stops, children: loaded.children, stopId: child.stopId}) : null;
  const nearBy = near?.state ?? 'none';
  if (!estimate && nearBy === 'none') return null;
  return {expectedInMin: estimate?.expectedInMin ?? null, lateByMin: estimate?.lateByMin ?? 0, brokenDown: false, nearBy};
}
