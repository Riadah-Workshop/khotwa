'use client';
// One trip played back on the map (docs/SCHOOL-BUS.md, «Tracking, history and safe driving» and «The path, second by second»): the path, the stops, a bus that moves with a slider (or by
// itself, at 1× to 60×), the time, speed and heading at each second, and what was found on the trip, each with its place and time. A trip recorded by the iPhone app has a point a second
// (kept 90 days); an older one has a point every ten seconds or so (30 days); after that only the score is left and the screen says so. A trip still open is followed as it goes.
import {useEffect, useMemo, useState} from 'react';
import {ArrowLeft, Pause, Play, RotateCcw} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import BusMap from './bus-map';
import {trackGet} from './bus-api';
import {ScoreBadge, ScoreHelp} from './tracking-parts';
import {useTripSamples} from './use-samples';
import type {Replay} from '../../lib/bus-tracking';
import {KIND_TEXT, SEVERITY_TEXT, distanceText, durationText, eventLine} from '../../lib/bus-safety';
import {PLAYBACK, PLAYBACK_SPEEDS, advance, clockText, drawn, gapsOf, positionAt, secondsText} from '../../lib/bus-playback';
import type {PlaybackSpeed, Sample} from '../../lib/bus-playback';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {Direction} from '../../lib/bus-rules';

