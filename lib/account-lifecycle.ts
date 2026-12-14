/**
 * «حذف الحساب» and «تنزيل بياناتي»: the two account rights every signed-in person has, whatever their role.
 *
 *   /account/delete  A request to delete the account (Apple guideline 5.1.1(v), Google Play's account-deletion rule, PDPL right to erasure).
 *                    Accounts here are created by the school, so this is the pattern Google Classroom, Seesaw and PowerSchool use for
 *                    school-managed accounts: the person asks in the app or on the web, the request reaches the system administrator, who
 *                    deletes or switches off the account with the tools that already exist and marks the request done (or declined, with a
 *                    note). The person confirms with their password, may give a reason, may cancel while it is open, and is told by
 *                    e-mail when they have an address. It is also the public web address for the stores: a visitor who is not signed in
 *                    is sent to the sign-in page and comes back here.
 *   /account/data    The account's own data as a JSON file (PDPL right of access): who the account is, its sign-ins, its e-mail change
 *                    in progress, its deletion requests, a parent's linked schools and phones, and the list of changes it made (time and
 *                    action only). The school's records about students are the school's to give and are not in it.
 *
 * Both are answered by the gateway itself (lib/standalone-auth.ts) for every role except the system administrator, as plain pages with
 * the sign-in pages' look and Content-Security-Policy. The administrator's side is listDeletionRequests / resolveDeletionRequest
 * (app/api/admin/account-requests) and markDeletionDone, called by the existing delete operations.
 */
import {verifyPassword} from './account-security.ts';
import {safeHtml,type InviteEnv} from './deputy-invites.ts';
import {sendAccountMail,spendAllowance,type ResetMail,type ResetMailer} from './password-reset.ts';
import {authPage,escapeAuthHtml,passwordField} from './auth-pages.ts';
import {parentLinkedSchools} from './parent-identities.ts';
import {channelOf} from './login-stamps.ts';

export type LifecycleClaim={e:string;uid:string;role:string;sid:string;phone?:string};
export type LifecycleEnv=InviteEnv&{KHOTWA_ADMIN_EMAIL?:string};
export const DELETION_ROLES=['manager','deputy','absence_officer','parent','fushati_admin','fushati_agent'] as const;
export const DELETION_REASON_MAX=500;
export type DeletionStatus='pending'|'completed'|'declined'|'cancelled';
export type DeletionRequest={id:string;account_key:string;role:string;school_id:string;school_name:string;full_name:string;contact_email:string;contact_phone:string;reason:string;channel:string;status:DeletionStatus;requested_at:string;resolved_at:string|null;resolved_by:string;note:string};

const ROLE_TEXT:Record<string,[string,string]>={manager:['مدير المدرسة','School manager'],deputy:['وكيل شؤون الطلاب','Student Affairs agent'],absence_officer:['مسؤول الغياب','Absence officer'],parent:['ولي أمر','Parent'],fushati_admin:['مدير فسحتي','Cafeteria administrator'],fushati_agent:['موظف المقصف','Cafeteria agent']};
const HOME:Record<string,string>={manager:'/manager',deputy:'/',absence_officer:'/absence',parent:'/parent',fushati_admin:'/fushati/admin',fushati_agent:'/fushati/agent'};
const SCHOOL_ACCOUNT=new Set(['manager','deputy','absence_officer']);
const t=(en:boolean,ar:string,english:string)=>en?english:ar;
const riyadh=(iso:string,en:boolean)=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat(en?'en-GB':'ar-SA-u-nu-latn',{timeZone:'Asia/Riyadh',dateStyle:'medium',timeStyle:'short'}).format(d);};

/** The key a request is filed under: the account id, or «parent:» + the mobile for a parent (the same key the sign-in stamps use). */
export const accountKey=(claim:LifecycleClaim)=>claim.role==='parent'?'parent:'+(claim.phone||''):claim.uid;
/** The allowance a password check here spends: the same counter as the account's own password-change form. */
const allowanceKey=(claim:LifecycleClaim)=>claim.role==='parent'?'acct:parent:'+(claim.phone||''):claim.role.startsWith('fushati_')?'acct:fushati:'+claim.uid:'acct:'+claim.uid;

