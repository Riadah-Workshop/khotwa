import {escapeHtml} from './html-escape.ts';
import {legalLinks} from './legal-pages.ts';
/**
 * The pages a person sees before they are signed in (sign-in, forgot password, reset password, set a first password), built as plain
 * HTML so they load fast and need nothing from the app. One look for all of them: the shared styles below, the same card, the same
 * password box with a show/hide button, a caps-lock hint, a length bar and a «the two match» line.
 *
 * The pages' Content-Security-Policy allows exactly one script: the one in PASSWORD_SCRIPT, named by its SHA-256 hash. A test checks
 * that the hash still matches the text, so editing the script without the hash is caught.
 */
export const AUTH_CSS=`*{box-sizing:border-box}body{font-family:system-ui,Tahoma,sans-serif;background:#f3f6f8;color:#142c35;min-height:100vh;display:grid;place-items:center;margin:0;padding:16px}main{background:#fff;box-shadow:0 15px 50px #162e3522;border-radius:18px;padding:32px;width:min(420px,100%)}h1{margin:0 0 6px;color:#174f42;font-size:29px}h2{margin:0 0 10px;color:#174f42;font-size:21px}.sub{color:#52626b;margin:0 0 22px;line-height:1.7}p{line-height:1.8}label{display:block;font-weight:600;margin:16px 0 6px}input{width:100%;padding:12px;border:1px solid #b7c5cc;border-radius:8px;font-size:16px;background:#fff;color:inherit}input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #7fbfa8;outline-offset:2px}button{width:100%;border:0;background:#174f42;color:white;border-radius:8px;padding:13px;font-size:16px;margin-top:22px;cursor:pointer}button:hover{background:#103d33}.error{color:#9c2626;font-weight:600}a{color:#174f42;display:inline-block;margin-top:20px}.note{background:#eef6f2;border:1px solid #cfe3d8;border-radius:10px;padding:12px 14px;color:#174f42;line-height:1.8}.pw{position:relative}.pw input{padding-inline-end:84px}.pw .toggle{position:absolute;inset-block:0;inset-inline-end:0;width:auto;margin:0;padding:0 14px;background:transparent;color:#174f42;border:0;border-radius:0 8px 8px 0;font-size:14px;font-weight:600}.pw .toggle:hover{background:#eef6f2}.hint{color:#52626b;font-size:13px;margin:6px 0 0;line-height:1.6}.caps{color:#8a5a00;font-size:13px;margin:6px 0 0}.meter{height:6px;border-radius:4px;background:#e3eaee;margin-top:8px;overflow:hidden}.meter>i{display:block;height:100%;width:0;background:#b8402f;transition:width .2s,background .2s}.links{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.links a{margin-top:18px;font-size:14px}.lang{float:inline-end;margin:0;font-size:14px}.legal{text-align:center;font-size:13px;margin:22px 0 0;color:#52626b}.legal a{margin-top:0}.check{display:flex;gap:10px;align-items:flex-start;font-weight:500;margin:18px 0 0;line-height:1.6}.check input{width:auto;margin:4px 0 0;flex:none}@media(prefers-reduced-motion:reduce){.meter>i{transition:none}}`;

