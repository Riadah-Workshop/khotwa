'use client';
// The school bus on a map (components/osm-map.tsx, OpenStreetMap tiles, no key): the bus or buses, the stops in order, the pick-up places of the children who are still to
// be picked up, and the trail of a trip. Everything is a plain list of places given by the caller; this file only chooses the markers and lines.
import OsmMap from '../../components/osm-map';
import type {MapMarker, MapPath} from '../../components/osm-map';
import type {Language} from '../../lib/bus-client';

export type BusSpot = {id: string; label: string; lat: number; lng: number; /** A short text inside the marker (the number of a stop). */ text?: string; /** The school: drawn as a square instead of a stop. */ school?: boolean};
export type BusMapProps = {
  language: Language;
  height?: number;
  fitKey: string;
  /** Where the buses are; a bus that is not updating is drawn grey. */
  buses?: (BusSpot & {stale?: boolean})[];
  stops?: BusSpot[];
  homes?: BusSpot[];
  trail?: {lat: number; lng: number}[];
  /** Where something to look at happened on a trip (a stretch above the speed limit, a sudden slow-down): orange, or red when severe. */
  events?: (BusSpot & {severe?: boolean})[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
};

export default function BusMap({language, height = 360, fitKey, buses = [], stops = [], homes = [], trail = [], events = [], selectedId = null, onSelect}: BusMapProps) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const markers: MapMarker[] = [
    ...stops.map((stop): MapMarker => ({id: `stop-${stop.id}`, lat: stop.lat, lng: stop.lng, kind: stop.school ? 'school' : 'stop', label: stop.label, text: stop.text})),
    ...homes.map((home): MapMarker => ({id: `home-${home.id}`, lat: home.lat, lng: home.lng, kind: 'home', label: home.label})),
    ...events.map((event): MapMarker => ({id: event.id, lat: event.lat, lng: event.lng, kind: event.severe ? 'event-severe' : 'event', label: event.label})),
    ...buses.map((bus): MapMarker => ({id: bus.id, lat: bus.lat, lng: bus.lng, kind: bus.stale ? 'bus-stale' : 'bus', label: bus.label})),
  ];
  const paths: MapPath[] = [];
  if (trail.length > 1) paths.push({id: 'trail', points: trail, tone: 'trail'});
  if (stops.length > 1) paths.push({id: 'route', points: stops, tone: 'route'});
  return <OsmMap
    markers={markers} paths={paths} selectedId={selectedId} onSelect={onSelect} height={height} fitKey={fitKey}
    labels={{map: t('خريطة الحافلة', 'Bus map'), zoomIn: t('تكبير', 'Zoom in'), zoomOut: t('تصغير', 'Zoom out'), fit: t('عرض الكل', 'Show everything'), attribution: '© OpenStreetMap'}}/>;
}
