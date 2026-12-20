'use client';
// The «تقديم عذر غياب» form of the Parent Portal, in the order of Madrasati's own steps: the child, the kind of absence, the first and last day, an optional
// report (one PDF or JPG up to 2 MB, with a button to take it off) and an optional reason, then «حفظ», which leaves the request «under review».
// Below it, her requests with where each stands. lib/absence-notices.ts holds the rules, app/api/parent/absence the route. The server decides; the form
// only says what is wrong early.
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {CalendarX2, Check, Clock, Paperclip, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {ABSENCE_KINDS, ABSENCE_LIMITS, KIND_LABELS, hijriDay, schoolDaysIn} from '../../lib/absence-notices';
import type {AbsenceKind} from '../../lib/absence-notices';
import {isSchoolDay} from '../../lib/school-calendar';
import type {Holiday} from '../../lib/school-calendar';
import {excuseSizeLabel, prepareExcuseFile} from './excuse-file';

export type AbsenceChild = {key?: string; schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Can = {change: boolean; cancel: boolean; end: 'cancel' | 'shorten' | null; attach: boolean};
type Review = 'under_review' | 'reviewed' | 'cancelled';
type Notice = {id: string; schoolId: string; schoolName: string; studentId: string; studentName: string; from: string; to: string; kind: AbsenceKind; note: string; file: {name: string; mime: string; size: number} | null; status: string; review: Review; seen: boolean; can: Can};

const TONE: Record<string, Tone> = {hospital: 'blue', sick: 'red', travel: 'teal', family: 'amber', other: 'slate'};
const REVIEW_TONE: Record<Review, Tone> = {under_review: 'amber', reviewed: 'green', cancelled: 'slate'};

export default function AbsenceNotice({child, students, language}: {child: AbsenceChild; students?: AbsenceChild[]; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const kids = students && students.length ? students : [child];
  const [today, setToday] = useState('');
  const [earliestDay, setEarliestDay] = useState('');
  const [lastDay, setLastDay] = useState('');
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => setTick((n) => n + 1);
  // The form, step by step: the child, the kind, the days, the report, the reason.
  const [who, setWho] = useState(`${child.schoolId}:${child.id}`);
  const [kind, setKind] = useState<AbsenceKind>('sick');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let live = true;
    requestApi('/api/parent/absence').then((answer) => {
      if (!live) return;
      setToday(answer.today);
      setEarliestDay(answer.earliestDay ?? '');
      setLastDay(answer.lastDay);
      setHolidays((answer.holidays ?? []).map((h: {name: string; nameEn: string; start: string; end: string}) => ({name: h.name, nameEn: h.nameEn, start: h.start, end: h.end})));
      setNotices(answer.notices);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل طلبات العذر', 'Could not load the excuse requests'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  const fail = (e: unknown, fallback: string) => setError(e instanceof Error ? e.message : fallback);
  function reset() {
    setFrom(''); setTo(''); setNote(''); setKind('sick'); setFile(null);
    if (picker.current) picker.current.value = '';
  }
  function removeFile() {
    setFile(null);
    if (picker.current) picker.current.value = '';
  }
  async function choose(picked: File | undefined) {
    if (!picked) return;
    setError('');
    const prepared = await prepareExcuseFile(picked);
    if (!prepared.ok) {
      removeFile();
      setError(prepared.reason === 'type' ? t('المرفق يجب أن يكون ملف PDF أو JPG واحدًا', 'The attachment must be one PDF or JPG file') : t('الحد الأقصى للمرفق 2 ميجابايت', 'The attachment can be 2 MB at most'));
      return;
    }
    setFile(prepared.file);
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const kid = kids.find((entry) => `${entry.schoolId}:${entry.id}` === who) ?? child;
    setBusy(true); setError(''); setMessage('');
    try {
      // One request carries the excuse and its report, so a saved request never waits for a file that did not arrive.
      if (file) {
        const form = new FormData();
        for (const [name, value] of Object.entries({op: 'create', schoolId: kid.schoolId, studentId: kid.id, from, to, kind, note})) form.append(name, value);
        form.append('file', file);
        await requestApi('/api/parent/absence', {method: 'POST', body: form});
      } else {
        await requestApi('/api/parent/absence', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'create', schoolId: kid.schoolId, studentId: kid.id, from, to, kind, note})});
      }
      setMessage(t('تم حفظ طلب العذر، وهو الآن قيد المراجعة.', 'The excuse request was saved. It is now under review.'));
      reset();
      reload();
    } catch (e2) {
      fail(e2, t('تعذر حفظ طلب العذر', 'Could not save the request'));
    } finally {
      setBusy(false);
    }
  }
  async function cancel(n: Notice) {
    setBusy(true); setError(''); setMessage('');
    try {
      await requestApi('/api/parent/absence', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'cancel', id: n.id})});
      setMessage(n.can.end === 'shorten' ? t('أُنهي الطلب، وبقيت الأيام السابقة مسجلة.', 'The request was ended; the days already gone stay on record.') : t('أُلغي الطلب.', 'The request was cancelled.'));
    } catch (e2) {
      fail(e2, t('تعذر إلغاء الطلب', 'Could not cancel the request'));
    } finally {
      setBusy(false);
      reload();
    }
  }

  const dayOff = (day: string) => Boolean(day && !isSchoolDay(day, holidays));
  const orderBad = Boolean(from && to && to < from);
  const tooEarly = Boolean(from && earliestDay && from < earliestDay);
  const blocked = dayOff(from) || dayOff(to) || orderBad || tooEarly;
  const days = from && to && !blocked ? schoolDaysIn(from, to, holidays) : 0;
  const kindLabel = (k: string) => KIND_LABELS[k as AbsenceKind]?.[language] ?? k;
  const reviewLabel = (r: Review) => (r === 'under_review' ? t('قيد المراجعة', 'Under review') : r === 'reviewed' ? t('تمت المراجعة', 'Reviewed') : t('ملغى', 'Cancelled'));
  const hijri = (day: string) => { const value = hijriDay(day); return value ? `${value} ${t('هـ', 'AH')}` : ''; };
  const sameDay = (n: Notice) => (n.from === n.to ? n.from : `${n.from} → ${n.to}`);
  const fileUrl = (id: string) => `/api/parent/absence/file?id=${encodeURIComponent(id)}`;
  const place = (n: Notice) => (n.status === 'cancelled' ? '' : n.to < today ? t('انتهى', 'Finished') : n.from <= today ? t('جارٍ', 'Current') : t('قادم', 'Coming'));
  const manySchools = new Set(kids.map((entry) => entry.schoolId)).size > 1;

  return <div className="kx-grid">
    <Card tourId="absence-form" tone="red" icon={<CalendarX2 size={18}/>} title={t('تقديم عذر غياب', 'Submit an absence excuse')}
      description={t('اختر الابن ونوع الغياب والتاريخ، وأرفق التقرير إن وجد، ثم احفظ ليصل الطلب إلى المدرسة قيد المراجعة.', 'Choose the child, the kind of absence and the dates, attach the report if there is one, then save. The request reaches the school under review.')}>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}
      <form className="kx-grid" onSubmit={send}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('اسم الطالب *', 'Student name *')}
            <select className="kx-input" required value={who} disabled={kids.length === 1} onChange={(e) => setWho(e.target.value)}>
              {kids.map((entry) => <option key={`${entry.schoolId}:${entry.id}`} value={`${entry.schoolId}:${entry.id}`}>{entry.name}{manySchools ? ` — ${entry.schoolName}` : ''}</option>)}
            </select>
          </label>
          <label className="kx-field">{t('نوع الغياب *', 'Absence type *')}
            <select className="kx-input" required value={kind} onChange={(e) => setKind(e.target.value as AbsenceKind)}>
              {ABSENCE_KINDS.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
            </select>
          </label>
          <label className="kx-field">{t('تاريخ البداية *', 'Start date *')}
            <input className="kx-input" type="date" required dir="ltr" value={from} min={earliestDay || undefined} max={lastDay || undefined} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }}/>
            {hijri(from) && <span className="parent-small-time" dir="ltr">{hijri(from)}</span>}
            {dayOff(from) && <span className="parent-small-time" role="alert">{t('هذا اليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة.', 'That day is a day off (Friday, Saturday or a holiday). Choose a school day.')}</span>}
            {tooEarly && <span className="parent-small-time" role="alert">{t(`يمكن تقديم العذر خلال ${ABSENCE_LIMITS.pastSchoolDays} أيام دراسية من يوم الغياب فقط.`, `An excuse can be sent within ${ABSENCE_LIMITS.pastSchoolDays} school days of the absence only.`)}</span>}
          </label>
          <label className="kx-field">{t('تاريخ النهاية *', 'End date *')}
            <input className="kx-input" type="date" required dir="ltr" value={to} min={from || earliestDay || undefined} max={lastDay || undefined} onChange={(e) => setTo(e.target.value)}/>
            {hijri(to) && <span className="parent-small-time" dir="ltr">{hijri(to)}</span>}
            {dayOff(to)
              ? <span className="parent-small-time" role="alert">{t('هذا اليوم عطلة. اختر يوم دراسة.', 'That day is a day off. Choose a school day.')}</span>
              : orderBad
                ? <span className="parent-small-time" role="alert">{t('يجب ألا يكون قبل تاريخ البداية.', 'It cannot be before the start date.')}</span>
                : days > 0 && <span className="parent-small-time"><Clock size={13}/> {t(`${days} يوم دراسة`, `${days} school day(s)`)}</span>}
          </label>
          <div className="kx-field">{t('إرفاق التقرير', 'Attach the report')}
            <input ref={picker} type="file" hidden accept="application/pdf,image/jpeg" onChange={(e) => { void choose(e.target.files?.[0]); }}/>
            {file
              ? <span className="kx-btn-row"><span className="parent-small-time"><Paperclip size={13}/> {file.name} ({excuseSizeLabel(file.size)})</span>
                <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} aria-label={t('إزالة المرفق', 'Remove the attachment')} onClick={removeFile}><X size={13}/></button></span>
              : <button type="button" className="kx-btn" disabled={busy} onClick={() => picker.current?.click()}><Paperclip size={16}/>{t('إرفاق ملف', 'Attach a file')}</button>}
            <span className="parent-small-time">{t('ملف PDF أو JPG واحد، حتى 2 ميجابايت.', 'One PDF or JPG file, up to 2 MB.')}</span>
          </div>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('سبب الغياب (اختياري)', 'Reason for the absence (optional)')}
            <textarea className="kx-input" rows={3} maxLength={ABSENCE_LIMITS.note.max} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={t('مثال: مراجعة طبية.', 'For example: a medical visit.')}/>
          </label>
        </div>
        <p className="parent-small-time">{t(`الغياب السابق خلال ${ABSENCE_LIMITS.pastSchoolDays} أيام دراسية من يوم الغياب، والغياب المستقبلي متاح.`, `A past absence can be excused within ${ABSENCE_LIMITS.pastSchoolDays} school days of the day of absence; a future absence can be announced.`)}</p>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="red" disabled={busy || loading || blocked || !from || !to}><Check size={18}/>{t('حفظ', 'Save')}</button>
        </div>
      </form>
    </Card>

    <Card tourId="absence-list" tone="blue" icon={<Clock size={18}/>} title={t('طلبات العذر', 'My excuse requests')} description={t('كل طلب وحالته: قيد المراجعة حتى تطلع عليه المدرسة.', 'Each request and where it stands: under review until the school has read it.')}>
      {notices.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('الأيام', 'Days')}</th><th>{t('نوع الغياب', 'Type')}</th><th>{t('المرفق', 'Attachment')}</th><th>{t('الحالة', 'Status')}</th><th/></tr></thead><tbody>{notices.map((n) => <tr key={n.id}>
          <td>{n.studentName}</td>
          <td dir="ltr">{sameDay(n)}{hijri(n.from) && <span className="parent-small-time">{hijri(n.from)}{n.to !== n.from && ` → ${hijri(n.to)}`}</span>}{place(n) && <span className="parent-small-time">{place(n)}</span>}</td>
          <td><Badge tone={TONE[n.kind] || 'slate'}>{kindLabel(n.kind)}</Badge>{n.note && <span className="parent-small-time">{n.note}</span>}</td>
          <td>{n.file ? <a href={fileUrl(n.id)}><Paperclip size={13}/> {n.file.name}</a> : <span className="parent-small-time">—</span>}</td>
          <td><Badge tone={REVIEW_TONE[n.review] || 'slate'}>{reviewLabel(n.review)}</Badge></td>
          <td>{n.can.end && <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => { void cancel(n); }}>{n.can.end === 'shorten' ? t('إنهاء الغياب', 'End the absence') : t('إلغاء', 'Cancel')}</button>}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<CalendarX2 size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم تقدّم أي طلب عذر غياب', 'You have not submitted an absence excuse')}</Empty>}
    </Card>
  </div>;
}
