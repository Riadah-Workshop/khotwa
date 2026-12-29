// What the bus API sends, as the screens read it. The shapes come from the server's own types so the two cannot drift apart.
import type {SetupOut} from '../../lib/bus-setup';
import type {AlertOut} from '../../lib/bus-school';
import type {BusKind} from '../../lib/bus-rules';
import type {AbsenceOut, TripOut} from '../../lib/bus-trips';
import type {LiveOut} from '../../lib/bus-live';
import type {Company} from '../../lib/bus-company';

export type {AbsenceOut, AlertOut, LiveOut, TripOut};
export type RouteTrip = {id: string; status: 'open' | 'closed'; startedAt: string; closedAt: string} | null;
type SetupBus = SetupOut['buses'][number];
export type SetupRoute = SetupBus['routes'][number];
/** Where a child is picked up, when his parent put it on the map: only the operator and the crew of his own bus are sent it. */
export type RiderHome = {lat: number; lng: number; label: string} | null;
export type RiderOut = SetupRoute['riders'][number] & {home: RiderHome};
export type RouteOut = Omit<SetupRoute, 'riders'> & {riders: RiderOut[]; trip: RouteTrip};
export type BusOut = Omit<SetupBus, 'routes'> & {routes: RouteOut[]};
/** `linked`: a transport company's person who works in this school from his own school (his account here follows his own; it is managed from the company page, not from this list). */
export type StaffOut = SetupOut['staff'][number] & {linked?: boolean};
/** The schools a transport company's person can switch to (his own and the others he works in). Empty for everybody else. */
export type SchoolChoice = {schoolId: string; schoolName: string; accountId: string; current: boolean};
/** A school of this school's transport company that a bus or a driver can be moved to (the office only; empty for a school with no company or a person who reaches no other school of it). */
export type MoveChoice = {schoolId: string; schoolName: string};
export type Home = {
  /** `admin`: the system administrator running the school's transport (he reaches the page from the admin console and goes back to it). */
  me: {name: string; kind: BusKind; kindLabel: string; runsTrips: boolean; /** The owner of the school's transport (or the system administrator): the one who sets the monthly fee. */ owns?: boolean; admin?: boolean; /** The actions the owner of the transport company switched off for this account (lib/bus-capabilities.ts). */ denied?: string[]};
  school: string;
  /** The schools this person can switch to (a transport company's people), and the name of the school's transport company ('' when it has none). */
  schools?: SchoolChoice[];
  transportCompany?: string;
  moveTo?: MoveChoice[];
  day: string;
  now: string;
  buses: BusOut[];
  /** Which codes the buses read besides the bus card (the operations manager's screen only; null for the crew). */
  scanOptions?: {schoolBarcode: boolean} | null;
  staff: StaffOut[];
  /** The office only: the monthly fee and the school's place (null for a driver and an escort). */
  company?: Company | null;
  /** The office only: how many papers of the buses and drivers are expired, end within 30 days, or were never uploaded. */
  papers?: {expired: number; soon: number; missing: number} | null;
  alerts: AlertOut[];
  /** The children who will not ride today or on the next school day because their parent sent an absence excuse: names and days only. */
  absences: {today: string; next: string; list: AbsenceOut[]};
};
export type Student = {id: string; name: string; grade: string; classroom: string};
