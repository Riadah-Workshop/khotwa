// A parent's temporary password. The school creates a parent's account (or resets its password) and hands over a temporary password once; the
// parent must choose their own before doing anything else, as cafeteria staff must (lib/fushati/core.ts, mustChange).
//
//   khotwa_parent_identities.must_change_password (drizzle/0046_parent_must_change_password.sql)
//     set to 1   when Student Affairs or the system administrator creates the account with a new temporary password, or resets it (app/api/parents)
//     set to 0   when the parent changes the password (app/api/parent/password)
//
// While it is 1 the gateway (lib/standalone-auth.ts) sends every parent page to PARENT_PASSWORD_PAGE and answers every parent API, except the
// password change itself, with 403 and the code PASSWORD_CHANGE_REQUIRED. Signing out, «who am I» for the app and the legal pages stay open.

/** The page where a parent changes the password (app/parent/password). */
export const PARENT_PASSWORD_PAGE='/parent/password';
/** The parent's password change API (app/api/parent/password). */
export const PARENT_PASSWORD_API='/api/parent/password';
/** The code a parent API answers with while the temporary password has not been changed. The iPhone app opens its password screen on it. */
export const PASSWORD_CHANGE_REQUIRED='password_change_required';
export const PASSWORD_CHANGE_REQUIRED_TEXT='غيّر كلمة المرور المؤقتة أولاً من صفحة «تغيير كلمة المرور».';

/** Must this parent still change the temporary password? A database without the column yet (migration not applied) answers no. */
export async function parentMustChangePassword(db:D1Database,phone:string):Promise<boolean>{
 if(!phone)return false;
 try{
  const row=await db.prepare('SELECT must_change_password FROM khotwa_parent_identities WHERE phone=?').bind(phone).first<{must_change_password:number}>();
  return row?.must_change_password===1;
 }catch{return false;}
}

/** What the gateway does with a parent's request while the temporary password is still in use: let it through, send the page to the password
 * change, or refuse the API call. Only the password page and its API pass; everything else the parent could open waits. */
export function parentPasswordWall(path:string):'pass'|'redirect'|'refuse'{
 if(path===PARENT_PASSWORD_PAGE||path===PARENT_PASSWORD_API)return 'pass';
 return path.startsWith('/api/')?'refuse':'redirect';
}

/** Why a password reset of a parent's account is refused, or null when it may go ahead. A number linked to more than one school shares one
 * password across those schools, so only the system administrator resets it; a school's Student Affairs Agent is told to ask them. */
export function parentResetRefusal(role:string,linkedSchools:number):string|null{
 if(linkedSchools>1&&role!=='main_admin')return 'هذا الرقم مرتبط بأكثر من مدرسة، وكلمة مروره مشتركة بينها، فلا يعيد وكيل مدرسة تعيينها. اطلب ذلك من مدير النظام، أو يغيّرها ولي الأمر من حسابه.';
 return null;
}
