// School buses: where a child is picked up (docs/SCHOOL-BUS.md). The parent puts it on the map for his own child and agrees in so many words; the operator and the crew of the
// child's own bus read it, nobody else does, and the parent can take it away at any time (the row is deleted, not hidden). The rules about a place are in lib/bus-places.ts.
import {HOME_LABEL_MAX, cleanPlaceOf} from './bus-places.ts';
import type {BusProblem} from './bus-rules.ts';
import {cleanPlainText} from './plain-text.ts';

/** Bumped when the wording the parent agrees to changes, so older consents can be told apart. */
export const CONSENT_VERSION = 1;
export {HOME_LABEL_MAX};

export type HomeOut = {lat: number; lng: number; label: string; updatedAt: string};
type HomeRow = {student_id: string; lat: number; lng: number; label: string; updated_at: string};
const homeOut = (row: HomeRow): HomeOut => ({lat: row.lat, lng: row.lng, label: row.label, updatedAt: row.updated_at});

export async function homeOf(db: D1Database, schoolId: string, studentId: string): Promise<HomeOut | null> {
  const row = await db.prepare('SELECT student_id, lat, lng, label, updated_at FROM khotwa_bus_homes WHERE school_id = ? AND student_id = ?').bind(schoolId, studentId).first<HomeRow>();
  return row ? homeOut(row) : null;
}

/** The places of these children (the riders of some buses), by child. */
export async function homesOf(db: D1Database, schoolId: string, studentIds: readonly string[]): Promise<Map<string, HomeOut>> {
  const out = new Map<string, HomeOut>();
  const ids = [...new Set(studentIds)];
  for (let from = 0; from < ids.length; from += 50) {
    const chunk = ids.slice(from, from + 50);
    const rows = (await db.prepare(`SELECT student_id, lat, lng, label, updated_at FROM khotwa_bus_homes WHERE school_id = ? AND student_id IN (${chunk.map(() => '?').join(',')})`).bind(schoolId, ...chunk).all<HomeRow>()).results;
    for (const row of rows) out.set(row.student_id, homeOut(row));
  }
  return out;
}

/**
 * The parent puts his child's pick-up place on the map. `consent` must be true: the words he agreed to are on the screen, and this keeps when, from which number, and
 * which version of the words. The caller has already checked that the child is this parent's.
 */
export async function saveHome(db: D1Database, input: {schoolId: string; studentId: string; lat: unknown; lng: unknown; label: unknown; consent: unknown; phone: string; nowIso: string}): Promise<{ok: true; home: HomeOut} | {ok: false; problem: BusProblem}> {
  if (input.consent !== true) return {ok: false, problem: 'no_consent'};
  const place = cleanPlaceOf(input.lat, input.lng);
  if (!place) return {ok: false, problem: 'bad_place'};
  const label = cleanPlainText(input.label, HOME_LABEL_MAX * 2).replace(/\s+/g, ' ').trim().slice(0, HOME_LABEL_MAX);
  await db.prepare(
    `INSERT INTO khotwa_bus_homes(school_id, student_id, lat, lng, label, consent_at, consent_phone, consent_version, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, student_id) DO UPDATE SET lat = excluded.lat, lng = excluded.lng, label = excluded.label, consent_at = excluded.consent_at, consent_phone = excluded.consent_phone,
       consent_version = excluded.consent_version, updated_at = excluded.updated_at`,
  ).bind(input.schoolId, input.studentId, place.lat, place.lng, label, input.nowIso, input.phone, CONSENT_VERSION, input.nowIso).run();
  return {ok: true, home: {lat: place.lat, lng: place.lng, label, updatedAt: input.nowIso}};
}

/** The parent takes the place away: the row is deleted. */
export async function removeHome(db: D1Database, schoolId: string, studentId: string): Promise<void> {
  await db.prepare('DELETE FROM khotwa_bus_homes WHERE school_id = ? AND student_id = ?').bind(schoolId, studentId).run();
}
