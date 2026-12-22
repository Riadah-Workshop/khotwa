'use client';
// The crew's phone tells the school where the bus is, while a trip is open and this page is open (docs/SCHOOL-BUS.md). It asks the phone for its place about every ten
// seconds, sends it to the trip, and stops when the trip closes or the page is left. A point that cannot be sent is dropped, not kept: an old position is not «now».
// The screen is kept awake while it sends, because a phone that sleeps stops answering; the iPhone app can keep sending with the screen off.
import {useEffect, useState} from 'react';
import {LIVE} from '../../lib/bus-places';
import {busPost} from './bus-api';

export type TrackerState = 'idle' | 'waiting' | 'sending' | 'denied' | 'unsupported' | 'offline';
export type Tracker = {state: TrackerState; last: {lat: number; lng: number} | null; sentAt: number};
type WakeLock = {release(): Promise<void>};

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
    const send = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (stopped) return;
          const {latitude, longitude, accuracy, speed, heading} = position.coords;
          setLast({lat: latitude, lng: longitude});
          void busPost({
            op: 'position', tripId, lat: latitude, lng: longitude, accuracy, at: new Date(position.timestamp).toISOString(),
            ...(typeof speed === 'number' && Number.isFinite(speed) ? {speed} : {}), ...(typeof heading === 'number' && Number.isFinite(heading) ? {heading} : {}),
          }).then((answer) => {
            if (stopped) return;
            if (answer.ok) { setState('sending'); setSentAt(Date.now()); } else if (answer.network) setState('offline');
          });
        },
        (error) => { if (!stopped) setState(error.code === error.PERMISSION_DENIED ? 'denied' : 'waiting'); },
        {enableHighAccuracy: true, maximumAge: 5000, timeout: 15_000},
      );
    };
    const onVisible = () => { if (document.visibilityState === 'visible') { keepAwake(); send(); } };
    keepAwake();
    send();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') send(); }, LIVE.sendEverySec * 1000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      if (wake) void (wake as WakeLock).release().catch(() => undefined);
    };
  }, [tripId, active, supported]);

  return {state: !active ? 'idle' : !supported ? 'unsupported' : state, last, sentAt};
}
