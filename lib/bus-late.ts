// School buses: when the bus is late, and when it is expected (docs/SCHOOL-BUS.md «A late bus»). Pure: no database, no clock of its own. The caller gives the trip's stops with the
// usual time of each (written when the trip started), the newest position of the bus, the children who are still waiting, and what each parent was already told; this module says
// who is to be told now, and what to say.
//
// The expected time is approximate, on purpose: the straight line to the next stops, made longer by the same road factor and slowed to the same average speed that the route planner
// uses (lib/bus-planner.ts), plus a short wait at each stop on the way. It is worked out again from every position the driver's phone sends, so what the parent reads in the app
// follows the bus; the notice is a sentence at a moment and says «about».
import {AVERAGE_KMH, DWELL_SECONDS, ROAD_FACTOR, distanceM} from './bus-planner.ts';
import {BUS_LATE} from './bus-rules.ts';

const MINUTE = 60_000;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The moment of a clock time (HH:MM) on a school day (YYYY-MM-DD, Riyadh time) plus some minutes, as an ISO string. Empty when the day or the clock is not valid (a route with no time set). */
export function plannedAt(day: string, clock: string, addMin = 0): string {
  if (!DAY.test(day) || !CLOCK.test(clock)) return '';
  const base = Date.parse(`${day}T${clock}:00+03:00`);
  return Number.isFinite(base) ? new Date(base + Math.round(addMin) * MINUTE).toISOString() : '';
}

export type LateStop = {stopId: string; seq: number; lat: number | null; lng: number | null; arrivedAt: string; plannedAt: string};
export type Where = {lat: number; lng: number};

const hasPlace = (stop: LateStop): stop is LateStop & {lat: number; lng: number} => stop.lat !== null && stop.lng !== null && Number.isFinite(stop.lat) && Number.isFinite(stop.lng);

/**
 * Minutes until the bus is expected at `targetId`, from where it is now, through the stops it has not reached yet in the order of the trip. A stop with no place on the map (the
 * «no place» and «absent» stops of an automatic route) is not driven to and costs nothing. Null when the target has no place, has been reached, or is not on the trip.
 */
export function etaMinutes(from: Where, stops: readonly LateStop[], targetId: string): number | null {
  const ahead = [...stops].sort((a, b) => a.seq - b.seq).filter((stop) => !stop.arrivedAt);
  const targetAt = ahead.findIndex((stop) => stop.stopId === targetId);
  if (targetAt < 0) return null;
  const way = ahead.slice(0, targetAt + 1).filter(hasPlace);
  if (!way.length || way[way.length - 1].stopId !== targetId) return null;
  let minutes = 0;
  let here: Where = from;
  way.forEach((stop, index) => {
    minutes += (distanceM(here, stop) * ROAD_FACTOR / 1000 / AVERAGE_KMH) * 60;
    // The wait at a stop on the way (not at the stop he is waiting for).
    if (index < way.length - 1) minutes += DWELL_SECONDS / 60;
    here = stop;
  });
  return minutes;
}

/** A child the check is about: where he waits (to school) or is dropped (home), and what he has been told on this trip. */
export type LateChild = {studentId: string; studentName: string; stopId: string; told: {n: number; delayMin: number}[]; /** What the bus coming near has already told his parent on this trip (lib/bus-near.ts). */ seen?: ('near' | 'door' | 'here')[]};
export type LateVerdict = {studentId: string; studentName: string; stopId: string; n: 1 | 2; lateByMin: number; expectedInMin: number | null};

/** How late the bus is for a stop, in minutes, and when it is expected. Null when the stop has no usual time or has been reached. */
export function lateness(input: {nowMs: number; stops: readonly LateStop[]; stopId: string; position: Where | null}): {lateByMin: number; expectedInMin: number | null} | null {
  const stop = input.stops.find((candidate) => candidate.stopId === input.stopId);
  if (!stop || stop.arrivedAt || !stop.plannedAt) return null;
  const planned = Date.parse(stop.plannedAt);
  if (!Number.isFinite(planned)) return null;
  const expectedInMin = input.position ? etaMinutes(input.position, input.stops, input.stopId) : null;
  // Two kinds of proof the bus is late: its usual time for this stop has passed and it has not come (it is late by at least that long), or the way it still has to go ends after the usual time.
  const passed = (input.nowMs - planned) / MINUTE;
  const predicted = expectedInMin === null ? Number.NEGATIVE_INFINITY : (input.nowMs + expectedInMin * MINUTE - planned) / MINUTE;
  return {lateByMin: Math.max(passed, predicted), expectedInMin};
}

/**
 * Who is to be told now. A child is told when his bus is late by at least the threshold; told a second time only if it has grown by the step since the last notice, and never more
 * than the cap on one trip. `position` is the newest position only when it is fresh enough to count (the caller decides); without it the bus is called late only by the clock.
 * Nobody is told once the bus is reported broken down (that has its own notice), nobody whose stop has no usual time, and nobody when there is no recent position or the delay is
 * above the sanity ceiling (a trip started hours after its time).
 */
export function lateVerdicts(input: {nowMs: number; stops: readonly LateStop[]; position: Where | null; children: readonly LateChild[]; brokenDown: boolean}): LateVerdict[] {
  // Nobody is told without a recent position: the notice says when the bus is expected, and a phone that is not sending is not proof that a bus is out.
  if (input.brokenDown || !input.position) return [];
  const out: LateVerdict[] = [];
  for (const child of input.children) {
    if (child.told.length >= BUS_LATE.maxPerChild) continue;
    const found = lateness({nowMs: input.nowMs, stops: input.stops, stopId: child.stopId, position: input.position});
    if (!found || found.lateByMin < BUS_LATE.thresholdMin || found.lateByMin > BUS_LATE.maxLateMin) continue;
    const last = child.told.length ? Math.max(...child.told.map((row) => row.delayMin)) : null;
    if (last !== null && found.lateByMin - last < BUS_LATE.growStepMin) continue;
    out.push({studentId: child.studentId, studentName: child.studentName, stopId: child.stopId, n: child.told.length ? 2 : 1, lateByMin: Math.round(found.lateByMin), expectedInMin: found.expectedInMin === null ? null : Math.max(1, Math.round(found.expectedInMin))});
  }
  return out;
}

/** What a parent sees in the app for his child's bus right now: the same arithmetic as the notice, so the screen and the notice never disagree. Null when there is nothing to show. */
export function liveEstimate(input: {nowMs: number; stops: readonly LateStop[]; stopId: string; position: Where | null}): {expectedInMin: number | null; lateByMin: number} | null {
  const found = lateness(input);
  if (!found) return null;
  const lateByMin = found.lateByMin > BUS_LATE.maxLateMin ? 0 : Math.max(0, Math.round(found.lateByMin));
  const expectedInMin = found.expectedInMin === null ? null : Math.max(1, Math.round(found.expectedInMin));
  if (expectedInMin === null && lateByMin < BUS_LATE.thresholdMin) return null;
  return {expectedInMin, lateByMin};
}
