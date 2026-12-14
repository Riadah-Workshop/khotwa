import {getKhotwaAccess,requireChatGPTUser} from '../../chatgpt-auth';
import {redirect} from 'next/navigation';
import ParentPasswordChange from './password-change';
export const dynamic='force-dynamic';
// The parent's password change on its own page. The gateway sends a parent here, and nowhere else, while the temporary password the school gave
// has not been changed (lib/parent-password.ts); any parent can also open it to change the password.
export default async function ParentPasswordPage(){
 await requireChatGPTUser('/parent/password');
 const access=await getKhotwaAccess();
 if(access?.role!=='parent')redirect('/');
 return <ParentPasswordChange/>;
}
