/**
 * «نسيت كلمة المرور»: self-service password reset for the accounts that sign in with an e-mail (Student Affairs agent, school
 * manager, absence officer). Written to NIST SP 800-63B §5.1.1.2 and the OWASP Forgot Password Cheat Sheet:
 *
 *   - the answer never says whether the address is registered (same page, same words);
 *   - the link holds a random 256-bit token; only its SHA-256 is stored; it lasts 30 minutes and works once; asking again replaces it;
 *   - opening the link changes nothing (mail scanners open links); only the form's POST spends the token;
 *   - requests are counted per e-mail and per network source in an hour, so the form cannot flood an inbox;
 *   - a new password goes through the shared policy (lib/password-policy.ts), every signed-in session of the account is ended
 *     (session_version + 1), any pending e-mail change is cancelled, the sign-in lock is lifted, and the owner is told by e-mail.
 *
 * The system administrator is served too (migration 0062), by the same rules, unless the owner turns it off (KHOTWA_ADMIN_EMAIL_RESET=off):
 * the link goes only to the administrator's own e-mail, it belongs to the credentials as they were when it was made (any later change
 * of them, in the console or by another reset, makes it worthless), and a school account with the same e-mail is served first.
 *
 * The cafeteria (Fushati) administrator is served the same way (migration 0063, fushati_password_resets). So is a parent who has added an
 * e-mail and confirmed it (migration 0065, khotwa_parent_resets, lib/parent-email.ts): the link goes only to that confirmed address and is
 * tied to the password and the address as they were. Nobody else is: a cafeteria agent (an employee), a driver and an escort have no e-mail
 * to send to (the driver and the escort have a stand-in «bus:<number>»), and a parent who added none is known by a mobile number only.
 */
import {hashPassword} from './account-security.ts';
import {adminCredentials} from './admin-credentials.ts';
import {cafeteriaLockKeys,parentLockKeys} from './login-lock.ts';
import {parentLinkedSchools} from './parent-identities.ts';
import {sendHostingerSmtp} from './hostinger-smtp.ts';
import {hex} from './crypto-utils.ts';
import {invitationOrigin,safeFailureCode,safeHtml,tokenHash,type InviteEnv,type InviteFailureCode} from './deputy-invites.ts';
import {recordIssue} from './app-diagnostics.ts';
import {normalizeIssue} from './app-report.ts';
import {checkPassword,firstPasswordProblem} from './password-policy.ts';

export const RESET_LIFETIME_MS=30*60_000;
export const RESET_WINDOW_MS=60*60_000;
export const RESET_PER_EMAIL=3;
export const RESET_PER_SOURCE=20;
export type ResetMail={to:string;subject:string;html:string;text:string};
export type ResetMailer=(env:InviteEnv,mail:ResetMail)=>Promise<void>;
/** Whose link it is: a school account (khotwa_accounts), the cafeteria administrator (fushati_users), the system administrator, or a parent (khotwa_parent_identities). */
export type ResetKind='account'|'cafeteria'|'admin'|'parent';
export type ResetAccount={id:string;full_name:string;email:string;school_name:string;kind?:ResetKind;/** A parent's mobile number (the name a parent's password may not contain). */phone?:string};

