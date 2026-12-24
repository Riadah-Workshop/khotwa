// The family's situation and custody, and the ideas box, from the Parent Portal (lib/family-portal.ts, docs/FAMILY-PORTAL.md).
//
//   GET   ?count=1                      the number on the tab: ideas with a reply he has not opened, and custody records the school sent back
//   GET                                 his custody records, his ideas and the files on them (and on his notes and complaints)
//   POST  {op: 'status_save', schoolId, studentId, parentsStatus, custody, guardianName?, deedNote?, pickupRule?}   write or change the custody record of a child
//         {op: 'status_remove', id}                                                                                  delete it, with its files
//         {op: 'idea_add', schoolId, studentId, area, title, details}                                                send an idea (or a request to talk) to the school
//         {op: 'idea_read', id}                                                                                      he opened the school's reply
//         {op: 'idea_remove', id}                                                                                    take back an idea the school has not looked at
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed session,
// never from the request. A row counts as his only while the school is linked to him and the child is still his (lib/family-files.ts ownRows).
// The files themselves go through /api/parent/family/file.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild} from '../../../../lib/parent-child';
import {FAMILY_PORTAL_LIMITS, FAMILY_PORTAL_PROBLEMS, fileView, ideaInput, parentIdeaView, parentStatusView, statusInput} from '../../../../lib/family-portal';
import type {FileRow, IdeaRow, StatusRow} from '../../../../lib/family-portal';
import {dropSubjectFiles, fileStoreOf, ownRows} from '../../../../lib/family-files';
import {saudiNow} from '../../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PORTAL_PROBLEMS);

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const phone = access.parentPhone;
    const statuses = await ownRows(env.DB!, phone, (await env.DB!.prepare('SELECT * FROM khotwa_family_status WHERE parent_phone = ? ORDER BY updated_at DESC LIMIT ?').bind(phone, FAMILY_PORTAL_LIMITS.list).all<StatusRow>()).results);
    const ideas = await ownRows(env.DB!, phone, (await env.DB!.prepare('SELECT * FROM khotwa_ideas WHERE parent_phone = ? ORDER BY created_at DESC LIMIT ?').bind(phone, FAMILY_PORTAL_LIMITS.list).all<IdeaRow>()).results);
    const unread = ideas.filter((row) => row.parent_unread === 1).length + statuses.filter((row) => row.review_status === 'needs_changes').length;
    if (new URL(request.url).searchParams.get('count') === '1') return json({unread});
    const files = await ownRows(env.DB!, phone, (await env.DB!.prepare('SELECT * FROM khotwa_family_files WHERE parent_phone = ? ORDER BY created_at ASC, rowid ASC LIMIT ?').bind(phone, FAMILY_PORTAL_LIMITS.list).all<FileRow>()).results);
    return json({
      limits: {filesPerSubject: FAMILY_PORTAL_LIMITS.filesPerSubject, fileBytes: FAMILY_PORTAL_LIMITS.fileBytes},
      unread, statuses: statuses.map(parentStatusView), ideas: ideas.map(parentIdeaView), files: files.map(fileView),
    });
  } catch {
    return json({error: 'تعذر تحميل البيانات'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_family_refused', refusal);
    return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  }
  const phone = access.parentPhone;
  try {
    const raw = await request.text();
    if (raw.length > 8000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.op !== 'string') return json({error: 'طلب غير صحيح'}, 400);
    const stamp = new Date().toISOString();
    const dayStart = new Date(`${saudiNow(new Date()).day}T00:00:00+03:00`).toISOString();

    /** The child a request names, when he is this parent's own in a school still linked to him. */
    const ownChild = async () => {
      if (typeof body.schoolId !== 'string' || typeof body.studentId !== 'string' || body.studentId.length > 100) return null;
      const schoolId = body.schoolId;
      if (!(await parentLinkedSchools(env.DB!, phone)).some((school) => school.id === schoolId)) return null;
      const child = await parentChild(schoolId, phone, body.studentId);
      return child ? {schoolId, child} : null;
    };
    /** One row of this parent's, by id, for a child who is still his. */
    const ownRow = async <Row extends {school_id: string; student_id: string}>(table: 'khotwa_family_status' | 'khotwa_ideas'): Promise<Row | null> => {
      if (typeof body.id !== 'string' || !body.id || body.id.length > 80) return null;
      const row = await env.DB!.prepare(`SELECT * FROM ${table} WHERE id = ? AND parent_phone = ?`).bind(body.id, phone).first<Row>();
      return row ? (await ownRows(env.DB!, phone, [row]))[0] ?? null : null;
    };

    if (body.op === 'status_save') {
      const input = statusInput(body);
      if (!input.ok) return refuse(input.problem);
      const target = await ownChild();
      if (!target) return refuse('child');
      const saved = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE parent_phone = ? AND updated_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
      if (saved >= FAMILY_PORTAL_LIMITS.statusSavesPerParentPerDay) return refuse('limit', 429);
      const v = input.value;
      const have = await env.DB!.prepare('SELECT * FROM khotwa_family_status WHERE school_id = ? AND student_id = ?').bind(target.schoolId, target.child.id).first<StatusRow>();
      if (!have) {
        await env.DB!.prepare(
          `INSERT INTO khotwa_family_status(id, school_id, student_id, student_name, grade, classroom, parent_phone, parents_status, custody, guardian_name, deed_note, pickup_rule, created_at, updated_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), target.schoolId, target.child.id, target.child.name, target.child.grade, target.child.classroom, phone, v.parentsStatus, v.custody, v.guardianName, v.deedNote, v.pickupRule, stamp, stamp).run();
        return json({ok: true});
      }
      const same = have.parent_phone === phone && have.parents_status === v.parentsStatus && have.custody === v.custody && have.guardian_name === v.guardianName && have.deed_note === v.deedNote && have.pickup_rule === v.pickupRule;
      if (same) return json({ok: true, unchanged: true});
      // The number on the child's record changed hands: the new parent's record replaces the old one, and the old parent's files go with it.
      if (have.parent_phone !== phone) await dropSubjectFiles(env.DB!, fileStoreOf(env), 'custody', have.id);
      // A changed record is new to Student Affairs again, whatever it was before.
      await env.DB!.prepare(
        `UPDATE khotwa_family_status SET parent_phone = ?, student_name = ?, grade = ?, classroom = ?, parents_status = ?, custody = ?, guardian_name = ?, deed_note = ?, pickup_rule = ?,
           review_status = 'submitted', review_note = '', reviewed_by_name = '', reviewed_at = '', seen_at = '', updated_at = ? WHERE id = ?`,
      ).bind(phone, target.child.name, target.child.grade, target.child.classroom, v.parentsStatus, v.custody, v.guardianName, v.deedNote, v.pickupRule, stamp, have.id).run();
      return json({ok: true});
    }

    if (body.op === 'status_remove') {
      const row = await ownRow<StatusRow>('khotwa_family_status');
      if (!row) return refuse('not_found', 404);
      await dropSubjectFiles(env.DB!, fileStoreOf(env), 'custody', row.id);
      await env.DB!.prepare('DELETE FROM khotwa_family_status WHERE id = ? AND parent_phone = ?').bind(row.id, phone).run();
      return json({ok: true});
    }

    if (body.op === 'idea_add') {
      const input = ideaInput(body);
      if (!input.ok) return refuse(input.problem);
      const target = await ownChild();
      if (!target) return refuse('child');
      const today = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_ideas WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
      if (today >= FAMILY_PORTAL_LIMITS.ideasPerParentPerDay) return refuse('limit', 429);
      const waiting = (await env.DB!.prepare("SELECT COUNT(*) AS n FROM khotwa_ideas WHERE school_id = ? AND student_id = ? AND parent_phone = ? AND status = 'new'").bind(target.schoolId, target.child.id, phone).first<{n: number}>())?.n ?? 0;
      if (waiting >= FAMILY_PORTAL_LIMITS.newIdeasPerChild) return refuse('idea_new_full', 409);
      const id = crypto.randomUUID();
      await env.DB!.prepare(
        `INSERT INTO khotwa_ideas(id, school_id, student_id, student_name, grade, classroom, parent_phone, area, title, details, staff_unread, parent_unread, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
      ).bind(id, target.schoolId, target.child.id, target.child.name, target.child.grade, target.child.classroom, phone, input.value.area, input.value.title, input.value.details, stamp, stamp).run();
      return json({ok: true, id});
    }

    if (body.op === 'idea_read') {
      const row = await ownRow<IdeaRow>('khotwa_ideas');
      if (!row) return refuse('not_found', 404);
      await env.DB!.prepare('UPDATE khotwa_ideas SET parent_unread = 0 WHERE id = ? AND parent_phone = ?').bind(row.id, phone).run();
      return json({ok: true});
    }

    if (body.op === 'idea_remove') {
      const row = await ownRow<IdeaRow>('khotwa_ideas');
      if (!row) return refuse('not_found', 404);
      // The school has looked at it (a reply, or any status but «new»): it stays as the school's record.
      const done = await env.DB!.prepare("DELETE FROM khotwa_ideas WHERE id = ? AND parent_phone = ? AND status = 'new'").bind(row.id, phone).run();
      if (!done.meta.changes) return refuse('idea_answered', 409);
      return json({ok: true});
    }

    return json({error: 'طلب غير صحيح'}, 400);
  } catch (error) {
    console.error('khotwa_family_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ البيانات. حاول مرة أخرى.'}, 503);
  }
}
