/**
 * A parent's optional e-mail (migration 0065, docs/ACCOUNT-SECURITY.md). A parent is known by a mobile number; this adds an address used only to
 * get back into the account («نسيت كلمة المرور», lib/password-reset.ts) and for security notices. Rules:
 *
 *   - it is the parent's choice: nothing changes for a parent who adds none;
 *   - an address is stored only after the parent opens the link mailed to it (30 minutes, once, 256-bit token kept as a SHA-256), so nobody
 *     can attach somebody else's mailbox to an account; opening the page changes nothing, only its button spends the link;
 *   - adding, changing or removing it asks for the current password (app/api/parent/email), and wrong guesses count with the password
 *     change's (ten in a quarter of an hour);
 *   - an address belongs to one parent at most, and never to an account that already signs in with it (a school account, the cafeteria
 *     administrator, the system administrator): the answer is the same «we sent a link if it can be used», so nobody can ask which addresses exist;
 *   - the address a parent had before is told («changed», «removed»); the link a reset had mailed to it stops working;
 *   - mails to one address are counted (three an hour), and so are the parent's own requests (five an hour).
 */
import {adminCredentials} from './admin-credentials.ts';
import {maskEmail} from './account-profile.ts';
import {hex} from './crypto-utils.ts';
import {invitationOrigin,safeFailureCode,safeHtml,tokenHash,type InviteEnv} from './deputy-invites.ts';
import {mailSettingsProblem,normalizeResetEmail,reportMailFailure,sendAccountMail,spendAllowance,type ResetEnv,type ResetMail,type ResetMailer} from './password-reset.ts';
import {parentLinkedSchools} from './parent-identities.ts';

export const PARENT_EMAIL_LIFETIME_MS=30*60_000;
export const PARENT_EMAIL_PER_PARENT=5;
export const PARENT_EMAIL_PER_ADDRESS=3;
export const PARENT_EMAIL_WINDOW_MS=60*60_000;
/** Where the mailed link opens (lib/standalone-auth.ts). */
export const PARENT_EMAIL_CONFIRM_PATH='/account/verify-parent-email';

const frame=(inner:string)=>`<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#17313d">${inner}<p style="color:#52626b;font-size:13px">خطوة • Khotwa</p></div>`;

/** The mail that carries the confirmation link to the NEW address. */
export function parentEmailConfirmMail(email:string,link:string):ResetMail{
 return {
  to:email,subject:'خطوة | تأكيد البريد الإلكتروني • Confirm your e-mail',
  html:frame(`<h2>تأكيد البريد الإلكتروني</h2><p>طُلب ربط هذا البريد بحساب ولي أمر في خطوة لاستعادة كلمة المرور عند نسيانها. افتح الرابط الآتي خلال 30 دقيقة، وهو يعمل مرة واحدة.</p><p><a href="${safeHtml(link)}" style="display:inline-block;background:#174f42;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">تأكيد البريد</a></p><p style="color:#52626b;font-size:13px">إن لم تطلب ذلك فتجاهل هذه الرسالة؛ لن يُربط البريد بأي حساب.</p><hr/><p dir="ltr" lang="en">Someone asked to link this address to a parent account in Khotwa, to recover the password if it is forgotten. Open <a href="${safeHtml(link)}">this link</a> within 30 minutes (it works once). If this was not you, ignore this message: the address will not be linked to any account.</p>`),
  text:`طُلب ربط هذا البريد بحساب ولي أمر في خطوة لاستعادة كلمة المرور عند نسيانها.\nافتح الرابط خلال 30 دقيقة (يعمل مرة واحدة):\n${link}\nإن لم تطلب ذلك فتجاهل هذه الرسالة؛ لن يُربط البريد بأي حساب.\n\nSomeone asked to link this address to a parent account in Khotwa, to recover the password if it is forgotten. Open the link within 30 minutes (it works once). If this was not you, ignore this message.`
 };
}
/**
 * The notices the OLD address gets (OWASP: tell the owner of the address that was there, so a stolen session cannot move the account away quietly).
 * 'requested': another address was asked for (nothing changes until it confirms); 'changed': the address was replaced; 'removed': it was taken off.
 * The other address is masked, and nothing in the mail can be used to sign in.
 */
