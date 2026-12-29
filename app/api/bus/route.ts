// The bus staff's API (docs/SCHOOL-BUS.md): the operator who sets the buses up and watches them, and the driver and the escort who run the trips.
//
//   GET                       today for this account: its buses with their routes, stops, riders and crew, and each route's trip of today (the operator also gets the
//                             devices, the staff and the open alerts)
//   GET ?live=1               the open trips (the crew's own, or all of the school's for the operator) with where each bus is now
//   GET ?trail=<id>           where one trip went (the operator, or the bus's own crew)
//   GET ?track=live|history|replay|ranking
//                             the operator's tracking (lib/bus-tracking.ts): the open trips with how they are driven, the trips of some days with their safe-driving scores, one
//                             trip replayed on the map, the drivers ranked (the operator only; a driver or an escort is refused)
//   GET ?trip=<id>            one trip as it stands now (riders and their status, who is due a check, what blocks closing, the log); also tells waiting parents
//   POST {op: ...}            the trip's steps (start, arrive, scan, manual, skip, void, rear-check, close, place, position, find), all for the crew; the operator may also
//                             enter, skip or take back a row; and the operator's own setting-up (buses, crew, routes, stops, riders, readers, cards, staff, alerts, the speed limit)
//
// Only bus staff sign in to this route (the gateway keeps every other role out and the staff in). The school is the signed session's, never the request's.
// A driver or an escort reaches only the buses they crew; the operator reaches every bus of the school and cannot start, scan or close a trip.
import {env} from 'cloudflare:workers';
import {inOffice, makerOf, ownsTransport, whoIsAsking} from '../../bus-who';
import type {Who} from '../../bus-who';
import {getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {addDays, firstSchoolDay, saudiNow} from '../../../lib/school-calendar';
import {loadHolidays} from '../../../lib/school-calendar-db';
import {activeStudentIds} from '../../../lib/parent-child';
import {BUS_LIMITS, BUS_PROBLEMS, KIND_LABELS, eventReason, isScanWish, runsTrips} from '../../../lib/bus-rules';
import type {BusProblem} from '../../../lib/bus-rules';
import {cardCode, readCode, tagCode} from '../../../lib/bus-card';
import {idOf, numberOf, readBody, refusalBody, requestIdOf, resolveCard, statusOf, textOf} from '../../../lib/bus-http';
import {
  addDevice, busesOfCrew, cardNonces, deleteBus, deleteRoute, deleteStop, loadSetup, orderStops, readByOf, removeRider, renewRearTag, replaceCard, revokeDevice, saveBus, saveRoute, saveStop, setCrew, setRider,
  setStopPlace,
} from '../../../lib/bus-setup';
import {arriveAtStop, closeTrip, openTripsOf, recordBreakdown, recordRearCheck, recordScan, recordSkip, startTrip, tripView, upcomingAbsences, voidEvent} from '../../../lib/bus-trips';
import {endLive, liveTrips, recordPing, trailOf} from '../../../lib/bus-live';
import {recordTrack} from '../../../lib/bus-track';
import {scoreTrip, setLimit, trackRead} from '../../../lib/bus-tracking';
import {scanOptionsOf, setScanOptions} from '../../../lib/bus-scan-options';
import {homesOf} from '../../../lib/bus-homes';
import type {Actor, Written} from '../../../lib/bus-trips';
import {sendBreakdownNotices, sendBusNotice, sweepNotices} from '../../../lib/bus-notify';
import {checkLate} from '../../../lib/bus-late-run';
import {checkNear} from '../../../lib/bus-near-run';
import {loadAlerts, resolveAlert} from '../../../lib/bus-school';
import {MAY_MANAGE, createBusAccount, deleteBusStaff, renameBusStaff, resendBusInvite, setBusStaffActive, setBusStaffLogin, setBusStaffPassword} from '../../../lib/bus-staff';
import {companyOf, setMonthlyFee, setSchoolPlace} from '../../../lib/bus-company';
import {dayPlan} from '../../../lib/bus-plan';
import {papersOf, paperKeys} from '../../../lib/bus-documents';
import {capabilityOf, companyOfSchool, linkedIdsOf, mayDo, schoolChoices, switchTarget} from '../../../lib/bus-companies';
import {moveBus, moveDriver, moveTargets} from '../../../lib/bus-move';
import type {Reach} from '../../../lib/bus-move';
import {busSwitchCookie, sessionRemembered} from '../../../lib/standalone-auth';
import type {StaffEnv} from '../../../lib/bus-staff';
import type {PushEnv} from '../../../lib/push';

export const dynamic = 'force-dynamic';
const E = env as unknown as StaffEnv & PushEnv & {DB: D1Database; BUCKET?: {delete(key: string): Promise<void>}; KHOTWA_SESSION_SECRET?: string; KHOTWA_PUBLIC_ORIGINS?: string};
const refuse = problemResponder(json, BUS_PROBLEMS);
/** A name search needs at least this many letters. */
const MIN_SEARCH = 3;
const fail = (problem: BusProblem) => refuse(problem, statusOf(problem));

const actorOf = (who: Who): Actor => ({kind: 'account', id: who.accountId, name: `${who.name} (${KIND_LABELS[who.kind].ar})`});

/** The bus of a trip, and whether it is open, when this account may work on it: the operator on any trip of the school, the crew on their own buses. */
async function reachTrip(who: Who, tripId: string): Promise<{ok: true; busId: string; open: boolean} | {ok: false; problem: BusProblem}> {
  if (!tripId) return {ok: false, problem: 'not_found'};
  const trip = await E.DB.prepare('SELECT bus_id, status FROM khotwa_bus_trips WHERE id = ? AND school_id = ?').bind(tripId, who.schoolId).first<{bus_id: string; status: string}>();
  if (!trip) return {ok: false, problem: 'not_found'};
  if (!inOffice(who) && !(await busesOfCrew(E.DB, who.schoolId, who.accountId)).includes(trip.bus_id)) return {ok: false, problem: 'not_crew'};
  return {ok: true, busId: trip.bus_id, open: trip.status === 'open'};
}

/** The staff list with the accounts that are a company's people working here marked: they are managed from the person's own account (lib/bus-companies.ts). */
async function markLinks<T extends {accountId: string}>(staff: T[], schoolId: string): Promise<(T & {linked: boolean})[]> {
  const linked = await linkedIdsOf(E.DB, schoolId);
  return staff.map((member) => ({...member, linked: linked.has(member.accountId)}));
}

/** The schools this person may move buses and drivers between: the ones he works in (his company's), or every school of the company for the system administrator (null). */
async function reachOf(who: Who): Promise<Reach> {
  return who.admin ? null : new Set((await schoolChoices(E.DB, who.accountId)).map((choice) => choice.schoolId));
}

/** Files of papers that were deleted with a row: they go from the bucket (a stray one is never read: nothing points at it). */
async function dropFiles(keys: readonly string[]): Promise<void> {
  for (const key of keys) { try { await E.BUCKET?.delete(key); } catch (error) { console.warn('khotwa_bus_document_file_kept', error instanceof Error ? error.name : 'unknown'); } }
}

/** A company's person opens another school he works in: the session becomes that school's account, with the version of his own account. */
async function switchSchool(request: Request, who: Who, body: Body): Promise<Response> {
  const secret = E.KHOTWA_SESSION_SECRET;
  if (!secret) return fail('busy');
  if (who.admin) return fail('not_allowed');
  const target = await switchTarget(E.DB, {fromAccountId: who.accountId, schoolId: body.schoolId});
  if (!target) return fail('not_allowed');
  const response = json({ok: true, schoolId: target.schoolId});
  response.headers.set('Set-Cookie', await busSwitchCookie(secret, {e: target.email, uid: target.accountId, sid: target.schoolId, ver: target.version}, sessionRemembered(request)));
  return response;
}

// ---- reading ---------------------------------------------------------------------------------------------------------------------------

export async function GET(request: Request) {
  const who = await whoIsAsking(E.DB);
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const nowMs = Date.now();
    const url = new URL(request.url);
    // Tracking and the safe-driving score of every bus are the transport manager's (and the system administrator's inside the school); a crew member sees only his own bus on the map.
    if (url.searchParams.has('track')) {
      if (!inOffice(who)) return fail('not_allowed');
      const answer = await trackRead(E.DB, {schoolId: who.schoolId, params: url.searchParams, nowMs, today: saudiNow(new Date(nowMs)).day});
      if (answer) return json(answer.body, answer.status);
    }
    if (url.searchParams.get('live')) {
      const own = inOffice(who) ? null : await busesOfCrew(E.DB, who.schoolId, who.accountId);
      return json({live: await liveTrips(E.DB, who.schoolId, own, nowMs), now: new Date(nowMs).toISOString()});
    }
    const trailId = url.searchParams.get('trail');
    if (trailId) {
      const reach = await reachTrip(who, idOf(trailId));
      if (!reach.ok) return fail(reach.problem);
      const trail = await trailOf(E.DB, who.schoolId, idOf(trailId));
      return trail ? json({trail, now: new Date(nowMs).toISOString()}) : fail('not_found');
    }
    // The route of a day for an auto route (lib/bus-plan.ts): who rides, where the bus stops and in what order. The office reads any route of the school, the crew their own buses'.
    const planOf = url.searchParams.get('plan');
    if (planOf) {
      const routeId = idOf(planOf);
      if (!(await mayTouchBus(who, await busOfRoute(who, routeId)))) return fail('not_crew');
      const today = saudiNow(new Date(nowMs)).day;
      const day = url.searchParams.get('day') === 'next' ? firstSchoolDay(addDays(today, 1), await loadHolidays(E.DB)) ?? addDays(today, 1) : today;
      const plan = await dayPlan(E.DB, {schoolId: who.schoolId, routeId, day});
      return plan ? json({day: plan, today, now: new Date(nowMs).toISOString()}) : fail('not_found');
    }
    // The office's alerts alone, cheap enough for a page that is left open to ask every half minute: it reloads itself only when the list changed.
    if (url.searchParams.get('alerts')) {
      if (!inOffice(who)) return fail('not_allowed');
      return json({alerts: (await loadAlerts(E.DB, who.schoolId, {open: 50})).open, now: new Date(nowMs).toISOString()});
    }
    const tripId = url.searchParams.get('trip');
    if (tripId) {
      const reach = await reachTrip(who, idOf(tripId));
      if (!reach.ok) return fail(reach.problem);
      // A parent whose notice did not go out is told again while somebody has the trip open.
      if (reach.open) {
        await sweepNotices(E.DB, E, getTenantDb(), who.schoolId, nowMs);
        // A bus that is late is noticed while somebody has its trip open as well as when its phone sends a position (at most once a minute for a trip).
        await checkLate(E.DB, E, getTenantDb(), {schoolId: who.schoolId, tripId: idOf(tripId), nowMs});
      }
      const trip = await tripView(E.DB, who.schoolId, idOf(tripId), nowMs);
      if (!trip) return fail('not_found');
      // Where the children still to be picked up live, for the map and the directions: only while the trip is open, and only for the operator and this bus's crew (reachTrip).
      const homes = trip.status === 'open' ? await homesOf(E.DB, who.schoolId, trip.riders.map((rider) => rider.studentId)) : new Map<string, {lat: number; lng: number; label: string}>();
      return json({trip, homes: Object.fromEntries([...homes].map(([id, home]) => [id, {lat: home.lat, lng: home.lng, label: home.label}])), now: new Date(nowMs).toISOString()});
    }
    const day = saudiNow(new Date(nowMs)).day;
    const operator = inOffice(who);
    const mine = operator ? null : await busesOfCrew(E.DB, who.schoolId, who.accountId);
    const setup = await loadSetup(E.DB, who.schoolId, mine, operator);
    const marks = setup.buses.map(() => '?').join(',') || "''";
    const trips = (await E.DB.prepare(`SELECT id, route_id, bus_id, status, started_at, closed_at FROM khotwa_bus_trips WHERE school_id = ? AND service_date = ? AND bus_id IN (${marks})`)
      .bind(who.schoolId, day, ...setup.buses.map((bus) => bus.id)).all<{id: string; route_id: string; bus_id: string; status: string; started_at: string; closed_at: string}>()).results;
    const school = (await E.DB.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(who.schoolId).first<{name: string}>())?.name ?? '';
    // Where each child is picked up, when his parent has put it on the map: the operator and the crew of his own bus read it (the setup is already limited to those buses).
    const homes = await homesOf(E.DB, who.schoolId, setup.buses.flatMap((bus) => bus.routes.flatMap((route) => route.riders.map((rider) => rider.studentId))));
    const next = firstSchoolDay(addDays(day, 1), await loadHolidays(E.DB)) ?? addDays(day, 1);
    const buses = setup.buses.map((bus) => ({
      ...bus,
      // The readers and the sticker's number are the operator's to see; a driver sees his buses, routes and the children on them.
      devices: operator ? bus.devices : [],
      routes: bus.routes.map((route) => {
        const trip = trips.find((row) => row.route_id === route.id);
        return {
          ...route,
          riders: route.riders.map((rider) => ({...rider, home: homes.get(rider.studentId) ? {lat: homes.get(rider.studentId)!.lat, lng: homes.get(rider.studentId)!.lng, label: homes.get(rider.studentId)!.label} : null})),
          trip: trip ? {id: trip.id, status: trip.status, startedAt: trip.started_at, closedAt: trip.closed_at} : null,
        };
      }),
    }));
    return json({
      // `schools` are the schools this person can switch to (a transport company's people work in several; empty for everybody else), `transportCompany` the name of the school's transport company ('' = none), `denied` the actions the owner switched off.
      me: {name: who.name, kind: who.kind, kindLabel: KIND_LABELS[who.kind].ar, runsTrips: runsTrips(who.kind), owns: ownsTransport(who), denied: who.denied, ...(who.admin ? {admin: true} : {})}, school, day, now: new Date(nowMs).toISOString(), buses,
      schools: who.admin ? [] : await schoolChoices(E.DB, who.accountId), moveTo: operator ? await moveTargets(E.DB, who.schoolId, await reachOf(who)) : [], transportCompany: (await companyOfSchool(E.DB, who.schoolId))?.name ?? '',
      // The office also gets the school's transport settings (the monthly fee, the school's place) and how many of its buses' and drivers' papers are expired, ending soon or missing.
      scanOptions: operator ? await scanOptionsOf(E.DB, who.schoolId) : null,
      company: operator ? await companyOf(E.DB, who.schoolId) : null, papers: operator ? (await papersOf(E.DB, who.schoolId, day)).totals : null,
      staff: operator ? await markLinks(setup.staff, who.schoolId) : setup.staff, alerts: operator ? (await loadAlerts(E.DB, who.schoolId, {open: 50})).open : [],
      // The children who will not ride today or on the next school day because their parent sent an absence excuse: their names and days, never the reason.
      absences: {today: day, next, list: await upcomingAbsences(E.DB, who.schoolId, setup.buses.map((bus) => bus.id), [day, next])},
    });
  } catch (error) {
    console.error('khotwa_bus_read_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر تحميل بيانات الباصات', problem: 'busy'}, 503);
  }
}

