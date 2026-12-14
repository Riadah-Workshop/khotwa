import {env} from 'cloudflare:workers';
import {z} from 'zod';
import {getChatGPTUser,getKhotwaAccess} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {jsonPrivate as json} from '../../../../lib/api-response';
import {DELETION_REASON_MAX,listDeletionRequests,resolveDeletionRequest} from '../../../../lib/account-lifecycle';
export const dynamic='force-dynamic';
// Account deletion requests (lib/account-lifecycle.ts, docs/ACCOUNT-SECURITY.md): people ask on /account/delete; the system administrator
// deletes or switches off the account with the existing tools and closes the request here.
//   GET  /api/admin/account-requests?status=pending|all
//   POST {op:'resolve', data:{id, status:'completed'|'declined', note}}
async function isAdmin(){return (await getKhotwaAccess())?.role==='main_admin';}
export async function GET(req:Request){
 if(!await isAdmin())return json({error:'صلاحية مدير النظام فقط'},403);
 const status=new URL(req.url).searchParams.get('status')==='all'?'all':'pending';
 try{return json({requests:await listDeletionRequests(env.DB!,status)});}
 catch{return json({error:'تعذر تحميل طلبات حذف الحسابات. تأكد من تطبيق ترحيلات قاعدة البيانات (0046).'},503);}
}
export async function POST(req:Request){
 if(!await isAdmin())return json({error:'صلاحية مدير النظام فقط'},403);
 if(!trustedBrowserOrigin(req,env.KHOTWA_PUBLIC_ORIGINS,true)||!req.headers.get('content-type')?.includes('application/json'))return json({error:'طلب غير مسموح'},403);
 try{
  const raw=await req.text();if(raw.length>3000)return json({error:'الطلب كبير'},413);
  const body=z.object({op:z.literal('resolve'),data:z.object({id:z.string().uuid(),status:z.enum(['completed','declined']),note:z.string().max(DELETION_REASON_MAX).default('')})}).parse(JSON.parse(raw));
  const user=await getChatGPTUser();
  const done=await resolveDeletionRequest(env.DB!,env,body.data.id,body.data.status,user?.email||'admin',body.data.note);
  return done?json({ok:true}):json({error:'الطلب غير موجود أو أُغلق من قبل'},404);
 }catch(e){
  if(e instanceof z.ZodError||e instanceof SyntaxError)return json({error:'طلب غير صحيح'},400);
  return json({error:'تعذر حفظ الطلب'},503);
 }
}
