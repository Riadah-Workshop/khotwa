// School buses: reading where the bus was when a child got off (docs/SCHOOL-BUS.md «The parent's journey»). Read only; the arithmetic is lib/bus-near.ts, the row's flag is written by
// recordScan (lib/bus-trips.ts), and the notice is worded from that flag (lib/bus-rules.ts noticeBody).
import {BUS_NEAR} from './bus-rules.ts';
import type {Where} from './bus-late.ts';
import {placeFlag} from './bus-near.ts';
import type {PlaceFlag} from './bus-near.ts';

/**
 * When a child is marked as having got off, where was the bus? Reads the school's place (saved by the administrator or the owner) and the newest position of the trip's bus, and says «at the school»,
 * «far from the school» (to school) or «at his stop» (home), or nothing when it cannot tell: no place saved, no recent position, or a row that is not about this moment (a reader that sent it
 * minutes late). Never throws.
 */
export async function alightPlace(db: D1Database, input: {schoolId: string; tripId: string; direction: 'to_school' | 'from_school'; stop: Where | null; nowMs: number; occurredAtMs: number}): Promise<{flag: PlaceFlag | null; meters: number | null}> {
  const none = {flag: null, meters: null};
  try {
    // A row made minutes ago from a reader's memory is not about where the bus is now.
    if (!Number.isFinite(input.occurredAtMs) || Math.abs(input.nowMs - input.occurredAtMs) > BUS_NEAR.positionSec * 1000) return none;
    const live = await db.prepare('SELECT lat, lng, at FROM khotwa_bus_live WHERE trip_id = ? AND school_id = ?').bind(input.tripId, input.schoolId).first<{lat: number; lng: number; at: string}>();
    if (!live || Math.abs(input.nowMs - Date.parse(live.at)) > BUS_NEAR.positionSec * 1000) return none;
    let school: Where | null = null;
    if (input.direction === 'to_school') {
      const row = await db.prepare('SELECT school_lat, school_lng FROM khotwa_bus_settings WHERE school_id = ?').bind(input.schoolId).first<{school_lat: number | null; school_lng: number | null}>();
      if (row && row.school_lat !== null && row.school_lng !== null) school = {lat: row.school_lat, lng: row.school_lng};
    }
    return placeFlag({direction: input.direction, kind: 'alight', bus: {lat: live.lat, lng: live.lng}, school, stop: input.stop});
  } catch (error) {
    console.error('khotwa_bus_alight_place_failed', error instanceof Error ? error.name : 'unknown');
    return none;
  }
}
