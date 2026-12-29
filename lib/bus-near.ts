// School buses: the bus reaches the child's neighbourhood, the bus is about thirty seconds away, and where the bus was when the child got off (docs/SCHOOL-BUS.md «The parent's journey»).
// Pure: no database and no clock of its own. The caller gives the trip's stops, the position of the bus, its speed and the children who are waiting (to school) or who get off at a stop
// (home); this module says who is to be told now, and what to say.
//
// Everything is worked from the straight line between the bus and the child's stop, made longer by the road factor of the route planner (lib/bus-planner.ts) and divided by the bus's own
// speed, held between a walking-pace floor and a ceiling so a bus in a queue or on a highway does not make the number silly. The position is the one the driver's phone just sent, so the
// check is made at every point; the notices are a moment in a drive and say «about».
import {ROAD_FACTOR, distanceM} from './bus-planner.ts';
import {BUS_NEAR} from './bus-rules.ts';
import type {LateStop, Where} from './bus-late.ts';

type Placed = LateStop & {lat: number; lng: number};
const hasPlace = (stop: LateStop): stop is Placed => stop.lat !== null && stop.lng !== null && Number.isFinite(stop.lat) && Number.isFinite(stop.lng);

/** What a parent was already told about the bus coming near, on this trip. */
export type NearChild = {studentId: string; studentName: string; stopId: string; seen?: readonly ('near' | 'door' | 'here')[]};
export type NearVerdict = {studentId: string; studentName: string; stopId: string; kind: 'near' | 'door' | 'here'; meters: number; etaSec: number; /** Only worked for «near»: the notice is not sent, the row is only written so it is not sent later. */ skip: boolean};

/** The bus's speed in km/h for the arithmetic: its own when it reports one, held between the floor and the ceiling; the planner's average when it does not. */
export function speedForEta(speedKmh: number | null | undefined): number {
  if (typeof speedKmh !== 'number' || !Number.isFinite(speedKmh)) return 25;
  return Math.min(BUS_NEAR.maxKmh, Math.max(BUS_NEAR.minKmh, speedKmh));
}
/** Seconds the bus needs for `meters` in a straight line: the road is longer than the line, and the bus goes at `speedKmh` (see speedForEta). */
export const etaSeconds = (meters: number, speedKmh: number | null | undefined): number => (meters * ROAD_FACTOR) / (speedForEta(speedKmh) / 3.6);

/**
 * The stops the bus is heading to: not reached yet, with a place on the map, and with at least one child of the check at them, in the order of the trip. Only the first few count for «in the
 * neighbourhood», and only the first for «thirty seconds» (a bus that only passes near a stop it will reach much later tells nobody).
 */
export function headingTo(stops: readonly LateStop[], children: readonly Pick<NearChild, 'stopId'>[]): Placed[] {
  const wanted = new Set(children.map((child) => child.stopId));
  return [...stops].sort((a, b) => a.seq - b.seq).filter((stop) => !stop.arrivedAt && wanted.has(stop.stopId)).filter(hasPlace).slice(0, BUS_NEAR.nextStops);
}

/** How close the bus is to one child's stop: `none`, `neighbourhood` (within the radius, one of the next stops) or `door` (the first of them, about thirty seconds away). */
export function nearOf(input: {position: Where; speedKmh: number | null | undefined; stops: readonly LateStop[]; children: readonly Pick<NearChild, 'stopId'>[]; stopId: string}): {state: 'none' | 'neighbourhood' | 'door'; meters: number; etaSec: number} | null {
  const ahead = headingTo(input.stops, input.children);
  const at = ahead.findIndex((stop) => stop.stopId === input.stopId);
  if (at < 0) return null;
  const meters = distanceM(input.position, ahead[at]);
  const seconds = etaSeconds(meters, input.speedKmh);
  const state = at === 0 && seconds <= BUS_NEAR.doorSeconds ? 'door' : meters <= BUS_NEAR.neighbourhoodM ? 'neighbourhood' : 'none';
  return {state, meters: Math.round(meters), etaSec: Math.round(seconds)};
}

/**
 * Who is to be told now. A child is told «in the neighbourhood» once, «about thirty seconds» once and «the bus has arrived» (it is within `BUS_NEAR.hereM` of his stop) once. A child
 * whose bus is already thirty seconds away, or already there, and who was never told the earlier ones is only told the last: the earlier ones would be told as the bus is leaving the stop.
 * `skip` marks those: they are written down and never sent afterwards.
 */
export function nearVerdicts(input: {position: Where; speedKmh: number | null | undefined; stops: readonly LateStop[]; children: readonly NearChild[]}): NearVerdict[] {
  const out: NearVerdict[] = [];
  for (const child of input.children) {
    const seen = child.seen ?? [];
    if (seen.includes('here')) continue;
    const near = nearOf({position: input.position, speedKmh: input.speedKmh, stops: input.stops, children: input.children, stopId: child.stopId});
    if (!near || near.state === 'none') continue;
    const base = {studentId: child.studentId, studentName: child.studentName, stopId: child.stopId, meters: near.meters, etaSec: near.etaSec};
    // At the stop: the first of the stops the bus is heading to, and within the radius.
    if (near.state === 'door' && near.meters <= BUS_NEAR.hereM) {
      if (!seen.includes('near')) out.push({...base, kind: 'near', skip: true});
      if (!seen.includes('door')) out.push({...base, kind: 'door', skip: true});
      out.push({...base, kind: 'here', skip: false});
      continue;
    }
    if (seen.includes('door')) continue;
    if (near.state === 'door') {
      if (!seen.includes('near')) out.push({...base, kind: 'near', skip: true});
      out.push({...base, kind: 'door', skip: false});
    } else if (!seen.includes('near')) out.push({...base, kind: 'near', skip: false});
  }
  return out;
}

// ---- where the bus was when the child got off ---------------------------------------------------------------------------------------------

export type PlaceFlag = 'at_school' | 'off_school' | 'at_stop';

/**
 * Where the bus was when a card was read at the end of a ride: to school, the child gets off at the school (the school's place is what the administrator or the owner saved), and the
 * answer says «at the school» within `schoolConfirmM`, «far from the school» beyond `schoolFarM`, and nothing in between; home, the child gets off at his own stop, and the answer says
 * «at his stop» within `stopConfirmM`. Without the place or without a recent position nothing is claimed.
 */
export function placeFlag(input: {direction: 'to_school' | 'from_school'; kind: 'board' | 'alight'; bus: Where | null; school: Where | null; stop: Where | null}): {flag: PlaceFlag | null; meters: number | null} {
  if (input.kind !== 'alight' || !input.bus) return {flag: null, meters: null};
  if (input.direction === 'to_school') {
    if (!input.school) return {flag: null, meters: null};
    const meters = Math.round(distanceM(input.bus, input.school));
    return {flag: meters <= BUS_NEAR.schoolConfirmM ? 'at_school' : meters > BUS_NEAR.schoolFarM ? 'off_school' : null, meters};
  }
  if (!input.stop) return {flag: null, meters: null};
  const meters = Math.round(distanceM(input.bus, input.stop));
  return {flag: meters <= BUS_NEAR.stopConfirmM ? 'at_stop' : null, meters};
}
