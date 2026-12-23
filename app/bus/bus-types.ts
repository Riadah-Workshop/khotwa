// What the bus API sends, as the screens read it. The shapes come from the server's own types so the two cannot drift apart.
import type {SetupOut} from '../../lib/bus-setup';
import type {AlertOut} from '../../lib/bus-school';
import type {BusKind} from '../../lib/bus-rules';
import type {AbsenceOut, TripOut} from '../../lib/bus-trips';
import type {LiveOut} from '../../lib/bus-live';

export type {AbsenceOut, AlertOut, LiveOut, TripOut};
export type RouteTrip = {id: string; status: 'open' | 'closed'; startedAt: string; closedAt: string} | null;
type SetupBus = SetupOut['buses'][number];
export type SetupRoute = SetupBus['routes'][number];
/** Where a child is picked up, when his parent put it on the map: only the operator and the crew of his own bus are sent it. */
export type RiderHome = {lat: number; lng: number; label: string} | null;
export type RiderOut = SetupRoute['riders'][number] & {home: RiderHome};
export type RouteOut = Omit<SetupRoute, 'riders'> & {riders: RiderOut[]; trip: RouteTrip};
export type BusOut = Omit<SetupBus, 'routes'> & {routes: RouteOut[]};
export type StaffOut = SetupOut['staff'][number];
export type Home = {
  /** `admin`: the system administrator running the school's transport (he reaches the page from the admin console and goes back to it). */
  me: {name: string; kind: BusKind; kindLabel: string; runsTrips: boolean; admin?: boolean};
  school: string;
  day: string;
  now: string;
  buses: BusOut[];
  staff: StaffOut[];
  alerts: AlertOut[];
  /** The children who will not ride today or on the next school day because their parent sent an absence excuse: names and days only. */
  absences: {today: string; next: string; list: AbsenceOut[]};
};
export type Student = {id: string; name: string; grade: string; classroom: string};
