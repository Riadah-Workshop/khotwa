/**
 * «تنزيل بياناتي»: the account's own data as a JSON file (PDPL right of access), for every signed-in role except the system administrator.
 *
 *   /account/data    Who the account is, its sign-ins, its e-mail change in progress, a parent's linked schools and notification devices,
 *                    and the list of changes it made (time and action only). The school's records about students are the school's to give
 *                    and are not in it; the password hash is never read here.
 *
 * Answered by the gateway itself (lib/standalone-auth.ts). There is no self-service account deletion in Khotwa: the records are kept for
 * audit, accounts are created and switched off by the school administration, and requests to erase personal data go to the school or the
 * system administrator by e-mail, as the privacy policy says (lib/legal-pages.ts; docs/ACCOUNT-SECURITY.md).
 */
import {parentLinkedSchools} from './parent-identities.ts';
import {isBusLoginEmail} from './bus-rules.ts';

export type DataClaim={e:string;uid:string;role:string;sid:string;phone?:string};

const ROLE_TEXT:Record<string,[string,string]>={manager:['مدير المدرسة','School manager'],deputy:['وكيل شؤون الطلاب','Student Affairs agent'],absence_officer:['مسؤول الغياب','Absence officer'],bus_staff:['طاقم النقل المدرسي','School transport staff'],parent:['ولي أمر','Parent'],fushati_admin:['مدير فسحتي','Cafeteria administrator'],fushati_agent:['موظف المقصف','Cafeteria agent']};
const SCHOOL_ACCOUNT=new Set(['manager','deputy','absence_officer','bus_staff']);

/** The key the account's sign-in stamps are filed under: the account id, or «parent:» + the mobile for a parent. */
export const accountKey=(claim:DataClaim)=>claim.role==='parent'?'parent:'+(claim.phone||''):claim.uid;

type Own={name:string;email:string;phone:string;schoolId:string;schools:{id:string;name:string}[];created:string|null;activated:string|null;passwordSet:string|null;firstLogin:string|null};
/** The signed-in person's own account row, read fresh. Null when it is gone or the role has no account here. */
export async function ownAccount(db:D1Database,claim:DataClaim):Promise<Own|null>{
 if(SCHOOL_ACCOUNT.has(claim.role)){
  const r=await db.prepare('SELECT a.email,a.full_name,a.school_id,a.created_at,a.activated_at,a.password_set_at,a.first_login_at,s.name AS school_name FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.id=?').bind(claim.uid).first<{email:string;full_name:string;school_id:string;created_at:string;activated_at:string|null;password_set_at:string|null;first_login_at:string|null;school_name:string}>();
  return r?{name:r.full_name,email:isBusLoginEmail(r.email)?'':r.email,phone:'',schoolId:r.school_id,schools:[{id:r.school_id,name:r.school_name}],created:r.created_at,activated:r.activated_at,passwordSet:r.password_set_at,firstLogin:r.first_login_at}:null;
 }
 if(claim.role==='fushati_admin'||claim.role==='fushati_agent'){
  const r=await db.prepare('SELECT email,full_name,phone,created_at,activated_at FROM fushati_users WHERE id=?').bind(claim.uid).first<{email:string;full_name:string;phone:string|null;created_at:string;activated_at:string|null}>();
  return r?{name:r.full_name,email:r.email.includes('@')?r.email:'',phone:r.phone||'',schoolId:'',schools:[],created:r.created_at,activated:r.activated_at,passwordSet:null,firstLogin:null}:null;
 }
 if(claim.role==='parent'&&claim.phone){
  // The parent's e-mail (lib/parent-email.ts) is part of the account: the confirmed address, or nothing. An address still waiting for its link is not listed.
  type ParentOwn={phone:string;created_at:string;email?:string|null};
  let r:ParentOwn|null;
  try{r=await db.prepare('SELECT phone,created_at,email FROM khotwa_parent_identities WHERE phone=?').bind(claim.phone).first<ParentOwn>();}
  catch{r=await db.prepare('SELECT phone,created_at FROM khotwa_parent_identities WHERE phone=?').bind(claim.phone).first<ParentOwn>();/* a database that has not had migration 0065 yet */}
  return r?{name:'',email:r.email||'',phone:r.phone,schoolId:'',schools:await parentLinkedSchools(db,r.phone),created:r.created_at,activated:null,passwordSet:null,firstLogin:null}:null;
 }
 return null;
}

/** A read that may fail on an older database: its fallback instead. */
async function safe<T>(read:()=>Promise<T>,fallback:T):Promise<T>{try{return await read();}catch{return fallback;}}

/** The account's own data, for the person themself (PDPL right of access). */
export async function exportAccountData(db:D1Database,claim:DataClaim,now=new Date()):Promise<Record<string,unknown>|null>{
 const own=await ownAccount(db,claim);if(!own)return null;
 const key=accountKey(claim);
 const signIns=await safe(async()=>(await db.prepare('SELECT signed_in_at AS at,channel,app_version AS appVersion FROM khotwa_login_stamps WHERE account_key=? ORDER BY signed_in_at DESC LIMIT 1000').bind(key).all<{at:string;channel:string;appVersion:string}>()).results,[]);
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
  changesMadeByThisAccount:changes
 };
}

/** The gateway's handler for /account/data: a GET that downloads the file. Returns the response to send. */
export async function handleAccountData(request:Request,env:{DB?:D1Database},claim:DataClaim):Promise<Response>{
 const db=env.DB,noStore={'Cache-Control':'no-store'};
 if(request.method!=='GET')return new Response('Method Not Allowed',{status:405,headers:{Allow:'GET',...noStore}});
 if(!db)return new Response('Service unavailable',{status:503,headers:noStore});
 if(claim.role==='main_admin')return Response.json({error:'The system administrator account has no stored profile; see the server settings.'},{status:404,headers:noStore});
 try{
  const data=await exportAccountData(db,claim);
  if(!data)return Response.json({error:'الحساب غير متاح'},{status:404,headers:noStore});
  return new Response(JSON.stringify(data,null,2),{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':`attachment; filename="khotwa-my-data-${new Date().toISOString().slice(0,10)}.json"`,'X-Content-Type-Options':'nosniff',...noStore}});
 }catch(error){console.error('account data export failed',claim.role,error instanceof Error?error.message:String(error));return new Response('Service unavailable',{status:503,headers:noStore});}
}
