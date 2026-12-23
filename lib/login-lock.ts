// The sign-in lock (lib/standalone-auth.ts): five wrong passwords in a quarter of an hour for one name or number lock that name or number for a
// quarter of an hour. Anybody who knows a parent's mobile number could keep that parent locked out, so the people who run the accounts can lift it:
//
//   - the system administrator, for any account (school staff, a parent's mobile, cafeteria staff), from the administrator console
//   - the Student Affairs Agent, for the parents and the absence officers of the agent's own school
//
// It is also lifted whenever one of them gives the account a new way in: a new temporary password, a password reset, a new sign-in or activation link.
// Lifting the lock changes nothing else: the password stays, nobody is signed in or out.
import {parentPhone} from './parent-view.ts';
import {normalizeAgentIdentifier} from './fushati/identifiers.ts';

const latinDigits=(v:string)=>v.replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x))).replace(/[۰-۹]/g,x=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x)));

/** The lock's name for what was typed in the sign-in box: one counter per person, however the e-mail or number was written. */
export function loginLockKey(input:string):string{
 const raw=latinDigits(input||'').trim().replace(/\s+/g,' ').slice(0,100);
 const email=raw.toLowerCase(),phone=parentPhone(raw),agent=normalizeAgentIdentifier(raw)||email;
 return 'login:'+(raw.includes('@')?email:(phone||agent));
}

/** The lock names of a school account (Student Affairs, manager, absence officer): its e-mail. A driver or an escort has no e-mail, only the stand-in «bus:<ID or residence number>»: the lock is on the number they type. */
export const staffLockKeys=(email:string)=>[loginLockKey(/^bus:[12]\d{9}$/.test(email)?email.slice(4):email)];
/** The lock names of a parent: the mobile number. */
export const parentLockKeys=(phone:string)=>[loginLockKey(phone)];
/** The lock names of a cafeteria account: its e-mail and the mobile number or national ID it signs in with (stored as «phone:+9665…» or «iqama:…»). */
export function cafeteriaLockKeys(row:{email?:string|null;login_identifier?:string|null}):string[]{
 const keys=new Set<string>();
 if(row.email)keys.add(loginLockKey(row.email));
 const login=row.login_identifier||'';
 if(login.startsWith('phone:'))keys.add(loginLockKey(login.slice('phone:'.length)));
 else if(login.startsWith('iqama:'))keys.add(loginLockKey(login.slice('iqama:'.length)));
 else if(login)keys.add(loginLockKey(login));
 return [...keys];
}

/** Until when (ms since 1970) any of these names is locked, or 0 when none is. */
export async function loginLockedUntil(db:D1Database,keys:string[],now=Date.now()):Promise<number>{
 let until=0;
 for(const key of new Set(keys)){
  const row=await db.prepare('SELECT blocked_until FROM khotwa_login_limits WHERE id=?').bind(key).first<{blocked_until:number}>();
  if(row&&row.blocked_until>now&&row.blocked_until>until)until=row.blocked_until;
 }
 return until;
}

/** Lifts the lock (and forgets the wrong tries) for these names. Answers whether a lock was actually in place. */
export async function liftLoginLock(db:D1Database,keys:string[],now=Date.now()):Promise<boolean>{
 const list=[...new Set(keys.filter(Boolean))];
 if(!list.length)return false;
 const locked=await loginLockedUntil(db,list,now)>0;
 await db.batch(list.map((key)=>db.prepare('DELETE FROM khotwa_login_limits WHERE id=?').bind(key)));
 return locked;
}
