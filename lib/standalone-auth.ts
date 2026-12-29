/**
 * Signed, expiring session gateway. The VPS staging environment previously
 * allowed only one operator; the main admin can now create school deputies
 * and school-scoped parent accounts with independent passwords and revocation.
 * All browser identity headers are stripped before the identity is injected.
 */
import {verifyPassword} from './account-security.ts';
import {adminCredentials} from './admin-credentials.ts';
import {normalizeAgentIdentifier} from './fushati/identifiers.ts';
import {getFushatiInvite,activateFushatiAdmin} from './fushati/invitations.ts';
import {parentPhone} from './parent-view.ts';
import {parentLinkedSchools} from './parent-identities.ts';
import {recordLoginStamp} from './login-stamps.ts';
import {loginLockKey} from './login-lock.ts';
import {PARENT_PASSWORD_PAGE,PASSWORD_CHANGE_REQUIRED,PASSWORD_CHANGE_REQUIRED_TEXT,parentMustChangePassword,parentPasswordWall} from './parent-password.ts';
import {nativeAppClient} from './request-origin.ts';
import {AUTH_CSS,PASSWORD_SCRIPT,authHeaders,confirmHint,forgotPage,parentEmailPage,passwordField,resetPage} from './auth-pages.ts';
import {confirmParentEmail,parentEmailTarget} from './parent-email.ts';
import {completePasswordReset,requestPasswordReset,resetTarget,sourceKey} from './password-reset.ts';
import {PASSWORD_ALPHABET_TEXT,checkPassword,firstPasswordProblem,passwordUsesAllowedCharacters} from './password-policy.ts';
import {verifyAgentEmailChange} from './account-profile.ts';
import {noteSignIn} from './signin-alerts.ts';
import {handleAccountData} from './account-data.ts';
import {activationAccount,activateDeputy,safeHtml} from './deputy-invites.ts';
import {PORTAL_MARKER_COOKIE} from './portal-switch.ts';
import {isAbsenceOfficer} from './absence-officer-account.ts';
import {isBusStaff,linkState} from './bus-account.ts';
import type {SchoolRole} from './school-tenancy';
import {escapeHtml} from './html-escape.ts';
import {isLegalPath,legalLinks,legalResponse} from './legal-pages.ts';
import {showcasePath,showcaseResponse} from './showcase.ts';
import {base64Url as encoded,fromBase64Url as decoded} from './crypto-utils.ts';

