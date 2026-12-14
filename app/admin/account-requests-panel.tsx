'use client';
// «طلبات حذف الحسابات»: the requests people sent from /account/delete (lib/account-lifecycle.ts). Accounts here are made by the school, so a
// request comes to the system administrator, who deletes or switches off the account with the tools above (Users, Delete; the parent and
// cafeteria pages) and closes the request: done, or declined with a note. Deleting the account with those tools closes its request too.
// The person is told by e-mail when they left an address. Apple and Google expect an answer; this list keeps the 30 days visible.
import {useCallback, useEffect, useState} from 'react';
import {Check, RefreshCw, Trash2, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';

type Props = {lang: 'ar' | 'en'; active: boolean};
type Request = {id: string; role: string; school_name: string; full_name: string; contact_email: string; contact_phone: string; reason: string; channel: string; status: 'pending' | 'completed' | 'declined' | 'cancelled'; requested_at: string; resolved_at: string | null; resolved_by: string; note: string};

const ROLE: Record<string, [string, string]> = {manager: ['مدير المدرسة', 'School manager'], deputy: ['وكيل شؤون الطلاب', 'Student Affairs agent'], absence_officer: ['مسؤول الغياب', 'Absence officer'], parent: ['ولي أمر', 'Parent'], fushati_admin: ['مدير فسحتي', 'Cafeteria administrator'], fushati_agent: ['موظف المقصف', 'Cafeteria agent']};
const STATUS: Record<string, [string, string, Tone]> = {pending: ['مفتوح', 'Open', 'amber'], completed: ['نُفّذ', 'Done', 'green'], declined: ['مرفوض', 'Declined', 'slate'], cancelled: ['ألغاه صاحبه', 'Cancelled by the person', 'slate']};
const DAY_MS = 86_400_000;

export default function AccountRequestsPanel({lang, active}: Props) {
  const en = lang === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [all, setAll] = useState(false);
  const [rows, setRows] = useState<Request[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const when = (value: string | null) => {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) ? new Intl.DateTimeFormat(en ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short'}).format(date) : '—';
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/admin/account-requests?status=' + (all ? 'all' : 'pending'), {cache: 'no-store'});
      const value = (await response.json()) as {requests?: Request[]; error?: string};
      if (!response.ok) throw new Error(value.error || 'load');
      setRows(value.requests || []);
    } catch (err) { setError(err instanceof Error && err.message !== 'load' ? err.message : t('تعذر تحميل الطلبات', 'Could not load the requests')); } finally { setLoading(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, en]);
  useEffect(() => { if (active) void load(); }, [active, load]);

  async function resolve(id: string, status: 'completed' | 'declined') {
    setBusy(id); setError('');
    try {
      const response = await fetch('/api/admin/account-requests', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'resolve', data: {id, status, note: (notes[id] || '').trim()}})});
      const value = (await response.json()) as {error?: string};
      if (!response.ok) throw new Error(value.error || t('تعذر الحفظ', 'Could not save'));
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : t('تعذر الحفظ', 'Could not save')); } finally { setBusy(''); }
  }

  const open = rows.filter((r) => r.status === 'pending').length;
  return <Card tone="red" icon={<Trash2 size={18}/>} title={t('طلبات حذف الحسابات', 'Account deletion requests')}
    description={t('يطلبها أصحاب الحسابات من صفحة «حذف الحساب». احذف الحساب أو أوقفه بالأدوات المعتادة ثم علّم الطلب منفَّذًا، أو ارفضه مع ملاحظة. الرد خلال 30 يومًا.', 'People send these from the «Delete account» page. Delete or switch off the account with the usual tools, then mark the request done, or decline it with a note. Answer within 30 days.')}
    actions={<div className="kx-btn-row">
      <button type="button" className="kx-btn is-soft" data-tone="slate" aria-pressed={all} onClick={() => setAll((x) => !x)}>{all ? t('المفتوحة فقط', 'Open only') : t('كل الطلبات', 'All requests')}</button>
      <button type="button" className="kx-btn is-soft" data-tone="blue" disabled={loading} onClick={() => void load()} aria-label={t('تحديث', 'Refresh')}><RefreshCw size={17}/></button>
    </div>}>
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {rows.length === 0
      ? <Empty icon={<Check size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : all ? t('لا توجد طلبات.', 'No requests.') : t('لا توجد طلبات مفتوحة.', 'No open requests.')}</Empty>
      : <div className="admin-cards" aria-label={t(`${open} طلب مفتوح`, `${open} open`)}>{rows.map((r) => {
          const status = STATUS[r.status] || STATUS.pending;
          const days = Math.floor((Date.now() - new Date(r.requested_at).getTime()) / DAY_MS);
          return <article key={r.id} className="admin-item" data-tone={r.status === 'pending' ? 'red' : 'slate'}>
            <div className="admin-item-head"><div><strong>{r.full_name || r.contact_phone || '—'}</strong><small>{(ROLE[r.role] || [r.role, r.role])[en ? 1 : 0]}{r.school_name ? ' • ' + r.school_name : ''}</small></div>
              <Badge tone={status[2]}>{en ? status[1] : status[0]}</Badge></div>
            <dl className="admin-facts">
              {r.contact_email && <div className="wide"><dt>{t('البريد', 'Email')}</dt><dd dir="ltr">{r.contact_email}</dd></div>}
              {r.contact_phone && <div className="wide"><dt>{t('الجوال', 'Mobile')}</dt><dd dir="ltr">{r.contact_phone}</dd></div>}
              <div className="wide"><dt>{t('أُرسل', 'Sent')}</dt><dd>{when(r.requested_at)}{r.status === 'pending' && Number.isFinite(days) ? ' • ' + t(`منذ ${days} يوم`, `${days} days ago`) : ''}</dd></div>
              {r.reason && <div className="wide"><dt>{t('السبب', 'Reason')}</dt><dd>{r.reason}</dd></div>}
              {r.status !== 'pending' && <div className="wide"><dt>{t('أُغلق', 'Closed')}</dt><dd>{when(r.resolved_at)}{r.resolved_by ? ' • ' + r.resolved_by : ''}{r.note ? ' • ' + r.note : ''}</dd></div>}
            </dl>
            {r.status === 'pending' && <>
              <label className="kx-field">{t('ملاحظة لصاحب الطلب (اختيارية)', 'Note to the person (optional)')}<input className="kx-input" maxLength={500} value={notes[r.id] || ''} onChange={(e) => setNotes({...notes, [r.id]: e.target.value})}/></label>
              <div className="kx-btn-row">
                <button type="button" className="kx-btn is-solid" data-tone="green" disabled={!!busy} onClick={() => void resolve(r.id, 'completed')}><Check size={17}/>{t('نُفّذ الحذف', 'Mark done')}</button>
                <button type="button" className="kx-btn is-soft" data-tone="slate" disabled={!!busy} onClick={() => void resolve(r.id, 'declined')}><X size={17}/>{t('رفض', 'Decline')}</button>
              </div>
            </>}
          </article>;
        })}</div>}
  </Card>;
}
