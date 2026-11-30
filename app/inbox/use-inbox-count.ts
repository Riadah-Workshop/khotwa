'use client';
import {useEffect, useState} from 'react';
import {requestApi} from '../../lib/client-api';
import {canBackgroundRefresh} from '../../lib/refresh-activity';

/** How many notifications this account has not read yet. Asked once, then every minute while the screen is in use. */
export function useInboxCount(enabled = true) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    const load = async () => {
      try {
        const answer = await requestApi('/api/inbox?count=1');
        if (live && typeof answer.unread === 'number') setUnread(answer.unread);
      } catch { /* offline or signed out: keep the last number */ }
    };
    const first = setTimeout(() => { void load(); }, 0);
    const timer = setInterval(() => { if (canBackgroundRefresh()) void load(); }, 60_000);
    return () => { live = false; clearTimeout(first); clearInterval(timer); };
  }, [enabled]);
  return [unread, setUnread] as const;
}
