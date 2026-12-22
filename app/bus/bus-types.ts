// What the bus API sends, as the screens read it. The shapes come from the server's own types so the two cannot drift apart.
import type {SetupOut} from '../../lib/bus-setup';
import type {AlertOut} from '../../lib/bus-school';
import type {BusKind} from '../../lib/bus-rules';
import type {TripOut} from '../../lib/bus-trips';

export type {AlertOut, TripOut};
export type RouteTrip = {id: string; status: 'open' | 'closed'; startedAt: string; closedAt: string} | null;
type SetupBus = SetupOut['buses'][number];
export type SetupRoute = SetupBus['routes'][number];
export type RouteOut = SetupRoute & {trip: RouteTrip};
export type BusOut = Omit<SetupBus, 'routes'> & {routes: RouteOut[]};
export type StaffOut = SetupOut['staff'][number];
export type Home = {
  me: {name: string; kind: BusKind; kindLabel: string; runsTrips: boolean};
  school: string;
  day: string;
  now: string;
  buses: BusOut[];
  staff: StaffOut[];
  alerts: AlertOut[];
};
export type Student = {id: string; name: string; grade: string; classroom: string};
