import {getKhotwaAccess, requireChatGPTUser} from '../chatgpt-auth';
import {redirect} from 'next/navigation';
import BusApp from './bus-app';
export const dynamic = 'force-dynamic';
// The school bus staff's one page (operator, driver, escort). The gateway already sends every other role elsewhere; this check is the second layer.
export default async function BusPage() {
  await requireChatGPTUser('/bus');
  const access = await getKhotwaAccess();
  if (!access || access.role !== 'bus_staff') redirect('/');
  return <BusApp/>;
}
