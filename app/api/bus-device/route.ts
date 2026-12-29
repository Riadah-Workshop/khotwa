// A reader or camera fixed in a school bus sends what it read here (docs/SCHOOL-BUS.md).
//
//   POST  Authorization: Bearer KD1.<device id>.<secret>   {code, requestId, deviceAt?}
//
// There is no account and no session: the key identifies the device, and a device can do exactly one thing, send a child's card for the open trip of its own
// bus (the gateway lets this one path through without a session; this route checks the key). The key is shown once when the device is added and only its hash
// is kept, so a copy of the database cannot be used as a key. An entry reader only boards, an exit reader only leaves, and one in the middle for both toggles.
// A reader that was offline sends what it kept with `deviceAt` (when it was read): the row is written at that time and marked as uploaded late.
// Only a bus the operator set to «fixed readers» takes what a reader sends; a bus set to «the driver's phone» answers a reader `reader_scan_off`.
import {env} from 'cloudflare:workers';
import {runWithSchool, getTenantDb} from '../../../lib/school-tenancy';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {equalSecret} from '../../../lib/crypto-utils';
import {readDeviceKey, secretHash} from '../../../lib/bus-card';
import {BUS_PROBLEMS, firstName} from '../../../lib/bus-rules';
import type {BusProblem, ScanWish} from '../../../lib/bus-rules';
import {readBody, requestIdOf, resolveCard, statusOf} from '../../../lib/bus-http';
import {readByOf} from '../../../lib/bus-setup';
import {recordScan} from '../../../lib/bus-trips';
import {sendBusNotice} from '../../../lib/bus-notify';
import type {PushEnv} from '../../../lib/push';

export const dynamic = 'force-dynamic';
const E = env as unknown as PushEnv & {DB: D1Database; KHOTWA_SESSION_SECRET?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));
const WISH: Record<string, ScanWish> = {entry: 'board', exit: 'alight', toggle: 'toggle'};

type DeviceRow = {id: string; school_id: string; bus_id: string; name: string; mode: string; secret_hash: string; revoked_at: string; last_seen_at: string};

export async function POST(request: Request) {
  // The same answer for a key that does not exist, one that is wrong and one that was revoked: the device learns nothing about which.
  const refused = () => json({error: 'مفتاح الجهاز غير صالح', problem: 'not_allowed'}, 401);
  const key = readDeviceKey((request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''));
  if (!key) return refused();
  const device = await E.DB.prepare('SELECT id, school_id, bus_id, name, mode, secret_hash, revoked_at, last_seen_at FROM khotwa_bus_devices WHERE id = ?').bind(key.deviceId).first<DeviceRow>();
  if (!device || device.revoked_at || !equalSecret(await secretHash(key.secret), device.secret_hash)) return refused();
  const read = await readBody(request, 1500);
  if (!read.ok) return json({error: 'طلب غير صحيح', problem: 'bad_input'}, read.why === 'big' ? 413 : 400);
  const requestId = requestIdOf(read.body.requestId);
  if (!requestId) return fail('bad_input');
  try {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    // Once a minute is enough to tell the school the reader is alive.
    if (device.last_seen_at < new Date(nowMs - 60_000).toISOString()) await E.DB.prepare('UPDATE khotwa_bus_devices SET last_seen_at = ? WHERE id = ?').bind(nowIso, device.id).run();
    const trip = await E.DB.prepare("SELECT id FROM khotwa_bus_trips WHERE bus_id = ? AND school_id = ? AND status = 'open'").bind(device.bus_id, device.school_id).first<{id: string}>();
    if (!trip) return fail('no_open_trip');
    // A bus the operator set to read with the driver's phone takes nothing from a reader still hanging in it (the reader's own beep says no; the phone is the way).
    if ((await readByOf(E.DB, device.school_id, device.bus_id)) !== 'readers') return fail('reader_scan_off');
    // The gateway sets no school for this path, so the school's own records are opened here, for the school the key belongs to.
    return await runWithSchool({schoolId: device.school_id, role: 'bus_staff', identity: device.id}, async () => {
      const tenant = getTenantDb();
      const card = await resolveCard(E.DB, tenant, {secret: E.KHOTWA_SESSION_SECRET, schoolId: device.school_id, text: read.body.code});
      if (!card.ok) return fail(card.problem);
      const written = await recordScan(E.DB, {
        schoolId: device.school_id, tripId: trip.id, actor: {kind: 'device', id: device.id, name: device.name}, requestId, nowMs, student: card.student,
        wish: WISH[device.mode] ?? 'toggle', method: 'device', deviceAt: read.body.deviceAt,
      });
      if (!written.ok) return fail(written.problem);
      if (!written.duplicate) await sendBusNotice(E.DB, E, tenant, {schoolId: device.school_id, notice: written.notice, nowIso});
      // What the reader may show on its screen: which, and the first name only (it hangs in a bus full of other people's children).
      // `wrong` is a plain yes: a reader that can beep or turn red does so for a child who is on a bus that is not his (his bus and route are for the driver's screen, not for the bus's wall).
      return json({ok: true, duplicate: written.duplicate, kind: written.event.kind, name: firstName(written.event.studentName), at: written.event.occurredAt, ...(written.wrong ? {wrong: true} : {})});
    });
  } catch (error) {
    console.error('khotwa_bus_device_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
