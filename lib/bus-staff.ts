// School buses: the people (docs/SCHOOL-BUS.md). An operator, a driver or an escort is an ordinary school account (khotwa_accounts, role 'deputy' in that
// table) marked as bus staff by a row in khotwa_bus_accounts, exactly as an absence officer is marked. The invitation e-mail is the same one every school
// account gets (lib/deputy-invites.ts); the person sets the password from the link and signs in at the usual page.
//
// A driver or an escort has no e-mail (drizzle/0056_bus_staff_id_login.sql): the account is made with the person's national ID or residence number and a
// password that the maker types (or that the system makes once and shows to the maker). The person signs in with that number (lib/standalone-auth.ts).
// The account's e-mail column holds a stand-in that is not an address («bus:<number>»), so nothing is ever sent to it, and the maker can set a new
// password (setBusStaffPassword) because there is no e-mail link to do it.
//
// Who may create whom: the system administrator makes the school's transport owner (one at a time) and any other kind; the owner makes the operations manager (the `operator`, one at a
// time), the drivers and the escorts; the operations manager makes drivers and escorts; Student Affairs makes every kind but the owner.
//
// In a school that belongs to a transport company (lib/bus-companies.ts) the owner and the operations manager are the COMPANY's: only the system administrator or the company's owner makes them
// (Student Affairs of one school cannot give a person the buses of the other schools), and they are linked to the company's schools at once. A driver made there belongs to the company too,
// and the owner may give him more of its schools. The accounts a person has in his other schools are links: they are managed from his own account, never from the school where they are.
import {hashPassword, temporaryPassword} from './account-security.ts';
import {issueDeputyInvite} from './deputy-invites.ts';
import {liftLoginLock, loginLockKey} from './login-lock.ts';
import {checkPassword, firstPasswordProblem} from './password-policy.ts';
import type {InviteEnv} from './deputy-invites.ts';
import {BUS_LIMITS, KIND_POSITION, busLoginEmail, busLoginIdentifier, cleanLabel, isBusKind, runsTrips} from './bus-rules.ts';
import type {BusKind, BusProblem} from './bus-rules.ts';
import {companyOfSchool, followPerson, linksToDrop, primaryOf, syncCompany} from './bus-companies.ts';
import {paperKeys} from './bus-documents.ts';

