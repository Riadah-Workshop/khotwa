// The absence officer's API (lib/absence-officer.ts, docs/ABSENCE-OFFICER.md).
//
//   GET                                   today's class lists with the status of each student (name, grade, class and status only)
//   POST  {op: 'set', studentId, status}  mark one student absent, present or late (status 'absent' | 'present' | 'late')
//   POST  {op: 'settle', grade, classroom}  close a class: every student not marked yet is present
//
// Only the absence officer signs in to this route (the gateway keeps every other role out and the officer in), only TODAY can be written,
// and only until 10:00 Riyadh time; the Student Affairs Agent can change a status at any time through the ordinary attendance screens.
// The school is the signed session's, never the request's. What is written is the site's ordinary attendance record, so every report,
// follow-up and count reads it like any other.
import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {getSchoolContext, getTenantDb} from '../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {roundId} from '../../../lib/attendance';
import {roundStatements} from '../../../lib/attendance-round-write';
import {syncTodayRosters} from '../../../lib/attendance-roster-sync';
import {sortStudents} from '../../../lib/student-import';
import {CUTOFF_TEXT, NOTIFIED_NOTE, OFFICER_LIMITS, OFFICER_PROBLEMS, changeStatus, countStatuses, editWindow, isOfficerStatus, settleClass, startingStatus} from '../../../lib/absence-officer';
import type {OfficerClass, OfficerStudent} from '../../../lib/absence-officer';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';
import {pushAbsences} from '../../../lib/push';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, OFFICER_PROBLEMS);

type StudentRow = {id: string; name: string; grade: string; classroom: string};
type RecordRow = {student_id: string; round_id: string; status: string; notes: string};

/** The school's own name for the header; the legacy school has no row and shows none. */
async function schoolName(schoolId: string): Promise<string> {
  try {
    return (await env.DB!.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(schoolId).first<{name: string}>())?.name ?? '';
  } catch {
    return '';
  }
}

/** The students of this school whose parents told the school they are away on `day` (an absence notice covers it). Without the table (before its migration) nobody is. */
async function notifiedOn(day: string): Promise<Set<string>> {
  try {
    const rows = (await env.DB!.prepare("SELECT student_id FROM khotwa_absence_notices WHERE school_id = ? AND status = 'active' AND from_day <= ? AND to_day >= ?").bind(getSchoolContext().schoolId, day, day).all<{student_id: string}>()).results;
    return new Set(rows.map((row) => row.student_id));
  } catch {
    return new Set();
  }
}

export async function GET() {
  const access = await getKhotwaAccess();
  if (!access || access.role !== 'absence_officer') return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const user = await getChatGPTUser();
    const window = editWindow(Date.now());
    const db = getTenantDb();
    const notified = await notifiedOn(window.day);
    const [students, records, rounds] = await Promise.all([
      db.prepare('SELECT id, name, grade, classroom FROM students WHERE active = 1 LIMIT ?').bind(OFFICER_LIMITS.students + 1).all<StudentRow>(),
      db.prepare('SELECT student_id, round_id, status, notes FROM attendance WHERE date = ?').bind(window.day).all<RecordRow>(),
      db.prepare('SELECT id, revision FROM attendance_rounds WHERE date = ?').bind(window.day).all<{id: string; revision: number}>(),
    ]);
    if (students.results.length > OFFICER_LIMITS.students) return json({error: 'عدد الطلاب أكبر من الحد المسموح لهذه الصفحة'}, 413);
    const status = new Map(records.results.map((row) => [row.student_id, row.status]));
    const revision = new Map(rounds.results.map((row) => [row.id, row.revision]));
    const classes = new Map<string, OfficerClass>();
    for (const student of sortStudents(students.results)) {
      const key = roundId(window.day, student.grade, student.classroom);
      if (!classes.has(key)) classes.set(key, {grade: student.grade, classroom: student.classroom, revision: revision.get(key) ?? 0, students: []});
      classes.get(key)!.students.push({id: student.id, name: student.name, status: startingStatus(status.get(student.id), notified.has(student.id)), notified: notified.has(student.id)});
    }
    const list = [...classes.values()];
    return json({
      day: window.day,
      window: {open: window.open, closesAt: CUTOFF_TEXT, minutesLeft: window.minutesLeft},
      officer: user?.fullName ?? '',
      school: await schoolName(access.schoolId),
      classes: list,
      counts: countStatuses(list.flatMap((entry) => entry.students)),
    });
  } catch {
    return json({error: 'تعذر تحميل قوائم الفصول'}, 503);
  }
}

const idText = z.string().min(1).max(100);
const bodySchema = z.discriminatedUnion('op', [
  z.object({op: z.literal('set'), studentId: idText, status: z.string().max(20)}),
  z.object({op: z.literal('settle'), grade: z.string().trim().min(1).max(50), classroom: z.string().trim().min(1).max(50)}),
]);

/**
 * Write one class for today: `change` gets the class as it is and returns how it should be. The class is read, changed in memory and written
 * whole by the same batch the ordinary attendance screen uses, claimed by the round's revision so two writers never overwrite each other.
 */
