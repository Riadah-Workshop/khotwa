// School buses: setting them up (docs/SCHOOL-BUS.md). Buses, who crews them, routes, stops, which child rides where, the readers fixed in a bus, the
// sticker behind it, and the printed cards. This is the transport company's side; the operator does it, and every query names the signed school.
//
// Nothing here is deleted when a trip ever used it: a bus or a route with history is switched off, never removed, because the trips keep pointing at it.
import {BUS_LIMITS, cleanLabel, cleanPlate, maskBusLogin, validClock} from './bus-rules.ts';
import type {BusProblem, Direction} from './bus-rules.ts';
import {newDeviceKey, newNonce} from './bus-card.ts';

type Ok<T = object> = ({ok: true} & T) | {ok: false; problem: BusProblem};
const fail = (problem: BusProblem): {ok: false; problem: BusProblem} => ({ok: false, problem});
const unique = (error: unknown): boolean => error instanceof Error && /UNIQUE/i.test(error.message);
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

// ---- reading ---------------------------------------------------------------------------------------------------------------------------

export type SetupOut = {
  buses: {
    id: string; name: string; plate: string; capacity: number; active: boolean; rearVersion: number;
    crew: {accountId: string; name: string; kind: string}[];
    devices: {id: string; name: string; mode: string; lastSeenAt: string; revoked: boolean}[];
    routes: {
      id: string; name: string; direction: Direction; plannedStart: string; active: boolean;
      stops: {id: string; seq: number; name: string; plannedTime: string; lat: number | null; lng: number | null; riders: number}[];
      riders: {id: string; studentId: string; name: string; grade: string; classroom: string; stopId: string}[];
    }[];
  }[];
  staff: {accountId: string; name: string; kind: string; active: boolean; /** The sign-in number with all but its last four digits hidden; '' for an account that signs in with an e-mail. */ loginId: string}[];
};

