// A parent's complaints about his children, from the Parent Portal (lib/complaints.ts, docs/COMPLAINTS.md).
//
//   GET   ?count=1              the number of his tickets with a reply he has not opened (the tab's badge)
//   GET   ?id=<id>              one ticket with its messages (his own and the school's replies; never the school's private notes)
//   GET                         all his tickets, newest activity first
//   POST  {op: 'create', schoolId, studentId, kind, details, eventDay?, place?, people?}   open a ticket for one of his children
//         {op: 'reply', id, text}                                                          write on his own ticket (an answered ticket is open again)
//         {op: 'read', id}                                                                 he opened the school's reply
//         {op: 'close', id}                                                                he is satisfied; nothing more can be added
//
// Only a signed-in parent reaches this route (the gateway keeps the other roles out of /api/parent/). Which parent it is comes from the signed
// session, never from the request. A ticket counts as his only while the school is linked to him and the child is still his (parentChild).
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {originRefusal} from '../../../../lib/request-origin';
import {parentLinkedSchools} from '../../../../lib/parent-identities';
import {parentChild} from '../../../../lib/parent-child';
import {COMPLAINT_LIMITS, COMPLAINT_PROBLEMS, afterParentReply, complaintInput, isComplaintStatus, messageInput, parentComplaintView, parentMessageView} from '../../../../lib/complaints';
import type {ComplaintRow, MessageRow} from '../../../../lib/complaints';
import {saudiNow} from '../../../../lib/school-calendar';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, COMPLAINT_PROBLEMS);

/** The tickets of this parent for children who are still his, in schools still linked to him. */
async function ownTickets(phone: string, rows: readonly ComplaintRow[]): Promise<ComplaintRow[]> {
  const linked = new Set((await parentLinkedSchools(env.DB!, phone)).map((school) => school.id));
  const checked = new Map<string, boolean>();
  const kept: ComplaintRow[] = [];
  for (const row of rows) {
    if (!linked.has(row.school_id)) continue;
    const key = `${row.school_id}:${row.student_id}`;
    if (!checked.has(key)) checked.set(key, Boolean(await parentChild(row.school_id, phone, row.student_id)));
    if (checked.get(key)) kept.push(row);
  }
  return kept;
}

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  try {
    const phone = access.parentPhone;
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (id !== null) {
      if (!id || id.length > 80) return refuse('not_found', 404);
      const row = await env.DB!.prepare('SELECT * FROM khotwa_complaints WHERE id = ? AND parent_phone = ?').bind(id, phone).first<ComplaintRow>();
      const own = row ? (await ownTickets(phone, [row]))[0] : null;
      if (!own) return refuse('not_found', 404);
      const messages = (await env.DB!.prepare("SELECT * FROM khotwa_complaint_messages WHERE complaint_id = ? AND author <> 'note' ORDER BY created_at ASC, rowid ASC LIMIT ?").bind(own.id, COMPLAINT_LIMITS.messagesPerTicket).all<MessageRow>()).results;
      return json({complaint: parentComplaintView(own), messages: messages.map(parentMessageView)});
    }
    if (url.searchParams.get('count') === '1') {
      const rows = (await env.DB!.prepare('SELECT * FROM khotwa_complaints WHERE parent_phone = ? AND parent_unread = 1 LIMIT ?').bind(phone, COMPLAINT_LIMITS.list).all<ComplaintRow>()).results;
      return json({unread: (await ownTickets(phone, rows)).length});
    }
    const rows = (await env.DB!.prepare('SELECT * FROM khotwa_complaints WHERE parent_phone = ? ORDER BY updated_at DESC LIMIT ?').bind(phone, COMPLAINT_LIMITS.list).all<ComplaintRow>()).results;
    const own = await ownTickets(phone, rows);
    return json({limits: {openPerChild: COMPLAINT_LIMITS.openPerChild}, unread: own.filter((row) => row.parent_unread === 1).length, complaints: own.map(parentComplaintView)});
  } catch {
    return json({error: 'تعذر تحميل الشكاوى'}, 503);
  }
}