export function normalizeResetEmail(value:string):string|null{
 const email=value.trim().toLowerCase();
 return email.length<=200&&/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(email)?email:null;
}
/** A network source reduced to a short hash, so the table never keeps an address. */
export async function sourceKey(request:Request):Promise<string>{
 const raw=(request.headers.get('cf-connecting-ip')||request.headers.get('x-forwarded-for')?.split(',')[0]||'unknown').trim().slice(0,64);
 return 'src:'+(await tokenHash('khotwa-reset-source|'+raw)).slice(0,24);
}
/** Counts one request and says whether it is still within the allowance of the current window (an hour unless said otherwise). */
export async function spendAllowance(db:D1Database,id:string,max:number,now=Date.now(),windowMs=RESET_WINDOW_MS):Promise<boolean>{
 const row=await db.prepare('INSERT INTO khotwa_reset_limits(id,window_start,requests) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET window_start=CASE WHEN window_start<? THEN ? ELSE window_start END,requests=CASE WHEN window_start<? THEN 1 ELSE requests+1 END RETURNING requests')
  .bind(id,now,now-windowMs,now,now-windowMs).first<{requests:number}>();
 return !!row&&row.requests<=max;
}
/** What is missing before a single mail can leave, named like the invitation's codes (so the same words mean the same thing everywhere). Null when the settings are complete. */
export function mailSettingsProblem(env:InviteEnv):InviteFailureCode|null{
 const smtp=Boolean(env.KHOTWA_SMTP_USER||env.KHOTWA_SMTP_PASSWORD);
 if(!env.KHOTWA_FROM_EMAIL)return 'EMAIL_SENDER_MISSING';
 if(smtp&&(!env.KHOTWA_SMTP_USER||!env.KHOTWA_SMTP_PASSWORD))return 'SMTP_CREDENTIALS_INCOMPLETE';
 if(!smtp&&!env.RESEND_API_KEY)return 'EMAIL_PROVIDER_NOT_CONFIGURED';
 return null;
}
const RESET_FAILURE_HINTS:Partial<Record<InviteFailureCode,string>>={
 APP_URL_INVALID:'KHOTWA_APP_URL ليس أصل الموقع الصحيح (https وبلا مسار)',
 EMAIL_SENDER_MISSING:'KHOTWA_FROM_EMAIL غير مضبوط',
 SMTP_CREDENTIALS_INCOMPLETE:'اسم مستخدم البريد أو كلمة مروره ناقص',
 EMAIL_PROVIDER_NOT_CONFIGURED:'لا إعدادات بريد (SMTP أو Resend)',
 SMTP_SENDER_MISMATCH:'عنوان المرسل يجب أن يطابق مستخدم SMTP',
 SMTP_AUTH_FAILED:'رفض خادم البريد اسم المستخدم أو كلمة المرور',
 SMTP_SERVER_REJECTED:'رفض خادم البريد الرسالة',
 SMTP_CONNECTION_TIMEOUT:'انتهت مهلة الاتصال بخادم البريد',
 SMTP_CONNECTION_FAILED:'تعذّر الاتصال بخادم البريد',
 SMTP_TLS_FAILED:'فشل التشفير مع خادم البريد',
 SMTP_STAGE_CONNECT:'تعذّر الوصول إلى مرحّل البريد الداخلي أو خادم البريد',
 SMTP_STAGE_AUTH:'فشلت مصادقة صندوق البريد',
 SMTP_STAGE_RCPT_TO:'رفض خادم البريد عنوان المستلم',
 SMTP_STAGE_DATA:'رفض خادم البريد نص الرسالة'
};
/**
 * The page tells everyone the same thing, so a mail that never left would be invisible. This keeps one counted line in the system
 * administrator's Diagnostics tab (kind «api», route /forgot-password): only the safe code (written with spaces, because the report cleaner
 * replaces any 28-character word with «token»), never an address, a token or a server reply.
 */
export async function reportMailFailure(db:D1Database,code:InviteFailureCode,now:number,what='Password reset e-mail was not sent',route='/forgot-password'):Promise<void>{
 const report=normalizeIssue({kind:'api',message:what+': '+code.replace(/_/g,' '),detail:RESET_FAILURE_HINTS[code]||'',route});
 if(report)await recordIssue(db,report,{role:'system',accountKey:'',schoolId:'',channel:'web',appVersion:'',platform:'server'},new Date(now));
}
const reportResetFailure=(db:D1Database,code:InviteFailureCode,now:number)=>reportMailFailure(db,code,now);
/** Gives back one request of an hour's allowance: a mail that could not leave must not use up the person's three tries. */
async function refundAllowance(db:D1Database,id:string):Promise<void>{
 try{await db.prepare('UPDATE khotwa_reset_limits SET requests=MAX(requests-1,0) WHERE id=?').bind(id).run();}catch{/* the allowance only stays spent */}
}
/** The default mailer: the configured SMTP mailbox, or Resend when that is what the deployment uses. Throws when the mail did not leave. */
export const sendAccountMail:ResetMailer=async(env,mail)=>{
 if(!env.KHOTWA_FROM_EMAIL)throw new Error('Mail not configured');
 if(env.KHOTWA_SMTP_USER||env.KHOTWA_SMTP_PASSWORD){
  if(!env.KHOTWA_SMTP_USER||!env.KHOTWA_SMTP_PASSWORD)throw new Error('Mail not configured');
  await sendHostingerSmtp({host:env.KHOTWA_SMTP_HOST||'smtp.hostinger.com',port:Number(env.KHOTWA_SMTP_PORT||465),user:env.KHOTWA_SMTP_USER,password:env.KHOTWA_SMTP_PASSWORD,from:env.KHOTWA_FROM_EMAIL,relayUrl:env.KHOTWA_SMTP_RELAY_URL,relayToken:env.KHOTWA_SMTP_RELAY_TOKEN,...mail});
  return;
 }
 if(!env.RESEND_API_KEY)throw new Error('Mail not configured');
 const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.KHOTWA_FROM_EMAIL,to:[mail.to],subject:mail.subject,html:mail.html,text:mail.text})});
 if(!r.ok)throw new Error('Email provider declined request');
};
export const passwordChangedMail=(account:{full_name:string;email:string;school_name:string}):ResetMail=>({
 to:account.email,subject:'خطوة | تم تغيير كلمة المرور',
 html:frame(`<h2>تم تغيير كلمة المرور</h2><p>مرحباً ${safeHtml(account.full_name)}،</p><p>تم تعيين كلمة مرور جديدة لحسابك في ${safeHtml(account.school_name)} وأُنهيت الجلسات المفتوحة.</p><p>إن لم تكن أنت من فعل ذلك فتواصل مع مدير النظام فورًا.</p>`),
 text:`مرحباً ${account.full_name}،\nتم تعيين كلمة مرور جديدة لحسابك في ${account.school_name} وأُنهيت الجلسات المفتوحة.\nإن لم تكن أنت من فعل ذلك فتواصل مع مدير النظام فورًا.`
});
const frame=(inner:string)=>`<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#17313d">${inner}<p style="color:#52626b;font-size:13px">خطوة • نظام إدارة أعمال الوكيل المدرسي</p></div>`;