type Own={name:string;email:string;phone:string;passwordHash:string;schoolId:string;schools:{id:string;name:string}[];created:string|null;activated:string|null;passwordSet:string|null;firstLogin:string|null};
/** The signed-in person's own account row, read fresh. Null when it is gone or the role has no account here. */
export async function ownAccount(db:D1Database,claim:LifecycleClaim):Promise<Own|null>{
 if(SCHOOL_ACCOUNT.has(claim.role)){
  const r=await db.prepare('SELECT a.email,a.full_name,a.password_hash,a.school_id,a.created_at,a.activated_at,a.password_set_at,a.first_login_at,s.name AS school_name FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.id=?').bind(claim.uid).first<{email:string;full_name:string;password_hash:string;school_id:string;created_at:string;activated_at:string|null;password_set_at:string|null;first_login_at:string|null;school_name:string}>();
  return r?{name:r.full_name,email:r.email,phone:'',passwordHash:r.password_hash,schoolId:r.school_id,schools:[{id:r.school_id,name:r.school_name}],created:r.created_at,activated:r.activated_at,passwordSet:r.password_set_at,firstLogin:r.first_login_at}:null;
 }
 if(claim.role==='fushati_admin'||claim.role==='fushati_agent'){
  const r=await db.prepare('SELECT email,full_name,password_hash,phone,created_at,activated_at FROM fushati_users WHERE id=?').bind(claim.uid).first<{email:string;full_name:string;password_hash:string;phone:string|null;created_at:string;activated_at:string|null}>();
  return r?{name:r.full_name,email:r.email.includes('@')?r.email:'',phone:r.phone||'',passwordHash:r.password_hash,schoolId:'',schools:[],created:r.created_at,activated:r.activated_at,passwordSet:null,firstLogin:null}:null;
 }
 if(claim.role==='parent'&&claim.phone){
  const r=await db.prepare('SELECT phone,password_hash,created_at FROM khotwa_parent_identities WHERE phone=?').bind(claim.phone).first<{phone:string;password_hash:string;created_at:string}>();
  return r?{name:'',email:'',phone:r.phone,passwordHash:r.password_hash,schoolId:'',schools:await parentLinkedSchools(db,r.phone),created:r.created_at,activated:null,passwordSet:null,firstLogin:null}:null;
 }
 return null;
}

export async function openDeletionRequest(db:D1Database,key:string):Promise<DeletionRequest|null>{
 return db.prepare("SELECT r.*,COALESCE(s.name,'') AS school_name FROM khotwa_account_deletion_requests r LEFT JOIN khotwa_schools s ON s.id=r.school_id WHERE r.account_key=? AND r.status='pending'").bind(key).first<DeletionRequest>();
}

