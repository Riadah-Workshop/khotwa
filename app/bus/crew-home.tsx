'use client';
// What a driver or an escort sees first: the buses he crews, each with its routes, and the button that starts the trip (or opens the one that is already open).
// A driver also has «مستنداتي الرقمية» (app/bus/crew-papers.tsx): the papers of his bus and his own, scanned once. The trip itself is app/bus/trip-panel.tsx. A route runs once a day in each direction; one that was run today shows as done and can still be looked at.
import {useEffect, useState} from 'react';
import {Bus, Check, FileText, Map, Play, RefreshCw, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice, PageHead, TabPanel, Tabs} from '../ui/kx';
import RoutePlan from './route-plan';
import AbsenceList from './absence-list';
import TripPanel from './trip-panel';
import CrewPapers from './crew-papers';
import {busPost, myPapersGet} from './bus-api';
import type {DriverPapersOut} from '../../lib/bus-documents';
import type {Home} from './bus-types';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';

export default function CrewHome({home, language, reload}: {home: Home; language: Language; reload: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  // The open trip is opened for him straight away: a driver who comes back to the page in the middle of a trip should find it.
  const [tripId, setTripId] = useState(() => home.buses.flatMap((bus) => bus.routes).find((route) => route.trip?.status === 'open')?.trip?.id ?? '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'trips' | 'route' | 'papers'>('trips');
  // How many of his papers wait for a scan (never scanned, ended, or asked for again by the office): a notice on «Trips» and a number on the tab. Only a driver has papers.
  const isDriver = home.me.kind === 'driver';
  const [todo, setTodo] = useState(0);
  useEffect(() => {
    if (!isDriver) return undefined;
    let live = true;
    void myPapersGet<DriverPapersOut>().then((answer) => { if (live && answer.ok && answer.json) setTodo(answer.json.todo); });
    return () => { live = false; };
  }, [isDriver]);
  const routes = home.buses.flatMap((bus) => bus.routes.filter((route) => route.active).map((route) => ({route, bus})));
  const [chosen, setChosen] = useState('');
  const shown = routes.find((entry) => entry.route.id === chosen) ?? routes[0];

  async function start(routeId: string) {
    setBusy(routeId); setError('');
    const answer = await busPost<{trip: {id: string}}>({op: 'start', routeId});
    setBusy('');
    if (answer.json?.trip?.id && answer.ok) { setTripId(answer.json.trip.id); reload(); } else setError(answer.network ? t('لا يوجد اتصال. لا يمكن بدء الرحلة بدون إنترنت.', 'No connection. A trip cannot be started without the internet.') : answer.error);
  }

  if (tripId) return <TripPanel tripId={tripId} language={language} canRun onBack={() => { setTripId(''); reload(); }}/>;

  return <>
    <PageHead icon={<Bus size={26}/>} tone="green" title={t('رحلات اليوم', "Today's trips")}
      description={t('اختر المسار وابدأ الرحلة. تُحفظ كل حركة باسمك ووقتها، ويصل ولي الأمر إشعار عند صعود الطالب ونزوله.', 'Choose the route and start the trip. Every row is saved under your name and time, and the parent is notified when the child gets on and off.')}
      actions={<button type="button" className="kx-btn" onClick={reload}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>}/>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    <Tabs idPrefix="crew" label={t('أقسام السائق', 'Driver sections')} rtl={language === 'ar'} value={tab} onChange={(id) => setTab(id as 'trips' | 'route' | 'papers')} items={[
      {id: 'trips', label: t('الرحلات', 'Trips'), icon: <Bus size={18}/>, tone: 'green'},
      {id: 'route', label: t('المسار', 'Route'), icon: <Map size={18}/>, tone: 'blue'},
      ...(isDriver ? [{id: 'papers', label: t('مستنداتي الرقمية', 'My digital papers'), icon: <FileText size={18}/>, tone: 'amber' as const, badge: todo}] : []),
    ]}/>
    {isDriver && <TabPanel idPrefix="crew" id="papers" active={tab === 'papers'}><CrewPapers language={language} changed={setTodo}/></TabPanel>}
    <TabPanel idPrefix="crew" id="route" active={tab === 'route'}>
      {routes.length === 0 && <Empty icon={<Map size={24}/>}>{t('لا مسارات فعّالة لحافلتك بعد.', 'No active routes for your bus yet.')}</Empty>}
      {shown && <Card tone="blue" icon={<Map size={18}/>} title={t('مسار اليوم', 'The route of the day')} description={t('ترتيب الصعود لهذا اليوم بحسب أماكن الصعود التي حدّدها أولياء الأمور، مع استثناء الغائبين بعذر. اتبع الأرقام، وافتح الطريق في خرائط هاتفك.', 'Today\'s order of pick-ups from the places the parents put, leaving out the children with an excuse. Follow the numbers and open the road in your phone\'s maps.')}>
        {routes.length > 1 && <label className="kx-field">{t('المسار', 'Route')}<select className="kx-select" value={shown.route.id} onChange={(event) => setChosen(event.target.value)}>{routes.map((entry) => <option key={entry.route.id} value={entry.route.id}>{entry.bus.name} — {entry.route.name}</option>)}</select></label>}
        {shown.route.planMode === 'auto'
          ? <RoutePlan key={shown.route.id} routeId={shown.route.id} language={language} withLinks version={shown.route.riders.length}/>
          : <ul className="bus-list">{shown.route.stops.map((stop, index) => <li key={stop.id} className="bus-row"><div><span className="bus-name">{index + 1}. {stop.name}</span><span className="bus-sub">{stop.plannedTime || ''} {stop.riders} {t('طلاب', 'children')}</span></div></li>)}</ul>}
      </Card>}
    </TabPanel>
    <TabPanel idPrefix="crew" id="trips" active={tab === 'trips'}>
    {isDriver && todo > 0 && <Notice tone="amber" icon={<FileText size={18}/>} role="status">
      <span>{todo} {t('من مستنداتك تنتظر المسح (الفحص الدوري أو الاستمارة أو الإقامة أو الرخصة).', 'of your papers wait for a scan (inspection, registration, residence permit or licence).')} </span>
      <button type="button" className="kx-btn" onClick={() => setTab('papers')}><FileText size={16}/><span className="kx-btn-text">{t('مستنداتي الرقمية', 'My digital papers')}</span></button>
    </Notice>}
    <AbsenceList absences={home.absences} language={language}/>
    {home.buses.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد حافلة مسندة إليك. اطلب من مشغّل النقل المدرسي إضافتك إلى طاقم حافلة.', 'No bus is assigned to you. Ask the bus operator to add you to a bus crew.')}</Empty>}
    {home.buses.map((bus) => <Card key={bus.id} tone="green" icon={<Bus size={18}/>} title={bus.name} description={[bus.plate, `${bus.capacity} ${t('مقعدًا', 'seats')}`].filter(Boolean).join(' • ')}>
      {!bus.active && <Notice tone="amber" icon={<X size={18}/>}>{t('هذه الحافلة موقوفة.', 'This bus is switched off.')}</Notice>}
      {bus.routes.length === 0 && <p className="bus-meta">{t('لا توجد مسارات لهذه الحافلة بعد. يضيفها مشغّل النقل.', 'This bus has no routes yet. The bus operator adds them.')}</p>}
      <ul className="bus-list">
        {bus.routes.map((route) => <li key={route.id} className="bus-row" data-status={route.trip?.status === 'open' ? 'on_bus' : undefined}>
          <div>
            <span className="bus-name">{route.name}</span>
            <span className="bus-sub">{say(DIRECTION_LABELS[route.direction], language)}{route.plannedStart && ` • ${route.plannedStart}`} • {route.stops.length} {t('محطات', 'stops')} • {route.riders.length} {t('طلاب', 'children')}</span>
          </div>
          <div className="bus-actions">
            {route.trip?.status === 'open' && <><Badge tone="green">{t('مفتوحة', 'Open')}</Badge><button type="button" className="kx-btn is-solid" onClick={() => setTripId(route.trip?.id ?? '')}><Play size={18}/><span className="kx-btn-text">{t('متابعة الرحلة', 'Continue the trip')}</span></button></>}
            {route.trip?.status === 'closed' && <><Badge tone="slate"><Check size={14}/> {t('أُنجزت', 'Done')} {timeText(route.trip.closedAt)}</Badge><button type="button" className="kx-btn" onClick={() => setTripId(route.trip?.id ?? '')}><span className="kx-btn-text">{t('عرض', 'View')}</span></button></>}
            {!route.trip && <button type="button" className="kx-btn is-solid" data-tone="green" disabled={!bus.active || !route.active || busy === route.id} onClick={() => { void start(route.id); }}><Play size={18}/><span className="kx-btn-text">{t('ابدأ الرحلة', 'Start the trip')}</span></button>}
          </div>
        </li>)}
      </ul>
    </Card>)}
    </TabPanel>
  </>;
}