/** The school's buses with everything on them. `busIds` limits it to some buses (a driver's own); null is all of the school's. */
export async function loadSetup(db: D1Database, schoolId: string, busIds: readonly string[] | null, withStaff: boolean): Promise<SetupOut> {
  const limit = busIds ? ` AND id IN (${busIds.map(() => '?').join(',') || "''"})` : '';
  const buses = (await db.prepare(`SELECT id, name, plate, capacity, active, rear_version FROM khotwa_buses WHERE school_id = ?${limit} ORDER BY name`).bind(schoolId, ...(busIds ?? [])).all<{id: string; name: string; plate: string; capacity: number; active: number; rear_version: number}>()).results;
  const ids = buses.map((bus) => bus.id);
  const marks = ids.map(() => '?').join(',') || "''";
  const [crew, devices, routes, stops, riders, staff] = await db.batch([
    db.prepare(`SELECT c.bus_id, c.account_id, a.full_name, b.kind FROM khotwa_bus_crew c JOIN khotwa_accounts a ON a.id = c.account_id JOIN khotwa_bus_accounts b ON b.account_id = c.account_id WHERE c.school_id = ? AND c.bus_id IN (${marks})`).bind(schoolId, ...ids),
    db.prepare(`SELECT id, bus_id, name, mode, last_seen_at, revoked_at FROM khotwa_bus_devices WHERE school_id = ? AND bus_id IN (${marks}) ORDER BY created_at`).bind(schoolId, ...ids),
    db.prepare(`SELECT id, bus_id, name, direction, planned_start, active FROM khotwa_bus_routes WHERE school_id = ? AND bus_id IN (${marks}) ORDER BY direction DESC, planned_start, name`).bind(schoolId, ...ids),
    db.prepare(`SELECT s.id, s.route_id, s.seq, s.name, s.planned_time, s.lat, s.lng FROM khotwa_bus_stops s JOIN khotwa_bus_routes r ON r.id = s.route_id WHERE s.school_id = ? AND r.bus_id IN (${marks}) ORDER BY s.seq`).bind(schoolId, ...ids),
    db.prepare(`SELECT d.id, d.route_id, d.stop_id, d.student_id, d.student_name, d.grade, d.classroom FROM khotwa_bus_riders d JOIN khotwa_bus_routes r ON r.id = d.route_id WHERE d.school_id = ? AND r.bus_id IN (${marks}) ORDER BY d.student_name`).bind(schoolId, ...ids),
    withStaff
      ? db.prepare('SELECT b.account_id, a.full_name, b.kind, a.active, b.login_identifier FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ? AND a.school_id = ? ORDER BY a.full_name').bind(schoolId, schoolId)
      : db.prepare("SELECT 1 AS account_id, 1 AS full_name, 1 AS kind, 1 AS active, '' AS login_identifier WHERE 0"),
  ]);
  type Row = Record<string, string | number | null>;
  const rows = (result: {results: unknown[]}): Row[] => result.results as Row[];
  return {
    buses: buses.map((bus) => ({
      id: bus.id, name: bus.name, plate: bus.plate, capacity: bus.capacity, active: bus.active === 1, rearVersion: bus.rear_version,
      crew: rows(crew).filter((row) => row.bus_id === bus.id).map((row) => ({accountId: String(row.account_id), name: String(row.full_name), kind: String(row.kind)})),
      devices: rows(devices).filter((row) => row.bus_id === bus.id).map((row) => ({id: String(row.id), name: String(row.name), mode: String(row.mode), lastSeenAt: String(row.last_seen_at), revoked: !!row.revoked_at})),
      routes: rows(routes).filter((row) => row.bus_id === bus.id).map((route) => ({
        id: String(route.id), name: String(route.name), direction: route.direction === 'from_school' ? 'from_school' : 'to_school', plannedStart: String(route.planned_start), active: route.active === 1,
        stops: rows(stops).filter((stop) => stop.route_id === route.id).map((stop) => ({
          id: String(stop.id), seq: Number(stop.seq), name: String(stop.name), plannedTime: String(stop.planned_time), lat: stop.lat === null ? null : Number(stop.lat), lng: stop.lng === null ? null : Number(stop.lng),
          riders: rows(riders).filter((rider) => rider.stop_id === stop.id).length,
        })),
        riders: rows(riders).filter((rider) => rider.route_id === route.id).map((rider) => ({id: String(rider.id), studentId: String(rider.student_id), name: String(rider.student_name), grade: String(rider.grade), classroom: String(rider.classroom), stopId: String(rider.stop_id)})),
      })),
    })),
    staff: withStaff ? rows(staff).map((row) => ({accountId: String(row.account_id), name: String(row.full_name), kind: String(row.kind), active: row.active === 1, loginId: maskBusLogin(String(row.login_identifier ?? ''))})) : [],
  };
}

/** The buses this account crews (a driver's or an escort's own). */
export async function busesOfCrew(db: D1Database, schoolId: string, accountId: string): Promise<string[]> {
  return (await db.prepare('SELECT c.bus_id FROM khotwa_bus_crew c JOIN khotwa_buses b ON b.id = c.bus_id WHERE c.account_id = ? AND c.school_id = ? AND b.active = 1').bind(accountId, schoolId).all<{bus_id: string}>()).results.map((row) => row.bus_id);
}

// ---- buses ------------------------------------------------------------------------------------------------------------------------------

export async function saveBus(db: D1Database, input: {schoolId: string; actor: string; id?: string; name: unknown; plate: unknown; capacity: unknown; active: unknown}): Promise<Ok<{id: string}>> {
  const name = cleanLabel(input.name, BUS_LIMITS.name.min, BUS_LIMITS.name.max);
  const capacity = Number(input.capacity ?? 0);
  if (!name || !Number.isInteger(capacity) || capacity < 0 || capacity > 100) return fail('bad_input');
  const plate = cleanPlate(input.plate);
  try {
    if (input.id) {
      if (!idOk(input.id)) return fail('not_found');
      const done = await db.prepare('UPDATE khotwa_buses SET name = ?, plate = ?, capacity = ?, active = ? WHERE id = ? AND school_id = ?').bind(name, plate, capacity, input.active === false ? 0 : 1, input.id, input.schoolId).run();
      return done.meta.changes ? {ok: true, id: input.id} : fail('not_found');
    }
    const count = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_buses WHERE school_id = ?').bind(input.schoolId).first<{n: number}>())?.n ?? 0;
    if (count >= BUS_LIMITS.buses) return fail('limit');
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO khotwa_buses(id, school_id, name, plate, capacity, active, created_at, created_by) VALUES(?, ?, ?, ?, ?, 1, ?, ?)').bind(id, input.schoolId, name, plate, capacity, new Date().toISOString(), input.actor).run();
    return {ok: true, id};
  } catch (error) {
    return unique(error) ? fail('duplicate') : Promise.reject(error);
  }
}