export const PASSWORD_SCRIPT=`(function(){
document.querySelectorAll("[data-pw]").forEach(function(box){
var input=box.querySelector("input"),btn=box.querySelector("[data-toggle]"),caps=box.parentNode.querySelector("[data-caps]");
if(btn)btn.addEventListener("click",function(){var show=input.type==="password";input.type=show?"text":"password";btn.setAttribute("aria-pressed",show?"true":"false");btn.textContent=show?btn.getAttribute("data-hide"):btn.getAttribute("data-show");});
if(caps){input.addEventListener("keyup",function(e){if(e.getModifierState)caps.hidden=!e.getModifierState("CapsLock");});input.addEventListener("blur",function(){caps.hidden=true;});}
});
var fill=document.querySelector("[data-meter]");
if(fill){var pw=document.getElementById(fill.getAttribute("data-for")),label=document.querySelector("[data-meter-label]"),steps=JSON.parse(fill.getAttribute("data-steps"));
pw.addEventListener("input",function(){var n=Array.from(pw.value).length,i=n<12?0:n<14?1:n<16?2:n<20?3:4,bar=fill.firstChild;bar.style.width=(n===0?0:Math.max(8,Math.min(100,n*5)))+"%";bar.style.background=["#b8402f","#c98a1b","#8aa23a","#2f8f5b","#17743f"][i];label.textContent=n===0?label.getAttribute("data-empty"):steps[i];});}
var again=document.getElementById("confirm_password"),first=document.getElementById("password"),same=document.querySelector("[data-same]");
if(again&&first&&same){var check=function(){if(!again.value){same.textContent="";return;}same.textContent=again.value===first.value?same.getAttribute("data-yes"):same.getAttribute("data-no");};again.addEventListener("input",check);first.addEventListener("input",check);}
})();`;
/** SHA-256 of PASSWORD_SCRIPT, as a CSP source. scripts/test-account-security.mjs recomputes it. */
export const PASSWORD_SCRIPT_CSP_HASH="sha256-Imfgh+PraWZCFcu8KwbLRjOPpJnBtKlj0jQv+wGbiIQ=";
const CSP_BASE="default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
export const authHeaders:Record<string,string>={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP_BASE+"; script-src '"+PASSWORD_SCRIPT_CSP_HASH+"'"};

export const escapeAuthHtml=escapeHtml;
const text=(en:boolean,ar:string,eng:string)=>en?eng:ar;

/** A password box: the field, a show/hide button, the caps-lock hint, and (for a new password) the length bar. */
export function passwordField(o:{id:string;name:string;label:string;autocomplete:'current-password'|'new-password';en:boolean;meter?:boolean;confirm?:boolean}):string{
 const en=o.en,steps=en?['Too short','Short','Fair','Good','Strong']:['قصيرة','قصيرة نسبيًا','مقبولة','جيدة','قوية'];
 const attrs=o.autocomplete==='new-password'?` minlength="12" maxlength="128" pattern="[ -~]+" lang="en" title="${text(en,'حروف إنجليزية وأرقام ورموز فقط','English letters, numbers and symbols only')}"`:` maxlength="1024"`;
 return `<label for="${o.id}">${escapeAuthHtml(o.label)}</label><div class="pw" data-pw><input id="${o.id}" name="${o.name}" type="password" autocomplete="${o.autocomplete}" autocapitalize="none" autocorrect="off" spellcheck="false" required${attrs}/><button type="button" class="toggle" data-toggle aria-pressed="false" aria-controls="${o.id}" data-show="${text(en,'إظهار','Show')}" data-hide="${text(en,'إخفاء','Hide')}">${text(en,'إظهار','Show')}</button></div><p class="caps" data-caps hidden>${text(en,'⚠ زر الحروف الكبيرة (Caps Lock) يعمل','⚠ Caps Lock is on')}</p>${o.meter?`<div class="meter" data-meter data-for="${o.id}" data-steps="${escapeAuthHtml(JSON.stringify(steps))}"><i></i></div><p class="hint" data-meter-label aria-live="polite" data-empty="${text(en,'١٢ حرفًا على الأقل. الأفضل عبارة من عدة كلمات.','At least 12 characters. A phrase of several words is best.')}">${text(en,'١٢ حرفًا على الأقل. الأفضل عبارة من عدة كلمات.','At least 12 characters. A phrase of several words is best.')}</p><p class="hint" data-alphabet>${text(en,'بحروف إنجليزية وأرقام ورموز فقط (بدون عربي أو لغات أخرى).','English letters, numbers and symbols only (no Arabic or other languages).')}</p>`:''}`;
}
export const confirmHint=(en:boolean)=>`<p class="hint" data-same aria-live="polite" data-yes="${text(en,'✓ متطابقتان','✓ They match')}" data-no="${text(en,'✗ غير متطابقتين','✗ They do not match')}"></p>`;