export const ADMIN_RESET_ID='system-admin';
/** What the reset needs from the settings besides the mail's: the administrator's own e-mail and hash (the console may have replaced them in the database) and the owner's off switch. */
export type ResetEnv=InviteEnv&{KHOTWA_ADMIN_EMAIL?:string;KHOTWA_ADMIN_PASSWORD_HASH?:string;KHOTWA_ADMIN_EMAIL_RESET?:string};
/** The owner can switch the administrator's e-mail reset off with KHOTWA_ADMIN_EMAIL_RESET=off (also 0, false, no, disabled); the school accounts' reset is not affected. */
export function adminResetEnabled(env:{KHOTWA_ADMIN_EMAIL_RESET?:string}):boolean{
 return !['off','0','false','no','disabled'].includes((env.KHOTWA_ADMIN_EMAIL_RESET||'').trim().toLowerCase());
}
/** The administrator as he is now (settings or the console's database copy), or null when his reset is off or he has no e-mail. */
async function currentAdmin(db:D1Database,env:ResetEnv):Promise<{email:string;hash:string;version:number}|null>{
 if(!adminResetEnabled(env))return null;
 const admin=await adminCredentials({DB:db,KHOTWA_ADMIN_EMAIL:env.KHOTWA_ADMIN_EMAIL,KHOTWA_ADMIN_PASSWORD_HASH:env.KHOTWA_ADMIN_PASSWORD_HASH});
 const email=(admin.email||'').trim().toLowerCase();
 return email?{email,hash:admin.passwordHash,version:admin.version}:null;
}
const adminName=(language:'ar'|'en')=>language==='en'?'System administrator':'مدير النظام';
const adminResetMail=(email:string,link:string):ResetMail=>({
 to:email,subject:'خطوة | استعادة كلمة مرور مدير النظام',
 html:frame(`<h2>استعادة كلمة مرور مدير النظام</h2><p>وصلنا طلب لتعيين كلمة مرور جديدة لحساب مدير النظام. افتح الرابط الآتي خلال 30 دقيقة، وهو يعمل مرة واحدة فقط:</p><p><a href="${safeHtml(link)}" style="background:#0f766c;color:#fff;padding:12px 18px;text-decoration:none;border-radius:8px;display:inline-block">تعيين كلمة مرور جديدة</a></p><p>إن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة المرور الحالية لم تتغير.</p>`),
 text:`وصلنا طلب لتعيين كلمة مرور جديدة لحساب مدير النظام.\nافتح الرابط خلال 30 دقيقة (يعمل مرة واحدة):\n${link}\nإن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة المرور الحالية لم تتغير.`
});
const adminPasswordChangedMail=(email:string):ResetMail=>({
 to:email,subject:'خطوة | تم تغيير كلمة مرور مدير النظام',
 html:frame(`<h2>تم تغيير كلمة مرور مدير النظام</h2><p>تم تعيين كلمة مرور جديدة لحساب مدير النظام وأُنهيت الجلسات المفتوحة.</p><p>إن لم تكن أنت من فعل ذلك فاحمِ بريدك الإلكتروني فورًا ثم غيّر كلمة المرور من لوحة الإدارة.</p>`),
 text:`تم تعيين كلمة مرور جديدة لحساب مدير النظام وأُنهيت الجلسات المفتوحة.\nإن لم تكن أنت من فعل ذلك فاحمِ بريدك الإلكتروني فورًا ثم غيّر كلمة المرور من لوحة الإدارة.`
});
const cafeteriaResetMail=(user:{full_name:string;email:string},link:string):ResetMail=>({
 to:user.email,subject:'فسحتي | استعادة كلمة المرور',
 html:frame(`<h2>استعادة كلمة المرور</h2><p>مرحباً ${safeHtml(user.full_name)}،</p><p>وصلنا طلب لتعيين كلمة مرور جديدة لحسابك في فسحتي. افتح الرابط الآتي خلال 30 دقيقة، وهو يعمل مرة واحدة فقط:</p><p><a href="${safeHtml(link)}" style="background:#0f766c;color:#fff;padding:12px 18px;text-decoration:none;border-radius:8px;display:inline-block">تعيين كلمة مرور جديدة</a></p><p>إن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.</p>`),
 text:`مرحباً ${user.full_name}،\nوصلنا طلب لتعيين كلمة مرور جديدة لحسابك في فسحتي.\nافتح الرابط خلال 30 دقيقة (يعمل مرة واحدة):\n${link}\nإن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.`
});
const cafeteriaPasswordChangedMail=(user:{full_name:string;email:string}):ResetMail=>({
 to:user.email,subject:'فسحتي | تم تغيير كلمة المرور',
 html:frame(`<h2>تم تغيير كلمة المرور</h2><p>مرحباً ${safeHtml(user.full_name)}،</p><p>تم تعيين كلمة مرور جديدة لحسابك في فسحتي وأُنهيت الجلسات المفتوحة.</p><p>إن لم تكن أنت من فعل ذلك فتواصل مع مدير النظام فورًا.</p>`),
 text:`مرحباً ${user.full_name}،\nتم تعيين كلمة مرور جديدة لحسابك في فسحتي وأُنهيت الجلسات المفتوحة.\nإن لم تكن أنت من فعل ذلك فتواصل مع مدير النظام فورًا.`
});