/** A bus with routes, trips or readers is switched off instead (its trips keep pointing at it). Only an empty bus is deleted. */
export async function deleteBus(db: D1Database, schoolId: string, busId: string): Promise<Ok> {
  if (!idOk(busId)) return fail('not_found');
  const bus = await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(busId, schoolId).first();
  if (!bus) return fail('not_found');
  const used = await db.prepare('SELECT (SELECT COUNT(*) FROM khotwa_bus_routes WHERE bus_id = ?1) + (SELECT COUNT(*) FROM khotwa_bus_trips WHERE bus_id = ?1) + (SELECT COUNT(*) FROM khotwa_bus_devices WHERE bus_id = ?1) AS n').bind(busId).first<{n: number}>();
  if ((used?.n ?? 0) > 0) return fail('has_history');
  await db.prepare('DELETE FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(busId, schoolId).run();
  return {ok: true};
}

/** The people who crew a bus: drivers and escorts of this school, at most BUS_LIMITS.crewPerBus. Replaces the list. */
export async function setCrew(db: D1Database, schoolId: string, busId: string, accountIds: readonly unknown[]): Promise<Ok> {
  if (!idOk(busId) || !accountIds.every(idOk) || new Set(accountIds).size !== accountIds.length) return fail('bad_input');
  if (accountIds.length > BUS_LIMITS.crewPerBus) return fail('limit');
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(busId, schoolId).first())) return fail('not_found');
  if (accountIds.length) {
    const marks = accountIds.map(() => '?').join(',');
    const ok = (await db.prepare(`SELECT COUNT(*) AS n FROM khotwa_bus_accounts WHERE school_id = ? AND kind IN ('driver', 'escort') AND account_id IN (${marks})`).bind(schoolId, ...accountIds).first<{n: number}>())?.n ?? 0;
    if (ok !== accountIds.length) return fail('not_found');
  }
  await db.batch([
    db.prepare('DELETE FROM khotwa_bus_crew WHERE bus_id = ? AND school_id = ?').bind(busId, schoolId),
    ...accountIds.map((accountId) => db.prepare('INSERT INTO khotwa_bus_crew(bus_id, account_id, school_id) VALUES(?, ?, ?)').bind(busId, accountId, schoolId)),
  ]);
  return {ok: true};
}

/** A new sticker for the back of the bus: the old one stops working. */
export async function renewRearTag(db: D1Database, schoolId: string, busId: string): Promise<Ok<{version: number}>> {
  if (!idOk(busId)) return fail('not_found');
  // The bus is looked up in this school first: another school's bus must answer «not found», never «busy».
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(busId, schoolId).first())) return fail('not_found');
  if (await db.prepare("SELECT 1 FROM khotwa_bus_trips WHERE bus_id = ? AND school_id = ? AND status = 'open'").bind(busId, schoolId).first()) return fail('bus_busy');
  const done = await db.prepare('UPDATE khotwa_buses SET rear_version = rear_version + 1 WHERE id = ? AND school_id = ?').bind(busId, schoolId).run();
  if (!done.meta.changes) return fail('not_found');
  const row = await db.prepare('SELECT rear_version FROM khotwa_buses WHERE id = ?').bind(busId).first<{rear_version: number}>();
  return {ok: true, version: row?.rear_version ?? 1};
}

