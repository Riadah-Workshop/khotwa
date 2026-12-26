// School buses: the school's transport settings that belong to the owner and the operations manager, next to the speed limit (lib/bus-tracking.ts, drizzle/0058_bus_operations.sql):
// the monthly fee a child pays for the transport, and the place of the school the day's route runs towards in the morning and from in the afternoon. One row per school, made the first
// time any of the three is saved; every write keeps the other columns of the row.
import {cleanPlace} from './bus-rules.ts';
import type {BusProblem} from './bus-rules.ts';

export const FEE_MAX_SAR = 20_000;

export type Company = {monthlyFeeSar: number; school: {lat: number; lng: number} | null};

export async function companyOf(db: D1Database, schoolId: string): Promise<Company> {
  const row = await db.prepare('SELECT monthly_fee_sar, school_lat, school_lng FROM khotwa_bus_settings WHERE school_id = ?').bind(schoolId).first<{monthly_fee_sar: number; school_lat: number | null; school_lng: number | null}>();
  return {monthlyFeeSar: row?.monthly_fee_sar ?? 0, school: row && row.school_lat !== null && row.school_lng !== null ? {lat: row.school_lat, lng: row.school_lng} : null};
}

type Actor = {id: string; name: string};
type Done = {ok: true} | {ok: false; problem: BusProblem};

/** The monthly fee for one child, in whole riyals from 0 to 20000. */
export async function setMonthlyFee(db: D1Database, input: {schoolId: string; fee: unknown; actor: Actor; nowIso: string}): Promise<Done & {feeSar?: number}> {
  const fee = typeof input.fee === 'string' && /^\d{1,5}$/.test(input.fee) ? Number(input.fee) : input.fee;
  if (typeof fee !== 'number' || !Number.isInteger(fee) || fee < 0 || fee > FEE_MAX_SAR) return {ok: false, problem: 'bad_fee'};
  await db.prepare(
    `INSERT INTO khotwa_bus_settings(school_id, monthly_fee_sar, updated_at, updated_by, updated_by_name) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(school_id) DO UPDATE SET monthly_fee_sar = excluded.monthly_fee_sar, updated_at = excluded.updated_at, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name`,
  ).bind(input.schoolId, fee, input.nowIso, input.actor.id, input.actor.name.slice(0, 100)).run();
  return {ok: true, feeSar: fee};
}

/** Where the school is: the place the bus ends the morning at and starts the afternoon from. */
export async function setSchoolPlace(db: D1Database, input: {schoolId: string; lat: unknown; lng: unknown; actor: Actor; nowIso: string}): Promise<Done> {
  const place = cleanPlace(input.lat, input.lng);
  if (!place.ok || !place.place) return {ok: false, problem: 'bad_place'};
  await db.prepare(
    `INSERT INTO khotwa_bus_settings(school_id, school_lat, school_lng, updated_at, updated_by, updated_by_name) VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id) DO UPDATE SET school_lat = excluded.school_lat, school_lng = excluded.school_lng, updated_at = excluded.updated_at, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name`,
  ).bind(input.schoolId, place.place.lat, place.place.lng, input.nowIso, input.actor.id, input.actor.name.slice(0, 100)).run();
  return {ok: true};
}

export type SchoolPlaceRow = {id: string; name: string; city: string; region: string; active: boolean; buses: number; place: {lat: number; lng: number} | null};

/**
 * Every school with the place it has set for its transport (or none), for the system administrator's list. The legacy `default` data section is not a school and is left out.
 * `buses` counts the buses in use, so the list can say which school still runs routes without knowing where it is.
 */
export async function schoolPlacesOf(db: D1Database): Promise<SchoolPlaceRow[]> {
  const rows = (await db.prepare(
    `SELECT s.id, s.name, s.city, s.region, s.active, b.school_lat, b.school_lng,
            (SELECT COUNT(*) FROM khotwa_buses x WHERE x.school_id = s.id AND x.active = 1) AS buses
       FROM khotwa_schools s LEFT JOIN khotwa_bus_settings b ON b.school_id = s.id
      WHERE s.id != 'default' ORDER BY s.active DESC, s.name COLLATE NOCASE, s.id`,
  ).all<{id: string; name: string; city: string; region: string; active: number; school_lat: number | null; school_lng: number | null; buses: number}>()).results;
  return rows.map((row) => ({
    id: row.id, name: row.name, city: row.city ?? '', region: row.region ?? '', active: row.active === 1, buses: row.buses,
    place: row.school_lat !== null && row.school_lng !== null ? {lat: row.school_lat, lng: row.school_lng} : null,
  }));
}
