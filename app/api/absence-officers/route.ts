// Who may be an absence officer in this school, for the Student Affairs Agent (lib/absence-officer.ts, docs/ABSENCE-OFFICER.md).
//
//   GET                                  the school's absence officers with where each invitation stands
//   POST  {op: 'add', fullName, email}   give the permission: a new account is invited by e-mail to set a password and sign in as an absence officer
//   POST  {op: 'set-active', id, active} switch an officer off (signed out at once) or on again
//   POST  {op: 'resend', id}             send a fresh invitation link (it also lifts the sign-in lock)
//   POST  {op: 'unlock', id}             lift the sign-in lock (five wrong passwords lock it for a quarter of an hour); the password stays
//   POST  {op: 'remove', id, confirmEmail}  take the permission away and delete the account (the e-mail is typed to confirm)
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's, and every change names the
// account AND the officer table AND the school, so this route can never touch a Student Affairs Agent, a school manager or another school's account.
// The system administrator gives the same permission from the administrator console (app/api/admin).
import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {denyReadOnlyWrite, getChatGPTUser, getKhotwaAccess} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {issueDeputyInvite} from '../../../lib/deputy-invites';
import {OFFICER_LIMITS} from '../../../lib/absence-officer';
import {jsonPrivate as json} from '../../../lib/api-response';
import {liftLoginLock, loginLockedUntil, staffLockKeys} from '../../../lib/login-lock';

export const dynamic = 'force-dynamic';

const email = z.string().trim().toLowerCase().email().max(200);
const accountId = z.string().uuid();
const bodySchema = z.discriminatedUnion('op', [
  z.object({op: z.literal('add'), fullName: z.string().trim().min(OFFICER_LIMITS.name.min).max(OFFICER_LIMITS.name.max), email}),
  z.object({op: z.literal('set-active'), id: accountId, active: z.boolean()}),
  z.object({op: z.literal('resend'), id: accountId}),
  z.object({op: z.literal('unlock'), id: accountId}),
  z.object({op: z.literal('remove'), id: accountId, confirmEmail: email}),
]);

type OfficerRow = {
  id: string; full_name: string; email: string; active: number; activated_at: string | null; first_login_at: string | null; invited_at: string | null;
  invitation_status: string | null; invitation_error_code: string | null; granted_by_name: string; granted_at: string; school_name: string;
};

/** Which school this call is for: the session's, and only a real school (the legacy MAIN data cannot have accounts). */
async function ownSchool(): Promise<{schoolId: string; role: string} | null> {
  const access = await getKhotwaAccess();
  if (!access || (access.role !== 'main_admin' && access.role !== 'deputy')) return null;
  return {schoolId: access.schoolId, role: access.role};
}

export async function GET() {
  const who = await ownSchool();
  if (!who) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (who.schoolId === 'default') return json({officers: [], limit: OFFICER_LIMITS.perSchool, legacy: true});
  try {
    const rows = (await env.DB!.prepare(
      `SELECT a.id, a.full_name, a.email, a.active, a.activated_at, a.first_login_at, a.invited_at, a.invitation_status, a.invitation_error_code,
              o.granted_by_name, o.granted_at, s.name AS school_name
         FROM khotwa_absence_officer_accounts o JOIN khotwa_accounts a ON a.id = o.account_id JOIN khotwa_schools s ON s.id = a.school_id
        WHERE o.school_id = ?1 AND a.school_id = ?1 ORDER BY a.created_at DESC`,
    ).bind(who.schoolId).all<OfficerRow>()).results;
    const lockedUntil = new Map<string, number>();
    for (const row of rows) lockedUntil.set(row.id, await loginLockedUntil(env.DB!, staffLockKeys(row.email)));
    return json({
      limit: OFFICER_LIMITS.perSchool,
      officers: rows.map((row) => ({
        signInLocked: (lockedUntil.get(row.id) ?? 0) > 0,
        id: row.id, name: row.full_name, email: row.email, active: row.active === 1, activated: !!row.activated_at, signedIn: !!row.first_login_at,
        invitation: {status: row.invitation_status ?? '', errorCode: row.invitation_error_code ?? '', at: row.invited_at ?? ''},
        grantedBy: row.granted_by_name, grantedAt: row.granted_at,
      })),
    });
  } catch {
    return json({error: 'تعذر تحميل مسؤولي الغياب'}, 503);
  }
}

