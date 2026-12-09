import {getKhotwaAccess, requireChatGPTUser} from '../chatgpt-auth';
import {redirect} from 'next/navigation';
import AbsenceOfficerScreen from './absence-officer';
export const dynamic = 'force-dynamic';
// The absence officer's one page. The gateway already sends every other role elsewhere; this check is the second layer.
export default async function AbsencePage() {
  await requireChatGPTUser('/absence');
  const access = await getKhotwaAccess();
  if (!access || access.role !== 'absence_officer') redirect('/');
  return <AbsenceOfficerScreen/>;
}
