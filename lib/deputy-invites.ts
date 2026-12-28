/** Single-use deputy onboarding links; email acceptance is NOT recipient delivery. */
import {hashPassword} from './account-security.ts';
import {passwordUsesAllowedCharacters} from './password-policy.ts';
import {escapeHtml} from './html-escape.ts';
import {hex} from './crypto-utils.ts';
import {sendHostingerSmtp,SmtpStageError,SmtpRelayError} from './hostinger-smtp.ts';
import {staffLockKeys} from './login-lock.ts';
import {isAbsenceOfficer} from './absence-officer-account.ts';
import {isBusStaff} from './bus-account.ts';

export type InviteEnv = {
 DB?:D1Database;
 RESEND_API_KEY?:string;
 KHOTWA_FROM_EMAIL?:string;
 KHOTWA_APP_URL?:string;
 KHOTWA_PUBLIC_ORIGINS?:string;
 RESEND_WEBHOOK_SECRET?:string;
 KHOTWA_SMTP_HOST?:string;
 KHOTWA_SMTP_PORT?:string;
 KHOTWA_SMTP_USER?:string;
 KHOTWA_SMTP_PASSWORD?:string;
 KHOTWA_SMTP_RELAY_URL?:string;
 KHOTWA_SMTP_RELAY_TOKEN?:string;
};
export const INVITE_LIFETIME_MS = 48*60*60*1000;
/** Safe codes only: never store SMTP credentials, exception strings or invitation tokens. */
export type InviteFailureCode =
 | 'APP_URL_INVALID' | 'EMAIL_SENDER_MISSING' | 'EMAIL_PROVIDER_NOT_CONFIGURED'
 | 'SMTP_CREDENTIALS_INCOMPLETE' | 'SMTP_SENDER_MISMATCH' | 'SMTP_ADDRESS_INVALID'
 | 'SMTP_PORT_UNSUPPORTED' | 'SMTP_AUTH_FAILED' | 'SMTP_AUTH_UNSUPPORTED'
 | 'SMTP_SERVER_REJECTED' | 'SMTP_CONNECTION_FAILED' | 'SMTP_CONNECTION_TIMEOUT'
 | 'SMTP_TLS_FAILED' | 'SMTP_RUNTIME_UNSUPPORTED' | 'SMTP_PROTOCOL_ERROR'
 | 'RESEND_REQUEST_FAILED' | 'EMAIL_UNKNOWN_ERROR'
 | 'SMTP_STAGE_CONNECT' | 'SMTP_STAGE_GREETING' | 'SMTP_STAGE_EHLO' | 'SMTP_STAGE_AUTH'
 | 'SMTP_STAGE_MAIL_FROM' | 'SMTP_STAGE_RCPT_TO' | 'SMTP_STAGE_DATA' | 'SMTP_STAGE_ACCEPT';
export function safeFailureCode(error:unknown,provider:'smtp'|'resend'):InviteFailureCode{
 if(error instanceof SmtpRelayError)return error.code as InviteFailureCode;
 if(error instanceof SmtpStageError){
  if(error.failureType==='timeout')return 'SMTP_CONNECTION_TIMEOUT';
  if(error.failureType==='runtime'&&error.stage==='CONNECT')return 'SMTP_RUNTIME_UNSUPPORTED';
  // This identifies exactly which SMTP step failed, without logging sensitive values.
  return ('SMTP_STAGE_'+error.stage) as InviteFailureCode;
 }
 const msg=error instanceof Error?error.message:String(error||'');
 if(/SMTP_FROM must match SMTP_USER/i.test(msg))return 'SMTP_SENDER_MISMATCH';
 if(/Invalid SMTP mailbox/i.test(msg))return 'SMTP_ADDRESS_INVALID';
 if(/Only implicit TLS SMTP port 465/i.test(msg))return 'SMTP_PORT_UNSUPPORTED';
 if(/Missing SMTP credentials/i.test(msg))return 'SMTP_CREDENTIALS_INCOMPLETE';
 if(/SMTP server did not advertise supported authentication/i.test(msg))return 'SMTP_AUTH_UNSUPPORTED';
 const smtpCode=msg.match(/SMTP server returned (\d{3})/i)?.[1];
 if(smtpCode==='535'||smtpCode==='534'||smtpCode==='530')return 'SMTP_AUTH_FAILED';
 if(smtpCode)return 'SMTP_SERVER_REJECTED';
 if(/timeout|timed out|ETIMEDOUT|AbortError/i.test(msg))return 'SMTP_CONNECTION_TIMEOUT';
 if(/certificate|TLS|SSL|handshake|ERR_SSL/i.test(msg))return 'SMTP_TLS_FAILED';
 if(/cloudflare:sockets|unsupported.*socket|not implemented/i.test(msg))return 'SMTP_RUNTIME_UNSUPPORTED';
 if(/ECONN|ENOTFOUND|EAI_AGAIN|EHOST|network|socket|connection closed|connect failed/i.test(msg))return 'SMTP_CONNECTION_FAILED';
 if(/SMTP reply|SMTP response/i.test(msg))return 'SMTP_PROTOCOL_ERROR';
 return provider==='resend'?'RESEND_REQUEST_FAILED':'EMAIL_UNKNOWN_ERROR';
}

