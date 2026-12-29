'use client';
// One trip of a bus, as the people on it and the office see it (docs/SCHOOL-BUS.md). The driver and the escort run it: arrive at a stop, scan the children's cards with the
// camera, enter a child by hand with a reason when the card or the camera fails, scan the sticker behind the bus, close. The operator sees the same trip and may enter, skip
// or take back a row, but cannot start, scan or close (`canRun` is false). A scan made with no signal is kept on the phone and sent when the signal returns.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AlarmClock, Ban, Check, Flag, MapPin, RefreshCw, ScanLine, Search, ShieldCheck, Undo2, UserPlus, Wrench, WifiOff, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Badge, Card, Empty, Notice, Stat} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {ActionMenu} from '../ui/action-menu';
import BusMap from './bus-map';
import BusScanner from './bus-scanner';
import {useBusTracker} from './bus-tracker';
import {busGet, busPost, currentPlace, newRequestId} from './bus-api';
import type {TripOut} from './bus-types';
import {
  CLOSE_PROBLEM_LABELS, DUE_LABELS, QUEUE_KEY, STATUS_LABELS, STATUS_TONE, WISH_LABELS, addToQueue, dropFromQueue, eventText, groupByStop, headCounts, nextStop, readQueue, say, scanSummary, splitStale, timeText,
  writeQueue,
} from '../../lib/bus-client';
import type {Language, QueuedScan} from '../../lib/bus-client';
import {DIRECTION_LABELS, MANUAL_REASONS, REASON_LABELS, SKIP_REASONS, VOID_REASONS, reasonText} from '../../lib/bus-rules';
import type {ScanWish} from '../../lib/bus-rules';
import {directionsLink} from '../../lib/bus-places';

type Written = {trip: TripOut; duplicate?: boolean; /** The card was shown on a bus that is not this child's. */ wrongBus?: {studentName: string}; event: {kind: 'board' | 'alight' | 'skip' | 'void'; studentName: string; stopName: string}};
type Form = {kind: 'manual' | 'skip' | 'void'; title: string; studentId: string; eventId: string; wish: 'board' | 'alight'};
type Found = {id: string; name: string; grade: string; classroom: string};
type Line = {tone: 'green' | 'amber' | 'red'; text: string};
type Homes = Record<string, {lat: number; lng: number; label: string}>;

const WISH_KEY = 'khotwa:bus-scan-wish';
const loadQueue = (): QueuedScan[] => { try { return readQueue(localStorage.getItem(QUEUE_KEY)); } catch { return []; } };
const saveQueue = (queue: readonly QueuedScan[]) => { try { localStorage.setItem(QUEUE_KEY, writeQueue(queue)); } catch { /* storage blocked: the scans stay in memory only */ } };
const buzz = (pattern: number | number[]) => { try { navigator.vibrate?.(pattern); } catch { /* not every phone vibrates */ } };