// ---- mails ------------------------------------------------------------------------------------------------------------------------
const frame=(inner:string)=>`<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#17313d">${inner}<p style="color:#52626b;font-size:13px">خطوة • Khotwa</p></div>`;
export function deletionReceiptMail(to:string,name:string):ResetMail{
 return {to,subject:'خطوة | وصل طلب حذف حسابك • Account deletion request received',
  html:frame(`<h2>وصل طلب حذف حسابك</h2><p>مرحباً ${safeHtml(name)}،</p><p>وصل طلبك لحذف حسابك في خطوة إلى مدير النظام، وسنبلغك على هذا البريد حين يُنفَّذ. يمكنك إلغاء الطلب ما دام مفتوحًا من صفحة «حذف الحساب».</p><p>إن لم تطلب ذلك فغيّر كلمة المرور فورًا وألغِ الطلب.</p><hr/><p dir="ltr" lang="en">Your request to delete your Khotwa account has reached the system administrator. We will e-mail you when it is done. You can cancel it on the «Delete account» page while it is open. If you did not ask for this, change your password now and cancel the request.</p>`),
  text:`مرحباً ${name}،\nوصل طلبك لحذف حسابك في خطوة إلى مدير النظام، وسنبلغك حين يُنفَّذ. يمكنك إلغاؤه ما دام مفتوحًا.\nإن لم تطلب ذلك فغيّر كلمة المرور فورًا وألغِ الطلب.\n\nYour request to delete your Khotwa account has reached the system administrator. We will e-mail you when it is done.`};
}
export function deletionAdminMail(to:string,request:{role:string;full_name:string;contact_email:string;contact_phone:string;school_name:string;reason:string},origin:string):ResetMail{
 const role=ROLE_TEXT[request.role]||[request.role,request.role];
 const who=[request.full_name,request.contact_email,request.contact_phone].filter(Boolean).join(' • ');
 return {to,subject:'خطوة | طلب حذف حساب • Account deletion request',
  html:frame(`<h2>طلب حذف حساب</h2><p>طلب صاحب الحساب حذفه:</p><ul><li>الدور: ${safeHtml(role[0])}</li><li>الحساب: <bdi>${safeHtml(who)}</bdi></li>${request.school_name?`<li>المدرسة: ${safeHtml(request.school_name)}</li>`:''}${request.reason?`<li>السبب: ${safeHtml(request.reason)}</li>`:''}</ul><p>احذف الحساب أو أوقفه من لوحة مدير النظام ثم علّم الطلب منفَّذًا (المستخدمون › طلبات حذف الحسابات). الرد خلال 30 يومًا.</p><p><a href="${safeHtml(origin)}/admin">لوحة مدير النظام</a></p>`),
  text:`طلب حذف حساب\nالدور: ${role[0]}\nالحساب: ${who}\n${request.school_name?'المدرسة: '+request.school_name+'\n':''}${request.reason?'السبب: '+request.reason+'\n':''}احذف الحساب أو أوقفه ثم علّم الطلب منفَّذًا: ${origin}/admin`};
}
export function deletionOutcomeMail(to:string,name:string,status:'completed'|'declined',note:string):ResetMail{
 const done=status==='completed';
 const ar=done?'حُذف حسابك في خطوة كما طلبت، ولم يعد يمكن الدخول به.':'لم يُنفَّذ طلب حذف حسابك في خطوة.';
 const en=done?'Your Khotwa account was deleted as you asked and can no longer be used to sign in.':'Your request to delete your Khotwa account was not carried out.';
 return {to,subject:done?'خطوة | حُذف حسابك • Account deleted':'خطوة | طلب حذف الحساب • Account deletion request',
  html:frame(`<h2>${done?'حُذف حسابك':'طلب حذف الحساب'}</h2><p>مرحباً ${safeHtml(name)}،</p><p>${ar}</p>${note?`<p>ملاحظة مدير النظام: ${safeHtml(note)}</p>`:''}<hr/><p dir="ltr" lang="en">${en}</p>`),
  text:`مرحباً ${name}،\n${ar}\n${note?'ملاحظة مدير النظام: '+note+'\n':''}\n${en}`};
}
async function tell(env:LifecycleEnv,mailer:ResetMailer,mail:ResetMail){
 try{await mailer(env,mail);}catch(error){console.error('khotwa_account_request_mail_failed',{name:error instanceof Error?error.name:'unknown'});}
}
const originOf=(env:LifecycleEnv)=>{try{const u=new URL(env.KHOTWA_APP_URL||env.KHOTWA_PUBLIC_ORIGINS?.split(',')[0]||'');return u.protocol==='https:'?u.origin:'';}catch{return '';}};

