'use client';
// Student Affairs: the leave requests parents send from the Parent Portal. Waiting ones come first; each is approved or declined here and
// the parent gets a notification with the answer. lib/leave-requests.ts holds the rules, app/api/leave the route.
import {useEffect, useState} from 'react';
import {Check, DoorOpen, RefreshCw, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Empty, Notice, Tabs} from './ui/kx';
import type {Tone} from './ui/kx';
import {requestApi} from '../lib/client-api';
import {STATUS_LABELS} from '../lib/leave-requests';

type Language = 'ar' | 'en';
type Request = {id: string; studentId: string; studentName: string; grade: string; classroom: string; phone: string; date: string; reason: string; status: string; createdAt: string; decidedAt: string; decidedBy: string; note: string};
type Counts = {pending: number; approved: number; declined: number; cancelled: number};
const FILTERS = ['pending', 'approved', 'declined', 'cancelled', 'all'] as const;
type Filter = (typeof FILTERS)[number];
const TONE: Record<string, Tone> = {pending: 'amber', approved: 'green', declined: 'red', cancelled: 'slate'};

export default function LeaveRequestsPanel({language = 'ar', readOnly = false, onCount}: {language?: Language; readOnly?: boolean; onCount?: (pending: number) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [filter, setFilter] = useState<Filter>('pending');
  const [requests, setRequests] = useState<Request[]>([]);
  const [counts, setCounts] = useState<Counts>({pending: 0, approved: 0, declined: 0, cancelled: 0});
  const [notes, setNotes] = useState<Record<string, string>>({});
  // Loading is derived, not set inside the effect: the list is current once the answer for this filter and `tick` has arrived.
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${filter}:${tick}`;
  const loading = loadedKey !== key;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    requestApi(`/api/leave?status=${filter}`).then((answer) => {
      if (!live) return;
      setRequests(answer.requests);
      setCounts(answer.counts);
      onCount?.(answer.counts.pending);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : language === 'en' ? 'Could not load the leave requests' : 'تعذر تحميل طلبات الاستئذان');
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    return () => { live = false; };
  }, [filter, key, onCount, language]);

  async function decide(id: string, decision: 'approved' | 'declined') {
    setBusy(id); setError(''); setNotice('');
    try {
      const answer = await requestApi('/api/leave', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'decide', id, decision, note: notes[id] ?? ''})});
      setNotice(answer.notified === false
        ? t('حُفظ القرار، لكن تعذر إرسال الإشعار لولي الأمر. تواصل معه مباشرة.', 'The answer is saved, but the notification to the parent could not be sent. Contact the parent directly.')
        : decision === 'approved' ? t('تمت الموافقة وأُرسل إشعار لولي الأمر.', 'Approved. The parent was notified.') : t('تم الرفض وأُرسل إشعار لولي الأمر.', 'Declined. The parent was notified.'));
      setNotes((previous) => { const next = {...previous}; delete next[id]; return next; });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر حفظ القرار', 'Could not save the answer'));
      reload();
    } finally {
      setBusy('');
    }
  }

  const stamp = (iso: string) => (iso ? new Date(iso).toLocaleString(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'short'}) : '');
  const label = (status: string) => STATUS_LABELS[status as keyof typeof STATUS_LABELS]?.[language] ?? status;
  const items = FILTERS.map((id) => ({
    id, label: id === 'all' ? t('الكل', 'All') : label(id), tone: (id === 'all' ? 'slate' : TONE[id]) as Tone,
    ...(id === 'pending' ? {badge: counts.pending} : {}),
  }));

  return <div className="kx-scope" data-accent="amber" dir={language === 'en' ? 'ltr' : 'rtl'} lang={language}>
    <Card tone="amber" icon={<DoorOpen size={18}/>} title={t('طلبات استئذان أولياء الأمور', 'Leave requests from parents')}
      description={t('يرسل ولي الأمر الطلب من بوابته مع التاريخ والسبب؛ وافق أو اعتذر وسيصله إشعار بقرارك.', 'A parent sends the request from the portal with the date and the reason; approve or decline and the parent is notified.')}
      actions={<button type="button" className="kx-btn is-small" data-tone="amber" onClick={reload} disabled={loading}><RefreshCw size={16}/>{t('تحديث', 'Refresh')}</button>}>
      {readOnly && <Notice tone="slate" icon={<DoorOpen size={18}/>}>{t('حسابك للمشاهدة فقط: يمكنك قراءة الطلبات دون الرد عليها.', 'Your account is view-only: you can read the requests but not answer them.')}</Notice>}
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      <Tabs menu idPrefix="leave" label={t('تصفية الطلبات', 'Filter the requests')} value={filter} onChange={(id) => setFilter(id as Filter)} rtl={language !== 'en'} items={items}/>
      {requests.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr>
          <th>{t('الطالب', 'Student')}</th><th>{t('تاريخ الاستئذان', 'Leave date')}</th><th>{t('السبب', 'Reason')}</th><th>{t('الحالة', 'Status')}</th><th>{t('الرد', 'Answer')}</th>
        </tr></thead><tbody>{requests.map((r) => <tr key={r.id}>
          <td><strong>{r.studentName}</strong><span style={{display: 'block', fontSize: 12.5, opacity: 0.75}}>{r.grade} / {r.classroom}</span><span dir="ltr" style={{display: 'block', fontSize: 12.5, opacity: 0.75}}>{r.phone}</span></td>
          <td dir="ltr">{r.date}<span style={{display: 'block', fontSize: 12.5, opacity: 0.75}}>{t('أُرسل ', 'Sent ')}{stamp(r.createdAt)}</span></td>
          <td style={{whiteSpace: 'pre-wrap'}}>{r.reason}</td>
          <td><Badge tone={TONE[r.status] || 'slate'}>{label(r.status)}</Badge>{r.decidedAt && <span style={{display: 'block', fontSize: 12.5, opacity: 0.75}}>{r.decidedBy && `${r.decidedBy} • `}{stamp(r.decidedAt)}</span>}</td>
          <td>{r.status === 'pending'
            ? (readOnly ? '—' : <div className="kx-grid">
              <input className="kx-input" maxLength={300} aria-label={t('ملاحظة لولي الأمر (اختيارية)', 'Note to the parent (optional)')} placeholder={t('ملاحظة لولي الأمر (اختيارية)', 'Note to the parent (optional)')} value={notes[r.id] ?? ''} onChange={(e) => setNotes({...notes, [r.id]: e.target.value})}/>
              <div className="kx-btn-row">
                <button type="button" className="kx-btn is-solid is-small" data-tone="green" disabled={!!busy || loading} onClick={() => { void decide(r.id, 'approved'); }}><Check size={16}/>{t('موافقة', 'Approve')}</button>
                <button type="button" className="kx-btn is-small" data-tone="red" disabled={!!busy || loading} onClick={() => { void decide(r.id, 'declined'); }}><X size={16}/>{t('رفض', 'Decline')}</button>
              </div>
            </div>)
            : (r.note || '—')}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<DoorOpen size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : filter === 'pending' ? t('لا توجد طلبات بانتظار الرد', 'No requests are waiting for an answer') : t('لا توجد طلبات في هذا القسم', 'No requests here')}</Empty>}
    </Card>
  </div>;
}