export default function TripReplay({language, endpoint, tripId, onBack}: {language: Language; endpoint: string; tripId: string; onBack: () => void}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [replay, setReplay] = useState<Replay | null>(null);
  const [error, setError] = useState('');
  const [speed, setSpeed] = useState<PlaybackSpeed>(8);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    let alive = true;
    trackGet<{replay: Replay}>(endpoint, 'replay', {trip: tripId}).then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) { setReplay(answer.json.replay); setError(''); }
      else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, tripId]);

  // The path point by point when the trip has it (a trip still open is asked again every few seconds); otherwise the thinned path of the replay.
  const fine = useTripSamples(endpoint, tripId, Boolean(replay?.detailed), replay?.trip.open ? 4 : 0);
  const thinned = useMemo<Sample[]>(() => (replay?.points ?? []).map((point) => ({at: Date.parse(point.at), lat: point.lat, lng: point.lng, kmh: point.speedKmh === null ? null : Math.round(point.speedKmh), heading: null})).filter((point) => Number.isFinite(point.at)), [replay]);
  const detailed = fine.samples.length > 1;
  const path = detailed ? fine.samples : thinned;
  const start = path.length ? path[0].at : 0;
  const end = path.length ? path[path.length - 1].at : 0;

  // The clock belongs to the path it was set for (the thinned one, then the finer one when it arrives): a new path starts at its beginning, stopped.
  const pathKey = `${tripId}|${detailed ? 'fine' : 'thin'}`;
  const [clock, setClock] = useState<{key: string; at: number; playing: boolean} | null>(null);
  const current = clock && clock.key === pathKey ? clock : null;
  const now = current ? current.at : start;
  const playing = current ? current.playing : false;
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setClock((value) => {
      const base = value && value.key === pathKey ? value : {key: pathKey, at: start, playing: true};
      const step = advance(base.at, speed, end);
      return {key: pathKey, at: step.at, playing: !step.done};
    }), PLAYBACK.tickMs);
    return () => clearInterval(timer);
  }, [playing, speed, end, start, pathKey]);

  const limit = replay?.report.limitKmh ?? 80;
  const events = useMemo(() => (replay?.events ?? []).map((event, position) => ({event, id: `event-${position}`})), [replay]);
  const marks = useMemo(() => events.filter(({event}) => event.kind !== 'gap').map(({event, id}) => ({id, label: KIND_TEXT[event.kind][en ? 'en' : 'ar'], lat: event.lat, lng: event.lng, severe: event.severity === 'severe'})), [events, en]);
  const stops = useMemo(() => (replay?.stops ?? []).filter((stop) => stop.lat !== null && stop.lng !== null).map((stop) => ({id: `${stop.seq}`, label: stop.name, lat: stop.lat as number, lng: stop.lng as number})), [replay]);
  const line = useMemo(() => drawn(path), [path]);
  const gaps = useMemo(() => gapsOf(path), [path]);
  const here = positionAt(path, now);
  const bus = here ? [{id: 'replay-bus', label: `${replay?.trip.busName ?? ''}`, lat: here.lat, lng: here.lng}] : [];

  /** Jump to a time of the trip (a click on the slider, an event, a step of ten seconds). */
  function seek(atMs: number) { setClock({key: pathKey, at: Math.min(Math.max(atMs, start), end), playing: false}); }
  /** Jump to the time of an event, and select its marker. */
  function show(position: number) {
    const event = events[position]?.event;
    if (!event || !path.length) return;
    seek(Date.parse(event.at)); setSelected(`event-${position}`);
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
    {!replay.trailKept && <Notice tone="amber" title={t('المسار لم يعد محفوظًا', 'The path is no longer kept')}>{t('يُحفظ مسار الرحلة بالثانية ٩٠ يومًا (والمسار المخفّف للرحلات الأقدم ٣٠ يومًا)، ويبقى تقييمها وأرقامها. لا يمكن تشغيلها على الخريطة.', 'A trip\'s second-by-second path is kept 90 days (the thinned path of older trips 30 days); its score and figures stay. It cannot be played on the map.')}</Notice>}
    {replay.trailKept && <>
      <BusMap language={language} fitKey={`${tripId}|${detailed ? 'fine' : 'thin'}`} height={380} buses={bus} stops={stops} trail={line} events={marks} selectedId={selected || null} onSelect={(id) => setSelected(id ?? '')}/>
      <p className="bus-meta">{detailed
        ? t(`المسار بالثانية: ${path.length.toLocaleString('ar-SA')} نقطة${replay.trip.open ? ' • الرحلة جارية، تُضاف النقاط الجديدة تلقائيًا' : ''}.`, `Second-by-second path: ${path.length.toLocaleString('en-GB')} points${replay.trip.open ? ' • the trip is open; new points are added by themselves' : ''}.`)
        : fine.error ? t('تعذر تحميل المسار بالثانية، يُعرض المسار المخفّف.', 'The second-by-second path could not be loaded; the thinned path is shown.')
          : replay.detailed && !fine.loaded ? t('جارٍ تحميل المسار بالثانية…', 'Loading the second-by-second path…')
            : t('هذه الرحلة سُجّلت بنقطة كل ١٠ ثوانٍ تقريبًا (قبل التسجيل بالثانية).', 'This trip was recorded with a point about every 10 seconds (before second-by-second recording).')}</p>
      {path.length > 1 && <div className="trk-slider">
        <div className="kx-btn-row">
          <button type="button" className="kx-btn" onClick={() => setClock({key: pathKey, at: now >= end ? start : now, playing: !playing})} aria-pressed={playing}>{playing ? <Pause size={18}/> : <Play size={18}/>}<span className="kx-btn-text">{playing ? t('إيقاف مؤقت', 'Pause') : t('تشغيل', 'Play')}</span></button>
          <button type="button" className="kx-btn" onClick={() => seek(start)}><RotateCcw size={18}/><span className="kx-btn-text">{t('من البداية', 'From the start')}</span></button>
          <button type="button" className="kx-btn is-small" onClick={() => seek(now - 10_000)}>{t('−١٠ ثوانٍ', '−10 s')}</button>
          <button type="button" className="kx-btn is-small" onClick={() => seek(now + 10_000)}>{t('+١٠ ثوانٍ', '+10 s')}</button>
          <label className="kx-field trk-speed">{t('السرعة', 'Speed')}
            <select className="kx-select" value={speed} onChange={(event) => setSpeed(Number(event.target.value) as PlaybackSpeed)}>{PLAYBACK_SPEEDS.map((item) => <option key={item} value={item}>{item}×</option>)}</select>
          </label>
        </div>
        <p className="bus-meta" aria-live="off">{here ? `${secondsText(here.at)} • ${clockText(now - start)} / ${clockText(end - start)} • ${here.kmh !== null ? `${here.kmh} ${t('كم/س', 'km/h')}` : t('السرعة غير معروفة', 'speed unknown')}${here.kmh !== null && here.kmh > limit ? ` • ${t('فوق الحد', 'over the limit')}` : ''}${here.heading !== null ? ` • ${t('الاتجاه', 'heading')} ${here.heading}°` : ''}${here.held && now < end ? ` • ${t('لا إشارة في هذه اللحظة', 'no signal at this moment')}` : ''}` : ''}</p>
        <input type="range" min={start} max={end} step={1000} value={Math.min(Math.max(now, start), end)} aria-label={t('موضع الحافلة في الرحلة', 'Where the bus is in the trip')} aria-valuetext={secondsText(now)} onChange={(event) => seek(Number(event.target.value))}/>
        {gaps.length > 0 && <p className="bus-meta">{t(`انقطعت الإشارة ${gaps.length} مرة`, `The signal was lost ${gaps.length} time(s)`)}: {gaps.slice(0, 5).map((gap) => `${secondsText(gap.from)}–${secondsText(gap.to)}`).join('، ')}{gaps.length > 5 ? '…' : ''}</p>}
      </div>}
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
