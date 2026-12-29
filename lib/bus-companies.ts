// School buses: a transport company that serves several schools (docs/SCHOOL-BUS.md «The transport company», drizzle/0067_bus_companies.sql).
//
// A company has a NAME and the SCHOOLS the system administrator gives it (a school belongs to one company at most). Its owner, its operations manager and its drivers are each ONE person
// with one account and one password, made in their home school exactly as before. In every other school they may work in the person has a LINK: a second, ordinary school account
// (khotwa_accounts + khotwa_bus_accounts, `linked_to` = the person's own account) that has no password and cannot sign in. The person reaches it only by switching school from inside
// his own session (`switchTarget`), and from then on he is, for that school, an ordinary account of that school: every trip, crew row, paper and log line of the school belongs to an
// account of that school, and nothing else in the system had to learn about companies.
//
//   owner      : linked to every school of the company, always
//   operator   : linked to every school of the company by default and automatically (`scope = 'all'`, also for a school added later); the owner may narrow it (`scope = 'some'`)
//   driver     : linked to the schools the owner chooses (`scope = 'some'`); a new driver starts in his home school only
//
// The owner can also switch off ACTIONS for the operations manager and the driver (`denied`, see CAPABILITIES); everything is on until he does, as it was before companies.
import {BUS_LIMITS, BUS_PROBLEMS, cleanLabel, busLinkEmail, isBusKind} from './bus-rules.ts';
import type {BusKind, BusProblem} from './bus-rules.ts';
import {paperKeys} from './bus-documents.ts';

type Fail = {ok: false; problem: BusProblem; detail?: string};
const fail = (problem: BusProblem, detail?: string): Fail => (detail ? {ok: false, problem, detail} : {ok: false, problem});
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);
const schoolIdOk = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{12}$/.test(value);
const noTable = (error: unknown): boolean => error instanceof Error && /no such (table|column)/i.test(error.message);

export const COMPANY_NAME = {min: 2, max: 80} as const;
export const COMPANY_SCHOOLS_MAX = 60;

// What the owner can switch off lives in ./bus-capabilities.ts (no database: the screens read it too).
export {CAPABILITIES, CAPABILITY_LABELS, capabilitiesOf, capabilityOf, cleanDenied, deniedOf, mayDo} from './bus-capabilities.ts';
export type {Capability} from './bus-capabilities.ts';
import {capabilitiesOf, cleanDenied, deniedOf} from './bus-capabilities.ts';
import type {Capability} from './bus-capabilities.ts';

// ---- reading ----------------------------------------------------------------------------------------------------------------------------

export type CompanySchool = {id: string; name: string; city: string; active: boolean};
export type CompanyInfo = {id: string; name: string; active: boolean};

/** The company a school belongs to, or null. A database without the tables (migration 0067 not applied) has none. */
export async function companyOfSchool(db: D1Database, schoolId: string): Promise<CompanyInfo | null> {
  try {
    const row = await db.prepare('SELECT c.id, c.name, c.active FROM khotwa_bus_company_schools l JOIN khotwa_bus_companies c ON c.id = l.company_id WHERE l.school_id = ?').bind(schoolId).first<{id: string; name: string; active: number}>();
    return row ? {id: row.id, name: row.name, active: row.active === 1} : null;
  } catch (error) {
    if (noTable(error)) return null;
    throw error;
  }
}

export async function companyById(db: D1Database, id: string): Promise<CompanyInfo | null> {
  if (!idOk(id)) return null;
  const row = await db.prepare('SELECT id, name, active FROM khotwa_bus_companies WHERE id = ?').bind(id).first<{id: string; name: string; active: number}>();
  return row ? {id: row.id, name: row.name, active: row.active === 1} : null;
}

export async function companySchools(db: D1Database, companyId: string): Promise<CompanySchool[]> {
  const rows = await db.prepare('SELECT s.id, s.name, s.city, s.active FROM khotwa_bus_company_schools l JOIN khotwa_schools s ON s.id = l.school_id WHERE l.company_id = ? ORDER BY s.name COLLATE NOCASE, s.id').bind(companyId).all<{id: string; name: string; city: string | null; active: number}>();
  return rows.results.map((row) => ({id: row.id, name: row.name, city: row.city ?? '', active: row.active === 1}));
}

