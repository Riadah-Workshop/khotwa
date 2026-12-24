'use client';
// «التتبع والقيادة الآمنة» (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»): one screen for every office that looks at a school's buses. It is given the endpoint of its
// office (the transport manager's, Student Affairs', the school manager's, or the administrator's for one school); the endpoint decides what may be seen and who may set the speed
// limit, this file only asks and draws: now (the open trips on the map), the history with replay, and the drivers.
import {useState} from 'react';
import {Gauge, History, Users} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {TabPanel, Tabs} from '../ui/kx';
import TrackingDrivers from './tracking-drivers';
import TrackingHistory from './tracking-history';
import TrackingLive from './tracking-live';
import type {Language} from '../../lib/bus-client';

type Tab = 'now' | 'history' | 'drivers';

export default function TrackingPanel({language, endpoint, canSetLimit = false, idPrefix = 'trk'}: {language: Language; endpoint: string; /** The transport manager (and the administrator inside the school) set the speed limit; everybody else only reads it. */ canSetLimit?: boolean; idPrefix?: string}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [tab, setTab] = useState<Tab>('now');
  return <>
    <Tabs idPrefix={idPrefix} label={t('أقسام التتبع', 'Tracking sections')} rtl={!en} value={tab} onChange={(id) => setTab(id as Tab)} items={[
      {id: 'now', label: t('الآن', 'Now'), icon: <Gauge size={18}/>, tone: 'blue'},
      {id: 'history', label: t('السجل وإعادة التشغيل', 'History and replay'), icon: <History size={18}/>, tone: 'teal'},
      {id: 'drivers', label: t('السائقون', 'Drivers'), icon: <Users size={18}/>, tone: 'violet'},
    ]}/>
    <TabPanel idPrefix={idPrefix} id="now" active={tab === 'now'}>{tab === 'now' && <TrackingLive language={language} endpoint={endpoint} canSetLimit={canSetLimit}/>}</TabPanel>
    <TabPanel idPrefix={idPrefix} id="history" active={tab === 'history'}>{tab === 'history' && <TrackingHistory language={language} endpoint={endpoint}/>}</TabPanel>
    <TabPanel idPrefix={idPrefix} id="drivers" active={tab === 'drivers'}>{tab === 'drivers' && <TrackingDrivers language={language} endpoint={endpoint}/>}</TabPanel>
  </>;
}
