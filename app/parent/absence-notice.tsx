'use client';
// The "Tell the school your child will be absent" section of the Parent Portal: one form for the chosen child (the first and last day, the reason,
// a note and an optional attachment) and the notices already made for him, which can be moved to other days or cancelled until their first day.
// lib/absence-notices.ts holds the rules, app/api/parent/absence the route. The server decides; the form only says what is wrong early.
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {CalendarX2, Check, Clock, Paperclip, Pencil, Trash2, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {ABSENCE_KINDS, ABSENCE_LIMITS, KIND_LABELS, schoolDaysIn} from '../../lib/absence-notices';
import type {AbsenceKind} from '../../lib/absence-notices';
import {isSchoolDay} from '../../lib/school-calendar';
import type {Holiday} from '../../lib/school-calendar';

export type AbsenceChild = {schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Can = {change: boolean; cancel: boolean; end: 'cancel' | 'shorten' | null; attach: boolean};
type Notice = {id: string; schoolId: string; studentId: string; from: string; to: string; kind: AbsenceKind; note: string; file: {name: string; mime: string; size: number} | null; status: string; seen: boolean; can: Can};

const TONE: Record<string, Tone> = {hospital: 'blue', sick: 'red', travel: 'teal', family: 'amber', other: 'slate'};

export default function AbsenceNotice({child, language}: {child: AbsenceChild; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [today, setToday] = useState('');
  const [lastDay, setLastDay] = useState('');
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => setTick((n) => n + 1);
  // The form: a new notice, or the one being moved (editing = its id).
  const [editing, setEditing] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<AbsenceKind>('sick');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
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
      setLastDay(answer.lastDay);
      setHolidays((answer.holidays ?? []).map((h: {name: string; nameEn: string; start: string; end: string}) => ({name: h.name, nameEn: h.nameEn, start: h.start, end: h.end})));
      setNotices(answer.notices);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل إبلاغات الغياب', 'Could not load the absence notices'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  const fail = (e: unknown, fallback: string) => setError(e instanceof Error ? e.message : fallback);
  const post = (body: Record<string, unknown>) => requestApi('/api/parent/absence', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function upload(id: string, chosen: File) {
    const form = new FormData();
    form.append('id', id);
    form.append('file', chosen);
    await requestApi('/api/parent/absence/file', {method: 'POST', body: form});
  }
  function reset() {
    setEditing(''); setFrom(''); setTo(''); setNote(''); setKind('sick'); setFile(null);
    if (picker.current) picker.current.value = '';
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      if (editing) {
        await post({op: 'update', id: editing, from, to, kind, note});
        if (file) await upload(editing, file);
        setMessage(t('تم تعديل الإبلاغ.', 'The notice was changed.'));
      } else {
        const made = await post({op: 'create', schoolId: child.schoolId, studentId: child.id, from, to, kind, note});
        if (file) {
          // The notice is already saved: a file that fails to go up leaves it in place and says so.
          try { await upload(made.id, file); } catch (e2) { setMessage(''); fail(e2, t('وصل الإبلاغ لكن تعذر رفع المرفق. أضفه من القائمة.', 'The notice was saved but the attachment did not upload. Add it from the list.')); reset(); reload(); setBusy(false); return; }
        }
        setMessage(t('وصل إبلاغ الغياب إلى المدرسة. لا حاجة للاتصال بها.', 'The school has your absence notice. There is no need to phone.'));
      }
      reset();
      reload();
    } catch (e2) {
      fail(e2, t('تعذر حفظ الإبلاغ', 'Could not save the notice'));
    } finally {
      setBusy(false);
    }
  }
  async function act(body: Record<string, unknown>, done: string, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { await post(body); setMessage(done); } catch (e2) { fail(e2, fallback); } finally { setBusy(false); reload(); }
  }
  async function attach(id: string, chosen: File | undefined) {
    if (!chosen) return;
    setBusy(true); setError(''); setMessage('');
    try { await upload(id, chosen); setMessage(t('تم حفظ المرفق.', 'The attachment was saved.')); } catch (e2) { fail(e2, t('تعذر رفع المرفق', 'Could not upload the attachment')); } finally { setBusy(false); reload(); }
  }
  function edit(notice: Notice) {
    setEditing(notice.id); setFrom(notice.from); setTo(notice.to); setKind(notice.kind); setNote(notice.note); setFile(null); setError(''); setMessage('');
  }

  const dayOff = (day: string) => Boolean(day && !isSchoolDay(day, holidays));
  const orderBad = Boolean(from && to && to < from);
  const blocked = dayOff(from) || dayOff(to) || orderBad || (kind === 'other' && note.trim().length < ABSENCE_LIMITS.note.otherMin);
  const days = from && to && !blocked ? schoolDaysIn(from, to, holidays) : 0;
  const mine = notices.filter((n) => n.schoolId === child.schoolId && n.studentId === child.id);
  const kindLabel = (k: string) => KIND_LABELS[k as AbsenceKind]?.[language] ?? k;
  const sameDay = (n: Notice) => (n.from === n.to ? n.from : `${n.from} → ${n.to}`);
  const fileUrl = (id: string) => `/api/parent/absence/file?id=${encodeURIComponent(id)}`;

  return <div className="kx-grid">
    <Card tourId="absence-form" tone="red" icon={<CalendarX2 size={18}/>} title={editing ? t('تعديل إبلاغ الغياب', 'Change the absence notice') : t(`إبلاغ غياب لـ ${child.name}`, `Absence notice for ${child.name}`)}
      description={t('أبلغ المدرسة بغياب ابنك مسبقًا أو في اليوم نفسه، واختر السبب. تصل الرسالة إلى وكيل شؤون الطلاب في الصباح، ولا حاجة للاتصال بك. يمكنك التعديل أو الإلغاء حتى بداية يوم الغياب.', 'Tell the school in advance, or on the day, that your child will be away, and pick the reason. Student Affairs sees it in the morning and does not need to phone you. You can change or cancel it until the first day.')}>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}
      <form className="kx-grid" onSubmit={send}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('من يوم', 'From day')}
            <input className="kx-input" type="date" required dir="ltr" value={from} min={today || undefined} max={lastDay || undefined} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }}/>
            {dayOff(from) && <span className="parent-small-time" role="alert">{t('هذا اليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة.', 'That day is a day off (Friday, Saturday or a holiday). Choose a school day.')}</span>}
          </label>
          <label className="kx-field">{t('إلى يوم', 'To day')}
            <input className="kx-input" type="date" required dir="ltr" value={to} min={from || today || undefined} max={lastDay || undefined} onChange={(e) => setTo(e.target.value)}/>
            {dayOff(to)
              ? <span className="parent-small-time" role="alert">{t('هذا اليوم عطلة. اختر يوم دراسة.', 'That day is a day off. Choose a school day.')}</span>
              : orderBad
                ? <span className="parent-small-time" role="alert">{t('يجب ألا يكون قبل يوم البداية.', 'It cannot be before the first day.')}</span>
                : days > 0 && <span className="parent-small-time"><Clock size={13}/> {t(`${days} يوم دراسة`, `${days} school day(s)`)}</span>}
          </label>
          <label className="kx-field">{t('سبب الغياب', 'Reason')}
            <select className="kx-input" value={kind} onChange={(e) => setKind(e.target.value as AbsenceKind)}>
              {ABSENCE_KINDS.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
            </select>
          </label>
          <label className="kx-field">{t('مرفق (اختياري)', 'Attachment (optional)')}
            <input ref={picker} className="kx-input" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)}/>
            <span className="parent-small-time"><Paperclip size={13}/> {t('تقرير طبي أو تذكرة سفر: PDF أو صورة حتى 8 ميجابايت.', 'A medical report or a ticket: PDF or photo up to 8 MB.')}</span>
          </label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{kind === 'other' ? t('اكتب السبب', 'Write the reason') : t('ملاحظة (اختياري)', 'Note (optional)')}
            <textarea className="kx-input" rows={3} maxLength={ABSENCE_LIMITS.note.max} required={kind === 'other'} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={t('مثال: موعد عيادة العيون الساعة 9', 'For example: an eye clinic appointment at 9')}/>
          </label>
        </div>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="red" disabled={busy || loading || blocked || !from || !to}><CalendarX2 size={18}/>{editing ? t('حفظ التعديل', 'Save the change') : t('إرسال إبلاغ الغياب', 'Send the absence notice')}</button>
          {editing && <button type="button" className="kx-btn" disabled={busy} onClick={reset}>{t('إلغاء التعديل', 'Stop editing')}</button>}
        </div>
      </form>
    </Card>

    <Card tourId="absence-list" tone="blue" icon={<Clock size={18}/>} title={t('إبلاغاتي لهذا الابن', 'My notices for this child')} description={t('الإبلاغات القادمة والحالية وما انتهى حديثًا.', 'Coming, current and recently finished notices.')}>
      {mine.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الأيام', 'Days')}</th><th>{t('السبب', 'Reason')}</th><th>{t('المرفق', 'Attachment')}</th><th/></tr></thead><tbody>{mine.map((n) => <tr key={n.id}>
          <td dir="ltr">{sameDay(n)}<span className="parent-small-time">{n.status === 'cancelled' ? t('ملغى', 'Cancelled') : n.to < today ? t('انتهى', 'Finished') : n.from <= today ? t('جارٍ', 'Current') : t('قادم', 'Coming')}</span></td>
          <td><Badge tone={TONE[n.kind] || 'slate'}>{kindLabel(n.kind)}</Badge>{n.note && <span className="parent-small-time">{n.note}</span>}{n.seen && <span className="parent-small-time">{t('اطلعت عليه المدرسة', 'The school has read it')}</span>}</td>
          <td>{n.file ? <><a href={fileUrl(n.id)}><Paperclip size={13}/> {n.file.name}</a>{n.can.attach && <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} aria-label={t('حذف المرفق', 'Remove the attachment')} onClick={() => { void act({op: 'remove_file', id: n.id}, t('حُذف المرفق.', 'The attachment was removed.'), t('تعذر حذف المرفق', 'Could not remove the attachment')); }}><Trash2 size={13}/></button>}</> : n.can.attach
            ? <label className="kx-btn is-small"><Paperclip size={13}/> {t('إرفاق ملف', 'Add a file')}<input type="file" hidden accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => { void attach(n.id, e.target.files?.[0]); e.target.value = ''; }}/></label> : <span className="parent-small-time">—</span>}</td>
          <td>
            {n.can.change && <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => edit(n)}><Pencil size={13}/> {t('تعديل', 'Change')}</button>}
            {n.can.end && <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => { void act({op: 'cancel', id: n.id}, n.can.end === 'shorten' ? t('أُنهي الإبلاغ، وبقيت الأيام السابقة مسجلة.', 'The notice was ended; the days already gone stay on record.') : t('أُلغي الإبلاغ.', 'The notice was cancelled.'), t('تعذر إلغاء الإبلاغ', 'Could not cancel the notice')); }}>{n.can.end === 'shorten' ? t('إنهاء الغياب', 'End the absence') : t('إلغاء', 'Cancel')}</button>}
          </td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<CalendarX2 size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم ترسل أي إبلاغ غياب لهذا الابن', 'You have not sent an absence notice for this child')}</Empty>}
    </Card>
  </div>;
}
