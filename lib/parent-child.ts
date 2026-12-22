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

/** Every child this parent's own grant names in this school, active, with his number on the record being the parent's (the school's link was shown by the caller). */
export async function parentChildren(schoolId: string, phone: string, limit = 20): Promise<ParentChild[]> {
  return runWithSchool({schoolId, role: 'parent', identity: phone}, async () => {
    const db = getTenantDb();
    const grant = await db.prepare('SELECT student_ids FROM parent_grants WHERE phone = ? AND enabled = 1').bind(phone).first<{student_ids: string}>();
    let ids: unknown = [];
    try { ids = JSON.parse(grant?.student_ids ?? '[]'); } catch { return []; }
    if (!Array.isArray(ids)) return [];
    const children: ParentChild[] = [];
    for (const id of ids.filter((value): value is string => typeof value === 'string').slice(0, limit)) {
      const child = await db.prepare('SELECT id, name, grade, classroom, phone, active FROM students WHERE id = ?').bind(id).first<ParentChild>();
      if (child?.active && parentPhone(child.phone) === phone) children.push(child);
    }
    return children;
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

/** Who the school's own list names as the one who recorded an answer that came through the app. */
export const APP_ANSWER_ACTOR = 'ولي الأمر (التطبيق)';

/**
 * A parent's answer to an activity offer, written to the school's own list (school_trip_students) as an answer received through the app, so the
 * paper form and the app end in the same place. False when the trip is no longer open for answers or the child is not on it.
 */
export async function writeTripAnswer(schoolId: string, phone: string, tripId: string, studentId: string, response: 'approved' | 'declined', notes: string, stamp: string): Promise<boolean> {
  return runWithSchool({schoolId, role: 'parent', identity: phone}, async () => {
    const done = await getTenantDb().prepare(
      `UPDATE school_trip_students SET response = ?, source = 'app', notes = ?, recorded_at = ?, actor = ?, revision = revision + 1
        WHERE trip_id = ? AND student_id = ? AND EXISTS (SELECT 1 FROM school_trips WHERE id = ? AND status = 'open' AND execution_status = 'planning')`,
    ).bind(response, notes, stamp, APP_ANSWER_ACTOR, tripId, studentId, tripId).run();
    return Boolean(done.meta.changes);
  });
}

/** A staff route, inside the school's session: take back every answer that came through the app for a trip (an offer that was cancelled). */
export async function clearTripAppAnswers(tripId: string, stamp: string, actor: string): Promise<void> {
  await getTenantDb().prepare(
    `UPDATE school_trip_students SET response = 'pending', source = '', notes = '', recorded_at = ?, actor = ?, revision = revision + 1
      WHERE trip_id = ? AND source = 'app' AND EXISTS (SELECT 1 FROM school_trips WHERE id = ? AND execution_status = 'planning')`,
  ).bind(stamp, actor, tripId, tripId).run();
}
