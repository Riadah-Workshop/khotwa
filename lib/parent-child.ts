// Two checks the parent routes share, and one the staff routes do: the school's own tables are read through runWithSchool / getTenantDb, so a
// parent can only ever reach a child the platform links to him, and a staff route only the signed-in school's students.
import {runWithSchool, getTenantDb} from './school-tenancy';
import {parentPhone} from './parent-view';

export type ParentChild = {id: string; name: string; grade: string; classroom: string; phone: string; active: number};

/**
 * The child, when this parent may act for him in this school: the parent's own grant in that school names the child, the child is active and the
 * number on the child's record is the parent's. The caller has already checked that the parent is linked to the school (parentLinkedSchools).
 */
export async function parentChild(schoolId: string, phone: string, studentId: string): Promise<ParentChild | null> {
  return runWithSchool({schoolId, role: 'parent', identity: phone}, async () => {
    const db = getTenantDb();
    const grant = await db.prepare('SELECT student_ids FROM parent_grants WHERE phone = ? AND enabled = 1').bind(phone).first<{student_ids: string}>();
    let ids: unknown = [];
    try { ids = JSON.parse(grant?.student_ids ?? '[]'); } catch { return null; }
    if (!Array.isArray(ids) || !ids.includes(studentId)) return null;
    const child = await db.prepare('SELECT id, name, grade, classroom, phone, active FROM students WHERE id = ?').bind(studentId).first<ParentChild>();
    if (!child?.active || parentPhone(child.phone) !== phone) return null;
    return child;
  });
}

/** Of these student ids, the ones that are still active students of the signed-in school (a staff route, inside the school's session). */
export async function activeStudentIds(ids: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const db = getTenantDb();
  for (let index = 0; index < ids.length; index += 50) {
    const part = ids.slice(index, index + 50);
    const rows = (await db.prepare(`SELECT id FROM students WHERE active = 1 AND id IN (${part.map(() => '?').join(',')})`).bind(...part).all<{id: string}>()).results;
    for (const row of rows) found.add(row.id);
  }
  return found;
}
