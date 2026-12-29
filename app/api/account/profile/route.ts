import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getChatGPTUser,getKhotwaAccess} from '../../../chatgpt-auth';
import {verifyPassword,hashPassword} from '../../../../lib/account-security';
import {maskEmail,requestAgentEmailChange} from '../../../../lib/account-profile';
import {tableName} from '../../../../lib/school-tenancy';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {checkPassword,firstPasswordProblem} from '../../../../lib/password-policy';
import {passwordChangedMail,sendAccountMail,spendAllowance} from '../../../../lib/password-reset';
import {jsonPrivate as json} from '../../../../lib/api-response';
import {isBusLinkEmail,isBusLoginEmail,maskBusLoginEmail} from '../../../../lib/bus-rules';
import {linkedPrimaryId} from '../../../../lib/bus-account';
export const dynamic='force-dynamic';
/**
 * «حسابي» for the school's staff: the Student Affairs agent, the school manager and the absence officer and the school's bus staff. Each one edits only the
 * account it is signed in to (its own name, password and e-mail, and its own sessions), never school records, so the read-only
 * manager may use it too. The gateway lets only these roles reach /api/account/ (lib/standalone-auth.ts).
 */
const STAFF={deputy:'وكيل شؤون الطلاب',manager:'مدير المدرسة',absence_officer:'مسؤول الغياب',bus_staff:'طاقم النقل المدرسي'} as const;
type Staff=keyof typeof STAFF;
async function agent(){const access=await getKhotwaAccess(),user=await getChatGPTUser();return access&&Object.hasOwn(STAFF,access.role)&&user?{...user,role:access.role as Staff}:null;}
/** A name as people write it: letters, spaces and the usual marks, no control characters, 3 to 150 characters. */
const NAME=z.string().trim().min(3).max(150).refine((v)=>!/[\u0000-\u001f\u007f<>]/.test(v));
// The change forms ask for the current password, so they are counted: ten tries in a quarter of an hour per account.
const ATTEMPTS=10,ATTEMPT_WINDOW_MS=15*60_000;
export async function GET(){
 const user=await agent();if(!user)return json({error:'حسابات منسوبي المدرسة فقط'},403);
 const db=env.DB!;
 const row=await db.prepare('SELECT a.email,a.full_name,a.first_login_at,a.password_set_at,s.name AS school_name FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.id=? AND a.active=1 AND a.activated_at IS NOT NULL').bind(user.userId).first<{email:string;full_name:string;first_login_at:string|null;password_set_at:string|null;school_name:string}>();
 if(!row)return json({error:'الحساب غير متاح'},403);
 // The last sign-ins (time and website/app only: the stamps hold no address and no position), so the person can spot one that is not theirs.
 let recent:{at:string;channel:string}[]=[];
 try{recent=(await db.prepare("SELECT signed_in_at AS at,channel FROM khotwa_login_stamps WHERE role=? AND account_key=? ORDER BY signed_in_at DESC LIMIT 6").bind(user.role,user.userId).all<{at:string;channel:string}>()).results;}catch{recent=[];}
 let pendingEmail='';
 try{const p=await db.prepare('SELECT new_email FROM khotwa_account_email_changes WHERE account_id=? AND expires_at>?').bind(user.userId,Date.now()).first<{new_email:string}>();pendingEmail=p?maskEmail(p.new_email):'';}catch{pendingEmail='';}
 // A driver or an escort has no e-mail (the stand-in is not an address): the page shows the sign-in number, hidden but for its last four digits.
 return json({email:isBusLoginEmail(row.email)||isBusLinkEmail(row.email)?'':row.email,loginId:isBusLoginEmail(row.email)?maskBusLoginEmail(row.email).slice(4):'',fullName:row.full_name,firstLoginAt:row.first_login_at,schoolName:row.school_name,roleLabel:STAFF[user.role],role:user.role,passwordSetAt:row.password_set_at,recentSignIns:recent,pendingEmail});
}
export async function POST(req:Request){
 const user=await agent();if(!user)return json({error:'حسابات منسوبي المدرسة فقط'},403);
 if(!trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS,true)||!req.headers.get('content-type')?.includes('application/json'))return json({error:'طلب غير مسموح'},403);
 try{
  const raw=await req.text();if(raw.length>3000)return json({error:'الطلب كبير'},413);
  const body=z.discriminatedUnion('op',[
   z.object({op:z.literal('password'),currentPassword:z.string().max(1024),newPassword:z.string().max(1024),confirmPassword:z.string().max(1024).optional()}),
   z.object({op:z.literal('email'),currentPassword:z.string().max(1024),newEmail:z.string().trim().toLowerCase().email().max(200)}),
   z.object({op:z.literal('signout-all')}),
   z.object({op:z.literal('name'),fullName:NAME})
  ]).parse(JSON.parse(raw));
  const db=env.DB!,row=await db.prepare('SELECT a.id,a.email,a.full_name,a.password_hash,a.first_login_at,a.school_id,s.name AS school_name FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.id=? AND a.active=1 AND a.activated_at IS NOT NULL').bind(user.userId).first<{id:string;email:string;full_name:string;password_hash:string;first_login_at:string|null;school_id:string;school_name:string}>();
  if(!row)return json({error:'الحساب غير متاح'},403);
  // Ending every session needs no password: it can only make the account safer. This session ends too, so the person signs in again.
  if(body.op==='signout-all'){
   // A transport company's person in another school (a link) has no password or session version of his own: «sign out everywhere» ends the sessions of his own account, which every school's session follows.
   const primary=await linkedPrimaryId(db,user.userId);
   await db.prepare('UPDATE khotwa_accounts SET session_version=session_version+1 WHERE id=?').bind(primary||user.userId).run();
   return json({ok:true,relogin:true});
  }
  if(!row.first_login_at)return json({error:'يمكن تعديل الحساب بعد أول تسجيل دخول فقط'},403);
  // The name needs no password (like Google and Microsoft accounts): it is shown to the school, and the system administrator can still
  // correct it. The agent's and the manager's names are also the school's signature names (Student Affairs, principal) on printed papers,
  // so those follow the account, as they do when the administrator edits it; an absence officer's name is not a signature name.
  if(body.op==='name'){
   if(body.fullName===row.full_name)return json({ok:true});
   await db.prepare('UPDATE khotwa_accounts SET full_name=? WHERE id=?').bind(body.fullName,user.userId).run();
   if(user.role==='deputy'||user.role==='manager'){
    const key=user.role==='manager'?'principal':'deputy';
    try{await db.prepare(`UPDATE "${tableName(row.school_id,'settings')}" SET value=? WHERE id=? AND value=?`).bind(body.fullName,key,row.full_name).run();}
    catch(error){console.error('khotwa_signature_name_not_updated',{name:error instanceof Error?error.name:'unknown'});}
   }
   return json({ok:true,fullName:body.fullName});
  }
  // A driver or an escort signs in with a number and has no e-mail to change: the school sets a new password for them.
  // The account a company's person has in another school has no password or address of his own: his own account in his school is the one to change.
  if(isBusLinkEmail(row.email)&&(body.op==='password'||body.op==='email'))return json({error:'هذا حسابك في مدرسة أخرى تابعة لشركتك. غيّر كلمة السر من حسابك الأصلي في مدرستك الأساسية.'},400);
  if(body.op==='email'&&isBusLoginEmail(row.email))return json({error:'حسابك يدخل برقم الهوية أو الإقامة ولا يرتبط ببريد إلكتروني'},400);
  if(!await spendAllowance(db,'acct:'+user.userId,ATTEMPTS,Date.now(),ATTEMPT_WINDOW_MS))return json({error:'محاولات كثيرة. انتظر ربع ساعة ثم حاول مرة أخرى.'},429);
  if(!await verifyPassword(body.currentPassword,row.password_hash))return json({error:'كلمة المرور الحالية غير صحيحة'},403);
  if(body.op==='password'){
   if(body.confirmPassword!==undefined&&body.confirmPassword!==body.newPassword)return json({error:'كلمتا المرور غير متطابقتين'},400);
   if(await verifyPassword(body.newPassword,row.password_hash))return json({error:'اختر كلمة مرور جديدة مختلفة'},400);
   const check=checkPassword(body.newPassword,{email:row.email,name:row.full_name});
   if(!check.ok)return json({error:firstPasswordProblem(check)},400);
   const hash=await hashPassword(body.newPassword);
   await db.batch([
    db.prepare('UPDATE khotwa_accounts SET password_hash=?,session_version=session_version+1,password_set_at=? WHERE id=?').bind(hash,new Date().toISOString(),user.userId),
    // A password change also cancels an e-mail change that was started earlier and not yet confirmed.
    db.prepare('DELETE FROM khotwa_account_email_changes WHERE account_id=?').bind(user.userId),
    db.prepare('DELETE FROM khotwa_password_resets WHERE account_id=?').bind(user.userId)
   ]);
   // The notice goes to an e-mail address; an account that signs in with a number has none.
   if(row.email.includes('@'))try{await sendAccountMail(env,passwordChangedMail(row));}catch(error){console.error('khotwa_password_notice_failed',{name:error instanceof Error?error.name:'unknown'});}
   return json({ok:true,relogin:true});
  }
  if(body.newEmail===row.email)return json({error:'البريد الجديد هو نفسه البريد الحالي'},400);
  if(body.newEmail===(env.KHOTWA_ADMIN_EMAIL||'').trim().toLowerCase())return json({error:'البريد محجوز لمدير النظام'},409);
  const duplicate=await db.prepare('SELECT id FROM khotwa_accounts WHERE email=?').bind(body.newEmail).first();
  if(duplicate)return json({error:'البريد الإلكتروني مستخدم بحساب آخر'},409);
  await requestAgentEmailChange(db,env,user.userId,body.newEmail);
  return json({ok:true,confirmationRequired:true});
 }catch(e){
  if(e instanceof z.ZodError||e instanceof SyntaxError)return json({error:'راجع المدخلات وكلمة المرور الجديدة'},400);
  console.error('khotwa_agent_profile_update_failed',e instanceof Error?e.name:'unknown');
  return json({error:'تعذر إرسال التحقق إلى البريد الجديد. تحقق من إعدادات Hostinger SMTP.'},503);
 }
}
