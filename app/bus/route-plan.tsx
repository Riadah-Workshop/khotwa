'use client';
// The route of the day for an automatic route (lib/bus-plan.ts): the stops in the order the bus visits them on a map, who is picked up at each, who has no pick-up place yet
// and who stays at home today (an absence excuse). Nobody draws it: the places come from the parents, the order is worked out each day for the children who ride that day.
// The operations manager reads it in «المسارات والطلاب»; the driver in his «المسار» tab, with links that open the phone's own maps application for the road itself.
import {useCallback, useEffect, useState} from 'react';
import {Check, MapPin, Navigation, RefreshCw, UserX} from 'lucide-react';
import {Badge, Empty, Notice} from '../ui/kx';
import BusMap from './bus-map';
import {planGet} from './bus-api';
import {navigationLegs} from '../../lib/bus-planner';
import type {DayPlan} from '../../lib/bus-plan';
import type {Language} from '../../lib/bus-client';

type PlanAnswer = {day: DayPlan; today: string; now: string};

export default function RoutePlan({routeId, language, withLinks = false, version = 0}: {routeId: string; language: Language; /** Show the links that open the phone's maps application (the driver). */ withLinks?: boolean; /** Changes when the riders changed: the plan is fetched again. */ version?: number}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [next, setNext] = useState(false);
  const [answer, setAnswer] = useState<PlanAnswer | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const reply = await planGet<PlanAnswer>(routeId, next);
    setLoading(false);
    if (reply.ok && reply.json) { setAnswer(reply.json); setError(''); } else { setAnswer(null); setError(reply.network ? t('لا يوجد اتصال بالإنترنت.', 'There is no internet connection.') : reply.error); }
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId, next, language]);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load, version]);

  const plan = answer?.day;
  const school = plan?.school ?? null;
  const stops = plan?.plan.stops ?? [];
  const toSchool = plan?.route.direction === 'to_school';
  // The school is the end of the morning run and the start of the afternoon one; it is drawn so the line shows the whole trip.
  const ends = school ? {id: 'school', label: t('المدرسة', 'The school'), lat: school.lat, lng: school.lng, school: true, text: '★'} : null;
  const spots = stops.map((stop) => ({id: String(stop.seq), label: `${t('محطة', 'Stop')} ${stop.seq}`, text: String(stop.seq), lat: stop.lat, lng: stop.lng}));
  const drawn = ends ? (toSchool ? [...spots, ends] : [ends, ...spots]) : spots;
  const ridersAt = (seq: number) => plan?.riders.filter((rider) => rider.state === 'rides' && rider.stop === seq) ?? [];
  const noPlace = plan?.riders.filter((rider) => rider.state === 'no_place') ?? [];
  const absent = plan?.riders.filter((rider) => rider.state === 'absent') ?? [];
  const legs = navigationLegs(drawn);
  const km = plan ? (plan.plan.distanceM / 1000).toFixed(1) : '0';

  return <div className="bus-plan">
    <div className="kx-btn-row">
      <button type="button" className={'kx-btn' + (!next ? ' is-solid' : '')} onClick={() => setNext(false)}>{t('اليوم', 'Today')}</button>
      <button type="button" className={'kx-btn' + (next ? ' is-solid' : '')} onClick={() => setNext(true)}>{t('يوم الدراسة القادم', 'Next school day')}</button>
      <button type="button" className="kx-btn" disabled={loading} onClick={() => { void load(); }}><RefreshCw size={16}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
    </div>
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {!answer && !error && <Empty icon={<MapPin size={24}/>}>{t('جارٍ حساب المسار…', 'Working out the route…')}</Empty>}
    {plan && <>
      <p className="bus-meta"><bdi dir="ltr">{plan.day}</bdi> • {stops.length} {t('محطة', 'stops')} • {km} {t('كم', 'km')} • {plan.plan.minutes} {t('دقيقة تقريبًا', 'minutes, about')}</p>
      {plan.plan.anchor === 'centre' && <Notice tone="amber" icon={<MapPin size={18}/>}>{t('مكان المدرسة غير محدد، فرُتِّب المسار من وسط بيوت الطلاب. يحدده مدير العمليات من تبويب «الشركة» ليصبح المسار أقصر.', 'The school\'s place is not set, so the route was ordered from the middle of the homes. The operations manager sets it in the «Company» tab to make the route shorter.')}</Notice>}
      {stops.length === 0 && <Empty icon={<MapPin size={24}/>}>{t('لا توجد محطات لهذا اليوم: لا طلاب راكبون بمكان صعود محدد.', 'No stops for this day: no riding child has a pick-up place.')}</Empty>}
      {stops.length > 0 && <>
        <BusMap language={language} height={340} fitKey={`${routeId}:${plan.day}:${stops.length}`} stops={drawn} selectedId={selected} onSelect={setSelected}/>
        <ul className="bus-list">
          {stops.map((stop) => <li key={stop.seq} className="bus-row" data-status={selected === `stop-${stop.seq}` ? 'on_bus' : undefined}>
            <div>
              <span className="bus-name">{t('محطة', 'Stop')} {stop.seq}</span>
              <span className="bus-sub">{ridersAt(stop.seq).map((rider) => rider.name).join('، ')}{stop.legM > 0 ? ` • ${Math.round(stop.legM)} ${t('م من المحطة السابقة', 'm from the stop before')}` : ''} • {t('بعد', 'after')} {stop.etaMin} {t('دقيقة', 'min')}</span>
            </div>
          </li>)}
        </ul>
        {withLinks && legs.length > 0 && <div className="kx-btn-row">
          {legs.map((leg) => <a key={leg.from} className="kx-btn is-solid" href={leg.url} target="_blank" rel="noopener noreferrer"><Navigation size={18}/><span className="kx-btn-text">{legs.length === 1 ? t('افتح الطريق في خرائط الهاتف', 'Open the road in the phone\'s maps') : t(`افتح الطريق (من ${leg.from + 1} إلى ${leg.to + 1})`, `Open the road (${leg.from + 1} to ${leg.to + 1})`)}</span></a>)}
        </div>}
      </>}
      {noPlace.length > 0 && <div>
        <h3 className="bus-stophead"><span><MapPin size={16}/> {t('بلا موقع صعود', 'No pick-up place')} ({noPlace.length})</span></h3>
        <p className="bus-meta">{t('لم يحدد أولياء أمورهم مكان الصعود بعد، فهم في آخر قائمة الرحلة. يحدده ولي الأمر من تطبيقه.', 'Their parents have not put the pick-up place yet, so they are last on the trip. The parent puts it in the app.')}</p>
        <ul className="bus-list">{noPlace.map((rider) => <li key={rider.studentId} className="bus-row"><div><span className="bus-name">{rider.name}</span><span className="bus-sub">{rider.grade} / {rider.classroom}</span></div><Badge tone="amber">{t('بلا موقع', 'No place')}</Badge></li>)}</ul>
      </div>}
      {absent.length > 0 && <div>
        <h3 className="bus-stophead"><span><UserX size={16}/> {t('غائبون اليوم (بعذر)', 'Away today (excused)')} ({absent.length})</span></h3>
        <ul className="bus-list">{absent.map((rider) => <li key={rider.studentId} className="bus-row"><div><span className="bus-name">{rider.name}</span><span className="bus-sub">{rider.grade} / {rider.classroom}</span></div><Badge tone="slate"><Check size={14}/> {t('لا يُنتظر', 'Not expected')}</Badge></li>)}</ul>
      </div>}
    </>}
  </div>;
}
