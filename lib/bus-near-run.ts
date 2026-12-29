// School buses: telling parents the bus is in their neighbourhood, about thirty seconds away and at the stop, and checking where the bus was when a child got off (docs/SCHOOL-BUS.md «The parent's
// journey»). The arithmetic is lib/bus-near.ts; this file reads the trip and the school's place, and writes the notices.
//
// Nothing here runs by itself: the check is made from what already happens while a bus is out, every time the driver's phone sends a position (about every eleven seconds; a notice at «thirty
// seconds» needs a point at least that often). It never delays or fails the request that triggered it, and a parent is told each thing once (the row in `khotwa_bus_trip_notices` is the claim).
import {doorBody, hereBody, nearBody} from './bus-rules.ts';
import {etaMinutes} from './bus-late.ts';
import {freshPosition, loadLate} from './bus-late-read.ts';
import {nearVerdicts} from './bus-near.ts';
import {sendTripNotice, skipTripNotice} from './bus-notify.ts';
import type {PushEnv} from './push.ts';

/**
 * The bus has just sent a position (kept in `khotwa_bus_live`): tell the parents whose child's stop it is near. Returns how many parents were told. Never throws: a failure is logged and the next position tries again.
 */
export async function checkNear(db: D1Database, env: PushEnv, tenant: D1Database, input: {schoolId: string; tripId: string; nowMs: number}): Promise<number> {
  try {
    // The point the phone has just sent, as the server kept it (cleaned and checked), not as the request said it.
    const position = await freshPosition(db, input.schoolId, input.tripId, input.nowMs);
    if (!position) return 0;
    const loaded = await loadLate(db, input.schoolId, input.tripId);
    // A bus that broke down is not coming; nobody is told it is near.
    if (!loaded || loaded.head.breakdown_at || !loaded.children.length) return 0;
    const verdicts = nearVerdicts({position, speedKmh: position.speedKmh, stops: loaded.stops, children: loaded.children});
    if (!verdicts.length) return 0;
    const nowIso = new Date(input.nowMs).toISOString();
    const onBus = loaded.head.direction === 'from_school';
    let told = 0;
    for (const verdict of verdicts) {
      if (verdict.skip) {
        await skipTripNotice(db, {schoolId: input.schoolId, tripId: input.tripId, studentId: verdict.studentId, kind: verdict.kind === 'door' ? 'door' : 'near', nowIso, meters: verdict.meters, etaSec: verdict.etaSec});
        continue;
      }
      const expected = verdict.kind === 'near' ? etaMinutes(position, loaded.stops, verdict.stopId) : null;
      const result = await sendTripNotice(db, env, tenant, {
        schoolId: input.schoolId, tripId: input.tripId, studentId: verdict.studentId, studentName: verdict.studentName, kind: verdict.kind, n: 1, delayMin: 0, nowIso,
        meters: verdict.meters, etaSec: verdict.etaSec,
        body: verdict.kind === 'near'
          ? nearBody({studentName: verdict.studentName, busName: loaded.head.bus_name, expectedInMin: expected, onBus})
          : verdict.kind === 'door'
            ? doorBody({studentName: verdict.studentName, busName: loaded.head.bus_name, onBus})
            : hereBody({studentName: verdict.studentName, busName: loaded.head.bus_name, onBus}),
      });
      if (result === 'sent') told += 1;
    }
    return told;
  } catch (error) {
    console.error('khotwa_bus_near_check_failed', error instanceof Error ? error.name : 'unknown');
    return 0;
  }
}