export type Person = {id: string; kind: BusKind; companyId: string; scope: string; denied: string; linkedTo: string; homeSchoolId: string; name: string; active: boolean; email: string; version: number};

export async function personRow(db: D1Database, accountId: string): Promise<Person | null> {
  if (!idOk(accountId)) return null;
  const row = await db.prepare(
    `SELECT b.account_id, b.kind, b.company_id, b.scope, b.denied, b.linked_to, a.school_id, a.full_name, a.active, a.email, a.session_version
       FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.account_id = ?`,
  ).bind(accountId).first<{account_id: string; kind: string; company_id: string; scope: string; denied: string; linked_to: string; school_id: string; full_name: string; active: number; email: string; session_version: number}>();
  if (!row || !isBusKind(row.kind)) return null;
  return {id: row.account_id, kind: row.kind, companyId: row.company_id, scope: row.scope, denied: row.denied, linkedTo: row.linked_to, homeSchoolId: row.school_id, name: row.full_name, active: row.active === 1, email: row.email, version: row.session_version};
}

export type LinkRow = {id: string; schoolId: string; active: boolean};
export async function linksOf(db: D1Database, primaryId: string): Promise<LinkRow[]> {
  const rows = await db.prepare('SELECT b.account_id, b.school_id, a.active FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.linked_to = ?').bind(primaryId).all<{account_id: string; school_id: string; active: number}>();
  return rows.results.map((row) => ({id: row.account_id, schoolId: row.school_id, active: row.active === 1}));
}

/** The person's own account for any of his accounts (a link points to it; his own account is itself), or null. */
export async function primaryOf(db: D1Database, accountId: string): Promise<Person | null> {
  const row = await personRow(db, accountId);
  if (!row) return null;
  return row.linkedTo ? personRow(db, row.linkedTo) : row;
}

// ---- links ------------------------------------------------------------------------------------------------------------------------------

/**
 * Take links away (the rows of the link accounts: crew, papers, the bus row, the account). What they recorded in a school (trips, boardings) stays, as when any bus account is deleted.
 * The statements are returned with the keys of the papers' files, so the caller deletes the statements in its own batch and the files after.
 */
export async function dropLinks(db: D1Database, links: readonly {id: string; schoolId: string}[]): Promise<{statements: D1PreparedStatement[]; keys: string[]}> {
  const statements: D1PreparedStatement[] = [];
  const keys: string[] = [];
  for (const link of links) {
    keys.push(...(await paperKeys(db, link.schoolId, link.id)));
    statements.push(
      db.prepare('DELETE FROM khotwa_bus_documents WHERE school_id = ? AND subject_id = ?').bind(link.schoolId, link.id),
      db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ?').bind(link.id),
      db.prepare('DELETE FROM khotwa_bus_accounts WHERE account_id = ?').bind(link.id),
      db.prepare('DELETE FROM khotwa_accounts WHERE id = ?').bind(link.id),
    );
  }
  return {statements, keys};
}

/** Another active owner or operations manager of this kind in the school who is not this person (the school keeps one of each). */
async function seatTaken(db: D1Database, schoolId: string, kind: BusKind, personId: string): Promise<boolean> {
  return !!(await db.prepare(
    `SELECT 1 AS yes FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id
      WHERE b.school_id = ? AND b.kind = ? AND a.active = 1 AND b.account_id <> ? AND b.linked_to <> ? AND b.account_id <> (SELECT linked_to FROM khotwa_bus_accounts WHERE account_id = ?)`,
  ).bind(schoolId, kind, personId, personId, personId).first());
}

