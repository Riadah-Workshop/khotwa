// The files a parent attaches to a note (a medical report), to the custody record (the deed) and to a complaint (a photo), the parent's side
// (lib/family-portal.ts, lib/family-files.ts, docs/FAMILY-PORTAL.md).
//
//   GET   ?id=<file>[&view=1]                          his own file (a photo may be shown inline with view=1)
//   POST  multipart: kind (note|custody|complaint), id (the note, the record or the complaint), file    attach one PDF or JPG of at most 2 MB (up to three to a subject)
//   POST  {op: 'remove', id}                           take one of his files off
//
// The type is read from the file's own first bytes (lib/evidence-files.ts), never from the name or the type the browser says. The file is stored in R2 under a
// key nobody can guess and is served back only to the parent who owns it and to the school's own staff and manager (/api/family/file, /api/manager/family/file).
// A new file makes a note or a custody record new to Student Affairs again (a verified record is waiting for the school's look once more).
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../../chatgpt-auth';
import {originRefusal} from '../../../../../lib/request-origin';
import {evidenceFileName, evidenceMime} from '../../../../../lib/evidence-files';
import {FAMILY_PORTAL_LIMITS, FAMILY_PORTAL_PROBLEMS, SUBJECT_TABLES, familyFileKey, familyFileProblem, isFileSubject} from '../../../../../lib/family-portal';
import type {FileRow, FileSubject} from '../../../../../lib/family-portal';
import {fileStoreOf, ownRows} from '../../../../../lib/family-files';
import {saudiNow} from '../../../../../lib/school-calendar';
import {privateFileResponse} from '../../../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PORTAL_PROBLEMS);

