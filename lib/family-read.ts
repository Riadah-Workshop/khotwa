// What the school side reads of what parents added about the family (lib/family-portal.ts, lib/family-info.ts), shared by Student Affairs' route
// (/api/family) and the school manager's read-only route (/api/manager/family) so both are shown exactly the same things. Only this school's rows are read
// (school_id comes from the signed session), and a student who is no longer active drops out of the lists. The parent's own account phone is in none of it.
import {activeStudentIds} from './parent-child';
import {FAMILY_LIMITS, staffNoteView} from './family-info';
import type {NoteRow} from './family-info';
import {FAMILY_PORTAL_LIMITS, fileView, staffIdeaView, staffStatusView} from './family-portal';
import type {FileRow, IdeaRow, StatusRow} from './family-portal';

export const groupFiles = (files: readonly FileRow[]) => {
  const byKey = new Map<string, ReturnType<typeof fileView>[]>();
  for (const file of files) byKey.set(`${file.subject_kind}:${file.subject_id}`, [...(byKey.get(`${file.subject_kind}:${file.subject_id}`) ?? []), fileView(file)]);
  return (kind: string, id: string) => byKey.get(`${kind}:${id}`) ?? [];
};
const activeOnly = async <Row extends {student_id: string}>(rows: readonly Row[]): Promise<Row[]> => {
  const active = await activeStudentIds([...new Set(rows.map((row) => row.student_id))]);
  return rows.filter((row) => active.has(row.student_id));
};

/** The custody records of the school, those waiting for a look first, each with its files. */
export async function readCustody(db: D1Database, schoolId: string) {
  const rows = await activeOnly((await db.prepare(
    `SELECT * FROM khotwa_family_status WHERE school_id = ? ORDER BY CASE review_status WHEN 'submitted' THEN 0 WHEN 'needs_changes' THEN 1 ELSE 2 END, updated_at DESC LIMIT ?`,
  ).bind(schoolId, FAMILY_PORTAL_LIMITS.list).all<StatusRow>()).results);
  const files = groupFiles((await db.prepare("SELECT * FROM khotwa_family_files WHERE school_id = ? AND subject_kind = 'custody' ORDER BY created_at ASC, rowid ASC LIMIT 1000").bind(schoolId).all<FileRow>()).results);
  const records = rows.map((row) => ({...staffStatusView(row), files: files('custody', row.id)}));
  return {counts: {total: records.length, waiting: records.filter((r) => r.review === 'submitted').length, needsChanges: records.filter((r) => r.review === 'needs_changes').length, verified: records.filter((r) => r.review === 'verified').length}, records};
}

/** The ideas of the school, those nobody has opened first. */
export async function readIdeas(db: D1Database, schoolId: string) {
  const rows = await activeOnly((await db.prepare('SELECT * FROM khotwa_ideas WHERE school_id = ? ORDER BY staff_unread DESC, created_at DESC LIMIT ?').bind(schoolId, FAMILY_PORTAL_LIMITS.list).all<IdeaRow>()).results);
  const ideas = rows.map(staffIdeaView);
  return {counts: {total: ideas.length, unread: ideas.filter((idea) => idea.unread).length, open: ideas.filter((idea) => idea.status === 'new' || idea.status === 'review').length}, ideas};
}

/** The parents' notes of the school (health, allergy, diet and the rest), new ones first, each with its files. */
export async function readNotes(db: D1Database, schoolId: string) {
  const rows = await activeOnly((await db.prepare("SELECT * FROM khotwa_parent_notes WHERE school_id = ? ORDER BY seen_at = '' DESC, updated_at DESC LIMIT ?").bind(schoolId, FAMILY_LIMITS.list).all<NoteRow>()).results);
  const files = groupFiles((await db.prepare("SELECT * FROM khotwa_family_files WHERE school_id = ? AND subject_kind = 'note' ORDER BY created_at ASC, rowid ASC LIMIT 1000").bind(schoolId).all<FileRow>()).results);
  const notes = rows.map((row) => ({...staffNoteView(row), files: files('note', row.id)}));
  return {counts: {total: notes.length, unseen: notes.filter((note) => !note.seen).length}, notes};
}

/** What the school needs to look at, as numbers (the badges). */
export async function readCounts(db: D1Database, schoolId: string) {
  const custody = await db.prepare("SELECT COUNT(*) AS n FROM khotwa_family_status WHERE school_id = ? AND review_status = 'submitted'").bind(schoolId).first<{n: number}>();
  const ideas = await db.prepare('SELECT COUNT(*) AS n FROM khotwa_ideas WHERE school_id = ? AND staff_unread = 1').bind(schoolId).first<{n: number}>();
  return {custody: custody?.n ?? 0, ideas: ideas?.n ?? 0};
}

/** One student's custody record, ideas and every file kept for him (notes', record's and complaints'). */
export async function readStudent(db: D1Database, schoolId: string, studentId: string) {
  const status = await db.prepare('SELECT * FROM khotwa_family_status WHERE school_id = ? AND student_id = ?').bind(schoolId, studentId).first<StatusRow>();
  const ideas = (await db.prepare('SELECT * FROM khotwa_ideas WHERE school_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 20').bind(schoolId, studentId).all<IdeaRow>()).results;
  const files = (await db.prepare('SELECT * FROM khotwa_family_files WHERE school_id = ? AND student_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 100').bind(schoolId, studentId).all<FileRow>()).results;
  return {status: status ? staffStatusView(status) : null, ideas: ideas.map(staffIdeaView), files: files.map(fileView)};
}

/** The files on a school's notes (or on one student's), to put beside the notes Student Affairs already reads: the files of a note, by the note's id. */
export async function readNoteFiles(db: D1Database, schoolId: string, studentId?: string) {
  const rows = studentId === undefined
    ? (await db.prepare("SELECT * FROM khotwa_family_files WHERE school_id = ? AND subject_kind = 'note' ORDER BY created_at ASC, rowid ASC LIMIT 1000").bind(schoolId).all<FileRow>()).results
    : (await db.prepare("SELECT * FROM khotwa_family_files WHERE school_id = ? AND student_id = ? AND subject_kind = 'note' ORDER BY created_at ASC, rowid ASC LIMIT 100").bind(schoolId, studentId).all<FileRow>()).results;
  const files = groupFiles(rows);
  return (noteId: string) => files('note', noteId);
}
