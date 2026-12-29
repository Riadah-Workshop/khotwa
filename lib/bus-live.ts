// School buses: where the bus is (docs/SCHOOL-BUS.md). The crew's phone sends its position while a trip is open; the newest point of each trip is one row, and the trail
// is a thinned set of points kept for 30 days. The rules about what is accepted are in lib/bus-places.ts; this file reads and writes the rows.
//
// Everything names the school of the signed session in every query. A position is never read for a trip that is closed: the row is deleted when the trip closes.
import {LIVE, ageSeconds, cleanPing, isStale, thinTrail} from './bus-places.ts';
import {sweepTracks} from './bus-track.ts';
import type {Direction} from './bus-rules.ts';
import type {BusProblem} from './bus-rules.ts';

export type LiveOut = {
  tripId: string; busId: string; busName: string; routeName: string; direction: Direction; startedAt: string;
  /** null until the first point arrives (the phone is not sending). */
  position: {lat: number; lng: number; speedKmh: number | null; heading: number | null; accuracyM: number | null; at: string; ageSec: number; stale: boolean} | null;
};

type LiveRow = {
  trip_id: string; bus_id: string; bus_name: string; route_name: string; direction: Direction; started_at: string;
  lat: number | null; lng: number | null; speed_kmh: number | null; heading: number | null; accuracy_m: number | null; at: string | null;
};

const liveOut = (row: LiveRow, nowMs: number): LiveOut => {
  const hasPoint = row.lat !== null && row.lng !== null && !!row.at;
  const age = hasPoint ? ageSeconds(row.at as string, nowMs) : 0;
  return {
    tripId: row.trip_id, busId: row.bus_id, busName: row.bus_name, routeName: row.route_name, direction: row.direction, startedAt: row.started_at,
    position: hasPoint ? {lat: row.lat as number, lng: row.lng as number, speedKmh: row.speed_kmh, heading: row.heading, accuracyM: row.accuracy_m, at: row.at as string, ageSec: age, stale: isStale(age)} : null,
  };
};

/**
 * One position from the crew of a trip. A point that is too soon after the last, too vague or too old is acknowledged and not kept (the phone does not need to
 * know why), so a phone that sends too often is harmless. A trip that is not open takes nothing.
 */
export async function recordPing(db: D1Database, input: {schoolId: string; tripId: string; actorId: string; raw: Parameters<typeof cleanPing>[0]; nowMs: number}): Promise<{ok: true; kept: boolean} | {ok: false; problem: BusProblem}> {
  const trip = await db.prepare('SELECT bus_id, status FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{bus_id: string; status: string}>();
  if (!trip) return {ok: false, problem: 'not_found'};
  if (trip.status !== 'open') return {ok: false, problem: 'trip_closed'};
  const cleaned = cleanPing(input.raw, input.nowMs);
  if (!cleaned.ok) return cleaned.problem === 'bad' ? {ok: false, problem: 'bad_input'} : {ok: true, kept: false};
  const {ping} = cleaned;
  const last = await db.prepare('SELECT at, received_at FROM khotwa_bus_live WHERE trip_id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{at: string; received_at: string}>();
  if (last && (input.nowMs - Date.parse(last.received_at) < LIVE.minGapMs || ping.at <= last.at)) return {ok: true, kept: false};
  const received = new Date(input.nowMs).toISOString();
  const statements = [
    db.prepare(
      `INSERT INTO khotwa_bus_live(trip_id, school_id, bus_id, lat, lng, speed_kmh, heading, accuracy_m, at, received_at, actor_id) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(trip_id) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, speed_kmh = excluded.speed_kmh, heading = excluded.heading, accuracy_m = excluded.accuracy_m,
         at = excluded.at, received_at = excluded.received_at, actor_id = excluded.actor_id WHERE khotwa_bus_live.school_id = excluded.school_id`,
    ).bind(input.tripId, input.schoolId, trip.bus_id, ping.lat, ping.lng, ping.speedKmh, ping.heading, ping.accuracyM, ping.at, received, input.actorId),
  ];
  // The trail gets a point only every few seconds: the live row alone answers «where is it now».
  const lastTrail = await db.prepare('SELECT at FROM khotwa_bus_pings WHERE trip_id = ? AND school_id = ? ORDER BY at DESC LIMIT 1').bind(input.tripId, input.schoolId).first<{at: string}>();
  if (!lastTrail || Date.parse(ping.at) - Date.parse(lastTrail.at) >= LIVE.trailGapMs) {
    statements.push(
      db.prepare('INSERT OR IGNORE INTO khotwa_bus_pings(trip_id, school_id, at, lat, lng, speed_kmh, heading, accuracy_m) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(input.tripId, input.schoolId, ping.at, ping.lat, ping.lng, ping.speedKmh, ping.heading, ping.accuracyM),
    );
  }
  await db.batch(statements);
  return {ok: true, kept: true};
}

/** The trip is over: its live row goes (nobody is shown a bus that finished), and trails older than the keeping time go with it. */
export async function endLive(db: D1Database, schoolId: string, tripId: string, nowMs: number): Promise<void> {
  const cutoff = new Date(nowMs - LIVE.keepDays * 86_400_000).toISOString();
  await db.batch([
    db.prepare('DELETE FROM khotwa_bus_live WHERE trip_id = ? AND school_id = ?').bind(tripId, schoolId),
    db.prepare('DELETE FROM khotwa_bus_pings WHERE school_id = ? AND at < ?').bind(schoolId, cutoff),
  ]);
  // The detailed path (second by second) is kept longer than the thinned trail.
  await sweepTracks(db, schoolId, nowMs);
}

/** The open trips of a school (or of some buses of it) with the newest position of each. */
export async function liveTrips(db: D1Database, schoolId: string, busIds: readonly string[] | null, nowMs: number): Promise<LiveOut[]> {
  if (busIds && !busIds.length) return [];
  const limit = busIds ? ` AND t.bus_id IN (${busIds.map(() => '?').join(',')})` : '';
  const rows = (await db.prepare(
    `SELECT t.id AS trip_id, t.bus_id, t.bus_name, t.route_name, t.direction, t.started_at, l.lat, l.lng, l.speed_kmh, l.heading, l.accuracy_m, l.at
       FROM khotwa_bus_trips t LEFT JOIN khotwa_bus_live l ON l.trip_id = t.id AND l.school_id = t.school_id
      WHERE t.school_id = ? AND t.status = 'open'${limit} ORDER BY t.started_at LIMIT 100`,
  ).bind(schoolId, ...(busIds ?? [])).all<LiveRow>()).results;
  return rows.map((row) => liveOut(row, nowMs));
}

export type TrailOut = {tripId: string; points: {lat: number; lng: number; at: string; speedKmh: number | null}[]; total: number};

/** The trail of one trip of the school, thinned to a number of points the screen can draw. Null when the trip is not the school's. */
export async function trailOf(db: D1Database, schoolId: string, tripId: string): Promise<TrailOut | null> {
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(tripId, schoolId).first())) return null;
  const rows = (await db.prepare('SELECT at, lat, lng, speed_kmh FROM khotwa_bus_pings WHERE trip_id = ? AND school_id = ? ORDER BY at LIMIT 3000').bind(tripId, schoolId).all<{at: string; lat: number; lng: number; speed_kmh: number | null}>()).results;
  const points = rows.map((row) => ({lat: row.lat, lng: row.lng, at: row.at, speedKmh: row.speed_kmh}));
  return {tripId, points: thinTrail(points), total: points.length};
}
