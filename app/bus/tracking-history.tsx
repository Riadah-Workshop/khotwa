'use client';
// «السجل» (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»): the trips of a period with how each was driven; a trip opens as a replay on the map. The period is a few days
// to ninety-two; a bus can be picked. A trip's path is kept thirty days, its score longer.
import {useEffect, useMemo, useState} from 'react';
import {History, Play, RefreshCw, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {trackGet} from './bus-api';
import {FoundBadges, PERIODS, ScoreBadge, periodDays} from './tracking-parts';
import type {PeriodId} from './tracking-parts';
import TripReplay from './tracking-replay';
import type {HistoryTrip} from '../../lib/bus-tracking';
import {distanceText} from '../../lib/bus-safety';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {Direction} from '../../lib/bus-rules';

export default function TrackingHistory({language, endpoint}: {language: Language; endpoint: string}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [period, setPeriod] = useState<PeriodId>('7');
  const [bus, setBus] = useState('');
  const [trips, setTrips] = useState<HistoryTrip[] | null>(null);
  const [buses, setBuses] = useState<{id: string; name: string}[]>([]);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [viewing, setViewing] = useState('');

  useEffect(() => {
    let alive = true;
    const {from, to} = periodDays(period);
    trackGet<{trips: HistoryTrip[]}>(endpoint, 'history', {from, to, ...(bus ? {bus} : {})}).then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) {
        setTrips(answer.json.trips); setError('');
        // The list of buses to pick from is made from what was seen (all buses, before one is picked).
        if (!bus) setBuses([...new Map(answer.json.trips.map((trip) => [trip.busId, trip.busName])).entries()].map(([id, name]) => ({id, name})).sort((a, b) => a.name.localeCompare(b.name, 'ar')));
      } else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, period, bus, tick]);

  const worst = useMemo(() => (trips ?? []).filter((trip) => trip.score !== null && trip.score < 75).length, [trips]);

  if (viewing) return <TripReplay language={language} endpoint={endpoint} tripId={viewing} onBack={() => setViewing('')}/>;
  return <Card tone="blue" icon={<History size={18}/>} title={t('سجل الرحلات', 'Trip history')}
    description={t('اختر الفترة ثم افتح أي رحلة لتشغيلها على الخريطة وقراءة ما رُصد عليها. مسار الرحلة محفوظ ٣٠ يومًا والتقييم أطول.', 'Pick the period, then open a trip to play it on the map and read what was found. A trip\'s path is kept 30 days, its score longer.')}>
    <div className="trk-filters">
      <label className="kx-field">{t('الفترة', 'Period')}
        <select className="kx-select" value={period} onChange={(event) => { setTrips(null); setPeriod(event.target.value as PeriodId); }}>{PERIODS.map((item) => <option key={item.id} value={item.id}>{en ? item.en : item.ar}</option>)}</select>
      </label>
      <label className="kx-field">{t('الحافلة', 'Bus')}
        <select className="kx-select" value={bus} onChange={(event) => { setTrips(null); setBus(event.target.value); }}><option value="">{t('كل الحافلات', 'All buses')}</option>{buses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </label>
      <button type="button" className="kx-btn" onClick={() => setTick((n) => n + 1)}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
    </div>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {trips && trips.length === 0 && <Empty icon={<History size={24}/>}>{t('لا توجد رحلات في هذه الفترة.', 'No trips in this period.')}</Empty>}
    {trips && trips.length > 0 && <p className="bus-meta">{t(`${trips.length} رحلة`, `${trips.length} trips`)}{worst > 0 ? ` • ${t(`${worst} منها تحتاج متابعة`, `${worst} need follow-up`)}` : ''}</p>}
    {trips && trips.length > 0 && <ul className="bus-list">
      {trips.map((trip) => <li key={trip.tripId} className="bus-row" data-status={trip.open ? 'on_bus' : undefined}>
        <div>
          <span className="bus-name">{trip.busName} • {trip.routeName}</span>
          <span className="bus-sub">{trip.day} • {say(DIRECTION_LABELS[trip.direction as Direction] ?? DIRECTION_LABELS.to_school, language)} • {timeText(trip.startedAt)}{trip.closedAt ? `–${timeText(trip.closedAt)}` : ''} • {trip.driver ? trip.driver.name : t('السائق غير محدد', 'Driver not identified')}{trip.distanceM > 0 ? ` • ${distanceText(trip.distanceM, en)}` : ''}</span>
          <div className="trk-chips">
            {trip.open ? <Badge tone="green">{t('جارية', 'In progress')}</Badge> : <><ScoreBadge score={trip.score} band={trip.band} language={language}/><FoundBadges language={language} found={trip}/></>}
          </div>
        </div>
        <div className="bus-actions">
          {trip.replayable || trip.open || trip.score !== null
            ? <button type="button" className="kx-btn is-small" onClick={() => setViewing(trip.tripId)}><Play size={16}/><span className="kx-btn-text">{trip.replayable ? t('تشغيل', 'Replay') : t('التفاصيل', 'Details')}</span></button>
            : <Badge tone="slate">{t('لا بيانات', 'No data')}</Badge>}
        </div>
      </li>)}
    </ul>}
  </Card>;
}
