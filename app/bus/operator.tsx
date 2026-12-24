'use client';
// The page of the transport's office, the owner (صاحب النقل المدرسي) and the operations manager (مدير العمليات): today's trips and the alerts, then the setting-up (buses, routes and children, papers, cards, team, company). The operator watches and sets up;
// the driver and the escort run the trips (app/bus/crew-home.tsx), so here a trip can be looked at and corrected but not started, scanned or closed.
import {useCallback, useState} from 'react';
import {Banknote, Bus, Check, FileText, Map, MapPin, QrCode, RefreshCw, Users, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice, PageHead, TabPanel, Tabs} from '../ui/kx';
import AbsenceList from './absence-list';
import AlertList from './alert-list';
import TrackingPanel from './tracking-panel';
import BusesTab from './operator-buses';
import CardsTab from './operator-cards';
import CompanyTab from './operator-company';
import PapersTab from './operator-papers';
import RoutesTab from './operator-routes';
import TeamTab from './operator-team';
import PrintSheet from './print-sheet';
import type {PrintItem} from './print-sheet';
import TripPanel from './trip-panel';
import {busPost} from './bus-api';
import type {Act, OperatorProps} from './operator-types';
import type {Home} from './bus-types';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';

type Tab = 'today' | 'live' | 'buses' | 'routes' | 'papers' | 'cards' | 'team' | 'company';

