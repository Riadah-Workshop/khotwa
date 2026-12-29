'use client';
// «السجل» (docs/SCHOOL-BUS.md, «Tracking, history and safe driving» and «The path, second by second»): the trips of a period with how each was driven; a trip opens as a replay on the
// map. The period is a preset (today, yesterday, 7, 30 or 92 days), one date or two dates; the trips can be narrowed to a bus, a driver and the morning or the afternoon run. A trip's
// path is kept 90 days when it was recorded second by second (30 when it was not), its score longer.
import {useEffect, useMemo, useState} from 'react';
import {History, Play, RefreshCw, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {trackGet} from './bus-api';
import {FoundBadges, ScoreBadge, riyadhDay} from './tracking-parts';
import TripReplay from './tracking-replay';
import type {HistoryTrip} from '../../lib/bus-tracking';
import {distanceText} from '../../lib/bus-safety';
import {RANGE_PRESETS, RANGE_PROBLEMS, chooseRange, earliestDay} from '../../lib/bus-history-range';
import type {RangeMode} from '../../lib/bus-history-range';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {Direction} from '../../lib/bus-rules';

export default function TrackingHistory({language, endpoint}: {language: Language; endpoint: string}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const today = riyadhDay(0);
  const [mode, setMode] = useState<RangeMode>('7');
  const [day, setDay] = useState(today);
  const [from, setFrom] = useState(riyadhDay(-6));
  const [to, setTo] = useState(today);
  const [bus, setBus] = useState('');
  const [driver, setDriver] = useState('');
  const [direction, setDirection] = useState('');
  const [trips, setTrips] = useState<HistoryTrip[] | null>(null);
  const [buses, setBuses] = useState<{id: string; name: string}[]>([]);
  const [drivers, setDrivers] = useState<{id: string; name: string}[]>([]);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [viewing, setViewing] = useState('');

  const range = chooseRange({mode, today, day, from, to});
  const problem = 'problem' in range ? range.problem : '';
  const asked = 'problem' in range ? '' : `${range.from}|${range.to}`;

  useEffect(() => {
    if (!asked) return;
    let alive = true;
    const [first, last] = asked.split('|');
    trackGet<{trips: HistoryTrip[]}>(endpoint, 'history', {from: first, to: last, ...(bus ? {bus} : {}), ...(driver ? {driver} : {}), ...(direction ? {direction} : {})}).then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) {
        setTrips(answer.json.trips); setError('');
        // The lists to pick from are made from what was seen (all of them, before one is picked).
        if (!bus) setBuses([...new Map(answer.json.trips.map((trip) => [trip.busId, trip.busName])).entries()].map(([id, name]) => ({id, name})).sort((a, b) => a.name.localeCompare(b.name, 'ar')));
        if (!driver) setDrivers([...new Map(answer.json.trips.filter((trip) => trip.driver).map((trip) => [trip.driver!.id, trip.driver!.name])).entries()].map(([id, name]) => ({id, name})).sort((a, b) => a.name.localeCompare(b.name, 'ar')));
      } else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, asked, bus, driver, direction, tick]);

  const worst = useMemo(() => (trips ?? []).filter((trip) => trip.score !== null && trip.score < 75).length, [trips]);

  if (viewing) return <TripReplay language={language} endpoint={endpoint} tripId={viewing} onBack={() => setViewing('')}/>;
  return <Card tone="blue" icon={<History size={18}/>} title={t('سجل الرحلات', 'Trip history')}
    description={t('اختر الفترة أو تاريخًا محددًا، وضيّق بالحافلة أو السائق أو الفترة الصباحية/المسائية، ثم افتح أي رحلة لتشغيلها على الخريطة بالثانية. المسار بالثانية محفوظ ٩٠ يومًا والتقييم أطول.', 'Pick a period or a date, narrow it by bus, driver or the morning/afternoon run, then open a trip to play it on the map second by second. The second-by-second path is kept 90 days, the score longer.')}>
    <div className="trk-filters">
      <label className="kx-field">{t('الفترة', 'Period')}
        <select className="kx-select" value={mode} onChange={(event) => { setTrips(null); setMode(event.target.value as RangeMode); }}>
          {RANGE_PRESETS.map((item) => <option key={item.id} value={item.id}>{en ? item.en : item.ar}</option>)}
          <option value="day">{t('تاريخ محدد', 'A single date')}</option>
          <option value="range">{t('من تاريخ إلى تاريخ', 'From a date to a date')}</option>
        </select>
      </label>
      {mode === 'day' && <label className="kx-field">{t('التاريخ', 'Date')}
        <input className="kx-input" type="date" value={day} min={earliestDay(today)} max={today} onChange={(event) => { setTrips(null); setDay(event.target.value); }}/>
      </label>}
      {mode === 'range' && <>
        <label className="kx-field">{t('من', 'From')}
          <input className="kx-input" type="date" value={from} min={earliestDay(today)} max={today} onChange={(event) => { setTrips(null); setFrom(event.target.value); }}/>
        </label>
        <label className="kx-field">{t('إلى', 'To')}
          <input className="kx-input" type="date" value={to} min={earliestDay(today)} max={today} onChange={(event) => { setTrips(null); setTo(event.target.value); }}/>
        </label>
      </>}
      <label className="kx-field">{t('الحافلة', 'Bus')}
        <select className="kx-select" value={bus} onChange={(event) => { setTrips(null); setBus(event.target.value); }}><option value="">{t('كل الحافلات', 'All buses')}</option>{buses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </label>
      <label className="kx-field">{t('السائق', 'Driver')}
        <select className="kx-select" value={driver} onChange={(event) => { setTrips(null); setDriver(event.target.value); }}><option value="">{t('كل السائقين', 'All drivers')}</option>{drivers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </label>
      <label className="kx-field">{t('الرحلة', 'Run')}
        <select className="kx-select" value={direction} onChange={(event) => { setTrips(null); setDirection(event.target.value); }}>
          <option value="">{t('الصباح والمساء', 'Morning and afternoon')}</option>
          <option value="to_school">{t('الفترة الصباحية (إلى المدرسة)', 'Morning (to school)')}</option>
          <option value="from_school">{t('الفترة المسائية (من المدرسة)', 'Afternoon (from school)')}</option>
        </select>
      </label>
      <button type="button" className="kx-btn" onClick={() => setTick((n) => n + 1)}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
    </div>
    {problem && <Notice tone="amber" role="alert">{RANGE_PROBLEMS[problem as keyof typeof RANGE_PROBLEMS][en ? 'en' : 'ar']}</Notice>}
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {!problem && trips && trips.length === 0 && <Empty icon={<History size={24}/>}>{t('لا توجد رحلات في هذه الفترة.', 'No trips in this period.')}</Empty>}
    {!problem && trips && trips.length > 0 && <p className="bus-meta">{t(`${trips.length} رحلة`, `${trips.length} trips`)}{worst > 0 ? ` • ${t(`${worst} منها تحتاج متابعة`, `${worst} need follow-up`)}` : ''}</p>}
    {!problem && trips && trips.length > 0 && <ul className="bus-list">
      {trips.map((trip) => <li key={trip.tripId} className="bus-row" data-status={trip.open ? 'on_bus' : undefined}>
        <div>
          <span className="bus-name">{trip.busName} • {trip.routeName}</span>
          <span className="bus-sub">{trip.day} • {say(DIRECTION_LABELS[trip.direction as Direction] ?? DIRECTION_LABELS.to_school, language)} • {timeText(trip.startedAt)}{trip.closedAt ? `–${timeText(trip.closedAt)}` : ''} • {trip.driver ? trip.driver.name : t('السائق غير محدد', 'Driver not identified')}{trip.distanceM > 0 ? ` • ${distanceText(trip.distanceM, en)}` : ''}</span>
          <div className="trk-chips">
            {trip.detailed && <Badge tone="blue">{t('مسار بالثانية', 'Second by second')}</Badge>}{trip.open ? <Badge tone="green">{t('جارية', 'In progress')}</Badge> : <><ScoreBadge score={trip.score} band={trip.band} language={language}/><FoundBadges language={language} found={trip}/></>}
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