// ---- writing ---------------------------------------------------------------------------------------------------------------------------

type Body = Record<string, unknown>;

/** The answer to a step that wrote a row: the row, and the trip as it now stands. A row that was already written (the same request again) says so. */
async function answerWritten(who: Who, tripId: string, written: Written, nowMs: number): Promise<Response> {
  if (!written.ok) return fail(written.problem);
  // The parent is told after the row is saved; a notice that cannot be sent never fails the scan (the sweep tries again).
  if (!written.duplicate) await sendBusNotice(E.DB, E, getTenantDb(), {schoolId: who.schoolId, notice: written.notice});
  // A boarding on a bus that is not the child's is answered with who he is and where he belongs, so the driver's screen can say «this child is not on your route» before the bus moves.
  return json({ok: true, duplicate: written.duplicate, event: written.event, ...(written.wrong ? {wrongBus: written.wrong} : {}), trip: await tripView(E.DB, who.schoolId, tripId, nowMs)});
}

/** A child of the school by id: active, and (for the trip's own list) on it. */
async function schoolStudent(studentId: string): Promise<{id: string; name: string; grade: string; classroom: string} | null> {
  if (!studentId) return null;
  return getTenantDb().prepare('SELECT id, name, grade, classroom FROM students WHERE id = ? AND active = 1').bind(studentId).first<{id: string; name: string; grade: string; classroom: string}>();
}

