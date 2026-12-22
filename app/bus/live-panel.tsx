'use client';
// «الخريطة المباشرة» (docs/SCHOOL-BUS.md): the open trips of the school and where each bus is, for the operator and for Student Affairs. It asks again every ten seconds while
// the page is on screen. A bus whose phone has not sent a point for two minutes is shown as «not updating», and a trip with no point yet says so: the office learns the same
// minute that a driver's phone is not sending. The trail of a trip (where it went, kept 30 days) is drawn on request.
import {useEffect, useMemo, useState} from 'react';
import {Bus, History, Map, MapPin, RefreshCw, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import BusMap from './bus-map';
import {busGet, schoolGet} from './bus-api';
import type {LiveOut} from './bus-types';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import {agoText, mapLink} from '../../lib/bus-places';

type Trail = {points: {lat: number; lng: number; at: string}[]; total: number};

export default function LivePanel({language, source}: {language: Language; source: 'bus' | 'school'}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState<LiveOut[] | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [trail, setTrail] = useState<{tripId: string; value: Trail} | null>(null);
  const [showTrail, setShowTrail] = useState(false);
  const get = source === 'bus' ? busGet : schoolGet;

  useEffect(() => {
    let alive = true;
    get<{live: LiveOut[]}>('?live=1').then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) { setLive(answer.json.live); setError(''); } else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, source]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 10_000);
    return () => clearInterval(timer);
  }, []);
  const current = live?.find((entry) => entry.tripId === selected) ?? null;
  useEffect(() => {
    if (!showTrail || !selected) return;
    let alive = true;
    get<{trail: Trail}>(`?trail=${encodeURIComponent(selected)}`).then((answer) => { if (alive && answer.ok && answer.json) setTrail({tripId: selected, value: answer.json.trail}); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTrail, selected, tick]);

  const buses = useMemo(() => (live ?? []).filter((entry) => entry.position).map((entry) => ({
    id: entry.tripId, label: `${entry.busName} • ${entry.routeName}`, lat: entry.position!.lat, lng: entry.position!.lng, stale: entry.position!.stale,
  })), [live]);
  const trailPoints = showTrail && trail?.tripId === selected ? trail.value.points : [];

  return <>
    <Card tone="blue" icon={<Map size={18}/>} title={t('أين الحافلات الآن', 'Where the buses are now')}
      description={t('تظهر الرحلات المفتوحة فقط، ويتجدد الموقع كل عشر ثوانٍ. تُحذف النقطة الحالية عند إغلاق الرحلة، ويبقى مسار الرحلة محفوظًا ثلاثين يومًا.', 'Open trips only; the position refreshes every ten seconds. The current point goes when the trip closes; the trip\'s trail is kept for thirty days.')}>
      <div className="kx-btn-row">
        <button type="button" className="kx-btn" onClick={() => setTick((n) => n + 1)}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
        {current?.position && <a className="kx-btn" href={mapLink(current.position)} target="_blank" rel="noopener noreferrer"><MapPin size={18}/><span className="kx-btn-text">{t('فتح الموقع في الخرائط', 'Open in Maps')}</span></a>}
        {current && <button type="button" className="kx-btn" aria-pressed={showTrail} onClick={() => setShowTrail((value) => !value)}><History size={18}/><span className="kx-btn-text">{showTrail ? t('إخفاء مسار الرحلة', 'Hide the trail') : t('عرض مسار الرحلة', 'Show the trail')}</span></button>}
      </div>
      {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
      {live && live.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد رحلات مفتوحة الآن.', 'No trip is open right now.')}</Empty>}
      {(buses.length > 0 || trailPoints.length > 0) && <BusMap language={language} fitKey={`${selected}|${showTrail}|${buses.length}`} buses={buses} trail={trailPoints} selectedId={selected || null} onSelect={(id) => setSelected(id ?? '')}/>}
      {showTrail && selected && trail?.tripId === selected && trail.value.total === 0 && <p className="bus-meta">{t('لم تُسجَّل نقاط لهذه الرحلة.', 'No points were recorded for this trip.')}</p>}
      {live && live.length > 0 && <ul className="bus-list">
        {live.map((entry) => {
          const position = entry.position;
          const state = !position ? {tone: 'red' as const, text: t('لم يصل موقع بعد: تأكد أن هاتف السائق مفتوح على الرحلة', 'No point yet: check that the driver\'s phone has the trip open')}
            : position.stale ? {tone: 'amber' as const, text: `${t('لا يتحدّث', 'Not updating')} • ${agoText(position.ageSec, en)}`}
              : {tone: 'green' as const, text: `${position.speedKmh !== null ? `${Math.round(position.speedKmh)} ${t('كم/س', 'km/h')} • ` : ''}${agoText(position.ageSec, en)}`};
          return <li key={entry.tripId} className="bus-row" data-status={entry.tripId === selected ? 'on_bus' : undefined}>
            <div><span className="bus-name">{entry.busName} • {entry.routeName}</span><span className="bus-sub">{say(DIRECTION_LABELS[entry.direction], language)} • {t('بدأت', 'started')} {timeText(entry.startedAt)}</span></div>
            <div className="bus-actions">
              <Badge tone={state.tone}>{state.text}</Badge>
              <button type="button" className="kx-btn is-small" aria-pressed={entry.tripId === selected} onClick={() => setSelected(entry.tripId === selected ? '' : entry.tripId)}><MapPin size={16}/><span className="kx-btn-text">{t('تحديد', 'Select')}</span></button>
            </div>
          </li>;
        })}
      </ul>}
    </Card>
  </>;
}
