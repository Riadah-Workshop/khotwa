// School buses: moving a bus or a driver from one school of a transport company to another (docs/SCHOOL-BUS.md «Moving a bus or a driver to another school»).
//
// Only inside ONE company (lib/bus-companies.ts): the two schools are the company's, and the person who moves is the owner or the operations manager who works in both (the system
// administrator, inside a school, in any two). After the move the bus or the driver appears under the new school only.
//
//   A bus keeps its id, so its sticker's school changes (it is printed again), its fixed readers keep their keys (they now send to the new school), and its papers go with it. What belongs to
//   the OLD school stays there: its routes (switched off, with their stops and the children on them), its trips and every record of them. Nothing about a child crosses to the new school.
//   A driver (a company's person) leaves the old school and joins the new one. When the old school is his home school, his own account is re-homed to the new one (one login, one password);
//   when it is a link, the link is taken away and, if he did not work in the new school already, a link is made there. His other schools are not touched.
import {BUS_LIMITS} from './bus-rules.ts';
import type {BusProblem} from './bus-rules.ts';
import {companyOfSchool, companySchools, dropLinks, linkTo, linksOf, personRow} from './bus-companies.ts';

type Fail = {ok: false; problem: BusProblem; detail?: string};
const fail = (problem: BusProblem): Fail => ({ok: false, problem});
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);
const schoolIdOk = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{12}$/.test(value);

/** The schools a person may move things between: null = any school of the company (the system administrator), else the ones he works in. */
export type Reach = ReadonlySet<string> | null;

export type MoveTarget = {schoolId: string; schoolName: string};

/** The other schools of this school's company that the person reaches (the choices of the «move» pages). Empty for a school with no company. */
export async function moveTargets(db: D1Database, schoolId: string, reach: Reach): Promise<MoveTarget[]> {
  const company = await companyOfSchool(db, schoolId);
  if (!company || !company.active) return [];
  return (await companySchools(db, company.id)).filter((school) => school.active && school.id !== schoolId && (!reach || (reach.has(school.id) && reach.has(schoolId)))).map((school) => ({schoolId: school.id, schoolName: school.name}));
}

/** Both schools are active schools of the same active company, different, and the person reaches both. */
async function sameCompany(db: D1Database, from: unknown, to: unknown, reach: Reach): Promise<{ok: true; companyId: string} | Fail> {
  if (!schoolIdOk(from) || !schoolIdOk(to)) return fail('bad_input');
  if (from === to) return fail('same_school');
  if (reach && !(reach.has(from) && reach.has(to))) return fail('not_allowed');
  const rows = (await db.prepare(
    `SELECT l.school_id, l.company_id, s.active AS school_active, c.active AS company_active FROM khotwa_bus_company_schools l
       JOIN khotwa_schools s ON s.id = l.school_id JOIN khotwa_bus_companies c ON c.id = l.company_id WHERE l.school_id IN (?, ?)`,
  ).bind(from, to).all<{school_id: string; company_id: string; school_active: number; company_active: number}>()).results;
  if (rows.length !== 2 || rows[0].company_id !== rows[1].company_id || rows.some((row) => row.company_active !== 1 || row.school_active !== 1)) return fail('not_company');
  return {ok: true, companyId: rows[0].company_id};
}

// ---- a driver ---------------------------------------------------------------------------------------------------------------------------

export type DriverMoved = {ok: true; name: string; /** The driver's account in the new school (his own, or the link made there). */ accountId: string; keys: string[]};

/**
 * Move a driver of a company from one school to another. `accountId` is his account in the OLD school (his own, or his link there).
 *   - his link in the old school goes (with its crew rows and papers); when he did not work in the new school, he gets a link there (the school's staff limit applies);
 *   - when the old school is his home school his own account is re-homed to the new one: its crew places in the old school go, its papers go with it, a link he had in the new school is
 *     folded into it (crew places, and the papers of a kind his own account lacks) and every session ends (one sign-in, the new school's page next time).
 * Refused while he is on a trip that is open. The keys are the files of papers that are deleted (the caller deletes them from the bucket).
 */