export default function OperatorScreen({home, language, reload}: {home: Home; language: Language; reload: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [tab, setTab] = useState<Tab>('today');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [print, setPrint] = useState<{kind: 'cards' | 'stickers'; items: PrintItem[]} | null>(null);
  const [viewing, setViewing] = useState('');

  const act: Act = useCallback(async <T,>(body: Record<string, unknown>, done?: string) => {
    setBusy(true); setError(''); setNotice('');
    const answer = await busPost<T>(body);
    setBusy(false);
    if (!answer.ok) setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'There is no internet connection.') : answer.error);
    else { if (done) setNotice(done); reload(); }
    return answer;
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, language]);

  const showPrint = useCallback((kind: 'cards' | 'stickers', items: PrintItem[]) => setPrint({kind, items}), []);
  const props: OperatorProps = {home, language, act, busy, showPrint};
  const alertCount = home.alerts.length;

  if (viewing) return <TripPanel tripId={viewing} language={language} canRun={false} onBack={() => { setViewing(''); reload(); }}/>;

  return <>
    <PageHead icon={<Bus size={26}/>} tone="green" title={t('النقل المدرسي', 'School bus')}
      description={t('تابع رحلات اليوم والتنبيهات، وجهّز الحافلات والمسارات والبطاقات والفريق. السائق والمرافق هما من يشغّلان الرحلة بهاتفيهما.', 'Follow today\'s trips and the alerts, and set up the buses, routes, cards and team. The driver and the escort run the trip with their phones.')}
      actions={<button type="button" className="kx-btn" onClick={reload}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>}/>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
    {print && <>
      <PrintSheet items={print.items} kind={print.kind} school={home.school} language={language}/>
      <div className="kx-btn-row no-print"><button type="button" className="kx-btn" onClick={() => setPrint(null)}><X size={18}/><span className="kx-btn-text">{t('إغلاق المعاينة', 'Close the preview')}</span></button></div>
    </>}

    <Tabs idPrefix="bus" label={t('أقسام النقل المدرسي', 'School bus sections')} rtl={language === 'ar'} value={tab} onChange={(id) => setTab(id as Tab)} items={[
      {id: 'today', label: t('اليوم', 'Today'), icon: <Bus size={18}/>, tone: 'green', badge: alertCount},
      {id: 'live', label: t('التتبع والقيادة', 'Tracking and driving'), icon: <MapPin size={18}/>, tone: 'blue'},
      {id: 'buses', label: t('الحافلات', 'Buses'), icon: <Bus size={18}/>, tone: 'blue'},
      {id: 'routes', label: t('المسارات والطلاب', 'Routes and children'), icon: <Map size={18}/>, tone: 'blue'},
      {id: 'papers', label: t('المستندات', 'Papers'), icon: <FileText size={18}/>, tone: 'amber', badge: (home.papers?.expired ?? 0) + (home.papers?.soon ?? 0)},
      {id: 'cards', label: t('البطاقات', 'Cards'), icon: <QrCode size={18}/>, tone: 'violet'},
      {id: 'team', label: t('الفريق', 'Team'), icon: <Users size={18}/>, tone: 'teal'},
      {id: 'company', label: t('الشركة', 'Company'), icon: <Banknote size={18}/>, tone: 'green'},
    ]}/>
    <TabPanel idPrefix="bus" id="today" active={tab === 'today'}>
      <AlertList alerts={home.alerts} language={language} resolve={async (alertId, resolution) => {
        const answer = await busPost({op: 'resolve-alert', alertId, resolution});
        if (answer.ok) reload();
        return answer.ok ? '' : answer.error;
      }}/>
      {home.papers && home.papers.expired + home.papers.soon + home.papers.missing > 0 && <Notice tone={home.papers.expired > 0 ? 'red' : 'amber'} icon={<FileText size={18}/>} role="status">
        {t(`مستندات تحتاج متابعة: ${home.papers.expired} منتهية، ${home.papers.soon} تنتهي خلال 30 يومًا، ${home.papers.missing} غير مرفوعة.`, `Papers to follow up: ${home.papers.expired} expired, ${home.papers.soon} ending within 30 days, ${home.papers.missing} not uploaded.`)}
        <div className="kx-btn-row"><button type="button" className="kx-btn is-small" onClick={() => setTab('papers')}><FileText size={16}/><span className="kx-btn-text">{t('افتح المستندات', 'Open the papers')}</span></button></div>
      </Notice>}
      <AbsenceList absences={home.absences} language={language}/>
      {home.buses.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد حافلات بعد. ابدأ من تبويب «الحافلات».', 'No buses yet. Start with the «Buses» tab.')}</Empty>}
      {home.buses.map((bus) => <Card key={bus.id} tone="green" icon={<Bus size={18}/>} title={bus.name} description={bus.crew.map((member) => member.name).join('، ') || t('بلا طاقم', 'no crew')}>
        {bus.routes.length === 0 && <p className="bus-meta">{t('لا مسارات.', 'No routes.')}</p>}
        <ul className="bus-list">
          {bus.routes.map((route) => <li key={route.id} className="bus-row" data-status={route.trip?.status === 'open' ? 'on_bus' : undefined}>
            <div><span className="bus-name">{route.name}</span><span className="bus-sub">{say(DIRECTION_LABELS[route.direction], language)} • {route.riders.length} {t('طلاب', 'children')}{route.trip ? ` • ${t('بدأت', 'started')} ${timeText(route.trip.startedAt)}` : ''}</span></div>
            <div className="bus-actions">
              {route.trip ? <><Badge tone={route.trip.status === 'open' ? 'green' : 'slate'}>{route.trip.status === 'open' ? t('مفتوحة', 'Open') : t('أُنجزت', 'Done')}</Badge><button type="button" className="kx-btn is-small" onClick={() => setViewing(route.trip?.id ?? '')}><span className="kx-btn-text">{t('عرض الرحلة', 'View the trip')}</span></button></> : <Badge tone="amber">{t('لم تبدأ', 'Not started')}</Badge>}
            </div>
          </li>)}
        </ul>
      </Card>)}
    </TabPanel>
    <TabPanel idPrefix="bus" id="live" active={tab === 'live'}>{tab === 'live' && <TrackingPanel language={language} endpoint="/api/bus" canSetLimit idPrefix="trkop"/>}</TabPanel>
    <TabPanel idPrefix="bus" id="buses" active={tab === 'buses'}><BusesTab {...props}/></TabPanel>
    <TabPanel idPrefix="bus" id="routes" active={tab === 'routes'}><RoutesTab {...props}/></TabPanel>
    <TabPanel idPrefix="bus" id="papers" active={tab === 'papers'}>{tab === 'papers' && <PapersTab language={language} changed={reload}/>}</TabPanel>
    <TabPanel idPrefix="bus" id="cards" active={tab === 'cards'}><CardsTab {...props}/></TabPanel>
    <TabPanel idPrefix="bus" id="team" active={tab === 'team'}><TeamTab {...props}/></TabPanel>
    <TabPanel idPrefix="bus" id="company" active={tab === 'company'}>{tab === 'company' && <CompanyTab {...props}/>}</TabPanel>
  </>;
}