/** The steps of a trip. `kind` says who may take them: the crew of the bus, or also the operator. */
async function tripStep(who: Who, body: Body, nowMs: number): Promise<Response> {
  const op = textOf(body.op, 20);
  const crewOnly = op === 'start' || op === 'arrive' || op === 'scan' || op === 'rear-check' || op === 'close' || op === 'place' || op === 'position' || op === 'track';
  if (crewOnly && !runsTrips(who.kind)) return fail('not_allowed');
  const actor = actorOf(who);
  const tripId = idOf(body.tripId);
  const common = {schoolId: who.schoolId, actor, nowMs};

  if (op === 'start') {
    const routeId = idOf(body.routeId);
    const route = routeId ? await E.DB.prepare('SELECT bus_id FROM khotwa_bus_routes WHERE id = ? AND school_id = ?').bind(routeId, who.schoolId).first<{bus_id: string}>() : null;
    if (!route) return fail('not_found');
    if (!(await busesOfCrew(E.DB, who.schoolId, who.accountId)).includes(route.bus_id)) return fail('not_crew');
    const started = await startTrip(E.DB, {schoolId: who.schoolId, routeId, actor, day: saudiNow(new Date(nowMs)).day, nowIso: new Date(nowMs).toISOString()});
    if (!started.ok) return fail(started.problem);
    return json({ok: true, created: started.created, trip: await tripView(E.DB, who.schoolId, started.tripId, nowMs)});
  }

  const reach = await reachTrip(who, tripId);
  if (!reach.ok) return fail(reach.problem);

  if (op === 'arrive') {
    const stopId = idOf(body.stopId);
    const lat = numberOf(body.lat);
    const lng = numberOf(body.lng);
    const place = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? {lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5} : null;
    const done = await arriveAtStop(E.DB, {schoolId: who.schoolId, tripId, stopId, actor, nowIso: new Date(nowMs).toISOString(), place});
    return done.ok ? json({ok: true, arrivedAt: done.arrivedAt, trip: await tripView(E.DB, who.schoolId, tripId, nowMs)}) : fail(done.problem);
  }

  if (op === 'scan') {
    const requestId = requestIdOf(body.requestId);
    if (!requestId) return fail('bad_input');
    const wish = body.wish === undefined ? 'toggle' : body.wish;
    if (!isScanWish(wish)) return fail('bad_input');
    // A bus that reads with fixed readers takes no child scanned with the phone (the hand entry is the way when a reader breaks).
    if ((await readByOf(E.DB, who.schoolId, reach.busId)) === 'readers') return fail('phone_scan_off');
    const card = await resolveCard(E.DB, getTenantDb(), {secret: E.KHOTWA_SESSION_SECRET, schoolId: who.schoolId, text: body.code});
    if (!card.ok) return fail(card.problem);
    return answerWritten(who, tripId, await recordScan(E.DB, {...common, tripId, requestId, student: card.student, wish, method: 'qr', deviceAt: body.deviceAt, stopId: idOf(body.stopId) || undefined}), nowMs);
  }

  if (op === 'manual' || op === 'skip' || op === 'void') {
    const requestId = requestIdOf(body.requestId);
    if (!requestId) return fail('bad_input');
    const reason = eventReason(op === 'manual' ? 'manual' : op === 'skip' ? 'skip' : 'void', body.reason, body.note);
    if (!reason.ok) return fail(reason.problem);
    if (op === 'void') return answerWritten(who, tripId, await voidEvent(E.DB, {...common, tripId, requestId, eventId: idOf(body.eventId), reason: reason.reason}), nowMs);
    const student = await schoolStudent(idOf(body.studentId));
    if (!student) return fail('no_student');
    if (op === 'skip') return answerWritten(who, tripId, await recordSkip(E.DB, {...common, tripId, requestId, student, reason: reason.reason}), nowMs);
    const wish = body.wish === undefined ? 'toggle' : body.wish;
    if (!isScanWish(wish)) return fail('bad_input');
    return answerWritten(who, tripId, await recordScan(E.DB, {...common, tripId, requestId, student, wish, method: 'manual', reason: reason.reason, stopId: idOf(body.stopId) || undefined}), nowMs);
  }

  if (op === 'rear-check') {
    if (!E.KHOTWA_SESSION_SECRET) return fail('busy');
    const code = await readCode(E.KHOTWA_SESSION_SECRET, body.code);
    if (!code || code.type !== 'tag') return fail('bad_code');
    if (code.schoolId !== who.schoolId) return fail('other_school');
    const done = await recordRearCheck(E.DB, {schoolId: who.schoolId, tripId, busId: code.busId, version: code.version, actor, nowIso: new Date(nowMs).toISOString()});
    return done.ok ? json({ok: true, at: done.at, trip: await tripView(E.DB, who.schoolId, tripId, nowMs)}) : fail(done.problem);
  }

  if (op === 'close') {
    const done = await closeTrip(E.DB, {schoolId: who.schoolId, tripId, actor, nowMs});
    if (!done.ok) return json({error: BUS_PROBLEMS[done.problem], problem: done.problem, problems: done.problems ?? [], trip: await tripView(E.DB, who.schoolId, tripId, nowMs)}, statusOf(done.problem));
    // The trip's safe-driving figures are kept before its live row goes; a failure here, like one to clean up, never undoes a close.
    try { await scoreTrip(E.DB, who.schoolId, tripId, nowMs); } catch (error) { console.error('khotwa_bus_score_failed', error instanceof Error ? error.name : 'unknown'); }
    // The bus is no longer shown anywhere once its trip is over.
    try { await endLive(E.DB, who.schoolId, tripId, nowMs); } catch (error) { console.error('khotwa_bus_live_end_failed', error instanceof Error ? error.name : 'unknown'); }
    return json({ok: true, trip: done.trip});
  }

  if (op === 'find') {
    // A child who is not on the list and has no card: the driver looks him up by name (a few letters, a few results), then enters him by hand with a reason.
    const query = textOf(body.q, 60).replace(/[%_\\]/g, '').trim();
    if (query.length < MIN_SEARCH || !reach.open) return json({students: []});
    const rows = (await getTenantDb().prepare("SELECT id, name, grade, classroom FROM students WHERE active = 1 AND name LIKE ? ORDER BY name LIMIT 8").bind(`%${query}%`).all<{id: string; name: string; grade: string; classroom: string}>()).results;
    return json({students: rows});
  }

  if (op === 'position') {
    // The crew's phone says where the bus is. A point that is too soon, too vague or too old is acknowledged and dropped; only an open trip of this bus takes one.
    const at = typeof body.at === 'string' ? body.at.slice(0, 40) : undefined;
    const kept = await recordPing(E.DB, {
      schoolId: who.schoolId, tripId, actorId: who.accountId, nowMs,
      raw: {lat: numberOf(body.lat), lng: numberOf(body.lng), speed: numberOf(body.speed), heading: numberOf(body.heading), accuracy: numberOf(body.accuracy), at},
    });
    // A new position is the moment to ask whether the bus is late (it never fails or slows the answer: the check is one claim a minute and catches its own errors).
    if (kept.ok && kept.kept) await checkLate(E.DB, E, getTenantDb(), {schoolId: who.schoolId, tripId, nowMs});
    // ...and whether it has reached a child's neighbourhood or is about thirty seconds from his stop (every point; a parent is told each once).
    if (kept.ok && kept.kept) await checkNear(E.DB, E, getTenantDb(), {schoolId: who.schoolId, tripId, nowMs});
    return kept.ok ? json({ok: true, kept: kept.kept}) : fail(kept.problem);
  }

  if (op === 'track') {
    // The crew's phone sends the points it recorded (about one a second) in a batch. They are kept as the path of the trip; the newest one feeds the live row and the checks that
    // a position feeds (late, near), exactly as a `position` does. A batch for a trip that closed a little while ago is kept too (the phone had no signal).
    const stored = await recordTrack(E.DB, {schoolId: who.schoolId, tripId, raw: body.points, nowMs});
    if (!stored.ok) return fail(stored.problem);
    // `live` says whether the trip is still open: the phone stops recording when it is not (a trip closed by someone else), whatever became of this batch's newest point.
    const live = stored.open;
    if (stored.open && stored.newest) {
      const newest = stored.newest;
      const kept = await recordPing(E.DB, {
        schoolId: who.schoolId, tripId, actorId: who.accountId, nowMs,
        raw: {lat: newest.lat, lng: newest.lng, speed: newest.kmh === null ? undefined : newest.kmh / 3.6, heading: newest.heading ?? undefined, accuracy: newest.acc ?? undefined, at: new Date(newest.at).toISOString()},
      });
      if (kept.ok && kept.kept) {
        await checkLate(E.DB, E, getTenantDb(), {schoolId: who.schoolId, tripId, nowMs});
        await checkNear(E.DB, E, getTenantDb(), {schoolId: who.schoolId, tripId, nowMs});
      }
    }
    return json({ok: true, kept: stored.kept, live});
  }

  if (op === 'breakdown') {
    // The bus broke down: the crew of this bus or the operations manager says so. Parents of the children still waiting or still on the bus are told that a replacement is on its way.
    const done = await recordBreakdown(E.DB, {...common, tripId});
    if (!done.ok) return fail(done.problem);
    await sendBreakdownNotices(E.DB, E, getTenantDb(), {schoolId: who.schoolId, tripId, nowIso: new Date(nowMs).toISOString()});
    return json({ok: true, at: done.at, already: done.already, trip: await tripView(E.DB, who.schoolId, tripId, nowMs)});
  }

  if (op === 'place') {
    const lat = numberOf(body.lat);
    const lng = numberOf(body.lng);
    if (lat === undefined || lng === undefined) return fail('bad_input');
    const stopId = idOf(body.stopId);
    if (!stopId || !(await E.DB.prepare('SELECT 1 AS yes FROM khotwa_bus_trip_stops WHERE trip_id = ? AND stop_id = ?').bind(tripId, stopId).first())) return fail('not_found');
    const done = await setStopPlace(E.DB, who.schoolId, stopId, lat, lng);
    return done.ok ? json({ok: true}) : fail(done.problem);
  }
  return refuse('bad_input');
}

