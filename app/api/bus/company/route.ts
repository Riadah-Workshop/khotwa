// The owner's own page for his transport company (lib/bus-companies.ts, docs/SCHOOL-BUS.md «The transport company»): its name, its schools, and for each operations manager and driver which
// of the company's schools he works in and which actions are switched off.
//
//   GET                       the company (name, schools) and its people (every owner, operations manager and driver with his schools and what is switched off), and what can be switched off
//   POST {op: 'set-schools', accountId, schoolIds}     the schools an operations manager or a driver works in (his own school is always one); an operations manager given a list stays on it
//   POST {op: 'set-scope-all', accountId}              give an operations manager every school of the company, now and whenever one is added
//   POST {op: 'set-denied', accountId, denied}         the actions switched off for an operations manager or a driver (exactly this list)
//   POST {op: 'set-active', accountId, active}         switch an operations manager or a driver on or off, in whichever school he was made
//   POST {op: 'set-password', accountId, password?}    a new password for a driver (typed, or made and shown once); an operations manager gets a new invitation instead (`resend`)
//   POST {op: 'resend', accountId}                     a new invitation e-mail for an operations manager
//
// The company's owner only (an administrator reaches the same through /api/admin/bus-companies). The company is the signed session's, never the request's; the person in a request is looked up
// and must belong to the same company. The accounts a person has in the company's other schools are links (they follow his own account), so every write here is to his own account.
import {env} from 'cloudflare:workers';
import {whoIsAsking} from '../../../bus-who';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';
import {BUS_PROBLEMS} from '../../../../lib/bus-rules';
import type {BusProblem} from '../../../../lib/bus-rules';
import {idOf, readBody, refusalBody, statusOf, textOf} from '../../../../lib/bus-http';
import {CAPABILITIES, CAPABILITY_LABELS, companyPeople, companySchools, linkPapersExist, primaryOf, setAccountSchools, setDenied, setScopeAll} from '../../../../lib/bus-companies';
import {MAY_MANAGE, resendBusInvite, setBusStaffActive, setBusStaffPassword} from '../../../../lib/bus-staff';
import type {StaffEnv} from '../../../../lib/bus-staff';

export const dynamic = 'force-dynamic';
const E = env as unknown as StaffEnv & {DB: D1Database; BUCKET?: {delete(key: string): Promise<void>}; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));

/** The owner of a company asking, with his company; null when the asker is anybody else. */
async function ownerOfCompany() {
  const who = await whoIsAsking(E.DB);
  if (!who || who.admin || who.kind !== 'owner') return null;
  const person = await primaryOf(E.DB, who.accountId);
  return person?.companyId ? {who, person, companyId: person.companyId} : null;
}

export async function GET() {
  const me = await ownerOfCompany();
  if (!me) return fail('not_allowed');
  try {
    const company = await E.DB.prepare('SELECT id, name, active FROM khotwa_bus_companies WHERE id = ?').bind(me.companyId).first<{id: string; name: string; active: number}>();
    if (!company) return fail('not_found');
    return json({
      company: {id: company.id, name: company.name, active: company.active === 1},
      schools: await companySchools(E.DB, me.companyId),
      people: await companyPeople(E.DB, me.companyId),
      capabilities: {
        operator: CAPABILITIES.operator.map((key) => ({key, ...CAPABILITY_LABELS[key]})),
        driver: CAPABILITIES.driver.map((key) => ({key, ...CAPABILITY_LABELS[key]})),
      },
    });
  } catch (error) {
    console.error('khotwa_bus_company_read_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  const me = await ownerOfCompany();
  if (!me) return fail('not_allowed');
  if (!trustedBrowserOrigin(request, E.KHOTWA_PUBLIC_ORIGINS, true)) return json({error: 'طلب غير مسموح'}, 403);
  const read = await readBody(request, 6000);
  if (!read.ok) return json({error: read.why === 'big' ? 'الطلب كبير جدًا' : 'طلب غير صحيح', problem: 'bad_input'}, read.why === 'big' ? 413 : 400);
  const body = read.body;
  try {
    const accountId = idOf(body.accountId);
    // The person must be one of this company's own accounts (never a link, never another company's), an operations manager or a driver.
    const target = await primaryOf(E.DB, accountId);
    if (!target || target.linkedTo || target.companyId !== me.companyId || (target.kind !== 'operator' && target.kind !== 'driver')) return fail('not_found');
    const op = textOf(body.op, 24);
    // Taking schools away deletes the papers kept for them: not without the file storage.
    if (op === 'set-schools' && !E.BUCKET && (await linkPapersExist(E.DB))) return fail('files_off');
    const answer = (result: {ok: true} | {ok: false; problem: BusProblem; detail?: string}, extra: Record<string, unknown> = {}) => (result.ok ? json({ok: true, ...extra}) : json(refusalBody(result), statusOf(result.problem)));
    const nowIso = new Date().toISOString();
    switch (op) {
      case 'set-schools': {
        const saved = await setAccountSchools(E.DB, {accountId, schoolIds: body.schoolIds, nowIso});
        if (!saved.ok) return answer(saved);
        if (E.BUCKET) for (const key of saved.keys) await E.BUCKET.delete(key);
        return json({ok: true, blocked: saved.sync.blocked});
      }
      case 'set-scope-all': {
        const saved = await setScopeAll(E.DB, {accountId, nowIso});
        return saved.ok ? json({ok: true, blocked: saved.sync.blocked}) : answer(saved);
      }
      case 'set-denied': {
        const saved = await setDenied(E.DB, {accountId, denied: body.denied});
        return saved.ok ? json({ok: true, denied: saved.denied}) : answer(saved);
      }
      case 'set-active': return answer(await setBusStaffActive(E.DB, {schoolId: target.homeSchoolId, accountId, active: body.active === true, kinds: MAY_MANAGE.owner}));
      case 'set-password': {
        const changed = await setBusStaffPassword(E.DB, {schoolId: target.homeSchoolId, accountId, password: body.password, kinds: MAY_MANAGE.owner});
        return changed.ok ? json({ok: true, ...(changed.generatedPassword ? {generatedPassword: changed.generatedPassword} : {})}) : json(refusalBody(changed), statusOf(changed.problem));
      }
      case 'resend': {
        const sent = await resendBusInvite(E.DB, E, {schoolId: target.homeSchoolId, accountId, kinds: MAY_MANAGE.owner});
        return sent.ok ? json({ok: true, invitationStatus: sent.invitation.status, invitationErrorCode: sent.invitation.errorCode}) : fail(sent.problem);
      }
      default: return fail('bad_input');
    }
  } catch (error) {
    console.error('khotwa_bus_company_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