// ---- readers fixed in a bus --------------------------------------------------------------------------------------------------------------

/** Add a reader or camera to a bus. The key is returned once and only its hash is kept. */
export async function addDevice(db: D1Database, input: {schoolId: string; actor: string; busId: string; name: unknown; mode: unknown}): Promise<Ok<{id: string; key: string}>> {
  const name = cleanLabel(input.name, BUS_LIMITS.name.min, BUS_LIMITS.name.max);
  if (!name || (input.mode !== 'entry' && input.mode !== 'exit' && input.mode !== 'toggle') || !idOk(input.busId)) return fail('bad_input');
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(input.busId, input.schoolId).first())) return fail('not_found');
  const live = (await db.prepare("SELECT COUNT(*) AS n FROM khotwa_bus_devices WHERE bus_id = ? AND revoked_at = ''").bind(input.busId).first<{n: number}>())?.n ?? 0;
  if (live >= BUS_LIMITS.devicesPerBus) return fail('limit');
  const id = crypto.randomUUID();
  const {key, secretHash} = await newDeviceKey(id);
  await db.prepare('INSERT INTO khotwa_bus_devices(id, school_id, bus_id, name, mode, secret_hash, created_at, created_by) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, input.schoolId, input.busId, name, input.mode, secretHash, new Date().toISOString(), input.actor).run();
  return {ok: true, id, key};
}

export async function revokeDevice(db: D1Database, schoolId: string, deviceId: string): Promise<Ok> {
  if (!idOk(deviceId)) return fail('not_found');
  const done = await db.prepare("UPDATE khotwa_bus_devices SET revoked_at = ? WHERE id = ? AND school_id = ? AND revoked_at = ''").bind(new Date().toISOString(), deviceId, schoolId).run();
  return done.meta.changes ? {ok: true} : fail('not_found');
}

// ---- routes and stops -------------------------------------------------------------------------------------------------------------------

export async function saveRoute(db: D1Database, input: {schoolId: string; id?: string; busId?: string; name: unknown; direction: unknown; plannedStart: unknown; active: unknown}): Promise<Ok<{id: string}>> {
  const name = cleanLabel(input.name, BUS_LIMITS.name.min, BUS_LIMITS.name.max);
  const start = input.plannedStart === undefined || input.plannedStart === '' ? '' : validClock(input.plannedStart) ? input.plannedStart : null;
  if (!name || start === null || (input.direction !== 'to_school' && input.direction !== 'from_school')) return fail('bad_input');
  try {
    if (input.id) {
      if (!idOk(input.id)) return fail('not_found');
      const trips = await db.prepare('SELECT 1 AS yes FROM khotwa_bus_trips WHERE route_id = ? LIMIT 1').bind(input.id).first();
      const current = await db.prepare('SELECT direction FROM khotwa_bus_routes WHERE id = ? AND school_id = ?').bind(input.id, input.schoolId).first<{direction: string}>();
      if (!current) return fail('not_found');
      // The way a route goes cannot change once it has been run: the old trips would then say the opposite of what happened.
      if (trips && current.direction !== input.direction) return fail('has_history');
      await db.prepare('UPDATE khotwa_bus_routes SET name = ?, direction = ?, planned_start = ?, active = ? WHERE id = ? AND school_id = ?').bind(name, input.direction, start, input.active === false ? 0 : 1, input.id, input.schoolId).run();
      return {ok: true, id: input.id};
    }
    if (!idOk(input.busId)) return fail('bad_input');
    if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(input.busId, input.schoolId).first())) return fail('not_found');
    const count = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_bus_routes WHERE bus_id = ?').bind(input.busId).first<{n: number}>())?.n ?? 0;
    if (count >= BUS_LIMITS.routesPerBus) return fail('limit');
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO khotwa_bus_routes(id, school_id, bus_id, name, direction, planned_start, active, created_at) VALUES(?, ?, ?, ?, ?, ?, 1, ?)').bind(id, input.schoolId, input.busId, name, input.direction, start, new Date().toISOString()).run();
    return {ok: true, id};
  } catch (error) {
    return unique(error) ? fail('duplicate') : Promise.reject(error);
  }
}