/** A new or removed file puts the subject in front of Student Affairs again. */
async function touch(kind: FileSubject, subjectId: string, stamp: string): Promise<void> {
  const db = env.DB!;
  if (kind === 'note') await db.prepare("UPDATE khotwa_parent_notes SET seen_at = '', seen_by_name = '', updated_at = ? WHERE id = ?").bind(stamp, subjectId).run();
  else if (kind === 'custody') await db.prepare("UPDATE khotwa_family_status SET review_status = 'submitted', review_note = '', reviewed_by_name = '', reviewed_at = '', seen_at = '', updated_at = ? WHERE id = ?").bind(stamp, subjectId).run();
  else await db.prepare("UPDATE khotwa_complaints SET staff_unread = 1, updated_at = ? WHERE id = ? AND status <> 'closed'").bind(stamp, subjectId).run();
}

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id') ?? '';
    if (!id || id.length > 80) return refuse('not_found', 404);
    const found = await env.DB!.prepare('SELECT * FROM khotwa_family_files WHERE id = ? AND parent_phone = ?').bind(id, access.parentPhone).first<FileRow>();
    const row = found ? (await ownRows(env.DB!, access.parentPhone, [found]))[0] : null;
    if (!row) return refuse('not_found', 404);
    const object = await fileStoreOf(env)?.get(row.file_key);
    if (!object) return refuse('not_found', 404);
    return privateFileResponse(object.body, row.file_name, row.file_mime, url.searchParams.get('view') === '1');
  } catch {
    return json({error: 'تعذر تنزيل المرفق'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const type = request.headers.get('content-type') ?? '';
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (type.includes('multipart/form-data') || type.includes('application/json') ? null : 'content_type');
  if (refusal) return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  const phone = access.parentPhone;
  const stamp = new Date().toISOString();
  const bucket = fileStoreOf(env);

  if (type.includes('application/json')) {
    try {
      const raw = await request.text();
      if (raw.length > 2000) return json({error: 'الطلب كبير'}, 413);
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body) || body.op !== 'remove' || typeof body.id !== 'string' || !body.id || body.id.length > 80) return json({error: 'طلب غير صحيح'}, 400);
      const found = await env.DB!.prepare('SELECT * FROM khotwa_family_files WHERE id = ? AND parent_phone = ?').bind(body.id, phone).first<FileRow>();
      const row = found ? (await ownRows(env.DB!, phone, [found]))[0] : null;
      if (!row || !isFileSubject(row.subject_kind)) return refuse('not_found', 404);
      await env.DB!.prepare('DELETE FROM khotwa_family_files WHERE id = ? AND parent_phone = ?').bind(row.id, phone).run();
      if (bucket) { try { await bucket.delete(row.file_key); } catch { /* an unreachable object, nothing else to do */ } }
      await touch(row.subject_kind, row.subject_id, stamp);
      return json({ok: true});
    } catch (error) {
      console.error('khotwa_family_file_remove_failed', error instanceof Error ? error.name : 'unknown');
      return json({error: 'تعذر حذف المرفق. حاول مرة أخرى.'}, 503);
    }
  }

  if (Number(request.headers.get('content-length') || 0) > FAMILY_PORTAL_LIMITS.fileBytes + 100_000) return refuse('file_big', 413);
  if (!bucket) return refuse('files_off', 503);
  let key = '';
  try {
    const form = await request.formData();
    const kind = form.get('kind');
    const id = form.get('id');
    const file = form.get('file');
    if (!isFileSubject(kind)) return refuse('subject');
    if (typeof id !== 'string' || !id || id.length > 80) return refuse('not_found', 404);
    if (!(file instanceof File) || !file.size) return refuse('no_file');
    if (file.size > FAMILY_PORTAL_LIMITS.fileBytes) return refuse('file_big', 413);
    // The subject has to be his own, for a child who is still his (and a complaint must not be closed).
    const table = SUBJECT_TABLES[kind];
    const subject = await env.DB!.prepare(`SELECT id, school_id, student_id${kind === 'complaint' ? ', status' : ''} FROM ${table} WHERE id = ? AND parent_phone = ?`).bind(id, phone).first<{id: string; school_id: string; student_id: string; status?: string}>();
    const own = subject ? (await ownRows(env.DB!, phone, [subject]))[0] : null;
    if (!own) return refuse('not_found', 404);
    if (kind === 'complaint' && own.status === 'closed') return refuse('finished', 409);
    const dayStart = new Date(`${saudiNow(new Date()).day}T00:00:00+03:00`).toISOString();
    const today = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_family_files WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
    if (today >= FAMILY_PORTAL_LIMITS.filesPerParentPerDay) return refuse('limit', 429);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = evidenceMime(bytes);
    const problem = familyFileProblem(mime, bytes.length);
    if (problem) return refuse(problem, problem === 'file_big' ? 413 : 400);
    key = familyFileKey(own.school_id, kind, own.id, crypto.randomUUID());
    await bucket.put(key, bytes, {httpMetadata: {contentType: mime}});
    // The row is added only while the subject still has room (two uploads at once cannot both take the last place).
    const done = await env.DB!.prepare(
      `INSERT INTO khotwa_family_files(id, school_id, student_id, parent_phone, subject_kind, subject_id, file_key, file_name, file_mime, file_size, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM khotwa_family_files WHERE subject_kind = ? AND subject_id = ?) < ?`,
    ).bind(crypto.randomUUID(), own.school_id, own.student_id, phone, kind, own.id, key, evidenceFileName(file.name), mime, bytes.length, stamp, kind, own.id, FAMILY_PORTAL_LIMITS.filesPerSubject).run();
    if (!done.meta.changes) {
      await bucket.delete(key);
      key = '';
      return refuse('files_full', 409);
    }
    key = '';
    await touch(kind, own.id, stamp);
    return json({ok: true});
  } catch (error) {
    if (key) { try { await bucket.delete(key); } catch { /* nothing else to do */ } }
    console.error('khotwa_family_file_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر رفع المرفق. حاول مرة أخرى.'}, 503);
  }
}