// ---- setting up --------------------------------------------------------------------------------------------------------------------------

/** May this account change this bus's routes and stops: the operator, or the bus's own crew. */
async function mayTouchBus(who: Who, busId: string): Promise<boolean> {
  if (!busId) return false;
  if (inOffice(who)) return !!(await E.DB.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(busId, who.schoolId).first());
  return (await busesOfCrew(E.DB, who.schoolId, who.accountId)).includes(busId);
}
const busOfRoute = async (who: Who, routeId: string): Promise<string> => (routeId ? (await E.DB.prepare('SELECT bus_id FROM khotwa_bus_routes WHERE id = ? AND school_id = ?').bind(routeId, who.schoolId).first<{bus_id: string}>())?.bus_id ?? '' : '');
const routeOfStop = async (who: Who, stopId: string): Promise<string> => (stopId ? (await E.DB.prepare('SELECT route_id FROM khotwa_bus_stops WHERE id = ? AND school_id = ?').bind(stopId, who.schoolId).first<{route_id: string}>())?.route_id ?? '' : '');
const done = (result: {ok: true} | {ok: false; problem: BusProblem}, extra: Record<string, unknown> = {}): Response => (result.ok ? json({ok: true, ...extra}) : fail(result.problem));

/**
 * The stops and the children of a route are the crew's to keep up to date as they drive it (a new stop with its place from the phone, a child put on a stop by
 * scanning his card there); everything else about the buses is the operator's. Returns null when `op` is not a setting-up step.
 */