export async function POST(request: Request) {
  const denied = await denyReadOnlyWrite();
  if (denied) return denied;
  const who = await ownSchool();
  const user = await getChatGPTUser();
  if (!who || !user) return json({error: 'يرجى تسجيل الدخول'}, 401);
  if (!trustedBrowserOrigin(request, env.KHOTWA_PUBLIC_ORIGINS, true)) return json({error: 'طلب غير مسموح'}, 403);
  if (!request.headers.get('content-type')?.includes('application/json')) return json({error: 'صيغة غير صحيحة'}, 400);
  if (who.schoolId === 'default') return json({error: 'MAIN هو قسم بيانات سابق وليس مدرسة لإضافة حسابات جديدة'}, 400);
  let body: z.infer<typeof bodySchema>;
  try {
    const text = await request.text();
    if (text.length > 4000) return json({error: 'الطلب كبير جدًا'}, 413);
    body = bodySchema.parse(JSON.parse(text));
  } catch {
    return json({error: 'بيانات غير صحيحة'}, 400);
  }
  const db = env.DB!;
  try {
    if (body.op === 'add') {
      const school = await db.prepare('SELECT id, name FROM khotwa_schools WHERE id = ? AND active = 1').bind(who.schoolId).first<{id: string; name: string}>();
      if (!school) return json({error: 'المدرسة غير فعالة'}, 400);
      if (body.email === (env.KHOTWA_ADMIN_EMAIL || '').toLowerCase()) return json({error: 'هذا البريد مخصص لمدير النظام'}, 409);
      if (await db.prepare('SELECT 1 FROM khotwa_accounts WHERE email = ?').bind(body.email).first()) return json({error: 'هذا البريد مستخدم في حساب آخر'}, 409);
      const taken = (await db.prepare('SELECT COUNT(*) AS n FROM khotwa_absence_officer_accounts WHERE school_id = ?').bind(who.schoolId).first<{n: number}>())?.n ?? 0;
      if (taken >= OFFICER_LIMITS.perSchool) return json({error: 'بلغت المدرسة الحد الأعلى لمسؤولي الغياب'}, 409);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await db.batch([
        db.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,invitation_status) VALUES(?,?,?,?,'deputy','!pending-invitation!',1,1,?,'queued')").bind(id, who.schoolId, body.email, body.fullName, now),
        db.prepare('INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES(?,?,?,?,?)').bind(id, who.schoolId, user.userId, user.displayName.slice(0, 150), now),
      ]);
      const delivery = await issueDeputyInvite(db, env, {id, email: body.email, full_name: body.fullName, school_name: school.name}, undefined, 'absence_officer');
      return json({ok: true, id, invitationStatus: delivery.status, invitationErrorCode: delivery.errorCode ?? null});
    }
    // Every other change names the account, the officer table and this school: nothing else can be reached through an id.
    const officer = await db.prepare(
      `SELECT a.id, a.email, a.full_name, s.name AS school_name FROM khotwa_absence_officer_accounts o JOIN khotwa_accounts a ON a.id = o.account_id
         JOIN khotwa_schools s ON s.id = a.school_id WHERE a.id = ?1 AND o.school_id = ?2 AND a.school_id = ?2`,
    ).bind(body.id, who.schoolId).first<{id: string; email: string; full_name: string; school_name: string}>();
    if (!officer) return json({error: 'الحساب غير موجود'}, 404);
    if (body.op === 'set-active') {
      // A new session version signs the officer out at once, wherever he is signed in.
      await db.prepare('UPDATE khotwa_accounts SET active = ?, session_version = session_version + 1 WHERE id = ?').bind(body.active ? 1 : 0, officer.id).run();
      return json({ok: true});
    }
    if (body.op === 'unlock') {
      return json({ok: true, lifted: await liftLoginLock(db, staffLockKeys(officer.email))});
    }
    if (body.op === 'resend') {
      const live = await db.prepare('SELECT 1 FROM khotwa_accounts a JOIN khotwa_schools s ON s.id = a.school_id WHERE a.id = ? AND a.active = 1 AND s.active = 1').bind(officer.id).first();
      if (!live) return json({error: 'الحساب غير مفعّل'}, 404);
      const delivery = await issueDeputyInvite(db, env, officer, undefined, 'absence_officer');
      return json({ok: true, invitationStatus: delivery.status, invitationErrorCode: delivery.errorCode ?? null});
    }
    if (body.confirmEmail !== officer.email) return json({error: 'اكتب البريد الإلكتروني نفسه للتأكيد'}, 400);
    await db.batch([
      db.prepare('DELETE FROM khotwa_deputy_invites WHERE account_id = ?').bind(officer.id),
      db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id = ?').bind(officer.id),
      db.prepare('DELETE FROM khotwa_absence_officer_accounts WHERE account_id = ?').bind(officer.id),
      db.prepare('DELETE FROM khotwa_accounts WHERE id = ?').bind(officer.id),
    ]);
    return json({ok: true});
  } catch (error) {
    if (error instanceof Error && /UNIQUE/i.test(error.message)) return json({error: 'هذا البريد مستخدم في حساب آخر'}, 409);
    return json({error: 'تعذر تنفيذ الطلب'}, 503);
  }
}