type AuthEnv={
 DB?:D1Database;
 KHOTWA_ADMIN_EMAIL?:string;
 KHOTWA_ADMIN_PASSWORD_HASH?:string;
 KHOTWA_ADMIN_EMAIL_RESET?:string;
 KHOTWA_SESSION_SECRET?:string;
 KHOTWA_PUBLIC_ORIGINS?:string;
 KHOTWA_APP_URL?:string;KHOTWA_FROM_EMAIL?:string;RESEND_API_KEY?:string;KHOTWA_SIGNIN_ALERTS?:string;KHOTWA_SMTP_HOST?:string;KHOTWA_SMTP_PORT?:string;KHOTWA_SMTP_USER?:string;KHOTWA_SMTP_PASSWORD?:string;KHOTWA_SMTP_RELAY_URL?:string;KHOTWA_SMTP_RELAY_TOKEN?:string;
};
type AuthResult={request?:Request;response?:Response;school?:{schoolId:string;role:SchoolRole;identity:string}};
// rm: «تذكرني على هذا الجهاز» was ticked (or the sign-in came from the app). The session then lasts REMEMBER_SECONDS instead of twelve hours.
// The system administrator's session never does: the console stays at twelve hours whatever was ticked.
export type SessionClaims={e:string;uid:string;role:SchoolRole;sid:string;ver:number;phone?:string;rm?:1;exp:number};
const COOKIE_NAME='__Host-khotwa_session';
const SESSION_SECONDS=12*60*60;
export const REMEMBER_SECONDS=30*24*60*60;
/** How long a session for this claim lasts: thirty days when the person asked to stay signed in, otherwise (and always for the administrator) twelve hours. */
const sessionSeconds=(claim:{role:string;rm?:1})=>claim.rm===1&&claim.role!=='main_admin'?REMEMBER_SECONDS:SESSION_SECONDS;
const AUTH_AUDIT_REVISION='khotwa-shared-parents-20261122-v2';
const encoder=new TextEncoder();
const htmlHeaders=authHeaders;
async function hmacKey(secret:string){return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
async function signToken(secret:string,claim:Omit<SessionClaims,'exp'>):Promise<string>{
 const payload=encoded(encoder.encode(JSON.stringify({...claim,exp:Math.floor(Date.now()/1000)+sessionSeconds(claim)})));
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',await hmacKey(secret),encoder.encode(payload)));
 return payload+'.'+encoded(signature);
}
/** The payload bytes of a signed token, or null when the token is malformed or its signature is not ours. */
async function signedBytes(secret:string,token:string):Promise<Uint8Array|null>{
 const p=token.split('.');if(p.length!==2||token.length>4096)return null;
 const sig=decoded(p[1]),bytes=decoded(p[0]);if(!sig||sig.length!==32||!bytes)return null;
 if(!await crypto.subtle.verify('HMAC',await hmacKey(secret),sig,encoder.encode(p[0])))return null;
 return bytes;
}
async function readToken(secret:string,token:string):Promise<SessionClaims|null>{
 const bytes=await signedBytes(secret,token);if(!bytes)return null;
 try{
  const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as SessionClaims;
  if(!v||!['main_admin','deputy','manager','absence_officer','bus_staff','parent','fushati_admin','fushati_agent'].includes(v.role)||typeof v.e!=='string'||typeof v.uid!=='string'||typeof v.sid!=='string'||!Number.isInteger(v.ver)||!Number.isSafeInteger(v.exp)||(v.rm!==undefined&&(v.rm!==1||v.role==='main_admin'))||v.exp<=Math.floor(Date.now()/1000)||v.exp>Math.floor(Date.now()/1000)+sessionSeconds(v))return null;
  if(v.sid!=='default'&&!/^[a-f0-9]{12}$/.test(v.sid))return null;
  return v;
 }catch{return null;}
}

function redirectTarget(value:string|null):string{
 if(!value||!value.startsWith('/')||value.startsWith('//'))return '/';
 try{const u=new URL(value,'https://local.invalid');return u.origin==='https://local.invalid'&&!['/login','/admin-login','/activate','/forgot-password','/reset-password','/parent-login','/manager-login','/fushati-admin-login','/fushati-agent-login','/logout','/callback','/gateway'].includes(u.pathname)?u.pathname+u.search+u.hash:'/';}catch{return '/';}
}
const css=AUTH_CSS;
// ONE sign-in page for everybody. It asks for a username (e-mail) or mobile number and a password, and nothing else: no role names, no
// links to other sign-in pages. Which account it is (administrator, Student Affairs, school manager, parent, cafeteria administrator or
// agent) is decided from the details typed, in findPortals(). The old sign-in addresses (/admin-login and the others) show this same page.
function loginPage(returnTo:string,error=false,english=false,expired=false):Response {
 const en=english;
 const t=(ar:string,eng:string)=>en?eng:ar;
 const langToggle=`<a href="/login?lang=${en?'ar':'en'}${returnTo!=='/'?'&amp;return_to='+encodeURIComponent(returnTo):''}" style="float:${en?'right':'left'};margin:0">${en?'العربية':'English'}</a>`;
 const form=`<label for="identifier">${t('اسم المستخدم أو رقم الجوال','Username or mobile number')}</label><input id="identifier" name="identifier" type="text" maxlength="100" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" required/>`;
 const content=`<!doctype html><html lang="${en?'en':'ar'}" dir="${en?'ltr':'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${en?'Khotwa | Sign in':'خطوة | تسجيل الدخول'}</title><style>${css}</style></head><body><main>${langToggle}<h1 style="margin-bottom:22px">خطوة • Khotwa</h1>${error?`<p class="error">${en?'Incorrect credentials or account not activated.':'بيانات الدخول غير صحيحة أو الحساب غير مفعل.'}</p>`:expired?`<p class="note" role="status">${t('انتهت جلستك. سجّل الدخول من جديد لمتابعة عملك.','Your session has ended. Sign in again to continue.')}</p>`:''}<form method="POST" action="/login"><input type="hidden" name="return_to" value="${escapeHtml(returnTo)}"/><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/>${form}${passwordField({id:'password',name:'password',label:t('كلمة المرور','Password'),autocomplete:'current-password',en})}<label class="check" for="remember"><input id="remember" name="remember" type="checkbox" value="1"/><span>${t('تذكرني على هذا الجهاز (30 يومًا). لا تختره على جهاز مشترك.','Keep me signed in on this device (30 days). Not on a shared device.')}</span></label><button type="submit">${t('تسجيل الدخول','Sign in')}</button></form><p><a href="/forgot-password${en?'?lang=en':''}">${t('نسيت كلمة المرور؟','Forgot your password?')}</a></p>${legalLinks(en)}</main><script>${PASSWORD_SCRIPT}</script></body></html>`;
 return new Response(content,{status:error?401:200,headers:htmlHeaders});
}
// The page behind the sign-in: shown only when the details typed open more than one account. Nothing is opened until one is chosen.
type PortalChoice={index:number;label:string;detail:string};
const ROLE_LABEL:Record<string,[string,string]>={main_admin:['مدير النظام','System administrator'],deputy:['وكيل شؤون الطلاب','Student Affairs'],manager:['مدير المدرسة','School manager'],absence_officer:['مسؤول الغياب','Absence officer'],bus_staff:['طاقم النقل المدرسي','School transport staff'],parent:['ولي الأمر','Parent'],fushati_admin:['مدير فسحتي','Cafeteria administrator'],fushati_agent:['موظف المقصف','Cafeteria agent']};
function gatewayPage(choices:PortalChoice[],returnTo:string,english=false,error=false):Response{
 const en=english;
 const t=(ar:string,eng:string)=>en?eng:ar;
 const query=`lang=${en?'ar':'en'}${returnTo!=='/'?'&amp;return_to='+encodeURIComponent(returnTo):''}`;
 const buttons=choices.map(c=>`<button type="submit" name="pick" value="${c.index}" class="portal"><b>${escapeHtml(c.label)}</b>${c.detail?`<small><bdi>${escapeHtml(c.detail)}</bdi></small>`:''}</button>`).join('');
 const content=`<!doctype html><html lang="${en?'en':'ar'}" dir="${en?'ltr':'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${en?'Khotwa | Choose a page':'خطوة | اختيار الصفحة'}</title><style>${css}.portal{display:block;text-align:start;background:#fff;color:#142c35;border:1px solid #b7c5cc;margin-top:12px;padding:14px}.portal:hover,.portal:focus-visible{border-color:#174f42;background:#eef6f3}.portal small{display:block;color:#52626b;margin-top:4px}</style></head><body><main><a href="/gateway?${query}" style="float:${en?'right':'left'};margin:0">${en?'العربية':'English'}</a><h1 style="margin-bottom:6px">خطوة • Khotwa</h1><p class="sub">${t('اختر الصفحة التي تريد فتحها','Choose the page to open')}</p>${error?`<p class="error">${t('تعذر فتح هذه الصفحة. اختر صفحة أخرى أو سجّل الدخول من جديد.','That page could not be opened. Choose another or sign in again.')}</p>`:''}<form method="POST" action="/gateway"><input type="hidden" name="return_to" value="${escapeHtml(returnTo)}"/><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/>${buttons}</form><a href="/logout">${t('تسجيل الخروج','Sign out')}</a></main></body></html>`;
 return new Response(content,{status:error?400:200,headers:htmlHeaders});
}
// What the activation page calls the account, by role: the absence officer is not «the agent» (lib/deputy-invites.ts, activationAccount).
const ACTIVATION_ROLE={deputy:{title:'تفعيل الوكيل',signIn:'تسجيل دخول وكيل شؤون الطلاب',login:'/login'},manager:{title:'تفعيل مدير المدرسة',signIn:'تسجيل دخول مدير المدرسة',login:'/manager-login'},absence_officer:{title:'تفعيل مسؤول الغياب',signIn:'تسجيل دخول مسؤول الغياب',login:'/login'},bus_staff:{title:'تفعيل حساب النقل المدرسي',signIn:'تسجيل دخول النقل المدرسي',login:'/login'}} as const;
type ActivationRole=keyof typeof ACTIVATION_ROLE;
function activationPage(token:string,fullName:string,school:string,error='',success=false,role:ActivationRole='deputy'):Response{
 const label=ACTIVATION_ROLE[role]||ACTIVATION_ROLE.deputy;
 const form=`<form method="POST" action="/activate"><input type="hidden" name="token" value="${escapeHtml(token)}"/>${passwordField({id:'password',name:'password',label:'كلمة المرور الجديدة',autocomplete:'new-password',en:false,meter:true})}${passwordField({id:'confirm_password',name:'confirm_password',label:'تأكيد كلمة المرور',autocomplete:'new-password',en:false})}${confirmHint(false)}<button>تفعيل الحساب</button></form>`;
 const intro=`<p>مرحباً ${escapeHtml(fullName)}، مدرسة ${escapeHtml(school)}.</p><p>أنشئ كلمة مرور لحسابك لا تقل عن 12 حرفاً؛ العبارة الطويلة أفضل من الرموز المعقدة. الرابط صالح لمرة واحدة فقط.</p>`;
 const message=success?`<p>تم تفعيل حسابك وتعيين كلمة المرور بنجاح.</p><a href="${label.login}">${label.signIn}</a>`:error&&!token?`<p class="error" role="alert">${escapeHtml(error)}</p><a href="/login">العودة لتسجيل الدخول</a>`:`${intro}${error?`<p class="error" role="alert">${escapeHtml(error)}</p>`:''}${form}`;
 const html=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>خطوة | تفعيل الحساب</title><style>${css}</style></head><body><main><h1>خطوة • ${label.title}</h1>${message}</main><script>${PASSWORD_SCRIPT}</script></body></html>`;
 return new Response(html,{status:error?400:200,headers:htmlHeaders});
}
function loginOriginRejection(request:Request,configuredOrigins:string|undefined):string|null{
 const fetchSite=request.headers.get('sec-fetch-site');if(fetchSite==='cross-site')return 'cross-site-fetch';
 const original=request.headers.get('origin');const fallback=!original&&(fetchSite==='same-origin'||fetchSite==='same-site')?request.headers.get('referer'):null;
 if(!original&&!fallback)return 'missing-origin';
 // Some browsers send the opaque Origin value `null` after an HTTPS
 // canonical-host redirect or privacy handling. Allow that *only* when the
 // browser itself identifies a same-origin top-level form navigation.
 // Fetch Metadata headers are controlled by the browser, not page scripts.
 // Retain the existing strict checks for all other requests.
 if(original==='null'){
  return fetchSite==='same-origin'&&request.headers.get('sec-fetch-mode')==='navigate'&&request.headers.get('sec-fetch-dest')==='document'
   ?null:'invalid-origin';
 }
 try{
  const origin=new URL(original||fallback!);
  if(origin.protocol!=='https:'||(original&&(origin.pathname!=='/'||origin.search||origin.hash)))return 'invalid-origin';
  const configured=(configuredOrigins||'').split(',').map(v=>v.trim()).filter(Boolean);
  if(configured.length)return configured.some(value=>{try{const allowed=new URL(value);return allowed.protocol==='https:'&&allowed.pathname==='/'&&!allowed.search&&!allowed.hash&&allowed.origin===origin.origin;}catch{return false;}})?null:'origin-not-allowlisted';
  return origin.host===(request.headers.get('host')||new URL(request.url).host)?null:'origin-host-mismatch';
 }catch{return 'invalid-origin';}
}
export function sessionCookie(token:string,seconds=SESSION_SECONDS):string{return `${COOKIE_NAME}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;}
function redirect(url:string,cookie?:string|string[]):Response{const headers=new Headers({Location:url,'Cache-Control':'no-store'});for(const c of cookie===undefined?[]:([] as string[]).concat(cookie))headers.append('Set-Cookie',c);return new Response(null,{status:303,headers});}
export async function adminSwitchCookie(secret:string,email:string,schoolId:string,version=1):Promise<string>{
 if(schoolId!=='default'&&!/^[a-f0-9]{12}$/.test(schoolId))throw new Error('Invalid school identifier');
 return sessionCookie(await signToken(secret,{e:email.toLowerCase(),uid:'khotwa-admin',role:'main_admin',sid:schoolId,ver:version}));
}
/**
 * The session of a transport company's person after he switched school (docs/SCHOOL-BUS.md «The transport company»): the account of that school, with the version of his OWN account
 * (a link has none), for as long as the session he switched from had (thirty days when it was a remembered one). The caller has already checked that the person may open that school.
 */
export async function busSwitchCookie(secret:string,claim:{e:string;uid:string;sid:string;ver:number},remember:boolean):Promise<string>{
 if(!/^[a-f0-9]{12}$/.test(claim.sid))throw new Error('Invalid school identifier');
 const body:Omit<SessionClaims,'exp'>={e:claim.e,uid:claim.uid,role:'bus_staff',sid:claim.sid,ver:claim.ver,...(remember?{rm:1 as const}:{})};
 return sessionCookie(await signToken(secret,body),sessionSeconds(body));
}
/** Was this request's session a remembered one («تذكرني»)? Read from the cookie the gateway has just verified, never trusted on its own. */
export function sessionRemembered(request:Request):boolean{
 const token=cookieValue(request,COOKIE_NAME);const part=token.split('.')[0];
 if(!part)return false;
 try{const bytes=decoded(part);return !!bytes&&(JSON.parse(new TextDecoder().decode(bytes)) as {rm?:number}).rm===1;}catch{return false;}
}
// Persistent per-login identifier throttling (minimizes online guessing).
async function isBlocked(db:D1Database|undefined,id:string):Promise<boolean>{
 if(!db)return false;const record=await db.prepare('SELECT blocked_until FROM khotwa_login_limits WHERE id=?').bind(id).first<{blocked_until:number}>();return !!record&&record.blocked_until>Date.now();
}
async function recordFailure(db:D1Database|undefined,id:string):Promise<void>{
 if(!db)return;const now=Date.now();
 await db.prepare('INSERT INTO khotwa_login_limits(id,attempts,blocked_until,updated_at) VALUES(?,1,0,?) ON CONFLICT(id) DO UPDATE SET attempts=CASE WHEN updated_at<? THEN 1 ELSE attempts+1 END,blocked_until=CASE WHEN updated_at>=? AND attempts>=4 THEN ? ELSE 0 END,updated_at=?').bind(id,now,now-15*60_000,now-15*60_000,now+15*60_000,now).run();
}
async function clearFailures(db:D1Database|undefined,id:string){if(db)await db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind(id).run();}
// ---- The pages one set of sign-in details can open (the gateway) ----
type PortalClaim=Omit<SessionClaims,'exp'>;
type AccountRow={id:string;school_id:string;email:string;password_hash:string;session_version:number;activated_at:string|null;is_manager:number};
type CafeteriaRow={id:string;email:string;full_name:string;role:string;active:number;session_version:number;activated_at:string|null;password_hash:string};
type ParentRow={phone:string;password_hash:string;session_version:number};
type SessionAccountRow={email:string;full_name:string;school_id:string;active:number;session_version:number;activated_at:string|null;school_active:number;school_name:string;is_manager:number};
type AdminInfo={email:string;passwordHash:string;version:number};
const ROLE_LIST=['main_admin','deputy','manager','absence_officer','bus_staff','parent','fushati_admin','fushati_agent'];
const MAX_PORTALS=6;
const PORTALS_COOKIE='__Host-khotwa_portals';
const portalsCookie=(token:string)=>`${PORTALS_COOKIE}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
const markerCookie=()=>`${PORTAL_MARKER_COOKIE}=1; Path=/; Max-Age=${SESSION_SECONDS}; Secure; SameSite=Lax`;
const clearPortalCookies=()=>[`${PORTALS_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,`${PORTAL_MARKER_COOKIE}=; Path=/; Max-Age=0; Secure; SameSite=Lax`];
const clearSessionCookie=()=>`${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
const cookieValue=(request:Request,name:string)=>(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||'';
const latinDigits=(v:string)=>v.replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[۰-۹]/g,x=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x)));
function cleanClaim(value:unknown):PortalClaim|null{
 if(!value||typeof value!=='object')return null;
 const v=value as Partial<Record<keyof PortalClaim,unknown>>;
 if(typeof v.role!=='string'||!ROLE_LIST.includes(v.role)||typeof v.e!=='string'||typeof v.uid!=='string'||typeof v.sid!=='string'||typeof v.ver!=='number'||!Number.isInteger(v.ver))return null;
 if(v.sid!=='default'&&!/^[a-f0-9]{12}$/.test(v.sid))return null;
 if(v.phone!==undefined&&typeof v.phone!=='string')return null;
 return {e:v.e,uid:v.uid,role:v.role as PortalClaim['role'],sid:v.sid,ver:v.ver,...(v.phone?{phone:v.phone}:{}),...(v.rm===1&&v.role!=='main_admin'?{rm:1 as const}:{})};
}
// The signed list of accounts that the details typed at sign-in opened. It opens nothing by itself: /gateway checks every entry against
// the database again (password change, switched off, school switched off) before it starts a session, and a session token is never
// accepted in its place (different shape, different cookie).
async function signPortals(secret:string,list:PortalClaim[]):Promise<string>{
 const payload=encoded(encoder.encode(JSON.stringify({t:'portals',list,exp:Math.floor(Date.now()/1000)+SESSION_SECONDS})));
 const signature=new Uint8Array(await crypto.subtle.sign('HMAC',await hmacKey(secret),encoder.encode(payload)));
 return payload+'.'+encoded(signature);
}
async function readPortals(secret:string,token:string):Promise<PortalClaim[]>{
 const bytes=await signedBytes(secret,token);if(!bytes)return [];
 try{
  const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),now=Math.floor(Date.now()/1000);
  if(!v||v.t!=='portals'||!Array.isArray(v.list)||v.list.length>MAX_PORTALS||!Number.isSafeInteger(v.exp)||v.exp<=now||v.exp>now+SESSION_SECONDS)return [];
  const out:PortalClaim[]=[];
  for(const item of v.list){const c=cleanClaim(item);if(c&&!out.some(o=>o.role===c.role&&o.uid===c.uid))out.push(c);}
  return out;
 }catch{return [];}
}
/** The page an account opens first. */
function homeFor(c:PortalClaim):string{return c.role==='main_admin'&&c.sid==='default'?'/admin':c.role==='manager'?'/manager':c.role==='absence_officer'?'/absence':c.role==='bus_staff'?'/bus':c.role==='parent'?'/parent':c.role==='fushati_admin'?'/fushati/admin':c.role==='fushati_agent'?'/fushati/agent':'/';}
/** Where to go after signing in: the page asked for when this account may open it, otherwise its own first page. */
function landing(c:PortalClaim,target:string):string{
 const home=homeFor(c);if(target==='/'||target===home)return home;
 const path=target.split(/[?#]/)[0];
 // Every account's own pages: «تنزيل بياناتي» for all, «حسابي» for the school's staff.
 if(c.role!=='main_admin'&&path==='/account/data')return target;
 if(path==='/account'&&(c.role==='deputy'||c.role==='manager'||c.role==='absence_officer'||c.role==='bus_staff'))return target;
 const own=c.role==='main_admin'?(path==='/admin'||path.startsWith('/admin/')):c.role==='deputy'?!(path==='/admin'||path.startsWith('/admin/')||path.startsWith('/manager')||path.startsWith('/parent')||path.startsWith('/absence')||path.startsWith('/fushati')):path===home;
 return own?target:home;
}
// ---- The native app's sign-in (docs/IOS-APP.md) ----
// The same checks as the sign-in page and the gateway, answered as JSON so the app never has to read a web page. Nothing here opens an account the
// page would not: it calls the same findPortals, the same throttle, the same signed cookies. A browser page on another site cannot call it: the
// app names itself in a header a page cannot add to a cross-site request without a preflight this server never answers.
/** «ios/1.0.0» or «android/1.0.0» from the X-Khotwa-App header; anything else is not the app. */
function appClient(request:Request):string|null{return nativeAppClient(request);}
function appJson(body:unknown,status=200,cookies:string[]=[],extra:Record<string,string>={}):Response{
 const headers=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra});
 for(const c of cookies)headers.append('Set-Cookie',c);
 return new Response(JSON.stringify(body),{status,headers});
}
/** What the app is told about the signed-in account. */
function appAccount(c:PortalClaim,name:string|null,school:string|null,mustChangePassword=false){
 return {role:c.role,name:name||'',school:school||'',phoneTail:c.role==='parent'&&c.phone?c.phone.slice(-3):'',...(mustChangePassword?{mustChangePassword:true}:{})};
}
/** A parent still on the temporary password the school gave (lib/parent-password.ts): the app then opens its password screen first. */
async function mustChangeOf(env:AuthEnv,c:PortalClaim):Promise<boolean>{return c.role==='parent'&&!!env.DB&&await parentMustChangePassword(env.DB,c.phone||'');}
const APP_ROLE_LABEL:Record<string,[string,string]>={deputy:['وكيل شؤون الطلاب','Student Affairs Agent'],manager:['مدير المدرسة','School manager'],absence_officer:['مسؤول الغياب','Absence officer'],bus_staff:['طاقم النقل المدرسي','School transport staff'],parent:['ولي أمر','Parent'],fushati_admin:['مدير فسحتي','Fushati manager'],fushati_agent:['موظف فسحتي','Fushati staff'],main_admin:['مدير النظام','System administrator']};
type LoginWho={raw:string;email:string;phone:string;agent:string;key:string};
/** What was typed in the one box, read every way it could be meant: an e-mail, a parent's mobile, a cafeteria agent's mobile or national ID. */
function loginIdentity(input:string):LoginWho{
 const raw=latinDigits(input).trim().replace(/\s+/g,' ').slice(0,100);
 const email=raw.toLowerCase(),phone=parentPhone(raw),agent=normalizeAgentIdentifier(raw)||email;
 // One failure counter for the person, whichever sign-in address was used and however the number was written (lib/login-lock.ts, which also lifts it).
 return {raw,email,phone,agent,key:loginLockKey(raw)};
}
/** Every account whose username and password match what was typed. Usually none or one; two or more means the gateway page asks which to open. */
async function findPortals(env:AuthEnv,admin:AdminInfo,who:LoginWho,password:string):Promise<PortalClaim[]>{
 const found:PortalClaim[]=[];let checked=0,lookups=0,failures=0;
 const check=async(record:string|null|undefined)=>{if(!record)return false;checked++;return verifyPassword(password,record);};
 // Each kind of account is looked up on its own: a table that is not there yet (a migration not applied) or a failed read must not stop the
 // other kinds from signing in. Only when EVERY lookup fails is it an outage, and the sign-in then answers "unavailable", not "wrong password".
 const attempt=async(look:()=>Promise<void>)=>{lookups++;try{await look();}catch{failures++;}};
 const db=env.DB;
 if(who.email&&who.email===admin.email&&await check(admin.passwordHash))found.push({e:admin.email,uid:'khotwa-admin',role:'main_admin',sid:'default',ver:admin.version});
 if(db&&who.raw.includes('@')){
  await attempt(async()=>{
   const row=await db.prepare("SELECT a.id,a.school_id,a.email,a.password_hash,a.session_version,a.activated_at,EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=a.id) AS is_manager FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.email=? AND a.active=1 AND s.active=1 AND a.role='deputy'").bind(who.email).first<AccountRow>();
   if(row?.activated_at&&await check(row.password_hash)){
    await db.prepare('UPDATE khotwa_accounts SET first_login_at=COALESCE(first_login_at,?) WHERE id=?').bind(new Date().toISOString(),row.id).run();
    // A manager is a manager first; otherwise the account is an absence officer when it has a row in that table, else a Student Affairs Agent.
    // If that cannot be read the sign-in is refused (thrown), never opened as the wrong role.
    found.push({e:row.email,uid:row.id,role:row.is_manager?'manager':await isAbsenceOfficer(db,row.id)?'absence_officer':await isBusStaff(db,row.id)?'bus_staff':'deputy',sid:row.school_id,ver:row.session_version});
   }
  });
  await attempt(async()=>{
   const fa=await db.prepare('SELECT * FROM fushati_users WHERE email=?').bind(who.email).first<CafeteriaRow>();
   if(fa?.active===1&&fa.role==='fushati_admin'&&fa.activated_at&&await check(fa.password_hash))found.push({e:fa.email,uid:fa.id,role:'fushati_admin',sid:'default',ver:fa.session_version});
  });
 }
 // A driver or an escort of the school bus signs in with the national ID or residence number the school gave (khotwa_bus_accounts.login_identifier,
 // lib/bus-staff.ts). The account is an ordinary school account whose e-mail is a stand-in («bus:<number>»), so the claim below is the same as an
 // e-mail sign-in's and verifyClaim needs no special case; no sign-in e-mail goes to it (it is not an address).
 if(db&&who.agent.startsWith('iqama:'))await attempt(async()=>{
  const row=await db.prepare("SELECT a.id,a.school_id,a.email,a.password_hash,a.session_version,a.activated_at FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id=b.account_id JOIN khotwa_schools s ON s.id=a.school_id WHERE b.login_identifier=? AND b.kind IN ('driver','escort') AND a.school_id=b.school_id AND a.active=1 AND s.active=1 AND a.role='deputy'").bind(who.agent).first<AccountRow>();
  if(row?.activated_at&&await check(row.password_hash)){
   await db.prepare('UPDATE khotwa_accounts SET first_login_at=COALESCE(first_login_at,?) WHERE id=?').bind(new Date().toISOString(),row.id).run();
   found.push({e:row.email,uid:row.id,role:'bus_staff',sid:row.school_id,ver:row.session_version});
  }
 });
 if(db&&who.agent)await attempt(async()=>{
  const ag=await db.prepare("SELECT * FROM fushati_users WHERE login_identifier=? OR (login_identifier='' AND email=?)").bind(who.agent,who.agent).first<CafeteriaRow>();
  if(ag?.active===1&&ag.role==='fushati_agent'&&await check(ag.password_hash))found.push({e:ag.email,uid:ag.id,role:'fushati_agent',sid:'default',ver:ag.session_version});
 });
 if(db&&who.phone)await attempt(async()=>{
  const row=await db.prepare('SELECT phone,password_hash,session_version FROM khotwa_parent_identities WHERE phone=?').bind(who.phone).first<ParentRow>();
  if(row&&await check(row.password_hash)&&(await parentLinkedSchools(db,who.phone)).length)found.push({e:'parent:'+who.phone,uid:'parent:'+who.phone,role:'parent',sid:'default',ver:row.session_version,phone:who.phone});
 });
 if(!found.length&&lookups>0&&failures===lookups)throw new Error('every account lookup failed');
 // No account with that name still costs one password check, so the time taken does not tell which names exist.
 if(!checked)await verifyPassword(password,admin.passwordHash);
 return found;
}
/** Is this signed claim still good? Same rules the session cookie has always had, now also used for the entries of the gateway list. */
async function verifyClaim(env:AuthEnv,claim:PortalClaim,admin:{email:string;version:number}):Promise<{ok:boolean;name:string|null;school:string|null}>{
 const bad={ok:false,name:null,school:null};
 try{
  if(claim.role==='main_admin'){
   if(claim.e!==admin.email||claim.uid!=='khotwa-admin'||claim.ver!==admin.version)return bad;
   if(claim.sid!=='default'){const r=await env.DB?.prepare('SELECT active FROM khotwa_schools WHERE id=?').bind(claim.sid).first<{active:number}>();if(!r?.active)return bad;}
   return {ok:true,name:null,school:null};
  }
  if(claim.role==='deputy'||claim.role==='manager'||claim.role==='absence_officer'||claim.role==='bus_staff'){
   const r=await env.DB?.prepare('SELECT a.email,a.full_name,a.school_id,a.active,a.session_version,a.activated_at,s.active AS school_active,s.name AS school_name,EXISTS(SELECT 1 FROM khotwa_manager_accounts m WHERE m.account_id=a.id) AS is_manager FROM khotwa_accounts a JOIN khotwa_schools s ON s.id=a.school_id WHERE a.id=?').bind(claim.uid).first<SessionAccountRow>();
   // A transport company's person has, in each other school he works in, a link without a password or version of its own (lib/bus-companies.ts): such a session is good only while the person's own account is on,
   // and carries the version of that account, so a new password or «sign out everywhere» ends it in every school at once. Any other account is checked against its own version, as always.
   const link=claim.role==='bus_staff'&&r?await linkState(env.DB!,claim.uid):null;
   if(!r||!r.active||!r.activated_at||!r.school_active||r.email!==claim.e||r.school_id!==claim.sid||(link?!link.ok||link.version!==claim.ver:r.session_version!==claim.ver)||Boolean(r.is_manager)!==(claim.role==='manager'))return bad;
   // The three kinds of school account share one table; which one this is must still be what the signed claim says.
   if(!r.is_manager&&(await isAbsenceOfficer(env.DB!,claim.uid))!==(claim.role==='absence_officer'))return bad;
   if(!r.is_manager&&(await isBusStaff(env.DB!,claim.uid))!==(claim.role==='bus_staff'))return bad;
   return {ok:true,name:r.full_name,school:r.school_name};
  }
  if(claim.role==='fushati_admin'||claim.role==='fushati_agent'){
   const row=await env.DB?.prepare('SELECT email,full_name,role,active,session_version,activated_at FROM fushati_users WHERE id=?').bind(claim.uid).first<CafeteriaRow>();
   if(!row||row.active!==1||row.role!==claim.role||row.email!==claim.e||claim.sid!=='default'||row.session_version!==claim.ver||(claim.role==='fushati_admin'&&!row.activated_at))return bad;
   return {ok:true,name:row.full_name,school:null};
  }
  if(claim.role==='parent'){
   const r=await env.DB?.prepare('SELECT phone,session_version FROM khotwa_parent_identities WHERE phone=?').bind(claim.phone).first<ParentRow>();
   if(!r||claim.uid!=='parent:'+claim.phone||claim.e!=='parent:'+claim.phone||claim.sid!=='default'||r.phone!==claim.phone||r.session_version!==claim.ver||!(await parentLinkedSchools(env.DB!,claim.phone!)).length)return bad;
   return {ok:true,name:null,school:null};
  }
 }catch{return bad;}
 return bad;
}
/** The cookies that open an account: the session (twelve hours, or thirty days when the person asked to stay signed in), then this browser's
 * device tags, which also send the «new sign-in» notice when the browser did not know the account (lib/signin-alerts.ts). */
async function openSession(env:AuthEnv,secret:string,request:Request,claim:PortalClaim):Promise<string[]>{
 const session=sessionCookie(await signToken(secret,claim),sessionSeconds(claim));
 const device=await noteSignIn(env,secret,claim,request);
 return device?[session,device]:[session];
}

export async function handleKhotwaAuthentication(request:Request,env:AuthEnv):Promise<AuthResult>{
 const headers=new Headers(request.headers);
 for(const key of [...headers.keys()])if(key.startsWith('oai-authenticated-user-'))headers.delete(key);
 const url=new URL(request.url),path=url.pathname;
 if(path==='/healthz')return {response:Response.json({service:'khotwa',status:'up',auth_revision:AUTH_AUDIT_REVISION},{headers:{'Cache-Control':'no-store'}})};
 // Public webhook access is safe only because the route verifies the Resend Svix signature.
 if(path==='/api/webhooks/resend')return {request:new Request(request,{headers})};
 // A reader fixed in a school bus sends boardings with its own key, no account: the route checks the key, the bus it belongs to and the rate (app/api/bus-device, docs/SCHOOL-BUS.md).
 if(path==='/api/bus-device'&&request.method==='POST')return {request:new Request(request,{headers})};
 // The payment provider's call that an invoice was paid: the route checks our own signature in the address and then asks the provider itself (app/api/webhooks/moyasar).
 if(path==='/api/webhooks/moyasar'&&request.method==='POST')return {request:new Request(request,{headers})};
 // The privacy policy and the terms of use: public pages for everybody, signed in or not, and for the app stores (lib/legal-pages.ts).
 if(isLegalPath(path))return {response:legalResponse(request,path)};
 // The presentation and the simulations: public pages with made-up data, for everybody (lib/showcase.ts, docs/SHOWCASE.md).
 const showcase=showcasePath(path);
 if(showcase)return {response:await showcaseResponse(request,showcase)};
 // The app asks which version is current before anybody signs in; the answer holds nothing private (app/api/app/version).
 if(path==='/api/app/version'&&request.method==='GET')return {request:new Request(request,{headers})};
 // A school's visitor portal: whoever scans the QR code reaches the form and sends a request without an account. The route checks the school's
 // secret link, the browser origin and rate limits, and returns nothing about the school's records (app/api/visit, docs/VISITOR-PORTAL.md).
 if(path==='/visit'&&request.method==='GET'||path==='/api/visit'&&(request.method==='GET'||request.method==='POST'))return {request:new Request(request,{headers})};
 if(path==='/account/verify-email'){
  if(request.method!=='GET')return {response:new Response('Method Not Allowed',{status:405})};
  if(!env.DB)return {response:new Response('Service unavailable',{status:503})};
  try{
   const result=await verifyAgentEmailChange(env.DB,url.searchParams.get('token')||'',env);
   const content=`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><title>خطوة | تغيير البريد</title><style>${css}</style></head><body><main><h1>خطوة</h1><p>${result.ok?'تم تحديث البريد الإلكتروني بنجاح. سجل الدخول مجددًا بالبريد الجديد.':escapeHtml(result.error)}</p><a href="/login">تسجيل الدخول</a></main></body></html>`;
   return {response:new Response(content,{status:result.ok?200:400,headers:htmlHeaders})};
  }catch{return {response:new Response('Email confirmation unavailable',{status:503,headers:{'Cache-Control':'no-store'}})};}
 }
 // A parent's e-mail: the page the mailed link opens. Opening it changes nothing; the button's POST spends the single-use link and keeps the address
 // (lib/parent-email.ts, docs/ACCOUNT-SECURITY.md).
 if(path==='/account/verify-parent-email'){
  if(!env.DB)return {response:new Response('Service unavailable',{status:503})};
  if(request.method==='GET'){
   const token=url.searchParams.get('token')||'',english=url.searchParams.get('lang')==='en',target=await parentEmailTarget(env.DB,token);
   return {response:parentEmailPage(target?{token,email:target.email,english}:{english})};
  }
  if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, POST'}})};
  if(loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS))return {response:new Response('Forbidden',{status:403})};
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>2000)return {response:new Response('Bad Request',{status:400})};
  const raw=await request.text();if(raw.length>2000)return {response:new Response('Bad Request',{status:400})};
  const form=new URLSearchParams(raw),english=form.get('ui_lang')==='en';
  try{
   const result=await confirmParentEmail(env.DB,env,form.get('token')||'');
   if(result.ok)return {response:parentEmailPage({done:true,email:result.email,english})};
   return {response:parentEmailPage({english,error:result.reason==='taken'?(english?'This address cannot be used for a parent account.':'لا يمكن استخدام هذا البريد لحساب ولي أمر.'):undefined})};
  }catch{return {response:new Response('E-mail confirmation unavailable',{status:503,headers:{'Cache-Control':'no-store'}})};}
 }
 // Forgot password: the person types an e-mail, a link is mailed when that e-mail belongs to an active account, and the page says the same
 // thing either way (lib/password-reset.ts, docs/ACCOUNT-SECURITY.md).
 if(path==='/forgot-password'){
  if(request.method==='GET')return {response:forgotPage({english:url.searchParams.get('lang')==='en'})};
  if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, POST'}})};
  if(!env.DB)return {response:new Response('Service unavailable',{status:503})};
  if(loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS))return {response:new Response('Forbidden',{status:403})};
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>2000)return {response:new Response('Bad Request',{status:400})};
  const raw=await request.text();if(raw.length>2000)return {response:new Response('Bad Request',{status:400})};
  const form=new URLSearchParams(raw);
  try{await requestPasswordReset(env.DB,env,form.get('email')||'',await sourceKey(request));}catch{console.error('khotwa_password_reset_failed',{code:'UNEXPECTED'});}
  return {response:forgotPage({english:form.get('ui_lang')==='en',sent:true})};
 }
 // Reset password: the page the mailed link opens. Opening it changes nothing; the form's POST spends the single-use link.
 if(path==='/reset-password'){
  if(!env.DB)return {response:new Response('Service unavailable',{status:503})};
  if(request.method==='GET'){
   const token=url.searchParams.get('token')||'',english=url.searchParams.get('lang')==='en',account=await resetTarget(env.DB,env,token,Date.now(),english?'en':'ar');
   return {response:account?resetPage({token,fullName:account.full_name,school:account.school_name,english}):resetPage({english})};
  }
  if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, POST'}})};
  if(loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS))return {response:new Response('Forbidden',{status:403})};
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>8000)return {response:new Response('Bad Request',{status:400})};
  const raw=await request.text();if(raw.length>8000)return {response:new Response('Bad Request',{status:400})};
  const form=new URLSearchParams(raw),token=form.get('token')||'',english=form.get('ui_lang')==='en';
  try{
   const result=await completePasswordReset(env.DB,env,token,form.get('password')||'',form.get('confirm_password')||'',undefined,undefined,english?'en':'ar');
   if(result.ok)return {response:resetPage({done:true,english})};
   if(result.reason==='policy'){const account=await resetTarget(env.DB,env,token,Date.now(),english?'en':'ar');return {response:account?resetPage({token,fullName:account.full_name,school:account.school_name,error:result.message,english}):resetPage({english})};}
   return {response:resetPage({error:result.message,english})};
  }catch{return {response:new Response('Reset service unavailable',{status:503})};}
 }
 if(path==='/fushati/activate'){
  if(!env.DB)return {response:new Response('Database unavailable',{status:503})};
  const token=url.searchParams.get('token')||'';
  if(request.method==='GET'){
   const invite=await getFushatiInvite(env.DB,token);
   const content=invite?`<h1>فسحتي | Fushati</h1><p>مرحباً ${escapeHtml(invite.full_name)} — أنشئ كلمة مرور مدير فسحتي.</p><form method="POST" action="/fushati/activate"><input type="hidden" name="token" value="${escapeHtml(token)}"/><label>كلمة المرور الجديدة (12 حرفاً على الأقل)</label><input type="password" name="password" minlength="12" maxlength="128" required autocomplete="new-password"/><label>تأكيد كلمة المرور</label><input type="password" name="confirm_password" minlength="12" maxlength="128" required autocomplete="new-password"/><button>تفعيل الحساب</button></form>`:'<h1>فسحتي</h1><p class="error">رابط التفعيل غير صالح أو منتهي الصلاحية.</p>';
   return {response:new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body><main>${content}</main></body></html>`,{status:invite?200:400,headers:htmlHeaders})};
  }
  if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405})};
  if(loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS))return {response:new Response('Forbidden',{status:403})};
  const raw=await request.text();if(raw.length>8000)return {response:new Response('Bad Request',{status:400})};
  const form=new URLSearchParams(raw),password=form.get('password')||'';
  if(password!==form.get('confirm_password')||password.length<12||password.length>128)return {response:new Response('Password confirmation mismatch (minimum 12 characters)',{status:400})};
  if(!passwordUsesAllowedCharacters(password))return {response:new Response(PASSWORD_ALPHABET_TEXT.en,{status:400})};
  try{return {response:await activateFushatiAdmin(env.DB,form.get('token')||'',password)?redirect('/fushati-admin-login'):new Response('Activation link expired or already used',{status:400})};}
  catch{return {response:new Response('Activation service unavailable',{status:503})};}
 }
 if(path==='/activate'){
  if(!env.DB)return {response:activationPage('','','','بوابة التفعيل غير متاحة')};
  if(request.method==='GET'){
   const token=url.searchParams.get('token')||'';
   const account=await activationAccount(env.DB,token);
   return {response:account?activationPage(token,account.full_name,account.school_name,'',false,account.role):activationPage('','','','رابط التفعيل غير صحيح أو منتهي الصلاحية')};
  }
  if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405})};
  if(loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS))return {response:new Response('Forbidden',{status:403})};
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>8000)return {response:new Response('Bad Request',{status:400})};
  const raw=await request.text();if(raw.length>8000)return {response:new Response('Bad Request',{status:400})};
  const form=new URLSearchParams(raw),token=form.get('token')||'',password=form.get('password')||'',confirm=form.get('confirm_password')||'';
  try{
   const account=await activationAccount(env.DB,token);
   if(password!==confirm)return {response:account?activationPage(token,account.full_name,account.school_name,'كلمتا المرور غير متطابقتين',false,account.role):activationPage('','','','رابط التفعيل مستخدم أو منتهي الصلاحية')};
   const check=checkPassword(password,{email:account?.email,name:account?.full_name});
   if(!check.ok)return {response:account?activationPage(token,account.full_name,account.school_name,firstPasswordProblem(check),false,account.role):activationPage('','','','رابط التفعيل مستخدم أو منتهي الصلاحية')};
   return {response:await activateDeputy(env.DB,token,password)?activationPage('','','','',true,account?.role):activationPage('','','','رابط التفعيل مستخدم أو منتهي الصلاحية')};}
  catch{return {response:activationPage('','','','تعذر التفعيل. يرجى التواصل مع مدير النظام')};}
 }