// ---- the person's side ------------------------------------------------------------------------------------------------------------
export type DeletionOutcome={ok:true;request:DeletionRequest}|{ok:false;code:'unconfirmed'|'password'|'busy'|'gone'};
/** Files a request after checking the password. An open request is returned as it is (one per account). */
export async function requestDeletion(db:D1Database,env:LifecycleEnv,claim:LifecycleClaim,password:string,reason:string,userAgent:string|null,mailer:ResetMailer=sendAccountMail,now=new Date()):Promise<DeletionOutcome>{
 const own=await ownAccount(db,claim);if(!own)return {ok:false,code:'gone'};
 if(!await spendAllowance(db,allowanceKey(claim),10,now.getTime(),15*60_000))return {ok:false,code:'busy'};
 if(!await verifyPassword(password,own.passwordHash))return {ok:false,code:'password'};
 const key=accountKey(claim),open=await openDeletionRequest(db,key);
 if(open)return {ok:true,request:open};
 const clean=reason.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g,'').trim().slice(0,DELETION_REASON_MAX);
 await db.prepare("INSERT INTO khotwa_account_deletion_requests(id,account_key,role,school_id,full_name,contact_email,contact_phone,reason,channel,status,requested_at) VALUES(?,?,?,?,?,?,?,?,?,'pending',?) ON CONFLICT DO NOTHING")
  .bind(crypto.randomUUID(),key,claim.role,own.schoolId||own.schools[0]?.id||'',own.name,own.email,own.phone,clean,channelOf(userAgent).channel,now.toISOString()).run();
 const request=await openDeletionRequest(db,key);if(!request)return {ok:false,code:'gone'};
 if(own.email)await tell(env,mailer,deletionReceiptMail(own.email,own.name));
 const admin=(env.KHOTWA_ADMIN_EMAIL||'').trim();
 if(admin.includes('@'))await tell(env,mailer,deletionAdminMail(admin,{...request,school_name:request.school_name||own.schools.map(s=>s.name).join('، ')},originOf(env)));
 return {ok:true,request};
}
export async function cancelDeletion(db:D1Database,claim:LifecycleClaim,now=new Date()):Promise<boolean>{
 const r=await db.prepare("UPDATE khotwa_account_deletion_requests SET status='cancelled',resolved_at=?,resolved_by='owner' WHERE account_key=? AND status='pending'").bind(now.toISOString(),accountKey(claim)).run();
 return r.meta.changes>0;
}

/** The account's own data, for the person themself (PDPL right of access). */
export async function exportAccountData(db:D1Database,claim:LifecycleClaim,now=new Date()):Promise<Record<string,unknown>|null>{
 const own=await ownAccount(db,claim);if(!own)return null;
 const key=accountKey(claim);
 const safe=async<T>(read:()=>Promise<T>,fallback:T)=>{try{return await read();}catch{return fallback;}};
 const signIns=await safe(async()=>(await db.prepare('SELECT signed_in_at AS at,channel,app_version AS appVersion FROM khotwa_login_stamps WHERE account_key=? ORDER BY signed_in_at DESC LIMIT 1000').bind(key).all<{at:string;channel:string;appVersion:string}>()).results,[]);
 const requests=await safe(async()=>(await db.prepare('SELECT requested_at AS requestedAt,status,reason,resolved_at AS resolvedAt,note FROM khotwa_account_deletion_requests WHERE account_key=? ORDER BY requested_at DESC').bind(key).all<Record<string,unknown>>()).results,[]);
 const changes=await safe(async()=>(await db.prepare('SELECT at,action,channel FROM khotwa_change_log WHERE actor_id=? ORDER BY at DESC LIMIT 2000').bind(claim.uid).all<{at:string;action:string;channel:string}>()).results,[]);
 const pendingEmail=SCHOOL_ACCOUNT.has(claim.role)?await safe(async()=>(await db.prepare('SELECT new_email FROM khotwa_account_email_changes WHERE account_id=? AND expires_at>?').bind(claim.uid,now.getTime()).first<{new_email:string}>())?.new_email||null,null):null;
 const devices=claim.role==='parent'?await safe(async()=>(await db.prepare('SELECT platform,app_version AS appVersion,created_at AS registeredAt,last_seen_at AS lastSeenAt,disabled_at AS switchedOffAt FROM khotwa_push_devices WHERE parent_phone=?').bind(own.phone).all<Record<string,unknown>>()).results,[]):[];
 return {
  exportedAt:now.toISOString(),
  about:'بيانات حسابك في خطوة. سجلات الطلاب التي تحفظها المدرسة ليست في هذا الملف؛ اطلبها من المدرسة. • Your Khotwa account data. The records the school keeps about students are not in this file; ask the school for them.',
  account:{role:claim.role,roleName:ROLE_TEXT[claim.role]?.[1]||claim.role,name:own.name||null,email:own.email||null,mobile:own.phone||null,schools:own.schools.map(s=>s.name),createdAt:own.created,activatedAt:own.activated,passwordLastSetAt:own.passwordSet,firstSignInAt:own.firstLogin,passwordStored:'PBKDF2-SHA-256 hash only; the password itself is never kept'},
  pendingEmailChange:pendingEmail,
  signIns,
  notificationDevices:devices,
  deletionRequests:requests,
  changesMadeByThisAccount:changes
 };
}

