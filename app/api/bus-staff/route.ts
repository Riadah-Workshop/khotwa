// Bus staff accounts, made by the school (docs/SCHOOL-BUS.md). Student Affairs and the system administrator (inside the school they opened) make the operations manager,
// the drivers and the escorts, send the invitation again, switch an account off or on and correct a name; only the system administrator makes the transport owner. The owner
// and the operations manager make theirs through the bus route itself. The invitation e-mail is the one every school account gets; the person sets the password from its link.
//
//   GET                              the school's bus staff and its buses (names only: this is the list the school manages the accounts from)
//   POST {op:'create', kind, fullName, email}          (the operator: with an e-mail; the invitation is sent)
//   POST {op:'create', kind, fullName, identifier, password?}   (a driver or an escort: with the national ID or residence number, no e-mail; the password is typed
//                                                              by the maker or, when left empty, made by the system and answered once as `generatedPassword`)
//   POST {op:'set-password', id, password?}                    (a new password for such an account; every session of it ends)
//   POST {op:'resend' | 'set-active' | 'rename', id, ...}
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {BUS_PROBLEMS} from '../../../lib/bus-rules';
import type {BusProblem} from '../../../lib/bus-rules';
import {idOf, readBody, refusalBody, statusOf, textOf} from '../../../lib/bus-http';
import {loadSetup} from '../../../lib/bus-setup';
import {MAY_MANAGE, createBusAccount, renameBusStaff, resendBusInvite, setBusStaffActive, setBusStaffPassword} from '../../../lib/bus-staff';
import type {Maker} from '../../../lib/bus-staff';
import type {StaffEnv} from '../../../lib/bus-staff';

export const dynamic = 'force-dynamic';
const E = env as unknown as StaffEnv & {DB: D1Database; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));

/** Student Affairs or the system administrator, in a real school (the administrator opens one first). */
async function school(): Promise<{schoolId: string; name: string; maker: Maker} | null> {
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (!access || !user || (access.role !== 'deputy' && access.role !== 'main_admin') || access.schoolId === 'default') return null;
  return {schoolId: access.schoolId, name: user.displayName, maker: access.role === 'main_admin' ? 'admin' : 'school'};
}

export async function GET() {
  const me = await school();
  if (!me) return json({error: 'يرجى تسجيل الدخول واختيار مدرسة'}, 401);
  try {
    const setup = await loadSetup(E.DB, me.schoolId, null, true);
    return json({staff: setup.staff, buses: setup.buses.map((bus) => ({id: bus.id, name: bus.name, plate: bus.plate, active: bus.active, crew: bus.crew}))});
  } catch (error) {
    console.error('khotwa_bus_staff_read_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const me = await school();
  if (!me) return json({error: 'يرجى تسجيل الدخول واختيار مدرسة'}, 401);
  if (!trustedBrowserOrigin(request, E.KHOTWA_PUBLIC_ORIGINS, true)) return json({error: 'طلب غير مسموح'}, 403);
  const read = await readBody(request, 2000);
  if (!read.ok) return json({error: 'طلب غير صحيح', problem: 'bad_input'}, read.why === 'big' ? 413 : 400);
  const body = read.body;
  try {
    switch (textOf(body.op, 20)) {
      case 'create': {
        const created = await createBusAccount(E.DB, E, {schoolId: me.schoolId, kind: body.kind, fullName: body.fullName, email: body.email, identifier: body.identifier, password: body.password, maker: me.maker, makerName: me.name});
        return created.ok ? json({ok: true, id: created.id, invitationStatus: created.invitation.status, invitationErrorCode: created.invitation.errorCode, ...(created.generatedPassword ? {generatedPassword: created.generatedPassword} : {})}) : json(refusalBody(created), statusOf(created.problem));
      }
      case 'resend': {
        const sent = await resendBusInvite(E.DB, E, {schoolId: me.schoolId, accountId: idOf(body.id), kinds: MAY_MANAGE[me.maker]});
        return sent.ok ? json({ok: true, invitationStatus: sent.invitation.status, invitationErrorCode: sent.invitation.errorCode}) : fail(sent.problem);
      }
      case 'set-password': {
        const changed = await setBusStaffPassword(E.DB, {schoolId: me.schoolId, accountId: idOf(body.id), password: body.password, kinds: MAY_MANAGE[me.maker]});
        return changed.ok ? json({ok: true, ...(changed.generatedPassword ? {generatedPassword: changed.generatedPassword} : {})}) : json(refusalBody(changed), statusOf(changed.problem));
      }
      case 'set-active': {
        const changed = await setBusStaffActive(E.DB, {schoolId: me.schoolId, accountId: idOf(body.id), active: body.active === true, kinds: MAY_MANAGE[me.maker]});
        return changed.ok ? json({ok: true}) : fail(changed.problem);
      }
      case 'rename': {
        const renamed = await renameBusStaff(E.DB, {schoolId: me.schoolId, accountId: idOf(body.id), fullName: body.fullName, kinds: MAY_MANAGE[me.maker]});
        return renamed.ok ? json({ok: true}) : fail(renamed.problem);
      }
      default: return refuse('bad_input');
    }
  } catch (error) {
    console.error('khotwa_bus_staff_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