/** Link a person to one school of his company: an ordinary school account without a password. A no-op when it is his home school or already linked. */
export async function linkTo(db: D1Database, person: Person, schoolId: string, nowIso: string): Promise<{ok: true; created: boolean} | Fail> {
  if (schoolId === person.homeSchoolId) return {ok: true, created: false};
  const school = await db.prepare('SELECT 1 AS yes FROM khotwa_schools s JOIN khotwa_bus_company_schools l ON l.school_id = s.id WHERE s.id = ? AND s.active = 1 AND l.company_id = ?').bind(schoolId, person.companyId).first();
  if (!school) return fail('not_company');
  if (await db.prepare('SELECT 1 AS yes FROM khotwa_bus_accounts WHERE linked_to = ? AND school_id = ?').bind(person.id, schoolId).first()) return {ok: true, created: false};
  if ((person.kind === 'owner' || person.kind === 'operator') && person.active && (await seatTaken(db, schoolId, person.kind, person.id))) return fail('school_busy');
  const total = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_bus_accounts WHERE school_id = ?').bind(schoolId).first<{n: number}>())?.n ?? 0;
  if (total >= BUS_LIMITS.staffPerSchool) return fail('limit');
  const id = crypto.randomUUID();
  await db.batch([
    // No password (nothing verifies '!company-link!'), an address that is not an address (no «@»: no message is ever sent to it) and active only while the person is.
    db.prepare("INSERT INTO khotwa_accounts(id, school_id, email, full_name, role, password_hash, active, session_version, created_at, invitation_status, activated_at, password_set_at) VALUES(?, ?, ?, ?, 'deputy', '!company-link!', ?, 1, ?, 'not_needed', ?, ?)")
      .bind(id, schoolId, busLinkEmail(person.id, schoolId), person.name, person.active ? 1 : 0, nowIso, nowIso, nowIso),
    db.prepare("INSERT INTO khotwa_bus_accounts(account_id, school_id, kind, granted_by, granted_by_name, granted_at, login_identifier, company_id, linked_to, scope, denied) VALUES(?, ?, ?, 'company', 'شركة النقل', ?, '', ?, ?, ?, ?)")
      .bind(id, schoolId, person.kind, nowIso, person.companyId, person.id, person.scope, person.denied),
  ]);
  return {ok: true, created: true};
}

export type SyncResult = {blocked: {accountId: string; name: string; schoolId: string; problem: BusProblem}[]; keys: string[]};

/**
 * Make every link of a company what it should be. The owner and an operations manager with scope «all» are linked to every school of the company (also a school added later); a
 * person with scope «some» keeps the schools already chosen that are still the company's; what is outside the company is taken away. A school where a seat is taken by someone
 * who is not the company's is left out and reported (`blocked`), so nothing is overwritten: the administrator switches that account off and runs it again. Safe to run again.
 */
export async function syncCompany(db: D1Database, companyId: string, nowIso: string): Promise<SyncResult> {
  const out: SyncResult = {blocked: [], keys: []};
  const company = await companyById(db, companyId);
  if (!company) return out;
  const schools = (await companySchools(db, companyId)).filter((school) => school.active);
  const inCompany = new Set((await companySchools(db, companyId)).map((school) => school.id));
  const people = (await db.prepare("SELECT b.account_id FROM khotwa_bus_accounts b WHERE b.company_id = ? AND b.linked_to = '' ORDER BY b.kind, b.account_id").bind(companyId).all<{account_id: string}>()).results;
  for (const entry of people) {
    const person = await personRow(db, entry.account_id);
    if (!person) continue;
    const links = await linksOf(db, person.id);
    // Taken away: a school that left the company.
    const gone = links.filter((link) => !inCompany.has(link.schoolId));
    if (gone.length) {
      const dropped = await dropLinks(db, gone);
      await db.batch(dropped.statements);
      out.keys.push(...dropped.keys);
    }
    if (person.kind === 'owner' || (person.kind === 'operator' && person.scope === 'all')) {
      for (const school of schools) {
        const linked = await linkTo(db, person, school.id, nowIso);
        if (!linked.ok) out.blocked.push({accountId: person.id, name: person.name, schoolId: school.id, problem: linked.problem});
      }
    }
  }
  return out;
}

