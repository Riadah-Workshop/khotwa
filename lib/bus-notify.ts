// School buses: telling the parent (docs/SCHOOL-BUS.md). When a child boards or leaves, the parent whose number is on the child's record gets a notice in the
// inbox (the same inbox as the school's other notices, category «bus») and a push that says which of the two happened and nothing else (lib/push.ts).
//
// The notice is written by id from the event, so sending it twice is one notice. What happened to each row is kept in khotwa_bus_notices; a notice that
// could not be written is tried again later (sweepNotices), a few times and for a couple of hours, and never delays or fails the scan that caused it.
import {BUS_NOTICE_TITLE, NOTICE_RETRY, breakdownBody, noticeBody, reasonParts, splitFlags} from './bus-rules.ts';
import type {Direction} from './bus-rules.ts';
import {busPush, pushPhone, sendPush} from './push.ts';
import type {BusPushEvent} from './push.ts';
import type {PushEnv} from './push.ts';
import type {Noticeable} from './bus-trips.ts';

type Status = 'sent' | 'no_parent' | 'failed';

async function remember(db: D1Database, eventId: string, schoolId: string, status: Status, nowIso: string): Promise<void> {
  await db.prepare(
    `INSERT INTO khotwa_bus_notices(event_id, school_id, status, attempts, updated_at) VALUES(?, ?, ?, 1, ?)
     ON CONFLICT(event_id) DO UPDATE SET status = excluded.status, attempts = khotwa_bus_notices.attempts + 1, updated_at = excluded.updated_at`,
  ).bind(eventId, schoolId, status, nowIso).run();
}

/**
 * Tell the child's parent about this row. `tenant` is the school's own database (the parent's number is on the child's record). A boarding or a leaving is
 * announced; a row that takes one back is announced only if the parent was told of the first. Returns null when nothing is to be told (a «not riding today»,
 * a correction of something never announced). Never throws.
 */
