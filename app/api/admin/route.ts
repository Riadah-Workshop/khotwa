import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getKhotwaAccess,getChatGPTUser} from '../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../lib/request-origin';
import {issueDeputyInvite} from '../../../lib/deputy-invites';
import {adminSwitchCookie} from '../../../lib/standalone-auth';
import {adminCredentials} from '../../../lib/admin-credentials';
import {hashPassword,verifyPassword} from '../../../lib/account-security';
import {PASSWORD_ALPHABET_TEXT,passwordUsesAllowedCharacters} from '../../../lib/password-policy';
import {tableName,provisionSchool,SCHOOL_TABLES} from '../../../lib/school-tenancy';
import {parentPhone} from '../../../lib/parent-view';
import {validSaudiLocation} from '../../../lib/saudi-locations';
import {SCHOOL_STAGES} from '../../../lib/school-stages';
import {newSchoolCode} from '../../../lib/school-code';
import {absenceOfficerIds,isAbsenceOfficer} from '../../../lib/absence-officer-account';
import {busKindOf,busStaffIds} from '../../../lib/bus-account';
import {eraseSchoolBus} from '../../../lib/bus-setup';
import {paperKeys} from '../../../lib/bus-documents';
import {accountFlags,isLink,linksToDrop,schoolLeaving} from '../../../lib/bus-companies';
import {createBusAccount,setBusStaffActive,setBusStaffPassword} from '../../../lib/bus-staff';
import type {StaffEnv} from '../../../lib/bus-staff';
import {BUS_KINDS,BUS_PROBLEMS,isBusLoginEmail} from '../../../lib/bus-rules';
import {refusalBody,statusOf} from '../../../lib/bus-http';
import {KIND_POSITION} from '../../../lib/bus-rules';
import {OFFICER_LIMITS} from '../../../lib/absence-officer';
import {jsonPrivate as json} from '../../../lib/api-response';
import {deleteSchoolStatements,parentFileKeys} from '../../../lib/parent-data';
import {liftLoginLock,loginLockKey,staffLockKeys} from '../../../lib/login-lock';
export const dynamic='force-dynamic';
const id=z.string().regex(/^(?:default|[a-f0-9]{12})$/);
const email=z.string().trim().toLowerCase().email().max(200);
const schoolName=z.string().trim().min(3).max(180);
const schoolCode=z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,25}$/);
const schoolStage=z.enum(['general','kindergarten','elementary','intermediate','secondary']);
async function isAdmin(){return (await getKhotwaAccess())?.role==='main_admin';}
async function deletionAudit(db:D1Database,operation:string,schoolId:string,key:string){
 const user=await getChatGPTUser();
 const id=crypto.randomUUID();
 await db.prepare("INSERT INTO khotwa_admin_delete_audit(id,actor_email,operation,school_id,record_key,stage,created_at) VALUES(?,?,?,?,?,'requested',?)")
  .bind(id,user?.email||'unknown',operation,schoolId,key,new Date().toISOString()).run();
 return async()=>{await db.prepare("UPDATE khotwa_admin_delete_audit SET stage='completed',completed_at=? WHERE id=?").bind(new Date().toISOString(),id).run();};
}