// ---- the administrator's side -----------------------------------------------------------------------------------------------------
export async function listDeletionRequests(db:D1Database,status:'pending'|'all'='pending',limit=200):Promise<DeletionRequest[]>{
 const where=status==='pending'?"WHERE r.status='pending'":'';
 return (await db.prepare(`SELECT r.*,COALESCE(s.name,'') AS school_name FROM khotwa_account_deletion_requests r LEFT JOIN khotwa_schools s ON s.id=r.school_id ${where} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.requested_at DESC LIMIT ?`).bind(Math.min(500,Math.max(1,limit))).all<DeletionRequest>()).results;
}
/** Closes an open request as done or declined, and tells the person when they left an address. False when it was not open. */
export async function resolveDeletionRequest(db:D1Database,env:LifecycleEnv,id:string,status:'completed'|'declined',actor:string,note:string,mailer:ResetMailer=sendAccountMail,now=new Date()):Promise<boolean>{
 const row=await db.prepare("SELECT * FROM khotwa_account_deletion_requests WHERE id=? AND status='pending'").bind(id).first<DeletionRequest>();
 if(!row)return false;
 const clean=note.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g,'').trim().slice(0,DELETION_REASON_MAX);
 const r=await db.prepare("UPDATE khotwa_account_deletion_requests SET status=?,resolved_at=?,resolved_by=?,note=? WHERE id=? AND status='pending'").bind(status,now.toISOString(),actor.slice(0,200),clean,id).run();
 if(!r.meta.changes)return false;
 if(row.contact_email)await tell(env,mailer,deletionOutcomeMail(row.contact_email,row.full_name,status,clean));
 return true;
}
/** Called by the existing delete operations: an open request for that account is marked done. Never throws (the table may be missing). */
export async function markDeletionDone(db:D1Database,key:string,actor:string,env?:LifecycleEnv,mailer:ResetMailer=sendAccountMail):Promise<void>{
 try{
  const open=await openDeletionRequest(db,key);
  if(open)await resolveDeletionRequest(db,env||{},open.id,'completed',actor,'',env?mailer:async()=>{});
 }catch{/* the request list is a convenience; the deletion itself already happened */}
}

