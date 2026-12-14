import {sendHostingerSmtp} from './hostinger-smtp.ts';
import {hex} from './crypto-utils.ts';
import {invitationOrigin,safeHtml,tokenHash} from './deputy-invites.ts';
import type {InviteEnv} from './deputy-invites.ts';
import {sendAccountMail,type ResetMail,type ResetMailer} from './password-reset.ts';

/** «a•••@school.sa»: enough for the owner to recognise the address, not enough to copy it. */
export const maskEmail=(email:string)=>{const [name,domain]=email.split('@');return name&&domain?name.slice(0,1)+'•••@'+domain:'•••';};
const frame=(inner:string)=>`<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#17313d">${inner}<p style="color:#52626b;font-size:13px">خطوة • Khotwa</p></div>`;
/**
 * The notices the OLD address gets (OWASP: tell the owner of the old address, so a stolen session cannot move the account away quietly).
 * 'requested': someone asked to move the account to another address (nothing changes until the new address confirms).
 * 'changed': the account now signs in with another address.
 * The new address is masked; nothing in the mail can be used to sign in.
 */
export function emailChangeNotice(kind:'requested'|'changed',account:{email:string;full_name:string},newEmail:string):ResetMail{
 const masked=maskEmail(newEmail),name=safeHtml(account.full_name);
 const ar=kind==='requested'
  ?`طُلب تغيير البريد الإلكتروني لحسابك في خطوة إلى <bdi dir="ltr">${safeHtml(masked)}</bdi>. لن يتغير شيء إلا بعد تأكيد العنوان الجديد خلال 30 دقيقة.`
  :`أصبح حسابك في خطوة يُفتح بالبريد <bdi dir="ltr">${safeHtml(masked)}</bdi> بدلًا من هذا البريد، وأُنهيت الجلسات المفتوحة.`;
 const en=kind==='requested'
  ?`Someone asked to change your Khotwa account's e-mail to ${safeHtml(masked)}. Nothing changes unless the new address confirms within 30 minutes.`
  :`Your Khotwa account now signs in with ${safeHtml(masked)} instead of this address, and its open sessions were ended.`;
 const subject=kind==='requested'?'خطوة | طلب تغيير البريد الإلكتروني • E-mail change requested':'خطوة | تم تغيير البريد الإلكتروني • E-mail changed';
 return {to:account.email,subject,
  html:frame(`<h2>${kind==='requested'?'طلب تغيير البريد الإلكتروني':'تم تغيير البريد الإلكتروني'}</h2><p>مرحباً ${name}،</p><p>${ar}</p><p>إن لم تكن أنت فغيّر كلمة المرور فورًا وتواصل مع مدير النظام.</p><hr/><p dir="ltr" lang="en">${en} If this was not you, change your password now and contact your system administrator.</p>`),
  text:`مرحباً ${account.full_name}،\n${ar.replace(/<[^>]+>/g,'')}\nإن لم تكن أنت فغيّر كلمة المرور فورًا وتواصل مع مدير النظام.\n\n${en} If this was not you, change your password now and contact your system administrator.`};
}
async function tell(env:InviteEnv|undefined,mailer:ResetMailer,mail:ResetMail){
 if(!env)return;
 try{await mailer(env,mail);}catch(error){console.error('khotwa_email_change_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
}
export async function requestAgentEmailChange(db:D1Database,env:InviteEnv,accountId:string,newEmail:string,mailer:ResetMailer=sendAccountMail){
 const token=hex(crypto.getRandomValues(new Uint8Array(32))),hash=await tokenHash(token);
 const origin=invitationOrigin(env);
 await db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id=?').bind(accountId).run();
 await db.prepare('INSERT INTO khotwa_account_email_changes(token_hash,account_id,new_email,expires_at,created_at) VALUES(?,?,?,?,?)').bind(hash,accountId,newEmail,Date.now()+30*60_000,new Date().toISOString()).run();
 const link=origin+'/account/verify-email?token='+token;
 try{
  if(!env.KHOTWA_SMTP_USER||!env.KHOTWA_SMTP_PASSWORD||!env.KHOTWA_FROM_EMAIL)throw new Error('Mail not configured');
  await sendHostingerSmtp({host:env.KHOTWA_SMTP_HOST||'smtp.hostinger.com',port:Number(env.KHOTWA_SMTP_PORT||465),user:env.KHOTWA_SMTP_USER,password:env.KHOTWA_SMTP_PASSWORD,from:env.KHOTWA_FROM_EMAIL,relayUrl:env.KHOTWA_SMTP_RELAY_URL,relayToken:env.KHOTWA_SMTP_RELAY_TOKEN,to:newEmail,subject:'خطوة | تأكيد تغيير البريد الإلكتروني',html:`<div dir="rtl" lang="ar"><h2>تأكيد البريد الإلكتروني</h2><p>طلبت تغيير بريد وكيل شؤون الطلاب في خطوة. افتح الرابط الآمن خلال 30 دقيقة لتأكيد عنوانك الجديد. إذا لم تطلب التغيير، تجاهل الرسالة.</p><p><a href="${safeHtml(link)}">تأكيد البريد الإلكتروني الجديد</a></p></div>`,text:'للتأكد من بريدك الجديد في خطوة، افتح الرابط خلال 30 دقيقة:\n'+link});
 }catch(error){await db.prepare('DELETE FROM khotwa_account_email_changes WHERE token_hash=?').bind(hash).run();throw error;}
 // The confirmation left: the current address is told that a change was asked for (best effort; it never undoes the request).
 const current=await db.prepare('SELECT email,full_name FROM khotwa_accounts WHERE id=?').bind(accountId).first<{email:string;full_name:string}>();
 if(current&&current.email!==newEmail)await tell(env,mailer,emailChangeNotice('requested',current,newEmail));
}
export async function verifyAgentEmailChange(db:D1Database,token:string,env?:InviteEnv,mailer:ResetMailer=sendAccountMail){
 if(!/^[a-f0-9]{64}$/.test(token))return {ok:false,error:'رابط غير صالح'};
 const hash=await tokenHash(token);
 const row=await db.prepare("SELECT e.account_id,e.new_email,a.id,a.email AS old_email,a.full_name FROM khotwa_account_email_changes e JOIN khotwa_accounts a ON a.id=e.account_id JOIN khotwa_schools s ON s.id=a.school_id WHERE e.token_hash=? AND e.expires_at>? AND a.active=1 AND a.activated_at IS NOT NULL AND s.active=1 AND NOT EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=a.id)").bind(hash,Date.now()).first<{account_id:string;new_email:string;old_email:string;full_name:string}>();
 if(!row)return {ok:false,error:'انتهت صلاحية رابط التأكيد أو لم يعد صالحًا'};
 const exists=await db.prepare('SELECT id FROM khotwa_accounts WHERE email=? AND id<>?').bind(row.new_email,row.account_id).first();
 if(exists)return {ok:false,error:'هذا البريد الإلكتروني مستخدم بالفعل'};
 // One verification URL can only be applied once; revokes prior sessions.
 const updated=await db.prepare('UPDATE khotwa_accounts SET email=?,session_version=session_version+1 WHERE id=? AND active=1 AND EXISTS(SELECT 1 FROM khotwa_account_email_changes WHERE token_hash=? AND account_id=? AND expires_at>?)').bind(row.new_email,row.account_id,hash,row.account_id,Date.now()).run();
 if(!updated.meta.changes)return {ok:false,error:'تعذر إكمال التغيير'};
 await db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id=?').bind(row.account_id).run();
 await tell(env,mailer,emailChangeNotice('changed',{email:row.old_email,full_name:row.full_name},row.new_email));
 return {ok:true,error:''};
}
