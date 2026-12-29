// Who is asking the school bus routes (docs/SCHOOL-BUS.md), shared by /api/bus and the routes under it. The school is the signed session's, never the request's.
import {getChatGPTUser, getKhotwaAccess} from './chatgpt-auth';
import {busStaffOf} from '../lib/bus-account';
import {deniedOf, mayDo} from '../lib/bus-companies';
import type {Capability} from '../lib/bus-companies';
import {isOffice} from '../lib/bus-rules';
import type {BusKind} from '../lib/bus-rules';
import type {Maker} from '../lib/bus-staff';

/** `denied` = the actions the owner switched off for this person (lib/bus-companies.ts); the owner and the administrator never have any. */
export type Who = {schoolId: string; accountId: string; name: string; kind: BusKind; denied: readonly Capability[]; admin?: true};

/** What the log calls the system administrator when he runs a school's transport (the owner's powers, his own name). */
export const ADMIN_NAME = 'مدير النظام';

/**
 * The bus staff account that is signed in, or the system administrator inside a school he opened (the gateway lets him through only then). The administrator runs the school's
 * transport as its operations manager, with the owner's extra rights (he makes the operations manager and sets the fee): he does not start, scan or close a trip, the crew does.
 * Never in the legacy MAIN section. null when nobody that may use the bus routes is signed in.
 */
export async function whoIsAsking(db: D1Database): Promise<Who | null> {
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (access?.role === 'main_admin' && user && access.schoolId !== 'default') return {schoolId: access.schoolId, accountId: user.userId, name: ADMIN_NAME, kind: 'operator', denied: [], admin: true};
  if (!access || access.role !== 'bus_staff' || !user) return null;
  const staff = await busStaffOf(db, user.userId);
  return staff ? {schoolId: access.schoolId, accountId: user.userId, name: user.displayName, kind: staff.kind, denied: staff.kind === 'owner' ? [] : deniedOf(staff.denied)} : null;
}

/** The transport's office: the owner, the operations manager, and the administrator inside the school. */
export const inOffice = (who: Who): boolean => isOffice(who.kind);
/** The owner's own rights (the operations manager, the fee): the owner, and the administrator inside the school. */
export const ownsTransport = (who: Who): boolean => who.kind === 'owner' || who.admin === true;
/** Which kind of maker this account is when it makes other accounts. */
export const makerOf = (who: Who): Maker => (who.admin ? 'admin' : who.kind === 'owner' ? 'owner' : 'operator');

/** May this person take this action? (the owner and the administrator always may; an operations manager or a driver unless the owner switched it off). */
export const may = (who: Who, capability: Capability): boolean => mayDo(who, capability);
