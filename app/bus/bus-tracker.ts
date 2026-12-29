'use client';
// The crew's phone tells the school where the bus is, while a trip is open and this page is open (docs/SCHOOL-BUS.md «The path, second by second»). It follows the phone's place
// continuously, keeps a point about every second, and sends what it has every few seconds as one batch (`op: "track"`); the server keeps the path point by point and feeds the live
// position and the score from the newest point of each batch. A batch that could not be sent (no signal) is kept in the page and sent with the next one, up to two hours of points.
// It stops when the trip closes or the page is left. The screen is kept awake while it sends, because a phone that sleeps stops answering; the iPhone app keeps sending with the screen
// off, in the background, and only while a trip is open.
import {useEffect, useState} from 'react';
import {busPost} from './bus-api';

export type TrackerState = 'idle' | 'waiting' | 'sending' | 'denied' | 'unsupported' | 'offline';
export type Tracker = {state: TrackerState; last: {lat: number; lng: number} | null; sentAt: number};
type WakeLock = {release(): Promise<void>};

/** The same numbers as `TRACK` in lib/bus-track.ts (kept here so the page does not load the server's packing code). */
const MIN_GAP_MS = 900;
const MAX_BATCH = 400;
const FLUSH_EVERY_MS = 5000;
/** Two hours of points a second; older ones are dropped, because the server takes a closed trip's points for two hours only. */
const MAX_HELD = 7200;

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function useBusTracker(tripId: string, active: boolean): Tracker {
  const supported = typeof navigator !== 'undefined' && !!navigator.geolocation;
  const [state, setState] = useState<TrackerState>('waiting');
  const [last, setLast] = useState<Tracker['last']>(null);
  const [sentAt, setSentAt] = useState(0);

  useEffect(() => {
    if (!active || !supported) return;
    let stopped = false;
    let wake: WakeLock | null = null;
    const keepAwake = () => {
      const api = (navigator as Navigator & {wakeLock?: {request(type: 'screen'): Promise<WakeLock>}}).wakeLock;
      if (!api || wake) return;
      api.request('screen').then((lock) => { if (stopped) void lock.release(); else wake = lock; }).catch(() => { /* the screen may sleep; the iPhone app does not need it awake */ });
    };
    /** `[milliseconds since 1970, latitude, longitude, speed in m/s, heading, accuracy]`, the last three -1 when unknown (the batch of lib/bus-track.ts). */
    const held: number[][] = [];
    let lastKept = 0;
    let sending = false;
    const onFix = (position: GeolocationPosition) => {
      if (stopped) return;
      const {latitude, longitude, accuracy, speed, heading} = position.coords;
      setLast({lat: latitude, lng: longitude});
      const at = Math.round(position.timestamp);
      if (at - lastKept < MIN_GAP_MS) return;
      lastKept = at;
      held.push([at, latitude, longitude, num(speed) ?? -1, num(heading) !== null && (heading as number) >= 0 ? Math.round(heading as number) : -1, num(accuracy) !== null ? Math.round(accuracy as number) : -1]);
      if (held.length > MAX_HELD) held.splice(0, held.length - MAX_HELD);
    };
    const flush = async () => {
      if (sending || stopped || !held.length) return;
      sending = true;
      const batch = held.slice(0, MAX_BATCH);
      const answer = await busPost({op: 'track', tripId, points: batch});
      sending = false;
      if (stopped) return;
      // Sent, or refused for good (the trip is closed, the phone is not of this trip): either way these points are done. A lost connection or a server in trouble keeps them for the next try.
      if (answer.ok || (!answer.network && answer.status > 0 && answer.status < 500 && answer.status !== 429)) {
        const newest = batch[batch.length - 1][0];
        while (held.length && held[0][0] <= newest) held.shift();
      }
      if (answer.ok) { setState('sending'); setSentAt(Date.now()); } else if (answer.network) setState('offline');
      if (held.length >= MAX_BATCH) void flush();
    };
    const onVisible = () => { if (document.visibilityState === 'visible') { keepAwake(); void flush(); } };
    keepAwake();
    const watch = navigator.geolocation.watchPosition(
      onFix,
      (error) => { if (!stopped) setState(error.code === error.PERMISSION_DENIED ? 'denied' : 'waiting'); },
      {enableHighAccuracy: true, maximumAge: 0, timeout: 20_000},
    );
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void flush(); }, FLUSH_EVERY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', onVisible);
      if (wake) void (wake as WakeLock).release().catch(() => undefined);
    };
  }, [tripId, active, supported]);

  return {state: !active ? 'idle' : !supported ? 'unsupported' : state, last, sentAt};
}
