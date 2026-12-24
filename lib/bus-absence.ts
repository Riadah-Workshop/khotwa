// School buses: which children have an absence excuse from their parent for a day (khotwa_absence_notices, docs/ABSENCE-NOTICES.md). Only the fact is read, never the kind or the note.
// Kept on its own because both the trip (lib/bus-trips.ts) and the day's plan (lib/bus-plan.ts) need it.

/** The children among these (of the school) who have an absence excuse that covers this day. */
export async function excusedOn(db: D1Database, schoolId: string, day: string, studentIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; from < studentIds.length; from += 50) {
    const chunk = studentIds.slice(from, from + 50);
    const rows = (await db.prepare(
      `SELECT DISTINCT student_id FROM khotwa_absence_notices WHERE school_id = ? AND status = 'active' AND from_day <= ? AND to_day >= ? AND student_id IN (${chunk.map(() => '?').join(',')})`,
    ).bind(schoolId, day, day, ...chunk).all<{student_id: string}>()).results;
    for (const row of rows) out.add(row.student_id);
  }
  return out;
}
