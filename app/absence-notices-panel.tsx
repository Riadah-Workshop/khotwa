'use client';
// Student Affairs: the absence notices and excuses parents send from the Parent Portal. The morning list is today's (the children whose parents already
// told the school); «السابقة» holds the excuses for days already gone (a parent may send one until the fifth school day after the absence); the last tab
// is what is coming. A notice needs no phone call: the absence officer's class list already shows the child as absent, and the attendance round starts
// him absent. lib/absence-notices.ts holds the rules, app/api/absence-notices the route.
import {useEffect, useState} from 'react';
import {CalendarX2, Check, CheckCheck, Paperclip, RefreshCw, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Empty, Notice, Tabs} from './ui/kx';
import type {Tone} from './ui/kx';
import {requestApi} from '../lib/client-api';
import {KIND_LABELS} from '../lib/absence-notices';
import type {AbsenceKind} from '../lib/absence-notices';

type Language = 'ar' | 'en';
export type StaffNotice = {id: string; studentId: string; studentName: string; grade: string; classroom: string; from: string; to: string; kind: string; note: string; file: {name: string; mime: string; size: number} | null; seen: boolean; seenBy: string; createdAt: string; updatedAt: string};
const TONE: Record<string, Tone> = {hospital: 'blue', sick: 'red', travel: 'teal', family: 'amber', other: 'slate'};
type Scope = 'today' | 'past' | 'upcoming';

export default function AbsenceNoticesPanel({language = 'ar', readOnly = false, onCount}: {language?: Language; readOnly?: boolean; onCount?: (unseen: number) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [scope, setScope] = useState<Scope>('today');
  const [notices, setNotices] = useState<StaffNotice[]>([]);
  const [today, setToday] = useState('');
  // What waits to be read: the menu number (today's and the past excuses together) and how many of those are past excuses.
  const [waiting, setWaiting] = useState({unseen: 0, past: 0});
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${scope}:${tick}`;
  const loading = loadedKey !== key;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let live = true;
    requestApi(scope === 'today' ? '/api/absence-notices' : `/api/absence-notices?scope=${scope}`).then((answer) => {
      if (!live) return;
      setNotices(answer.notices);
      setToday(answer.today);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل إبلاغات الغياب', 'Could not load the absence notices'));
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    // The numbers on the tabs and on the menu come from the count route, so they agree whichever tab is open.
    requestApi('/api/absence-notices?count=1').then((answer) => {
      if (!live) return;
      setWaiting({unseen: answer.unseen ?? 0, past: answer.past ?? 0});
      onCount?.(answer.unseen ?? 0);
    }).catch(() => { /* the tabs keep their last numbers */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onCount, language]);

  async function markSeen(ids: string[]) {
    if (!ids.length) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await requestApi('/api/absence-notices', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'seen', ids})});
      setMessage(t('تم تعليم الإبلاغات كمقروءة.', 'Marked as read.'));
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر الحفظ', 'Could not save'));
    } finally {
      setBusy(false);
    }
  }

  const unseen = notices.filter((n) => !n.seen);
  const kindLabel = (k: string) => KIND_LABELS[k as AbsenceKind]?.[language] ?? k;
  const days = (n: StaffNotice) => (n.from === n.to ? n.from : `${n.from} → ${n.to}`);
  const fileUrl = (id: string) => `/api/absence-notices?file=${encodeURIComponent(id)}`;
  const items = [
    {id: 'today', label: t('اليوم', 'Today'), tone: 'red' as Tone, ...(waiting.unseen - waiting.past > 0 ? {badge: waiting.unseen - waiting.past} : {})},
    {id: 'past', label: t('السابقة', 'Past excuses'), tone: 'amber' as Tone, ...(waiting.past > 0 ? {badge: waiting.past} : {})},
    {id: 'upcoming', label: t('القادمة', 'Coming'), tone: 'blue' as Tone},
  ];

  return <div className="kx-scope" data-accent="red" dir={language === 'en' ? 'ltr' : 'rtl'} lang={language}>
    <Card tone="red" icon={<CalendarX2 size={18}/>} title={t('إبلاغات غياب أولياء الأمور', 'Absence notices from parents')}
      description={t('أبلغ أولياء هؤلاء الطلاب المدرسة بغيابهم أو قدّموا عذرًا لغياب سابق؛ لا حاجة للاتصال بهم. يظهر الطالب غائبًا في قائمة مسؤول الغياب وفي جولة الحضور.', 'These parents already told the school, or sent an excuse for an absence that has passed. There is no need to phone them. The child shows as absent on the absence officer\'s list and in the attendance round.')}
      actions={<button type="button" className="kx-btn is-small" data-tone="red" onClick={reload} disabled={loading}><RefreshCw size={16}/>{t('تحديث', 'Refresh')}</button>}>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}
      <Tabs menu idPrefix="absence-notices" label={t('تصفية الإبلاغات', 'Filter the notices')} value={scope} onChange={(id) => setScope(id as Scope)} rtl={language !== 'en'} items={items}/>
      {scope === 'today' && today && <p className="parent-small-time" dir="ltr">{today}</p>}
      {!readOnly && unseen.length > 0 && <div className="kx-btn-row"><button type="button" className="kx-btn is-small" data-tone="green" disabled={busy || loading} onClick={() => { void markSeen(unseen.map((n) => n.id)); }}><CheckCheck size={16}/>{t(`تعليم الكل كمقروء (${unseen.length})`, `Mark all as read (${unseen.length})`)}</button></div>}
      {notices.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr>
          <th>{t('الطالب', 'Student')}</th><th>{t('الأيام', 'Days')}</th><th>{t('السبب', 'Reason')}</th><th>{t('المرفق', 'Attachment')}</th><th/>
        </tr></thead><tbody>{notices.map((n) => <tr key={n.id}>
          <td><strong>{n.studentName}</strong><span style={{display: 'block', fontSize: 12.5, opacity: 0.75}}>{n.grade} / {n.classroom}</span></td>
          <td dir="ltr">{days(n)}</td>
          <td><Badge tone={TONE[n.kind] || 'slate'}>{kindLabel(n.kind)}</Badge>{n.note && <span style={{display: 'block', whiteSpace: 'pre-wrap'}}>{n.note}</span>}</td>
          <td>{n.file ? <a href={fileUrl(n.id)}><Paperclip size={13}/> {n.file.name}</a> : '—'}</td>
          <td>{n.seen ? <span className="parent-small-time">{n.seenBy ? t(`قرأه ${n.seenBy}`, `Read by ${n.seenBy}`) : t('مقروء', 'Read')}</span>
            : readOnly ? <Badge tone="amber">{t('جديد', 'New')}</Badge> : <button type="button" className="kx-btn is-small" data-tone="green" disabled={busy || loading} onClick={() => { void markSeen([n.id]); }}><Check size={16}/>{t('قرأته', 'Read it')}</button>}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<CalendarX2 size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : scope === 'today' ? t('لم يبلّغ أحد عن غياب اليوم', 'Nobody has reported an absence for today') : scope === 'past' ? t('لا توجد أعذار لأيام سابقة', 'No excuses for past days') : t('لا توجد إبلاغات قادمة', 'No notices are coming up')}</Empty>}
    </Card>
  </div>;
}