export async function POST(request: Request) {
  const access = await getKhotwaAccess();
  if (access?.role !== 'parent' || !access.parentPhone) return json({error: 'غير مصرح'}, 403);
  const refusal = originRefusal(request, env.KHOTWA_PUBLIC_ORIGINS) ?? (request.headers.get('content-type')?.includes('application/json') ? null : 'content_type');
  if (refusal) {
    console.warn('khotwa_complaint_refused', refusal);
    return json({error: `طلب غير مسموح (${refusal})`, problem: refusal}, 403);
  }
  const phone = access.parentPhone;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.op !== 'string') return json({error: 'طلب غير صحيح'}, 400);
    const now = saudiNow(new Date());
    const stamp = new Date().toISOString();
    const dayStart = new Date(`${now.day}T00:00:00+03:00`).toISOString();

    /** One ticket of this parent's, by id, for a child who is still his. */
    const ownTicket = async (): Promise<ComplaintRow | null> => {
      if (typeof body.id !== 'string' || !body.id || body.id.length > 80) return null;
      const row = await env.DB!.prepare('SELECT * FROM khotwa_complaints WHERE id = ? AND parent_phone = ?').bind(body.id, phone).first<ComplaintRow>();
      return row ? (await ownTickets(phone, [row]))[0] ?? null : null;
    };

    if (body.op === 'create') {
      const input = complaintInput(body, now.day);
      if (!input.ok) return refuse(input.problem);
      if (typeof body.schoolId !== 'string' || typeof body.studentId !== 'string' || body.studentId.length > 100) return refuse('child');
      const schoolId = body.schoolId;
      if (!(await parentLinkedSchools(env.DB!, phone)).some((school) => school.id === schoolId)) return refuse('child');
      const child = await parentChild(schoolId, phone, body.studentId);
      if (!child) return refuse('child');
      const today = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE parent_phone = ? AND created_at >= ?').bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
      if (today >= COMPLAINT_LIMITS.perParentPerDay) return refuse('limit', 429);
      const open = (await env.DB!.prepare("SELECT COUNT(*) AS n FROM khotwa_complaints WHERE school_id = ? AND student_id = ? AND parent_phone = ? AND status <> 'closed'").bind(schoolId, child.id, phone).first<{n: number}>())?.n ?? 0;
      if (open >= COMPLAINT_LIMITS.openPerChild) return refuse('open_full', 409);
      const id = crypto.randomUUID();
      await env.DB!.prepare(
        `INSERT INTO khotwa_complaints(id, school_id, student_id, student_name, grade, classroom, parent_phone, kind, details, event_day, place, people, status, staff_unread, parent_unread, message_count, last_by, created_at, updated_at)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 1, 0, 0, 'parent', ?, ?)`,
      ).bind(id, schoolId, child.id, child.name, child.grade, child.classroom, phone, input.value.kind, input.value.details, input.value.eventDay, input.value.place, input.value.people, stamp, stamp).run();
      return json({ok: true, id});
    }

    if (body.op === 'reply') {
      const input = messageInput(body.text);
      if (!input.ok) return refuse(input.problem);
      const row = await ownTicket();
      if (!row) return refuse('not_found', 404);
      const next = isComplaintStatus(row.status) ? afterParentReply(row.status) : null;
      if (!next) return refuse('closed', 409);
      const total = (await env.DB!.prepare('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE complaint_id = ?').bind(row.id).first<{n: number}>())?.n ?? 0;
      if (total >= COMPLAINT_LIMITS.messagesPerTicket) return refuse('ticket_full', 409);
      const written = (await env.DB!.prepare("SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE parent_phone = ? AND author = 'parent' AND created_at >= ?").bind(phone, dayStart).first<{n: number}>())?.n ?? 0;
      if (written >= COMPLAINT_LIMITS.messagesPerParentPerDay) return refuse('limit', 429);
      // Both statements say «not closed» themselves, so a ticket the school closes in between takes nothing.
      await env.DB!.batch([
        env.DB!.prepare(
          `INSERT INTO khotwa_complaint_messages(id, complaint_id, school_id, student_id, parent_phone, author, author_name, body, created_at)
           SELECT ?, ?, ?, ?, ?, 'parent', '', ?, ? WHERE EXISTS (SELECT 1 FROM khotwa_complaints WHERE id = ? AND status <> 'closed')`,
        ).bind(crypto.randomUUID(), row.id, row.school_id, row.student_id, phone, input.text, stamp, row.id),
        env.DB!.prepare("UPDATE khotwa_complaints SET status = ?, staff_unread = 1, parent_unread = 0, message_count = message_count + 1, last_by = 'parent', updated_at = ? WHERE id = ? AND parent_phone = ? AND status <> 'closed'")
          .bind(next, stamp, row.id, phone),
      ]);
      return json({ok: true, status: next});
    }

    if (body.op === 'read') {
      const row = await ownTicket();
      if (!row) return refuse('not_found', 404);
      await env.DB!.prepare('UPDATE khotwa_complaints SET parent_unread = 0 WHERE id = ? AND parent_phone = ?').bind(row.id, phone).run();
      return json({ok: true});
    }

    if (body.op === 'close') {
      const row = await ownTicket();
      if (!row) return refuse('not_found', 404);
      if (row.status === 'closed') return json({ok: true});
      await env.DB!.prepare("UPDATE khotwa_complaints SET status = 'closed', closed_by = 'parent', closed_at = ?, parent_unread = 0, last_by = 'parent', updated_at = ? WHERE id = ? AND parent_phone = ? AND status <> 'closed'")
        .bind(stamp, stamp, row.id, phone).run();
      return json({ok: true});
    }

    return json({error: 'طلب غير صحيح'}, 400);
  } catch (error) {
    console.error('khotwa_complaint_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ الشكوى. حاول مرة أخرى.'}, 503);
  }
}
