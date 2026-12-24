'use client';
// «السائقون» (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»): the drivers of the school over a period, the ones who need a look first, the buses, and the school's mean. A
// score is the mean of a driver's scored trips; a driver with no scored trip is listed last. It is for follow-up and coaching, and the screen says what it cannot see.
import {useEffect, useState} from 'react';
import {Gauge, RefreshCw, ShieldCheck, TriangleAlert, Users, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Card, Empty, Notice, Stat} from '../ui/kx';
import {trackGet} from './bus-api';
import {BAND_TONE, FoundBadges, PERIODS, ScoreBadge, ScoreHelp, periodDays} from './tracking-parts';
import type {PeriodId} from './tracking-parts';
import type {Ranking} from '../../lib/bus-tracking';
import {SAFETY, distanceText} from '../../lib/bus-safety';
import type {Language} from '../../lib/bus-client';

export default function TrackingDrivers({language, endpoint}: {language: Language; endpoint: string}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [period, setPeriod] = useState<PeriodId>('30');
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [limit, setLimit] = useState<number>(SAFETY.defaultLimitKmh);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const {from, to} = periodDays(period);
    trackGet<{ranking: Ranking; limitKmh: number}>(endpoint, 'ranking', {from, to}).then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) { setRanking(answer.json.ranking); setLimit(answer.json.limitKmh); setError(''); }
      else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, period, tick]);

  const needLook = (ranking?.drivers ?? []).filter((driver) => driver.score !== null && driver.score < SAFETY.goodFrom);
  return <Card tone="blue" icon={<Users size={18}/>} title={t('أداء السائقين والقيادة الآمنة', 'Drivers and safe driving')}
    description={t('متوسط درجات رحلات كل سائق في الفترة، ومن يحتاج متابعة أولًا. للمتابعة والتوجيه، لا حكم نهائي.', 'The mean score of each driver\'s trips in the period, and who needs a look first. For follow-up and coaching, not a final judgement.')}>
    <div className="trk-filters">
      <label className="kx-field">{t('الفترة', 'Period')}
        <select className="kx-select" value={period} onChange={(event) => { setRanking(null); setPeriod(event.target.value as PeriodId); }}>{PERIODS.filter((item) => item.id !== '1').map((item) => <option key={item.id} value={item.id}>{en ? item.en : item.ar}</option>)}</select>
      </label>
      <button type="button" className="kx-btn" onClick={() => setTick((n) => n + 1)}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
    </div>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {ranking && ranking.school.trips === 0 && <Empty icon={<Users size={24}/>}>{t('لا توجد رحلات مقيَّمة في هذه الفترة.', 'No scored trips in this period.')}</Empty>}
    {ranking && ranking.school.trips > 0 && <>
      <div className="kx-grid cols-4 keep-2">
        <Stat icon={<ShieldCheck size={22}/>} tone={BAND_TONE[ranking.school.band]} label={t('متوسط درجة المدرسة', 'School mean score')} value={ranking.school.score ?? '—'} hint={`${ranking.school.scored}/${ranking.school.trips} ${t('رحلة مقيَّمة', 'trips scored')}`}/>
        <Stat icon={<Gauge size={22}/>} tone="blue" label={t('أعلى سرعة', 'Top speed')} value={`${ranking.school.maxSpeedKmh} ${t('كم/س', 'km/h')}`} hint={t(`الحد ${limit}`, `Limit ${limit}`)}/>
        <Stat icon={<TriangleAlert size={22}/>} tone={ranking.school.severeOverspeed ? 'red' : 'amber'} label={t('سرعة فوق الحد', 'Speeding')} value={ranking.school.overspeed} hint={t(`${ranking.school.severeOverspeed} شديدة`, `${ranking.school.severeOverspeed} severe`)}/>
        <Stat icon={<Users size={22}/>} tone="teal" label={t('المسافة', 'Distance')} value={distanceText(ranking.school.distanceM, en)}/>
      </div>
      {needLook.length > 0 ? <Notice tone="amber" icon={<TriangleAlert size={18}/>} title={t('يحتاجون متابعة', 'Need a look')}>{needLook.map((driver) => `${driver.driverName} (${driver.score})`).join('، ')}</Notice>
        : <Notice tone="green" icon={<ShieldCheck size={18}/>}>{t('لا يوجد سائق بدرجة أقل من الجيد في هذه الفترة.', 'No driver is below «good» in this period.')}</Notice>}
      <h3 className="bus-h">{t('السائقون', 'Drivers')}</h3>
      {ranking.drivers.length === 0 ? <p className="bus-meta">{t('لم تُنسب رحلات لسائق محدد: تُنسب الرحلة لسائق عندما يبدأها هو أو يكون سائق الحافلة الوحيد.', 'No trip could be put on a named driver: a trip belongs to a driver when he starts it or he is the bus\'s only driver.')}</p> : <ul className="bus-list">
        {ranking.drivers.map((driver) => <li key={driver.driverId} className="bus-row">
          <div>
            <span className="bus-name">{driver.driverName}</span>
            <span className="bus-sub">{driver.busNames.join('، ')} • {t(`${driver.scored}/${driver.trips} رحلة مقيَّمة`, `${driver.scored}/${driver.trips} trips scored`)} • {distanceText(driver.distanceM, en)} • {t('أعلى سرعة', 'top')} {driver.maxSpeedKmh}</span>
            <div className="trk-bar" aria-hidden="true"><span data-tone={BAND_TONE[driver.band]} style={{width: `${driver.score ?? 0}%`}}/></div>
            <div className="trk-chips"><FoundBadges language={language} found={driver}/></div>
          </div>
          <div className="bus-actions"><ScoreBadge score={driver.score} band={driver.band} language={language}/></div>
        </li>)}
      </ul>}
      <h3 className="bus-h">{t('الحافلات', 'Buses')}</h3>
      <ul className="bus-list">
        {ranking.buses.map((bus) => <li key={bus.busId} className="bus-row">
          <div><span className="bus-name">{bus.busName}</span><span className="bus-sub">{t(`${bus.scored}/${bus.trips} رحلة مقيَّمة`, `${bus.scored}/${bus.trips} trips scored`)} • {distanceText(bus.distanceM, en)}</span><div className="trk-chips"><FoundBadges language={language} found={bus}/></div></div>
          <div className="bus-actions"><ScoreBadge score={bus.score} band={bus.band} language={language}/></div>
        </li>)}
      </ul>
    </>}
    <ScoreHelp language={language} limitKmh={limit}/>
  </Card>;
}
