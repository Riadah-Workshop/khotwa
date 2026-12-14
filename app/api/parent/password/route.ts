import {env} from 'cloudflare:workers';
import {getKhotwaAccess,getChatGPTUser} from '../../../chatgpt-auth';
import {hashPassword,verifyPassword} from '../../../../lib/account-security';
import {PASSWORD_ALPHABET_TEXT,checkPassword,firstPasswordProblem,passwordUsesAllowedCharacters} from '../../../../lib/password-policy';
import {spendAllowance} from '../../../../lib/password-reset';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
export const dynamic='force-dynamic';
// The form asks for the current password, so wrong guesses are counted: ten tries in a quarter of an hour per parent (as on «حسابي»).
const ATTEMPTS=10,ATTEMPT_WINDOW_MS=15*60_000;
export async function POST(req:Request){
 const access=await getKhotwaAccess(),user=await getChatGPTUser();
 if(access?.role!=='parent'||!user)return Response.json({error:'غير مصرح'},{status:403});
 if(!trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS,true))return Response.json({error:'طلب غير مسموح'},{status:403});
 try{
  const raw=await req.text();if(raw.length>3000)return Response.json({error:'الطلب كبير'},{status:413});
  const v=JSON.parse(raw);if(typeof v.oldPassword!=='string'||typeof v.newPassword!=='string'||v.newPassword.length<12||v.newPassword.length>256)return Response.json({error:'كلمة المرور الجديدة يجب أن تتكون من 12 حرفاً على الأقل'},{status:400});
  if(!passwordUsesAllowedCharacters(v.newPassword))return Response.json({error:PASSWORD_ALPHABET_TEXT.ar},{status:400});
  // The same rule as every other account (lib/password-policy.ts): no common word with digits, no keyboard or counting run, not the mobile number.
  const check=checkPassword(v.newPassword,{name:access.parentPhone});
  if(!check.ok)return Response.json({error:firstPasswordProblem(check)},{status:400});
  const db=env.DB!;
  if(!await spendAllowance(db,'acct:parent:'+access.parentPhone,ATTEMPTS,Date.now(),ATTEMPT_WINDOW_MS))return Response.json({error:'محاولات كثيرة. انتظر ربع ساعة ثم حاول مرة أخرى.'},{status:429,headers:{'Cache-Control':'no-store'}});
  const row=await db.prepare('SELECT password_hash FROM khotwa_parent_identities WHERE phone=?').bind(access.parentPhone).first<{password_hash:string}>();
  if(!row||!await verifyPassword(v.oldPassword,row.password_hash))return Response.json({error:'كلمة المرور الحالية غير صحيحة'},{status:403});
  if(await verifyPassword(v.newPassword,row.password_hash))return Response.json({error:'اختر كلمة مرور جديدة مختلفة'},{status:400});
  const hash=await hashPassword(v.newPassword);
  // The parent's own password from now on: the temporary one the school gave no longer needs changing (lib/parent-password.ts).
  await db.prepare('UPDATE khotwa_parent_identities SET password_hash=?,session_version=session_version+1,must_change_password=0 WHERE phone=?').bind(hash,access.parentPhone).run();
  return Response.json({ok:true,requiresLogin:true},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'تعذر تحديث كلمة المرور'},{status:503});}
}
