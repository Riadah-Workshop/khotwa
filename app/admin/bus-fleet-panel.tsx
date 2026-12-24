'use client';
// The system administrator's «تتبع الباصات» tab (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»): every open trip of every school on one map, how each school's buses are
// driven over a period, and the drivers who need a look first; one school opens into the same tracking screens its own offices have. Read only: the speed limit stays the school's
// transport manager's to set, and the administrator who wants to run a school's transport opens the school from the «النقل المدرسي» tab.
import {useEffect, useMemo, useState} from 'react';
import {ArrowLeft, Bus, Gauge, MapPin, RefreshCw, ShieldCheck, TriangleAlert, X} from 'lucide-react';
import {Badge, Card, Empty, Notice, Stat} from '../ui/kx';
import BusMap from '../bus/bus-map';
import TrackingPanel from '../bus/tracking-panel';
import {PERIODS, ScoreBadge, periodDays} from '../bus/tracking-parts';
import type {PeriodId} from '../bus/tracking-parts';
import type {Fleet} from '../../lib/bus-tracking';
import {agoText} from '../../lib/bus-places';
import {SAFETY} from '../../lib/bus-safety';
import {timeText} from '../../lib/bus-client';

export default function BusFleetPanel({en}: {en: boolean}) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const language = en ? 'en' : 'ar';
  const [period, setPeriod] = useState<PeriodId>('30');
  const [fleet, setFleet] = useState<Fleet | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [school, setSchool] = useState<{id: string; name: string} | null>(null);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    if (school) return;
    let alive = true;
    const {from, to} = periodDays(period);
    fetch(`/api/admin/bus-tracking?${new URLSearchParams({from, to})}`, {cache: 'no-store', credentials: 'same-origin'})
      .then(async (response) => ({ok: response.ok, json: await response.json().catch(() => null) as (Fleet & {error?: string}) | null}))
      .then((answer) => {
        if (!alive) return;
        if (answer.ok && answer.json) { setFleet(answer.json); setError(''); } else setError(answer.json?.error ?? t('تعذر تحميل بيانات الباصات.', 'The buses could not be loaded.'));
      })
      .catch(() => { if (alive) setError(t('لا يوجد اتصال بالإنترنت.', 'No internet connection.')); });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, tick, school]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 15_000);
    return () => clearInterval(timer);
  }, []);

  const buses = useMemo(() => (fleet?.live ?? []).filter((trip) => trip.position).map((trip) => ({
    id: trip.tripId, label: `${trip.schoolName} • ${trip.busName}`, lat: trip.position!.lat, lng: trip.position!.lng, stale: trip.position!.stale,
  })), [fleet]);
  const stale = (fleet?.live ?? []).filter((trip) => !trip.position || trip.position.stale).length;

  if (school) return <>
    <div className="kx-btn-row"><button type="button" className="kx-btn" onClick={() => { setSchool(null); setSelected(''); }}><ArrowLeft size={18}/><span className="kx-btn-text">{t('كل المدارس', 'All schools')}</span></button><Badge tone="blue">{school.name}</Badge></div>
    <TrackingPanel language={language} endpoint={`/api/admin/bus-tracking?school=${encodeURIComponent(school.id)}`} idPrefix="trkad"/>
  </>;

  return <Card tone="blue" icon={<Bus size={18}/>} title={t('تتبع الباصات في كل المدارس', 'Bus tracking in every school')}
    description={t('كل الرحلات المفتوحة الآن على خريطة واحدة، وأداء القيادة الآمنة لكل مدرسة. اضغط مدرسة لترى ما يراه مديرها ومدير النقل فيها.', 'Every open trip on one map and how each school\'s buses are driven. Open a school to see what its manager and its transport manager see.')}>
    <div className="trk-filters">
      <label className="kx-field">{t('الفترة', 'Period')}
        <select className="kx-select" value={period} onChange={(event) => { setFleet(null); setPeriod(event.target.value as PeriodId); }}>{PERIODS.filter((item) => item.id !== '1').map((item) => <option key={item.id} value={item.id}>{en ? item.en : item.ar}</option>)}</select>
      </label>
      <button type="button" className="kx-btn" onClick={() => setTick((n) => n + 1)}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
    </div>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {fleet && <>
      <div className="kx-grid cols-4 keep-2">
        <Stat icon={<Bus size={22}/>} tone="blue" label={t('مدارس لديها باصات', 'Schools with buses')} value={fleet.schools.length}/>
        <Stat icon={<MapPin size={22}/>} tone="green" label={t('رحلات مفتوحة الآن', 'Trips open now')} value={fleet.live.length} hint={stale ? t(`${stale} لا تتحدّث`, `${stale} not updating`) : undefined}/>
        <Stat icon={<TriangleAlert size={22}/>} tone={fleet.attention.length ? 'amber' : 'green'} label={t('سائقون يحتاجون متابعة', 'Drivers who need a look')} value={fleet.attention.length}/>
        <Stat icon={<Gauge size={22}/>} tone="teal" label={t('الحد الافتراضي للسرعة', 'Default speed limit')} value={`${SAFETY.defaultLimitKmh} ${t('كم/س', 'km/h')}`} hint={t('لكل مدرسة حدّها', 'each school has its own')}/>
      </div>
      {buses.length > 0 ? <BusMap language={language} fitKey={`fleet|${buses.length}`} buses={buses} selectedId={selected || null} onSelect={(id) => setSelected(id ?? '')}/> : <Empty icon={<Bus size={24}/>}>{t('لا توجد رحلات مفتوحة الآن في أي مدرسة.', 'No trip is open in any school right now.')}</Empty>}
      {fleet.live.length > 0 && <ul className="bus-list">
        {fleet.live.map((trip) => <li key={trip.tripId} className="bus-row" data-status={trip.tripId === selected ? 'on_bus' : undefined}>
          <div><span className="bus-name">{trip.schoolName} • {trip.busName}</span><span className="bus-sub">{trip.routeName} • {t('بدأت', 'started')} {timeText(trip.startedAt)}</span></div>
          <div className="bus-actions"><Badge tone={!trip.position ? 'red' : trip.position.stale ? 'amber' : 'green'}>{!trip.position ? t('لم يصل موقع', 'No point yet') : trip.position.stale ? `${t('لا يتحدّث', 'Not updating')} • ${agoText(trip.position.ageSec, en)}` : `${trip.position.speedKmh !== null ? `${Math.round(trip.position.speedKmh)} ${t('كم/س', 'km/h')} • ` : ''}${agoText(trip.position.ageSec, en)}`}</Badge></div>
        </li>)}
      </ul>}
      {fleet.attention.length > 0 && <>
        <h3 className="bus-h">{t('يحتاجون متابعة أولًا', 'Need a look first')}</h3>
        <ul className="bus-list">
          {fleet.attention.map((driver) => <li key={`${driver.schoolId}|${driver.driverId}`} className="bus-row">
            <div><span className="bus-name">{driver.driverName}</span><span className="bus-sub">{driver.schoolName} • {driver.busNames.join('، ')}</span></div>
            <div className="bus-actions"><ScoreBadge score={driver.score} band={driver.band} language={language}/></div>
          </li>)}
        </ul>
      </>}
      <h3 className="bus-h">{t('المدارس', 'Schools')}</h3>
      {fleet.schools.length === 0 ? <Empty icon={<Bus size={24}/>}>{t('لم تُضف حافلات في أي مدرسة بعد.', 'No school has added buses yet.')}</Empty> : <ul className="bus-list">
        {fleet.schools.map((item) => <li key={item.schoolId} className="bus-row" data-status={item.openTrips ? 'on_bus' : undefined}>
          <div>
            <span className="bus-name">{item.schoolName}</span>
            <span className="bus-sub">{t(`${item.buses} حافلة • ${item.openTrips} رحلة مفتوحة • ${item.scored}/${item.trips} رحلة مقيَّمة`, `${item.buses} buses • ${item.openTrips} open • ${item.scored}/${item.trips} trips scored`)}</span>
            <div className="trk-chips">
              {item.severeOverspeed > 0 && <Badge tone="red">{t(`سرعة شديدة ${item.severeOverspeed}`, `Severe speeding ${item.severeOverspeed}`)}</Badge>}
              {item.overspeed > item.severeOverspeed && <Badge tone="amber">{t(`سرعة فوق الحد ${item.overspeed}`, `Speeding ${item.overspeed}`)}</Badge>}
              {item.stale > 0 && <Badge tone="amber">{t(`${item.stale} لا تتحدّث`, `${item.stale} not updating`)}</Badge>}
            </div>
          </div>
          <div className="bus-actions">
            <ScoreBadge score={item.score} band={item.band} language={language}/>
            <button type="button" className="kx-btn is-small" onClick={() => setSchool({id: item.schoolId, name: item.schoolName})}><ShieldCheck size={16}/><span className="kx-btn-text">{t('التفاصيل', 'Details')}</span></button>
          </div>
        </li>)}
      </ul>}
    </>}
  </Card>;
}
