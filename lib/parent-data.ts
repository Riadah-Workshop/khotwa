// The platform tables that keep what a parent sends the school about a child (absence notices, and the tables of the features that follow), keyed by
// school_id and student_id. They go with the student when he is deleted and with the school when it is deleted, and so do their attachments in R2.
// The names are constants of this file, never request data, so they can sit in the SQL text.
export const PARENT_DATA_TABLES = ['khotwa_absence_notices', 'khotwa_activity_answers', 'khotwa_emergency_contacts', 'khotwa_parent_notes', 'khotwa_complaints', 'khotwa_complaint_messages', 'khotwa_family_status', 'khotwa_family_files', 'khotwa_ideas'] as const;

/** Tables keyed by school only (no student): the offers the school sent. They go with the school; a deleted student takes only his answers. */
export const PARENT_SCHOOL_TABLES = ['khotwa_activity_offers'] as const;

/** Tables that hold an attachment in R2: the table and the column with the storage key. */
export const PARENT_FILE_COLUMNS: readonly (readonly [string, string])[] = [['khotwa_absence_notices', 'file_key'], ['khotwa_family_files', 'file_key']];

/** The statements that delete every row of a school. */
export function deleteSchoolStatements(db: D1Database, schoolId: string): D1PreparedStatement[] {
  return [...PARENT_DATA_TABLES, ...PARENT_SCHOOL_TABLES].map((table) => db.prepare(`DELETE FROM ${table} WHERE school_id = ?`).bind(schoolId));
}

/** The statements that delete every row about these students (`idsJson` is a JSON array of student ids). */
export function deleteStudentStatements(db: D1Database, schoolId: string, idsJson: string): D1PreparedStatement[] {
  return PARENT_DATA_TABLES.map((table) => db.prepare(`DELETE FROM ${table} WHERE school_id = ? AND student_id IN (SELECT value FROM json_each(?))`).bind(schoolId, idsJson));
}

/** The storage keys of the attachments of a school (all of them) or of some students. A table that does not exist yet (before its migration) has none. */
export async function parentFileKeys(db: D1Database, schoolId: string, idsJson?: string): Promise<string[]> {
  const keys: string[] = [];
  for (const [table, column] of PARENT_FILE_COLUMNS) {
    try {
      const rows = idsJson === undefined
        ? await db.prepare(`SELECT ${column} AS key FROM ${table} WHERE school_id = ? AND ${column} <> ''`).bind(schoolId).all<{key: string}>()
        : await db.prepare(`SELECT ${column} AS key FROM ${table} WHERE school_id = ? AND ${column} <> '' AND student_id IN (SELECT value FROM json_each(?))`).bind(schoolId, idsJson).all<{key: string}>();
      keys.push(...rows.results.map((row) => row.key));
    } catch { /* the table is not there yet */ }
  }
  return keys;
}