// ---- the pages --------------------------------------------------------------------------------------------------------------------
const PAGE_CSS='<style>textarea{width:100%;min-height:84px;padding:12px;border:1px solid #b7c5cc;border-radius:8px;font:inherit;font-size:16px;resize:vertical}.danger{background:#9c2626}.danger:hover{background:#7d1d1d}.ghost{background:#fff;color:#174f42;border:1px solid #174f42}ul.facts{padding-inline-start:20px;line-height:1.9;margin:8px 0}</style>';
function page(o:{en:boolean;body:string;status?:number;script?:boolean}):Response{
 const lang=`<a class="lang" href="?lang=${o.en?'ar':'en'}">${o.en?'العربية':'English'}</a>`;
 return authPage({title:t(o.en,'خطوة | حذف الحساب','Khotwa | Delete account'),body:PAGE_CSS+lang+'<h1>خطوة • Khotwa</h1>'+o.body,english:o.en,status:o.status,withScript:o.script});
}
function explanation(en:boolean,role:string):string{
 const parent=role==='parent';
 const goes=parent
  ?t(en,'دخولك إلى بوابة ولي الأمر في كل المدارس المرتبطة، وكلمة المرور، وأجهزة الإشعارات.','Your access to the parent portal at every linked school, your password and your notification devices.')
  :t(en,'بيانات الدخول (الاسم والبريد أو الجوال وكلمة المرور) وطلبات الحساب.','Your sign-in details (name, e-mail or mobile, password) and your account requests.');
 const stays=parent
  ?t(en,'رقم جوالك في ملف ابنك لدى المدرسة (بيانات تواصل المدرسة)، وما يلزم المدرسة حفظه من سجلات.','Your mobile number in your child\'s school file (the school\'s contact record) and the records the school must keep.')
  :t(en,'سجلات الطلاب والحالات التي سجلتها للمدرسة، وسجل التغييرات حتى تنتهي مدة حفظه.','The student records and cases you entered for the school, and the change log until its retention ends.');
 return `<p class="sub">${t(en,'حسابك في خطوة أنشأته المدرسة، لذا يصل طلب الحذف إلى مدير النظام فيحذف الحساب أو يوقفه خلال 30 يومًا ويبلغك.','Your Khotwa account was created by the school, so a deletion request goes to the system administrator, who deletes or switches off the account within 30 days and tells you.')}</p><ul class="facts"><li><b>${t(en,'يُحذف:','Deleted:')}</b> ${goes}</li><li><b>${t(en,'يبقى:','Kept:')}</b> ${stays}</li></ul><p><a href="/account/data">${t(en,'نزّل نسخة من بيانات حسابك أولًا','Download a copy of your account data first')}</a></p>`;
}
export function deletionPage(o:{en:boolean;role:string;open:DeletionRequest|null;error?:string;sent?:boolean;admin?:boolean}):Response{
 const en=o.en,home=HOME[o.role]||'/';
 if(o.admin)return page({en,body:`<h2>${t(en,'حذف الحساب','Delete account')}</h2><p class="note">${t(en,'حساب مدير النظام يُدار من إعدادات الخادم (KHOTWA_ADMIN_EMAIL) ولا يُحذف من هنا. لحذف حسابات المدارس استخدم لوحة مدير النظام.','The system administrator account is managed in the server settings (KHOTWA_ADMIN_EMAIL) and is not deleted here. Delete school accounts from the administrator console.')}</p><a href="/admin">${t(en,'لوحة مدير النظام','Administrator console')}</a>`});
 if(o.open)return page({en,body:`<h2>${t(en,'طلب حذف الحساب مفتوح','Your deletion request is open')}</h2><p class="note" role="status">${o.sent?t(en,'أرسلنا طلبك إلى مدير النظام. ','Your request was sent to the system administrator. '):''}${t(en,'أُرسل الطلب في','Sent on')} ${escapeAuthHtml(riyadh(o.open.requested_at,en))}. ${t(en,'سيحذف مدير النظام الحساب أو يوقفه خلال 30 يومًا. يمكنك الاستمرار في استعماله حتى ذلك الحين.','The system administrator will delete or switch off the account within 30 days. You can keep using it until then.')}</p><form method="POST" action="/account/delete"><input type="hidden" name="op" value="cancel"/><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/><button class="ghost">${t(en,'إلغاء طلب الحذف','Cancel the deletion request')}</button></form><div class="links"><a href="${home}">${t(en,'العودة','Back')}</a><a href="/account/data">${t(en,'تنزيل بياناتي','Download my data')}</a></div>`});
 const form=`<form method="POST" action="/account/delete"><input type="hidden" name="op" value="request"/><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/>${passwordField({id:'password',name:'password',label:t(en,'كلمة المرور الحالية للتأكيد','Your current password, to confirm'),autocomplete:'current-password',en})}<label for="reason">${t(en,'السبب (اختياري)','Reason (optional)')}</label><textarea id="reason" name="reason" maxlength="${DELETION_REASON_MAX}"></textarea><label class="check" for="confirm"><input id="confirm" name="confirm" type="checkbox" value="1" required/><span>${t(en,'أفهم أن حسابي سيُحذف ولن أستطيع الدخول به.','I understand my account will be deleted and I will no longer be able to sign in with it.')}</span></label><button class="danger">${t(en,'إرسال طلب الحذف','Send the deletion request')}</button></form>`;
 return page({en,status:o.error?400:200,script:true,body:`<h2>${t(en,'حذف الحساب','Delete account')}</h2>${explanation(en,o.role)}${o.error?`<p class="error" role="alert">${escapeAuthHtml(o.error)}</p>`:''}${form}<a href="${home}">${t(en,'العودة دون حذف','Back without deleting')}</a>`});
}

