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
 */
import {hashPassword} from './account-security.ts';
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
export type ResetAccount={id:string;full_name:string;email:string;school_name:string};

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
async function reportResetFailure(db:D1Database,code:InviteFailureCode,now:number):Promise<void>{
 const report=normalizeIssue({kind:'api',message:'Password reset e-mail was not sent: '+code.replace(/_/g,' '),detail:RESET_FAILURE_HINTS[code]||'',route:'/forgot-password'});
 if(report)await recordIssue(db,report,{role:'system',accountKey:'',schoolId:'',channel:'web',appVersion:'',platform:'server'},new Date(now));
}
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

/**
 * Starts a reset for an e-mail address. Always resolves with no detail the caller could show: the page says the same thing whether
 * a mail was sent, the address is unknown, the account is not active, or the allowance is used up.
 */
export async function requestPasswordReset(db:D1Database,env:InviteEnv,rawEmail:string,source:string,mailer:ResetMailer=sendAccountMail,now=Date.now()):Promise<'sent'|'ignored'>{
 const email=normalizeResetEmail(rawEmail);if(!email)return 'ignored';
 // Both counters are always spent, so the answer's timing does not tell a real address from a made-up one by the limiter alone.
 const emailKey='email:'+await tokenHash('khotwa-reset-email|'+email);
 const emailOk=await spendAllowance(db,emailKey,RESET_PER_EMAIL,now);
 const sourceOk=await spendAllowance(db,source,RESET_PER_SOURCE,now);
 if(!emailOk||!sourceOk)return 'ignored';
 const account=await db.prepare('SELECT a.id,a.full_name,a.email,s.name AS school_name FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.email=? AND a.active=1 AND a.activated_at IS NOT NULL AND s.active=1').bind(email).first<ResetAccount>();
 if(!account)return 'ignored';
 let origin:string;try{origin=invitationOrigin(env);}catch{console.error('khotwa_password_reset_failed',{code:'APP_URL_INVALID'});await refundAllowance(db,emailKey);await reportResetFailure(db,'APP_URL_INVALID',now);return 'ignored';}
 // Only the real mailer needs the settings; a test's own mailer brings what it needs.
 const missing=mailer===sendAccountMail?mailSettingsProblem(env):null;
 if(missing){console.error('khotwa_password_reset_failed',{code:missing});await refundAllowance(db,emailKey);await reportResetFailure(db,missing,now);return 'ignored';}
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),hashed=await tokenHash(token);
 await db.batch([
  db.prepare('DELETE FROM khotwa_password_resets WHERE account_id=?').bind(account.id),
  db.prepare('INSERT INTO khotwa_password_resets(token_hash,account_id,expires_at,created_at) VALUES(?,?,?,?)').bind(hashed,account.id,now+RESET_LIFETIME_MS,new Date(now).toISOString())
 ]);
 const link=origin+'/reset-password?token='+token;
 try{
  await mailer(env,{
   to:account.email,subject:'خطوة | استعادة كلمة المرور',
   html:frame(`<h2>استعادة كلمة المرور</h2><p>مرحباً ${safeHtml(account.full_name)}،</p><p>وصلنا طلب لتعيين كلمة مرور جديدة لحسابك في ${safeHtml(account.school_name)}. افتح الرابط الآتي خلال 30 دقيقة، وهو يعمل مرة واحدة فقط:</p><p><a href="${safeHtml(link)}" style="background:#0f766c;color:#fff;padding:12px 18px;text-decoration:none;border-radius:8px;display:inline-block">تعيين كلمة مرور جديدة</a></p><p>إن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.</p>`),
   text:`مرحباً ${account.full_name}،\nوصلنا طلب لتعيين كلمة مرور جديدة لحسابك في ${account.school_name}.\nافتح الرابط خلال 30 دقيقة (يعمل مرة واحدة):\n${link}\nإن لم تطلب ذلك فتجاهل هذه الرسالة؛ كلمة مرورك الحالية لم تتغير.`
  });
  return 'sent';
 }catch(error){
  // The link was never delivered, so it is withdrawn. Only a safe name is logged: no address, token or SMTP detail.
  await db.prepare('DELETE FROM khotwa_password_resets WHERE token_hash=?').bind(hashed).run();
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
export type ResetOutcome={ok:true;account:ResetAccount}|{ok:false;reason:'invalid'|'policy';message:string};
/** Spends the token and sets the new password. */
export async function completePasswordReset(db:D1Database,env:InviteEnv,token:string,password:string,confirm:string,mailer:ResetMailer=sendAccountMail,now=Date.now(),language:'ar'|'en'='ar'):Promise<ResetOutcome>{
 const en=language==='en';
 const invalid:ResetOutcome={ok:false,reason:'invalid',message:en?'This reset link was already used or has expired. Ask for a new one.':'رابط الاستعادة مستخدم أو منتهي الصلاحية. اطلب رابطًا جديدًا.'};
 const account=await resetAccount(db,token,now);if(!account)return invalid;
 if(password!==confirm)return {ok:false,reason:'policy',message:en?'The two passwords do not match':'كلمتا المرور غير متطابقتين'};
 const check=checkPassword(password,{email:account.email,name:account.full_name});
 if(!check.ok)return {ok:false,reason:'policy',message:firstPasswordProblem(check,language)};
 const hashed=await tokenHash(token),passwordHash=await hashPassword(password),stamp=new Date(now).toISOString(),spent=stamp+'#'+crypto.randomUUID();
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