export async function sendBusNotice(db: D1Database, env: PushEnv, tenant: D1Database, input: {schoolId: string; notice: Noticeable; nowIso?: string}): Promise<Status | null> {
  const {event} = input.notice;
  const nowIso = input.nowIso ?? new Date().toISOString();
  try {
    if (event.kind !== 'board' && event.kind !== 'alight' && event.kind !== 'void') return null;
    let kind: 'board' | 'alight' | 'void' | 'wrong' | 'void_wrong' = event.kind;
    // A boarding on a bus that is not the child's is not «he boarded»: the parent is told he tried the wrong bus and that the driver was told to take him off.
    if (event.kind === 'board' && event.flags.includes('not_on_route')) kind = 'wrong';
    if (event.kind === 'void') {
      const voided = input.notice.voided;
      if (!voided) return null;
      const told = await db.prepare("SELECT 1 FROM khotwa_bus_notices WHERE event_id = ? AND status = 'sent'").bind(voided.id).first();
      if (!told) return null;
      kind = voided.wrong ? 'void_wrong' : 'void';
    }
    const student = await tenant.prepare('SELECT phone FROM students WHERE id = ? AND active = 1').bind(event.studentId).first<{phone: string}>();
    const phone = pushPhone(student?.phone);
    if (!phone) {
      await remember(db, event.id, input.schoolId, 'no_parent', nowIso);
      return 'no_parent';
    }
    const school = await db.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(input.schoolId).first<{name: string}>();
    const id = `bus-${event.id}`;
    const body = noticeBody({kind, studentName: event.studentName, busName: input.notice.busName, stopName: event.stopName, occurredAt: event.occurredAt, voidedKind: input.notice.voided?.kind, method: event.method, flags: event.flags, schoolName: school?.name ?? ''});
    // A child who got off while the bus was far from the school is told at once and plainly, like a wrong bus.
    const offSchool = kind === 'alight' && event.flags.includes('off_school');
    await db.batch([
      db.prepare(
        `INSERT OR IGNORE INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
         VALUES(?, 'student', 'bus', ?, ?, ?, ?, ?, ?, ?, ?, 'bus_staff', ?, ?)`,
      ).bind(id, kind === 'void' || kind === 'wrong' || kind === 'void_wrong' || offSchool ? 'important' : 'normal', BUS_NOTICE_TITLE, body, input.schoolId, school?.name ?? '', event.studentId, event.studentName, 'bus', BUS_NOTICE_TITLE, nowIso),
      db.prepare('INSERT OR IGNORE INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(id, `parent:${phone}`, nowIso),
    ]);
    await remember(db, event.id, input.schoolId, 'sent', nowIso);
    // The inbox is the record; the push only points at it and may fail without anyone being the wiser (a parent with no device costs nothing).
    // The words on the lock screen name nobody: «got off at the school» is said only when the system confirmed it by where the bus was.
    const pushEvent: BusPushEvent = kind === 'void' || kind === 'void_wrong' ? 'correction' : offSchool ? 'offSchool' : kind === 'alight' && event.flags.includes('at_school') ? 'arrived' : kind;
    await sendPush(env, [phone], busPush(pushEvent, id));
    return 'sent';
  } catch (error) {
    console.error('khotwa_bus_notice_failed', error instanceof Error ? error.name : 'unknown');
    try { await remember(db, event.id, input.schoolId, 'failed', nowIso); } catch { /* the sweep finds a row with no notice as well */ }
    return 'failed';
  }
}

type PendingRow = {
  id: string; kind: 'board' | 'alight' | 'void'; student_id: string; student_name: string; stop_name: string | null; occurred_at: string; actor_name: string; bus_name: string; route_name: string;
  direction: Direction; voids_event_id: string; voided_kind: string | null; voided_flags: string | null; flags: string; reason: string; method: 'qr' | 'device' | 'manual';
};

/**
 * Rows of the last couple of hours whose notice was never written or failed, oldest first, a few at a time. Called while the driver's app is open, so a
 * parent is told within a minute or two even when the first try failed. Rows younger than half a minute are left alone: their own request is still sending.
 */
export async function sweepNotices(db: D1Database, env: PushEnv, tenant: D1Database, schoolId: string, nowMs: number): Promise<number> {
  try {
    const rows = (await db.prepare(
      `SELECT e.id, e.kind, e.student_id, e.student_name, e.occurred_at, e.actor_name, e.voids_event_id, t.bus_name, t.route_name, t.direction,
              (SELECT s.name FROM khotwa_bus_trip_stops s WHERE s.trip_id = e.trip_id AND s.stop_id = e.stop_id) AS stop_name,
              (SELECT v.kind FROM khotwa_bus_events v WHERE v.id = e.voids_event_id) AS voided_kind,
              (SELECT v.flags FROM khotwa_bus_events v WHERE v.id = e.voids_event_id) AS voided_flags, e.flags, e.reason, e.method
         FROM khotwa_bus_events e JOIN khotwa_bus_trips t ON t.id = e.trip_id LEFT JOIN khotwa_bus_notices n ON n.event_id = e.id
        WHERE e.school_id = ? AND e.kind IN ('board', 'alight', 'void') AND e.received_at > ? AND e.received_at < ? AND (n.event_id IS NULL OR (n.status = 'failed' AND n.attempts < ?))
        ORDER BY e.received_at LIMIT ?`,
    ).bind(schoolId, new Date(nowMs - NOTICE_RETRY.windowMs).toISOString(), new Date(nowMs - 30_000).toISOString(), NOTICE_RETRY.attempts, NOTICE_RETRY.perSweep).all<PendingRow>()).results;
    let told = 0;
    // A bus that broke down: a parent whose notice failed is told again while the trip is open (each is told once; the rows say who was).
    const broken = (await db.prepare("SELECT id FROM khotwa_bus_trips WHERE school_id = ? AND status = 'open' AND breakdown_at <> '' LIMIT 5").bind(schoolId).all<{id: string}>()).results;
    for (const trip of broken) told += await sendBreakdownNotices(db, env, tenant, {schoolId, tripId: trip.id, nowIso: new Date(nowMs).toISOString()});
    for (const row of rows) {
      const voidedKind = row.voided_kind === 'board' || row.voided_kind === 'alight' ? row.voided_kind : undefined;
      const result = await sendBusNotice(db, env, tenant, {
        schoolId, nowIso: new Date(nowMs).toISOString(),
        notice: {
          busName: row.bus_name, routeName: row.route_name, direction: row.direction,
          voided: row.kind === 'void' && voidedKind ? {id: row.voids_event_id, kind: voidedKind, wrong: splitFlags(row.voided_flags ?? '').includes('not_on_route') && reasonParts(row.reason).code === 'wrong_bus'} : undefined,
          event: {id: row.id, kind: row.kind, studentId: row.student_id, studentName: row.student_name, stopId: '', stopName: row.stop_name ?? '', method: row.method, reason: row.reason, flags: splitFlags(row.flags), occurredAt: row.occurred_at, actorName: row.actor_name},
        },
      });
      if (result === 'sent') told += 1;
    }
    return told;
  } catch (error) {
    console.error('khotwa_bus_sweep_failed', error instanceof Error ? error.name : 'unknown');
    return 0;
  }
}

// ---- a late bus and a broken-down bus ---------------------------------------------------------------------------------------------------

type TripNoticeResult = 'sent' | 'no_parent' | 'duplicate' | 'failed';

/**
 * Tell one child's parent something about the trip (the bus is late, the bus broke down). The row in khotwa_bus_trip_notices is claimed first: a second call for the same
 * child, kind and number finds it taken and sends nothing, so two checks running together tell a parent once. If writing the notice fails the claim is let go, so the next
 * check tries again. Never throws.
 */
export async function sendTripNotice(db: D1Database, env: PushEnv, tenant: D1Database, input: {
  schoolId: string; tripId: string; studentId: string; studentName: string; kind: 'late' | 'breakdown' | 'near' | 'door' | 'here'; n: 1 | 2; body: string; delayMin: number; nowIso: string;
  /** For «near», «door» and «here»: how far the bus was from the stop (metres) and how long it was expected to take (seconds), kept in the row. */
  meters?: number; etaSec?: number;
}): Promise<TripNoticeResult> {
  let claimed = false;
  try {
    const student = await tenant.prepare('SELECT phone FROM students WHERE id = ? AND active = 1').bind(input.studentId).first<{phone: string}>();
    const phone = pushPhone(student?.phone);
    const claim = await db.prepare('INSERT OR IGNORE INTO khotwa_bus_trip_notices(trip_id, student_id, kind, n, school_id, status, delay_min, sent_at, distance_m, eta_sec) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(input.tripId, input.studentId, input.kind, input.n, input.schoolId, phone ? 'sent' : 'no_parent', Math.max(0, Math.round(input.delayMin)), input.nowIso, Math.max(0, Math.round(input.meters ?? 0)), Math.max(0, Math.round(input.etaSec ?? 0))).run();
    if (!claim.meta.changes) return 'duplicate';
    claimed = true;
    if (!phone) return 'no_parent';
    const school = await db.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(input.schoolId).first<{name: string}>();
    const id = `bus-${input.kind}-${input.tripId}-${input.studentId}-${input.n}`.slice(0, 160);
    await db.batch([
      db.prepare(
        `INSERT OR IGNORE INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
         VALUES(?, 'student', 'bus', ?, ?, ?, ?, ?, ?, ?, ?, 'bus_staff', ?, ?)`,
      ).bind(id, input.kind === 'breakdown' || input.kind === 'door' || input.kind === 'here' ? 'important' : 'normal', BUS_NOTICE_TITLE, input.body, input.schoolId, school?.name ?? '', input.studentId, input.studentName, 'bus', BUS_NOTICE_TITLE, input.nowIso),
      db.prepare('INSERT OR IGNORE INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(id, `parent:${phone}`, input.nowIso),
    ]);
    const push: BusPushEvent = input.kind;
    await sendPush(env, [phone], busPush(push, id));
    return 'sent';
  } catch (error) {
    console.error('khotwa_bus_trip_notice_failed', error instanceof Error ? error.name : 'unknown');
    if (claimed) {
      try { await db.prepare('DELETE FROM khotwa_bus_trip_notices WHERE trip_id = ? AND student_id = ? AND kind = ? AND n = ?').bind(input.tripId, input.studentId, input.kind, input.n).run(); } catch { /* the next check finds the notice missing and tries again */ }
    }
    return 'failed';
  }
}

/**
 * Writes down that the «in your neighbourhood» notice of a child is not to be sent (his «about thirty seconds» notice came first, so the first would only arrive as the bus leaves). The row
 * is what the next check reads. Never throws.
 */
export async function skipTripNotice(db: D1Database, input: {schoolId: string; tripId: string; studentId: string; kind: 'near' | 'door'; nowIso: string; meters: number; etaSec: number}): Promise<void> {
  try {
    await db.prepare("INSERT OR IGNORE INTO khotwa_bus_trip_notices(trip_id, student_id, kind, n, school_id, status, delay_min, sent_at, distance_m, eta_sec) VALUES(?, ?, ?, 1, ?, 'skipped', 0, ?, ?, ?)")
      .bind(input.tripId, input.studentId, input.kind, input.schoolId, input.nowIso, Math.max(0, Math.round(input.meters)), Math.max(0, Math.round(input.etaSec))).run();
  } catch (error) {
    console.error('khotwa_bus_trip_notice_skip_failed', error instanceof Error ? error.name : 'unknown');
  }
}

/**
 * The crew pressed the breakdown button: tell the parent of every child who is still waiting for this bus or still on it (not a child who already got off, and not one who is
 * not riding today). Saying it again changes nothing for a parent who was told, and tries again for one whose notice failed, so the sweep may call it while the trip is open.
 * Returns how many parents were told by this call.
 */
export async function sendBreakdownNotices(db: D1Database, env: PushEnv, tenant: D1Database, input: {schoolId: string; tripId: string; nowIso: string}): Promise<number> {
  try {
    const trip = await db.prepare("SELECT bus_name, breakdown_at FROM khotwa_bus_trips WHERE id = ? AND school_id = ? AND breakdown_at <> ''").bind(input.tripId, input.schoolId).first<{bus_name: string; breakdown_at: string}>();
    if (!trip) return 0;
    // Each rider's last standing row decides: a void takes its target back, so the rows that count are those not voided and not voids themselves.
    const rows = (await db.prepare(
      `SELECT r.student_id, r.student_name,
              (SELECT e.kind FROM khotwa_bus_events e
                WHERE e.trip_id = r.trip_id AND e.student_id = r.student_id AND e.kind IN ('board', 'alight', 'skip')
                  AND NOT EXISTS (SELECT 1 FROM khotwa_bus_events v WHERE v.trip_id = e.trip_id AND v.kind = 'void' AND v.voids_event_id = e.id)
                ORDER BY e.occurred_at DESC, e.received_at DESC, e.id DESC LIMIT 1) AS last_kind,
              (SELECT 1 FROM khotwa_bus_trip_notices n WHERE n.trip_id = r.trip_id AND n.student_id = r.student_id AND n.kind = 'breakdown' AND n.n = 1) AS told
         FROM khotwa_bus_trip_riders r WHERE r.trip_id = ?`,
    ).bind(input.tripId).all<{student_id: string; student_name: string; last_kind: string | null; told: number | null}>()).results;
    let told = 0;
    for (const row of rows) {
      if (row.told || row.last_kind === 'alight' || row.last_kind === 'skip') continue;
      const result = await sendTripNotice(db, env, tenant, {
        schoolId: input.schoolId, tripId: input.tripId, studentId: row.student_id, studentName: row.student_name, kind: 'breakdown', n: 1, delayMin: 0, nowIso: input.nowIso,
        body: breakdownBody({studentName: row.student_name, busName: trip.bus_name, onBus: row.last_kind === 'board'}),
      });
      if (result === 'sent') told += 1;
    }
    return told;
  } catch (error) {
    console.error('khotwa_bus_breakdown_notices_failed', error instanceof Error ? error.name : 'unknown');
    return 0;
  }
}