const parentResetMail=(email:string,link:string):ResetMail=>({
 to:email,subject:'خطوة | استعادة كلمة المرور • Password reset',
 html:frame(`<h2>استعادة كلمة المرور</h2><p>وصلنا طلب لتعيين كلمة مرور جديدة لحساب ولي الأمر المرتبط بهذا البريد في خطوة. افتح الرابط الآتي خلال 30 دقيقة، وهو يعمل مرة واحدة.</p><p><a href="${safeHtml(link)}" style="display:inline-block;background:#174f42;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">تعيين كلمة مرور جديدة</a></p><p style="color:#52626b;font-size:13px">إن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.</p><hr/><p dir="ltr" lang="en">We received a request to set a new password for the parent account linked to this address in Khotwa. Open <a href="${safeHtml(link)}">this link</a> within 30 minutes (it works once). If you did not ask for it, ignore this message: your password has not changed.</p>`),
 text:`وصلنا طلب لتعيين كلمة مرور جديدة لحساب ولي الأمر المرتبط بهذا البريد في خطوة.\nافتح الرابط خلال 30 دقيقة (يعمل مرة واحدة):\n${link}\nإن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.\n\nWe received a request to set a new password for the parent account linked to this address in Khotwa. Open the link within 30 minutes (it works once). If you did not ask for it, ignore this message.`
});
const parentPasswordChangedMail=(email:string):ResetMail=>({
 to:email,subject:'خطوة | تم تغيير كلمة المرور • Password changed',
 html:frame(`<h2>تم تغيير كلمة المرور</h2><p>تم تعيين كلمة مرور جديدة لحساب ولي الأمر في خطوة وأُنهيت الجلسات المفتوحة.</p><p>إن لم تكن أنت من فعل ذلك فتواصل مع مدرسة ابنك فورًا.</p><hr/><p dir="ltr" lang="en">A new password was set for the parent account in Khotwa and its open sessions were ended. If this was not you, contact your child's school now.</p>`),
 text:`تم تعيين كلمة مرور جديدة لحساب ولي الأمر في خطوة وأُنهيت الجلسات المفتوحة.\nإن لم تكن أنت من فعل ذلك فتواصل مع مدرسة ابنك فورًا.\n\nA new password was set for the parent account in Khotwa and its open sessions were ended. If this was not you, contact your child's school now.`
});

/** How a link is held for one kind of person, how it is taken back when the mail cannot leave, and the mail that carries it. */
type Pending={hold:(hashed:string,now:number)=>D1PreparedStatement[];withdraw:string;mail:(link:string)=>ResetMail};
/**
 * Whose address this is. A school account (Student Affairs, manager, absence officer, bus operator) is served first, then the cafeteria
 * administrator, then the system administrator, then a parent whose confirmed address this is. A driver and an escort (who sign in with an
 * ID number) are left out even if an address was ever put on their account, and so is a cafeteria agent (an employee).
 */
