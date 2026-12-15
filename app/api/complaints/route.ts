// Parents' complaints about their children, the school's side (lib/complaints.ts, docs/COMPLAINTS.md).
//
//   GET   ?count=1                      the number on the menu: tickets waiting for the school (new, or the parent wrote again), and the open ones
//   GET   ?id=<id>                      one ticket with every message, the school's private notes included
//   GET   ?scope=open|all               the school's tickets, the ones waiting for the school first
//   POST  {op: 'seen', id}              the agent opened it («قرأتها»)
//         {op: 'reply', id, text, status?}   answer the parent on the same ticket (status: investigating | answered | closed; answered by default)
//         {op: 'note', id, text}        a private note on the ticket; the parent never sees it
//         {op: 'status', id, status}    investigating | closed, with no message
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, never the request's, and a
// ticket of another school is simply "not found". The parent's own account phone is not part of what the lists carry.
import {env} from 'cloudflare:workers';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {COMPLAINT_LIMITS, COMPLAINT_PROBLEMS, STATUS_LABELS, afterStaffReply, isComplaintStatus, messageInput, staffComplaintView, staffMessageView} from '../../../lib/complaints';
import type {ComplaintRow, ComplaintStatus, MessageRow} from '../../../lib/complaints';
import {parentKey} from '../../../lib/notifications';
import {complaintPush, sendPush} from '../../../lib/push';
import {activeStudentIds} from '../../../lib/parent-child';
import {jsonPrivate as json, problemResponder} from '../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, COMPLAINT_PROBLEMS);
const staff = (role: string | undefined) => role === 'main_admin' || role === 'deputy';

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || !staff(access.role)) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('count') === '1') {
      const row = await env.DB!.prepare("SELECT COALESCE(SUM(CASE WHEN staff_unread = 1 THEN 1 ELSE 0 END), 0) AS waiting, COUNT(*) AS open FROM khotwa_complaints WHERE school_id = ? AND status <> 'closed'")
        .bind(access.schoolId).first<{waiting: number; open: number}>();
      return json({waiting: row?.waiting ?? 0, open: row?.open ?? 0});
    }
    const id = url.searchParams.get('id');
    if (id !== null) {
      if (!id || id.length > 80) return refuse('not_found', 404);
      const row = await env.DB!.prepare('SELECT * FROM khotwa_complaints WHERE id = ? AND school_id = ?').bind(id, access.schoolId).first<ComplaintRow>();
      if (!row) return refuse('not_found', 404);
      const messages = (await env.DB!.prepare('SELECT * FROM khotwa_complaint_messages WHERE complaint_id = ? ORDER BY created_at ASC, rowid ASC LIMIT ?').bind(row.id, COMPLAINT_LIMITS.messagesPerTicket + COMPLAINT_LIMITS.notesPerTicket).all<MessageRow>()).results;
      return json({complaint: staffComplaintView(row), messages: messages.map(staffMessageView)});
    }
    const all = url.searchParams.get('scope') === 'all';
    const rows = (await env.DB!.prepare(
      `SELECT * FROM khotwa_complaints WHERE school_id = ?1 ${all ? '' : "AND status <> 'closed'"}
       ORDER BY status = 'closed' ASC, staff_unread DESC, updated_at DESC LIMIT ?2`,
    ).bind(access.schoolId, COMPLAINT_LIMITS.list).all<ComplaintRow>()).results;
    // A child who is no longer an active student of the school drops out of the list.
    const active = await activeStudentIds([...new Set(rows.map((row) => row.student_id))]);
    const complaints = rows.filter((row) => active.has(row.student_id)).map(staffComplaintView);
    return json({scope: all ? 'all' : 'open', counts: {total: complaints.length, waiting: complaints.filter((c) => c.unread && c.status !== 'closed').length, open: complaints.filter((c) => c.status !== 'closed').length}, complaints});
  } catch {
    return json({error: 'تعذر تحميل الشكاوى'}, 503);
  }
}