/** A route that was never run is deleted with its stops and riders; one that was run is switched off. */
export async function deleteRoute(db: D1Database, schoolId: string, routeId: string): Promise<Ok> {
  if (!idOk(routeId)) return fail('not_found');
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_routes WHERE id = ? AND school_id = ?').bind(routeId, schoolId).first())) return fail('not_found');
  if (await db.prepare('SELECT 1 AS yes FROM khotwa_bus_trips WHERE route_id = ? LIMIT 1').bind(routeId).first()) return fail('has_history');
  await db.batch([
    db.prepare('DELETE FROM khotwa_bus_riders WHERE route_id = ? AND school_id = ?').bind(routeId, schoolId),
    db.prepare('DELETE FROM khotwa_bus_stops WHERE route_id = ? AND school_id = ?').bind(routeId, schoolId),
    db.prepare('DELETE FROM khotwa_bus_routes WHERE id = ? AND school_id = ?').bind(routeId, schoolId),
  ]);
  return {ok: true};
}

export async function saveStop(db: D1Database, input: {schoolId: string; id?: string; routeId?: string; name: unknown; plannedTime: unknown; lat?: unknown; lng?: unknown}): Promise<Ok<{id: string}>> {
  const name = cleanLabel(input.name, BUS_LIMITS.name.min, BUS_LIMITS.name.max);
  const time = input.plannedTime === undefined || input.plannedTime === '' ? '' : validClock(input.plannedTime) ? input.plannedTime : null;
  if (!name || time === null) return fail('bad_input');
  const none = (value: unknown) => value === undefined || value === null || value === '';
  const place = none(input.lat) && none(input.lng) ? null : typeof input.lat === 'number' && typeof input.lng === 'number' && Math.abs(input.lat) <= 90 && Math.abs(input.lng) <= 180 ? {lat: Math.round(input.lat * 1e5) / 1e5, lng: Math.round(input.lng * 1e5) / 1e5} : 'bad';
  if (place === 'bad') return fail('bad_input');
  if (input.id) {
    if (!idOk(input.id)) return fail('not_found');
    const done = await db.prepare('UPDATE khotwa_bus_stops SET name = ?, planned_time = ?, lat = COALESCE(?, lat), lng = COALESCE(?, lng) WHERE id = ? AND school_id = ?').bind(name, time, place?.lat ?? null, place?.lng ?? null, input.id, input.schoolId).run();
    return done.meta.changes ? {ok: true, id: input.id} : fail('not_found');
  }
  if (!idOk(input.routeId)) return fail('bad_input');
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_routes WHERE id = ? AND school_id = ?').bind(input.routeId, input.schoolId).first())) return fail('not_found');
  const last = await db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(seq), 0) AS top FROM khotwa_bus_stops WHERE route_id = ?').bind(input.routeId).first<{n: number; top: number}>();
  if ((last?.n ?? 0) >= BUS_LIMITS.stopsPerRoute) return fail('limit');
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO khotwa_bus_stops(id, school_id, route_id, seq, name, lat, lng, planned_time) VALUES(?, ?, ?, ?, ?, ?, ?, ?)').bind(id, input.schoolId, input.routeId, (last?.top ?? 0) + 1, name, place?.lat ?? null, place?.lng ?? null, time).run();
  return {ok: true, id};
}

