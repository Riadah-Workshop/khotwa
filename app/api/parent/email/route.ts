import {env} from 'cloudflare:workers';
import {getKhotwaAccess,getChatGPTUser} from '../../../chatgpt-auth';
import {verifyPassword} from '../../../../lib/account-security';
import {parentEmail,removeParentEmail,requestParentEmail} from '../../../../lib/parent-email';
import {spendAllowance} from '../../../../lib/password-reset';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
export const dynamic='force-dynamic';
// A parent's optional e-mail, used only to recover the password and for security notices (lib/parent-email.ts, migration 0065).
//   GET   the confirmed address, or none (an address still waiting for its link is not shown: that would say which addresses cannot be used).
//   POST  {op:'request', email, currentPassword}  mail a confirmation link to the new address (nothing changes until it is opened);
//         {op:'remove', currentPassword}           take the address off the account.
// Both ask for the current password; wrong guesses count with the password change's: ten in a quarter of an hour per parent.
const ATTEMPTS=10,ATTEMPT_WINDOW_MS=15*60_000;
const NO_STORE={'Cache-Control':'no-store'};
async function parent(){
 const access=await getKhotwaAccess(),user=await getChatGPTUser();
 return access?.role==='parent'&&user&&access.parentPhone?access.parentPhone:null;
}
export async function GET(){
 const phone=await parent();
 if(!phone)return Response.json({error:'غير مصرح'},{status:403});
 try{return Response.json(await parentEmail(env.DB!,phone),{headers:NO_STORE});}
 catch{return Response.json({error:'تعذر تحميل البريد'},{status:503});}
}
export async function POST(req:Request){
 const phone=await parent();
 if(!phone)return Response.json({error:'غير مصرح'},{status:403});
 if(!trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS,true))return Response.json({error:'طلب غير مسموح'},{status:403});
 try{
  const raw=await req.text();if(raw.length>3000)return Response.json({error:'الطلب كبير'},{status:413});
  const v=JSON.parse(raw);
  if(typeof v.currentPassword!=='string'||!v.currentPassword||v.currentPassword.length>1024)return Response.json({error:'اكتب كلمة المرور الحالية'},{status:400});
  if(v.op!=='request'&&v.op!=='remove')return Response.json({error:'طلب غير معروف'},{status:400});
  if(v.op==='request'&&(typeof v.email!=='string'||v.email.length>200))return Response.json({error:'اكتب بريدًا إلكترونيًا صحيحًا'},{status:400});
  const db=env.DB!;
  if(!await spendAllowance(db,'acct:parent:'+phone,ATTEMPTS,Date.now(),ATTEMPT_WINDOW_MS))return Response.json({error:'محاولات كثيرة. انتظر ربع ساعة ثم حاول مرة أخرى.'},{status:429,headers:NO_STORE});
  const row=await db.prepare('SELECT password_hash FROM khotwa_parent_identities WHERE phone=?').bind(phone).first<{password_hash:string}>();
  if(!row||!await verifyPassword(v.currentPassword,row.password_hash))return Response.json({error:'كلمة المرور الحالية غير صحيحة'},{status:403,headers:NO_STORE});
  if(v.op==='remove'){
   await removeParentEmail(db,env,phone);
   return Response.json({ok:true,...await parentEmail(db,phone)},{headers:NO_STORE});
  }
  const outcome=await requestParentEmail(db,env,phone,v.email);
  if(outcome==='invalid')return Response.json({error:'اكتب بريدًا إلكترونيًا صحيحًا'},{status:400,headers:NO_STORE});
  if(outcome==='same')return Response.json({error:'هذا هو بريدك المؤكَّد الحالي'},{status:400,headers:NO_STORE});
  if(outcome==='limited')return Response.json({error:'طلبات كثيرة. انتظر ساعة ثم حاول مرة أخرى.'},{status:429,headers:NO_STORE});
  if(outcome==='failed')return Response.json({error:'تعذّر إرسال رسالة التأكيد الآن. حاول لاحقًا أو تواصل مع مدرسة ابنك.'},{status:503,headers:NO_STORE});
  // 'sent' and 'ignored' answer the same: an address that cannot be used gets no mail and the page does not say why.
  return Response.json({ok:true,...await parentEmail(db,phone)},{headers:NO_STORE});
 }catch{return Response.json({error:'تعذر حفظ البريد'},{status:503});}
}