async function setupStep(who: Who, body: Body): Promise<Response | null> {
  const op = textOf(body.op, 24);
  const operator = inOffice(who);
  const secret = E.KHOTWA_SESSION_SECRET;

  // -- the crew's and the operator's
  if (op === 'save-stop') {
    const stopId = idOf(body.id);
    const routeId = stopId ? await routeOfStop(who, stopId) : idOf(body.routeId);
    if (!(await mayTouchBus(who, await busOfRoute(who, routeId)))) return fail('not_crew');
    const saved = await saveStop(E.DB, {schoolId: who.schoolId, id: stopId || undefined, routeId, name: body.name, plannedTime: body.plannedTime, lat: body.lat, lng: body.lng});
    return saved.ok ? json({ok: true, id: saved.id}) : fail(saved.problem);
  }
  if (op === 'order-stops') {
    const routeId = idOf(body.routeId);
    if (!(await mayTouchBus(who, await busOfRoute(who, routeId)))) return fail('not_crew');
    return done(await orderStops(E.DB, who.schoolId, routeId, Array.isArray(body.ids) ? body.ids.slice(0, BUS_LIMITS.stopsPerRoute) : []));
  }
  if (op === 'set-rider') {
    const routeId = idOf(body.routeId);
    if (!(await mayTouchBus(who, await busOfRoute(who, routeId)))) return fail('not_crew');
    // The operator picks the child by name (find-student); a driver puts a child on a stop only by scanning his card, so he never browses the school's students.
    let student: {id: string; name: string; grade: string; classroom: string} | null = null;
    if (typeof body.code === 'string') {
      const card = await resolveCard(E.DB, getTenantDb(), {secret, schoolId: who.schoolId, text: body.code});
      if (!card.ok) return fail(card.problem);
      student = card.student;
    } else if (operator) student = await schoolStudent(idOf(body.studentId));
    if (!student) return fail('no_student');
    const saved = await setRider(E.DB, {schoolId: who.schoolId, actor: who.accountId, routeId, stopId: idOf(body.stopId) || undefined, both: body.both === true, student});
    return saved.ok ? json({ok: true, id: saved.id, alsoOther: saved.alsoOther, student: {id: student.id, name: student.name}}) : fail(saved.problem);
  }
  if (!operator) return null;

  // -- the operator's alone
  switch (op) {
    case 'save-bus': {
      const saved = await saveBus(E.DB, {schoolId: who.schoolId, actor: who.accountId, id: idOf(body.id) || undefined, name: body.name, plate: body.plate, capacity: body.capacity, active: body.active, make: body.make, type: body.type, readBy: body.readBy});
      return saved.ok ? json({ok: true, id: saved.id}) : fail(saved.problem);
    }
    case 'set-scan-options': {
      // Which codes the buses read besides the bus card: the child's school barcode, on or off (lib/bus-scan-options.ts).
      const saved = await setScanOptions(E.DB, {schoolId: who.schoolId, schoolBarcode: body.schoolBarcode, actorId: who.accountId, actorName: who.name, nowIso: new Date().toISOString()});
      return saved.ok ? json({ok: true, options: saved.options}) : fail(saved.problem);
    }
    case 'set-speed-limit': {
      const saved = await setLimit(E.DB, {schoolId: who.schoolId, limitKmh: body.limitKmh, actorId: who.accountId, actorName: who.name, nowIso: new Date().toISOString()});
      return saved.ok ? json({ok: true, limitKmh: saved.limitKmh}) : fail(saved.problem);
    }
    case 'delete-bus': {
      const busId = idOf(body.id);
      const keys = await paperKeys(E.DB, who.schoolId, busId);
      const removed = await deleteBus(E.DB, who.schoolId, busId);
      // The bus's papers are gone from the database with it; their files go from the bucket (a stray one is never read: nothing points at it).
      if (removed.ok) for (const key of keys) { try { await E.BUCKET?.delete(key); } catch (error) { console.warn('khotwa_bus_document_file_kept', error instanceof Error ? error.name : 'unknown'); } }
      return done(removed);
    }
    case 'move-bus': {
      // To another school of the company the person works in (the administrator: of the company). The bus, its readers and its papers go; its routes and their history stay (lib/bus-move.ts).
      const moved = await moveBus(E.DB, {busId: idOf(body.busId), fromSchoolId: who.schoolId, toSchoolId: body.toSchoolId, withDrivers: body.withDrivers === true, reach: await reachOf(who), nowIso: new Date().toISOString()});
      if (!moved.ok) return fail(moved.problem);
      await dropFiles(moved.keys);
      return json({ok: true, name: moved.name, routesOff: moved.routesOff, children: moved.children, drivers: moved.drivers.map((driver) => driver.name), blocked: moved.blocked, crewDropped: moved.crewDropped});
    }
    case 'set-crew': return done(await setCrew(E.DB, who.schoolId, idOf(body.busId), Array.isArray(body.accountIds) ? body.accountIds.slice(0, BUS_LIMITS.crewPerBus + 1) : []));
    case 'tag': case 'renew-rear': {
      if (!secret) return fail('busy');
      const busId = idOf(body.busId);
      if (op === 'renew-rear') {
        const renewed = await renewRearTag(E.DB, who.schoolId, busId);
        if (!renewed.ok) return fail(renewed.problem);
      }
      const bus = await E.DB.prepare('SELECT rear_version FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(busId, who.schoolId).first<{rear_version: number}>();
      return bus ? json({ok: true, version: bus.rear_version, code: await tagCode(secret, who.schoolId, busId, bus.rear_version)}) : fail('not_found');
    }
    case 'add-device': {
      const added = await addDevice(E.DB, {schoolId: who.schoolId, actor: who.accountId, busId: idOf(body.busId), name: body.name, mode: body.mode});
      // The key is shown this once: only its hash is kept.
      return added.ok ? json({ok: true, id: added.id, key: added.key}) : fail(added.problem);
    }
    case 'revoke-device': return done(await revokeDevice(E.DB, who.schoolId, idOf(body.id)));
    case 'save-route': {
      const saved = await saveRoute(E.DB, {schoolId: who.schoolId, id: idOf(body.id) || undefined, busId: idOf(body.busId), name: body.name, direction: body.direction, plannedStart: body.plannedStart, active: body.active, planMode: body.planMode});
      return saved.ok ? json({ok: true, id: saved.id}) : fail(saved.problem);
    }
    case 'delete-route': return done(await deleteRoute(E.DB, who.schoolId, idOf(body.id)));
    case 'delete-stop': return done(await deleteStop(E.DB, who.schoolId, idOf(body.id)));
    case 'remove-rider': return done(await removeRider(E.DB, who.schoolId, idOf(body.id), body.both === true));
    case 'find-student': {
      const query = textOf(body.q, 60).replace(/[%_\\]/g, '').trim();
      if (query.length < MIN_SEARCH) return json({students: []});
      const rows = (await getTenantDb().prepare('SELECT id, name, grade, classroom FROM students WHERE active = 1 AND name LIKE ? ORDER BY name LIMIT 10').bind(`%${query}%`).all<{id: string; name: string; grade: string; classroom: string}>()).results;
      return json({students: rows});
    }
    case 'cards': {
      // The printed cards of a route's riders (or of the children asked for): the code in each is what the QR holds.
      if (!secret) return fail('busy');
      const routeId = idOf(body.routeId);
      const riders = routeId
        ? (await E.DB.prepare('SELECT student_id, student_name, grade, classroom FROM khotwa_bus_riders WHERE route_id = ? AND school_id = ? ORDER BY student_name LIMIT 100').bind(routeId, who.schoolId).all<{student_id: string; student_name: string; grade: string; classroom: string}>()).results
        : [];
      const asked = Array.isArray(body.studentIds) ? body.studentIds.map(idOf).filter(Boolean).slice(0, 100) : [];
      const extra = asked.length ? [...(await activeStudentIds(asked))] : [];
      const known = new Set(riders.map((rider) => rider.student_id));
      for (const id of extra) {
        if (known.has(id)) continue;
        const student = await schoolStudent(id);
        if (student) riders.push({student_id: student.id, student_name: student.name, grade: student.grade, classroom: student.classroom});
      }
      const nonces = await cardNonces(E.DB, who.schoolId, riders.map((rider) => rider.student_id));
      const cards = [];
      for (const rider of riders) {
        const card = nonces.get(rider.student_id);
        if (card && !card.revoked) cards.push({studentId: rider.student_id, name: rider.student_name, grade: rider.grade, classroom: rider.classroom, code: await cardCode(secret, who.schoolId, rider.student_id, card.nonce)});
      }
      return json({cards});
    }
    case 'replace-card': {
      const student = await schoolStudent(idOf(body.studentId));
      if (!student) return fail('no_student');
      await replaceCard(E.DB, who.schoolId, student.id);
      return json({ok: true});
    }
    case 'create-staff': {
      // The administrator makes any kind, the owner makes the operations manager and the crew, the operations manager makes drivers and escorts (lib/bus-staff.ts MAY_MAKE).
      const created = await createBusAccount(E.DB, E, {schoolId: who.schoolId, kind: body.kind, fullName: body.fullName, email: body.email, identifier: body.identifier, password: body.password, maker: makerOf(who), makerName: who.name, makerAccountId: who.accountId});
      return created.ok ? json({ok: true, id: created.id, invitationStatus: created.invitation.status, invitationErrorCode: created.invitation.errorCode, ...(created.generatedPassword ? {generatedPassword: created.generatedPassword} : {})}) : json(refusalBody(created), statusOf(created.problem));
    }
    case 'resend-staff': {
      const sent = await resendBusInvite(E.DB, E, {schoolId: who.schoolId, accountId: idOf(body.id), kinds: MAY_MANAGE[makerOf(who)]});
      return sent.ok ? json({ok: true, invitationStatus: sent.invitation.status, invitationErrorCode: sent.invitation.errorCode}) : fail(sent.problem);
    }
    case 'set-staff-password': {
      // A driver or an escort has no e-mail to reset the password from: the maker sets it (typed, or made by the system and shown once), for the kinds he may manage.
      const changed = await setBusStaffPassword(E.DB, {schoolId: who.schoolId, accountId: idOf(body.id), password: body.password, kinds: MAY_MANAGE[makerOf(who)]});
      return changed.ok ? json({ok: true, ...(changed.generatedPassword ? {generatedPassword: changed.generatedPassword} : {})}) : json(refusalBody(changed), statusOf(changed.problem));
    }
    case 'rename-staff': return done(await renameBusStaff(E.DB, {schoolId: who.schoolId, accountId: idOf(body.id), fullName: body.fullName, kinds: MAY_MANAGE[makerOf(who)]}));
    case 'set-staff-login': return done(await setBusStaffLogin(E.DB, {schoolId: who.schoolId, accountId: idOf(body.id), identifier: body.identifier, kinds: MAY_MANAGE[makerOf(who)]}));
    case 'move-driver': {
      // A company's driver goes to another school of the company: he is shown under the new school only (lib/bus-move.ts).
      const moved = await moveDriver(E.DB, {accountId: idOf(body.id), fromSchoolId: who.schoolId, toSchoolId: body.toSchoolId, reach: await reachOf(who), nowIso: new Date().toISOString()});
      if (!moved.ok) return fail(moved.problem);
      await dropFiles(moved.keys);
      return json({ok: true, name: moved.name});
    }
    case 'delete-staff': return done(await deleteBusStaff(E.DB, {schoolId: who.schoolId, accountId: idOf(body.id), kinds: MAY_MANAGE[makerOf(who)], store: E.BUCKET}));
    case 'set-staff-active': return done(await setBusStaffActive(E.DB, {schoolId: who.schoolId, accountId: idOf(body.id), active: body.active === true, kinds: MAY_MANAGE[makerOf(who)]}));
    case 'set-fee': {
      // The monthly fee a child pays for the transport is the owner's (and the administrator's) to set: the cost and income figures are worked out from it.
      if (!ownsTransport(who)) return fail('not_allowed');
      const saved = await setMonthlyFee(E.DB, {schoolId: who.schoolId, fee: body.feeSar, actor: {id: who.accountId, name: who.name}, nowIso: new Date().toISOString()});
      return saved.ok ? json({ok: true, feeSar: saved.feeSar}) : fail(saved.problem);
    }
    case 'set-school-place': return done(await setSchoolPlace(E.DB, {schoolId: who.schoolId, lat: body.lat, lng: body.lng, actor: {id: who.accountId, name: who.name}, nowIso: new Date().toISOString()}));
    case 'resolve-alert': return done(await resolveAlert(E.DB, {schoolId: who.schoolId, alertId: body.alertId, actorId: who.accountId, actorName: `${who.name} (${KIND_LABELS[who.kind].ar})`, resolution: body.resolution}));
    default: return null;
  }
}

const TRIP_OPS = new Set(['start', 'arrive', 'scan', 'manual', 'skip', 'void', 'rear-check', 'close', 'find', 'place', 'position', 'track', 'breakdown']);
/** The longest body a batch of positions may have (a batch of 400 points is about 25 000 characters); every other step keeps the small limit. */
const TRACK_BODY_CHARS = 60_000;
const STEP_BODY_CHARS = 6000;

export async function POST(request: Request) {
  // The shared read-only guard is not used here: it turns every role except the administrator and Student Affairs away, and this route is the one write the bus
  // staff have. The role check below (bus staff, and of a kind that may do the step) is this route's own protection (scripts/test-read-only-access.mjs).
  const who = await whoIsAsking(E.DB);
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, E.KHOTWA_PUBLIC_ORIGINS, true)) return json({error: 'طلب غير مسموح'}, 403);
  const read = await readBody(request, TRACK_BODY_CHARS);
  if (read.ok && read.size > STEP_BODY_CHARS && read.body.op !== 'track') return json({error: 'الطلب كبير جدًا', problem: 'bad_input'}, 413);
  if (!read.ok) return json({error: read.why === 'big' ? 'الطلب كبير جدًا' : 'طلب غير صحيح', problem: 'bad_input'}, read.why === 'big' ? 413 : 400);
  try {
    const op = textOf(read.body.op, 24);
    if (op === 'switch-school') return await switchSchool(request, who, read.body);
    // The actions the owner may switch off for an operations manager or a driver are checked here, once, for every step that belongs to them (lib/bus-companies.ts).
    const needed = capabilityOf(op, who.kind);
    if (needed && !mayDo(who, needed)) return fail('cap_off');
    if (TRIP_OPS.has(op)) return await tripStep(who, read.body, Date.now());
    return (await setupStep(who, read.body)) ?? refuse('bad_input');
  } catch (error) {
    console.error('khotwa_bus_write_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: BUS_PROBLEMS.busy, problem: 'busy'}, 503);
  }
}
