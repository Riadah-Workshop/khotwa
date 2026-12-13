import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getKhotwaAccess,getChatGPTUser} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {db,response,permittedStudent,getOrCreateAccount} from '../../../../lib/fushati/core';
import {listParentPayments,onlineTopupConfig,settleOnlinePayment,settleParentOpen,startOnlinePayment} from '../../../../lib/fushati/online-topup';
import {TOPUP_PROBLEMS,topupMinor} from '../../../../lib/fushati/payment-rules';
export const dynamic='force-dynamic';
// Online top-up of the cafeteria wallet (docs/ONLINE-TOPUP.md). A parent only, and only for a child linked to the parent's own account.
//   POST {cafeteriaId, studentId, amount}   starts a payment and returns the provider's page to send the parent to
//   GET  ?cafeteriaId=&studentId=           the parent's recent online top-ups for that child (open ones are settled first)
//   GET  ?id=                               one payment of this parent, settled with the provider before it is answered (the page the parent returns to)
// The wallet is credited by lib/fushati/online-topup.ts only after the provider itself confirms the payment; nothing sent to this route credits anything.
const id=z.string().uuid();
const parent=async()=>{const access=await getKhotwaAccess();return access?.role==='parent'&&access.parentPhone&&await getChatGPTUser()?access:null;};
export async function POST(req:Request){
 const access=await parent();if(!access)return response({error:'ولي الأمر فقط'},403);
 if(!trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS)||!req.headers.get('content-type')?.startsWith('application/json'))return response({error:'طلب غير مسموح'},403);
 if(!onlineTopupConfig(env).enabled)return response({error:'الشحن الإلكتروني غير مفعّل حالياً'},503);
 let input:{cafeteriaId:string;studentId:string;amount:unknown};
 try{
  const raw=await req.text();if(raw.length>2000)return response({error:'طلب غير صالح'},413);
  const body=JSON.parse(raw) as Record<string,unknown>;
  input={cafeteriaId:id.parse(body.cafeteriaId),studentId:id.parse(body.studentId),amount:body.amount};
 }catch{return response({error:'طلب غير صالح'},400);}
 const amount=topupMinor(input.amount);if(!amount.ok)return response({error:TOPUP_PROBLEMS[amount.problem],problem:amount.problem},400);
 try{
  const cafe=await db().prepare('SELECT id,school_id FROM fushati_cafeterias WHERE id=? AND active=1').bind(input.cafeteriaId).first<{id:string;school_id:string}>();
  if(!cafe||!await permittedStudent(access.parentPhone,cafe.school_id,input.studentId))return response({error:'الطالب غير مرتبط بحسابك'},403);
  const account=await getOrCreateAccount(cafe.school_id,cafe.id,input.studentId);
  if(!account)return response({error:'تعذر فتح حساب الطالب'},503);
  if(account.active!==1)return response({error:'حساب الطالب موقوف. يجب تفعيله قبل الشحن'},409);
  const started=await startOnlinePayment(db(),env,{account,phone:access.parentPhone,amountMinor:amount.minor});
  if(!started.ok)return response({error:started.error},started.status);
  return response({ok:true,id:started.id,url:started.url});
 }catch(error){console.error('fushati_online_topup_start_failed',error instanceof Error?error.message:'unknown');return response({error:'تعذر بدء الدفع. حاول مرة أخرى'},503);}
}
export async function GET(req:Request){
 const access=await parent();if(!access)return response({error:'ولي الأمر فقط'},403);
 const search=new URL(req.url).searchParams;
 try{
  const one=search.get('id');
  if(one!==null){
   const paymentId=id.safeParse(one);if(!paymentId.success)return response({error:'العملية غير موجودة'},404);
   const owner=await db().prepare('SELECT 1 AS ok FROM fushati_online_payments WHERE id=? AND parent_phone=?').bind(paymentId.data,access.parentPhone).first();
   if(!owner)return response({error:'العملية غير موجودة'},404);
   const payment=await settleOnlinePayment(db(),env,paymentId.data,'parent');
   return payment?response({payment}):response({error:'العملية غير موجودة'},404);
  }
  const studentId=id.safeParse(search.get('studentId')),cafeteriaId=id.safeParse(search.get('cafeteriaId'));
  if(!studentId.success||!cafeteriaId.success)return response({error:'طلب غير صالح'},400);
  const cafe=await db().prepare('SELECT id,school_id FROM fushati_cafeterias WHERE id=?').bind(cafeteriaId.data).first<{id:string;school_id:string}>();
  if(!cafe||!await permittedStudent(access.parentPhone,cafe.school_id,studentId.data))return response({error:'لا تملك صلاحية الوصول إلى هذا الطالب'},403);
  const config=onlineTopupConfig(env);
  if(config.enabled)await settleParentOpen(db(),env,access.parentPhone);
  return response({config,payments:await listParentPayments(db(),access.parentPhone,studentId.data)});
 }catch(error){console.error('fushati_online_topup_read_failed',error instanceof Error?error.message:'unknown');return response({error:'تعذر تحميل عمليات الشحن'},503);}
}
