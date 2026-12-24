'use client';
// One trip played back on the map (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»): the path, the stops, a bus that moves with a slider (or by itself), and what was found
// on the trip, each with its place and time. The trail is kept 30 days; after that only the score is left and the screen says so.
import {useEffect, useMemo, useState} from 'react';
import {ArrowLeft, Pause, Play} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import BusMap from './bus-map';
import {trackGet} from './bus-api';
import {ScoreBadge, ScoreHelp} from './tracking-parts';
import type {Replay} from '../../lib/bus-tracking';
import {KIND_TEXT, SEVERITY_TEXT, distanceText, durationText, eventLine} from '../../lib/bus-safety';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {Direction} from '../../lib/bus-rules';

export default function TripReplay({language, endpoint, tripId, onBack}: {language: Language; endpoint: string; tripId: string; onBack: () => void}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    let alive = true;
    trackGet<{replay: Replay}>(endpoint, 'replay', {trip: tripId}).then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) { setReplay(answer.json.replay); setIndex(0); setError(''); }
      else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, tripId]);

  const points = replay?.points ?? [];
  const last = Math.max(0, points.length - 1);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setIndex((value) => { if (value >= last) { setPlaying(false); return last; } return value + 1; }), 350);
    return () => clearInterval(timer);
  }, [playing, last]);

  const limit = replay?.report.limitKmh ?? 80;
  const events = useMemo(() => (replay?.events ?? []).map((event, position) => ({event, id: `event-${position}`})), [replay]);
  const marks = useMemo(() => events.filter(({event}) => event.kind !== 'gap').map(({event, id}) => ({id, label: KIND_TEXT[event.kind][en ? 'en' : 'ar'], lat: event.lat, lng: event.lng, severe: event.severity === 'severe'})), [events, en]);
  const stops = useMemo(() => (replay?.stops ?? []).filter((stop) => stop.lat !== null && stop.lng !== null).map((stop) => ({id: `${stop.seq}`, label: stop.name, lat: stop.lat as number, lng: stop.lng as number})), [replay]);
  const here = points[Math.min(index, last)];
  const bus = here ? [{id: 'replay-bus', label: `${replay?.trip.busName ?? ''}`, lat: here.lat, lng: here.lng}] : [];

  /** Jump to the point nearest in time to an event, and select its marker. */
  function show(position: number) {
    const event = events[position]?.event;
    if (!event || !points.length) return;
    const wanted = Date.parse(event.at);
    let best = 0;
    points.forEach((point, at) => { if (Math.abs(Date.parse(point.at) - wanted) < Math.abs(Date.parse(points[best].at) - wanted)) best = at; });
    setPlaying(false); setIndex(best); setSelected(`event-${position}`);
  }

  if (error) return <><Notice tone="red" role="alert">{error}</Notice><div className="kx-btn-row"><button type="button" className="kx-btn" onClick={onBack}><ArrowLeft size={18}/><span className="kx-btn-text">{t('رجوع', 'Back')}</span></button></div></>;
  if (!replay) return <Empty>{t('جارٍ تحميل الرحلة…', 'Loading the trip…')}</Empty>;
  const r = replay.report;
  const score = replay.saved?.score ?? r.score;
  const band = replay.saved?.band ?? r.band;
  return <Card tone="blue" title={`${replay.trip.busName} • ${replay.trip.routeName}`}
    description={`${replay.trip.day} • ${say(DIRECTION_LABELS[replay.trip.direction as Direction] ?? DIRECTION_LABELS.to_school, language)} • ${timeText(replay.trip.startedAt)}${replay.trip.closedAt ? `–${timeText(replay.trip.closedAt)}` : ''} • ${replay.driver ? replay.driver.name : t('السائق غير محدد', 'Driver not identified')}`}
    actions={<button type="button" className="kx-btn" onClick={onBack}><ArrowLeft size={18}/><span className="kx-btn-text">{t('رجوع للسجل', 'Back to the history')}</span></button>}>
    <div className="trk-chips"><ScoreBadge score={score} band={band} language={language}/><Badge tone="slate">{t(`حدّ السرعة ${limit}`, `Limit ${limit}`)}</Badge>{replay.trip.open && <Badge tone="green">{t('الرحلة جارية', 'Trip in progress')}</Badge>}</div>
    <div className="trk-stats">
      <div className="trk-stat"><span>{t('المسافة', 'Distance')}</span><strong>{distanceText(r.distanceM, en)}</strong></div>
      <div className="trk-stat"><span>{t('أعلى سرعة', 'Top speed')}</span><strong>{r.maxSpeedKmh} {t('كم/س', 'km/h')}</strong></div>
      <div className="trk-stat"><span>{t('متوسط السرعة أثناء الحركة', 'Average while moving')}</span><strong>{r.movingAvgKmh} {t('كم/س', 'km/h')}</strong></div>
      <div className="trk-stat"><span>{t('مدة التتبع', 'Time followed')}</span><strong>{durationText(r.trackedSec, en)}</strong></div>
    </div>
    {!replay.trailKept && <Notice tone="amber" title={t('المسار لم يعد محفوظًا', 'The path is no longer kept')}>{t('يُحفظ مسار الرحلة ٣٠ يومًا فقط، ويبقى تقييمها وأرقامها. لا يمكن تشغيلها على الخريطة.', 'A trip\'s path is kept for 30 days only; its score and figures stay. It cannot be played on the map.')}</Notice>}
    {replay.trailKept && <>
      <BusMap language={language} fitKey={tripId} height={380} buses={bus} stops={stops} trail={points} events={marks} selectedId={selected || null} onSelect={(id) => setSelected(id ?? '')}/>
      <div className="trk-slider">
        <div className="kx-btn-row">
          <button type="button" className="kx-btn" onClick={() => { if (index >= last) setIndex(0); setPlaying((value) => !value); }} aria-pressed={playing}>{playing ? <Pause size={18}/> : <Play size={18}/>}<span className="kx-btn-text">{playing ? t('إيقاف مؤقت', 'Pause') : t('تشغيل', 'Play')}</span></button>
          <span className="bus-meta" aria-live="off">{here ? `${timeText(here.at)} • ${here.speedKmh !== null ? `${Math.round(here.speedKmh)} ${t('كم/س', 'km/h')}` : t('السرعة غير معروفة', 'speed unknown')}${here.speedKmh !== null && here.speedKmh > limit ? ` • ${t('فوق الحد', 'over the limit')}` : ''}` : ''}</span>
        </div>
        <input type="range" min={0} max={last} value={Math.min(index, last)} aria-label={t('موضع الحافلة في الرحلة', 'Where the bus is in the trip')} onChange={(event) => { setPlaying(false); setIndex(Number(event.target.value)); }}/>
      </div>
    </>}
    {events.length === 0 ? <Notice tone="green" title={t('لا ملاحظات على هذه الرحلة', 'Nothing to note on this trip')}>{r.score === null ? t('وصلت نقاط قليلة، فلا يمكن تقييمها.', 'Too few points arrived to judge it.') : ''}</Notice> : <ul className="bus-list">
      {events.map(({event, id}, position) => <li key={id} className="bus-row" data-status={id === selected ? 'on_bus' : undefined}>
        <div><span className="bus-name">{eventLine(event, limit, en)}</span><span className="bus-sub">{timeText(event.at)}{event.endAt !== event.at ? `–${timeText(event.endAt)}` : ''}</span></div>
        <div className="bus-actions">
          <Badge tone={event.severity === 'severe' ? 'red' : event.severity === 'moderate' ? 'amber' : 'slate'}>{SEVERITY_TEXT[event.severity][en ? 'en' : 'ar']}</Badge>
          {replay.trailKept && event.kind !== 'gap' && <button type="button" className="kx-btn is-small" onClick={() => show(position)}>{t('اعرضها', 'Show')}</button>}
        </div>
      </li>)}
    </ul>}
    <ScoreHelp language={language} limitKmh={limit}/>
  </Card>;
}
