// Whether an account is bus staff (an owner, an operations manager, a driver or an escort), kept on its own so the sign-in gateway can use it without loading anything
// else. The mapping table is khotwa_bus_accounts (drizzle/0053_school_bus.sql); like khotwa_absence_officer_accounts it only marks an ordinary
// school account (khotwa_accounts) as another kind of person.
import type {BusKind} from './bus-rules.ts';

const isKind = (value: unknown): value is BusKind => value === 'owner' || value === 'operator' || value === 'driver' || value === 'escort';
const noTable = (error: unknown): boolean => error instanceof Error && /no such table/i.test(error.message);

/**
 * Which kind of bus staff this account is, or null when it is not. A database without the table (the migration is not applied) simply has no bus
 * staff; any other failure is thrown, so a sign-in that cannot tell is refused instead of opening the wrong page.
 */
export async function busKindOf(db: D1Database, accountId: string): Promise<BusKind | null> {
  try {
    const row = await db.prepare('SELECT kind FROM khotwa_bus_accounts WHERE account_id = ?').bind(accountId).first<{kind: string}>();
    return row && isKind(row.kind) ? row.kind : null;
  } catch (error) {
    if (noTable(error)) return null;
    throw error;
  }
}

/**
 * The kind of bus staff this account is and the actions the owner switched off for it (lib/bus-companies.ts), in one read; null when it is not bus staff. Like busKindOf, a database
 * without the table has none, and one without the `denied` column (the company migration not applied yet) has nothing switched off.
 */
export async function busStaffOf(db: D1Database, accountId: string): Promise<{kind: BusKind; denied: string} | null> {
  try {
    const row = await db.prepare('SELECT kind, denied FROM khotwa_bus_accounts WHERE account_id = ?').bind(accountId).first<{kind: string; denied: string}>();
    return row && isKind(row.kind) ? {kind: row.kind, denied: row.denied ?? ''} : null;
  } catch (error) {
    if (error instanceof Error && /no such column/i.test(error.message)) {
      const kind = await busKindOf(db, accountId);
      return kind ? {kind, denied: ''} : null;
    }
    if (noTable(error)) return null;
    throw error;
  }
}

export async function isBusStaff(db: D1Database, accountId: string): Promise<boolean> {
  return (await busKindOf(db, accountId)) !== null;
}

/** The ids of every bus staff account. A database without the table has none. */
export async function busStaffIds(db: D1Database): Promise<Set<string>> {
  try {
    return new Set((await db.prepare('SELECT account_id FROM khotwa_bus_accounts').all<{account_id: string}>()).results.map((row) => row.account_id));
  } catch (error) {
    if (noTable(error)) return new Set();
    throw error;
  }
}

/** How many active bus staff accounts there are, optionally only in the given schools (the announcement reach counts Student Affairs without them). */
export async function activeBusStaffCount(db: D1Database, schools: readonly string[] = []): Promise<number> {
  try {
    const filter = schools.length ? ` AND a.school_id IN (${schools.map(() => '?').join(',')})` : '';
    return (await db.prepare(`SELECT COUNT(*) AS n FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE a.active = 1${filter}`).bind(...schools).first<{n: number}>())?.n ?? 0;
  } catch (error) {
    if (noTable(error)) return 0;
    throw error;
  }
}

/**
 * Is this signed session of a link still good? A link has no version or password of its own: it is good while the person's own account is on and its version is the one the session
 * carries, so a new password, switching the person off or «sign out everywhere» ends every school's session at once. null = not a link.
 */
export async function linkState(db: D1Database, accountId: string): Promise<{version: number; ok: boolean} | null> {
  try {
    const row = await db.prepare(
      `SELECT r.session_version AS version, r.active AS root_active, c.active AS company_active
         FROM khotwa_bus_accounts b JOIN khotwa_accounts r ON r.id = b.linked_to LEFT JOIN khotwa_bus_companies c ON c.id = b.company_id
        WHERE b.account_id = ? AND b.linked_to <> ''`,
    ).bind(accountId).first<{version: number; root_active: number; company_active: number | null}>();
    if (row) return {version: row.version, ok: row.root_active === 1 && row.company_active === 1};
    // A link whose own account is gone is not good, whatever the session says.
    const orphan = await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts WHERE account_id = ? AND linked_to <> ''").bind(accountId).first();
    return orphan ? {version: -1, ok: false} : null;
  } catch (error) {
    if (noTable(error) || (error instanceof Error && /no such column/i.test(error.message))) return null;
    throw error;
  }
}

/** The person's own account when this one is a link a transport company's person has in another school (lib/bus-companies.ts); '' for any other account, or before the migration. */
export async function linkedPrimaryId(db: D1Database, accountId: string): Promise<string> {
  try {
    return (await db.prepare("SELECT linked_to FROM khotwa_bus_accounts WHERE account_id = ? AND linked_to <> ''").bind(accountId).first<{linked_to: string}>())?.linked_to ?? '';
  } catch (error) {
    if (noTable(error) || (error instanceof Error && /no such column/i.test(error.message))) return '';
    throw error;
  }
}