export async function moveDriver(db: D1Database, input: {accountId: unknown; fromSchoolId: unknown; toSchoolId: unknown; reach: Reach; nowIso: string}): Promise<DriverMoved | Fail> {
  const schools = await sameCompany(db, input.fromSchoolId, input.toSchoolId, input.reach);
  if (!schools.ok) return schools;
  const from = input.fromSchoolId as string;
  const to = input.toSchoolId as string;
  if (!idOk(input.accountId)) return fail('not_found');
  const own = await personRow(db, input.accountId);
  if (!own || own.homeSchoolId !== from || own.kind !== 'driver') return fail('not_found');
  const person = own.linkedTo ? await personRow(db, own.linkedTo) : own;
  if (!person || person.kind !== 'driver' || person.companyId !== schools.companyId) return fail('not_company');

  // A driver in the middle of a trip is not moved: the trip is in his school.
  const busy = await db.prepare(
    `SELECT 1 AS yes FROM khotwa_bus_trips t WHERE t.school_id = ? AND t.status = 'open' AND (t.started_by = ? OR EXISTS (SELECT 1 FROM khotwa_bus_crew c WHERE c.bus_id = t.bus_id AND c.account_id = ?)) LIMIT 1`,
  ).bind(from, own.id, own.id).first();
  if (busy) return fail('trip_open');

  const links = await linksOf(db, person.id);
  const inTo = links.find((link) => link.schoolId === to);
  const name = person.name;

  if (own.linkedTo) {
    // He works in the old school through a link: the link goes, and the new school gets a link unless he works there already (or it is his home school).
    if (person.homeSchoolId !== to && !inTo) {
      const linked = await linkTo(db, person, to, input.nowIso);
      if (!linked.ok) return linked;
    }
    const dropped = await dropLinks(db, [{id: own.id, schoolId: from}]);
    await db.batch(dropped.statements);
    const target = person.homeSchoolId === to ? person.id : (await linksOf(db, person.id)).find((link) => link.schoolId === to)?.id;
    return target ? {ok: true, name, accountId: target, keys: dropped.keys} : fail('busy');
  }

  // His own account is in the old school: it is re-homed to the new one.
  if (!inTo) {
    const total = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_bus_accounts WHERE school_id = ?').bind(to).first<{n: number}>())?.n ?? 0;
    if (total >= BUS_LIMITS.staffPerSchool) return fail('limit');
  }
  const keys: string[] = [];
  const statements: D1PreparedStatement[] = [db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ?').bind(person.id)];
  if (inTo) {
    // The link in the new school is folded into his own account: its crew places and the papers of a kind he has none of become his, the rest of its papers go (with their files).
    const spare = await db.prepare('SELECT file_key FROM khotwa_bus_documents WHERE school_id = ? AND subject_id = ? AND doc_kind IN (SELECT doc_kind FROM khotwa_bus_documents WHERE subject_id = ?)').bind(to, inTo.id, person.id).all<{file_key: string}>();
    keys.push(...spare.results.map((row) => row.file_key));
    statements.push(
      db.prepare('UPDATE OR IGNORE khotwa_bus_crew SET account_id = ? WHERE account_id = ?').bind(person.id, inTo.id),
      db.prepare('UPDATE khotwa_bus_documents SET subject_id = ? WHERE school_id = ? AND subject_id = ? AND doc_kind NOT IN (SELECT doc_kind FROM khotwa_bus_documents WHERE subject_id = ?)').bind(person.id, to, inTo.id, person.id),
      db.prepare('DELETE FROM khotwa_bus_documents WHERE school_id = ? AND subject_id = ?').bind(to, inTo.id),
      db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ?').bind(inTo.id),
      db.prepare('DELETE FROM khotwa_bus_accounts WHERE account_id = ?').bind(inTo.id),
      db.prepare('DELETE FROM khotwa_accounts WHERE id = ?').bind(inTo.id),
    );
  }
  statements.push(
    db.prepare('UPDATE khotwa_bus_documents SET school_id = ? WHERE subject_id = ? AND school_id = ?').bind(to, person.id, from),
    db.prepare('UPDATE khotwa_accounts SET school_id = ?, session_version = session_version + 1 WHERE id = ?').bind(to, person.id),
    db.prepare('UPDATE khotwa_bus_accounts SET school_id = ? WHERE account_id = ?').bind(to, person.id),
  );
  await db.batch(statements);
  return {ok: true, name, accountId: person.id, keys};
}

// ---- a bus ------------------------------------------------------------------------------------------------------------------------------

export type BusMoved = {
  ok: true; name: string;
  /** Its routes in the old school that are switched off now, and how many children were on them (they stay on the routes, in the old school). */
  routesOff: number; children: number;
  /** The drivers moved with it (`withDrivers`), the ones that could not be, and the crew places that were dropped (people who stay in the old school). */
  drivers: {name: string; accountId: string}[]; blocked: {name: string; problem: BusProblem}[]; crewDropped: number;
  keys: string[];
};

/**
 * Move a bus to another school of its company. The bus, its readers (they keep their keys), its papers and its details go to the new school; its routes stay in the old school, switched
 * off, with their history. Its crew places are dropped (the new school's office picks the crew), except for the company's drivers when `withDrivers` is true: they are moved with it
 * (`moveDriver`) and stay on the bus. Refused while the bus has an open trip, or when the new school has a bus of the same name or no room for one.
 */
export async function moveBus(db: D1Database, input: {busId: unknown; fromSchoolId: unknown; toSchoolId: unknown; withDrivers: boolean; reach: Reach; nowIso: string}): Promise<BusMoved | Fail> {
  const schools = await sameCompany(db, input.fromSchoolId, input.toSchoolId, input.reach);
  if (!schools.ok) return schools;
  const from = input.fromSchoolId as string;
  const to = input.toSchoolId as string;
  if (!idOk(input.busId)) return fail('not_found');
  const bus = await db.prepare('SELECT id, name FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(input.busId, from).first<{id: string; name: string}>();
  if (!bus) return fail('not_found');
  if (await db.prepare("SELECT 1 AS yes FROM khotwa_bus_trips WHERE bus_id = ? AND status = 'open'").bind(bus.id).first()) return fail('trip_open');
  if (await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE school_id = ? AND name = ?').bind(to, bus.name).first()) return fail('duplicate');
  if (((await db.prepare('SELECT COUNT(*) AS n FROM khotwa_buses WHERE school_id = ?').bind(to).first<{n: number}>())?.n ?? 0) >= BUS_LIMITS.buses) return fail('limit');

  const crew = (await db.prepare('SELECT account_id FROM khotwa_bus_crew WHERE bus_id = ?').bind(bus.id).all<{account_id: string}>()).results.map((row) => row.account_id);
  const routes = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM((SELECT COUNT(*) FROM khotwa_bus_riders d WHERE d.route_id = r.id)), 0) AS kids FROM khotwa_bus_routes r WHERE r.bus_id = ? AND r.school_id = ? AND r.active = 1').bind(bus.id, from).first<{n: number; kids: number}>();
  await db.batch([
    db.prepare('UPDATE khotwa_bus_routes SET active = 0 WHERE bus_id = ? AND school_id = ?').bind(bus.id, from),
    db.prepare('DELETE FROM khotwa_bus_crew WHERE bus_id = ?').bind(bus.id),
    db.prepare('UPDATE khotwa_bus_devices SET school_id = ? WHERE bus_id = ? AND school_id = ?').bind(to, bus.id, from),
    db.prepare("UPDATE khotwa_bus_documents SET school_id = ? WHERE subject_kind = 'bus' AND subject_id = ? AND school_id = ?").bind(to, bus.id, from),
    db.prepare('UPDATE khotwa_buses SET school_id = ? WHERE id = ? AND school_id = ?').bind(to, bus.id, from),
  ]);

  const out: BusMoved = {ok: true, name: bus.name, routesOff: routes?.n ?? 0, children: routes?.kids ?? 0, drivers: [], blocked: [], crewDropped: 0, keys: []};
  for (const accountId of crew) {
    const own = await personRow(db, accountId);
    if (input.withDrivers && own && own.kind === 'driver' && own.companyId) {
      const moved = await moveDriver(db, {accountId, fromSchoolId: from, toSchoolId: to, reach: input.reach, nowIso: input.nowIso});
      if (moved.ok) {
        out.drivers.push({name: moved.name, accountId: moved.accountId});
        out.keys.push(...moved.keys);
        await db.prepare('INSERT OR IGNORE INTO khotwa_bus_crew(bus_id, account_id, school_id) VALUES(?, ?, ?)').bind(bus.id, moved.accountId, to).run();
        continue;
      }
      out.blocked.push({name: own.name, problem: moved.problem});
    }
    out.crewDropped += 1;
  }
  return out;
}