/** The driver captured the stop's place with the phone, standing at it. */
export async function setStopPlace(db: D1Database, schoolId: string, stopId: string, lat: number, lng: number): Promise<Ok> {
  if (!idOk(stopId) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return fail('bad_input');
  const done = await db.prepare('UPDATE khotwa_bus_stops SET lat = ?, lng = ? WHERE id = ? AND school_id = ?').bind(Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5, stopId, schoolId).run();
  return done.meta.changes ? {ok: true} : fail('not_found');
}

/** The order of a route's stops: exactly its own stops, each once. */
export async function orderStops(db: D1Database, schoolId: string, routeId: string, ids: readonly unknown[]): Promise<Ok> {
  if (!idOk(routeId) || !ids.every(idOk)) return fail('bad_input');
  const own = (await db.prepare('SELECT id FROM khotwa_bus_stops WHERE route_id = ? AND school_id = ?').bind(routeId, schoolId).all<{id: string}>()).results.map((row) => row.id);
  if (own.length !== ids.length || new Set(ids).size !== ids.length || !ids.every((id) => own.includes(id as string))) return fail('bad_input');
  await db.batch(ids.map((id, index) => db.prepare('UPDATE khotwa_bus_stops SET seq = ? WHERE id = ? AND route_id = ? AND school_id = ?').bind(index + 1, id, routeId, schoolId)));
  return {ok: true};
}

export async function deleteStop(db: D1Database, schoolId: string, stopId: string): Promise<Ok> {
  if (!idOk(stopId)) return fail('not_found');
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_stops WHERE id = ? AND school_id = ?').bind(stopId, schoolId).first())) return fail('not_found');
  if (await db.prepare('SELECT 1 AS yes FROM khotwa_bus_riders WHERE stop_id = ? LIMIT 1').bind(stopId).first()) return fail('has_riders');
  await db.prepare('DELETE FROM khotwa_bus_stops WHERE id = ? AND school_id = ?').bind(stopId, schoolId).run();
  return {ok: true};
}

// ---- who rides ---------------------------------------------------------------------------------------------------------------------------

/** Put a child on a route at a stop, or move him to another stop of the route. `student` is already known to be an active student of the school. */
export async function setRider(db: D1Database, input: {schoolId: string; actor: string; routeId: string; stopId: string; student: {id: string; name: string; grade: string; classroom: string}}): Promise<Ok<{id: string}>> {
  if (!idOk(input.routeId) || !idOk(input.stopId)) return fail('bad_input');
  const stop = await db.prepare('SELECT 1 AS yes FROM khotwa_bus_stops WHERE id = ? AND route_id = ? AND school_id = ?').bind(input.stopId, input.routeId, input.schoolId).first();
  if (!stop) return fail('not_found');
  const existing = await db.prepare('SELECT id FROM khotwa_bus_riders WHERE route_id = ? AND student_id = ?').bind(input.routeId, input.student.id).first<{id: string}>();
  if (existing) {
    await db.prepare('UPDATE khotwa_bus_riders SET stop_id = ?, student_name = ?, grade = ?, classroom = ? WHERE id = ?').bind(input.stopId, input.student.name, input.student.grade, input.student.classroom, existing.id).run();
    return {ok: true, id: existing.id};
  }
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_bus_riders WHERE route_id = ?').bind(input.routeId).first<{n: number}>())?.n ?? 0;
  if (count >= BUS_LIMITS.ridersPerRoute) return fail('limit');
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO khotwa_bus_riders(id, school_id, route_id, stop_id, student_id, student_name, grade, classroom, created_at, created_by) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, input.schoolId, input.routeId, input.stopId, input.student.id, input.student.name, input.student.grade, input.student.classroom, new Date().toISOString(), input.actor).run();
  return {ok: true, id};
}

export async function removeRider(db: D1Database, schoolId: string, riderId: string): Promise<Ok> {
  if (!idOk(riderId)) return fail('not_found');
  const done = await db.prepare('DELETE FROM khotwa_bus_riders WHERE id = ? AND school_id = ?').bind(riderId, schoolId).run();
  return done.meta.changes ? {ok: true} : fail('not_found');
}

// ---- cards -------------------------------------------------------------------------------------------------------------------------------

