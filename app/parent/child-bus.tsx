'use client';
// «الحافلة» in the Parent Portal: which bus and stop each way, today's boardings and leavings with their times, and the child's bus card to show from the phone
// (docs/SCHOOL-BUS.md, app/api/parent/bus). The notice for each boarding and leaving is in the inbox; this page is the day at a glance.
import {useCallback, useEffect, useState} from 'react';
import QRCode from 'qrcode';
import {Bus, Check, Clock, MapPin, QrCode, TriangleAlert} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {say} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {ParentBusOut} from '../../lib/bus-school';
import type {Tone} from '../ui/kx';
import BusHomeCard from './bus-home-card';
import BusLiveCard from './bus-live-card';

export type BusChild = {schoolId: string; schoolName: string; id: string; name: string};
type Answer = {day: string; schools: {id: string; name: string; children: {id: string; name: string; bus: ParentBusOut; cardCode: string; home: {lat: number; lng: number; label: string} | null}[]}[]};

const STATE: Record<ParentBusOut['today']['state'], {tone: Tone; ar: string; en: string}> = {
  waiting: {tone: 'slate', ar: 'لم يصعد الحافلة بعد', en: 'Not on the bus yet'},
  on_bus: {tone: 'green', ar: 'في الحافلة الآن', en: 'On the bus now'},
  off: {tone: 'blue', ar: 'نزل من الحافلة', en: 'Got off the bus'},
  not_riding: {tone: 'amber', ar: 'لا يركب اليوم', en: 'Not riding today'},
  none: {tone: 'slate', ar: 'لا رحلات اليوم', en: 'No trips today'},
};

