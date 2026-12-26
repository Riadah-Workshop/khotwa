'use client';
// «أين الحافلة الآن» in the Parent Portal: shown only while the child's own trip is open and he is waiting for the bus or on it (the server sends nothing else, lib/bus-school.ts).
// The bus on the map with the child's pick-up place when the parent set one, how long ago the bus last reported, and nothing about the driver.
import {Bus, Clock, Map, MapPin, Wrench} from 'lucide-react';
import {Badge, Card, Notice} from '../ui/kx';
import BusMap from '../bus/bus-map';
import {agoText, mapLink} from '../../lib/bus-places';
import {say} from '../../lib/bus-client';
import {BUS_LATE, DIRECTION_LABELS} from '../../lib/bus-rules';
import type {ParentBusOut} from '../../lib/bus-school';

export default function BusLiveCard({live, home, childName, language}: {live: NonNullable<ParentBusOut['live']>; home: {lat: number; lng: number; label: string} | null; childName: string; language: 'ar' | 'en'}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const position = live.position;
  return <Card tone="blue" icon={<Map size={18}/>} title={t('أين الحافلة الآن', 'Where the bus is now')}
    description={t(`رحلة «${say(DIRECTION_LABELS[live.direction], language)}» مفتوحة وتقلّ ${childName}. يظهر الموقع أثناء الرحلة فقط ولا يُحفظ لك.`, `The «${say(DIRECTION_LABELS[live.direction], language)}» trip is open and carries ${childName}. The position shows during the trip only and is not kept for you.`)}>
    {live.brokenDown && <Notice tone="red" icon={<Wrench size={18}/>} role="alert" title={t('تعطّلت الحافلة', 'The bus broke down')}>{t('جارٍ إرسال حافلة بديلة. للاستفسار تواصل مع المدرسة.', 'A replacement bus is on its way. Ask the school if you need to.')}</Notice>}
    {!live.brokenDown && live.nearBy === 'door' && <Notice tone="green" icon={<Bus size={18}/>} role="status" title={t('الحافلة على وشك الوصول', 'The bus is about to arrive')}>
      {live.direction === 'to_school' ? t(`ستصل إلى نقطة صعود ${childName} بعد نحو 30 ثانية. يرجى أن يكون جاهزًا في الأسفل.`, `It will be at ${childName}'s stop in about 30 seconds. Please have him ready downstairs.`) : t(`ستصل إلى نقطة نزول ${childName} بعد نحو 30 ثانية. يرجى استقباله عند النقطة.`, `It will be at ${childName}'s stop in about 30 seconds. Please be there to meet him.`)}
    </Notice>}
    {!live.brokenDown && live.nearBy === 'neighbourhood' && <Notice tone="green" icon={<Bus size={18}/>} role="status" title={t('الحافلة في حيّكم الآن', 'The bus is in your neighbourhood')}>
      {t('تقترب من نقطة ابنك. يتحدّث الموقع والوقت تلقائيًا.', 'It is getting close to your child\'s stop. The place and the time update by itself.')}
    </Notice>}
    {!live.brokenDown && live.lateByMin >= BUS_LATE.thresholdMin && <Notice tone="amber" icon={<Clock size={18}/>} role="status" title={t('الحافلة متأخرة عن موعدها المعتاد', 'The bus is later than usual')}>
      {live.expectedInMin !== null ? t(`الوصول المتوقع بعد ${live.expectedInMin} دقيقة تقريبًا. يتحدّث الوقت تلقائيًا.`, `Expected in about ${live.expectedInMin} minutes. The time updates by itself.`) : t(`متأخرة بنحو ${live.lateByMin} دقيقة. سيظهر الوقت المتوقع حين يصل موقعها.`, `About ${live.lateByMin} minutes late. The expected time shows when its position arrives.`)}
    </Notice>}
    {!live.brokenDown && live.lateByMin < BUS_LATE.thresholdMin && live.expectedInMin !== null && <Notice tone="blue" icon={<Clock size={18}/>} role="status">
      {live.direction === 'to_school' ? t(`الوصول المتوقع إلى محطة ابنك بعد نحو ${live.expectedInMin} دقيقة (تقدير يتحدّث تلقائيًا).`, `Expected at your child's stop in about ${live.expectedInMin} minutes (an estimate that updates by itself).`) : t(`الوصول المتوقع إلى محطة نزول ابنك بعد نحو ${live.expectedInMin} دقيقة (تقدير يتحدّث تلقائيًا).`, `Expected at your child's drop-off stop in about ${live.expectedInMin} minutes (an estimate that updates by itself).`)}
    </Notice>}
    {!position
      ? <Notice tone="amber" icon={<MapPin size={18}/>} role="status">{t('بدأت الرحلة ولم يصل موقع الحافلة بعد.', 'The trip has started; the bus has not reported its position yet.')}</Notice>
      : <>
        <div className="parent-bus-live">
          <Badge tone={position.stale ? 'amber' : 'green'}>{position.stale ? `${t('لا يتحدّث', 'Not updating')} • ${agoText(position.ageSec, en)}` : agoText(position.ageSec, en)}</Badge>
          {position.speedKmh !== null && !position.stale && <Badge tone="slate">{`${Math.round(position.speedKmh)} ${t('كم/س', 'km/h')}`}</Badge>}
        </div>
        <BusMap language={language} height={300} fitKey={`${live.busName}|${home ? 'h' : ''}`}
          buses={[{id: 'bus', label: live.busName, lat: position.lat, lng: position.lng, stale: position.stale}]}
          homes={home ? [{id: 'home', label: home.label || childName, lat: home.lat, lng: home.lng}] : []}/>
        <a className="kx-btn" href={mapLink(position)} target="_blank" rel="noopener noreferrer"><MapPin size={18}/><span className="kx-btn-text">{t('فتح موقع الحافلة في الخرائط', 'Open the bus in Maps')}</span></a>
      </>}
  </Card>;
}