const encoder=new TextEncoder();
export const safeHtml=escapeHtml;
export async function tokenHash(token:string){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(token))));}
export function invitationOrigin(env:InviteEnv){
 const url=(env.KHOTWA_APP_URL||env.KHOTWA_PUBLIC_ORIGINS?.split(',')[0]||'').trim();
 try{const p=new URL(url);if(p.protocol==='https:'&&!p.username&&!p.password&&p.pathname==='/'&&!p.search&&!p.hash)return p.origin;}catch{}
 throw new Error('Configure KHOTWA_APP_URL with the exact public HTTPS origin');
}
/** Queue a fresh link. Return provider outcome, not a guessed delivery status. */
export async function issueDeputyInvite(db:D1Database,env:InviteEnv,account:{id:string;email:string;full_name:string;school_name:string},smtpSender=sendHostingerSmtp,role:'deputy'|'manager'|'absence_officer'|'bus_staff'='deputy',positionText?:string):Promise<{status:string;errorCode?:InviteFailureCode}>{
 const now=new Date().toISOString();
 // Invalidate older unconsumed invitations, then create a new hashed token.
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));
 const hash=await tokenHash(token);
 await db.batch([
  db.prepare('DELETE FROM khotwa_deputy_invites WHERE account_id=? AND consumed_at IS NULL').bind(account.id),
  db.prepare('INSERT INTO khotwa_deputy_invites(id,account_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),account.id,hash,Date.now()+INVITE_LIFETIME_MS,now),
  db.prepare("UPDATE khotwa_accounts SET invited_at=?,invitation_status='queued',email_accepted_at=NULL,email_delivered_at=NULL,email_provider_id=NULL,invitation_error_code=NULL WHERE id=?").bind(now,account.id),
  // A new link is a new way in: the sign-in lock on this e-mail is lifted with it (lib/login-lock.ts).
  ...staffLockKeys(account.email).map((key)=>db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind(key))
 ]);
 let origin:string;
 try{origin=invitationOrigin(env);}catch{return await markInviteFailure(db,account.id,'APP_URL_INVALID');}
 const usingSmtp=Boolean(env.KHOTWA_SMTP_USER||env.KHOTWA_SMTP_PASSWORD);
 if(!env.KHOTWA_FROM_EMAIL)return await markInviteFailure(db,account.id,'EMAIL_SENDER_MISSING');
 if(usingSmtp&&(!env.KHOTWA_SMTP_USER||!env.KHOTWA_SMTP_PASSWORD))return await markInviteFailure(db,account.id,'SMTP_CREDENTIALS_INCOMPLETE');
 if(!usingSmtp&&!env.RESEND_API_KEY)return await markInviteFailure(db,account.id,'EMAIL_PROVIDER_NOT_CONFIGURED');
 const link=origin+'/activate?token='+token;
 // A bus account is told what it is (operator, driver, escort) by the caller; the other roles have one fixed title each.
 const position=role==='bus_staff'?(positionText||'من طاقم النقل المدرسي'):role==='manager'?'مدير المدرسة':role==='absence_officer'?'مسؤول الغياب':'وكيل شؤون الطلاب';
 const html=`<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#17313d"><h2>دعوة الانضمام إلى نظام خطوة</h2><p>مرحباً ${safeHtml(account.full_name)}،</p><p>تم تعيينك ${position} في ${safeHtml(account.school_name)}.</p><p>لإنشاء كلمة المرور وتفعيل حسابك، افتح الرابط الآتي خلال 48 ساعة:</p><p><a href="${safeHtml(link)}" style="background:#0f766c;color:#fff;padding:12px 18px;text-decoration:none;border-radius:8px">تفعيل الحساب وتعيين كلمة المرور</a></p><p>إذا لم تتوقع هذه الدعوة، تجاهل الرسالة. لن يطلب منك فريق خطوة إرسال كلمة المرور بالبريد.</p><p>تطوير فريق نظام خطوة لإدارة المدارس</p></div>`;
 try{
  if(usingSmtp){
   await smtpSender({host:env.KHOTWA_SMTP_HOST||'smtp.hostinger.com',port:Number(env.KHOTWA_SMTP_PORT||'465'),user:env.KHOTWA_SMTP_USER!,password:env.KHOTWA_SMTP_PASSWORD!,from:env.KHOTWA_FROM_EMAIL!,relayUrl:env.KHOTWA_SMTP_RELAY_URL,relayToken:env.KHOTWA_SMTP_RELAY_TOKEN,to:account.email,subject:'خطوة | تفعيل حساب '+position,html,text:`مرحباً ${account.full_name}،\nتم تعيينك ${position} في ${account.school_name}.\nافتح الرابط التالي لتفعيل الحساب وتعيين كلمة المرور خلال 48 ساعة:\n${link}\nتطوير فريق نظام خطوة لإدارة المدارس`});
   await db.prepare("UPDATE khotwa_accounts SET invitation_status='smtp_accepted',email_accepted_at=? WHERE id=? AND invited_at=?").bind(new Date().toISOString(),account.id,now).run();
   return {status:'smtp_accepted'};
  }
  const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':account.id+':'+hash.slice(0,25)},body:JSON.stringify({from:env.KHOTWA_FROM_EMAIL,to:[account.email],subject:'خطوة | تفعيل حساب '+position,html})});
  const data=await r.json() as {id?:string};
  if(!r.ok||!data.id)throw new Error('Email provider declined request');
  await db.prepare("UPDATE khotwa_accounts SET invitation_status=COALESCE((SELECT status FROM khotwa_deputy_email_events WHERE email_id=?),'accepted'),email_delivered_at=(SELECT CASE WHEN status='delivered' THEN seen_at ELSE NULL END FROM khotwa_deputy_email_events WHERE email_id=?),email_accepted_at=?,email_provider_id=? WHERE id=? AND invited_at=?").bind(data.id,data.id,new Date().toISOString(),data.id,account.id,now).run();
  return {status:'accepted'};
 }catch(error){
  if(error instanceof SmtpStageError)console.error('khotwa_smtp_stage_failure',{stage:error.stage,failureType:error.failureType});
  // No plaintext token is ever returned in the admin API or retained in the DB.
  return await markInviteFailure(db,account.id,safeFailureCode(error,usingSmtp?'smtp':'resend'));
 }
}
async function markInviteFailure(db:D1Database,id:string,errorCode:InviteFailureCode):Promise<{status:string;errorCode:InviteFailureCode}>{
 await db.prepare("UPDATE khotwa_accounts SET invitation_status='failed',invitation_error_code=? WHERE id=? AND invitation_status='queued'").bind(errorCode,id).run();
 // Avoid logging raw SMTP exceptions: they can contain mailbox addresses and credentials.
 console.error('khotwa_deputy_invitation_failed',{accountId:id,errorCode});
 return {status:'failed',errorCode};
}
export async function activationAccount(db:D1Database,token:string):Promise<{id:string;full_name:string;email:string;school_name:string;role:'deputy'|'manager'|'absence_officer'|'bus_staff'}|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 const account=await db.prepare("SELECT a.id,a.full_name,a.email,s.name AS school_name,CASE WHEN EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=a.id) THEN 'manager' ELSE 'deputy' END AS role FROM khotwa_deputy_invites i JOIN khotwa_accounts a ON a.id=i.account_id JOIN khotwa_schools s ON s.id=a.school_id WHERE i.token_hash=? AND i.consumed_at IS NULL AND i.expires_at>? AND a.active=1 AND s.active=1").bind(await tokenHash(token),Date.now()).first<{id:string;full_name:string;email:string;school_name:string;role:'deputy'|'manager'|'absence_officer'|'bus_staff'}>();
 // An absence officer is a school account with a row in its own table: the activation page names the role (not «the agent»).
 if(account?.role==='deputy'&&await isAbsenceOfficer(db,account.id))account.role='absence_officer';
 else if(account?.role==='deputy'&&await isBusStaff(db,account.id))account.role='bus_staff';
 return account;
}
export async function activateDeputy(db:D1Database,token:string,password:string):Promise<boolean>{
 if(password.length<12||password.length>128||!passwordUsesAllowedCharacters(password))return false;
 const account=await activationAccount(db,token);if(!account)return false;
 const passwordHash=await hashPassword(password),now=new Date().toISOString(),consumption=now+'#'+crypto.randomUUID();
 // Both writes are committed together; only the first accepted token may change a password.
 const results=await db.batch([
  db.prepare('UPDATE khotwa_deputy_invites SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL AND expires_at>?').bind(consumption,await tokenHash(token),Date.now()),
  db.prepare('UPDATE khotwa_accounts SET password_hash=?,activated_at=COALESCE(activated_at,?),password_set_at=?,first_login_at=NULL,session_version=session_version+1 WHERE id=? AND active=1 AND EXISTS (SELECT 1 FROM khotwa_deputy_invites WHERE token_hash=? AND consumed_at=?)').bind(passwordHash,now,now,account.id,await tokenHash(token),consumption)
 ]);
 return Boolean(results[0].meta.changes&&results[1].meta.changes);
}
function base64Bytes(value:string):Uint8Array|null{
 try{const s=atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4));return Uint8Array.from(s,c=>c.charCodeAt(0));}catch{return null;}
}
export async function verifyResendWebhook(body:string,headers:Headers,secret:string):Promise<boolean>{
 const id=headers.get('svix-id')||'',ts=headers.get('svix-timestamp')||'',signature=headers.get('svix-signature')||'';
 if(!id||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300||!secret.startsWith('whsec_'))return false;
 const keyBytes=base64Bytes(secret.slice(6));if(!keyBytes||keyBytes.length<16)return false;
 const key=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['verify']);
 for(const item of signature.split(' ')){
  const parts=item.split(',');if(parts.length!==2||parts[0]!=='v1')continue;
  const sig=base64Bytes(parts[1]);if(sig&&await crypto.subtle.verify('HMAC',key,sig,encoder.encode(id+'.'+ts+'.'+body)))return true;
 }
 return false;
}
