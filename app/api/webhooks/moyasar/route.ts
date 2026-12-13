import {env} from 'cloudflare:workers';
import {settleOnlinePayment,onlineTopupConfig} from '../../../../lib/fushati/online-topup';
import {UUID,safeEqual,webhookToken} from '../../../../lib/fushati/payment-rules';
export const dynamic='force-dynamic';
// The payment provider calls this when an invoice we made is paid (callback_url, docs/ONLINE-TOPUP.md). It has no session, so the gateway lets it through
// and this route proves the call itself:
//   1. the address carries our payment id and a signature only this site can make (HMAC of the id with KHOTWA_SESSION_SECRET), compared in constant time;
//   2. the body is never read: whatever it says, the only thing the call causes is that WE ask the provider about OUR invoice with the secret key.
// A forged call therefore cannot credit anything, and a replayed one credits nothing twice (settleOnlinePayment is idempotent).
export async function POST(req:Request){
 if(!env.DB||!onlineTopupConfig(env).enabled)return new Response('Not configured',{status:503});
 const search=new URL(req.url).searchParams,paymentId=search.get('pid')??'',token=search.get('t')??'';
 if(!UUID.test(paymentId)||token.length!==64||!safeEqual(token,await webhookToken(env.KHOTWA_SESSION_SECRET as string,paymentId)))return new Response('Invalid',{status:403});
 try{
  const payment=await settleOnlinePayment(env.DB,env,paymentId,'webhook');
  if(!payment)return new Response('OK'); // nothing of ours any more (its cafeteria was deleted): stop the provider retrying
  // Not verified = the provider could not be asked just now: say so, so the provider tries again later.
  return payment.verified?new Response('OK'):new Response('Try again',{status:503});
 }catch(error){console.error('moyasar_webhook_failed',error instanceof Error?error.message:'unknown');return new Response('Try again',{status:503});}
}
