// Whether an account is an absence officer, kept on its own with no imports so the sign-in gateway can use it without loading anything else.
// The mapping table is khotwa_absence_officer_accounts (drizzle/0040_absence_officers.sql).

/**
 * Is this account an absence officer? A school whose database does not have the table yet (the migration is not applied) simply has no
 * officers; any other failure is thrown so a sign-in that cannot tell is refused instead of opening the wrong page.
 */
export async function isAbsenceOfficer(db: D1Database, accountId: string): Promise<boolean> {
  try {
    return !!(await db.prepare('SELECT 1 AS yes FROM khotwa_absence_officer_accounts WHERE account_id = ?').bind(accountId).first());
  } catch (error) {
    if (error instanceof Error && /no such table/i.test(error.message)) return false;
    throw error;
  }
}

/** The ids of every absence officer account. A database without the table has none. */
export async function absenceOfficerIds(db: D1Database): Promise<Set<string>> {
  try {
    return new Set((await db.prepare('SELECT account_id FROM khotwa_absence_officer_accounts').all<{account_id: string}>()).results.map((row) => row.account_id));
  } catch (error) {
    if (error instanceof Error && /no such table/i.test(error.message)) return new Set();
    throw error;
  }
}

/** How many active absence officers there are, optionally only in the given schools (the announcement reach counts Student Affairs without them). */
export async function activeAbsenceOfficerCount(db: D1Database, schools: readonly string[] = []): Promise<number> {
  try {
    const filter = schools.length ? ` AND a.school_id IN (${schools.map(() => '?').join(',')})` : '';
    return (await db.prepare(`SELECT COUNT(*) AS n FROM khotwa_absence_officer_accounts o JOIN khotwa_accounts a ON a.id = o.account_id WHERE a.active = 1${filter}`).bind(...schools).first<{n: number}>())?.n ?? 0;
  } catch (error) {
    if (error instanceof Error && /no such table/i.test(error.message)) return 0;
    throw error;
  }
}
