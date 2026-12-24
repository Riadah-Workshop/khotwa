// What a parent tells the school about his children, from the Parent Portal (lib/family-info.ts, docs/FAMILY-INFO.md).
//
//   GET   the parent's own emergency contacts and notes, for every child he is linked to
//   POST  {op: 'contact_add', children: [{schoolId, studentId}], name, relation, relationText?, phone}   add a contact for one or more of his children
//         {op: 'contact_update', id, name, relation, relationText?, phone}                              change one
//         {op: 'contact_remove', id}                                                                    delete one
//         {op: 'note_add', children: [{schoolId, studentId}], category, text, share}                    add a note (share = visible to the cafeteria)
//         {op: 'note_update', id, category, text, share}                                                change one (Student Affairs sees it as new again)
//         {op: 'note_remove', id}                                                                       delete one
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed
// session, never from the request. A child counts only while the parent's own grant in that school names him and the number on his record is the
// parent's; a school only while the platform's own membership records link the parent to it.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild} from '../../../../lib/parent-child';
import type {ParentChild} from '../../../../lib/parent-child';
import {FAMILY_LIMITS, FAMILY_PROBLEMS, contactInput, noteInput, parentContactView, parentNoteView} from '../../../../lib/family-info';
import type {ContactRow, NoteRow} from '../../../../lib/family-info';
import {dropSubjectFiles, fileStoreOf} from '../../../../lib/family-files';
import {saudiNow} from '../../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PROBLEMS);

export async function GET() {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const phone = access.parentPhone;
    const linked = new Set((await parentLinkedSchools(env.DB!, phone)).map((school) => school.id));
    const contacts = (await env.DB!.prepare('SELECT * FROM khotwa_emergency_contacts WHERE parent_phone = ? ORDER BY created_at ASC LIMIT ?').bind(phone, FAMILY_LIMITS.list).all<ContactRow>()).results;
    const notes = (await env.DB!.prepare('SELECT * FROM khotwa_parent_notes WHERE parent_phone = ? ORDER BY created_at ASC LIMIT ?').bind(phone, FAMILY_LIMITS.list).all<NoteRow>()).results;
    // A child who is no longer the parent's (the number on his record changed hands) takes his rows off the list.
    const checked = new Map<string, boolean>();
    const mine = async (row: {school_id: string; student_id: string}) => {
      if (!linked.has(row.school_id)) return false;
      const key = `${row.school_id}:${row.student_id}`;
      if (!checked.has(key)) checked.set(key, Boolean(await parentChild(row.school_id, phone, row.student_id)));
      return checked.get(key) === true;
    };
    const shownContacts: ReturnType<typeof parentContactView>[] = [];
    for (const row of contacts) if (await mine(row)) shownContacts.push(parentContactView(row));
    const shownNotes: ReturnType<typeof parentNoteView>[] = [];
    for (const row of notes) if (await mine(row)) shownNotes.push(parentNoteView(row));
    return json({limits: {contacts: FAMILY_LIMITS.contactsPerChild, notes: FAMILY_LIMITS.notesPerChild}, contacts: shownContacts, notes: shownNotes});
  } catch {
    return json({error: 'تعذر تحميل البيانات'}, 503);
  }
}