export default function ChildBus({child, language}: {child: BusChild; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [qr, setQr] = useState<{code: string; src: string} | null>(null);
  const [shown, setShown] = useState(false);

  const load = useCallback(() => requestApi('/api/parent/bus').then((value: Answer) => { setAnswer(value); setError(''); }), []);
  useEffect(() => {
    let live = true;
    requestApi('/api/parent/bus').then((value: Answer) => { if (live) { setAnswer(value); setError(''); } })
      .catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : t('تعذر تحميل بيانات الحافلة', 'Could not load the bus information')); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mine = answer?.schools.find((school) => school.id === child.schoolId)?.children.find((entry) => entry.id === child.id);
  const code = mine?.cardCode ?? '';
  // While the bus is on its way the position is asked again every ten seconds; while the child is waiting for a trip to start, once a minute, so the card appears by itself.
  const everyMs = mine?.bus.live ? 10_000 : mine?.bus.today.state === 'waiting' ? 60_000 : 0;
  useEffect(() => {
    if (!everyMs) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void load().catch(() => undefined); }, everyMs);
    return () => clearInterval(timer);
  }, [everyMs, load]);
  useEffect(() => {
    if (!shown || !code) return;
    let live = true;
    QRCode.toDataURL(code, {width: 480, margin: 2, errorCorrectionLevel: 'Q'}).then((src) => { if (live) setQr({code, src}); }).catch(() => { if (live) setError(t('تعذر تجهيز رمز البطاقة', 'The card code could not be made')); });
    return () => { live = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, code]);

  if (loading) return <div className="parent-skeleton" aria-busy="true" aria-label={t('جارٍ التحميل…', 'Loading…')}/>;
  if (error) return <Notice tone="red" role="alert">{error}</Notice>;
  if (!mine) return <Card tone="teal" icon={<Bus size={18}/>} title={t('الحافلة المدرسية', 'School bus')}><Empty icon={<Bus size={24}/>}>{t('ابنك غير مسجّل في خدمة الحافلة. إن كان يركب حافلة المدرسة فاطلب من مشغّل النقل تسجيله.', 'Your child is not registered for the bus. If he rides the school bus, ask the bus operator to register him.')}</Empty></Card>;

  const state = STATE[mine.bus.today.state];
  // His last row today is a boarding on a bus that is not his, and nobody took him off yet.
  const wrongNow = mine.bus.today.state === 'on_bus' && mine.bus.today.lines[mine.bus.today.lines.length - 1]?.wrong === true;
  return <>
    <Card tone="teal" icon={<Bus size={18}/>} title={t('الحافلة المدرسية', 'School bus')} description={t('يصلك إشعار عند صعود ابنك إلى الحافلة ونزوله منها، وتجد تفاصيله في صندوق الإشعارات.', 'You get a notice when your child gets on and off the bus; the details are in your inbox.')}>
      <Badge tone={wrongNow ? 'red' : state.tone}>{wrongNow ? t('على حافلة غير حافلته', 'On a bus that is not his') : state[language]}</Badge>
      {mine.bus.today.lines.length > 0 && <ul className="kx-list">
        {mine.bus.today.lines.map((line) => <li key={`${line.at}-${line.kind}`}>
          <span dir="ltr">{line.clock}</span>
          {line.wrong
            ? <span><Badge tone="red">{t('حافلة ليست حافلته', 'Not his bus')}</Badge> {t('حاول ركوب حافلة غير حافلته وأُبلغ السائق لإنزاله', 'He tried to board a bus that is not his and the driver was told to take him off')}{line.busName && ` • ${line.busName}`}</span>
            : <span>{line.kind === 'board' ? t('صعد الحافلة', 'Got on') : line.kind === 'alight' ? t('نزل من الحافلة', 'Got off') : t('لا يركب اليوم', 'Not riding today')}{line.busName && ` • ${line.busName}`}{line.stopName && ` • ${line.stopName}`}{line.byCard && ` • ${t('بمسح بطاقته', 'card scanned')}`}{' '}
              {line.placeCheck === 'school' && <Badge tone="green" icon={<Check size={13}/>}>{t('تأكّد النظام: نزل عند المدرسة', 'Confirmed: got off at the school')}</Badge>}
              {line.placeCheck === 'stop' && <Badge tone="green" icon={<Check size={13}/>}>{t('تأكّد النظام: عند نقطة نزوله', 'Confirmed: at his stop')}</Badge>}
              {line.placeCheck === 'far' && <Badge tone="red" icon={<TriangleAlert size={13}/>}>{t('نزل والحافلة ليست عند المدرسة', 'Got off while the bus was not at the school')}</Badge>}</span>}
        </li>)}
      </ul>}
    </Card>
    {mine.bus.live && <BusLiveCard live={mine.bus.live} home={mine.home} childName={child.name} language={language}/>}
    <Card tone="blue" icon={<MapPin size={18}/>} title={t('الحافلة والمحطة', 'Bus and stop')}>
      <ul className="kx-list">
        {mine.bus.assignments.map((row) => <li key={`${row.routeName}-${row.direction}`}>
          <span>{say(DIRECTION_LABELS[row.direction], language)} • {row.busName}{row.plate && ` (${row.plate})`}</span>
          <span><MapPin size={14}/> {row.stopName}{row.plannedTime && <> • <Clock size={14}/> <span dir="ltr">{row.plannedTime}</span></>}</span>
        </li>)}
      </ul>
    </Card>
    {mine.bus.assignments.length > 0 && <BusHomeCard schoolId={child.schoolId} studentId={child.id} childName={child.name} saved={mine.home} language={language} onChanged={() => { void load().catch(() => undefined); }}/>}
    {code && <Card tone="violet" icon={<QrCode size={18}/>} title={t('بطاقة الحافلة', 'Bus card')} description={t('يمسحها ابنك عند الصعود والنزول. إن نسي بطاقته المطبوعة فأظهر هذه من هاتفك.', 'Your child scans it when getting on and off. If he forgot the printed card, show this one from your phone.')}>
      {!shown ? <button type="button" className="kx-btn" onClick={() => setShown(true)}><QrCode size={18}/>{t('إظهار الرمز', 'Show the code')}</button>
        : qr?.code === code ? <div className="parent-qr"><img src={qr.src} alt={t(`رمز بطاقة الحافلة لـ ${child.name}`, `Bus card code of ${child.name}`)} width={240} height={240}/>
          <Notice tone="amber" icon={<Check size={18}/>}>{t('هذا الرمز خاص بابنك. لا ترسله ولا تنشره؛ إن ضاعت البطاقة فاطلب استبدالها من المدرسة.', 'This code is your child\'s own. Do not send or post it; if the card is lost, ask the school to replace it.')}</Notice></div>
          : <div className="parent-skeleton" aria-busy="true"/>}
    </Card>}
  </>;
}
