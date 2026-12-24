// What parents told the school about their children, the school's side (lib/family-info.ts, docs/FAMILY-INFO.md).
//
//   GET   ?count=1                the number on the menu: parents' notes nobody on Student Affairs has opened yet (new or changed)
//   GET   ?student=<id>           one student's emergency contacts and notes (his file); a note carries the files the parent attached to it
//   GET   ?scope=new|all          the school's notes, by class and name (new ones first), each with its files (/api/family/file shows one)
//   POST  {op: 'seen', ids}       mark notes as read («قرأتها»)
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, never the request's, and a row
// of another school is simply not there. The parent's own account phone is not part of what the lists carry (the emergency contacts' numbers are:
// they are there to be called).
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {FAMILY_LIMITS, FAMILY_PROBLEMS, staffContactView, staffNoteView} from '../../../lib/family-info';
import type {ContactRow, NoteRow} from '../../../lib/family-info';
import {activeStudentIds} from '../../../lib/parent-child';
import {readNoteFiles} from '../../../lib/family-read';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('count') === '1') {
      const row = await env.DB!.prepare("SELECT COUNT(*) AS unseen FROM khotwa_parent_notes WHERE school_id = ? AND seen_at = ''").bind(access.schoolId).first<{unseen: number}>();
      return json({unseen: row?.unseen ?? 0});
    }
    const studentId = url.searchParams.get('student');
    if (studentId !== null) {
      if (!studentId || studentId.length > 100) return refuse('not_found', 404);
      const contacts = (await env.DB!.prepare('SELECT * FROM khotwa_emergency_contacts WHERE school_id = ? AND student_id = ? ORDER BY created_at ASC LIMIT ?').bind(access.schoolId, studentId, FAMILY_LIMITS.contactsPerChild).all<ContactRow>()).results;
      const notes = (await env.DB!.prepare('SELECT * FROM khotwa_parent_notes WHERE school_id = ? AND student_id = ? ORDER BY updated_at DESC LIMIT ?').bind(access.schoolId, studentId, FAMILY_LIMITS.notesPerChild).all<NoteRow>()).results;
      const noteFiles = await readNoteFiles(env.DB!, access.schoolId, studentId);
      return json({contacts: contacts.map(staffContactView), notes: notes.map((row) => ({...staffNoteView(row), files: noteFiles(row.id)}))});
    }
    const all = url.searchParams.get('scope') === 'all';
    const rows = (await env.DB!.prepare(
      `SELECT * FROM khotwa_parent_notes WHERE school_id = ?1 ${all ? '' : "AND seen_at = ''"} ORDER BY seen_at = '' DESC, updated_at DESC LIMIT ?2`,
    ).bind(access.schoolId, FAMILY_LIMITS.list).all<NoteRow>()).results;
    // A child who is no longer an active student of the school drops out of the list.
    const active = await activeStudentIds([...new Set(rows.map((row) => row.student_id))]);
    const noteFiles = await readNoteFiles(env.DB!, access.schoolId);
    const notes = rows.filter((row) => active.has(row.student_id)).map((row) => ({...staffNoteView(row), files: noteFiles(row.id)}));
    return json({scope: all ? 'all' : 'new', counts: {total: notes.length, unseen: notes.filter((note) => !note.seen).length}, notes});
  } catch {
    return json({error: 'تعذر تحميل ملاحظات الأسر'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const access = await getKhotwaAccess();
  const user = await getChatGPTUser();
  if (!user || !access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS) || !request.headers.get('content-type')?.includes('application/json')) return json({error: 'طلب غير مسموح'}, 403);
  try {
    const raw = await request.text();
    if (raw.length > 8000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || body.op !== 'seen') return json({error: 'طلب غير صحيح'}, 400);
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 80).slice(0, 100) : [];
    if (!ids.length) return refuse('not_found', 400);
    const name = (user.fullName || user.displayName || '').toString().slice(0, 100);
    // Only this school's notes change; one already read keeps its first reader.
    await env.DB!.prepare(`UPDATE khotwa_parent_notes SET seen_at = ?, seen_by_name = ? WHERE school_id = ? AND seen_at = '' AND id IN (${ids.map(() => '?').join(',')})`)
      .bind(new Date().toISOString(), name, access.schoolId, ...ids).run();
    return json({ok: true});
  } catch {
    return json({error: 'تعذر حفظ الطلب'}, 503);
  }
}