/**
 * The gateway's handler for /account/delete and /account/data. `originOk` is the gateway's own same-origin check for a form POST.
 * Returns the response to send.
 */
export async function handleAccountLifecycle(request:Request,env:LifecycleEnv&{DB?:D1Database},claim:LifecycleClaim,originOk:boolean,mailer:ResetMailer=sendAccountMail):Promise<Response>{
 const url=new URL(request.url),db=env.DB;
 const noStore={'Cache-Control':'no-store'};
 if(!db)return new Response('Service unavailable',{status:503,headers:noStore});
 if(url.pathname==='/account/data'){
  if(request.method!=='GET')return new Response('Method Not Allowed',{status:405,headers:{Allow:'GET',...noStore}});
  if(claim.role==='main_admin')return Response.json({error:'The system administrator account has no stored profile; see the server settings.'},{status:404,headers:noStore});
  try{
   const data=await exportAccountData(db,claim);
   if(!data)return Response.json({error:'الحساب غير متاح'},{status:404,headers:noStore});
   return new Response(JSON.stringify(data,null,2),{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="khotwa-my-data-${new Date().toISOString().slice(0,10)}.json"`,'X-Content-Type-Options':'nosniff',...noStore}});
  }catch{return new Response('Service unavailable',{status:503,headers:noStore});}
 }
 // /account/delete
 const enQuery=url.searchParams.get('lang')==='en';
 if(claim.role==='main_admin')return deletionPage({en:enQuery,role:claim.role,open:null,admin:true});
 if(!(DELETION_ROLES as readonly string[]).includes(claim.role))return new Response('Not Found',{status:404,headers:noStore});
 try{
  if(request.method==='GET')return deletionPage({en:enQuery,role:claim.role,open:await openDeletionRequest(db,accountKey(claim))});
  if(request.method!=='POST')return new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, POST',...noStore}});
  if(!originOk)return new Response('Forbidden',{status:403,headers:noStore});
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>6000)return new Response('Bad Request',{status:400,headers:noStore});
  const raw=await request.text();if(raw.length>6000)return new Response('Bad Request',{status:400,headers:noStore});
  const form=new URLSearchParams(raw),en=form.get('ui_lang')==='en';
  if(form.get('op')==='cancel'){await cancelDeletion(db,claim);return deletionPage({en,role:claim.role,open:null});}
  if(form.get('confirm')!=='1')return deletionPage({en,role:claim.role,open:null,error:t(en,'أكّد أنك تفهم ما سيحدث بتحديد المربع.','Tick the box to confirm you understand what will happen.')});
  const result=await requestDeletion(db,env,claim,form.get('password')||'',form.get('reason')||'',request.headers.get('user-agent'),mailer);
  if(result.ok)return deletionPage({en,role:claim.role,open:result.request,sent:true});
  const message=result.code==='busy'?t(en,'محاولات كثيرة. انتظر ربع ساعة ثم حاول مرة أخرى.','Too many attempts. Wait a quarter of an hour and try again.'):result.code==='password'?t(en,'كلمة المرور الحالية غير صحيحة.','The current password is not correct.'):t(en,'الحساب غير متاح.','The account is not available.');
  return deletionPage({en,role:claim.role,open:null,error:message});
 }catch{return new Response('Account service unavailable',{status:503,headers:noStore});}
}

