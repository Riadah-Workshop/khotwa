'use client';
// The path of one trip, point by point (`track=samples`, lib/bus-track.ts), for the replay and for the live follow: it reads the whole path, a page at a time, and, while the trip is open,
// asks again for only what came after the last point it holds. Nothing here decides what is drawn; lib/bus-playback.ts does.
import {useEffect, useRef, useState} from 'react';
import {trackGet} from './bus-api';
import {appendSamples, toSamples} from '../../lib/bus-playback';
import type {Sample} from '../../lib/bus-playback';

type Page = {track: {tripId: string; points: (number | null)[][]; total: number; more: boolean; lastAt: number | null}};
export type TripSamples = {samples: Sample[]; /** The first read finished (the path may still be empty: an old trip has none). */ loaded: boolean; error: string; network: boolean};
const NOTHING: TripSamples = {samples: [], loaded: false, error: '', network: false};

/**
 * @param enabled   false: nothing is asked (a trip with no detailed path).
 * @param followSec when set, the trip is open: ask again every this many seconds while the page is on screen.
 */
export function useTripSamples(endpoint: string, tripId: string, enabled: boolean, followSec = 0): TripSamples {
  // The answer is kept with the question it belongs to, so a new question shows nothing until its own answer comes (no reset inside the effect).
  const key = enabled && tripId ? `${endpoint}|${tripId}` : '';
  const [state, setState] = useState<TripSamples & {key: string}>({...NOTHING, key: ''});
  const held = useRef<Sample[]>([]);

  useEffect(() => {
    held.current = [];
    if (!key) return;
    let alive = true;
    let busy = false;

    /** Reads everything after the last point held, page by page; a failed read of the first one is shown, a failed follow-up is tried again at the next tick. */
    async function read(first: boolean): Promise<void> {
      if (busy) return;
      busy = true;
      try {
        for (let pages = 0; pages < 20 && alive; pages += 1) {
          const have = held.current;
          const after = have.length ? have[have.length - 1].at : 0;
          const answer = await trackGet<Page>(endpoint, 'samples', {trip: tripId, ...(after ? {after: String(after)} : {})});
          if (!alive) return;
          if (!answer.ok || !answer.json) {
            if (first) setState({key, samples: [], loaded: true, error: answer.error, network: answer.network});
            return;
          }
          const next = appendSamples(have, toSamples(answer.json.track.points));
          const grew = next !== have;
          held.current = next;
          if (grew || first) setState({key, samples: next, loaded: true, error: '', network: false});
          if (!answer.json.track.more || !grew) return;
        }
      } finally { busy = false; }
    }

    void read(true);
    const timer = followSec > 0 ? setInterval(() => { if (document.visibilityState === 'visible') void read(false); }, followSec * 1000) : null;
    return () => { alive = false; if (timer) clearInterval(timer); };
  }, [key, endpoint, tripId, followSec]);

  return state.key === key && key ? state : NOTHING;
}
