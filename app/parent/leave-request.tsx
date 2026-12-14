'use client';
// The "Leave request" (Istithan) section of the Parent Portal: one form for the chosen child (the date and the reason), and the requests
// already sent for that child with the school's answer. lib/leave-requests.ts holds the rules, app/api/parent/leave the route.
// A request is taken only on a school day (not Friday, Saturday or a holiday) and only inside the school's hours (8:00 to 12:30 unless the
// school set others): outside them the form says so and the button stays off. The server decides; lib/school-calendar.ts is the shared rule.
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {CalendarOff, Check, Clock, DoorOpen, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {LEAVE_LIMITS, STATUS_LABELS, addDays} from '../../lib/leave-requests';
import {isSchoolDay, leaveWindow, saudiNow} from '../../lib/school-calendar';
import type {Holiday} from '../../lib/school-calendar';

export type LeaveChild = {schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Hours = {start: string; end: string; open: boolean; why: 'weekend' | 'holiday' | 'before' | 'after' | null; holiday: string; holidayEn: string; opensDay: string; opensAt: string};
type Leave = {id: string; schoolId: string; studentId: string; studentName: string; date: string; reason: string; status: string; createdAt: string; decidedAt: string; note: string};

const TONE: Record<string, Tone> = {pending: 'amber', approved: 'green', declined: 'red', cancelled: 'slate'};

export default function LeaveRequest({child, language}: {child: LeaveChild; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [today, setToday] = useState('');
  // The first school day a request may be for (today when it is one): the date field starts there. The server decides; this only presents it.
  const [earliest, setEarliest] = useState('');
  const [hours, setHours] = useState<Hours | null>(null);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  // The server's time (milliseconds), kept moving by the device's clock from the offset seen at load, so a wrong phone clock does not open or
  // close the form. Moved on every 30 seconds so the form closes by itself when the school day ends.
  const [nowMs, setNowMs] = useState(0);
  const skew = useRef(0);
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now() + skew.current), 30_000);
    return () => clearInterval(timer);
  }, []);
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
      setHours(answer.schools?.[child.schoolId] ?? null);
      setHolidays((answer.holidays ?? []).map((h: {name: string; nameEn: string; start: string; end: string}) => ({name: h.name, nameEn: h.nameEn, start: h.start, end: h.end})));
      const server = typeof answer.now === 'string' ? Date.parse(answer.now) : NaN;
      skew.current = Number.isFinite(server) ? server - Date.now() : 0;
      setNowMs(Number.isFinite(server) ? server : Date.now());
      setRequests(answer.requests);
      setDate((current) => (!current || current < first ? first : current));
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : language === 'en' ? 'Could not load the leave requests' : 'تعذر تحميل طلبات الاستئذان');
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language, child.schoolId]);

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
  // Whether a request can be sent right now, from the school's hours and the holiday list (the server's answer at load, then the clock).
  const opening = hours && nowMs ? leaveWindow(saudiNow(new Date(nowMs)), {start: hours.start, end: hours.end}, holidays) : null;
  const closed = Boolean(opening && !opening.open);
  const dayProblem = Boolean(date && !isSchoolDay(date, holidays));
  const dayName = (day: string | null) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long'}) : '');
  const holidayName = opening?.holiday ? (language === 'en' && opening.holiday.nameEn ? opening.holiday.nameEn : opening.holiday.name) : '';
  const opens = opening && !opening.open && opening.opensDay ? (opening.why === 'before' ? t(`اليوم الساعة ${hours?.start}`, `today at ${hours?.start}`) : t(`${dayName(opening.opensDay)} الساعة ${hours?.start}`, `${dayName(opening.opensDay)} at ${hours?.start}`)) : '';
  const whyClosed = !opening || opening.open ? '' : opening.why === 'before'
    ? t(`طلبات الاستئذان تُقبل في أيام الدراسة من الساعة ${hours?.start} إلى ${hours?.end}. تُفتح ${opens}.`, `Leave requests are taken on school days from ${hours?.start} to ${hours?.end}. They open ${opens}.`)
    : opening.why === 'after'
      ? t(`انتهى وقت طلب الاستئذان لليوم (من ${hours?.start} إلى ${hours?.end}). تُفتح الطلبات من جديد ${opens}.`, `Leave requests are closed for today (${hours?.start} to ${hours?.end}). They open again ${opens}.`)
      : opening.why === 'holiday'
        ? t(`اليوم إجازة${holidayName ? ` (${holidayName})` : ''}، فلا تُقبل طلبات الاستئذان. تُفتح الطلبات ${opens}.`, `Today is a holiday${holidayName ? ` (${holidayName})` : ''}, so leave requests are not taken. They open again ${opens}.`)
        : t(`اليوم من عطلة نهاية الأسبوع (الجمعة والسبت)، فلا تُقبل طلبات الاستئذان. تُفتح الطلبات ${opens}.`, `Today is the weekend (Friday and Saturday), so leave requests are not taken. They open again ${opens}.`);
  const stamp = (iso: string) => (iso ? new Date(iso).toLocaleString(language === 'en' ? 'en-GB' : 'ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'short'}) : '');

  return <div className="kx-grid">
    <Card tourId="leave-form" tone="amber" icon={<DoorOpen size={18}/>} title={t(`طلب استئذان لـ ${child.name}`, `Leave request for ${child.name}`)}
      description={t('اختر التاريخ واكتب السبب، وسيصل الطلب إلى وكيل شؤون الطلاب ليوافق عليه أو يعتذر.', 'Pick the date and write the reason. Student Affairs will approve or decline it.')}>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      {closed && <Notice tone="amber" icon={<CalendarOff size={18}/>} role="status">{whyClosed}</Notice>}
      <form className="kx-grid" onSubmit={send}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('تاريخ الاستئذان', 'Date')}
            <input className="kx-input" type="date" required dir="ltr" value={date} min={earliest || today || undefined} max={last || undefined} onChange={(e) => setDate(e.target.value)}/>
            {dayProblem
              ? <span className="parent-small-time" role="alert">{t('هذا اليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة.', 'That day is a day off (Friday, Saturday or a holiday). Choose a school day.')}</span>
              : hours && <span className="parent-small-time">{t(`تُقبل الطلبات في أيام الدراسة من الساعة ${hours.start} إلى ${hours.end} (بتوقيت الرياض)، لليوم أو لأيام الدراسة القادمة.`, `Requests are taken on school days from ${hours.start} to ${hours.end} (Riyadh time), for today or a coming school day.`)}</span>}
          </label>
          <label className="kx-field">{t('سبب الاستئذان', 'Reason')}
            <textarea className="kx-input" required rows={3} minLength={LEAVE_LIMITS.reason.min} maxLength={LEAVE_LIMITS.reason.max} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder={t('مثال: موعد في المستشفى', 'For example: a hospital appointment')}/>
          </label>
        </div>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="amber" disabled={busy || loading || closed || dayProblem || !date || !reason.trim()}><DoorOpen size={18}/>{t('إرسال طلب الاستئذان', 'Send the request')}</button></div>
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