export async function GET(){
 if(!await isAdmin())return json({error:'صلاحية مدير النظام فقط'},403);
 try{
  const db=env.DB!;
  const [schools,accounts,currentAdmin]=await Promise.all([
   db.prepare('SELECT id,code,name,region,city,stage,active,created_at FROM khotwa_schools ORDER BY created_at').all<any>(),
   db.prepare("SELECT a.id,a.school_id,a.email,a.full_name,CASE WHEN EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=a.id) THEN 'manager' ELSE 'deputy' END AS role,a.active,a.created_at,a.activated_at,a.password_set_at,a.first_login_at,a.invited_at,a.invitation_status,a.invitation_error_code,a.email_accepted_at,a.email_delivered_at,(SELECT i.expires_at FROM khotwa_deputy_invites i WHERE i.account_id=a.id ORDER BY i.created_at DESC LIMIT 1) AS invitation_expires_at FROM khotwa_accounts a ORDER BY a.created_at DESC").all<any>(),
   adminCredentials(env)]);
  // An absence officer is a school account with a row in its own mapping table; the admin console shows its role as such.
  const officers=await absenceOfficerIds(db);
  for(const account of accounts.results)if(officers.has(account.id))account.role='absence_officer';
  // So is a bus account (an operator, a driver, an escort): a row in khotwa_bus_accounts (docs/SCHOOL-BUS.md).
  const busStaff=await busStaffIds(db);
  for(const account of accounts.results)if(busStaff.has(account.id))account.role='bus_staff';
  // What each bus account is (the transport manager «operator», a driver, an escort), for the console's school bus tab.
  const busKinds=new Map((await db.prepare('SELECT account_id,kind FROM khotwa_bus_accounts').all<{account_id:string;kind:string}>()).results.map(r=>[r.account_id,r.kind]));
  for(const account of accounts.results)if(busKinds.has(account.id))account.busKind=busKinds.get(account.id);
  // And which of them are a transport company's people (lib/bus-companies.ts): a LINK is the second account such a person has in each other school he works in; it is managed from his own account.
  const companyFlags=await accountFlags(db);
  for(const account of accounts.results){const flag=companyFlags.get(account.id);if(flag){account.busLinked=flag.linked;account.busCompanyId=flag.companyId;}}
  // Which accounts are locked out of signing in just now (five wrong passwords in a quarter of an hour); the console offers to lift it.
  const locked=new Set((await db.prepare('SELECT id FROM khotwa_login_limits WHERE blocked_until>?').bind(Date.now()).all<{id:string}>()).results.map(r=>r.id));
  for(const account of accounts.results)account.signInLocked=staffLockKeys(account.email).some(key=>locked.has(key));
  const data=[];
  for(const school of schools.results){
   const count=await db.prepare(`SELECT COUNT(*) AS count FROM "${tableName(school.id,'students')}"`).first<{count:number}>();
   data.push({...school,studentCount:count?.count||0,deputyCount:accounts.results.filter(a=>a.school_id===school.id&&a.active).length});
  }
  return json({schools:data.filter(s=>s.id!=='default'),accounts:accounts.results.filter(a=>a.school_id!=='default'),legacyStudents:data.find(s=>s.id==='default')?.studentCount||0,adminEmail:currentAdmin.email});
 }catch{return json({error:'تعذر تحميل المدارس. تأكد من تطبيق ترحيلات قاعدة البيانات.'},503);}
}
export async function POST(req:Request){
 if(!await isAdmin())return json({error:'صلاحية مدير النظام فقط'},403);
 if(!trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS,true)||!req.headers.get('content-type')?.includes('application/json'))return json({error:'طلب غير مسموح'},403);
 try{
  const raw=await req.text();if(raw.length>5000)return json({error:'الطلب كبير'},413);
  const body=z.object({op:z.string(),data:z.unknown()}).parse(JSON.parse(raw));
  const db=env.DB!,now=new Date().toISOString(),data=body.data;
  if(body.op==='update-admin-security'){
   const v=z.object({currentPassword:z.string().min(1).max(256),newEmail:z.string().trim().toLowerCase().email().max(200).optional(),newPassword:z.string().min(12).max(256).optional()}).parse(data);
   if(!v.newEmail&&!v.newPassword)return json({error:'أدخل بريداً أو كلمة مرور جديدة'},400);
   if(v.newPassword&&!passwordUsesAllowedCharacters(v.newPassword))return json({error:PASSWORD_ALPHABET_TEXT.ar},400);
   const current=await adminCredentials(env);
   if(!await verifyPassword(v.currentPassword,current.passwordHash))return json({error:'كلمة المرور الحالية غير صحيحة'},403);
   if(v.newPassword&&await verifyPassword(v.newPassword,current.passwordHash))return json({error:'اختر كلمة مرور جديدة مختلفة'},400);
   const nextEmail=v.newEmail||current.email;
   if(nextEmail!==current.email){
    const duplicate=await db.prepare('SELECT 1 FROM khotwa_accounts WHERE email=? UNION ALL SELECT 1 FROM fushati_users WHERE email=? LIMIT 1').bind(nextEmail,nextEmail).first();
    if(duplicate)return json({error:'البريد مستخدم في حساب آخر'},409);
   }
   const nextHash=v.newPassword?await hashPassword(v.newPassword):current.passwordHash;
   const version=current.version+1;
   await db.prepare("INSERT INTO khotwa_admin_credentials(id,email,password_hash,session_version,updated_at) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,password_hash=excluded.password_hash,session_version=excluded.session_version,updated_at=excluded.updated_at").bind(nextEmail,nextHash,version,now).run();
   return json({ok:true,relogin:true});
  }
  if(body.op==='create-school'){
   // The code is made by the system unless one is sent (an older client, or a script that wants a particular code).
   const v=z.object({name:schoolName,code:z.preprocess(x=>x===''||x===null?undefined:x,schoolCode.optional()),region:z.string(),city:z.string(),stage:schoolStage.default('general')}).parse(data);
   if(!validSaudiLocation(v.region,v.city))return json({error:'اختر منطقة ومدينة سعوديتين صحيحتين'},400);
   const codeTaken=async(code:string)=>!!await db.prepare('SELECT id FROM khotwa_schools WHERE code=?').bind(code).first();
   if(v.code&&await codeTaken(v.code))return json({error:'رمز المدرسة مستخدم'},409);
   const code=v.code||await newSchoolCode(codeTaken);
   const schoolId=crypto.randomUUID().replace(/-/g,'').slice(0,12);
   await provisionSchool(db,schoolId);
   await db.prepare('INSERT INTO khotwa_schools(id,code,name,region,city,stage,active,created_at) VALUES(?,?,?,?,?,?,1,?)').bind(schoolId,code,v.name,v.region,v.city,v.stage,now).run();
   // Each school has its own settings, even before the deputy logs in.
   await db.prepare(`INSERT INTO "${tableName(schoolId,'settings')}"(id,value) VALUES('school',?)`).bind(v.name).run();
   return json({ok:true,schoolId,code});
  }
  if(body.op==='edit-school'){
   const v=z.object({id,name:schoolName,code:schoolCode,active:z.boolean(),region:z.string(),city:z.string(),stage:schoolStage.default('general')}).parse(data);
   if(!validSaudiLocation(v.region,v.city))return json({error:'اختر منطقة ومدينة سعوديتين صحيحتين'},400);
   if(v.id==='default'&&!v.active)return json({error:'لا يمكن إيقاف المدرسة الأساسية'},400);
   const result=await db.prepare('UPDATE khotwa_schools SET name=?,code=?,region=?,city=?,stage=?,active=? WHERE id=?').bind(v.name,v.code,v.region,v.city,v.stage,v.active?1:0,v.id).run();
   if(!result.meta.changes)return json({error:'المدرسة غير موجودة'},404);
   await db.prepare(`INSERT INTO "${tableName(v.id,'settings')}"(id,value) VALUES('school',?) ON CONFLICT(id) DO UPDATE SET value=excluded.value`).bind(v.name).run();
   return json({ok:true});
  }
  if(body.op==='create-deputy'||body.op==='create-manager'||body.op==='create-absence-officer'){
   const v=z.object({schoolId:id,fullName:z.string().trim().min(3).max(150),email}).parse(data);
   if(v.schoolId==='default')return json({error:'MAIN هو قسم بيانات سابق وليس مدرسة لإضافة حسابات جديدة'},400);
   const school=await db.prepare('SELECT id,name FROM khotwa_schools WHERE id=? AND active=1').bind(v.schoolId).first<{id:string;name:string}>();
   if(!school)return json({error:'اختر مدرسة فعالة'},400);
   if(v.email===(env.KHOTWA_ADMIN_EMAIL||'').toLowerCase())return json({error:'هذا البريد مخصص لمدير النظام'},409);
   const officer=body.op==='create-absence-officer';
   if(officer){
    // An absence officer is not the school's signature name, so no setting is written; the number per school is limited.
    const taken=(await db.prepare('SELECT COUNT(*) AS n FROM khotwa_absence_officer_accounts WHERE school_id=?').bind(v.schoolId).first<{n:number}>())?.n??0;
    if(taken>=OFFICER_LIMITS.perSchool)return json({error:'بلغت المدرسة الحد الأعلى لمسؤولي الغياب'},409);
   }
   const accountId=crypto.randomUUID();
   await db.batch([db.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,invitation_status) VALUES(?,?,?,?,'deputy','!pending-invitation!',1,1,?,'queued')").bind(accountId,v.schoolId,v.email,v.fullName,now),...(body.op==='create-manager'?[db.prepare('INSERT INTO khotwa_manager_accounts(account_id) VALUES(?)').bind(accountId)]:[]),...(officer?[db.prepare("INSERT INTO khotwa_absence_officer_accounts(account_id,school_id,granted_by,granted_by_name,granted_at) VALUES(?,?,'admin','مدير النظام',?)").bind(accountId,v.schoolId,now)]:[])]);
   if(!officer)await db.prepare(`INSERT INTO "${tableName(v.schoolId,'settings')}"(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value`).bind(body.op==='create-manager'?'principal':'deputy',v.fullName).run();
   const delivery=await issueDeputyInvite(db,env,{id:accountId,email:v.email,full_name:v.fullName,school_name:school.name},undefined,body.op==='create-manager'?'manager':officer?'absence_officer':'deputy');
   return json({ok:true,invitationStatus:delivery.status,invitationErrorCode:delivery.errorCode||null});
  }
  if(body.op==='edit-deputy'||body.op==='edit-account'){
   const v=z.object({id:z.string().uuid(),schoolId:id,fullName:z.string().trim().min(3).max(150),active:z.boolean()}).parse(data);
   if(!await db.prepare('SELECT id FROM khotwa_schools WHERE id=?').bind(v.schoolId).first())return json({error:'المدرسة غير موجودة'},400);
   if(v.schoolId==='default')return json({error:'اختر مدرسة فعلية'},400);
   const previous=await db.prepare('SELECT full_name,school_id FROM khotwa_accounts WHERE id=?').bind(v.id).first<{full_name:string;school_id:string}>();
   const role=await db.prepare('SELECT EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=?) AS is_manager').bind(v.id).first<{is_manager:number}>();
   const key=role?.is_manager?'principal':'deputy';
   // An absence officer's name is not the school's signature name: the settings below are left alone, and the officer's school follows the account.
   // The same for a bus account; it also stays in its school (its crew rows, buses and routes belong to that school): it is deleted and made again instead.
   const busKind=await busKindOf(db,v.id);
   if(busKind&&previous?.school_id&&previous.school_id!==v.schoolId)return json({error:'لا يُنقل حساب النقل المدرسي إلى مدرسة أخرى. احذفه وأنشئ حسابًا جديدًا في المدرسة الأخرى.'},409);
   const officer=await isAbsenceOfficer(db,v.id)||busKind!==null;
   const result=await db.prepare('UPDATE khotwa_accounts SET school_id=?,full_name=?,active=?,session_version=session_version+1 WHERE id=?').bind(v.schoolId,v.fullName,v.active?1:0,v.id).run();
   if(result.meta.changes&&officer)await db.prepare('UPDATE khotwa_absence_officer_accounts SET school_id=? WHERE account_id=?').bind(v.schoolId,v.id).run();
   if(result.meta.changes&&!officer){
    // The old school's reports must not retain a moved user's name.
    if(previous?.school_id!==v.schoolId&&previous?.school_id){
     await db.prepare(`DELETE FROM "${tableName(previous.school_id,'settings')}" WHERE id=? AND value=?`).bind(key,previous.full_name).run();
    }
    if(v.active)await db.prepare(`INSERT INTO "${tableName(v.schoolId,'settings')}"(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value`).bind(key,v.fullName).run();
    else await db.prepare(`DELETE FROM "${tableName(v.schoolId,'settings')}" WHERE id=? AND value IN (?,?)`).bind(key,v.fullName,previous?.full_name||'').run();
   }
   return result.meta.changes?json({ok:true}):json({error:'المستخدم غير موجود'},404);
  }
  if(body.op==='resend-deputy'||body.op==='reset-deputy'||body.op==='resend-account'){
   const v=z.object({id:z.string().uuid()}).parse(data);
   const account=await db.prepare("SELECT a.id,a.email,a.full_name,s.name AS school_name,EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=a.id) AS is_manager FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.id=? AND a.active=1 AND s.active=1 AND a.role='deputy'").bind(v.id).first<{id:string;email:string;full_name:string;school_name:string;is_manager:number}>();
   if(!account)return json({error:'حساب الوكيل غير موجود أو غير مفعّل'},404);
   // A driver or an escort has no e-mail, so no link can be sent: the password is set again in the school bus tab (set-bus-account-password).
   if(isBusLoginEmail(account.email))return json({error:'السائق والمرافق يدخلان برقم الهوية أو الإقامة ولا بريد لهما. عيّن كلمة سر جديدة من تبويب «النقل المدرسي».'},400);
   // A reset invitation does not reveal or replace the current password until
   // the deputy follows the link, when previous sessions are revoked.
   const busKind=account.is_manager?null:await busKindOf(db,account.id);
   const delivery=await issueDeputyInvite(db,env,account,undefined,account.is_manager?'manager':await isAbsenceOfficer(db,account.id)?'absence_officer':busKind?'bus_staff':'deputy',busKind?KIND_POSITION[busKind]:undefined);
   return json({ok:true,invitationStatus:delivery.status,invitationErrorCode:delivery.errorCode||null});
  }
  // Lift the sign-in lock: a school account by its id, or any account (a parent's mobile, cafeteria staff's mobile, national ID or e-mail) by what
  // its owner types to sign in. Nothing else changes: the password stays and nobody is signed out (lib/login-lock.ts).
  if(body.op==='unlock-signin'){
   const v=z.union([z.object({id:z.string().uuid()}).strict(),z.object({identifier:z.string().trim().min(3).max(100)}).strict()]).parse(data);
   let keys:string[];
   if('id' in v){
    const row=await db.prepare('SELECT email FROM khotwa_accounts WHERE id=?').bind(v.id).first<{email:string}>();
    if(!row)return json({error:'الحساب غير موجود'},404);
    keys=staffLockKeys(row.email);
   }else{
    const key=loginLockKey(v.identifier);
    if(key==='login:')return json({error:'اكتب البريد الإلكتروني أو رقم الجوال أو رقم الهوية الذي يسجّل به صاحب الحساب'},400);
    keys=[key];
   }
   return json({ok:true,lifted:await liftLoginLock(db,keys)});
  }
  if(body.op==='delete-account'){
   // The account's e-mail confirms the deletion; a driver or an escort has none, so their sign-in number (ID or residence) does.
   const v=z.object({id:z.string().uuid(),confirmEmail:z.union([email,z.string().trim().regex(/^[12]\d{9}$/)])}).parse(data);
   const row=await db.prepare('SELECT email,full_name,school_id FROM khotwa_accounts WHERE id=?').bind(v.id).first<{email:string;full_name:string;school_id:string}>();
   if(!row)return json({error:'الحساب غير موجود'},404);
   // The account a company's person has in another school is deleted with his own account, never alone.
   if(await isLink(db,v.id))return json({error:'هذا حساب مرتبط بشركة النقل. احذف حساب الشخص الأصلي في مدرسته فيُحذف معه.',problem:'linked'},409);
   if(row.email!==v.confirmEmail&&!(isBusLoginEmail(row.email)&&row.email.slice(4)===v.confirmEmail))return json({error:'يجب تأكيد البريد الإلكتروني أو رقم الدخول المطابق للحساب'},400);
   const role=await db.prepare('SELECT 1 AS is_manager FROM khotwa_manager_accounts WHERE account_id=?').bind(v.id).first();
   const busStaffAccount=await busKindOf(db,v.id)!==null;
   const officer=await isAbsenceOfficer(db,v.id)||busStaffAccount;
   // A driver's papers (his licence, his ID) go with his account, from the database and from the private bucket; so do his links in the company's other schools.
   const links=busStaffAccount?await linksToDrop(db,v.id):{statements:[],keys:[]};
   const driverPapers=busStaffAccount?[...await paperKeys(db,row.school_id,v.id),...links.keys]:[];
   const papersBucket=(env as unknown as {BUCKET?:R2Bucket}).BUCKET;
   if(driverPapers.length&&!papersBucket)return json({error:'تعذر حذف الحساب: مستندات السائق في R2 غير متاحة.'},503);
   const completeAudit=await deletionAudit(db,'delete-account','global',v.id);
   for(const key of driverPapers)await papersBucket!.delete(key);
   await db.batch([
    ...links.statements,
    ...(busStaffAccount?[db.prepare('DELETE FROM khotwa_bus_documents WHERE school_id=? AND subject_id=?').bind(row.school_id,v.id)]:[]),
    db.prepare('DELETE FROM khotwa_deputy_invites WHERE account_id=?').bind(v.id),
    db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id=?').bind(v.id),
    db.prepare('DELETE FROM khotwa_manager_accounts WHERE account_id=?').bind(v.id),
    ...(officer?[db.prepare('DELETE FROM khotwa_absence_officer_accounts WHERE account_id=?').bind(v.id)]:[]),
    ...(busStaffAccount?[db.prepare('DELETE FROM khotwa_bus_crew WHERE account_id=?').bind(v.id),db.prepare('DELETE FROM khotwa_bus_accounts WHERE account_id=?').bind(v.id)]:[]),
    db.prepare('DELETE FROM khotwa_accounts WHERE id=?').bind(v.id)
   ]);
   // The school's signature names (Student Affairs, principal) are not an absence officer's to remove.
   if(!officer)await db.prepare(`DELETE FROM "${tableName(row.school_id,'settings')}" WHERE id=? AND value=?`).bind(role?'principal':'deputy',row.full_name).run();
   await completeAudit();
   return json({ok:true});
  }
  // The school bus tab (docs/SCHOOL-BUS.md): the system administrator makes and switches bus accounts of any school, the transport owner («owner») and the operations manager («operator»)
  // first; deleting one is `delete-account` and sending the invitation again is `resend-account`. The same library functions as the school's own route.
  if(body.op==='create-bus-account'){
   // A driver or an escort is made with a sign-in number and no e-mail; the operator (and the older way) with an e-mail.
   const v=z.object({schoolId:id,kind:z.enum(BUS_KINDS),fullName:z.string().trim().min(3).max(150),email:email.optional(),identifier:z.string().trim().max(40).optional(),password:z.string().max(200).optional()}).parse(data);
   if(v.schoolId==='default')return json({error:'MAIN هو قسم بيانات سابق وليس مدرسة لإضافة حسابات جديدة'},400);
   const made=await createBusAccount(db,env as unknown as StaffEnv,{schoolId:v.schoolId,kind:v.kind,fullName:v.fullName,email:v.email,identifier:v.identifier,password:v.password,maker:'admin',makerName:'مدير النظام'});
   if(!made.ok)return json(refusalBody(made),statusOf(made.problem));
   return json({ok:true,id:made.id,invitationStatus:made.invitation.status,invitationErrorCode:made.invitation.errorCode,...(made.generatedPassword?{generatedPassword:made.generatedPassword}:{})});
  }
  if(body.op==='set-bus-account-password'){
   // A new password for a driver or an escort (no e-mail link exists for them); every session of the account ends and the sign-in lock is lifted.
   const v=z.object({id:z.string().uuid(),schoolId:id,password:z.string().max(200).optional()}).parse(data);
   const changed=await setBusStaffPassword(db,{schoolId:v.schoolId,accountId:v.id,password:v.password,kinds:BUS_KINDS});
   return changed.ok?json({ok:true,...(changed.generatedPassword?{generatedPassword:changed.generatedPassword}:{})}):json(refusalBody(changed),statusOf(changed.problem));
  }
  if(body.op==='set-bus-account-active'){
   // Not `edit-account`: switching a bus account off also takes it off every bus, and one operator at a time is kept (lib/bus-staff.ts).
   const v=z.object({id:z.string().uuid(),schoolId:id,active:z.boolean()}).parse(data);
   const changed=await setBusStaffActive(db,{schoolId:v.schoolId,accountId:v.id,active:v.active,kinds:BUS_KINDS});
   return changed.ok?json({ok:true}):json({error:BUS_PROBLEMS[changed.problem],problem:changed.problem},statusOf(changed.problem));
  }
  if(body.op==='delete-parent'){
   const v=z.object({schoolId:id,phone:z.string().min(5).max(25)}).parse(data);
   const phone=parentPhone(v.phone);
   if(!phone)return json({error:'رقم الهاتف غير صالح'},400);
   const completeAudit=await deletionAudit(db,'delete-parent',v.schoolId,phone);
   await db.batch([
    db.prepare('DELETE FROM khotwa_parent_users WHERE school_id=? AND phone=?').bind(v.schoolId,phone),
    db.prepare(`DELETE FROM "${tableName(v.schoolId,'parent_grants')}" WHERE phone=?`).bind(phone),
    db.prepare('DELETE FROM khotwa_parent_memberships WHERE phone=? AND school_id=?').bind(phone,v.schoolId)
   ]);
   const linked=await db.prepare('SELECT 1 AS found FROM khotwa_parent_memberships WHERE phone=? LIMIT 1').bind(phone).first();
   if(!linked)await db.batch([db.prepare('DELETE FROM khotwa_parent_identities WHERE phone=?').bind(phone),db.prepare('DELETE FROM khotwa_push_devices WHERE parent_phone=?').bind(phone),db.prepare('DELETE FROM khotwa_parent_email_changes WHERE phone=?').bind(phone),db.prepare('DELETE FROM khotwa_parent_resets WHERE phone=?').bind(phone)]);
   await completeAudit();
   return json({ok:true});
  }
  if(body.op==='delete-school'){
   const v=z.object({schoolId:z.string().regex(/^[a-f0-9]{12}$/),confirmCode:schoolCode}).parse(data);
   // Financial audit history is not part of the per-school table clone.
   // Block deletion *before* disabling the school or dropping tenant tables.
   if(await db.prepare('SELECT 1 FROM fushati_cafeterias WHERE school_id=? LIMIT 1').bind(v.schoolId).first())
    return json({error:'المدرسة مرتبطة بمقصف فسحتي. لا يمكن حذف بيانات الطلاب مع وجود سجلات/حسابات مالية. احذف المقصف أولًا من تبويب «المقاصف» ثم «حذف بيانات فسحتي»، ثم أعد حذف المدرسة.'},409);
   const school=await db.prepare('SELECT code FROM khotwa_schools WHERE id=?').bind(v.schoolId).first<{code:string}>();
   if(!school)return json({error:'المدرسة غير موجودة'},404);
   if(school.code!==v.confirmCode)return json({error:'تأكيد رمز المدرسة غير مطابق'},400);
   const completeAudit=await deletionAudit(db,'delete-school',v.schoolId,v.confirmCode);
   // Disable sessions before deleting data; never allow deleting the legacy partition.
   await db.prepare('UPDATE khotwa_schools SET active=0 WHERE id=?').bind(v.schoolId).run();
   const keys=(await db.prepare(`SELECT file_key FROM "${tableName(v.schoolId,'school_evidence')}" WHERE file_key<>''`).all<{file_key:string}>()).results;
   // The attachments of parents' absence notices go too (docs/ABSENCE-NOTICES.md).
   for(const key of await parentFileKeys(db,v.schoolId))keys.push({file_key:key});
   // So do the papers of its buses and drivers (licences, inspections, IDs; docs/SCHOOL-BUS.md).
   for(const key of await paperKeys(db,v.schoolId))keys.push({file_key:key});
   // And the links its transport people have in the company's other schools, with their papers (lib/bus-companies.ts).
   const leaving=await schoolLeaving(db,v.schoolId);
   for(const key of leaving.keys)keys.push({file_key:key});
   const bucket=(env as unknown as {BUCKET?:R2Bucket}).BUCKET;
   if(keys.length&&!bucket)return json({error:'تعذر حذف المدرسة: مرفقات R2 غير متاحة. المدرسة موقوفة حفاظاً على البيانات.'},503);
   // Remove attachments first to prevent leaving orphaned private data.
   for(const file of keys)await bucket!.delete(file.file_key);
   // Reverse dependency order follows foreign-key relationships, not alphabetical order.
   const parents=new Map<string,string[]>();
   for(const name of SCHOOL_TABLES){
    const table=tableName(v.schoolId,name);
    const refs=(await db.prepare(`PRAGMA foreign_key_list("${table}")`).all<{table:string}>()).results;
    parents.set(name,refs.map(ref=>ref.table.replace(`tenant_${v.schoolId}_`,'')));
   }
   const visited=new Set<string>(),order:string[]=[];
   const visit=(name:string)=>{if(visited.has(name))return;visited.add(name);for(const dep of parents.get(name)||[])if(parents.has(dep))visit(dep);order.push(name);};
   for(const name of SCHOOL_TABLES)visit(name);
   // D1 DROP TABLE automatically removes the table's indexes; children first.
   for(const name of [...order].reverse())await db.prepare(`DROP TABLE IF EXISTS "${tableName(v.schoolId,name)}"`).run();
   // The school's visitor portal goes with it: the secret link stops working and every visit with its history is erased (docs/VISITOR-PORTAL.md). So do its leave requests (docs/LEAVE-REQUESTS.md).
   await db.batch([db.prepare('DELETE FROM khotwa_visit_events WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_visits WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_visitor_portals WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_leave_requests WHERE school_id=?').bind(v.schoolId),...deleteSchoolStatements(db,v.schoolId)]);
   // Who added each student and the 30-day copies of deleted students go with the school (docs/STUDENT-DELETE.md).
   await db.batch([db.prepare('DELETE FROM khotwa_student_origins WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_student_trash WHERE school_id=?').bind(v.schoolId)]);
   // The school's buses, trips and boardings go with it: they are records about its children (docs/SCHOOL-BUS.md).
   await db.batch([...leaving.statements,...eraseSchoolBus(db,v.schoolId),db.prepare('DELETE FROM khotwa_bus_accounts WHERE school_id=?').bind(v.schoolId)]);
   const accounts=(await db.prepare('SELECT id FROM khotwa_accounts WHERE school_id=?').bind(v.schoolId).all<{id:string}>()).results;
   for(const account of accounts){await db.prepare('DELETE FROM khotwa_deputy_invites WHERE account_id=?').bind(account.id).run();await db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id=?').bind(account.id).run();await db.prepare('DELETE FROM khotwa_manager_accounts WHERE account_id=?').bind(account.id).run();if(await isAbsenceOfficer(db,account.id))await db.prepare('DELETE FROM khotwa_absence_officer_accounts WHERE account_id=?').bind(account.id).run();}
   await db.batch([db.prepare("DELETE FROM khotwa_notifications WHERE kind='student' AND school_id=?").bind(v.schoolId),db.prepare('DELETE FROM khotwa_parent_memberships WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_accounts WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_parent_users WHERE school_id=?').bind(v.schoolId),db.prepare('DELETE FROM khotwa_schools WHERE id=?').bind(v.schoolId)]);
   await completeAudit();
   const access=await getKhotwaAccess();
   if(access?.schoolId===v.schoolId){const user=await getChatGPTUser(),response=json({ok:true});if(user)response.headers.set('Set-Cookie',await adminSwitchCookie(env.KHOTWA_SESSION_SECRET!,user.email,'default',(await adminCredentials(env)).version));return response;}
   return json({ok:true});
  }
  if(body.op==='delete-record'){
   const v=z.object({schoolId:id,table:z.string(),key:z.string().min(1).max(200)}).parse(data);
   if(!SCHOOL_TABLES.includes(v.table))return json({error:'فئة سجلات غير مسموح بها'},400);
   if(v.table==='students'&&await db.prepare('SELECT 1 FROM fushati_accounts WHERE school_id=? AND student_id=? LIMIT 1').bind(v.schoolId,v.key).first())
    return json({error:'هذا الطالب مرتبط بحساب فسحتي. لا يمكن حذف سجل الطالب دون تسوية وحفظ السجل المالي أولاً.'},409);
   const table=tableName(v.schoolId,v.table);
   const cols=(await db.prepare(`PRAGMA table_info("${table}")`).all<{name:string;pk:number}>()).results;
   const pks=cols.filter(c=>c.pk>0);
   if(pks.length!==1)return json({error:'هذا السجل لا يدعم الحذف الفردي'},400);
   const completeAudit=await deletionAudit(db,'delete-record:'+v.table,v.schoolId,v.key);
   let fileKey='';
   const bucket=(env as unknown as {BUCKET?:R2Bucket}).BUCKET;
   if(v.table==='school_evidence'){
    const evidence=await db.prepare(`SELECT file_key FROM "${table}" WHERE "${pks[0].name}"=?`).bind(v.key).first<{file_key:string}>();
    fileKey=evidence?.file_key||'';
    if(fileKey&&!bucket)return json({error:'لا يمكن حذف مرفق دون الاتصال بتخزين R2'},503);
   }
   // Keep the evidence file intact when a foreign-key constraint blocks record deletion.
   const result=await db.prepare(`DELETE FROM "${table}" WHERE "${pks[0].name}"=?`).bind(v.key).run();
   if(!result.meta.changes)return json({error:'السجل غير موجود'},404);
   await completeAudit();
   if(fileKey){try{await bucket!.delete(fileKey);}catch{console.error('khotwa_evidence_cleanup_failed');return json({ok:true,warning:'تم حذف السجل، لكن تعذر حذف الملف المرتبط من R2. يلزم تنظيف الملف من التخزين.'});}}
   return json({ok:true});
  }
  if(body.op==='switch-school'){
   const v=z.object({schoolId:id}).parse(data);
   if(!await db.prepare('SELECT id FROM khotwa_schools WHERE id=? AND active=1').bind(v.schoolId).first())return json({error:'المدرسة غير متاحة'},404);
   const user=await getChatGPTUser();if(!user)return json({error:'يرجى تسجيل الدخول'},401);
   const response=json({ok:true});
   response.headers.set('Set-Cookie',await adminSwitchCookie(env.KHOTWA_SESSION_SECRET!,user.email,v.schoolId,(await adminCredentials(env)).version));
   return response;
  }
  return json({error:'عملية غير مدعومة'},400);
 }catch(e){
  if(e instanceof z.ZodError)return json({error:'تحقق من الحقول المطلوبة وصحة البيانات.'},400);
  const message=String(e instanceof Error?e.message:'');
  if(/FOREIGN KEY constraint/i.test(message))return json({error:'السجل مرتبط بسجلات أخرى. احذف السجلات التابعة أولاً ولا تستخدم حذفاً تلقائياً دون مراجعة.'},409);
  if(/UNIQUE constraint/i.test(message))return json({error:'البريد الإلكتروني أو رمز المدرسة مستخدم بالفعل'},409);
  console.error('khotwa_admin_write_failed',bodyLabel(req),e instanceof Error?e.name:'unknown');
  return json({error:'تعذر الحفظ. تحقق من اتصال قاعدة البيانات وحالة المدرسة.'},503);
 }
}
function bodyLabel(req:Request){return new URL(req.url).pathname;}
