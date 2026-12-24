// School buses: telling parents the bus is late (docs/SCHOOL-BUS.md «A late bus»). The arithmetic is lib/bus-late.ts; this file reads the trip, the bus's newest position and what each parent
// was already told, and writes the notices.
//
// Nothing here runs by itself: the platform has no scheduled job, so the check is made from what already happens while a bus is out — the driver's phone sending a position, and a crew or office
// screen that has the trip open. It is limited to one check a minute for a trip (the claim on `late_checked_at` is one UPDATE, so two phones checking together make one check), and it
// never delays or fails the request that triggered it. (A parent's screen only reads: lib/bus-late-read.ts.)
import {BUS_LATE, lateBody} from './bus-rules.ts';
import {lateVerdicts} from './bus-late.ts';
import {freshPosition, loadLate} from './bus-late-read.ts';
import {sendTripNotice} from './bus-notify.ts';
import type {PushEnv} from './push.ts';

/**
 * Check one trip and tell the parents whose child's bus is late. At most one check a minute for a trip (a second caller finds the claim taken). Returns how many parents were told.
 * Never throws: a failure is logged and the next position tries again.
 */
export async function checkLate(db: D1Database, env: PushEnv, tenant: D1Database, input: {schoolId: string; tripId: string; nowMs: number}): Promise<number> {
  try {
    const nowIso = new Date(input.nowMs).toISOString();
    const claim = await db.prepare("UPDATE khotwa_bus_trips SET late_checked_at = ? WHERE id = ? AND school_id = ? AND status = 'open' AND breakdown_at = '' AND (late_checked_at = '' OR late_checked_at <= ?)")
      .bind(nowIso, input.tripId, input.schoolId, new Date(input.nowMs - BUS_LATE.checkEveryMs).toISOString()).run();
    if (!claim.meta.changes) return 0;
    const loaded = await loadLate(db, input.schoolId, input.tripId);
    if (!loaded) return 0;
    const late = loaded.stops.some((stop) => stop.plannedAt && !stop.arrivedAt);
    if (!late || !loaded.children.length) return 0;
    const position = await freshPosition(db, input.schoolId, input.tripId, input.nowMs);
    const verdicts = lateVerdicts({nowMs: input.nowMs, stops: loaded.stops, position, children: loaded.children, brokenDown: !!loaded.head.breakdown_at});
    let told = 0;
    for (const verdict of verdicts) {
      const result = await sendTripNotice(db, env, tenant, {
        schoolId: input.schoolId, tripId: input.tripId, studentId: verdict.studentId, studentName: verdict.studentName, kind: 'late', n: verdict.n, delayMin: verdict.lateByMin, nowIso,
        body: lateBody({studentName: verdict.studentName, busName: loaded.head.bus_name, expectedInMin: verdict.expectedInMin, lateByMin: verdict.lateByMin}),
      });
      if (result === 'sent') told += 1;
    }
    return told;
  } catch (error) {
    console.error('khotwa_bus_late_check_failed', error instanceof Error ? error.name : 'unknown');
    return 0;
  }
}