async function findPending(db:D1Database,env:ResetEnv,email:string):Promise<Pending|null>{
 const account=await db.prepare('SELECT a.id,a.full_name,a.email,s.name AS school_name FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.email=? AND a.active=1 AND a.activated_at IS NOT NULL AND s.active=1 AND NOT EXISTS(SELECT 1 FROM khotwa_bus_accounts b WHERE b.account_id=a.id AND b.kind IN (\'driver\',\'escort\'))').bind(email).first<ResetAccount>();
 if(account)return {
  hold:(hashed,now)=>[
   db.prepare('DELETE FROM khotwa_password_resets WHERE account_id=?').bind(account.id),
   db.prepare('INSERT INTO khotwa_password_resets(token_hash,account_id,expires_at,created_at) VALUES(?,?,?,?)').bind(hashed,account.id,now+RESET_LIFETIME_MS,new Date(now).toISOString())
  ],
  withdraw:'DELETE FROM khotwa_password_resets WHERE token_hash=?',
  mail:link=>({
   to:account.email,subject:'خطوة | استعادة كلمة المرور',
   html:frame(`<h2>استعادة كلمة المرور</h2><p>مرحباً ${safeHtml(account.full_name)}،</p><p>وصلنا طلب لتعيين كلمة مرور جديدة لحسابك في ${safeHtml(account.school_name)}. افتح الرابط الآتي خلال 30 دقيقة، وهو يعمل مرة واحدة فقط:</p><p><a href="${safeHtml(link)}" style="background:#0f766c;color:#fff;padding:12px 18px;text-decoration:none;border-radius:8px;display:inline-block">تعيين كلمة مرور جديدة</a></p><p>إن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.</p>`),
   text:`مرحباً ${account.full_name}،\nوصلنا طلب لتعيين كلمة مرور جديدة لحسابك في ${account.school_name}.\nافتح الرابط خلال 30 دقيقة (يعمل مرة واحدة):\n${link}\nإن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.`
  })
 };
 // Only the administrator of the cafeteria: never an agent (an employee), who signs in with a mobile number or an ID.
 const manager=await db.prepare("SELECT id,full_name,email,session_version FROM fushati_users WHERE email=? AND role='fushati_admin' AND active=1 AND activated_at IS NOT NULL").bind(email).first<{id:string;full_name:string;email:string;session_version:number}>();
 if(manager)return {
  hold:(hashed,now)=>[
   db.prepare('DELETE FROM fushati_password_resets WHERE user_id=?').bind(manager.id),
   db.prepare('INSERT INTO fushati_password_resets(token_hash,user_id,credential_version,expires_at,created_at) VALUES(?,?,?,?,?)').bind(hashed,manager.id,manager.session_version,now+RESET_LIFETIME_MS,new Date(now).toISOString())
  ],
  withdraw:'DELETE FROM fushati_password_resets WHERE token_hash=?',
  mail:link=>cafeteriaResetMail(manager,link)
 };
 const admin=await currentAdmin(db,env);
 if(admin?.email===email)return {
  hold:(hashed,now)=>[
   db.prepare('DELETE FROM khotwa_admin_resets').bind(),
   db.prepare('INSERT INTO khotwa_admin_resets(token_hash,credential_version,expires_at,created_at) VALUES(?,?,?,?)').bind(hashed,admin.version,now+RESET_LIFETIME_MS,new Date(now).toISOString())
  ],
  withdraw:'DELETE FROM khotwa_admin_resets WHERE token_hash=?',
  mail:link=>adminResetMail(admin.email,link)
 };
 // A parent: only an address the parent confirmed from the mailbox itself (lib/parent-email.ts), and only while the number still has a school.
 const parent=await db.prepare('SELECT phone,session_version FROM khotwa_parent_identities WHERE email=? AND email_verified_at IS NOT NULL').bind(email).first<{phone:string;session_version:number}>();
 if(parent&&(await parentLinkedSchools(db,parent.phone)).length)return {
  hold:(hashed,now)=>[
   db.prepare('DELETE FROM khotwa_parent_resets WHERE phone=?').bind(parent.phone),
   db.prepare('INSERT INTO khotwa_parent_resets(token_hash,phone,email,credential_version,expires_at,created_at) VALUES(?,?,?,?,?,?)').bind(hashed,parent.phone,email,parent.session_version,now+RESET_LIFETIME_MS,new Date(now).toISOString())
  ],
  withdraw:'DELETE FROM khotwa_parent_resets WHERE token_hash=?',
  mail:link=>parentResetMail(email,link)
 };
 return null;
}
/**
 * Starts a reset for an e-mail address. Always resolves with no detail the caller could show: the page says the same thing whether
 * a mail was sent, the address is unknown, the account is not active, or the allowance is used up.
 */