/** Everything that follows the person's own account: its name and whether it is on. A link that cannot be switched on (another active one holds the seat) stays off. */
export async function followPerson(db: D1Database, personId: string): Promise<void> {
  const person = await personRow(db, personId);
  if (!person || person.linkedTo) return;
  const links = await linksOf(db, personId);
  for (const link of links) {
    const turnOn = person.active && !((person.kind === 'owner' || person.kind === 'operator') && (await seatTaken(db, link.schoolId, person.kind, personId)));
    await db.batch([
      db.prepare('UPDATE khotwa_accounts SET full_name = ?, active = ?, session_version = session_version + 1 WHERE id = ?').bind(person.name, turnOn ? 1 : 0, link.id),
      ...(turnOn ? [] : [db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ?').bind(link.id)]),
    ]);
  }
}

// ---- companies (the system administrator) -----------------------------------------------------------------------------------------------

export function cleanCompanyName(value: unknown): string | null {
  return cleanLabel(value, COMPANY_NAME.min, COMPANY_NAME.max);
}

export async function createCompany(db: D1Database, input: {name: unknown; actorName: string; nowIso: string}): Promise<{ok: true; id: string} | Fail> {
  const name = cleanCompanyName(input.name);
  if (!name) return fail('bad_company');
  const id = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO khotwa_bus_companies(id, name, active, created_at, created_by_name) VALUES(?, ?, 1, ?, ?)').bind(id, name, input.nowIso, input.actorName.slice(0, 100)).run();
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return fail('company_taken');
    throw error;
  }
  return {ok: true, id};
}

export async function renameCompany(db: D1Database, input: {id: unknown; name: unknown}): Promise<{ok: true} | Fail> {
  const name = cleanCompanyName(input.name);
  if (!name) return fail('bad_company');
  if (!idOk(input.id) || !(await companyById(db, input.id))) return fail('not_found');
  try {
    await db.prepare('UPDATE khotwa_bus_companies SET name = ? WHERE id = ?').bind(name, input.id).run();
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return fail('company_taken');
    throw error;
  }
  return {ok: true};
}

/**
 * The schools of a company, set to exactly this list. A school that belongs to another company is refused; a school cannot be taken away while it is the home school of one of the
 * company's people (their account there is their own). Links follow (`syncCompany`): the owner and an operations manager with scope «all» are linked to a new school.
 */
export async function setCompanySchools(db: D1Database, input: {id: unknown; schoolIds: unknown; nowIso: string}): Promise<{ok: true; sync: SyncResult} | Fail> {
  if (!idOk(input.id)) return fail('not_found');
  const company = await companyById(db, input.id);
  if (!company) return fail('not_found');
  if (!Array.isArray(input.schoolIds) || input.schoolIds.length > COMPANY_SCHOOLS_MAX || !input.schoolIds.every(schoolIdOk) || new Set(input.schoolIds).size !== input.schoolIds.length) return fail('bad_input');
  const wanted = input.schoolIds as string[];
  if (wanted.length) {
    const marks = wanted.map(() => '?').join(',');
    const real = (await db.prepare(`SELECT COUNT(*) AS n FROM khotwa_schools WHERE id IN (${marks}) AND id <> 'default'`).bind(...wanted).first<{n: number}>())?.n ?? 0;
    if (real !== wanted.length) return fail('not_found');
    if (await db.prepare(`SELECT 1 AS yes FROM khotwa_bus_company_schools WHERE school_id IN (${marks}) AND company_id <> ?`).bind(...wanted, company.id).first()) return fail('school_taken');
  }
  const current = (await companySchools(db, company.id)).map((school) => school.id);
  const removed = current.filter((id) => !wanted.includes(id));
  if (removed.length) {
    const marks = removed.map(() => '?').join(',');
    const home = await db.prepare(`SELECT a.full_name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.company_id = ? AND b.linked_to = '' AND a.school_id IN (${marks}) LIMIT 1`).bind(company.id, ...removed).first<{full_name: string}>();
    if (home) return fail('home_school', `${BUS_PROBLEMS.home_school} (${home.full_name})`);
  }
  await db.batch([
    ...(removed.length ? [db.prepare(`DELETE FROM khotwa_bus_company_schools WHERE company_id = ? AND school_id IN (${removed.map(() => '?').join(',')})`).bind(company.id, ...removed)] : []),
    ...wanted.filter((id) => !current.includes(id)).map((id) => db.prepare('INSERT INTO khotwa_bus_company_schools(company_id, school_id, added_at) VALUES(?, ?, ?)').bind(company.id, id, input.nowIso)),
  ]);
  return {ok: true, sync: await syncCompany(db, company.id, input.nowIso)};
}

/** Put a company away: every link goes, every person of the company is a school's own account again (as before companies), and the company goes. The keys are the papers' files of the links. */
export async function deleteCompany(db: D1Database, id: unknown): Promise<{ok: true; keys: string[]} | Fail> {
  if (!idOk(id) || !(await companyById(db, id))) return fail('not_found');
  const links = (await db.prepare("SELECT account_id, school_id FROM khotwa_bus_accounts WHERE company_id = ? AND linked_to <> ''").bind(id).all<{account_id: string; school_id: string}>()).results;
  const dropped = await dropLinks(db, links.map((row) => ({id: row.account_id, schoolId: row.school_id})));
  await db.batch([
    ...dropped.statements,
    db.prepare("UPDATE khotwa_bus_accounts SET company_id = '', scope = 'some' WHERE company_id = ?").bind(id),
    db.prepare('DELETE FROM khotwa_bus_company_schools WHERE company_id = ?').bind(id),
    db.prepare('DELETE FROM khotwa_bus_companies WHERE id = ?').bind(id),
  ]);
  return {ok: true, keys: dropped.keys};
}

/**
 * Join an existing account (made in one of the company's schools) to the company: the owner and the operations manager are linked to every school, a driver stays in his school until
 * the owner gives him more. One active owner and one active operations manager for the company.
 */
export async function attachAccount(db: D1Database, input: {accountId: unknown; companyId: unknown; nowIso: string}): Promise<{ok: true; sync: SyncResult} | Fail> {
  if (!idOk(input.accountId) || !idOk(input.companyId)) return fail('not_found');
  const [person, company] = await Promise.all([personRow(db, input.accountId), companyById(db, input.companyId)]);
  if (!person || !company || person.linkedTo || person.kind === 'escort') return fail('not_found');
  if (person.companyId) return fail('has_company');
  if (!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_company_schools WHERE company_id = ? AND school_id = ?').bind(company.id, person.homeSchoolId).first())) return fail('not_company');
  if ((person.kind === 'owner' || person.kind === 'operator') && person.active) {
    if (await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.company_id = ? AND b.kind = ? AND b.linked_to = '' AND a.active = 1").bind(company.id, person.kind).first()) return fail('limit');
  }
  await db.prepare('UPDATE khotwa_bus_accounts SET company_id = ?, scope = ? WHERE account_id = ?').bind(company.id, person.kind === 'operator' ? 'all' : 'some', person.id).run();
  return {ok: true, sync: await syncCompany(db, company.id, input.nowIso)};
}

/** Take a person out of his company: his links go, and his account stays as it is in his home school. */
export async function detachAccount(db: D1Database, accountId: unknown): Promise<{ok: true; keys: string[]} | Fail> {
  if (!idOk(accountId)) return fail('not_found');
  const person = await personRow(db, accountId);
  if (!person || person.linkedTo || !person.companyId) return fail('not_found');
  const dropped = await dropLinks(db, await linksOf(db, person.id));
  await db.batch([...dropped.statements, db.prepare("UPDATE khotwa_bus_accounts SET company_id = '', scope = 'some' WHERE account_id = ?").bind(person.id)]);
  return {ok: true, keys: dropped.keys};
}

// ---- what the owner gives a person -------------------------------------------------------------------------------------------------------

/**
 * Which schools of the company an operations manager or a driver works in: exactly this list (his home school is always one). An operations manager given a list is «some» from then
 * on, so a school added to the company later is not given to him by itself; `setScopeAll` gives him every school again.
 */
export async function setAccountSchools(db: D1Database, input: {accountId: unknown; schoolIds: unknown; nowIso: string}): Promise<{ok: true; sync: SyncResult; keys: string[]} | Fail> {
  if (!idOk(input.accountId)) return fail('not_found');
  const person = await personRow(db, input.accountId);
  if (!person || person.linkedTo || !person.companyId || (person.kind !== 'operator' && person.kind !== 'driver')) return fail('not_company');
  if (!Array.isArray(input.schoolIds) || input.schoolIds.length > COMPANY_SCHOOLS_MAX || !input.schoolIds.every(schoolIdOk)) return fail('bad_input');
  const wanted = new Set<string>([person.homeSchoolId, ...(input.schoolIds as string[])]);
  const inCompany = new Set((await companySchools(db, person.companyId)).map((school) => school.id));
  if ([...wanted].some((id) => !inCompany.has(id))) return fail('not_company');
  const links = await linksOf(db, person.id);
  const away = links.filter((link) => !wanted.has(link.schoolId));
  const keys: string[] = [];
  if (away.length) {
    const dropped = await dropLinks(db, away);
    await db.batch(dropped.statements);
    keys.push(...dropped.keys);
  }
  await db.prepare("UPDATE khotwa_bus_accounts SET scope = 'some' WHERE account_id = ?").bind(person.id).run();
  const blocked: SyncResult['blocked'] = [];
  for (const schoolId of wanted) {
    const linked = await linkTo(db, {...person, scope: 'some'}, schoolId, input.nowIso);
    if (!linked.ok) blocked.push({accountId: person.id, name: person.name, schoolId, problem: linked.problem});
  }
  return {ok: true, sync: {blocked, keys: []}, keys};
}

/** Give an operations manager every school of the company, now and whenever one is added. */
export async function setScopeAll(db: D1Database, input: {accountId: unknown; nowIso: string}): Promise<{ok: true; sync: SyncResult} | Fail> {
  if (!idOk(input.accountId)) return fail('not_found');
  const person = await personRow(db, input.accountId);
  if (!person || person.linkedTo || !person.companyId || person.kind !== 'operator') return fail('not_company');
  await db.prepare("UPDATE khotwa_bus_accounts SET scope = 'all' WHERE account_id = ?").bind(person.id).run();
  return {ok: true, sync: await syncCompany(db, person.companyId, input.nowIso)};
}

/** Switch actions off for an operations manager or a driver (the list is exactly what stays off): on his own account and on every link, so a school reads it without a join. */
export async function setDenied(db: D1Database, input: {accountId: unknown; denied: unknown}): Promise<{ok: true; denied: Capability[]} | Fail> {
  if (!idOk(input.accountId)) return fail('not_found');
  const person = await personRow(db, input.accountId);
  if (!person || person.linkedTo) return fail('not_found');
  const denied = cleanDenied(person.kind, input.denied);
  if (!denied) return fail('bad_input');
  await db.prepare('UPDATE khotwa_bus_accounts SET denied = ? WHERE account_id = ? OR linked_to = ?').bind(denied.join(','), person.id, person.id).run();
  return {ok: true, denied};
}

// ---- the owner's list, the administrator's list ------------------------------------------------------------------------------------------

export type CompanyPerson = {
  id: string; name: string; kind: BusKind; active: boolean; scope: string; homeSchoolId: string; homeSchoolName: string; denied: Capability[]; loginHint: string;
  schoolIds: string[];
};

/** The company's people for its owner: every owner, operations manager and driver with the schools they work in and the actions switched off. */
export async function companyPeople(db: D1Database, companyId: string): Promise<CompanyPerson[]> {
  const people = (await db.prepare(
    `SELECT b.account_id, b.kind, b.scope, b.denied, b.login_identifier, a.full_name, a.active, a.school_id, s.name AS school_name
       FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id JOIN khotwa_schools s ON s.id = a.school_id
      WHERE b.company_id = ? AND b.linked_to = '' ORDER BY CASE b.kind WHEN 'owner' THEN 0 WHEN 'operator' THEN 1 ELSE 2 END, a.full_name COLLATE NOCASE`,
  ).bind(companyId).all<{account_id: string; kind: string; scope: string; denied: string; login_identifier: string; full_name: string; active: number; school_id: string; school_name: string}>()).results;
  const links = (await db.prepare("SELECT linked_to, school_id FROM khotwa_bus_accounts WHERE company_id = ? AND linked_to <> ''").bind(companyId).all<{linked_to: string; school_id: string}>()).results;
  return people.filter((row) => isBusKind(row.kind)).map((row) => ({
    id: row.account_id, name: row.full_name, kind: row.kind as BusKind, active: row.active === 1, scope: row.scope, homeSchoolId: row.school_id, homeSchoolName: row.school_name, denied: deniedOf(row.denied),
    // The last four digits of a driver's number are all a list shows, as everywhere else.
    loginHint: row.login_identifier ? '\u2022\u2022\u2022\u2022\u2022\u2022' + row.login_identifier.slice(-4) : '',
    schoolIds: [row.school_id, ...links.filter((link) => link.linked_to === row.account_id).map((link) => link.school_id)],
  }));
}

export type CompanyOverview = CompanyInfo & {schools: CompanySchool[]; owner: {id: string; name: string; active: boolean; homeSchoolName: string} | null; operator: {id: string; name: string; active: boolean; homeSchoolName: string} | null; drivers: number; people: CompanyPerson[]};

/** Every company for the system administrator's list, with its schools, its owner and its operations manager. */
export async function companiesOverview(db: D1Database): Promise<CompanyOverview[]> {
  let rows: {id: string; name: string; active: number}[];
  try {
    rows = (await db.prepare('SELECT id, name, active FROM khotwa_bus_companies ORDER BY name COLLATE NOCASE, id').all<{id: string; name: string; active: number}>()).results;
  } catch (error) {
    if (noTable(error)) return [];
    throw error;
  }
  const out: CompanyOverview[] = [];
  for (const row of rows) {
    const people = await companyPeople(db, row.id);
    const pick = (kind: BusKind) => {
      const person = people.find((entry) => entry.kind === kind && entry.active) ?? people.find((entry) => entry.kind === kind);
      return person ? {id: person.id, name: person.name, active: person.active, homeSchoolName: person.homeSchoolName} : null;
    };
    out.push({id: row.id, name: row.name, active: row.active === 1, schools: await companySchools(db, row.id), owner: pick('owner'), operator: pick('operator'), drivers: people.filter((entry) => entry.kind === 'driver').length, people});
  }
  return out;
}

/** The schools no company has yet (the administrator picks from them), without the legacy `default` section. */
export async function freeSchools(db: D1Database): Promise<CompanySchool[]> {
  const rows = (await db.prepare("SELECT s.id, s.name, s.city, s.active FROM khotwa_schools s WHERE s.id <> 'default' AND NOT EXISTS (SELECT 1 FROM khotwa_bus_company_schools l WHERE l.school_id = s.id) ORDER BY s.name COLLATE NOCASE, s.id").all<{id: string; name: string; city: string | null; active: number}>()).results;
  return rows.map((row) => ({id: row.id, name: row.name, city: row.city ?? '', active: row.active === 1}));
}

/** Which accounts of this school are links of a company's people (not their own accounts): the lists mark them, and they are managed from the person's own account. */
export async function linkedIdsOf(db: D1Database, schoolId: string): Promise<Set<string>> {
  try {
    return new Set((await db.prepare("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND linked_to <> ''").bind(schoolId).all<{account_id: string}>()).results.map((row) => row.account_id));
  } catch (error) {
    if (noTable(error)) return new Set();
    throw error;
  }
}

export type Candidate = {id: string; name: string; kind: BusKind; schoolId: string; schoolName: string; active: boolean};

/** The owners, operations managers and drivers that belong to no company yet (the administrator joins them to one). */
export async function attachCandidates(db: D1Database): Promise<Candidate[]> {
  try {
    const rows = (await db.prepare(
      `SELECT b.account_id, b.kind, a.full_name, a.active, a.school_id, s.name AS school_name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id JOIN khotwa_schools s ON s.id = a.school_id
        WHERE b.company_id = '' AND b.linked_to = '' AND b.kind <> 'escort' ORDER BY s.name COLLATE NOCASE, b.kind, a.full_name COLLATE NOCASE LIMIT 500`,
    ).all<{account_id: string; kind: string; full_name: string; active: number; school_id: string; school_name: string}>()).results;
    return rows.filter((row) => isBusKind(row.kind)).map((row) => ({id: row.account_id, name: row.full_name, kind: row.kind as BusKind, schoolId: row.school_id, schoolName: row.school_name, active: row.active === 1}));
  } catch (error) {
    if (noTable(error)) return [];
    throw error;
  }
}

/** For the administrator's account list: which accounts are links, and which belong to a company. A database without the migration has none. */
export async function accountFlags(db: D1Database): Promise<Map<string, {linked: boolean; companyId: string}>> {
  try {
    const rows = (await db.prepare("SELECT account_id, linked_to, company_id FROM khotwa_bus_accounts WHERE linked_to <> '' OR company_id <> ''").all<{account_id: string; linked_to: string; company_id: string}>()).results;
    return new Map(rows.map((row) => [row.account_id, {linked: row.linked_to !== '', companyId: row.company_id}]));
  } catch (error) {
    if (noTable(error)) return new Map();
    throw error;
  }
}

/** Is there any paper kept for a link? Taking links away then has files to delete, so it needs the file storage (the routes check before they start). */
export async function linkPapersExist(db: D1Database): Promise<boolean> {
  try {
    return !!(await db.prepare("SELECT 1 AS yes FROM khotwa_bus_documents d JOIN khotwa_bus_accounts b ON b.account_id = d.subject_id WHERE b.linked_to <> '' LIMIT 1").first());
  } catch (error) {
    if (noTable(error)) return false;
    throw error;
  }
}

/** Is this account a link (not the person's own)? */
export async function isLink(db: D1Database, accountId: string): Promise<boolean> {
  try {
    return !!(await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts WHERE account_id = ? AND linked_to <> ''").bind(accountId).first());
  } catch (error) {
    if (noTable(error)) return false;
    throw error;
  }
}

/** The links of a person, to be deleted together with his own account (the statements for the caller's batch, and the keys of the papers' files). */
export async function linksToDrop(db: D1Database, personId: string): Promise<{statements: D1PreparedStatement[]; keys: string[]}> {
  try {
    return await dropLinks(db, await linksOf(db, personId));
  } catch (error) {
    if (noTable(error)) return {statements: [], keys: []};
    throw error;
  }
}

/**
 * What a school's deletion takes with it that is not in the school: the links the people homed there have in other schools (with their papers), and the school's place in its company.
 * The statements go in the caller's batch with the school's own deletion, the keys with its files.
 */
export async function schoolLeaving(db: D1Database, schoolId: string): Promise<{statements: D1PreparedStatement[]; keys: string[]}> {
  try {
    const homed = (await db.prepare("SELECT b.account_id FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE a.school_id = ? AND b.linked_to = ''").bind(schoolId).all<{account_id: string}>()).results;
    const statements: D1PreparedStatement[] = [db.prepare('DELETE FROM khotwa_bus_company_schools WHERE school_id = ?').bind(schoolId)];
    const keys: string[] = [];
    for (const person of homed) {
      const dropped = await dropLinks(db, (await linksOf(db, person.account_id)).filter((link) => link.schoolId !== schoolId));
      statements.push(...dropped.statements);
      keys.push(...dropped.keys);
    }
    return {statements, keys};
  } catch (error) {
    if (noTable(error)) return {statements: [], keys: []};
    throw error;
  }
}

// ---- switching school --------------------------------------------------------------------------------------------------------------------

export type SchoolChoice = {schoolId: string; schoolName: string; accountId: string; current: boolean};

/** The schools this person can switch to (his own account's school and every active link), for the school switcher. One school = nothing to switch. */
export async function schoolChoices(db: D1Database, accountId: string): Promise<SchoolChoice[]> {
  try {
    const root = await primaryOf(db, accountId);
    if (!root || !root.active) return [];
    const rows = (await db.prepare(
      `SELECT b.account_id, b.school_id, s.name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id JOIN khotwa_schools s ON s.id = b.school_id
        WHERE (b.account_id = ? OR b.linked_to = ?) AND a.active = 1 AND s.active = 1 ORDER BY s.name COLLATE NOCASE, s.id`,
    ).bind(root.id, root.id).all<{account_id: string; school_id: string; name: string}>()).results;
    if (rows.length < 2) return [];
    return rows.map((row) => ({schoolId: row.school_id, schoolName: row.name, accountId: row.account_id, current: row.account_id === accountId}));
  } catch (error) {
    if (noTable(error)) return [];
    throw error;
  }
}

/** The account to open when the person switches to another school: its id and address, and the version of his OWN account the session is tied to. null = not allowed. */
export async function switchTarget(db: D1Database, input: {fromAccountId: string; schoolId: unknown}): Promise<{accountId: string; email: string; version: number; schoolId: string} | null> {
  if (!schoolIdOk(input.schoolId)) return null;
  const choice = (await schoolChoices(db, input.fromAccountId)).find((entry) => entry.schoolId === input.schoolId);
  if (!choice) return null;
  const root = await primaryOf(db, input.fromAccountId);
  const target = await personRow(db, choice.accountId);
  if (!root || !target) return null;
  // A link works only while its company is on.
  if (target.linkedTo && !(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_companies WHERE id = ? AND active = 1').bind(target.companyId).first())) return null;
  return {accountId: target.id, email: target.email, version: root.version, schoolId: choice.schoolId};
}
