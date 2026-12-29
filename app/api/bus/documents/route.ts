// The papers of the buses and the drivers (lib/bus-fleet.ts, lib/bus-documents.ts, docs/SCHOOL-BUS.md «The fleet and its papers»), for the transport's office only: the owner, the
// operations manager, and the system administrator inside the school. A driver or an escort is refused: a driver's licence and ID are not for the crew to browse.
//
//   GET                              every active bus and driver of the school with its papers and where each stands today (valid, ending soon, expired, missing)
//   GET   ?file=<id>[&view=1]        one paper's file (a download; a photo inline with view=1), never cached
//   POST  multipart: subjectKind, subjectId, docKind, expiresOn, file    keep a paper: one PDF or JPG of at most 2 MB (the type is read from the file's own first bytes); a paper of the same kind is replaced
//   POST  {op:'set-expiry', id, expiresOn}     a renewed day for a paper that is there
//   POST  {op:'delete', id}                    take a paper away
//   POST  {op:'request-rescan', id}            ask the driver to scan a paper again: until he does (or the office takes the request back with {op:'cancel-rescan', id}) he may replace it
//
// The office is never locked out of a paper: it can replace, change or delete any of them. The driver's own page is /api/bus/my-documents, where a paper that is there is fixed for him.
//
// The file is in the private bucket under a key nobody can guess and leaves it only through this route, to the office of the same school.
import {env} from 'cloudflare:workers';
import {inOffice, whoIsAsking} from '../../../bus-who';
import {mayDo} from '../../../../lib/bus-companies';
import {originRefusal} from '../../../../lib/request-origin';
import {evidenceMime} from '../../../../lib/evidence-files';
import {privateFileResponse} from '../../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';
import {saudiNow} from '../../../../lib/school-calendar';
import {BUS_PROBLEMS} from '../../../../lib/bus-rules';
import type {BusProblem} from '../../../../lib/bus-rules';
import {DOC_FILE_BYTES, docFileProblem} from '../../../../lib/bus-fleet';
import {idOf, readBody, statusOf, textOf} from '../../../../lib/bus-http';
import {cancelRescan, deletePaper, papersOf, paperFile, requestRescan, savePaper, setPaperExpiry} from '../../../../lib/bus-documents';
import type {Store} from '../../../../lib/bus-documents';

export const dynamic = 'force-dynamic';
const E = env as unknown as {DB: D1Database; BUCKET?: Store & {get(key: string): Promise<{body: ReadableStream} | null>}; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));

export async function GET(request: Request) {
  const who = await whoIsAsking(E.DB);
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!inOffice(who)) return fail('not_allowed');
  try {
    const url = new URL(request.url);
    const fileId = url.searchParams.get('file');
    if (fileId !== null) {
      const paper = await paperFile(E.DB, who.schoolId, idOf(fileId));
      if (!paper) return fail('not_found');
      const object = await E.BUCKET?.get(paper.key);
      if (!object) return fail('not_found');
      return privateFileResponse(object.body, paper.name, paper.mime, url.searchParams.get('view') === '1');
    }
    return json(await papersOf(E.DB, who.schoolId, saudiNow(new Date()).day));
  } catch (error) {
    console.error('khotwa_bus_documents_read_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  // The shared read-only guard is not used here (it turns every role but Student Affairs and the administrator away): the office check below is this route's own protection (scripts/test-read-only-access.mjs).
  const who = await whoIsAsking(E.DB);
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!inOffice(who)) return fail('not_allowed');
  // The owner can switch the papers off for an operations manager (lib/bus-companies.ts).
  if (!mayDo(who, 'papers')) return fail('cap_off');
  const refusal = originRefusal(request, E.KHOTWA_PUBLIC_ORIGINS, true);
  if (refusal) return json({error: 'طلب غير مسموح', problem: refusal}, 403);
  const today = saudiNow(new Date()).day;
  const actor = {id: who.accountId, name: who.name};
  try {
    if (request.headers.get('content-type')?.includes('multipart/form-data')) {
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
      const saved = await savePaper(E.DB, store, {schoolId: who.schoolId, actor, subjectKind: field('subjectKind'), subjectId: idOf(field('subjectId')), docKind: field('docKind'), expiresOn: field('expiresOn'), today, file: {bytes, mime, name: file.name}});
      return saved.ok ? json({ok: true, id: saved.id}) : fail(saved.problem);
    }
    const read = await readBody(request, 1000);
    if (!read.ok) return json({error: 'طلب غير صحيح', problem: 'bad_input'}, read.why === 'big' ? 413 : 400);
    const op = textOf(read.body.op, 20);
    if (op === 'set-expiry') {
      const done = await setPaperExpiry(E.DB, {schoolId: who.schoolId, id: idOf(read.body.id), expiresOn: read.body.expiresOn, today});
      return done.ok ? json({ok: true}) : fail(done.problem);
    }
    if (op === 'request-rescan') {
      const done = await requestRescan(E.DB, {schoolId: who.schoolId, id: idOf(read.body.id), byName: who.name, now: new Date().toISOString()});
      return done.ok ? json({ok: true}) : fail(done.problem);
    }
    if (op === 'cancel-rescan') {
      const done = await cancelRescan(E.DB, {schoolId: who.schoolId, id: idOf(read.body.id)});
      return done.ok ? json({ok: true}) : fail(done.problem);
    }
    if (op === 'delete') {
      const done = await deletePaper(E.DB, E.BUCKET ?? null, who.schoolId, idOf(read.body.id));
      return done.ok ? json({ok: true}) : fail(done.problem);
    }
    return refuse('bad_input');
  } catch (error) {
    console.error('khotwa_bus_documents_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