export function parentEmailNotice(kind:'requested'|'changed'|'removed',oldEmail:string,newEmail=''):ResetMail{
 const masked=newEmail?safeHtml(maskEmail(newEmail)):'';
 const ar=kind==='requested'?`طُلب ربط حساب ولي الأمر في خطوة ببريد آخر <bdi dir="ltr">${masked}</bdi>. لن يتغير شيء إلا بعد تأكيد العنوان الجديد خلال 30 دقيقة.`
  :kind==='changed'?`أصبح بريد استعادة كلمة المرور لحساب ولي الأمر في خطوة <bdi dir="ltr">${masked}</bdi> بدلًا من هذا البريد.`
  :'أُزيل هذا البريد من حساب ولي الأمر في خطوة، فلن تُرسل إليه روابط استعادة كلمة المرور بعد الآن.';
 const en=kind==='requested'?`Someone asked to link this parent account in Khotwa to another address (${masked}). Nothing changes unless the new address confirms within 30 minutes.`
  :kind==='changed'?`The password-recovery address of this parent account in Khotwa is now ${masked} instead of this one.`
  :'This address was removed from a parent account in Khotwa, so password-recovery links will no longer be sent to it.';
 const subject=kind==='requested'?'خطوة | طلب تغيير البريد الإلكتروني • E-mail change requested':kind==='changed'?'خطوة | تم تغيير البريد الإلكتروني • E-mail changed':'خطوة | أُزيل البريد الإلكتروني • E-mail removed';
 return {
  to:oldEmail,subject,
  html:frame(`<h2>${kind==='requested'?'طلب تغيير البريد الإلكتروني':kind==='changed'?'تم تغيير البريد الإلكتروني':'أُزيل البريد الإلكتروني'}</h2><p>${ar}</p><p>إن لم تكن أنت فغيّر كلمة المرور فورًا وتواصل مع مدرسة ابنك.</p><hr/><p dir="ltr" lang="en">${en} If this was not you, change your password now and contact your child's school.</p>`),
  text:`${ar.replace(/<[^>]+>/g,'')}\nإن لم تكن أنت فغيّر كلمة المرور فورًا وتواصل مع مدرسة ابنك.\n\n${en.replace(/<[^>]+>/g,'')} If this was not you, change your password now and contact your child's school.`
 };
}
async function tell(env:InviteEnv,mailer:ResetMailer,mail:ResetMail){
 try{await mailer(env,mail);}catch(error){console.error('khotwa_parent_email_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
}
/** An address a parent may not take: one that already belongs to another parent or signs in to another kind of account. */
export async function parentEmailTaken(db:D1Database,env:ResetEnv,email:string,phone:string):Promise<boolean>{
 const used=await db.prepare('SELECT 1 AS used FROM khotwa_accounts WHERE lower(email)=? UNION ALL SELECT 1 FROM fushati_users WHERE lower(email)=? UNION ALL SELECT 1 FROM khotwa_parent_identities WHERE email=? AND phone<>?').bind(email,email,email,phone).first();
 if(used)return true;
 const admin=await adminCredentials({DB:db,KHOTWA_ADMIN_EMAIL:env.KHOTWA_ADMIN_EMAIL,KHOTWA_ADMIN_PASSWORD_HASH:env.KHOTWA_ADMIN_PASSWORD_HASH});
 return (admin.email||'').trim().toLowerCase()===email;
}
export type ParentEmail={email:string|null};
/** What the parent sees: the confirmed address, or none. An address still waiting for its link is deliberately not shown: it would tell the parent which addresses cannot be used. */
export async function parentEmail(db:D1Database,phone:string):Promise<ParentEmail>{
 const row=await db.prepare('SELECT email FROM khotwa_parent_identities WHERE phone=?').bind(phone).first<{email:string|null}>();
 return {email:row?.email||null};
}
export type RequestOutcome='sent'|'ignored'|'invalid'|'same'|'limited'|'failed';
/**
 * Mails a confirmation link to a new address for a parent. 'sent' and 'ignored' look the same to the person (an address that cannot be
 * used gets nothing and says nothing); 'failed' means the mail could not leave (it is reported in Server health and the allowance is given back).
 */
export async function requestParentEmail(db:D1Database,env:ResetEnv,phone:string,rawEmail:string,mailer:ResetMailer=sendAccountMail,now=Date.now()):Promise<RequestOutcome>{
 const email=normalizeResetEmail(rawEmail);if(!email)return 'invalid';
 const current=await parentEmail(db,phone);
 if(current.email===email)return 'same';
 const parentKey='parentmail:'+phone,addressKey='parentmail-to:'+await tokenHash('khotwa-parent-email|'+email);
 if(!await spendAllowance(db,parentKey,PARENT_EMAIL_PER_PARENT,now,PARENT_EMAIL_WINDOW_MS))return 'limited';
 if(!await spendAllowance(db,addressKey,PARENT_EMAIL_PER_ADDRESS,now,PARENT_EMAIL_WINDOW_MS))return 'limited';
 const refund=async()=>{for(const key of [parentKey,addressKey])try{await db.prepare('UPDATE khotwa_reset_limits SET requests=MAX(requests-1,0) WHERE id=?').bind(key).run();}catch{/* the allowance only stays spent */}};
 const fail=async(code:Parameters<typeof reportMailFailure>[1])=>{await refund();await reportMailFailure(db,code,now,'Parent e-mail confirmation was not sent','/api/parent/email');return 'failed' as const;};
 if(await parentEmailTaken(db,env,email,phone))return 'ignored';
 let origin:string;try{origin=invitationOrigin(env);}catch{console.error('khotwa_parent_email_failed',{code:'APP_URL_INVALID'});return fail('APP_URL_INVALID');}
 const missing=mailer===sendAccountMail?mailSettingsProblem(env):null;
 if(missing){console.error('khotwa_parent_email_failed',{code:missing});return fail(missing);}
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),hashed=await tokenHash(token);
 await db.batch([
  db.prepare('DELETE FROM khotwa_parent_email_changes WHERE phone=?').bind(phone),
  db.prepare('INSERT INTO khotwa_parent_email_changes(token_hash,phone,new_email,expires_at,created_at) VALUES(?,?,?,?,?)').bind(hashed,phone,email,now+PARENT_EMAIL_LIFETIME_MS,new Date(now).toISOString())
 ]);
 try{
  await mailer(env,parentEmailConfirmMail(email,origin+PARENT_EMAIL_CONFIRM_PATH+'?token='+token));
 }catch(error){
  await db.prepare('DELETE FROM khotwa_parent_email_changes WHERE token_hash=?').bind(hashed).run();
  const code=safeFailureCode(error,env.KHOTWA_SMTP_USER||env.KHOTWA_SMTP_PASSWORD?'smtp':'resend');
  console.error('khotwa_parent_email_failed',{code:'MAIL_NOT_SENT',errorCode:code,name:error instanceof Error?error.name:'unknown'});
  return fail(code);
 }
 // The confirmation left: the address the parent had is told that another one was asked for (best effort; it never undoes the request).
 if(current.email)await tell(env,mailer,parentEmailNotice('requested',current.email,email));
 return 'sent';
}
/** The address a still-valid confirmation link is for. Does not spend the link. */
export async function parentEmailTarget(db:D1Database,token:string,now=Date.now()):Promise<{phone:string;email:string}|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 const row=await db.prepare('SELECT c.phone,c.new_email FROM khotwa_parent_email_changes c JOIN khotwa_parent_identities i ON i.phone=c.phone WHERE c.token_hash=? AND c.expires_at>?').bind(await tokenHash(token),now).first<{phone:string;new_email:string}>();
 return row?{phone:row.phone,email:row.new_email}:null;
}
export type ConfirmOutcome={ok:true;email:string}|{ok:false;reason:'invalid'|'taken'};
/** Spends the link and keeps the address. Only the first request to spend it changes anything. */
export async function confirmParentEmail(db:D1Database,env:ResetEnv,token:string,mailer:ResetMailer=sendAccountMail,now=Date.now()):Promise<ConfirmOutcome>{
 const target=await parentEmailTarget(db,token,now);if(!target)return {ok:false,reason:'invalid'};
 if(!(await parentLinkedSchools(db,target.phone)).length)return {ok:false,reason:'invalid'};
 if(await parentEmailTaken(db,env,target.email,target.phone))return {ok:false,reason:'taken'};
 const hashed=await tokenHash(token),before=await db.prepare('SELECT email FROM khotwa_parent_identities WHERE phone=?').bind(target.phone).first<{email:string|null}>();
 let results:D1Result[];
 try{
  results=await db.batch([
   db.prepare('UPDATE khotwa_parent_identities SET email=?,email_verified_at=? WHERE phone=? AND EXISTS(SELECT 1 FROM khotwa_parent_email_changes WHERE token_hash=? AND phone=? AND expires_at>?)').bind(target.email,new Date(now).toISOString(),target.phone,hashed,target.phone,now),
   db.prepare('DELETE FROM khotwa_parent_email_changes WHERE phone=?').bind(target.phone),
   // A reset link mailed to the address the parent had must not work once the address has changed.
   db.prepare('DELETE FROM khotwa_parent_resets WHERE phone=?').bind(target.phone)
  ]);
 }catch{return {ok:false,reason:'taken'};}
 if(!results[0].meta.changes)return {ok:false,reason:'invalid'};
 if(before?.email&&before.email!==target.email)await tell(env,mailer,parentEmailNotice('changed',before.email,target.email));
 return {ok:true,email:target.email};
}
/** Takes the address off the account (the parent asked for it), and tells the address that was there. */
export async function removeParentEmail(db:D1Database,env:ResetEnv,phone:string,mailer:ResetMailer=sendAccountMail):Promise<boolean>{
 const before=await db.prepare('SELECT email FROM khotwa_parent_identities WHERE phone=?').bind(phone).first<{email:string|null}>();
 if(!before)return false;
 await db.batch([
  db.prepare('UPDATE khotwa_parent_identities SET email=NULL,email_verified_at=NULL WHERE phone=?').bind(phone),
  db.prepare('DELETE FROM khotwa_parent_email_changes WHERE phone=?').bind(phone),
  db.prepare('DELETE FROM khotwa_parent_resets WHERE phone=?').bind(phone)
 ]);
 if(before.email)await tell(env,mailer,parentEmailNotice('removed',before.email));
 return true;
}