/** One inbox entry in the parent's own inbox, and one push for his phone. Best-effort: the reply stands whether or not this works. */
async function tellParent(
  access: {schoolId: string; role: string}, user: {userId: string}, senderName: string, row: ComplaintRow, status: ComplaintStatus, replied: boolean, now: string,
): Promise<boolean> {
  try {
    const school = await env.DB!.prepare('SELECT name FROM khotwa_schools WHERE id = ?').bind(access.schoolId).first<{name: string}>();
    const id = crypto.randomUUID();
    const title = replied ? 'رد المدرسة على شكواك' : status === 'closed' ? 'تم إغلاق شكواك' : 'شكواك قيد التحقيق';
    const body = replied
      ? `ردّت المدرسة على شكواك بخصوص ${row.student_name}. افتح تبويب «الشكاوى» للاطلاع على الرد.`
      : status === 'closed'
        ? `أغلقت المدرسة شكواك بخصوص ${row.student_name}. يمكنك الاطلاع عليها في تبويب «الشكاوى».`
        : `بدأت المدرسة التحقيق في شكواك بخصوص ${row.student_name}. سنوافيك بالرد على الشكوى نفسها.`;
    await env.DB!.batch([
      env.DB!.prepare(
        `INSERT INTO khotwa_notifications(id, kind, category, priority, title, body, school_id, school_name, student_id, student_name, sender_uid, sender_role, sender_name, created_at)
         VALUES(?, 'student', 'general', 'normal', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, title, body, access.schoolId, school?.name ?? '', row.student_id, row.student_name, user.userId, access.role, senderName, now),
      env.DB!.prepare('INSERT INTO khotwa_notification_recipients(notification_id, recipient, created_at) VALUES(?, ?, ?)').bind(id, parentKey(row.parent_phone), now),
    ]);
    await sendPush(env, [row.parent_phone], complaintPush(id));
    return true;
  } catch (error) {
    console.error('khotwa_complaint_notice_failed', error instanceof Error ? error.name : 'unknown');
    return false;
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
    if (raw.length > 12000) return json({error: 'الطلب كبير'}, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({error: 'طلب غير صحيح'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.op !== 'string') return json({error: 'طلب غير صحيح'}, 400);
    if (typeof body.id !== 'string' || !body.id || body.id.length > 80) return refuse('not_found', 404);
    // Only this school's tickets: another school's is simply not there.
    const row = await env.DB!.prepare('SELECT * FROM khotwa_complaints WHERE id = ? AND school_id = ?').bind(body.id, access.schoolId).first<ComplaintRow>();
    if (!row) return refuse('not_found', 404);
    const name = (user.fullName || user.displayName || '').toString().slice(0, 100);
    const now = new Date().toISOString();
    const current: ComplaintStatus = isComplaintStatus(row.status) ? row.status : 'open';
    const counts = async () => (await env.DB!.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN author = 'note' THEN 1 ELSE 0 END), 0) AS notes FROM khotwa_complaint_messages WHERE complaint_id = ?").bind(row.id).first<{n: number; notes: number}>()) ?? {n: 0, notes: 0};

    if (body.op === 'seen') {
      await env.DB!.prepare('UPDATE khotwa_complaints SET staff_unread = 0 WHERE id = ? AND school_id = ?').bind(row.id, access.schoolId).run();
      return json({ok: true});
    }

    if (body.op === 'reply') {
      const input = messageInput(body.text);
      if (!input.ok) return refuse(input.problem);
      const next = afterStaffReply(current, body.status);
      if (!next) return refuse(current === 'closed' ? 'closed' : 'status', current === 'closed' ? 409 : 400);
      const have = await counts();
      if (have.n - have.notes >= COMPLAINT_LIMITS.messagesPerTicket) return refuse('ticket_full', 409);
      // Both statements say «not closed» themselves, so a ticket the parent closes in between takes nothing.
      await env.DB!.batch([
        env.DB!.prepare(
          `INSERT INTO khotwa_complaint_messages(id, complaint_id, school_id, student_id, parent_phone, author, author_name, body, created_at)
           SELECT ?, ?, ?, ?, ?, 'staff', ?, ?, ? WHERE EXISTS (SELECT 1 FROM khotwa_complaints WHERE id = ? AND school_id = ? AND status <> 'closed')`,
        ).bind(crypto.randomUUID(), row.id, row.school_id, row.student_id, row.parent_phone, name, input.text, now, row.id, access.schoolId),
        env.DB!.prepare(
          `UPDATE khotwa_complaints SET status = ?, staff_unread = 0, parent_unread = 1, message_count = message_count + 1, last_by = 'staff', updated_at = ?,
             closed_by = CASE WHEN ? = 'closed' THEN 'staff' ELSE closed_by END, closed_at = CASE WHEN ? = 'closed' THEN ? ELSE closed_at END
           WHERE id = ? AND school_id = ? AND status <> 'closed'`,
        ).bind(next, now, next, next, now, row.id, access.schoolId),
      ]);
      const told = await tellParent(access, user, name, row, next, true, now);
      return json({ok: true, status: next, told});
    }

    if (body.op === 'note') {
      const input = messageInput(body.text);
      if (!input.ok) return refuse(input.problem);
      const have = await counts();
      if (have.notes >= COMPLAINT_LIMITS.notesPerTicket) return refuse('ticket_full', 409);
      // A private note changes nothing the parent can see: no status, no count, no unread flag.
      await env.DB!.prepare("INSERT INTO khotwa_complaint_messages(id, complaint_id, school_id, student_id, parent_phone, author, author_name, body, created_at) VALUES(?, ?, ?, ?, ?, 'note', ?, ?, ?)")
        .bind(crypto.randomUUID(), row.id, row.school_id, row.student_id, row.parent_phone, name, input.text, now).run();
      return json({ok: true});
    }

    if (body.op === 'status') {
      if (body.status !== 'investigating' && body.status !== 'closed') return refuse('status');
      if (current === 'closed') return refuse('closed', 409);
      if (body.status === current) return json({ok: true, status: current});
      await env.DB!.prepare(
        `UPDATE khotwa_complaints SET status = ?, staff_unread = 0, parent_unread = 1, last_by = 'staff', updated_at = ?,
           closed_by = CASE WHEN ? = 'closed' THEN 'staff' ELSE closed_by END, closed_at = CASE WHEN ? = 'closed' THEN ? ELSE closed_at END
         WHERE id = ? AND school_id = ? AND status <> 'closed'`,
      ).bind(body.status, now, body.status, body.status, now, row.id, access.schoolId).run();
      const told = await tellParent(access, user, name, row, body.status, false, now);
      return json({ok: true, status: body.status, label: STATUS_LABELS[body.status].ar, told});
    }

    return json({error: 'طلب غير صحيح'}, 400);
  } catch (error) {
    console.error('khotwa_complaint_staff_failed', error instanceof Error ? error.name : 'unknown');
    return json({error: 'تعذر حفظ الطلب'}, 503);
  }
}