async function writeClass(day: string, grade: string, classroom: string, actor: string, actorId: string, change: (students: OfficerStudent[]) => OfficerStudent[] | null): Promise<Response> {
  const db = getTenantDb();
  const rid = roundId(day, grade, classroom);
  for (let attempt = 0; attempt < 2; attempt++) {
    const notified = await notifiedOn(day);
    const [roster, prior, round, elsewhere] = await Promise.all([
      db.prepare('SELECT id, name FROM students WHERE active = 1 AND grade = ? AND classroom = ? ORDER BY name LIMIT ?').bind(grade, classroom, OFFICER_LIMITS.classSize + 1).all<{id: string; name: string}>(),
      db.prepare('SELECT student_id, round_id, status, notes FROM attendance WHERE round_id = ?').bind(rid).all<RecordRow>(),
      db.prepare('SELECT revision FROM attendance_rounds WHERE id = ?').bind(rid).first<{revision: number}>(),
      db.prepare('SELECT a.student_id FROM attendance a JOIN students s ON s.id = a.student_id WHERE a.date = ? AND a.round_id <> ? AND s.active = 1 AND s.grade = ? AND s.classroom = ?').bind(day, rid, grade, classroom).all<{student_id: string}>(),
    ]);
    if (!roster.results.length || roster.results.length > OFFICER_LIMITS.classSize) return refuse('class', 404);
    // A student recorded today in another class's round (moved since): Student Affairs sorts that out, not the officer.
    if (elsewhere.results.length) {
      try { await syncTodayRosters(db, day, actor, actorId); } catch { /* the check below decides */ }
      const still = (await db.prepare('SELECT COUNT(*) AS n FROM attendance a JOIN students s ON s.id = a.student_id WHERE a.date = ? AND a.round_id <> ? AND s.active = 1 AND s.grade = ? AND s.classroom = ?').bind(day, rid, grade, classroom).first<{n: number}>())?.n ?? 0;
      if (still) return refuse('other', 409);
      continue;
    }
    // A round written before a student was added or moved lists other students: bring today's lists up to date once, then read again.
    const inRound = new Set(prior.results.map((row) => row.student_id));
    const same = roster.results.length === inRound.size && roster.results.every((student) => inRound.has(student.id));
    if (round && !same) {
      if (attempt === 0) {
        try { await syncTodayRosters(db, day, actor, actorId); } catch { /* read again below */ }
        continue;
      }
      return refuse('busy', 409);
    }
    const before = new Map(prior.results.map((row) => [row.student_id, row]));
    const students: OfficerStudent[] = roster.results.map((student) => ({id: student.id, name: student.name, status: startingStatus(before.get(student.id)?.status, notified.has(student.id)), notified: notified.has(student.id)}));
    const after = change(students);
    if (!after) return refuse('student', 404);
    const batch = roundStatements(db, {
      day, grade, classroom, revision: round?.revision ?? 0, actor, actorId, now: new Date().toISOString(),
      records: after.map((student) => ({studentId: student.id, name: student.name, status: student.status, notes: before.get(student.id)?.notes || (student.notified && student.status === 'absent' ? NOTIFIED_NOTE : '')})),
    });
    const result = await (db).batch(batch);
    if (result[0].meta.changes !== 1) return refuse('busy', 409);
    // Parents of children the officer just marked absent are told on their phones (lib/push.ts; today only, once per child). The class is saved; a push that fails changes nothing.
    await pushAbsences(env, db, {schoolId: getSchoolContext().schoolId, day, today: day, studentIds: after.filter((student) => student.status === 'absent' && !student.notified && before.get(student.id)?.status !== 'absent').map((student) => student.id)});
    return json({ok: true, revision: (round?.revision ?? 0) + 1, students: after, counts: countStatuses(after)});
  }
  return refuse('busy', 409);
}

export async function POST(request: Request) {
  // The shared read-only guard is not used here: it turns every role except the administrator and Student Affairs away, and this route is the one
  // write the absence officer has. The role check below (the officer, and nobody else) is this route's own protection (test-read-only-access.mjs).
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (!access || access.role !== 'absence_officer' || !user) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS, true)) return json({error: 'طلب غير مسموح'}, 403);
  if (!request.headers.get('content-type')?.includes('application/json')) return json({error: 'صيغة غير صحيحة'}, 400);
  let body: z.infer<typeof bodySchema>;
  try {
    const text = await request.text();
    if (text.length > 2000) return json({error: 'الطلب كبير جدًا'}, 413);
    body = bodySchema.parse(JSON.parse(text));
  } catch {
    return json({error: 'طلب غير صحيح'}, 400);
  }
  const window = editWindow(Date.now());
  if (!window.open) return refuse('locked', 403);
  const actor = `${user.displayName} (مسؤول الغياب)`;
  try {
    const db = getTenantDb();
    if (body.op === 'set') {
      if (!isOfficerStatus(body.status)) return refuse('status');
      const status = body.status;
      const student = await db.prepare('SELECT id, grade, classroom FROM students WHERE id = ? AND active = 1').bind(body.studentId).first<StudentRow>();
      if (!student) return refuse('student', 404);
      return await writeClass(window.day, student.grade, student.classroom, actor, user.userId, (students) => changeStatus(students, student.id, status));
    }
    return await writeClass(window.day, body.grade, body.classroom, actor, user.userId, (students) => settleClass(students));
  } catch {
    return json({error: 'تعذر حفظ الحضور'}, 503);
  }
}
