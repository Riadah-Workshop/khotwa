'use client';
// The "Leave request" (Istithan) section of the Parent Portal: one form for the chosen child (the date and the reason), and the requests
// already sent for that child with the school's answer. lib/leave-requests.ts holds the rules, app/api/parent/leave the route.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, Clock, DoorOpen, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {LEAVE_LIMITS, STATUS_LABELS, addDays} from '../../lib/leave-requests';

export type LeaveChild = {schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Leave = {id: string; schoolId: string; studentId: string; studentName: string; date: string; reason: string; status: string; createdAt: string; decidedAt: string; note: string};

const TONE: Record<string, Tone> = {pending: 'amber', approved: 'green', declined: 'red', cancelled: 'slate'};

export default function LeaveRequest({child, language}: {child: LeaveChild; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [today, setToday] = useState('');
  // The first day a request may be for right now: today until the same-day hour (12 noon, Riyadh), then tomorrow. The server decides; this only starts the field there.
  const [earliest, setEarliest] = useState('');
  const [requests, setRequests] = useState<Leave[]>([]);
  // Loading is derived, not set inside the effect: the list is current once the answer for this `tick` has arrived.
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => setTick((n) => n + 1);
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let live = true;
    requestApi('/api/parent/leave').then((answer) => {
      if (!live) return;
      const first: string = answer.earliest || answer.today;
      setToday(answer.today);
      setEarliest(first);
      setRequests(answer.requests);
      setDate((current) => (!current || current < first ? first : current));
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : language === 'en' ? 'Could not load the leave requests' : 'تعذر تحميل طلبات الاستئذان');
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
  }, [tick, language]);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await requestApi('/api/parent/leave', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'create', schoolId: child.schoolId, studentId: child.id, date, reason})});
      setReason('');
      setNotice(t('وصل طلب الاستئذان إلى شؤون الطلاب. سيصلك إشعار بالرد.', 'Your request reached Student Affairs. You will get a notification with the answer.'));
      reload();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : t('تعذر إرسال الطلب', 'Could not send the request'));
    } finally {
      setBusy(false);
    }
  }
  async function cancel(id: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await requestApi('/api/parent/leave', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'cancel', id})});
      setNotice(t('أُلغي الطلب.', 'The request was cancelled.'));
      reload();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : t('تعذر إلغاء الطلب', 'Could not cancel the request'));
      reload();
    } finally {
      setBusy(false);
    }
  }

  const mine = requests.filter((r) => r.schoolId === child.schoolId && r.studentId === child.id);
  const last = today ? addDays(today, LEAVE_LIMITS.daysAhead) : '';
  const todayClosed = Boolean(today && earliest && earliest > today);
  const stamp = (iso: string) => (iso ? new Date(iso).toLocaleString(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'short'}) : '');

  return <div className="kx-grid">
    <Card tourId="leave-form" tone="amber" icon={<DoorOpen size={18}/>} title={t(`طلب استئذان لـ ${child.name}`, `Leave request for ${child.name}`)}
      description={t('اختر التاريخ واكتب السبب، وسيصل الطلب إلى وكيل شؤون الطلاب ليوافق عليه أو يعتذر.', 'Pick the date and write the reason. Student Affairs will approve or decline it.')}>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      {todayClosed && <Notice tone="amber" icon={<Clock size={18}/>} role="status">{t(`انتهى وقت طلب الاستئذان لليوم (حتى الساعة ${LEAVE_LIMITS.sameDayUntilHour} ظهرًا). أقرب يوم متاح الآن هو الغد.`, `Leave requests for today closed at ${LEAVE_LIMITS.sameDayUntilHour} noon. The earliest day you can ask for now is tomorrow.`)}</Notice>}
      <form className="kx-grid" onSubmit={send}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('تاريخ الاستئذان', 'Date')}
            <input className="kx-input" type="date" required dir="ltr" value={date} min={earliest || today || undefined} max={last || undefined} onChange={(e) => setDate(e.target.value)}/>
            {!todayClosed && <span className="parent-small-time">{t(`طلب الاستئذان لليوم الحالي مقبول حتى الساعة ${LEAVE_LIMITS.sameDayUntilHour} ظهرًا (بتوقيت الرياض). بعد ذلك اختر الغد أو ما بعده.`, `A request for today is accepted until ${LEAVE_LIMITS.sameDayUntilHour} noon (Riyadh time). After that, choose tomorrow or a later day.`)}</span>}
          </label>
          <label className="kx-field">{t('سبب الاستئذان', 'Reason')}
            <textarea className="kx-input" required rows={3} minLength={LEAVE_LIMITS.reason.min} maxLength={LEAVE_LIMITS.reason.max} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder={t('مثال: موعد في المستشفى', 'For example: a hospital appointment')}/>
          </label>
        </div>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="amber" disabled={busy || loading || !date || !reason.trim()}><DoorOpen size={18}/>{t('إرسال طلب الاستئذان', 'Send the request')}</button></div>
      </form>
    </Card>

    <Card tourId="leave-list" tone="blue" icon={<Clock size={18}/>} title={t('طلباتي لهذا الابن', 'My requests for this child')} description={t('آخر الطلبات وحالتها.', 'Your latest requests and where they stand.')}>
      {mine.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('التاريخ', 'Date')}</th><th>{t('السبب', 'Reason')}</th><th>{t('الحالة', 'Status')}</th><th/></tr></thead><tbody>{mine.map((r) => <tr key={r.id}>
          <td dir="ltr">{r.date}</td>
          <td>{r.reason}{r.note && <span className="parent-small-time">{t('ملاحظة المدرسة: ', 'School note: ')}{r.note}</span>}</td>
          <td><Badge tone={TONE[r.status] || 'slate'}>{STATUS_LABELS[r.status as keyof typeof STATUS_LABELS]?.[language] ?? r.status}</Badge>{r.decidedAt && <span className="parent-small-time">{stamp(r.decidedAt)}</span>}</td>
          <td>{r.status === 'pending' && <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => { void cancel(r.id); }}>{t('إلغاء الطلب', 'Cancel')}</button>}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<DoorOpen size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم ترسل أي طلب استئذان لهذا الابن بعد', 'You have not sent a leave request for this child yet')}</Empty>}
    </Card>
  </div>;
}
