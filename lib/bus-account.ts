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