// Every sign-in address shows the same page and works the same way: the details typed decide which account opens.
 const login=['/login','/signin-with-chatgpt','/parent-login','/admin-login','/manager-login','/fushati-admin-login','/fushati-agent-login'].includes(path);
 if(login){if(request.method==='GET')return {response:loginPage(redirectTarget(url.searchParams.get('return_to')),false,url.searchParams.get('lang')==='en',url.searchParams.get('reason')==='expired')};if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, POST'}})};}
 const admin=await adminCredentials(env),email=admin.email,secret=env.KHOTWA_SESSION_SECRET||'',record=admin.passwordHash;
 if(!email||secret.length<32||!record)return {response:new Response('Khotwa admin credentials not configured. See VPS-COOLIFY.md.',{status:503,headers:{'Cache-Control':'no-store'}})};
 const adminInfo:AdminInfo={email,passwordHash:record,version:admin.version};
 if(login){
  const rejection=loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS);
  if(rejection)return {response:new Response('Forbidden',{status:403,headers:{'Cache-Control':'no-store','X-Khotwa-Auth-Revision':AUTH_AUDIT_REVISION,'X-Khotwa-Auth-Reject':rejection}})};
  const ct=request.headers.get('content-type')||'';
  if(!ct.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>8000)return {response:new Response('Bad Request',{status:400})};
  const raw=await request.text();if(raw.length>8000)return {response:new Response('Bad Request',{status:400})};
  const p=new URLSearchParams(raw),password=p.get('password')||'',target=redirectTarget(p.get('return_to')),loginEnglish=p.get('ui_lang')==='en';
  // «تذكرني على هذا الجهاز»: the session lasts thirty days instead of twelve hours (never for the system administrator).
  const remember=p.get('remember')==='1';
  // The page sends "identifier"; "email" and "phone" are what the old separate pages sent and are still understood.
  const who=loginIdentity(p.get('identifier')||p.get('email')||p.get('phone')||'');
  const failed=()=>({response:loginPage(target,true,loginEnglish)});
  try{
   if(!who.raw||await isBlocked(env.DB,who.key))return failed();
   const found=(await findPortals(env,adminInfo,who,password)).map(c=>remember&&c.role!=='main_admin'?{...c,rm:1 as const}:c);
   if(!found.length){await recordFailure(env.DB,who.key);return failed();}
   await clearFailures(env.DB,who.key);
   const staleCookies=cookieValue(request,PORTALS_COOKIE)!==''||cookieValue(request,PORTAL_MARKER_COOKIE)!=='';
   if(found.length>1){
    // The same details open several accounts: nothing is opened yet, the gateway page asks which one.
    const ask=new URLSearchParams();if(loginEnglish)ask.set('lang','en');if(target!=='/')ask.set('return_to',target);
    return {response:redirect('/gateway'+(ask.toString()?'?'+ask.toString():''),[clearSessionCookie(),portalsCookie(await signPortals(secret,found)),markerCookie()])};
   }
   const claim=found[0];
   // A time stamp of the sign-in (no position, no address). It never blocks the sign-in.
   if(env.DB)await recordLoginStamp(env.DB,claim,request.headers.get('user-agent'));
   return {response:redirect(landing(claim,target),[...await openSession(env,secret,request,claim),...(staleCookies?clearPortalCookies():[])])};
  }catch{return {response:new Response('Login service unavailable',{status:503,headers:{'Cache-Control':'no-store'}})};}
 }
 // The native app signs in here (docs/IOS-APP.md). JSON in, JSON out; the cookies are the same ones the page sets.
 if(path==='/api/app/session'||path==='/api/app/session/choose'){
  if(request.method!=='POST')return {response:appJson({code:'method'},405,[],{Allow:'POST'})};
  if(!appClient(request)||request.headers.get('sec-fetch-site')==='cross-site')return {response:appJson({code:'forbidden'},403)};
  if(!(request.headers.get('content-type')||'').startsWith('application/json')||Number(request.headers.get('content-length')||0)>4000)return {response:appJson({code:'bad_request'},400)};
  const raw=await request.text();if(raw.length>4000)return {response:appJson({code:'bad_request'},400)};
  let body:Record<string,unknown>;
  try{const v=JSON.parse(raw);if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('shape');body=v as Record<string,unknown>;}catch{return {response:appJson({code:'bad_request'},400)};}
  const choice=(list:{index:number;claim:PortalClaim;name:string|null;school:string|null}[])=>list.map(x=>({index:x.index,role:x.claim.role,label:APP_ROLE_LABEL[x.claim.role][0],labelEn:APP_ROLE_LABEL[x.claim.role][1],school:x.school||'',name:x.name||'',phoneTail:x.claim.role==='parent'&&x.claim.phone?x.claim.phone.slice(-3):''}));
  try{
   if(path==='/api/app/session'){
    const who=loginIdentity(typeof body.identifier==='string'?body.identifier:''),password=typeof body.password==='string'?body.password:'';
    // The app stays signed in (thirty days), as phone apps do, unless it sends remember:false. The app itself keeps no password unless
    // the person chose Face ID (docs/IOS-APP.md). The system administrator is the exception on both counts: his session is the twelve
    // hours of the website's (never the thirty days of «remember me», however the app asks) and the app never keeps his details.
    const remember=body.remember!==false;
    const invalid=()=>({response:appJson({code:'invalid_credentials'},401)});
    if(!who.raw||password.length>1024||await isBlocked(env.DB,who.key))return invalid();
    const found=(await findPortals(env,adminInfo,who,password)).map(c=>remember&&c.role!=='main_admin'?{...c,rm:1 as const}:c);
    if(!found.length){await recordFailure(env.DB,who.key);return invalid();}
    await clearFailures(env.DB,who.key);
    // The system administrator may sign in to the app (his own console screens): his claim has no «remember» (see the map above), so the
    // session is twelve hours, and his password is as throttled as anybody's.
    const usable=found;
    const checked:{index:number;claim:PortalClaim;name:string|null;school:string|null}[]=[];
    for(const [index,claim] of usable.entries()){const v=await verifyClaim(env,claim,{email,version:admin.version});if(v.ok)checked.push({index,claim,name:v.name,school:v.school});}
    if(!checked.length)return invalid();
    if(usable.length>1)return {response:appJson({status:'choose',accounts:choice(checked)},200,[clearSessionCookie(),portalsCookie(await signPortals(secret,usable)),markerCookie()])};
    const only=checked[0];
    if(env.DB)await recordLoginStamp(env.DB,only.claim,request.headers.get('user-agent'));
    return {response:appJson({status:'ready',account:appAccount(only.claim,only.name,only.school,await mustChangeOf(env,only.claim))},200,[...await openSession(env,secret,request,only.claim),...clearPortalCookies()])};
   }
   const list=await readPortals(secret,cookieValue(request,PORTALS_COOKIE));
   const ok:{index:number;claim:PortalClaim;name:string|null;school:string|null}[]=[];
   for(const [index,claim] of list.entries()){const v=await verifyClaim(env,claim,{email,version:admin.version});if(v.ok)ok.push({index,claim,name:v.name,school:v.school});}
   if(!ok.length)return {response:appJson({code:'expired'},401,clearPortalCookies())};
   const chosen=typeof body.index==='number'?ok.find(x=>x.index===body.index):undefined;
   if(!chosen)return {response:appJson({code:'bad_request',accounts:choice(ok)},400)};
   if(env.DB)await recordLoginStamp(env.DB,chosen.claim,request.headers.get('user-agent'));
   const cookies=[...await openSession(env,secret,request,chosen.claim),...(ok.length>1?[portalsCookie(await signPortals(secret,ok.map(x=>x.claim))),markerCookie()]:clearPortalCookies())];
   return {response:appJson({status:'ready',account:appAccount(chosen.claim,chosen.name,chosen.school,await mustChangeOf(env,chosen.claim))},200,cookies)};
  }catch{return {response:appJson({code:'unavailable'},503)};}
 }
 // The gateway page: behind the sign-in, it lists the accounts the details opened and starts the one that is chosen. It is also the
 // "Switch page" link inside the app. Nothing here trusts the browser: the list is signed, and each entry is checked again.
 if(path==='/gateway'){
  const english=url.searchParams.get('lang')==='en';
  const list=await readPortals(secret,cookieValue(request,PORTALS_COOKIE));
  const checked=async()=>{const out:{index:number;claim:PortalClaim;name:string|null;school:string|null}[]=[];for(const [index,claim] of list.entries()){const v=await verifyClaim(env,claim,{email,version:admin.version});if(v.ok)out.push({index,claim,name:v.name,school:v.school});}return out;};
  const choices=(ok:Awaited<ReturnType<typeof checked>>,en:boolean)=>ok.map(x=>({index:x.index,label:ROLE_LABEL[x.claim.role][en?1:0],detail:[x.school,x.name,x.claim.role==='parent'&&x.claim.phone?'•••'+x.claim.phone.slice(-3):''].filter(Boolean).join(' • ')}));
  if(request.method==='GET'){
   const ok=await checked(),back=redirectTarget(url.searchParams.get('return_to'));
   if(!ok.length)return {response:redirect('/login',clearPortalCookies())};
   return {response:gatewayPage(choices(ok,english),back,english)};
  }
  if(request.method!=='POST')return {response:new Response('Method Not Allowed',{status:405,headers:{Allow:'GET, POST'}})};
  if(loginOriginRejection(request,env.KHOTWA_PUBLIC_ORIGINS))return {response:new Response('Forbidden',{status:403,headers:{'Cache-Control':'no-store'}})};
  if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')||Number(request.headers.get('content-length')||0)>8000)return {response:new Response('Bad Request',{status:400})};
  const raw=await request.text();if(raw.length>8000)return {response:new Response('Bad Request',{status:400})};
  const p=new URLSearchParams(raw),back=redirectTarget(p.get('return_to')),en=p.get('ui_lang')==='en';
  const ok=await checked();
  if(!ok.length)return {response:redirect('/login',clearPortalCookies())};
  const chosen=ok.find(x=>String(x.index)===p.get('pick'));
  if(!chosen)return {response:gatewayPage(choices(ok,en),back,en,true)};
  if(env.DB)await recordLoginStamp(env.DB,chosen.claim,request.headers.get('user-agent'));
  // Entries that stopped being valid (password changed, switched off) are dropped from the list; with nothing left to choose, the list goes too.
  const cookies=[...await openSession(env,secret,request,chosen.claim),...(ok.length>1?[portalsCookie(await signPortals(secret,ok.map(x=>x.claim))),markerCookie()]:clearPortalCookies())];
  return {response:redirect(landing(chosen.claim,back),cookies)};
 }
 if(path==='/logout'||path==='/signout-with-chatgpt')return {response:redirect(['/admin-login','/parent-login','/manager-login','/fushati-admin-login','/fushati-agent-login'].includes(url.searchParams.get('next')||'')?url.searchParams.get('next')!:'/login',[sessionCookie('')+'; Max-Age=0',...clearPortalCookies()])};
 if(path.startsWith('/_next/')||path.startsWith('/assets/')||/\.(?:js|css|png|jpg|jpeg|svg|ico|webp|woff2?|ttf|webmanifest)$/.test(path))return {request:new Request(request,{headers})};
 const cookie=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE_NAME+'='))?.slice(COOKIE_NAME.length+1)||'';
 let claim=cookie?await readToken(secret,cookie):null;
 let verifiedName:string|null=null,verifiedSchool:string|null=null;
 if(claim){const v=await verifyClaim(env,claim,{email,version:admin.version});if(v.ok){verifiedName=v.name;verifiedSchool=v.school;}else claim=null;}
 if(!claim){
  if(path.startsWith('/api/'))return {response:Response.json({error:'Authentication required'},{status:401,headers:{'Cache-Control':'no-store'}})};
  // A session cookie that no longer opens anything (it ran out, the password changed, the person signed out everywhere): the sign-in page
  // says so, instead of looking as if nothing happened. The stale cookie is removed.
  if(cookie)return {response:redirect('/login?return_to='+encodeURIComponent(redirectTarget(path+url.search))+'&reason=expired',clearSessionCookie())};
  return {response:redirect('/login?return_to='+encodeURIComponent(redirectTarget(path+url.search)))};
 }
 const signedIn=claim;
 const identified=()=>{
  headers.set('oai-authenticated-user-id',signedIn.uid);
  headers.set('oai-authenticated-user-email',signedIn.e);
  headers.set('oai-authenticated-user-role',signedIn.role);
  headers.set('oai-authenticated-user-school-id',signedIn.sid);
  if(signedIn.phone)headers.set('oai-authenticated-user-parent-phone',signedIn.phone);
  if(verifiedName||signedIn.role==='parent'){headers.set('oai-authenticated-user-full-name',encodeURIComponent(verifiedName||'ولي الأمر'));headers.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');}
  return {request:new Request(request,{headers}),school:{schoolId:signedIn.sid,role:signedIn.role,identity:signedIn.uid}};
 };
 // «تنزيل بياناتي» (lib/account-data.ts): every role's own account data, answered here, before the role walls below. There is no
 // self-service deletion: the records are kept for audit; the school administration creates and switches off accounts.
 if(path==='/account/data')return {response:await handleAccountData(request,env,claim)};
 // «حسابي»: the school's staff (Student Affairs agent, school manager, absence officer) manage their own account here. It is placed before
 // the walls because it is the person's own account, not school records: the read-only manager may still change their own password.
 if(path==='/account'||path.startsWith('/api/account/')){
  if(claim.role==='deputy'||claim.role==='manager'||claim.role==='absence_officer'||claim.role==='bus_staff')return identified();
  const home=claim.role==='main_admin'?'/admin':homeFor(claim);
  return {response:path.startsWith('/api/')?Response.json({error:'School staff accounts only'},{status:403,headers:{'Cache-Control':'no-store'}}):redirect(home)};
 }
 // Problem reports come from every signed-in role, the read-only manager included, and carry no school data.
 if(path==='/api/app/report'&&request.method==='POST')return identified();
 // Who is signed in, for the app: the same answer for every role, read from the session the gateway just verified.
 if(path==='/api/app/me'&&request.method==='GET')return {response:appJson({status:'ready',account:appAccount(signedIn,verifiedName,verifiedSchool,await mustChangeOf(env,signedIn))})};
 // A parent still on the temporary password the school gave reaches only the password change until a new one is chosen (lib/parent-password.ts).
 if(claim.role==='parent'&&await mustChangeOf(env,claim)){
  const wall=parentPasswordWall(path);
  if(wall==='redirect')return {response:redirect(PARENT_PASSWORD_PAGE)};
  if(wall==='refuse')return {response:Response.json({error:PASSWORD_CHANGE_REQUIRED_TEXT,code:PASSWORD_CHANGE_REQUIRED},{status:403,headers:{'Cache-Control':'no-store'}})};
 }
 // The absence officer reaches one page and its own API and nothing else: no inbox, no Student Affairs screens, no other API. The page and the
 // API decide what the officer may do (today's class lists, three statuses, until 10:00); this is the wall around them (docs/ABSENCE-OFFICER.md).
 if(claim.role==='absence_officer'){
  if(path==='/')return {response:redirect('/absence')};
  if(!(path==='/absence'||path==='/api/absence-officer'))return {response:path.startsWith('/api/')?Response.json({error:'Absence officer role'},{status:403,headers:{'Cache-Control':'no-store'}}):redirect('/absence')};
  return identified();
 }
 // School bus staff (operator, driver, escort) reach their one page and its own API and nothing else; the page and the API decide what each kind may
 // do (docs/SCHOOL-BUS.md). A bus account never sees student records, the inbox or the Student Affairs screens.
 if(claim.role==='bus_staff'){
  if(path==='/')return {response:redirect('/bus')};
  if(!(path==='/bus'||path==='/api/bus'||path.startsWith('/api/bus/')))return {response:path.startsWith('/api/')?Response.json({error:'School transport staff role'},{status:403,headers:{'Cache-Control':'no-store'}}):redirect('/bus')};
  return identified();
 }
 // Notifications: every signed-in role has an inbox, the read-only manager and the parent included. The route itself decides who may send.
 if(path==='/api/inbox')return identified();
 if(claim.role==='main_admin'&&claim.sid==='default'&&path==='/')return {response:redirect('/admin')};
 if(claim.role==='fushati_admin'||claim.role==='fushati_agent'){
  const home=claim.role==='fushati_admin'?'/fushati/admin':'/fushati/agent';
  if(path==='/')return {response:redirect(home)};
  if(!(path===home||path.startsWith('/api/fushati/'))&&path!=='/api/fushati')return {response:path.startsWith('/api/')?Response.json({error:'فسحتي فقط'},{status:403}):redirect(home)};
 }
 if(path.startsWith('/fushati/')&&!(claim.role==='main_admin'||claim.role==='fushati_admin'||(claim.role==='fushati_agent'&&path==='/fushati/agent')))
  return {response:redirect(claim.role==='parent'?'/parent':claim.role==='manager'?'/manager':'/')};
 if((path==='/api/fushati'||path.startsWith('/api/fushati/'))&&!['main_admin','fushati_admin','fushati_agent','parent','manager'].includes(claim.role))
  return {response:Response.json({error:'فسحتي غير متاحة لهذا الدور'},{status:403})};
 if(claim.role==='manager'){
  if(path==='/')return {response:redirect('/manager')};
  if(!(path==='/manager'||path.startsWith('/api/manager/')||path==='/api/fushati'))return {response:path.startsWith('/api/')?Response.json({error:'Read-only school manager role'},{status:403}):redirect('/manager')};
  if(request.method!=='GET'&&request.method!=='HEAD')return {response:Response.json({error:'Read-only school manager role'},{status:403})};
 }
 if(claim.role!=='main_admin'&&path==='/api/trip-cleanup')return {response:Response.json({error:'Admin only'},{status:403})};
 // The absence officer's page is the officer's alone (the officer is walled in above; everybody else is sent back to their own home).
 if(path==='/absence')return {response:redirect('/')};
 if(path==='/api/absence-officer')return {response:Response.json({error:'Absence officer only'},{status:403,headers:{'Cache-Control':'no-store'}})};
 // The bus page and its API are the bus staff's alone (walled in above). The school's own side (/api/bus-staff, /api/bus-school) and the parent's
 // (/api/parent/bus) are decided by their routes and by the parent wall below.
 // The one exception is the system administrator inside a school he opened: he runs that school's transport as its manager (the operator's page, the
 // operator's powers, his own name in the log), reached from the «النقل المدرسي» tab of the admin console. Not in the legacy MAIN section.
 const adminInSchool=claim.role==='main_admin'&&claim.sid!=='default';
 if(path==='/bus'&&!adminInSchool)return {response:redirect('/')};
 if((path==='/api/bus'||path.startsWith('/api/bus/'))&&!adminInSchool)return {response:Response.json({error:'School transport staff only'},{status:403,headers:{'Cache-Control':'no-store'}})};
 if(claim.role!=='manager'&&(path==='/manager'||path.startsWith('/api/manager/'))&&claim.role!=='main_admin')return {response:path.startsWith('/api/')?Response.json({error:'غير مسموح'},{status:403}):redirect('/')};
 if(claim.role==='parent'){
  if(path==='/' )return {response:redirect('/parent')};
  if(!(path==='/parent'||path===PARENT_PASSWORD_PAGE||path.startsWith('/api/parent/')||path==='/api/fushati'||path.startsWith('/api/fushati/')))return {response:path.startsWith('/api/')?Response.json({error:'غير مسموح'},{status:403}):redirect('/parent')};
 }else{
  if(path==='/parent'||path===PARENT_PASSWORD_PAGE)return {response:redirect('/')};
  if(path.startsWith('/api/parent/'))return {response:Response.json({error:'غير مسموح'},{status:403})};
  if(claim.role!=='main_admin'&&(path==='/admin'||path==='/api/admin'||path.startsWith('/api/admin/')))return {response:path.startsWith('/api/')?Response.json({error:'صلاحية مدير النظام فقط'},{status:403}):redirect('/')};
  // External visitor/message services are currently a shared legacy integration.
  // They must never expose the legacy service's school-wide data to a new school.
  if(claim.sid!=='default'&&(/^\/api\/(?:visitors|messages|desk-close)(?:\/|$)/.test(path)))return {response:Response.json({error:'تتطلب هذه الخدمة الخارجية ربطاً خاصاً بالمدرسة'},{status:403})};
 }
 return identified();
}
