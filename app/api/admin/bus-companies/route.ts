// The transport companies (lib/bus-companies.ts, docs/SCHOOL-BUS.md «The transport company»): the system administrator gives a company its NAME and the SCHOOLS it works in, and joins its owner,
// its operations manager and its drivers to it. From then on the owner and the operations manager are linked to the company's schools by themselves, and the owner chooses the rest.
//
//   GET                       every company with its schools, its owner, its operations manager, its people, the schools no company has yet, and the accounts that could join one
//   POST {op: 'create', name}                            a new company
//   POST {op: 'rename', id, name}                        a new name
//   POST {op: 'set-schools', id, schoolIds}              exactly these schools (a school of another company is refused; a school where one of the company's people has his own account stays)
//   POST {op: 'attach', companyId, accountId}            join an owner, an operations manager or a driver (made in one of the company's schools) to the company
//   POST {op: 'detach', accountId}                       take a person out of his company (his links go, his account stays in his school)
//   POST {op: 'sync', id}                                link everybody again (after a school left or a seat was freed)
//   POST {op: 'delete', id}                              put the company away: links go, every account stays as it was before companies
//
// The platform administrator only (the gateway keeps every other role out of /api/admin/, and the route checks again). The accounts and schools in a request are looked up, never trusted.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getKhotwaAccess} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';
import {BUS_PROBLEMS} from '../../../../lib/bus-rules';
import type {BusProblem} from '../../../../lib/bus-rules';
import {refusalBody, statusOf} from '../../../../lib/bus-http';
import {attachAccount, attachCandidates, companiesOverview, createCompany, deleteCompany, detachAccount, freeSchools, linkPapersExist, renameCompany, setCompanySchools, syncCompany} from '../../../../lib/bus-companies';

export const dynamic = 'force-dynamic';
const E = env as unknown as {DB: D1Database; BUCKET?: {delete(key: string): Promise<void>}; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));
const ADMIN_NAME = 'مدير النظام';

async function admin(): Promise<boolean> {
  return (await getKhotwaAccess())?.role === 'main_admin';
}

/** Delete the files of papers that went with links (a missing bucket with files to delete is reported, nothing is left half done silently). */
async function deleteFiles(keys: readonly string[]): Promise<void> {
  if (!keys.length || !E.BUCKET) return;
  for (const key of keys) await E.BUCKET.delete(key);
}

export async function GET() {
  if (!(await admin())) return json({error: 'صلاحية مدير النظام فقط'}, 403);
  if (!E.DB) return json({error: 'Database unavailable'}, 503);
  try {
    return json({companies: await companiesOverview(E.DB), freeSchools: await freeSchools(E.DB), candidates: await attachCandidates(E.DB)});
  } catch (error) {
    console.error('khotwa_admin_bus_companies_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل الشركات. تأكد من تطبيق ترحيلات قاعدة البيانات.', problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  if (!(await admin())) return json({error: 'صلاحية مدير النظام فقط'}, 403);
  if (!trustedBrowserOrigin(request, E.KHOTWA_PUBLIC_ORIGINS, true) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  if (!E.DB) return json({error: 'Database unavailable'}, 503);
  try {
    const raw = await request.text();
    if (raw.length > 6000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'طلب غير صحيح'}, 400);
    const nowIso = new Date().toISOString();
    // Taking links away deletes the papers kept for them: not without the file storage.
    if (['detach', 'delete', 'set-schools', 'sync'].includes(String(body.op)) && !E.BUCKET && (await linkPapersExist(E.DB))) return fail('files_off');
    const answer = (result: {ok: true} | {ok: false; problem: BusProblem; detail?: string}, extra: Record<string, unknown> = {}) => (result.ok ? json({ok: true, ...extra}) : json(refusalBody(result), statusOf(result.problem)));
    switch (body.op) {
      case 'create': {
        const made = await createCompany(E.DB, {name: body.name, actorName: ADMIN_NAME, nowIso});
        return made.ok ? json({ok: true, id: made.id}) : answer(made);
      }
      case 'rename': return answer(await renameCompany(E.DB, {id: body.id, name: body.name}));
      case 'set-schools': {
        const saved = await setCompanySchools(E.DB, {id: body.id, schoolIds: body.schoolIds, nowIso});
        return saved.ok ? json({ok: true, blocked: saved.sync.blocked}) : answer(saved);
      }
      case 'attach': {
        const joined = await attachAccount(E.DB, {accountId: body.accountId, companyId: body.companyId, nowIso});
        return joined.ok ? json({ok: true, blocked: joined.sync.blocked}) : answer(joined);
      }
      case 'detach': {
        const left = await detachAccount(E.DB, body.accountId);
        if (!left.ok) return answer(left);
        await deleteFiles(left.keys);
        return json({ok: true});
      }
      case 'sync': {
        if (typeof body.id !== 'string') return fail('not_found');
        const synced = await syncCompany(E.DB, body.id, nowIso);
        await deleteFiles(synced.keys);
        return json({ok: true, blocked: synced.blocked});
      }
      case 'delete': {
        const gone = await deleteCompany(E.DB, body.id);
        if (!gone.ok) return answer(gone);
        await deleteFiles(gone.keys);
        return json({ok: true});
      }
      default: return fail('bad_input');
    }
  } catch (error) {
    console.error('khotwa_admin_bus_companies_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