export function authPage(o:{title:string;body:string;english?:boolean;status?:number;withScript?:boolean}):Response{
 const en=!!o.english;
 const script=o.withScript?`<script>${PASSWORD_SCRIPT}</script>`:'';
 const html=`<!doctype html><html lang="${en?'en':'ar'}" dir="${en?'ltr':'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex"/><title>${escapeAuthHtml(o.title)}</title><style>${AUTH_CSS}</style></head><body><main>${o.body}</main>${script}</body></html>`;
 return new Response(html,{status:o.status||200,headers:authHeaders});
}

/** «Forgot password»: asks for the e-mail. The same page with the same words follows every submission. */
export function forgotPage(o:{english?:boolean;sent?:boolean;error?:string}):Response{
 const en=!!o.english;
 const body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'نسيت كلمة المرور','Forgot your password')}</h2>${o.sent
  ?`<p class="note" role="status">${text(en,'إن كان هذا البريد مسجلًا لدينا فقد أرسلنا إليه رابط تعيين كلمة مرور جديدة. الرابط صالح 30 دقيقة ويعمل مرة واحدة. تفقد صندوق الوارد والرسائل غير المرغوبة.','If this address is registered with us, we have sent it a link to set a new password. The link works once and lasts 30 minutes. Check your inbox and spam folder.')}</p>`
  :`<p class="sub">${text(en,'اكتب البريد الإلكتروني المسجل لحسابك وسنرسل إليه رابطًا لتعيين كلمة مرور جديدة. (لحسابات وكيل شؤون الطلاب ومدير المدرسة ومسؤول الغياب ومدير فسحتي ومدير النظام، ولولي الأمر الذي أضاف بريده وأكّده من بوابة ولي الأمر. السائق وموظف فسحتي، ومن لم يضف بريدًا من أولياء الأمور، يطلبون كلمة مرور جديدة من المسؤول عنهم.)','Enter the e-mail your account is registered with and we will send you a link to set a new password. (For Student Affairs, school manager, absence officer, cafeteria administrator and system administrator accounts, and for a parent who added and confirmed an e-mail in the parent portal. A driver, a cafeteria employee, or a parent who added no e-mail asks the person who manages their account for a new password.)')}</p>${o.error?`<p class="error" role="alert">${escapeAuthHtml(o.error)}</p>`:''}<form method="POST" action="/forgot-password"><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/><label for="email">${text(en,'البريد الإلكتروني','E-mail')}</label><input id="email" name="email" type="email" maxlength="200" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" required/><button type="submit">${text(en,'إرسال رابط الاستعادة','Send reset link')}</button></form>`}<p><a href="/login${en?'?lang=en':''}">${text(en,'العودة إلى تسجيل الدخول','Back to sign in')}</a></p>${legalLinks(en)}`;
 return authPage({title:text(en,'خطوة | نسيت كلمة المرور','Khotwa | Forgot password'),body,english:en});
}

/** «Reset password»: the page the e-mailed link opens. Showing it changes nothing; only submitting the form spends the link. */
export function resetPage(o:{token?:string;fullName?:string;school?:string;error?:string;done?:boolean;english?:boolean}):Response{
 const en=!!o.english;
 let body:string,status=200,withScript=false;
 if(o.done){
  body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'تم تغيير كلمة المرور','Password changed')}</h2><p class="note" role="status">${text(en,'يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة. أُنهيت جميع الجلسات المفتوحة السابقة.','You can now sign in with your new password. All earlier sessions were ended.')}</p><p><a href="/login${en?'?lang=en':''}">${text(en,'تسجيل الدخول','Sign in')}</a></p>`;
 }else if(!o.token){
  status=400;
  body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'رابط غير صالح','This link cannot be used')}</h2><p class="error" role="alert">${escapeAuthHtml(o.error||text(en,'رابط الاستعادة مستخدم أو منتهي الصلاحية.','The reset link was already used or has expired.'))}</p><p><a href="/forgot-password${en?'?lang=en':''}">${text(en,'اطلب رابطًا جديدًا','Ask for a new link')}</a></p>`;
 }else{
  withScript=true;if(o.error)status=400;
  body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'تعيين كلمة مرور جديدة','Set a new password')}</h2><p class="sub">${text(en,`مرحبًا ${o.fullName||''}${o.school?'، '+o.school:''}. اختر كلمة مرور من 12 حرفًا على الأقل؛ العبارة الطويلة أفضل من الرموز المعقدة.`,`Hello ${o.fullName||''}${o.school?', '+o.school:''}. Choose a password of at least 12 characters; a long phrase beats complicated symbols.`)}</p>${o.error?`<p class="error" role="alert">${escapeAuthHtml(o.error)}</p>`:''}<form method="POST" action="/reset-password"><input type="hidden" name="token" value="${escapeAuthHtml(o.token)}"/><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/>${passwordField({id:'password',name:'password',label:text(en,'كلمة المرور الجديدة','New password'),autocomplete:'new-password',en,meter:true})}${passwordField({id:'confirm_password',name:'confirm_password',label:text(en,'تأكيد كلمة المرور','Confirm password'),autocomplete:'new-password',en})}${confirmHint(en)}<button type="submit">${text(en,'حفظ كلمة المرور','Save password')}</button></form>`;
 }
 return authPage({title:text(en,'خطوة | تعيين كلمة المرور','Khotwa | Set password'),body,english:en,status,withScript});
}

