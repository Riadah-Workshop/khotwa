// «مستنداتي الرقمية»: the papers a DRIVER keeps himself (lib/bus-documents.ts, docs/SCHOOL-BUS.md «The driver's digital papers»): the periodic inspection and the vehicle registration of the buses he
// crews now, and his own residence permit and driving licence. Only a driver: an escort, the office and every other role are refused (the office has /api/bus/documents).
//
//   GET                              his papers, each with whether he can scan it now (never uploaded, ended, or the office asked) or it is fixed
//   GET   ?file=<id>[&view=1]        the file of one of his papers or of a bus he crews, never cached
//   POST  multipart: subjectKind ('bus' | 'driver'), subjectId, docKind, expiresOn, file    one scan: one PDF or JPG of at most 2 MB (read from the file's own first bytes)
//
// A paper that is there is fixed for him: it is replaced only after it has expired (with a later day) or after the office asked for a new scan. A bus he is taken off disappears from his list,
// and the bus he is moved to shows its own papers: those that are missing he scans, those that are there are not his to change.
import {env} from 'cloudflare:workers';
import {whoIsAsking} from '../../../bus-who';
import {mayDo} from '../../../../lib/bus-companies';
import {originRefusal} from '../../../../lib/request-origin';
import {evidenceMime} from '../../../../lib/evidence-files';
import {privateFileResponse} from '../../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';
import {saudiNow} from '../../../../lib/school-calendar';
import {BUS_PROBLEMS} from '../../../../lib/bus-rules';
import type {BusProblem} from '../../../../lib/bus-rules';
import {DOC_FILE_BYTES, docFileProblem} from '../../../../lib/bus-fleet';
import {idOf, statusOf} from '../../../../lib/bus-http';
import {driverPaperFile, driverPapers, saveDriverPaper} from '../../../../lib/bus-documents';
import type {Store} from '../../../../lib/bus-documents';

export const dynamic = 'force-dynamic';
const E = env as unknown as {DB: D1Database; BUCKET?: Store & {get(key: string): Promise<{body: ReadableStream} | null>}; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));

export async function GET(request: Request) {
  const who = await whoIsAsking(E.DB);
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (who.kind !== 'driver') return fail('not_allowed');
  try {
    const url = new URL(request.url);
    const fileId = url.searchParams.get('file');
    if (fileId !== null) {
      const paper = await driverPaperFile(E.DB, who.schoolId, who.accountId, idOf(fileId));
      if (!paper) return fail('not_found');
      const object = await E.BUCKET?.get(paper.key);
      if (!object) return fail('not_found');
      return privateFileResponse(object.body, paper.name, paper.mime, url.searchParams.get('view') === '1');
    }
    return json(await driverPapers(E.DB, who.schoolId, who.accountId, saudiNow(new Date()).day));
  } catch (error) {
    console.error('khotwa_bus_my_documents_read_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  // The shared read-only guard is not used here (it turns every role but Student Affairs and the administrator away): the driver check below is this route's own protection (scripts/test-read-only-access.mjs).
  const who = await whoIsAsking(E.DB);
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (who.kind !== 'driver') return fail('not_allowed');
  // The owner can switch the driver's own papers off (lib/bus-companies.ts).
  if (!mayDo(who, 'papers')) return fail('cap_off');
  const refusal = originRefusal(request, E.KHOTWA_PUBLIC_ORIGINS, true);
  if (refusal) return json({error: 'طلب غير مسموح', problem: refusal}, 403);
  try {
    if (!request.headers.get('content-type')?.includes('multipart/form-data')) return refuse('bad_input');
    if (Number(request.headers.get('content-length') || 0) > DOC_FILE_BYTES + 100_000) return fail('file_big');
    const store = E.BUCKET;
    if (!store) return fail('files_off');
    const form = await request.formData();
    const field = (name: string): string => { const value = form.get(name); return typeof value === 'string' ? value.slice(0, 200) : ''; };
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) return fail('no_file');
    // The size is checked before the file is read into memory; the type from its own first bytes after.
    if (file.size > DOC_FILE_BYTES) return fail('file_big');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = evidenceMime(bytes);
    const problem = docFileProblem(mime, bytes.length);
    if (problem) return fail(problem);
    const saved = await saveDriverPaper(E.DB, store, {
      schoolId: who.schoolId, driver: {id: who.accountId, name: who.name}, subjectKind: field('subjectKind'), subjectId: idOf(field('subjectId')), docKind: field('docKind'), expiresOn: field('expiresOn'),
      today: saudiNow(new Date()).day, file: {bytes, mime, name: file.name},
    });
    return saved.ok ? json({ok: true, id: saved.id}) : fail(saved.problem);
  } catch (error) {
    console.error('khotwa_bus_my_documents_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
