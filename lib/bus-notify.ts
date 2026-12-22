// School buses: telling the parent (docs/SCHOOL-BUS.md). When a child boards or leaves, the parent whose number is on the child's record gets a notice in the
// inbox (the same inbox as the school's other notices, category «bus») and a push that says which of the two happened and nothing else (lib/push.ts).
//
// The notice is written by id from the event, so sending it twice is one notice. What happened to each row is kept in khotwa_bus_notices; a notice that
// could not be written is tried again later (sweepNotices), a few times and for a couple of hours, and never delays or fails the scan that caused it.
import {BUS_NOTICE_TITLE, NOTICE_RETRY, noticeBody} from './bus-rules.ts';
import type {Direction} from './bus-rules.ts';
import {busPush, pushPhone, sendPush} from './push.ts';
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
    let kind: 'board' | 'alight' | 'void' = event.kind;
    if (event.kind === 'void') {
      const voided = input.notice.voided;
      if (!voided) return null;
      const told = await db.prepare("SELECT 1 FROM khotwa_bus_notices WHERE event_id = ? AND status = 'sent'").bind(voided.id).first();
      if (!told) return null;
      kind = 'void';
    }
    const student = await tenant.prepare('SELECT phone FROM students WHERE id = ? AND active = 1').bind(event.studentId).first<{phone: string}>();
    const phone = pushPhone(student?.phone);
    if (!phone) {
      await remember(db, event.id, input.schoolId, 'no_parent', nowIso);
      return 'no_parent';
    }
    const school = await db.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(input.schoolId).first<{name: string}>();
    const id = `bus-${event.id}`;
    const body = noticeBody({kind, studentName: event.studentName, busName: input.notice.busName, stopName: event.stopName, occurredAt: event.occurredAt, voidedKind: input.notice.voided?.kind});
    await db.batch([
      db.prepare(
        `INSERT OR IGNORE INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
         VALUES(?, 'student', 'bus', ?, ?, ?, ?, ?, ?, ?, ?, 'bus_staff', ?, ?)`,
      ).bind(id, kind === 'void' ? 'important' : 'normal', BUS_NOTICE_TITLE, body, input.schoolId, school?.name ?? '', event.studentId, event.studentName, 'bus', BUS_NOTICE_TITLE, nowIso),
      db.prepare('INSERT OR IGNORE INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(id, `parent:${phone}`, nowIso),
    ]);
    await remember(db, event.id, input.schoolId, 'sent', nowIso);
    // The inbox is the record; the push only points at it and may fail without anyone being the wiser (a parent with no device costs nothing).
    await sendPush(env, [phone], busPush(kind === 'void' ? 'correction' : kind, id));
    return 'sent';
  } catch (error) {
    console.error('khotwa_bus_notice_failed', error instanceof Error ? error.name : 'unknown');
    try { await remember(db, event.id, input.schoolId, 'failed', nowIso); } catch { /* the sweep finds a row with no notice as well */ }
    return 'failed';
  }
}

type PendingRow = {
  id: string; kind: 'board' | 'alight' | 'void'; student_id: string; student_name: string; stop_name: string | null; occurred_at: string; actor_name: string; bus_name: string; route_name: string;
  direction: Direction; voids_event_id: string; voided_kind: string | null;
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
              (SELECT v.kind FROM khotwa_bus_events v WHERE v.id = e.voids_event_id) AS voided_kind
         FROM khotwa_bus_events e JOIN khotwa_bus_trips t ON t.id = e.trip_id LEFT JOIN khotwa_bus_notices n ON n.event_id = e.id
        WHERE e.school_id = ? AND e.kind IN ('board', 'alight', 'void') AND e.received_at > ? AND e.received_at < ? AND (n.event_id IS NULL OR (n.status = 'failed' AND n.attempts < ?))
        ORDER BY e.received_at LIMIT ?`,
    ).bind(schoolId, new Date(nowMs - NOTICE_RETRY.windowMs).toISOString(), new Date(nowMs - 30_000).toISOString(), NOTICE_RETRY.attempts, NOTICE_RETRY.perSweep).all<PendingRow>()).results;
    let told = 0;
    for (const row of rows) {
      const voidedKind = row.voided_kind === 'board' || row.voided_kind === 'alight' ? row.voided_kind : undefined;
      const result = await sendBusNotice(db, env, tenant, {
        schoolId, nowIso: new Date(nowMs).toISOString(),
        notice: {
          busName: row.bus_name, routeName: row.route_name, direction: row.direction, voided: row.kind === 'void' && voidedKind ? {id: row.voids_event_id, kind: voidedKind} : undefined,
          event: {id: row.id, kind: row.kind, studentId: row.student_id, studentName: row.student_name, stopId: '', stopName: row.stop_name ?? '', method: 'system', reason: '', flags: [], occurredAt: row.occurred_at, actorName: row.actor_name},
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