export default function TripPanel({tripId, language, canRun, onBack}: {tripId: string; language: Language; canRun: boolean; onBack: () => void}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const {ask, node: askNode} = useAsk();
  const [trip, setTrip] = useState<TripOut | null>(null);
  const [homes, setHomes] = useState<Homes>({});
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [wish, setWish] = useState<ScanWish>('toggle');
  const [line, setLine] = useState<Line | null>(null);
  const [placing, setPlacing] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [stopName, setStopName] = useState('');
  const [queued, setQueued] = useState(0);
  const [rejected, setRejected] = useState<string[]>([]);
  // Children the driver said «he stays with me» for: only this screen forgets them (the school's alert stays until a person settles it).
  const [staying, setStaying] = useState<string[]>([]);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const flushing = useRef(false);
  const open = trip?.status === 'open';
  // A bus the operator set to fixed readers takes its children from them; this phone then keeps its camera for the sticker behind the bus and for putting a child on a stop.
  const readers = trip?.readBy === 'readers';
  // The crew's phone tells the school where the bus is while the trip is open and this page is open.
  const tracker = useBusTracker(tripId, canRun && open);
  // When the last child is accounted for the driver's phone buzzes once (and the banner below says so): he is told it is all counted without looking at the screen.
  const accounted = !!trip?.allAccounted;
  const wasAccounted = useRef(false);
  useEffect(() => {
    // The kind of scan chosen last time on this phone (automatic: in, then out, in turn) is read after the first paint; the state is set from a callback, not inside the effect body.
    let live = true;
    void Promise.resolve().then(() => {
      try { const saved = localStorage.getItem(WISH_KEY); if (live && (saved === 'toggle' || saved === 'board' || saved === 'alight')) setWish(saved); } catch { /* storage blocked: automatic */ }
    });
    return () => { live = false; };
  }, []);
  function chooseWish(value: ScanWish) {
    setWish(value);
    try { localStorage.setItem(WISH_KEY, value); } catch { /* the choice lasts until reload */ }
  }
  useEffect(() => {
    if (accounted && !wasAccounted.current && canRun && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([200, 100, 200]);
    wasAccounted.current = accounted;
  }, [accounted, canRun]);

  // A child on a bus that is not his: the phone buzzes three times when one appears, so the driver looks at the screen before the bus moves.
  const wrongIds = (trip?.wrong ?? []).map((item) => item.eventId).join(',');
  const seenWrong = useRef(new Set<string>());
  useEffect(() => {
    let fresh = false;
    for (const id of wrongIds.split(',').filter(Boolean)) if (!seenWrong.current.has(id)) { seenWrong.current.add(id); fresh = true; }
    if (fresh && canRun) buzz([300, 120, 300, 120, 300]);
  }, [wrongIds, canRun]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  // The trip, asked again every twenty seconds while it is open: the three-minute reminders are worked out from the clock when it is read, and a colleague's rows show up.
  useEffect(() => {
    let live = true;
    busGet<{trip: TripOut; homes?: Homes}>(`?trip=${encodeURIComponent(tripId)}`).then((answer) => {
      if (!live) return;
      if (answer.json?.trip) { setTrip(answer.json.trip); setHomes(answer.json.homes ?? {}); setLoadError(''); } else setLoadError(answer.network ? t('لا يوجد اتصال. تُعرض آخر بيانات وصلت.', 'No connection. The last data received is shown.') : answer.error);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // The wording depends on the language only; changing it must not re-ask the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, tick]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 20_000);
    return () => clearInterval(timer);
  }, []);

  /** One scan to the server: sent (and counted), kept (no signal), or refused (said so, not kept). */
  const sendScan = useCallback(async (item: QueuedScan): Promise<{state: 'sent'; written: Written} | {state: 'kept'} | {state: 'refused'; message: string}> => {
    const answer = await busPost<Written>({op: 'scan', tripId: item.tripId, code: item.code, wish: item.wish, requestId: item.requestId, deviceAt: item.deviceAt, ...(item.stopId ? {stopId: item.stopId} : {})});
    if (answer.network) return {state: 'kept'};
    if (answer.ok && answer.json) return {state: 'sent', written: answer.json};
    return {state: 'refused', message: answer.error};
  }, []);

  /** Send what the phone kept while it had no signal, oldest first; stop at the first lost connection. */
  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      const all = loadQueue();
      if (!all.length) { setQueued(0); return; }
      const {fresh, stale} = splitStale(all, Date.now());
      let remaining = all;
      const notes: string[] = [];
      for (const item of stale) { remaining = dropFromQueue(remaining, item.requestId); notes.push(t('تجاوز مسح محفوظ عمره يومًا فلم يُرسل.', 'A saved scan was more than a day old and was not sent.')); }
      for (const item of fresh) {
        const outcome = await sendScan(item);
        if (outcome.state === 'kept') break;
        remaining = dropFromQueue(remaining, item.requestId);
        if (outcome.state === 'refused') notes.push(outcome.message);
        else if (item.tripId === tripId) setTrip(outcome.written.trip);
      }
      saveQueue(remaining);
      setQueued(remaining.length);
      if (notes.length) setRejected((previous) => [...previous, ...notes].slice(-5));
    } finally {
      flushing.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendScan, tripId]);
  useEffect(() => {
    void Promise.resolve().then(flush);
  }, [flush, tick]);
  useEffect(() => {
    const online = () => { void flush(); };
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [flush]);

  /** A step of the trip that is not a scan; shows the answer or the reason it was refused. */
  async function step(body: Record<string, unknown>, id: string, done?: string): Promise<Written | null> {
    setBusy(id); setError('');
    const answer = await busPost<Written & {trip: TripOut}>({tripId, ...body});
    setBusy('');
    if (answer.json?.trip) setTrip(answer.json.trip);
    if (!answer.ok) { setError(answer.network ? t('لا يوجد اتصال. حاول عند عودة الإنترنت.', 'No connection. Try again when the signal returns.') : answer.error); return null; }
    if (done) setLine({tone: 'green', text: done});
    return answer.json;
  }

  // ---- scanning -----------------------------------------------------------------------------------------------------------------------------

  async function handleCode(code: string) {
    if (!trip || !open) return;
    if (placing) {
      const answer = await busPost<{student: {name: string}}>({op: 'set-rider', routeId: trip.routeId, stopId: placing, code});
      if (answer.ok && answer.json) { setLine({tone: 'green', text: t(`أُضيف ${answer.json.student.name} إلى المحطة. يظهر في رحلات الغد.`, `${answer.json.student.name} was put on the stop. He shows in tomorrow's trips.`)}); buzz(60); } else { setLine({tone: 'red', text: answer.error}); buzz([200, 100, 200]); }
      return;
    }
    if (code.startsWith('KR1.')) {
      const done = await step({op: 'rear-check', code}, 'rear');
      if (done) { setLine({tone: 'green', text: t('تم مسح ملصق مؤخرة الحافلة.', 'The sticker behind the bus was scanned.')}); buzz(60); } else buzz([200, 100, 200]);
      return;
    }
    if (readers) {
      setLine({tone: 'amber', text: t('هذه الحافلة تقرأ الطلاب بأجهزة قراءة ثابتة، فلا يُسجَّل المسح بجوالك. إن تعطل الجهاز فاستعمل الصعود أو النزول اليدوي من قائمة الطالب.', 'This bus reads the children with fixed readers, so a scan on your phone is not recorded. If a reader breaks, use boarding or leaving by hand from the child\'s menu.')});
      buzz([200, 100, 200]);
      return;
    }
    const item: QueuedScan = {requestId: newRequestId(), tripId, code, wish, stopId: '', deviceAt: new Date().toISOString()};
    const outcome = await sendScan(item);
    if (outcome.state === 'kept') {
      const next = addToQueue(loadQueue(), item);
      saveQueue(next);
      setQueued(next.length);
      setLine({tone: 'amber', text: t('لا يوجد اتصال: حُفظ المسح على الهاتف وسيُرسل عند عودة الإنترنت.', 'No connection: the scan is kept on the phone and will be sent when the signal returns.')});
      buzz([80, 60, 80]);
    } else if (outcome.state === 'sent') {
      setTrip(outcome.written.trip);
      if (outcome.written.wrongBus) {
        // He is on the list of another bus: said at once and in red, with the banner above the camera telling where he belongs.
        setLine({tone: 'red', text: t(`${outcome.written.wrongBus.studentName}: هذا الطالب ليس من مسارك.`, `${outcome.written.wrongBus.studentName}: this child is not on your route.`)});
        buzz([300, 120, 300, 120, 300]);
      } else {
        setLine({tone: outcome.written.duplicate ? 'amber' : 'green', text: scanSummary({duplicate: outcome.written.duplicate, event: outcome.written.event}, language)});
        buzz(outcome.written.duplicate ? [60, 40, 60] : 60);
      }
    } else {
      setLine({tone: 'red', text: outcome.message});
      buzz([200, 100, 200]);
    }
  }
  // One scan is finished before the next starts, so two children shown at the door one after the other are written in the order they came.
  const onCode = (code: string) => { chain.current = chain.current.then(() => handleCode(code)); };

  // ---- the steps ----------------------------------------------------------------------------------------------------------------------------

  async function arrive(stop: TripOut['stops'][number]) {
    // A stop's place is taken once, from the phone, the first time the bus reaches it; after that nothing about where the bus is is asked.
    const place = stop.lat === null ? await currentPlace() : null;
    await step({op: 'arrive', stopId: stop.id, ...(place ?? {})}, `arrive-${stop.id}`, t(`وصلت الحافلة إلى ${stop.name}.`, `The bus reached ${stop.name}.`));
  }
  function startForm(next: Form) { setForm(next); setReason(''); setNote(''); setError(''); }
  async function submitForm() {
    if (!form) return;
    const body = form.kind === 'void'
      ? {op: 'void', eventId: form.eventId, reason, note}
      : {op: form.kind, studentId: form.studentId, reason, note, ...(form.kind === 'manual' ? {wish: form.wish} : {})};
    const done = await step({...body, requestId: newRequestId()}, 'form', t('تم الحفظ.', 'Saved.'));
    if (done) setForm(null);
  }
  /** The child on the wrong bus was taken off: the row is taken back with its reason, and his parent is told he is off the bus. */
  async function takeOff(eventId: string, name: string) {
    await step({op: 'void', eventId, reason: 'wrong_bus', note: '', requestId: newRequestId()}, `off-${eventId}`, t(`أُنزل ${name} من الحافلة، وأُبلغ ولي أمره.`, `${name} was taken off the bus and his parent was told.`));
  }
  /** The bus broke down: the parents of the children still waiting or on board are told that a replacement is on its way. Asked first, because it tells every one of them. */
  function reportBreakdown() {
    ask({
      message: t('الإبلاغ عن تعطّل الباص؟ سيصل إشعار إلى أولياء أمور الطلاب الذين لم ينزلوا بعد، وتُبلَّغ إدارة النقل.', 'Report that the bus broke down? The parents of the children who have not got off are told, and so is the transport office.'),
      yes: t('نعم، تعطّل الباص', 'Yes, it broke down'), no: t('لا', 'No'), danger: true,
      run: () => { void step({op: 'breakdown'}, 'breakdown', t('أُبلغ عن التعطل وأُشعر أولياء الأمور.', 'The breakdown was reported and the parents were told.')); },
    });
  }
  async function closeTrip() {
    const answer = await busPost<{trip: TripOut}>({op: 'close', tripId});
    if (answer.json?.trip) setTrip(answer.json.trip);
    if (!answer.ok) { setError(answer.error); buzz([200, 100, 200]); return; }
    setLine({tone: 'green', text: t('أُغلقت الرحلة.', 'The trip is closed.')});
    onBack();
  }
  async function search() {
    const answer = await busPost<{students: Found[]}>({op: 'find', tripId, q: query});
    setFound(answer.json?.students ?? []);
    if (!answer.ok) setError(answer.error);
  }
  async function addStop() {
    if (!trip || !stopName.trim()) return;
    const place = await currentPlace();
    const answer = await busPost<{id: string}>({op: 'save-stop', routeId: trip.routeId, name: stopName, plannedTime: '', ...(place ?? {})});
    if (answer.ok) { setStopName(''); setLine({tone: 'green', text: t('أُضيفت المحطة إلى المسار. تظهر في رحلات الغد.', 'The stop was added to the route. It shows in tomorrow\'s trips.')}); } else setError(answer.error);
  }

  const groups = useMemo(() => (trip ? groupByStop(trip) : []), [trip]);
  // The map: the stops that have a place, and the places of the children still to be picked up (the ones their parents put on the map).
  const mapStops = useMemo(() => (trip?.stops ?? []).filter((stop) => stop.lat !== null && stop.lng !== null).map((stop) => ({id: stop.id, label: stop.name, lat: stop.lat as number, lng: stop.lng as number})), [trip]);
  const mapHomes = useMemo(() => (trip?.riders ?? []).filter((rider) => rider.status === 'pending' && homes[rider.studentId]).map((rider) => ({id: rider.studentId, label: rider.name, lat: homes[rider.studentId].lat, lng: homes[rider.studentId].lng})), [trip, homes]);
  const counts = trip ? headCounts(trip) : null;
  const upcoming = trip ? nextStop(trip) : null;
  const dueIds = useMemo(() => new Set((trip?.due ?? []).map((item) => item.studentId)), [trip]);
  const reasons: readonly string[] = form?.kind === 'skip' ? SKIP_REASONS : form?.kind === 'void' ? VOID_REASONS : MANUAL_REASONS;
  const formReady = !!reason && (reason !== 'other' || note.trim().length >= 3);

  if (!trip) {
    return <>
      <button type="button" className="kx-btn" onClick={onBack}><X size={18}/><span className="kx-btn-text">{t('رجوع', 'Back')}</span></button>
      {loading ? <Empty icon={<RefreshCw size={24}/>}>{t('جارٍ تحميل الرحلة…', 'Loading the trip…')}</Empty> : <Notice tone="red" icon={<X size={18}/>} role="alert">{loadError || t('تعذر تحميل الرحلة.', 'Could not load the trip.')}</Notice>}
    </>;
  }

  return <>
    {askNode}
    <div className="kx-btn-row no-print">
      <button type="button" className="kx-btn" onClick={onBack}><X size={18}/><span className="kx-btn-text">{t('رجوع', 'Back')}</span></button>
      <button type="button" className="kx-btn" onClick={reload} disabled={loading}><RefreshCw size={18} className={loading ? 'kx-spin' : undefined}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
      <Badge tone={open ? 'green' : 'slate'}>{open ? t('الرحلة مفتوحة', 'Open') : t('أُغلقت', 'Closed')}</Badge>
      <Badge tone="blue">{say(DIRECTION_LABELS[trip.direction], language)}</Badge>
    </div>
    <Card tone="green" icon={<Flag size={18}/>} title={`${trip.busName} • ${trip.routeName}`}
      description={t(`بدأت ${timeText(trip.startedAt)} بواسطة ${trip.startedByName}`, `Started ${timeText(trip.startedAt)} by ${trip.startedByName}`)}>
      {counts && <div className="kx-grid cols-4 keep-2">
        <Stat icon={<Check size={22}/>} tone="green" label={t('في الحافلة', 'On the bus')} value={counts.onBus}/>
        <Stat icon={<AlarmClock size={22}/>} tone="amber" label={t('لم يصعدوا', 'Not on yet')} value={counts.pending}/>
        <Stat icon={<MapPin size={22}/>} tone="blue" label={t('نزلوا', 'Got off')} value={counts.off}/>
        <Stat icon={<UserPlus size={22}/>} tone="slate" label={t('لا يركبون اليوم', 'Not riding')} value={counts.skipped}/>
      </div>}
    </Card>

    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {loadError && <Notice tone="amber" icon={<WifiOff size={18}/>} role="status">{loadError}</Notice>}
    {queued > 0 && <Notice tone="amber" icon={<WifiOff size={18}/>} role="status">{t(`${queued} تسجيلات محفوظة على الهاتف بانتظار الاتصال. لا تغلق الصفحة.`, `${queued} scans are kept on the phone waiting for a signal. Do not close the page.`)}</Notice>}
    {rejected.map((message, index) => <Notice key={`${index}-${message}`} tone="red" icon={<X size={18}/>} role="alert">{message}</Notice>)}

    {open && (trip.wrong ?? []).filter((item) => !staying.includes(item.eventId)).map((item) => <Notice key={item.eventId} tone="red" icon={<Ban size={18}/>} role="alert" title={t('هذا الطالب ليس من مسارك', 'This child is not on your route')}>
      <p><strong>{item.studentName}</strong>{' — '}{item.routes.length
        ? t(`مساره الصحيح: ${item.routes.map((route) => `${route.busName} / ${route.routeName}`).join('، ')}. أنزله قبل أن تتحرك الحافلة.`, `His own route: ${item.routes.map((route) => `${route.busName} / ${route.routeName}`).join(', ')}. Take him off before the bus moves.`)
        : t('ليس له مسار مسجّل. أنزله قبل أن تتحرك الحافلة.', 'He has no route on record. Take him off before the bus moves.')}</p>
      <p className="bus-meta">{t('أُبلغت إدارة النقل وولي أمره.', 'The transport office and his parent have been told.')}</p>
      <div className="kx-btn-row">
        <button type="button" className="kx-btn is-solid" data-tone="red" disabled={!!busy} onClick={() => { void takeOff(item.eventId, item.studentName); }}><Ban size={18}/><span className="kx-btn-text">{t('أنزلته', 'I took him off')}</span></button>
        <button type="button" className="kx-btn" onClick={() => setStaying((previous) => [...previous, item.eventId])}><Check size={18}/><span className="kx-btn-text">{t('سيبقى معي', 'He stays with me')}</span></button>
      </div>
    </Notice>)}
    {open && trip.breakdownAt && <Notice tone="red" icon={<Wrench size={18}/>} role="alert" title={t('أُبلغ عن تعطّل الباص', 'The bus breakdown was reported')}>
      {t(`الساعة ${timeText(trip.breakdownAt)} بواسطة ${trip.breakdownByName}. أُشعر أولياء أمور الطلاب الذين لم ينزلوا، وجارٍ إرسال بديل.`, `At ${timeText(trip.breakdownAt)} by ${trip.breakdownByName}. The parents of the children who have not got off were told, and a replacement is on its way.`)}
    </Notice>}

    {canRun && open && tracker.state === 'denied' && <Notice tone="red" icon={<MapPin size={18}/>} role="alert" title={t('موقع الهاتف غير مسموح', 'Location is not allowed')}>
      {t('المدرسة وأولياء الأمور لا يرون مكان الحافلة. اسمح بالموقع لهذا الموقع من إعدادات المتصفح ثم أعد تحميل الصفحة.', 'The school and the parents cannot see where the bus is. Allow location for this site in the browser settings, then reload the page.')}
    </Notice>}
    {canRun && open && tracker.state === 'unsupported' && <Notice tone="amber" icon={<MapPin size={18}/>} role="status">{t('هذا المتصفح لا يرسل الموقع. استخدم تطبيق خطوة على الآيفون أو متصفحًا آخر.', 'This browser cannot send the position. Use the Khotwa iPhone app or another browser.')}</Notice>}
    {canRun && open && tracker.state === 'offline' && <Notice tone="amber" icon={<WifiOff size={18}/>} role="status">{t('تعذر إرسال موقع الحافلة لانقطاع الإنترنت. يستأنف تلقائيًا.', 'The bus\'s position could not be sent: no signal. It resumes by itself.')}</Notice>}
    {canRun && open && tracker.state === 'sending' && <p className="bus-meta"><MapPin size={14}/> {t('موقع الحافلة يصل إلى المدرسة الآن. أبقِ هذه الصفحة مفتوحة أثناء الرحلة.', 'The bus\'s position is reaching the school. Keep this page open during the trip.')}</p>}
    {open && trip.allAccounted && <Notice tone="green" icon={<Check size={18}/>} role="status" title={t('تم حصر جميع الطلاب', 'Every child is accounted for')}>
      {t(`${trip.counts.onBus + trip.counts.off} من ${trip.counts.riders} في الحافلة${trip.counts.skipped ? `، و${trip.counts.skipped} لا يركبون اليوم` : ''}.`, `${trip.counts.onBus + trip.counts.off} of ${trip.counts.riders} are on the bus${trip.counts.skipped ? `, ${trip.counts.skipped} not riding today` : ''}.`)}
    </Notice>}
    {open && trip.due.length > 0 && <Notice tone="amber" icon={<AlarmClock size={18}/>} title={t('نبّه هؤلاء الطلاب', 'Remind these children')} role="status">
      <ul className="bus-list">
        {trip.due.map((item) => <li key={item.studentId} className="bus-row" data-due="true">
          <div><span className="bus-name">{item.name}</span><span className="bus-sub">{item.stopName} • {say(DUE_LABELS[item.need], language)}</span></div>
          <div className="bus-actions">
            <button type="button" className="kx-btn is-small" onClick={() => startForm({kind: 'manual', title: item.name, studentId: item.studentId, eventId: '', wish: item.need})}><Check size={16}/><span className="kx-btn-text">{item.need === 'board' ? t('دخول يدوي', 'Enter by hand') : t('نزول يدوي', 'Leave by hand')}</span></button>
            {item.need === 'board' && <button type="button" className="kx-btn is-small" onClick={() => startForm({kind: 'skip', title: item.name, studentId: item.studentId, eventId: '', wish: 'board'})}><X size={16}/><span className="kx-btn-text">{t('لا يركب اليوم', 'Not riding today')}</span></button>}
          </div>
        </li>)}
      </ul>
    </Notice>}

    {form && <Card tone="amber" icon={<ShieldCheck size={18}/>} title={form.title}
      description={form.kind === 'void' ? t('إلغاء تسجيل خاطئ. يبقى الأصل في السجل مع علامة الإلغاء.', 'Take a wrong row back. The original stays in the log, marked.') : form.kind === 'skip' ? t('لا يركب اليوم: يحلّ محل المسح ليُغلق كشف الرحلة.', 'Not riding today: takes the place of a scan so the trip can close.') : t('تسجيل يدوي: يصل ولي الأمر الإشعار نفسه، ويُسجَّل السبب باسمك.', 'Entered by hand: the parent gets the same notice, and the reason is recorded under your name.')}>
      <div className="bus-form">
        <label className="kx-field">{t('السبب', 'Reason')}
          <select className="kx-select" value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="">{t('اختر السبب', 'Choose the reason')}</option>
            {reasons.map((code) => <option key={code} value={code}>{say(REASON_LABELS[code], language)}</option>)}
          </select>
        </label>
        {reason === 'other' && <label className="kx-field">{t('اكتب السبب (ثلاثة أحرف على الأقل)', 'Write the reason (three letters at least)')}<input className="kx-input" value={note} maxLength={120} onChange={(event) => setNote(event.target.value)}/></label>}
        <div className="kx-btn-row">
          <button type="button" className="kx-btn is-solid" disabled={!formReady || !!busy} onClick={() => { void submitForm(); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
          <button type="button" className="kx-btn" onClick={() => setForm(null)}><X size={18}/><span className="kx-btn-text">{t('إلغاء', 'Cancel')}</span></button>
        </div>
      </div>
    </Card>}

    {canRun && open && <Card tone="blue" icon={<ScanLine size={18}/>} title={placing ? t('أضف طالبًا إلى المحطة', 'Put a child on the stop') : readers ? t('ملصق مؤخرة الحافلة', 'The sticker behind the bus') : t('امسح البطاقة', 'Scan the card')}
      description={placing ? t('امسح بطاقة الطالب ليُضاف إلى هذه المحطة في المسار.', 'Scan the child\'s card to put him on this stop of the route.') : readers ? t('هذه الحافلة تقرأ الطلاب بأجهزة قراءة ثابتة، فيُسجَّل صعود الطالب ونزوله منها. كاميرا جوالك لملصق المؤخرة في آخر الرحلة. وإن تعطل جهاز فاستعمل الصعود أو النزول اليدوي من قائمة الطالب.', 'This bus reads the children with fixed readers, so each child\'s boarding and leaving comes from them. Your phone\'s camera is for the sticker behind the bus at the end. If a reader breaks, use boarding or leaving by hand from the child\'s menu.') : t('اقرأ بطاقة الطالب (رمز QR، أو باركود المدرسة إن فعّله مدير العمليات) بالكاميرا أو بقارئ خارجي. في آخر الرحلة امسح الملصق خلف الحافلة.', 'Read the child\'s card (the QR, or the school barcode if the operations manager switched it on) with the camera or an external reader. At the end, scan the sticker behind the bus.')}>
      {!placing && !readers && <div className="bus-seg" role="group" aria-label={t('نوع المسح', 'Kind of scan')}>
        {(['toggle', 'board', 'alight'] as const).map((value) => <button key={value} type="button" className="kx-btn" aria-pressed={wish === value} onClick={() => chooseWish(value)}>{say(WISH_LABELS[value], language)}</button>)}
      </div>}
      {!placing && !readers && <p className="bus-meta">{wish === 'toggle'
        ? t('تلقائي: أول مسح للطالب دخول، والمسح التالي خروج، وهكذا بالتناوب (صباحًا صعوده ثم نزوله عند المدرسة).', 'Automatic: a child\'s first scan is in, the next is out, and so on in turn (in the morning he boards, then leaves at the school).')
        : wish === 'board' ? t('صعود فقط: كل مسح يسجّل صعود الطالب.', 'Boarding only: every scan records the child getting on.')
        : t('نزول فقط: كل مسح يسجّل نزول الطالب.', 'Leaving only: every scan records the child getting off.')}</p>}
      <BusScanner language={language} onCode={onCode} paused={false} hint={readers && !placing ? t('يقرأ ملصق المؤخرة تلقائيًا.', 'Reads the sticker behind the bus by itself.') : t('يقرأ البطاقة وملصق المؤخرة تلقائيًا.', 'Reads the card and the sticker behind the bus by itself.')}/>
      {placing && <button type="button" className="kx-btn" onClick={() => setPlacing('')}><X size={18}/><span className="kx-btn-text">{t('إنهاء الإضافة', 'Stop adding')}</span></button>}
      {line && <p className="bus-result" data-tone={line.tone} role="status" aria-live="polite">{line.text}</p>}
    </Card>}
    {!(canRun && open) && line && <p className="bus-result" data-tone={line.tone} role="status" aria-live="polite">{line.text}</p>}

    {open && (mapStops.length > 0 || mapHomes.length > 0 || tracker.last) && <Card tone="blue" icon={<MapPin size={18}/>} title={t('الخريطة', 'Map')}
      description={t('المحطات بالترتيب، وأماكن الطلاب الذين لم يصعدوا بعد (كما حدّدها أولياء أمورهم)، ومكانك.', 'The stops in order, the places of the children not yet picked up (as their parents set them), and where you are.')}>
      <BusMap language={language} fitKey={tripId} stops={mapStops} homes={mapHomes} buses={tracker.last ? [{id: 'me', label: t('أنت هنا', 'You are here'), lat: tracker.last.lat, lng: tracker.last.lng}] : []}/>
    </Card>}

    {groups.map((group) => {
      const stop = trip.stops.find((entry) => entry.id === group.stopId);
      const title = group.stopId === '#extras' ? t('طلاب ليسوا على القائمة', 'Children not on the list') : group.stopId === '' ? t('محطة لم تعد في المسار', 'A stop no longer on the route') : group.name;
      return <section key={group.stopId || 'loose'} aria-label={title}>
        <div className="bus-stophead">
          <span>{title}{stop?.arrivedAt && <span className="bus-sub">{t('وصلت', 'Reached')} {timeText(stop.arrivedAt)}</span>}</span>
          {canRun && open && stop && <span className="kx-btn-row">
            {!stop.arrivedAt && <button type="button" className="kx-btn is-small" data-tone={upcoming?.id === stop.id ? 'green' : undefined} disabled={!!busy} onClick={() => { void arrive(stop); }}><MapPin size={16}/><span className="kx-btn-text">{t('وصلنا', 'We arrived')}</span></button>}
            <button type="button" className="kx-btn is-small" onClick={() => setPlacing(stop.id)}><UserPlus size={16}/><span className="kx-btn-text">{t('أضف طالبًا', 'Add a child')}</span></button>
          </span>}
        </div>
        {group.riders.length === 0 ? <p className="bus-meta">{t('لا طلاب على هذه المحطة.', 'No children on this stop.')}</p> : <ul className="bus-list">
          {group.riders.map((rider) => <li key={rider.studentId} className="bus-row has-menu" data-status={rider.status} data-due={dueIds.has(rider.studentId)}>
            <div><span className="bus-name">{rider.name}</span><span className="bus-sub">{rider.grade} / {rider.classroom}{rider.lastAt && ` • ${timeText(rider.lastAt)}`}{rider.method === 'manual' && ` • ${t('يدويًا', 'by hand')}`}{!rider.onList && ` • ${t('ليس على القائمة', 'not on the list')}`}</span></div>
            <div className="bus-actions">
              <Badge tone={STATUS_TONE[rider.status]}>{say(STATUS_LABELS[rider.status], language)}</Badge>
              {open && <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${rider.name}`} actions={[
                {label: t('الاتجاهات إلى بيته', 'Directions to his home'), icon: <MapPin size={18}/>, hidden: rider.status !== 'pending' || !homes[rider.studentId], onSelect: () => { const home = homes[rider.studentId]; if (home) window.open(directionsLink(home), '_blank', 'noopener,noreferrer'); }},
                {label: t('صعود يدوي', 'Board by hand'), icon: <Check size={18}/>, hidden: rider.status !== 'pending' && rider.status !== 'off', onSelect: () => startForm({kind: 'manual', title: rider.name, studentId: rider.studentId, eventId: '', wish: 'board'})},
                {label: t('نزول يدوي', 'Leave by hand'), icon: <Check size={18}/>, hidden: rider.status !== 'on_bus', onSelect: () => startForm({kind: 'manual', title: rider.name, studentId: rider.studentId, eventId: '', wish: 'alight'})},
                {label: t('لا يركب اليوم', 'Not riding today'), icon: <X size={18}/>, tone: 'amber', hidden: rider.status !== 'pending', onSelect: () => startForm({kind: 'skip', title: rider.name, studentId: rider.studentId, eventId: '', wish: 'board'})},
              ]}/>}
            </div>
          </li>)}
        </ul>}
      </section>;
    })}

    {open && <Card tone="slate" icon={<Search size={18}/>} title={t('طالب بلا بطاقة وليس على القائمة', 'A child with no card who is not on the list')}
      description={t('ابحث بثلاثة أحرف من الاسم ثم أدخله يدويًا بسبب.', 'Search with three letters of the name, then enter him by hand with a reason.')}>
      <form className="bus-scanner-box" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <label className="kx-field">{t('اسم الطالب', 'Child\'s name')}<input className="kx-input" value={query} onChange={(event) => { setQuery(event.target.value); setFound(null); }} maxLength={60}/></label>
        <button className="kx-btn" disabled={query.trim().length < 3}><Search size={18}/><span className="kx-btn-text">{t('بحث', 'Search')}</span></button>
      </form>
      {found && (found.length === 0 ? <p className="bus-meta">{t('لا نتائج.', 'No results.')}</p> : <ul className="bus-list">
        {found.map((child) => <li key={child.id} className="bus-row">
          <div><span className="bus-name">{child.name}</span><span className="bus-sub">{child.grade} / {child.classroom}</span></div>
          <div className="bus-actions"><button type="button" className="kx-btn is-small" onClick={() => startForm({kind: 'manual', title: child.name, studentId: child.id, eventId: '', wish: 'board'})}><Check size={16}/><span className="kx-btn-text">{t('إدخال يدوي', 'Enter by hand')}</span></button></div>
        </li>)}
      </ul>)}
    </Card>}

    {canRun && open && <Card tone="slate" icon={<MapPin size={18}/>} title={t('محطة جديدة في المسار', 'A new stop on the route')}
      description={t('تُسجَّل بموقع هاتفك الحالي إن سمحت به.', 'Recorded with your phone\'s position if you allow it.')}>
      <form className="bus-scanner-box" onSubmit={(event) => { event.preventDefault(); void addStop(); }}>
        <label className="kx-field">{t('اسم المحطة', 'Stop name')}<input className="kx-input" value={stopName} onChange={(event) => setStopName(event.target.value)} maxLength={60}/></label>
        <button className="kx-btn" disabled={stopName.trim().length < 2}><MapPin size={18}/><span className="kx-btn-text">{t('إضافة', 'Add')}</span></button>
      </form>
    </Card>}

    {canRun && open && <Card tone={trip.rearCheckAt ? 'green' : 'amber'} icon={<ShieldCheck size={18}/>} title={t('فحص مؤخرة الحافلة', 'Check behind the bus')}
      description={t('عند نهاية الرحلة امشِ إلى مؤخرة الحافلة وتأكد أنها خالية، ثم امسح الملصق المثبّت هناك بنفس الكاميرا.', 'At the end of the trip walk to the back of the bus, make sure it is empty, then scan the sticker fixed there with the same camera.')}>
      <Badge tone={trip.rearCheckAt ? 'green' : 'amber'}>{trip.rearCheckAt ? t(`مُسح الساعة ${timeText(trip.rearCheckAt)}`, `Scanned at ${timeText(trip.rearCheckAt)}`) : t('لم يُمسح بعد', 'Not scanned yet')}</Badge>
    </Card>}

    {trip.log.length > 0 && <Card tone="slate" icon={<AlarmClock size={18}/>} title={t('سجل الرحلة', 'Trip log')} description={t('كل صف يبقى في السجل؛ التصحيح يضيف صفًا جديدًا ولا يمحو القديم.', 'Every row stays in the log; a correction adds a row and never erases the old one.')}>
      <ul className="bus-list">
        {trip.log.slice(0, 14).map((row) => <li key={row.id} className="bus-row" data-status={row.voided ? 'skipped' : undefined}>
          <div>
            <span className="bus-name">{eventText(row, language)}{row.voided && ` (${t('أُلغي', 'taken back')})`}</span>
            <span className="bus-sub">{timeText(row.at)} • {row.actorName}{row.method === 'manual' && row.reason ? ` • ${reasonText(row.reason, en)}` : ''}{row.flags.includes('late_upload') ? ` • ${t('وصل متأخرًا', 'sent late')}` : ''}{row.flags.includes('not_on_route') ? ` • ${t('ليس على القائمة', 'not on the list')}` : ''}</span>
          </div>
          {open && !row.voided && row.kind !== 'void' && <div className="bus-actions"><button type="button" className="kx-btn is-small" onClick={() => ask({message: t(`إلغاء تسجيل «${eventText(row, language)}»؟`, `Take back "${eventText(row, language)}"?`), yes: t('نعم، ألغِ', 'Yes, take it back'), no: t('لا', 'No'), danger: true, run: () => startForm({kind: 'void', title: eventText(row, language), studentId: row.studentId, eventId: row.id, wish: 'board'})})}><Undo2 size={16}/><span className="kx-btn-text">{t('تراجع', 'Take back')}</span></button></div>}
        </li>)}
      </ul>
    </Card>}

    {open && !trip.breakdownAt && <Card tone="red" icon={<Wrench size={18}/>} title={t('تعطّل الباص', 'The bus broke down')}
      description={t('إن تعطّلت الحافلة اضغط هنا: يصل إلى أولياء أمور الطلاب الذين لم ينزلوا إشعار بأن الحافلة تعطّلت وأن بديلًا في الطريق، وتصل إدارة النقل تنبيهًا.', 'If the bus breaks down press here: the parents of the children who have not got off are told that a replacement is on its way, and the transport office gets an alert.')}>
      <button type="button" className="kx-btn is-solid" data-tone="red" disabled={!!busy} onClick={reportBreakdown}><Wrench size={18}/><span className="kx-btn-text">{t('تعطّل الباص', 'The bus broke down')}</span></button>
    </Card>}

    {canRun && open && <Card tone={trip.problems.length ? 'amber' : 'green'} icon={<Flag size={18}/>} title={t('إغلاق الرحلة', 'Close the trip')}
      description={t('لا تُغلق الرحلة قبل أن يخلو الباص، ويُحسب كل طالب (صعد ونزل أو لا يركب اليوم)، ويُمسح ملصق المؤخرة بعد آخر تغيير.', 'The trip does not close until the bus is empty, every child is accounted for (got on and off, or not riding today) and the sticker behind the bus was scanned after the last change.')}>
      {trip.problems.map((problem) => <Notice key={problem.code} tone="amber" icon={<AlarmClock size={18}/>} title={say(CLOSE_PROBLEM_LABELS[problem.code], language)}>
        {problem.students.length > 0 && <span>{problem.students.map((child) => child.name).join('، ')}</span>}
      </Notice>)}
      <button type="button" className="kx-btn is-solid" data-tone="green" disabled={!!busy || trip.problems.length > 0} onClick={() => { void closeTrip(); }}><Flag size={18}/><span className="kx-btn-text">{t('إغلاق الرحلة', 'Close the trip')}</span></button>
    </Card>}
  </>;
}
