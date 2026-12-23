import {getKhotwaAccess, requireChatGPTUser} from '../chatgpt-auth';
import {redirect} from 'next/navigation';
import BusApp from './bus-app';
export const dynamic = 'force-dynamic';
// The school bus staff's one page (operator, driver, escort) and the system administrator's way into a school's transport. The gateway already sends every other role elsewhere; this check is the second layer.
export default async function BusPage() {
  await requireChatGPTUser('/bus');
  const access = await getKhotwaAccess();
  // The bus staff, and the system administrator inside a school he opened (he runs its transport as the manager; app/api/bus/route.ts).
  const adminInSchool = access?.role === 'main_admin' && access.schoolId !== 'default';
  if (!access || (access.role !== 'bus_staff' && !adminInSchool)) redirect('/');
  return <BusApp/>;
}
