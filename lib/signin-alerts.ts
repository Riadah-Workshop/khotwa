/**
 * «تسجيل دخول جديد إلى حسابك»: an e-mail when an account is opened in a browser or a phone that has not opened it before, the notice
 * Google, Microsoft and Apple send. It lets the owner spot a password that someone else is using.
 *
 *   - Which browsers know which accounts is kept in the browser itself, in one cookie (`__Host-khotwa_device`, HttpOnly, Secure,
 *     SameSite=Lax, 400 days). It holds up to 12 short tags, each an HMAC of the account id under the session secret: it names no
 *     account, holds no address, and cannot be written for an account by anyone who does not hold the server's secret. The server keeps
 *     nothing, so there is no table and no migration.
 *   - The cookie is written on every sign-in, whether or not the notices are on, so the day the notices are switched on the browsers and
 *     phones people already use are known and nobody gets a burst of mail.
 *   - The notices are OFF until the deployment sets KHOTWA_SIGNIN_ALERTS=on. They go only to accounts that sign in with an e-mail (staff,
 *     the system administrator, cafeteria users with an address); parents sign in with a mobile and have no address here.
 *   - A notice never blocks or slows the sign-in on failure: errors are swallowed and only a safe code is logged.
 *   - It says when (Riyadh time) and through what (website, iPhone app, Android app), never an IP address or a place (the same rule as
 *     lib/login-stamps.ts), and points to «نسيت كلمة المرور» and «الخروج من كل الأجهزة».
 */
import {base64Url} from './crypto-utils.ts';
import {channelOf} from './login-stamps.ts';
import {safeHtml,type InviteEnv} from './deputy-invites.ts';
import {sendAccountMail,type ResetMail,type ResetMailer} from './password-reset.ts';

export const DEVICE_COOKIE='__Host-khotwa_device';
export const DEVICE_COOKIE_SECONDS=400*24*60*60;
export const DEVICE_TAGS_MAX=12;
export type SignInAlertEnv=InviteEnv&{KHOTWA_SIGNIN_ALERTS?:string};
type AlertClaim={uid:string;e:string;role:string};

const encoder=new TextEncoder();
/** The browser's tag for one account: 16 bytes of HMAC-SHA-256(secret, "device|" + account id), URL-safe base64 (22 characters). */
export async function deviceTag(secret:string,uid:string):Promise<string>{
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return base64Url(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode('device|'+uid))).slice(0,16));
}
/** The tags a cookie value holds. Anything that is not a list of tags counts as no tags. */
export function readDeviceTags(value:string):string[]{
 if(!value||value.length>DEVICE_TAGS_MAX*23)return [];
 const tags=value.split('.');
 return tags.every(t=>/^[A-Za-z0-9_-]{22}$/.test(t))?tags.slice(0,DEVICE_TAGS_MAX):[];
}
export const deviceCookie=(tags:string[])=>`${DEVICE_COOKIE}=${tags.join('.')}; Path=/; Max-Age=${DEVICE_COOKIE_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
export const signInAlertsOn=(env:{KHOTWA_SIGNIN_ALERTS?:string})=>(env.KHOTWA_SIGNIN_ALERTS||'').trim().toLowerCase()==='on';

const CHANNEL_TEXT:Record<string,[string,string]>={web:['متصفح الإنترنت','a web browser'],ios:['تطبيق خطوة على آيفون','the Khotwa iPhone app'],android:['تطبيق خطوة على أندرويد','the Khotwa Android app']};
const riyadh=(date:Date,locale:string)=>new Intl.DateTimeFormat(locale,{timeZone:'Asia/Riyadh',dateStyle:'full',timeStyle:'short'}).format(date);

/** The notice itself, in Arabic and English. Holds no IP address, place, device name or link with a secret in it. */
export function newSignInMail(o:{to:string;channel:string;at:Date;origin:string}):ResetMail{
 const [ar,en]=CHANNEL_TEXT[o.channel]||CHANNEL_TEXT.web;
 const whenAr=riyadh(o.at,'ar-SA-u-nu-latn'),whenEn=riyadh(o.at,'en-GB');
 const forgot=o.origin+'/forgot-password',account=o.origin+'/account';
 const html=`<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;color:#17313d"><h2>تسجيل دخول جديد إلى حسابك</h2><p>فُتح حسابك في خطوة (<bdi dir="ltr">${safeHtml(o.to)}</bdi>) من ${safeHtml(ar)} لم يُستخدم معه من قبل، في ${safeHtml(whenAr)} بتوقيت الرياض.</p><p>إن كنت أنت فلا تفعل شيئًا. وإن لم تكن أنت فغيّر كلمة المرور فورًا من <a href="${safeHtml(forgot)}">نسيت كلمة المرور</a>، ثم اختر «الخروج من كل الأجهزة» في <a href="${safeHtml(account)}">حسابي</a>.</p><hr/><div dir="ltr" lang="en"><h3>New sign-in to your account</h3><p>Your Khotwa account was opened from ${safeHtml(en)} that had not been used with it before, on ${safeHtml(whenEn)} (Riyadh time).</p><p>If this was you, there is nothing to do. If it was not, change your password now at <a href="${safeHtml(forgot)}">Forgot password</a>, then choose «Sign out of all devices» on <a href="${safeHtml(account)}">My account</a>.</p></div><p style="color:#52626b;font-size:13px">خطوة • Khotwa</p></div>`;
 const text=`تسجيل دخول جديد إلى حسابك في خطوة من ${ar}، ${whenAr} بتوقيت الرياض.\nإن لم تكن أنت فغيّر كلمة المرور: ${forgot}\nثم اختر «الخروج من كل الأجهزة» في: ${account}\n\nNew sign-in to your Khotwa account from ${en}, ${whenEn} (Riyadh time).\nIf this was not you, change your password: ${forgot}\nthen choose «Sign out of all devices» on: ${account}`;
 return {to:o.to,subject:'خطوة | تسجيل دخول جديد إلى حسابك • New sign-in',html,text};
}

/**
 * Call once an account is really opened (sign-in page, gateway choice, app). Returns the cookie that keeps this browser's tags, with this
 * account first. Sends the notice when the browser did not know the account, the notices are on, and the account has an e-mail.
 * Never throws.
 */
export async function noteSignIn(env:SignInAlertEnv,secret:string,claim:AlertClaim,request:Request,mailer:ResetMailer=sendAccountMail,now=new Date()):Promise<string|null>{
 try{
  const raw=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(DEVICE_COOKIE+'='))?.slice(DEVICE_COOKIE.length+1)||'';
  const known=readDeviceTags(raw),tag=await deviceTag(secret,claim.uid);
  const seen=known.includes(tag);
  const cookie=deviceCookie([tag,...known.filter(t=>t!==tag)].slice(0,DEVICE_TAGS_MAX));
  const email=claim.e.includes('@')&&!claim.e.startsWith('parent:')?claim.e:'';
  if(!seen&&email&&signInAlertsOn(env)&&env.KHOTWA_FROM_EMAIL){
   let origin='';try{origin=new URL(env.KHOTWA_APP_URL||env.KHOTWA_PUBLIC_ORIGINS?.split(',')[0]||'').origin;}catch{origin='';}
   if(origin.startsWith('https://')){
    try{await mailer(env,newSignInMail({to:email,channel:channelOf(request.headers.get('user-agent')).channel,at:now,origin}));}
    catch(error){console.error('khotwa_signin_alert_failed',{name:error instanceof Error?error.name:'unknown'});}
   }
  }
  return cookie;
 }catch{return null;}
}
