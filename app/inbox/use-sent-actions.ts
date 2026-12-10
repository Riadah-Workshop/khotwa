'use client';
// What the two «sent» lists of the inbox do with a row (group B12 of docs/DUPLICATES-AUDIT.md): open a row to read the full text, and
// withdraw it. The student notices and the announcements wrote the same two functions; this hook is that code, moved.
import {useState} from 'react';
import {requestApi} from '../../lib/client-api';

export function useSentActions({t, setError, reload}: {
  t: (ar: string, en: string) => string;
  setError: (message: string) => void;
  /** Reload the list after a row was withdrawn. */
  reload: () => unknown;
}) {
  const [opened, setOpened] = useState<{id: string; body: string} | null>(null);

  async function withdraw(id: string) {
    setError('');
    try {
      await requestApi('/api/inbox', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'withdraw', data: {id}})});
      void reload();
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : t('تعذر السحب', 'Could not withdraw'));
    }
  }

  async function toggle(id: string) {
    if (opened?.id === id) { setOpened(null); return; }
    try {
      const answer = await requestApi(`/api/inbox?id=${encodeURIComponent(id)}`);
      setOpened({id, body: String(answer.item?.body ?? '')});
    } catch { setOpened(null); }
  }

  return {opened, withdraw, toggle};
}
