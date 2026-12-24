// The database and file-store side of what a parent attaches to a note, to the custody record and to a complaint (lib/family-portal.ts holds the rules,
// drizzle/0059_family_portal.sql the tables). The routes pass the database and the store in, so nothing here reads the environment.
import {parentChild} from './parent-child';
import {parentLinkedSchools} from './parent-identities';
import type {FileRow, FileSubject} from './family-portal';

export type FileStore = {
  get(key: string): Promise<{body: ReadableStream} | null>;
  put(key: string, value: Uint8Array, options: {httpMetadata: {contentType: string}}): Promise<unknown>;
  delete(key: string): Promise<void>;
};
/** The R2 bucket of the platform, or null when it is not bound (files are then off, everything else keeps working). */
export const fileStoreOf = (env: unknown): FileStore | null => (env as {BUCKET?: FileStore}).BUCKET ?? null;

/**
 * The rows that are still this parent's: the school is still linked to him and the child is still on his grant with his number on the record. A child
 * whose number changed hands takes his rows off the parent's lists (they stay for the school).
 */
export async function ownRows<Row extends {school_id: string; student_id: string}>(db: D1Database, phone: string, rows: readonly Row[]): Promise<Row[]> {
  const linked = new Set((await parentLinkedSchools(db, phone)).map((school) => school.id));
  const checked = new Map<string, boolean>();
  const kept: Row[] = [];
  for (const row of rows) {
    if (!linked.has(row.school_id)) continue;
    const key = `${row.school_id}:${row.student_id}`;
    if (!checked.has(key)) checked.set(key, Boolean(await parentChild(row.school_id, phone, row.student_id)));
    if (checked.get(key)) kept.push(row);
  }
  return kept;
}

/** The files of one subject (a note, the custody record or a complaint), oldest first. */
export async function filesOfSubject(db: D1Database, schoolId: string, kind: FileSubject, subjectId: string): Promise<FileRow[]> {
  return (await db.prepare('SELECT * FROM khotwa_family_files WHERE school_id = ? AND subject_kind = ? AND subject_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 20').bind(schoolId, kind, subjectId).all<FileRow>()).results;
}

/** Every file kept for one student of a school (the notes', the custody record's and the complaints'), oldest first. */
export async function filesOfStudent(db: D1Database, schoolId: string, studentId: string): Promise<FileRow[]> {
  return (await db.prepare('SELECT * FROM khotwa_family_files WHERE school_id = ? AND student_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 100').bind(schoolId, studentId).all<FileRow>()).results;
}

/** Deletes every file of a subject (the rows first, then the stored objects; an object that cannot be reached is left for the school's own clean-up). */
export async function dropSubjectFiles(db: D1Database, store: FileStore | null, kind: FileSubject, subjectId: string): Promise<void> {
  const rows = (await db.prepare('SELECT file_key FROM khotwa_family_files WHERE subject_kind = ? AND subject_id = ?').bind(kind, subjectId).all<{file_key: string}>()).results;
  await db.prepare('DELETE FROM khotwa_family_files WHERE subject_kind = ? AND subject_id = ?').bind(kind, subjectId).run();
  if (!store) return;
  for (const row of rows) { try { await store.delete(row.file_key); } catch { /* an unreachable object, nothing else to do */ } }
}