/** `detail` is a sentence for the person when the code alone is not enough (which rule a password broke). */
type Fail = {ok: false; problem: BusProblem; detail?: string};
const fail = (problem: BusProblem, detail?: string): Fail => (detail ? {ok: false, problem, detail} : {ok: false, problem});
const EMAIL = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,150}\.[^\s@<>"',;]{2,20}$/;
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

export type StaffEnv = InviteEnv & {KHOTWA_ADMIN_EMAIL?: string};
export type Invitation = {status: string; errorCode: string | null};

/**
 * A password for an account that has no e-mail link to set one: the one the maker typed, checked by the same rules as every password, or, when none was typed,
 * a random one that the caller shows once. A typed password is never returned.
 */
async function passwordFor(typed: unknown, name: string, login: string): Promise<{ok: true; password: string; generated: boolean} | Fail> {
  if (typeof typed === 'string' && typed !== '') {
    // The number the person signs in with is the one thing everybody who knows him knows.
    if (typed.includes(login.slice('iqama:'.length))) return fail('password', 'كلمة السر لا تحتوي على رقم الهوية أو الإقامة');
    const check = checkPassword(typed, {name});
    return check.ok ? {ok: true, password: typed, generated: false} : fail('password', firstPasswordProblem(check));
  }
  for (let tries = 0; tries < 8; tries++) {
    const made = temporaryPassword();
    if (checkPassword(made, {name}).ok) return {ok: true, password: made, generated: true};
  }
  return fail('busy');
}

export type CreatedBusAccount = {ok: true; id: string; invitation: Invitation; /** Only when the system made the password: shown once to the maker, never kept. */ generatedPassword?: string} | Fail;

/** Who makes the account: the operations manager, the owner, Student Affairs (`school`), or the system administrator (`admin`). */
export type Maker = 'operator' | 'owner' | 'school' | 'admin';

/** The kinds each maker may make: the owner only by the system administrator, the operations manager by the owner (or above), the crew by all. */
export const MAY_MAKE: Record<Maker, readonly BusKind[]> = {
  admin: ['owner', 'operator', 'driver', 'escort'],
  school: ['operator', 'driver', 'escort'],
  owner: ['operator', 'driver', 'escort'],
  operator: ['driver', 'escort'],
};
/** The kinds each maker may work on afterwards (a new invitation, a new password, switching on or off). */
export const MAY_MANAGE: Record<Maker, readonly BusKind[]> = MAY_MAKE;

/**
 * Make a bus account. A driver or an escort made with a sign-in number (`identifier`) has no e-mail and no invitation; every other account (the owner, the operations manager,
 * and the older way of making a driver) is made with an e-mail address and gets the invitation. `maker` limits what the maker may create.
 */
export async function createBusAccount(db: D1Database, env: StaffEnv, input: {schoolId: string; kind: unknown; fullName: unknown; email?: unknown; identifier?: unknown; password?: unknown; maker: Maker; makerName: string; makerAccountId?: string}): Promise<CreatedBusAccount> {
  if (!isBusKind(input.kind)) return fail('bad_input');
  const kind: BusKind = input.kind;
  if (!MAY_MAKE[input.maker].includes(kind)) return fail('not_allowed');
  // What the row says about who made it: the school (Student Affairs and the system administrator alike, as before), the owner or the operations manager.
  const grantedBy = input.maker === 'admin' ? 'school' : input.maker;
  const name = cleanLabel(input.fullName, BUS_LIMITS.person.min, BUS_LIMITS.person.max);
  if (!name) return fail('name');
  const byNumber = input.identifier !== undefined && input.identifier !== null && input.identifier !== '';
  const login = byNumber ? busLoginIdentifier(input.identifier) : null;
  if (byNumber && !runsTrips(kind)) return fail('bad_input');
  if (byNumber && !login) return fail('bad_id');
  const email = byNumber ? busLoginEmail(login!) : typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!byNumber) {
    if (!EMAIL.test(email) || email.length > 200) return fail('bad_input');
    if (email === (env.KHOTWA_ADMIN_EMAIL ?? '').trim().toLowerCase()) return fail('duplicate');
  }
  const school = await db.prepare('SELECT id, name FROM khotwa_schools WHERE id = ? AND active = 1').bind(input.schoolId).first<{id: string; name: string}>();
  if (!school || school.id === 'default') return fail('not_found');
  // A school of a transport company: its owner and operations manager are the company's, made only by the system administrator or the company's owner.
  const company = await companyOfSchool(db, input.schoolId);
  if (company && (kind === 'owner' || kind === 'operator')) {
    if (input.maker !== 'admin') {
      const maker = input.maker === 'owner' && input.makerAccountId ? await primaryOf(db, input.makerAccountId) : null;
      if (!maker || maker.companyId !== company.id) return fail('not_allowed');
    }
    // One active owner and one active operations manager for the whole company, in whichever of its schools they were made.
    if (await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.company_id = ? AND b.kind = ? AND b.linked_to = '' AND a.active = 1").bind(company.id, kind).first()) return fail('limit');
  }
  const counts = await db.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN b.kind = 'operator' AND a.active = 1 THEN 1 ELSE 0 END), 0) AS operators,
            COALESCE(SUM(CASE WHEN b.kind = 'owner' AND a.active = 1 THEN 1 ELSE 0 END), 0) AS owners
       FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ?`,
  ).bind(input.schoolId).first<{total: number; operators: number; owners: number}>();
  if ((counts?.total ?? 0) >= BUS_LIMITS.staffPerSchool) return fail('limit');
  // One owner and one operations manager for the school at a time; a second is made only after the first is switched off.
  if (kind === 'operator' && (counts?.operators ?? 0) >= 1) return fail('limit');
  if (kind === 'owner' && (counts?.owners ?? 0) >= 1) return fail('limit');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  if (byNumber) {
    // One number, one account, in any school: the sign-in finds the account by the number alone.
    if (await db.prepare('SELECT 1 AS yes FROM khotwa_bus_accounts WHERE login_identifier = ?').bind(login).first()) return fail('id_taken');
    const made = await passwordFor(input.password, name, login!);
    if (!made.ok) return made;
    const hash = await hashPassword(made.password);
    try {
      await db.batch([
        // Active from the start: there is no invitation to follow, the maker hands the number and the password over.
        db.prepare("INSERT INTO khotwa_accounts(id, school_id, email, full_name, role, password_hash, active, session_version, created_at, invitation_status, activated_at, password_set_at) VALUES(?, ?, ?, ?, 'deputy', ?, 1, 1, ?, 'legacy', ?, ?)").bind(id, input.schoolId, email, name, hash, now, now, now),
        db.prepare('INSERT INTO khotwa_bus_accounts(account_id, school_id, kind, granted_by, granted_by_name, granted_at, login_identifier) VALUES(?, ?, ?, ?, ?, ?, ?)').bind(id, input.schoolId, kind, grantedBy, input.makerName.slice(0, 120), now, login),
      ]);
    } catch (error) {
      if (error instanceof Error && /UNIQUE/i.test(error.message)) return fail('id_taken');
      throw error;
    }
    // A number that was locked for wrong passwords before the account existed starts clean.
    await liftLoginLock(db, [loginLockKey(login!.slice('iqama:'.length))]);
    await joinCompany(db, company?.id ?? '', id, kind, now);
    return {ok: true, id, invitation: {status: 'not_needed', errorCode: null}, ...(made.generated ? {generatedPassword: made.password} : {})};
  }
  try {
    await db.batch([
      db.prepare("INSERT INTO khotwa_accounts(id, school_id, email, full_name, role, password_hash, active, session_version, created_at, invitation_status) VALUES(?, ?, ?, ?, 'deputy', '!pending-invitation!', 1, 1, ?, 'queued')").bind(id, input.schoolId, email, name, now),
      db.prepare('INSERT INTO khotwa_bus_accounts(account_id, school_id, kind, granted_by, granted_by_name, granted_at) VALUES(?, ?, ?, ?, ?, ?)').bind(id, input.schoolId, kind, grantedBy, input.makerName.slice(0, 120), now),
    ]);
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return fail('duplicate');
    throw error;
  }
  await joinCompany(db, company?.id ?? '', id, kind, now);
  const delivery = await issueDeputyInvite(db, env, {id, email, full_name: name, school_name: school.name}, undefined, 'bus_staff', KIND_POSITION[kind]);
  return {ok: true, id, invitation: {status: delivery.status, errorCode: delivery.errorCode ?? null}};
}

/** A new owner, operations manager or driver of a company school joins the company; the owner and the operations manager are linked to its schools at once (a driver stays in his own until the owner gives him more). */
async function joinCompany(db: D1Database, companyId: string, accountId: string, kind: BusKind, nowIso: string): Promise<void> {
  if (!companyId || kind === 'escort') return;
  await db.prepare('UPDATE khotwa_bus_accounts SET company_id = ?, scope = ? WHERE account_id = ?').bind(companyId, kind === 'operator' ? 'all' : 'some', accountId).run();
  if (kind === 'owner' || kind === 'operator') await syncCompany(db, companyId, nowIso);
}

/** The bus staff account of this school, or null. `kinds` limits which kinds the caller may touch. */
async function staffOf(db: D1Database, schoolId: string, accountId: string, kinds: readonly BusKind[]): Promise<{id: string; email: string; fullName: string; kind: BusKind; schoolName: string; active: boolean; login: string; linked: boolean; companyId: string} | null> {
  if (!idOk(accountId)) return null;
  const row = await db.prepare(
    `SELECT a.id, a.email, a.full_name, a.active, b.kind, b.login_identifier, b.linked_to, b.company_id, s.name AS school_name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id JOIN khotwa_schools s ON s.id = a.school_id
      WHERE a.id = ? AND b.school_id = ? AND a.school_id = ?`,
  ).bind(accountId, schoolId, schoolId).first<{id: string; email: string; full_name: string; active: number; kind: string; login_identifier: string; linked_to: string; company_id: string; school_name: string}>();
  if (!row || !isBusKind(row.kind) || !kinds.includes(row.kind)) return null;
  return {id: row.id, email: row.email, fullName: row.full_name, kind: row.kind, schoolName: row.school_name, active: row.active === 1, login: row.login_identifier ?? '', linked: !!row.linked_to, companyId: row.company_id ?? ''};
}

export async function resendBusInvite(db: D1Database, env: StaffEnv, input: {schoolId: string; accountId: string; kinds: readonly BusKind[]}): Promise<{ok: true; invitation: Invitation} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff || !staff.active) return fail('not_found');
  // The account a company's person has in another school is not his own: his invitation comes from his own account.
  if (staff.linked) return fail('linked');
  // An account that signs in with a number has no e-mail to send to; its password is set again with setBusStaffPassword.
  if (staff.login) return fail('bad_input');
  const delivery = await issueDeputyInvite(db, env, {id: staff.id, email: staff.email, full_name: staff.fullName, school_name: staff.schoolName}, undefined, 'bus_staff', KIND_POSITION[staff.kind]);
  return {ok: true, invitation: {status: delivery.status, errorCode: delivery.errorCode ?? null}};
}

/** Switch an account on or off. Off: it cannot sign in at once (the session version moves) and it drops out of every bus's crew. Nothing it recorded is changed. */
export async function setBusStaffActive(db: D1Database, input: {schoolId: string; accountId: string; active: boolean; kinds: readonly BusKind[]}): Promise<{ok: true} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff) return fail('not_found');
  // A link follows the person's own account (switched on and off from there, lib/bus-companies.ts).
  if (staff.linked) return fail('linked');
  if (input.active && (staff.kind === 'operator' || staff.kind === 'owner')) {
    const other = await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ? AND b.kind = ? AND a.active = 1 AND a.id <> ?").bind(input.schoolId, staff.kind, staff.id).first();
    if (other) return fail('limit');
    // And one for the whole company, wherever he was made.
    if (staff.companyId && await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.company_id = ? AND b.kind = ? AND b.linked_to = '' AND a.active = 1 AND a.id <> ?").bind(staff.companyId, staff.kind, staff.id).first()) return fail('limit');
  }
  await db.batch([
    db.prepare('UPDATE khotwa_accounts SET active = ?, session_version = session_version + 1 WHERE id = ? AND school_id = ?').bind(input.active ? 1 : 0, staff.id, input.schoolId),
    ...(input.active ? [] : [db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ? AND school_id = ?').bind(staff.id, input.schoolId)]),
  ]);
  if (staff.companyId) await followPerson(db, staff.id);
  return {ok: true};
}

/**
 * A new password for an account that signs in with a number (the maker types it, or the system makes one and the caller shows it once). Every session of
 * the account ends at once, and the sign-in lock of the number is lifted, so the person can sign in with the new password straight away. An account that
 * signs in with an e-mail address is not touched here: it gets an invitation link (resendBusInvite).
 */
export async function setBusStaffPassword(db: D1Database, input: {schoolId: string; accountId: string; password: unknown; kinds: readonly BusKind[]}): Promise<{ok: true; generatedPassword?: string} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff) return fail('not_found');
  if (staff.linked) return fail('linked');
  if (!staff.login) return fail('not_found');
  const made = await passwordFor(input.password, staff.fullName, staff.login);
  if (!made.ok) return made;
  const hash = await hashPassword(made.password);
  const now = new Date().toISOString();
  await db.prepare('UPDATE khotwa_accounts SET password_hash = ?, password_set_at = ?, activated_at = COALESCE(activated_at, ?), session_version = session_version + 1 WHERE id = ? AND school_id = ?').bind(hash, now, now, staff.id, input.schoolId).run();
  await liftLoginLock(db, [loginLockKey(staff.login.slice('iqama:'.length))]);
  return {ok: true, ...(made.generated ? {generatedPassword: made.password} : {})};
}

/** A new name for an account (Student Affairs and the administrator; people change their own through «حسابي»). */
export async function renameBusStaff(db: D1Database, input: {schoolId: string; accountId: string; fullName: unknown; kinds?: readonly BusKind[]}): Promise<{ok: true} | Fail> {
  const name = cleanLabel(input.fullName, BUS_LIMITS.person.min, BUS_LIMITS.person.max);
  if (!name) return fail('name');
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds ?? ['owner', 'operator', 'driver', 'escort']);
  if (!staff) return fail('not_found');
  if (staff.linked) return fail('linked');
  await db.prepare('UPDATE khotwa_accounts SET full_name = ? WHERE id = ? AND school_id = ?').bind(name, staff.id, input.schoolId).run();
  if (staff.companyId) await followPerson(db, staff.id);
  return {ok: true};
}

/**
 * A new sign-in number (national ID or residence number) for a driver or an escort who signs in with one: a mistake in the number he was made with is put right here. The account keeps its
 * password; every session of it ends at once (the number is what the person is known by), the lock of the old and of the new number is lifted, and a number used by another account is refused.
 */
export async function setBusStaffLogin(db: D1Database, input: {schoolId: string; accountId: string; identifier: unknown; kinds: readonly BusKind[]}): Promise<{ok: true} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff) return fail('not_found');
  if (staff.linked) return fail('linked');
  // Only an account that signs in with a number has one to change (an owner or an operations manager signs in with his e-mail).
  if (!staff.login || !runsTrips(staff.kind)) return fail('bad_input');
  const login = busLoginIdentifier(input.identifier);
  if (!login) return fail('bad_id');
  if (login === staff.login) return {ok: true};
  if (await db.prepare('SELECT 1 AS yes FROM khotwa_bus_accounts WHERE login_identifier = ? AND account_id <> ?').bind(login, staff.id).first()) return fail('id_taken');
  try {
    await db.batch([
      db.prepare('UPDATE khotwa_bus_accounts SET login_identifier = ? WHERE account_id = ? AND school_id = ?').bind(login, staff.id, input.schoolId),
      db.prepare('UPDATE khotwa_accounts SET email = ?, session_version = session_version + 1 WHERE id = ? AND school_id = ?').bind(busLoginEmail(login), staff.id, input.schoolId),
    ]);
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return fail('id_taken');
    throw error;
  }
  await liftLoginLock(db, [loginLockKey(staff.login.slice('iqama:'.length)), loginLockKey(login.slice('iqama:'.length))]);
  // A driver in a transport company keeps one account for several schools: his links follow his own account (their session ends with it).
  if (staff.companyId) await followPerson(db, staff.id);
  return {ok: true};
}

/**
 * Delete a driver's or an escort's account: it leaves every bus's crew, its papers and their files go, and so do the accounts it has in a transport company's other schools. What he recorded
 * (trips, boardings, the log) stays as it was, as when the system administrator deletes an account. The caller passes the file storage; without it, an account that has papers is not deleted.
 */
export async function deleteBusStaff(db: D1Database, input: {schoolId: string; accountId: string; kinds: readonly BusKind[]; store?: {delete(key: string): Promise<void>}}): Promise<{ok: true} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff) return fail('not_found');
  if (staff.linked) return fail('linked');
  // Owners and operations managers are the school's own to switch off; deleting is for the crew.
  if (!runsTrips(staff.kind)) return fail('not_allowed');
  const links = await linksToDrop(db, staff.id);
  const keys = [...(await paperKeys(db, input.schoolId, staff.id)), ...links.keys];
  if (keys.length && !input.store) return fail('files_off');
  await db.batch([
    ...links.statements,
    db.prepare('DELETE FROM khotwa_bus_documents WHERE school_id = ? AND subject_id = ?').bind(input.schoolId, staff.id),
    db.prepare('DELETE FROM khotwa_deputy_invites WHERE account_id = ?').bind(staff.id),
    db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id = ?').bind(staff.id),
    db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ?').bind(staff.id),
    db.prepare('DELETE FROM khotwa_bus_accounts WHERE account_id = ?').bind(staff.id),
    db.prepare('DELETE FROM khotwa_accounts WHERE id = ? AND school_id = ?').bind(staff.id, input.schoolId),
  ]);
  for (const key of keys) {
    try { await input.store?.delete(key); } catch (error) { console.warn('khotwa_bus_staff_file_kept', error instanceof Error ? error.name : 'unknown'); }
  }
  if (staff.login) await liftLoginLock(db, [loginLockKey(staff.login.slice('iqama:'.length))]);
  return {ok: true};
}
