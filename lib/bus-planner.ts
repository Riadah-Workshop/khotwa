// School buses: the route of the day, worked out by the system (docs/SCHOOL-BUS.md, «The route of the day»). No database and no network: places in, order out.
//
// The operations manager does not draw a route and does not add stops. Each child's parent puts the pick-up place on the map (lib/bus-homes.ts); every morning the trip is built from
// the places of the children who are riding that day. Children whose places are within a few tens of metres of each other share one stop (brothers, neighbours). The stops are put in an
// order that keeps the bus's road short: from the school outward by «nearest next», then improved by 2-opt (swapping stretches of the path while it gets shorter), and turned around for the
// morning so that the last stop before the school is the nearest one to it.
//
// This is the offline method: straight-line distances with a road factor. It needs no key and gives a sensible, repeatable order, but it knows nothing of one-way streets or traffic. A
// `RouteProvider` (the road network, with traffic) can be given to `planWith`: its answer is used when it gives one, and this method is the fallback whenever it does not.
import type {Direction} from './bus-rules.ts';

export type Point = {lat: number; lng: number};

const EARTH_M = 6_371_008.8;
const rad = (degrees: number): number => (degrees * Math.PI) / 180;
/** The straight-line distance between two places on the earth, in metres (haversine). */
export function distanceM(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Children whose pick-up places are this close (metres) get one stop. */
export const CLUSTER_M = 60;
/** A road is longer than the straight line between its ends; this is the usual city factor. */
export const ROAD_FACTOR = 1.35;
/** The bus's average speed in a neighbourhood, with its turns and its corners, and the time a stop takes (a child walks to the door of the bus). */
export const AVERAGE_KMH = 25;
export const DWELL_SECONDS = 45;
/** The most passes the improvement makes over the path: it stops earlier when nothing gets shorter. */
const MAX_PASSES = 40;

export type PlanRider = {studentId: string; /** Where the parent put the pick-up place, or null when he has not. */ home: Point | null; /** The parent sent an absence excuse for the day. */ absent: boolean};
export type PlannedStop = {seq: number; lat: number; lng: number; studentIds: string[]; /** The road distance from the stop before it (the school for the first stop of a trip home), metres. */ legM: number; /** Minutes from the start of the trip to arriving at this stop. */ etaMin: number};
export type Plan = {
  /** The stops in the order the bus visits them. */
  stops: PlannedStop[];
  /** Children who ride today but have no pick-up place yet: the parent must put it on the map. */
  noPlace: string[];
  /** Children who do not ride today (an absence excuse). */
  absent: string[];
  /** The whole trip's road distance in metres, the last leg to the school (or the first from it) included, and its time in minutes with the stops. */
  distanceM: number;
  minutes: number;
  /** What the order was worked from: the school's place, or (when it is not known) the middle of the stops. */
  anchor: 'school' | 'centre';
  /** Who worked the order out. */
  source: string;
};

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
const centroid = (points: Point[]): Point => ({lat: sum(points.map((p) => p.lat)) / points.length, lng: sum(points.map((p) => p.lng)) / points.length});
const round5 = (n: number): number => Math.round(n * 1e5) / 1e5;

/** Put the children whose places are within `radiusM` of a group's middle into that group. The order of the input does not change the answer: places are taken in a fixed order. */
export function clusterHomes(riders: readonly {studentId: string; home: Point}[], radiusM: number = CLUSTER_M): {centre: Point; studentIds: string[]}[] {
  const sorted = [...riders].sort((a, b) => a.home.lat - b.home.lat || a.home.lng - b.home.lng || a.studentId.localeCompare(b.studentId));
  const groups: {points: Point[]; studentIds: string[]; centre: Point}[] = [];
  for (const rider of sorted) {
    const near = groups.find((group) => distanceM(group.centre, rider.home) <= radiusM);
    if (near) {
      near.points.push(rider.home);
      near.studentIds.push(rider.studentId);
      near.centre = centroid(near.points);
    } else groups.push({points: [rider.home], studentIds: [rider.studentId], centre: rider.home});
  }
  return groups.map((group) => ({centre: group.centre, studentIds: group.studentIds.sort()}));
}

/** The length of a path through these places, in the order given (straight lines). */
export const pathLength = (places: readonly Point[]): number => sum(places.slice(1).map((place, index) => distanceM(places[index], place)));

/**
 * The order to visit `stops`, starting from `start` (not itself one of them): the nearest one next, then 2-opt until no swap of a stretch makes the path shorter. Returns indexes into `stops`.
 * The path is open (it does not come back), and the start stays first.
 */
export function orderFrom(start: Point, stops: readonly Point[]): number[] {
  const count = stops.length;
  if (count <= 1) return stops.map((_, index) => index);
  // Node 0 is the start; node k (k ≥ 1) is stops[k - 1].
  const nodes: Point[] = [start, ...stops];
  const dist = (a: number, b: number): number => distanceM(nodes[a], nodes[b]);
  const path = [0];
  const left = new Set(stops.map((_, index) => index + 1));
  while (left.size) {
    let best = -1;
    let bestDistance = Infinity;
    for (const node of [...left].sort((a, b) => a - b)) {
      const d = dist(path[path.length - 1], node);
      if (d < bestDistance - 1e-9) { best = node; bestDistance = d; }
    }
    path.push(best);
    left.delete(best);
  }
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;
    for (let i = 1; i < path.length - 1; i++) {
      for (let j = i + 1; j < path.length; j++) {
        // Reversing path[i..j] swaps the edges (i-1, i) and (j, j+1) for (i-1, j) and (i, j+1); the last node has no edge after it.
        const before = dist(path[i - 1], path[i]) + (j + 1 < path.length ? dist(path[j], path[j + 1]) : 0);
        const after = dist(path[i - 1], path[j]) + (j + 1 < path.length ? dist(path[i], path[j + 1]) : 0);
        if (after < before - 1e-6) {
          for (let low = i, high = j; low < high; low++, high--) [path[low], path[high]] = [path[high], path[low]];
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return path.slice(1).map((node) => node - 1);
}

/** What a road network answers: the order to visit the places in, from (or to) the school, and optionally its own distance and time. null when it cannot answer. */
export type RouteProvider = {
  name: string;
  order(input: {direction: Direction; school: Point | null; places: Point[]}): Promise<{order: number[]; distanceM?: number; minutes?: number} | null>;
};

type Input = {direction: Direction; school: Point | null; riders: readonly PlanRider[]; clusterM?: number};

function assemble(input: Input, groups: {centre: Point; studentIds: string[]}[], order: number[], anchor: 'school' | 'centre', source: string, from: Point | null, given?: {distanceM?: number; minutes?: number}): Plan {
  const ids = (wanted: (rider: PlanRider) => boolean): string[] => input.riders.filter(wanted).map((rider) => rider.studentId).sort();
  // `order` is from the anchor outward; a trip to school visits the same stops the other way round.
  const visit = input.direction === 'to_school' ? [...order].reverse() : order;
  const places = visit.map((index) => groups[index].centre);
  const legs: number[] = [];
  let minutes = 0;
  const stops: PlannedStop[] = visit.map((index, position) => {
    const before = position === 0 ? (input.direction === 'from_school' ? from : null) : groups[visit[position - 1]].centre;
    const legM = before ? Math.round(distanceM(before, groups[index].centre) * ROAD_FACTOR) : 0;
    legs.push(legM);
    minutes += (legM / 1000 / AVERAGE_KMH) * 60 + DWELL_SECONDS / 60;
    return {seq: position + 1, lat: round5(groups[index].centre.lat), lng: round5(groups[index].centre.lng), studentIds: groups[index].studentIds, legM, etaMin: Math.round(minutes)};
  });
  // The last leg of a trip to school (last stop → school); the first stop of a trip home already counted the school → stop leg above.
  const closing = input.direction === 'to_school' && from && places.length ? Math.round(distanceM(places[places.length - 1], from) * ROAD_FACTOR) : 0;
  minutes += (closing / 1000 / AVERAGE_KMH) * 60;
  const own = Math.round(sum(legs) + closing);
  return {
    stops, noPlace: ids((rider) => !rider.absent && !rider.home), absent: ids((rider) => rider.absent), anchor, source,
    distanceM: given?.distanceM ?? own, minutes: Math.round(given?.minutes ?? minutes),
  };
}

/** The route of a day by the offline method: who rides, where they wait, in what order the bus visits them. */
export function planRoute(input: Input): Plan {
  const riding = input.riders.filter((rider) => !rider.absent && rider.home) as {studentId: string; home: Point; absent: false}[];
  const groups = clusterHomes(riding, input.clusterM ?? CLUSTER_M);
  const anchor: 'school' | 'centre' = input.school ? 'school' : 'centre';
  const start = input.school ?? (groups.length ? centroid(groups.map((group) => group.centre)) : null);
  const order = start ? orderFrom(start, groups.map((group) => group.centre)) : [];
  return assemble(input, groups, order, anchor, 'offline', input.school, undefined);
}

/**
 * The same, but a road network (when one is given) is asked first. Its order is used only when it is a true order of the stops (each once); anything else, a refusal or an error
 * included, falls back to the offline method, so a trip never fails to start because a service is down.
 */
export async function planWith(provider: RouteProvider | null, input: Input): Promise<Plan> {
  if (!provider) return planRoute(input);
  const riding = input.riders.filter((rider) => !rider.absent && rider.home) as {studentId: string; home: Point; absent: false}[];
  const groups = clusterHomes(riding, input.clusterM ?? CLUSTER_M);
  if (groups.length < 2) return planRoute(input);
  try {
    const answer = await provider.order({direction: input.direction, school: input.school, places: groups.map((group) => group.centre)});
    const valid = answer && answer.order.length === groups.length && new Set(answer.order).size === groups.length && answer.order.every((index) => Number.isInteger(index) && index >= 0 && index < groups.length);
    if (!valid) return planRoute(input);
    // The provider's order is in travel order already: store it from the anchor outward, as `assemble` expects.
    const outward = input.direction === 'to_school' ? [...answer.order].reverse() : answer.order;
    return assemble(input, groups, outward, input.school ? 'school' : 'centre', provider.name, input.school, {distanceM: answer.distanceM, minutes: answer.minutes});
  } catch {
    return planRoute(input);
  }
}

// ---- the driver's navigation --------------------------------------------------------------------------------------------------------------------

/** A phone's map application takes at most nine places between where it starts and where it ends in one link. */
export const LEG_WAYPOINTS = 9;
export type NavLeg = {from: number; to: number; url: string};

/**
 * Links that open the phone's own maps application with the stops of the plan in order (no key: the application does the driving directions). A long route is cut into legs; each
 * leg starts where the one before it ended, and the first starts wherever the phone is.
 */
export function navigationLegs(places: readonly Point[], size: number = LEG_WAYPOINTS): NavLeg[] {
  const out: NavLeg[] = [];
  const at = (p: Point) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  for (let from = 0; from < places.length; from += size + 1) {
    const to = Math.min(places.length - 1, from + size);
    const middle = places.slice(from, to).map(at);
    const parts = [`api=1`, `travelmode=driving`, `destination=${at(places[to])}`];
    if (out.length) parts.push(`origin=${at(places[from - 1])}`);
    if (middle.length) parts.push(`waypoints=${middle.join('%7C')}`);
    out.push({from, to, url: `https://www.google.com/maps/dir/?${parts.join('&')}`});
  }
  return out;
}