/** The card number of each child, made when first needed. A revoked card is not given a number back: replacing it is `replaceCard`. */
export async function cardNonces(db: D1Database, schoolId: string, studentIds: readonly string[]): Promise<Map<string, {nonce: string; revoked: boolean}>> {
  const out = new Map<string, {nonce: string; revoked: boolean}>();
  const ids = [...new Set(studentIds)].slice(0, 200);
  if (!ids.length) return out;
  const now = new Date().toISOString();
  await db.batch(ids.map((id) => db.prepare('INSERT OR IGNORE INTO khotwa_bus_cards(school_id, student_id, nonce, issued_at) VALUES(?, ?, ?, ?)').bind(schoolId, id, newNonce(), now)));
  for (let index = 0; index < ids.length; index += 50) {
    const part = ids.slice(index, index + 50);
    const rows = (await db.prepare(`SELECT student_id, nonce, revoked_at FROM khotwa_bus_cards WHERE school_id = ? AND student_id IN (${part.map(() => '?').join(',')})`).bind(schoolId, ...part).all<{student_id: string; nonce: string; revoked_at: string}>()).results;
    for (const row of rows) out.set(row.student_id, {nonce: row.nonce, revoked: !!row.revoked_at});
  }
  return out;
}

/** A lost card: its code stops working and a new number is issued (the child gets a new printed card or the parent's app shows the new one). */
export async function replaceCard(db: D1Database, schoolId: string, studentId: string): Promise<void> {
  await db.prepare("INSERT INTO khotwa_bus_cards(school_id, student_id, nonce, issued_at) VALUES(?, ?, ?, ?) ON CONFLICT(school_id, student_id) DO UPDATE SET nonce = excluded.nonce, issued_at = excluded.issued_at, revoked_at = ''")
    .bind(schoolId, studentId, newNonce(), new Date().toISOString()).run();
}

export async function revokeCard(db: D1Database, schoolId: string, studentId: string): Promise<void> {
  await db.prepare("UPDATE khotwa_bus_cards SET revoked_at = ? WHERE school_id = ? AND student_id = ? AND revoked_at = ''").bind(new Date().toISOString(), schoolId, studentId).run();
}

/** Is this card number the child's current, not revoked one? */
export async function cardIsCurrent(db: D1Database, schoolId: string, studentId: string, nonce: string): Promise<'ok' | 'revoked' | 'unknown'> {
  const row = await db.prepare('SELECT nonce, revoked_at FROM khotwa_bus_cards WHERE school_id = ? AND student_id = ?').bind(schoolId, studentId).first<{nonce: string; revoked_at: string}>();
  if (!row || row.nonce !== nonce) return 'unknown';
  return row.revoked_at ? 'revoked' : 'ok';
}

// ---- erasing a school's buses ------------------------------------------------------------------------------------------------------------

/**
 * Every statement that removes a school's bus records, in the order the foreign keys need (children first). Used when the system administrator deletes
 * a school: boardings are records about children and go with the rest of the school's data. The accounts' own mapping rows go with the accounts.
 */
export function eraseSchoolBus(db: D1Database, schoolId: string): D1PreparedStatement[] {
  const ofTrips = `trip_id IN (SELECT id FROM khotwa_bus_trips WHERE school_id = ?)`;
  return [
    db.prepare('DELETE FROM khotwa_bus_notices WHERE school_id = ?').bind(schoolId),
    db.prepare('DELETE FROM khotwa_bus_alerts WHERE school_id = ?').bind(schoolId),
    db.prepare('DELETE FROM khotwa_bus_events WHERE school_id = ?').bind(schoolId),
    db.prepare(`DELETE FROM khotwa_bus_trip_riders WHERE ${ofTrips}`).bind(schoolId),
    db.prepare(`DELETE FROM khotwa_bus_trip_stops WHERE ${ofTrips}`).bind(schoolId),
    ...['khotwa_bus_live', 'khotwa_bus_pings', 'khotwa_bus_homes'].map((table) => db.prepare(`DELETE FROM ${table} WHERE school_id = ?`).bind(schoolId)),
    ...['khotwa_bus_trips', 'khotwa_bus_riders', 'khotwa_bus_stops', 'khotwa_bus_devices', 'khotwa_bus_crew', 'khotwa_bus_routes', 'khotwa_bus_cards', 'khotwa_buses']
      .map((table) => db.prepare(`DELETE FROM ${table} WHERE school_id = ?`).bind(schoolId)),
  ];
}
