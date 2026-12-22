// School buses: the people (docs/SCHOOL-BUS.md). An operator, a driver or an escort is an ordinary school account (khotwa_accounts, role 'deputy' in that
// table) marked as bus staff by a row in khotwa_bus_accounts, exactly as an absence officer is marked. The invitation e-mail is the same one every school
// account gets (lib/deputy-invites.ts); the person sets the password from the link and signs in at the usual page.
//
// Who may create whom: Student Affairs and the system administrator create any kind (the operator first); the operator creates drivers and escorts.
import {issueDeputyInvite} from './deputy-invites.ts';
import type {InviteEnv} from './deputy-invites.ts';
import {BUS_LIMITS, KIND_POSITION, cleanLabel, isBusKind, runsTrips} from './bus-rules.ts';
import type {BusKind, BusProblem} from './bus-rules.ts';

type Fail = {ok: false; problem: BusProblem};
const fail = (problem: BusProblem): Fail => ({ok: false, problem});
const EMAIL = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,150}\.[^\s@<>"',;]{2,20}$/;
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

export type StaffEnv = InviteEnv & {KHOTWA_ADMIN_EMAIL?: string};
export type Invitation = {status: string; errorCode: string | null};

/** Make a bus account and send the invitation. `maker` limits what the maker may create. */
export async function createBusAccount(db: D1Database, env: StaffEnv, input: {schoolId: string; kind: unknown; fullName: unknown; email: unknown; maker: 'operator' | 'school'; makerName: string}): Promise<{ok: true; id: string; invitation: Invitation} | Fail> {
  if (!isBusKind(input.kind)) return fail('bad_input');
  const kind: BusKind = input.kind;
  if (input.maker === 'operator' && !runsTrips(kind)) return fail('not_allowed');
  const name = cleanLabel(input.fullName, BUS_LIMITS.person.min, BUS_LIMITS.person.max);
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!name) return fail('name');
  if (!EMAIL.test(email) || email.length > 200) return fail('bad_input');
  if (email === (env.KHOTWA_ADMIN_EMAIL ?? '').trim().toLowerCase()) return fail('duplicate');
  const school = await db.prepare('SELECT id, name FROM khotwa_schools WHERE id = ? AND active = 1').bind(input.schoolId).first<{id: string; name: string}>();
  if (!school || school.id === 'default') return fail('not_found');
  const counts = await db.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN b.kind = 'operator' AND a.active = 1 THEN 1 ELSE 0 END), 0) AS operators
       FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ?`,
  ).bind(input.schoolId).first<{total: number; operators: number}>();
  if ((counts?.total ?? 0) >= BUS_LIMITS.staffPerSchool) return fail('limit');
  // One operator for the school at a time (the transport company's office); a second is made only after the first is switched off.
  if (kind === 'operator' && (counts?.operators ?? 0) >= 1) return fail('limit');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  try {
    await db.batch([
      db.prepare("INSERT INTO khotwa_accounts(id, school_id, email, full_name, role, password_hash, active, session_version, created_at, invitation_status) VALUES(?, ?, ?, ?, 'deputy', '!pending-invitation!', 1, 1, ?, 'queued')").bind(id, input.schoolId, email, name, now),
      db.prepare('INSERT INTO khotwa_bus_accounts(account_id, school_id, kind, granted_by, granted_by_name, granted_at) VALUES(?, ?, ?, ?, ?, ?)').bind(id, input.schoolId, kind, input.maker, input.makerName.slice(0, 120), now),
    ]);
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return fail('duplicate');
    throw error;
  }
  const delivery = await issueDeputyInvite(db, env, {id, email, full_name: name, school_name: school.name}, undefined, 'bus_staff', KIND_POSITION[kind]);
  return {ok: true, id, invitation: {status: delivery.status, errorCode: delivery.errorCode ?? null}};
}

/** The bus staff account of this school, or null. `kinds` limits which kinds the caller may touch. */
async function staffOf(db: D1Database, schoolId: string, accountId: string, kinds: readonly BusKind[]): Promise<{id: string; email: string; fullName: string; kind: BusKind; schoolName: string; active: boolean} | null> {
  if (!idOk(accountId)) return null;
  const row = await db.prepare(
    `SELECT a.id, a.email, a.full_name, a.active, b.kind, s.name AS school_name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id JOIN khotwa_schools s ON s.id = a.school_id
      WHERE a.id = ? AND b.school_id = ? AND a.school_id = ?`,
  ).bind(accountId, schoolId, schoolId).first<{id: string; email: string; full_name: string; active: number; kind: string; school_name: string}>();
  if (!row || !isBusKind(row.kind) || !kinds.includes(row.kind)) return null;
  return {id: row.id, email: row.email, fullName: row.full_name, kind: row.kind, schoolName: row.school_name, active: row.active === 1};
}

export async function resendBusInvite(db: D1Database, env: StaffEnv, input: {schoolId: string; accountId: string; kinds: readonly BusKind[]}): Promise<{ok: true; invitation: Invitation} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff || !staff.active) return fail('not_found');
  const delivery = await issueDeputyInvite(db, env, {id: staff.id, email: staff.email, full_name: staff.fullName, school_name: staff.schoolName}, undefined, 'bus_staff', KIND_POSITION[staff.kind]);
  return {ok: true, invitation: {status: delivery.status, errorCode: delivery.errorCode ?? null}};
}

/** Switch an account on or off. Off: it cannot sign in at once (the session version moves) and it drops out of every bus's crew. Nothing it recorded is changed. */
export async function setBusStaffActive(db: D1Database, input: {schoolId: string; accountId: string; active: boolean; kinds: readonly BusKind[]}): Promise<{ok: true} | Fail> {
  const staff = await staffOf(db, input.schoolId, input.accountId, input.kinds);
  if (!staff) return fail('not_found');
  if (input.active && staff.kind === 'operator') {
    const other = await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ? AND b.kind = 'operator' AND a.active = 1 AND a.id <> ?").bind(input.schoolId, staff.id).first();
    if (other) return fail('limit');
  }
  await db.batch([
    db.prepare('UPDATE khotwa_accounts SET active = ?, session_version = session_version + 1 WHERE id = ? AND school_id = ?').bind(input.active ? 1 : 0, staff.id, input.schoolId),
    ...(input.active ? [] : [db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id = ? AND school_id = ?').bind(staff.id, input.schoolId)]),
  ]);
  return {ok: true};
}

/** A new name for an account (Student Affairs and the administrator; people change their own through «حسابي»). */
export async function renameBusStaff(db: D1Database, input: {schoolId: string; accountId: string; fullName: unknown}): Promise<{ok: true} | Fail> {
  const name = cleanLabel(input.fullName, BUS_LIMITS.person.min, BUS_LIMITS.person.max);
  if (!name) return fail('name');
  const staff = await staffOf(db, input.schoolId, input.accountId, ['operator', 'driver', 'escort']);
  if (!staff) return fail('not_found');
  await db.prepare('UPDATE khotwa_accounts SET full_name = ? WHERE id = ? AND school_id = ?').bind(name, staff.id, input.schoolId).run();
  return {ok: true};
}
