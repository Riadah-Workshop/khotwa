// School buses: the route of one day for an auto route, read from the database (docs/SCHOOL-BUS.md «The route of the day»; the ordering itself is lib/bus-planner.ts).
// The children on the route come from khotwa_bus_riders, where each parent put the pick-up place (lib/bus-homes.ts), which of them have an absence excuse for the day, and where the school
// is (lib/bus-company.ts). Nothing is written here: starting a trip (lib/bus-trips.ts) copies the plan into the trip, and the operations manager and the driver read the same plan before.
import {homesOf} from './bus-homes.ts';
import {companyOf} from './bus-company.ts';
import {planWith} from './bus-planner.ts';
import type {Plan, Point, RouteProvider} from './bus-planner.ts';
import {excusedOn} from './bus-absence.ts';
import type {Direction} from './bus-rules.ts';

export type RiderState = 'rides' | 'absent' | 'no_place';
export type DayRider = {studentId: string; name: string; grade: string; classroom: string; state: RiderState; /** The stop he is picked up at (1 is the first the bus visits), or null. */ stop: number | null; home: {lat: number; lng: number; label: string} | null};
export type DayPlan = {
  route: {id: string; busId: string; name: string; direction: Direction};
  day: string;
  school: Point | null;
  plan: Plan;
  riders: DayRider[];
};

const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

/** The plan of an auto route for a day, or null when the route is not found in this school or is a hand-drawn one. `provider` (a road network) is asked first when given. */
export async function dayPlan(db: D1Database, input: {schoolId: string; routeId: string; day: string; provider?: RouteProvider | null}): Promise<DayPlan | null> {
  if (!idOk(input.routeId)) return null;
  const route = await db.prepare("SELECT id, bus_id, name, direction FROM khotwa_bus_routes WHERE id = ? AND school_id = ? AND plan_mode = 'auto'").bind(input.routeId, input.schoolId).first<{id: string; bus_id: string; name: string; direction: Direction}>();
  if (!route) return null;
  const riders = (await db.prepare('SELECT student_id, student_name, grade, classroom FROM khotwa_bus_riders WHERE route_id = ? AND school_id = ? ORDER BY student_name').bind(route.id, input.schoolId).all<{student_id: string; student_name: string; grade: string; classroom: string}>()).results;
  const ids = riders.map((rider) => rider.student_id);
  const [homes, excused, company] = await Promise.all([homesOf(db, input.schoolId, ids), excusedOn(db, input.schoolId, input.day, ids), companyOf(db, input.schoolId)]);
  const plan = await planWith(input.provider ?? null, {
    direction: route.direction, school: company.school,
    riders: riders.map((rider) => ({studentId: rider.student_id, home: homes.get(rider.student_id) ? {lat: homes.get(rider.student_id)!.lat, lng: homes.get(rider.student_id)!.lng} : null, absent: excused.has(rider.student_id)})),
  });
  const stopOf = new Map<string, number>();
  for (const stop of plan.stops) for (const id of stop.studentIds) stopOf.set(id, stop.seq);
  return {
    route: {id: route.id, busId: route.bus_id, name: route.name, direction: route.direction}, day: input.day, school: company.school, plan,
    riders: riders.map((rider): DayRider => {
      const home = homes.get(rider.student_id);
      const state: RiderState = excused.has(rider.student_id) ? 'absent' : home ? 'rides' : 'no_place';
      return {studentId: rider.student_id, name: rider.student_name, grade: rider.grade, classroom: rider.classroom, state, stop: stopOf.get(rider.student_id) ?? null, home: home ? {lat: home.lat, lng: home.lng, label: home.label} : null};
    }),
  };
}

/** The stops and the children a trip of this plan starts with, as rows for khotwa_bus_trip_stops and khotwa_bus_trip_riders. Children with no place and children who are absent are put on two last stops with no place, so every child is on the trip. */
export const NO_PLACE_STOP = 'بلا موقع محدد';
export const ABSENT_STOP = 'غائبون اليوم';
export type TripSeed = {stops: {id: string; seq: number; name: string; lat: number | null; lng: number | null; /** Minutes from the start of the trip to this stop in the plan; null for the two stops that have no place. */ etaMin: number | null}[]; riders: {studentId: string; name: string; grade: string; classroom: string; stopId: string}[]};

export function tripSeed(day: DayPlan, newId: () => string = () => crypto.randomUUID()): TripSeed {
  const stops: TripSeed['stops'] = day.plan.stops.map((stop) => ({id: newId(), seq: stop.seq, name: `نقطة ${stop.seq}`, lat: stop.lat, lng: stop.lng, etaMin: stop.etaMin}));
  let seq = stops.length;
  const noPlace = day.riders.filter((rider) => rider.state === 'no_place');
  const absent = day.riders.filter((rider) => rider.state === 'absent');
  const noPlaceStop = noPlace.length ? {id: newId(), seq: ++seq, name: NO_PLACE_STOP, lat: null, lng: null, etaMin: null} : null;
  const absentStop = absent.length ? {id: newId(), seq: ++seq, name: ABSENT_STOP, lat: null, lng: null, etaMin: null} : null;
  if (noPlaceStop) stops.push(noPlaceStop);
  if (absentStop) stops.push(absentStop);
  return {
    stops,
    riders: day.riders.map((rider) => ({
      studentId: rider.studentId, name: rider.name, grade: rider.grade, classroom: rider.classroom,
      stopId: rider.state === 'rides' ? stops[(rider.stop ?? 1) - 1].id : rider.state === 'absent' ? absentStop!.id : noPlaceStop!.id,
    })),
  };
}
