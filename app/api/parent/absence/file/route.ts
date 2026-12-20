// The attachment of an absence notice (a medical report, a ticket), the parent's side (lib/absence-notices.ts, docs/ABSENCE-NOTICES.md).
//
//   GET   ?id=<notice>[&view=1]   the parent's own attachment (a photo may be shown inline with view=1)
//   POST  multipart: id, file     attach one PDF or JPG of at most 2 MB (the request form sends its file with the request itself); a second file replaces the first
//
// The type is read from the file's own first bytes (lib/evidence-files.ts), never from the name or the type the browser says. The file is stored
// in R2 under a key nobody can guess and is served back only to the parent who owns the notice and to the school's own staff (/api/absence-notices).
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../../chatgpt-auth';
import {originRefusal} from '../../../../../lib/request-origin';
import {evidenceFileName, evidenceMime} from '../../../../../lib/evidence-files';
import {ABSENCE_LIMITS, ABSENCE_PROBLEMS, noticeAbilities, noticeFileKey, noticeFileProblem} from '../../../../../lib/absence-notices';
import type {NoticeRow} from '../../../../../lib/absence-notices';
import {saudiNow} from '../../../../../lib/school-calendar';
import {privateFileResponse} from '../../../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, ABSENCE_PROBLEMS);
type Store = {get(key: string): Promise<{body: ReadableStream} | null>; put(key: string, value: Uint8Array, options: {httpMetadata: {contentType: string}}): Promise<unknown>; delete(key: string): Promise<void>};
const store = (): Store | null => (env as unknown as {BUCKET?: Store}).BUCKET ?? null;

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id') ?? '';
    if (!id || id.length > 80) return refuse('not_found', 404);
    const row = await env.DB!.prepare("SELECT file_key, file_name, file_mime FROM khotwa_absence_notices WHERE id = ? AND parent_phone = ? AND file_key <> ''").bind(id, access.parentPhone).first<{file_key: string; file_name: string; file_mime: string}>();
    if (!row) return refuse('not_found', 404);
    const object = await store()?.get(row.file_key);
    if (!object) return refuse('not_found', 404);
    return privateFileResponse(object.body, row.file_name, row.file_mime, url.searchParams.get('view') === '1');
  } catch {
    return json({error: 'تعذر تنزيل المرفق'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('multipart/form-data') ? null : 'content_type');
  if (refusal) return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  if (Number(request.headers.get('content-length') || 0) > ABSENCE_LIMITS.fileBytes + 100_000) return refuse('file_big', 413);
  const bucket = store();
  if (!bucket) return refuse('files_off', 503);
  let key = '';
  try {
    const form = await request.formData();
    const id = form.get('id');
    const file = form.get('file');
    if (typeof id !== 'string' || !id || id.length > 80) return refuse('not_found', 404);
    if (!(file instanceof File) || !file.size) return refuse('no_file');
    if (file.size > ABSENCE_LIMITS.fileBytes) return refuse('file_big', 413);
    const row = await env.DB!.prepare('SELECT * FROM khotwa_absence_notices WHERE id = ? AND parent_phone = ?').bind(id, access.parentPhone).first<NoticeRow>();
    if (!row) return refuse('not_found', 404);
    if (!noticeAbilities(row, saudiNow(new Date()).day).attach) return refuse('finished', 409);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = evidenceMime(bytes);
    const problem = noticeFileProblem(mime, bytes.length);
    if (problem) return refuse(problem, problem === 'file_big' ? 413 : 400);
    key = noticeFileKey(row.school_id, row.id, crypto.randomUUID());
    await bucket.put(key, bytes, {httpMetadata: {contentType: mime}});
    // The row changes only if it still has the attachment it had a moment ago (two uploads at once cannot both win).
    const done = await env.DB!.prepare("UPDATE khotwa_absence_notices SET file_key = ?, file_name = ?, file_mime = ?, file_size = ?, seen_at = '', seen_by_name = '', updated_at = ? WHERE id = ? AND parent_phone = ? AND status = 'active' AND file_key = ?")
      .bind(key, evidenceFileName(file.name), mime, file.size, new Date().toISOString(), row.id, access.parentPhone, row.file_key).run();
    if (!done.meta.changes) {
      await bucket.delete(key);
      key = '';
      return refuse('finished', 409);
    }
    const old = row.file_key;
    key = '';
    if (old) { try { await bucket.delete(old); } catch { /* an unreachable old file, nothing else */ } }
    return json({ok: true});
  } catch (error) {
    if (key) { try { await bucket.delete(key); } catch { /* nothing else to do */ } }
    console.error('khotwa_absence_file_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر رفع المرفق. حاول مرة أخرى.'}, 503);
  }
}