export async function requestPasswordReset(db:D1Database,env:ResetEnv,rawEmail:string,source:string,mailer:ResetMailer=sendAccountMail,now=Date.now()):Promise<'sent'|'ignored'>{
 const email=normalizeResetEmail(rawEmail);if(!email)return 'ignored';
 // Both counters are always spent, so the answer's timing does not tell a real address from a made-up one by the limiter alone.
 const emailKey='email:'+await tokenHash('khotwa-reset-email|'+email);
 const emailOk=await spendAllowance(db,emailKey,RESET_PER_EMAIL,now);
 const sourceOk=await spendAllowance(db,source,RESET_PER_SOURCE,now);
 if(!emailOk||!sourceOk)return 'ignored';
 const pending=await findPending(db,env,email);
 if(!pending)return 'ignored';
 let origin:string;try{origin=invitationOrigin(env);}catch{console.error('khotwa_password_reset_failed',{code:'APP_URL_INVALID'});await refundAllowance(db,emailKey);await reportResetFailure(db,'APP_URL_INVALID',now);return 'ignored';}
 // Only the real mailer needs the settings; a test's own mailer brings what it needs.
 const missing=mailer===sendAccountMail?mailSettingsProblem(env):null;
 if(missing){console.error('khotwa_password_reset_failed',{code:missing});await refundAllowance(db,emailKey);await reportResetFailure(db,missing,now);return 'ignored';}
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),hashed=await tokenHash(token);
 await db.batch(pending.hold(hashed,now));
 const link=origin+'/reset-password?token='+token;
 try{
  await mailer(env,pending.mail(link));
  return 'sent';
 }catch(error){
  // The link was never delivered, so it is withdrawn. Only a safe name is logged: no address, token or SMTP detail.
  await db.prepare(pending.withdraw).bind(hashed).run();
  const code=safeFailureCode(error,env.KHOTWA_SMTP_USER||env.KHOTWA_SMTP_PASSWORD?'smtp':'resend');
  console.error('khotwa_password_reset_failed',{code:'MAIL_NOT_SENT',errorCode:code,name:error instanceof Error?error.name:'unknown'});
  await refundAllowance(db,emailKey);
  await reportResetFailure(db,code,now);
  return 'ignored';
 }
}
/** The account a still-valid link belongs to. Does not spend the token. */
export async function resetAccount(db:D1Database,token:string,now=Date.now()):Promise<ResetAccount|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 return db.prepare('SELECT a.id,a.full_name,a.email,s.name AS school_name FROM khotwa_password_resets r JOIN khotwa_accounts a ON a.id=r.account_id JOIN khotwa_schools s ON s.id=a.school_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>? AND a.active=1 AND a.activated_at IS NOT NULL AND s.active=1').bind(await tokenHash(token),now).first<ResetAccount>();
}
/** The administrator's link, when it is still valid for the credentials he has now. Does not spend the token. */
async function resetAdmin(db:D1Database,env:ResetEnv,token:string,now:number,language:'ar'|'en'):Promise<ResetAccount|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 const admin=await currentAdmin(db,env);if(!admin)return null;
 const row=await db.prepare('SELECT 1 AS ok FROM khotwa_admin_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND credential_version=?').bind(await tokenHash(token),now,admin.version).first();
 return row?{id:ADMIN_RESET_ID,full_name:adminName(language),email:admin.email,school_name:'',kind:'admin'}:null;
}
/** The cafeteria administrator's link, when it is still valid for the credentials he has now. Does not spend the token. */
async function resetCafeteria(db:D1Database,token:string,now:number):Promise<ResetAccount|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 const row=await db.prepare("SELECT u.id,u.full_name,u.email FROM fushati_password_resets r JOIN fushati_users u ON u.id=r.user_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>? AND r.credential_version=u.session_version AND u.role='fushati_admin' AND u.active=1 AND u.activated_at IS NOT NULL").bind(await tokenHash(token),now).first<{id:string;full_name:string;email:string}>();
 return row?{...row,school_name:'فسحتي',kind:'cafeteria'}:null;
}
/** A parent's link, when it is still valid for the password and the address the parent has now. Does not spend the token. */
async function resetParent(db:D1Database,token:string,now:number,language:'ar'|'en'):Promise<ResetAccount|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 const row=await db.prepare('SELECT i.phone,i.email FROM khotwa_parent_resets r JOIN khotwa_parent_identities i ON i.phone=r.phone WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>? AND r.credential_version=i.session_version AND i.email=r.email AND i.email_verified_at IS NOT NULL').bind(await tokenHash(token),now).first<{phone:string;email:string}>();
 if(!row||!(await parentLinkedSchools(db,row.phone)).length)return null;
 return {id:'parent:'+row.phone,full_name:language==='en'?'Parent':'ولي الأمر',email:row.email,school_name:'',kind:'parent',phone:row.phone};
}
/** Whose link this is: a school account's, the cafeteria administrator's, the system administrator's, or a parent's. Does not spend the token. */
export async function resetTarget(db:D1Database,env:ResetEnv,token:string,now=Date.now(),language:'ar'|'en'='ar'):Promise<ResetAccount|null>{
 const account=await resetAccount(db,token,now);
 if(account)return {...account,kind:'account'};
 return await resetCafeteria(db,token,now)||await resetAdmin(db,env,token,now,language)||await resetParent(db,token,now,language);
}
export type ResetOutcome={ok:true;account:ResetAccount}|{ok:false;reason:'invalid'|'policy';message:string};
/** Spends the token and sets the new password. */
export async function completePasswordReset(db:D1Database,env:ResetEnv,token:string,password:string,confirm:string,mailer:ResetMailer=sendAccountMail,now=Date.now(),language:'ar'|'en'='ar'):Promise<ResetOutcome>{
 const en=language==='en';
 const invalid:ResetOutcome={ok:false,reason:'invalid',message:en?'This reset link was already used or has expired. Ask for a new one.':'رابط الاستعادة مستخدم أو منتهي الصلاحية. اطلب رابطًا جديدًا.'};
 const account=await resetTarget(db,env,token,now,language);if(!account)return invalid;
 if(password!==confirm)return {ok:false,reason:'policy',message:en?'The two passwords do not match':'كلمتا المرور غير متطابقتين'};
 const check=checkPassword(password,{email:account.email,name:account.phone??account.full_name});
 if(!check.ok)return {ok:false,reason:'policy',message:firstPasswordProblem(check,language)};
 const hashed=await tokenHash(token),passwordHash=await hashPassword(password),stamp=new Date(now).toISOString(),spent=stamp+'#'+crypto.randomUUID();
 if(account.kind==='admin')return completeAdminReset(db,env,account,hashed,passwordHash,stamp,spent,mailer,now,invalid);
 if(account.kind==='cafeteria')return completeCafeteriaReset(db,env,account,hashed,passwordHash,spent,mailer,now,invalid);
 if(account.kind==='parent')return completeParentReset(db,env,account,hashed,passwordHash,spent,mailer,now,invalid);
 // One batch: the token is spent and the password changes together, and only the first request to spend it can change anything.
 const results=await db.batch([
  db.prepare('UPDATE khotwa_password_resets SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?').bind(spent,hashed,now),
  db.prepare('UPDATE khotwa_accounts SET password_hash=?,password_set_at=?,session_version=session_version+1 WHERE id=? AND active=1 AND EXISTS(SELECT 1 FROM khotwa_password_resets WHERE token_hash=? AND used_at=?)').bind(passwordHash,stamp,account.id,hashed,spent),
  db.prepare('DELETE FROM khotwa_password_resets WHERE account_id=? AND used_at IS NULL').bind(account.id),
  db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id=? AND EXISTS(SELECT 1 FROM khotwa_password_resets WHERE token_hash=? AND used_at=?)').bind(account.id,hashed,spent)
 ]);
 if(!results[0].meta.changes||!results[1].meta.changes)return invalid;
 await db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind('login:'+account.email.toLowerCase()).run();
 try{
  await mailer(env,passwordChangedMail(account));
 }catch(error){console.error('khotwa_password_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
 return {ok:true,account};
}
/**
 * The administrator's new password. One batch: the link is spent only if it still belongs to the credentials he has now, and only the
 * request that spent it writes the new hash (session_version + 1 ends every administrator session). A password set here is kept in
 * khotwa_admin_credentials, which the sign-in reads before the server settings, so the old hash in the settings stops mattering.
 */
async function completeAdminReset(db:D1Database,env:ResetEnv,account:ResetAccount,hashed:string,passwordHash:string,stamp:string,spent:string,mailer:ResetMailer,now:number,invalid:ResetOutcome):Promise<ResetOutcome>{
 const admin=await currentAdmin(db,env);if(!admin)return invalid;
 const results=await db.batch([
  db.prepare('UPDATE khotwa_admin_resets SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND credential_version=?').bind(spent,hashed,now,admin.version),
  db.prepare('INSERT INTO khotwa_admin_credentials(id,email,password_hash,session_version,updated_at) SELECT 1,?,?,?,? WHERE EXISTS(SELECT 1 FROM khotwa_admin_resets WHERE token_hash=? AND used_at=?) ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash,session_version=excluded.session_version,updated_at=excluded.updated_at WHERE khotwa_admin_credentials.session_version=?')
   .bind(admin.email,passwordHash,admin.version+1,stamp,hashed,spent,admin.version),
  db.prepare('DELETE FROM khotwa_admin_resets WHERE used_at IS NULL').bind()
 ]);
 if(!results[0].meta.changes||!results[1].meta.changes)return invalid;
 await db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind('login:'+admin.email).run();
 try{
  await mailer(env,adminPasswordChangedMail(admin.email));
 }catch(error){console.error('khotwa_password_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
 return {ok:true,account};
}
/**
 * The cafeteria administrator's new password. One batch: the link is spent only if it still belongs to the credentials he has, and only
 * the request that spent it writes the new hash (session_version + 1 ends every session of his; «must change password» is cleared,
 * because he has just chosen it).
 */
async function completeCafeteriaReset(db:D1Database,env:ResetEnv,account:ResetAccount,hashed:string,passwordHash:string,spent:string,mailer:ResetMailer,now:number,invalid:ResetOutcome):Promise<ResetOutcome>{
 const user=await db.prepare("SELECT session_version,login_identifier FROM fushati_users WHERE id=? AND role='fushati_admin' AND active=1 AND activated_at IS NOT NULL").bind(account.id).first<{session_version:number;login_identifier:string}>();
 if(!user)return invalid;
 const results=await db.batch([
  db.prepare('UPDATE fushati_password_resets SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND credential_version=?').bind(spent,hashed,now,user.session_version),
  db.prepare("UPDATE fushati_users SET password_hash=?,session_version=session_version+1,must_change_password=0 WHERE id=? AND role='fushati_admin' AND active=1 AND session_version=? AND EXISTS(SELECT 1 FROM fushati_password_resets WHERE token_hash=? AND used_at=?)").bind(passwordHash,account.id,user.session_version,hashed,spent),
  db.prepare('DELETE FROM fushati_password_resets WHERE user_id=? AND used_at IS NULL').bind(account.id)
 ]);
 if(!results[0].meta.changes||!results[1].meta.changes)return invalid;
 for(const key of cafeteriaLockKeys({email:account.email,login_identifier:user.login_identifier}))await db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind(key).run();
 try{
  await mailer(env,cafeteriaPasswordChangedMail(account));
 }catch(error){console.error('khotwa_password_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
 return {ok:true,account};
}
/**
 * A parent's new password. One batch: the link is spent only if it still belongs to the password and the address the parent has, and only
 * the request that spent it writes the new hash (session_version + 1 ends every session of the parent; «must change password» is cleared,
 * because the parent has just chosen it).
 */
async function completeParentReset(db:D1Database,env:ResetEnv,account:ResetAccount,hashed:string,passwordHash:string,spent:string,mailer:ResetMailer,now:number,invalid:ResetOutcome):Promise<ResetOutcome>{
 const phone=account.phone||'';
 const row=await db.prepare('SELECT session_version FROM khotwa_parent_identities WHERE phone=? AND email=? AND email_verified_at IS NOT NULL').bind(phone,account.email).first<{session_version:number}>();
 if(!row)return invalid;
 const results=await db.batch([
  db.prepare('UPDATE khotwa_parent_resets SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? AND credential_version=? AND email=?').bind(spent,hashed,now,row.session_version,account.email),
  db.prepare('UPDATE khotwa_parent_identities SET password_hash=?,session_version=session_version+1,must_change_password=0 WHERE phone=? AND email=? AND session_version=? AND EXISTS(SELECT 1 FROM khotwa_parent_resets WHERE token_hash=? AND used_at=?)').bind(passwordHash,phone,account.email,row.session_version,hashed,spent),
  db.prepare('DELETE FROM khotwa_parent_resets WHERE phone=? AND used_at IS NULL').bind(phone)
 ]);
 if(!results[0].meta.changes||!results[1].meta.changes)return invalid;
 for(const key of parentLockKeys(phone))await db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind(key).run();
 try{
  await mailer(env,parentPasswordChangedMail(account.email));
 }catch(error){console.error('khotwa_password_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
 return {ok:true,account};
}
