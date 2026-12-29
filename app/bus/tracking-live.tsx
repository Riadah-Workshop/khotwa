'use client';
// «الآن» (docs/SCHOOL-BUS.md, «Tracking, history and safe driving» and «The path, second by second»): the open trips of the school on the map, who drives each, how fast, and how safely
// the trip has been driven so far. It asks again every ten seconds while the page is on screen. Selecting a trip follows it: the path it has taken, second by second, is drawn and the
// bus moves with the newest point (asked again every three seconds), and what was found on the trip is marked.
import {useEffect, useMemo, useState} from 'react';
import {Bus, Gauge, MapPin, RefreshCw, Save, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import BusMap from './bus-map';
import {busPost, trackGet} from './bus-api';
import {FoundBadges, ScoreBadge, ScoreHelp} from './tracking-parts';
import {useTripSamples} from './use-samples';
import type {LiveSafe, Replay} from '../../lib/bus-tracking';
import {SAFETY, KIND_TEXT} from '../../lib/bus-safety';
import {drawn} from '../../lib/bus-playback';
import {say, timeText} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import {agoText, mapLink} from '../../lib/bus-places';

export default function TrackingLive({language, endpoint, canSetLimit, onLimit}: {language: Language; endpoint: string; canSetLimit: boolean; onLimit?: (limitKmh: number) => void}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState<LiveSafe[] | null>(null);
  const [limit, setLimit] = useState<number>(SAFETY.defaultLimitKmh);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState('');
  const [replay, setReplay] = useState<Replay | null>(null);

  useEffect(() => {
    let alive = true;
    trackGet<{live: LiveSafe[]; limitKmh: number}>(endpoint, 'live').then((answer) => {
      if (!alive) return;
      if (answer.ok && answer.json) { setLive(answer.json.live); setLimit(answer.json.limitKmh); onLimit?.(answer.json.limitKmh); setError(''); }
      else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, endpoint]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 10_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    trackGet<{replay: Replay}>(endpoint, 'replay', {trip: selected}).then((answer) => { if (alive && answer.ok && answer.json) setReplay(answer.json.replay); });
    return () => { alive = false; };
  }, [selected, tick, endpoint]);

  const current = live?.find((entry) => entry.tripId === selected) ?? null;
  const shown = current && replay?.trip.tripId === selected ? replay : null;
  // The selected trip is followed point by point (a trip that has no detailed path yet keeps the thinned one).
  const fine = useTripSamples(endpoint, selected, Boolean(shown?.detailed), 3);
  const newest = fine.samples.length > 1 ? fine.samples[fine.samples.length - 1] : null;
  const trail = useMemo(() => (fine.samples.length > 1 ? drawn(fine.samples) : shown?.points ?? []), [fine.samples, shown]);
  const buses = useMemo(() => (live ?? []).filter((entry) => entry.position).map((entry) => {
    // The newest point of the followed trip replaces the position of the list when it is newer (the list is asked for every ten seconds).
    const here = entry.tripId === selected && newest && newest.at >= Date.parse(entry.position!.at) ? newest : null;
    return {id: entry.tripId, label: `${entry.busName} • ${entry.routeName}`, lat: here ? here.lat : entry.position!.lat, lng: here ? here.lng : entry.position!.lng, stale: here ? false : entry.position!.stale};
  }), [live, selected, newest]);
  const events = useMemo(() => (shown?.events ?? []).filter((event) => event.kind !== 'gap').map((event, index) => ({
    id: `event-${index}`, label: KIND_TEXT[event.kind][en ? 'en' : 'ar'], lat: event.lat, lng: event.lng, severe: event.severity === 'severe',
  })), [shown, en]);

  async function saveLimit() {
    const value = Number(draft);
    setNotice(''); setError('');
    if (!Number.isInteger(value) || value < SAFETY.minLimitKmh || value > SAFETY.maxLimitKmh) { setError(t(`اكتب رقمًا صحيحًا بين ${SAFETY.minLimitKmh} و${SAFETY.maxLimitKmh}.`, `Enter a whole number from ${SAFETY.minLimitKmh} to ${SAFETY.maxLimitKmh}.`)); return; }
    const answer = await busPost<{limitKmh: number}>({op: 'set-speed-limit', limitKmh: value});
    if (!answer.ok) { setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error); return; }
    setLimit(value); setDraft(''); onLimit?.(value);
    setNotice(t('حُفظ حدّ السرعة. يسري على الرحلات التي تُغلق بعد الآن.', 'The speed limit was saved. It applies to trips that close from now on.'));
  }

  return <Card tone="blue" icon={<Gauge size={18}/>} title={t('أين الحافلات الآن وكيف تُقاد', 'Where the buses are and how they are driven')}
    description={t('الرحلات المفتوحة فقط، ويتجدد الموقع كل عشر ثوانٍ. اختر رحلة لتتابعها: يُرسم مسارها بالثانية وتتحرك الحافلة مع كل نقطة جديدة، وتظهر ملاحظات القيادة حتى الآن.', 'Open trips only; the position refreshes every ten seconds. Select a trip to follow it: its path is drawn second by second, the bus moves with every new point, and what was found so far is marked.')}>
    <div className="kx-btn-row">
      <button type="button" className="kx-btn" onClick={() => setTick((n) => n + 1)}><RefreshCw size={18}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
      {current?.position && <a className="kx-btn" href={mapLink(current.position)} target="_blank" rel="noopener noreferrer"><MapPin size={18}/><span className="kx-btn-text">{t('فتح الموقع في الخرائط', 'Open in Maps')}</span></a>}
    </div>
    <p className="bus-meta">{t(`حدّ السرعة المعتمد: ${limit} كم/س.`, `Speed limit in use: ${limit} km/h.`)}{!canSetLimit && ` ${t('يضبطه مدير النقل المدرسي.', 'The transport manager sets it.')}`}</p>
    {canSetLimit && <div className="trk-limit">
      <label className="kx-field">{t('تغيير حدّ السرعة (كم/س)', 'Change the speed limit (km/h)')}
        <input className="kx-input" type="number" inputMode="numeric" min={SAFETY.minLimitKmh} max={SAFETY.maxLimitKmh} step={1} value={draft} placeholder={String(limit)} onChange={(event) => setDraft(event.target.value)}/>
      </label>
      <button type="button" className="kx-btn" disabled={!draft} onClick={() => { void saveLimit(); }}><Save size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
    </div>}
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {notice && <Notice tone="green" role="status">{notice}</Notice>}
    {live && live.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد رحلات مفتوحة الآن.', 'No trip is open right now.')}</Empty>}
    {(buses.length > 0 || trail.length > 0) && <BusMap language={language} fitKey={`${selected}|${buses.length}`} buses={buses} trail={trail} events={events} selectedId={selected || null} onSelect={(id) => { if (!id?.startsWith('event-')) setSelected(id ?? ''); }}/>}
    {live && live.length > 0 && <ul className="bus-list">
      {live.map((entry) => {
        const position = entry.position;
        const speeding = !!entry.safety?.speeding;
        const state = !position ? {tone: 'red' as const, text: t('لم يصل موقع بعد: تأكد أن هاتف السائق مفتوح على الرحلة', 'No point yet: check that the driver\'s phone has the trip open')}
          : position.stale ? {tone: 'amber' as const, text: `${t('لا يتحدّث', 'Not updating')} • ${agoText(position.ageSec, en)}`}
            : {tone: speeding ? 'red' as const : 'green' as const, text: `${position.speedKmh !== null ? `${Math.round(position.speedKmh)} ${t('كم/س', 'km/h')} • ` : ''}${agoText(position.ageSec, en)}${speeding ? ` • ${t('فوق الحد', 'over the limit')}` : ''}`};
        return <li key={entry.tripId} className="bus-row" data-status={entry.tripId === selected ? 'on_bus' : undefined}>
          <div>
            <span className="bus-name">{entry.busName} • {entry.routeName}</span>
            <span className="bus-sub">{entry.driver ? entry.driver.name : t('السائق غير محدد', 'Driver not identified')} • {say(DIRECTION_LABELS[entry.direction], language)} • {t('بدأت', 'started')} {timeText(entry.startedAt)}</span>
            <div className="trk-chips">
              {entry.safety ? <><ScoreBadge score={entry.safety.score} band={entry.safety.band} language={language}/><FoundBadges language={language} found={{overspeed: entry.safety.counts.overspeed, severeOverspeed: entry.safety.counts.severeOverspeed, sudden: entry.safety.counts.suddenBrake + entry.safety.counts.suddenAccel, unplannedStop: entry.safety.counts.unplannedStop, gap: entry.safety.counts.gap}}/></> : <Badge tone="slate">{t('لا تقييم', 'Not scored')}</Badge>}
            </div>
          </div>
          <div className="bus-actions">
            <Badge tone={state.tone}>{state.text}</Badge>
            <button type="button" className="kx-btn is-small" aria-pressed={entry.tripId === selected} onClick={() => { setReplay(null); setSelected(entry.tripId === selected ? '' : entry.tripId); }}><MapPin size={16}/><span className="kx-btn-text">{t('تحديد', 'Select')}</span></button>
          </div>
        </li>;
      })}
    </ul>}
    <ScoreHelp language={language} limitKmh={limit}/>
  </Card>;
}