type Target = {schoolId: string; child: ParentChild};

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_child_info_refused', refusal);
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

    /** The children a request names, each one checked as the parent's own (every one has to pass, or nothing is added). */
    const targets = async (): Promise<Target[] | null> => {
      if (!Array.isArray(body.children) || body.children.length < 1 || body.children.length > FAMILY_LIMITS.childrenPerAdd) return null;
      const schools = new Map((await parentLinkedSchools(env.DB!, phone)).map((school) => [school.id, school] as const));
      const found: Target[] = [];
      const seen = new Set<string>();
      for (const entry of body.children as unknown[]) {
        const item = entry as {schoolId?: unknown; studentId?: unknown} | null;
        if (!item || typeof item.schoolId !== 'string' || typeof item.studentId !== 'string' || item.studentId.length > 100 || !schools.has(item.schoolId)) return null;
        const key = `${item.schoolId}:${item.studentId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const child = await parentChild(item.schoolId, phone, item.studentId);
        if (!child) return null;
        found.push({schoolId: item.schoolId, child});
      }
      return found;
    };
    const madeToday = async (): Promise<number> => {
      const contacts = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
      const notes = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
      return contacts + notes;
    };
    /** One row of this parent's, by id, for a child who is still his. */
    const ownRow = async <Row extends {school_id: string; student_id: string}>(table: 'khotwa_emergency_contacts' | 'khotwa_parent_notes'): Promise<Row | null> => {
      if (typeof body.id !== 'string' || !body.id || body.id.length > 80) return null;
      const row = await env.DB!.prepare(`SELECT * FROM ${table} WHERE id = ? AND parent_phone = ?`).bind(body.id, phone).first<Row>();
      if (!row) return null;
      const schools = await parentLinkedSchools(env.DB!, phone);
      if (!schools.some((school) => school.id === row.school_id) || !(await parentChild(row.school_id, phone, row.student_id))) return null;
      return row;
    };

    if (body.op === 'contact_add') {
      const input = contactInput(body);
      if (!input.ok) return refuse(input.problem);
      const list = await targets();
      if (!list) return refuse(Array.isArray(body.children) && body.children.length ? 'child' : 'children');
      if ((await madeToday()) + list.length > FAMILY_LIMITS.perParentPerDay) return refuse('limit', 429);
      let added = 0;
      let skipped = 0;
      for (const {schoolId, child} of list) {
        const have = await env.DB!.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN phone = ? THEN 1 ELSE 0 END), 0) AS same FROM khotwa_emergency_contacts WHERE school_id = ? AND student_id = ?')
          .bind(input.value.phone, schoolId, child.id).first<{n: number; same: number}>();
        if ((have?.same ?? 0) > 0) { skipped += 1; continue; }
        if ((have?.n ?? 0) >= FAMILY_LIMITS.contactsPerChild) {
          if (list.length === 1) return refuse('contacts_full', 409);
          skipped += 1;
          continue;
        }
        await env.DB!.prepare(
          `INSERT INTO khotwa_emergency_contacts(id, school_id, student_id, student_name, grade, classroom, parent_phone, name, relation, relation_text, phone, created_at, updated_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), schoolId, child.id, child.name, child.grade, child.classroom, phone, input.value.name, input.value.relation, input.value.relationText, input.value.phone, stamp, stamp).run();
        added += 1;
      }
      if (!added && list.length === 1) return refuse('duplicate', 409);
      return json({ok: true, added, skipped});
    }

    if (body.op === 'contact_update') {
      const input = contactInput(body);
      if (!input.ok) return refuse(input.problem);
      const row = await ownRow<ContactRow>('khotwa_emergency_contacts');
      if (!row) return refuse('not_found', 404);
      const clash = await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE school_id = ? AND student_id = ? AND phone = ? AND id <> ?').bind(row.school_id, row.student_id, input.value.phone, row.id).first<{n: number}>();
      if ((clash?.n ?? 0) > 0) return refuse('duplicate', 409);
      await env.DB!.prepare('UPDATE khotwa_emergency_contacts SET name = ?, relation = ?, relation_text = ?, phone = ?, updated_at = ? WHERE id = ? AND parent_phone = ?')
        .bind(input.value.name, input.value.relation, input.value.relationText, input.value.phone, stamp, row.id, phone).run();
      return json({ok: true});
    }

    if (body.op === 'contact_remove') {
      const row = await ownRow<ContactRow>('khotwa_emergency_contacts');
      if (!row) return refuse('not_found', 404);
      await env.DB!.prepare('DELETE FROM khotwa_emergency_contacts WHERE id = ? AND parent_phone = ?').bind(row.id, phone).run();
      return json({ok: true});
    }

    if (body.op === 'note_add') {
      const input = noteInput(body);
      if (!input.ok) return refuse(input.problem);
      const list = await targets();
      if (!list) return refuse(Array.isArray(body.children) && body.children.length ? 'child' : 'children');
      if ((await madeToday()) + list.length > FAMILY_LIMITS.perParentPerDay) return refuse('limit', 429);
      let added = 0;
      let skipped = 0;
      for (const {schoolId, child} of list) {
        const have = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE school_id = ? AND student_id = ?').bind(schoolId, child.id).first<{n: number}>())?.n ?? 0;
        if (have >= FAMILY_LIMITS.notesPerChild) {
          if (list.length === 1) return refuse('notes_full', 409);
          skipped += 1;
          continue;
        }
        await env.DB!.prepare(
          `INSERT INTO khotwa_parent_notes(id, school_id, student_id, student_name, grade, classroom, parent_phone, category, note, share_cafeteria, created_at, updated_at)
           VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(crypto.randomUUID(), schoolId, child.id, child.name, child.grade, child.classroom, phone, input.value.category, input.value.text, input.value.share ? 1 : 0, stamp, stamp).run();
        added += 1;
      }
      return json({ok: true, added, skipped});
    }

    if (body.op === 'note_update') {
      const input = noteInput(body);
      if (!input.ok) return refuse(input.problem);
      const row = await ownRow<NoteRow>('khotwa_parent_notes');
      if (!row) return refuse('not_found', 404);
      // A changed note is new to Student Affairs again.
      await env.DB!.prepare("UPDATE khotwa_parent_notes SET category = ?, note = ?, share_cafeteria = ?, seen_at = '', seen_by_name = '', updated_at = ? WHERE id = ? AND parent_phone = ?")
        .bind(input.value.category, input.value.text, input.value.share ? 1 : 0, stamp, row.id, phone).run();
      return json({ok: true});
    }

    if (body.op === 'note_remove') {
      const row = await ownRow<NoteRow>('khotwa_parent_notes');
      if (!row) return refuse('not_found', 404);
      // The files on the note (a medical report) go with it.
      await dropSubjectFiles(env.DB!, fileStoreOf(env), 'note', row.id);
      await env.DB!.prepare('DELETE FROM khotwa_parent_notes WHERE id = ? AND parent_phone = ?').bind(row.id, phone).run();
      return json({ok: true});
    }

    return json({error: 'طلب غير صحيح'}, 400);
  } catch (error) {
    console.error('khotwa_child_info_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ البيانات. حاول مرة أخرى.'}, 503);
  }
}
