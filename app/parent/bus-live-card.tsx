'use client';
// «أين الحافلة الآن» in the Parent Portal: shown only while the child's own trip is open and he is waiting for the bus or on it (the server sends nothing else, lib/bus-school.ts).
// The bus on the map with the child's pick-up place when the parent set one, how long ago the bus last reported, and nothing about the driver.
import {Map, MapPin} from 'lucide-react';
import {Badge, Card, Notice} from '../ui/kx';
import BusMap from '../bus/bus-map';
import {agoText, mapLink} from '../../lib/bus-places';
import {say} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {ParentBusOut} from '../../lib/bus-school';

export default function BusLiveCard({live, home, childName, language}: {live: NonNullable<ParentBusOut['live']>; home: {lat: number; lng: number; label: string} | null; childName: string; language: 'ar' | 'en'}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const position = live.position;
  return <Card tone="blue" icon={<Map size={18}/>} title={t('أين الحافلة الآن', 'Where the bus is now')}
    description={t(`رحلة «${say(DIRECTION_LABELS[live.direction], language)}» مفتوحة وتقلّ ${childName}. يظهر الموقع أثناء الرحلة فقط ولا يُحفظ لك.`, `The «${say(DIRECTION_LABELS[live.direction], language)}» trip is open and carries ${childName}. The position shows during the trip only and is not kept for you.`)}>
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