/**
 * «Confirm your e-mail» for a parent: the page the mailed link opens (lib/parent-email.ts). Showing it changes nothing (a mail scanner may open the
 * link); only the button, a POST, spends the link and keeps the address.
 */
export function parentEmailPage(o:{token?:string;email?:string;done?:boolean;error?:string;english?:boolean}):Response{
 const en=!!o.english;
 let body:string,status=200;
 if(o.done){
  body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'تم تأكيد البريد الإلكتروني','E-mail confirmed')}</h2><p class="note" role="status">${text(en,'أصبح هذا البريد وسيلة استعادة كلمة المرور لحساب ولي الأمر. إن نسيت كلمة المرور فاختر «نسيت كلمة المرور» في صفحة الدخول واكتب هذا البريد.','This address can now recover the parent account\'s password. If you forget it, choose “Forgot password” on the sign-in page and enter this address.')}</p><p><a href="/login${en?'?lang=en':''}">${text(en,'الانتقال إلى تسجيل الدخول','Go to sign in')}</a></p>${legalLinks(en)}`;
 }else if(!o.token||!o.email){
  status=400;
  body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'رابط غير صالح','This link cannot be used')}</h2><p class="error" role="alert">${escapeAuthHtml(o.error||text(en,'رابط التأكيد مستخدم أو منتهي الصلاحية. اطلب رابطًا جديدًا من بوابة ولي الأمر.','The confirmation link was already used or has expired. Ask for a new one in the parent portal.'))}</p><p><a href="/login${en?'?lang=en':''}">${text(en,'الانتقال إلى تسجيل الدخول','Go to sign in')}</a></p>${legalLinks(en)}`;
 }else{
  body=`<h1>خطوة • Khotwa</h1><h2>${text(en,'تأكيد البريد الإلكتروني','Confirm your e-mail')}</h2><p class="sub">${text(en,'سيُستخدم هذا البريد وحده لاستعادة كلمة مرور حساب ولي الأمر وللتنبيهات الأمنية، ولا تُرسل إليه إعلانات.','This address will be used only to recover the parent account\'s password and for security notices. No advertising is sent to it.')}</p><p dir="ltr" style="font-weight:700;word-break:break-all">${escapeAuthHtml(o.email)}</p><form method="POST" action="/account/verify-parent-email"><input type="hidden" name="token" value="${escapeAuthHtml(o.token)}"/><input type="hidden" name="ui_lang" value="${en?'en':'ar'}"/><button type="submit">${text(en,'تأكيد هذا البريد','Confirm this address')}</button></form>${legalLinks(en)}`;
 }
 return authPage({title:text(en,'خطوة | تأكيد البريد الإلكتروني','Khotwa | Confirm e-mail'),body,english:en,status});
}
