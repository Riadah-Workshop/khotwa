'use client';
// The "Complaints" section of the Parent Portal: a parent tells Student Affairs that something happened to his child (the child was hit, someone said
// bad words to him, bullying, belongings taken, a safety worry), follows what the school does, and answers back on the same ticket. Student Affairs
// reads it as new, investigates and replies here; the school's private notes are never shown.
// lib/complaints.ts holds the rules, app/api/parent/complaints the route. The server decides; the form only says what is wrong early.
import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, Paperclip, TriangleAlert, Plus, RefreshCw, Send, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {requestApi} from '../../lib/client-api';
import {COMPLAINT_KINDS, COMPLAINT_LIMITS, KIND_LABELS, STATUS_LABELS} from '../../lib/complaints';
import type {ComplaintKind, ComplaintStatus} from '../../lib/complaints';
import {FamilyFiles, chooseFamilyFile, uploadFamilyFile} from './family-files';
import type {PortalFile} from './family-files';

export type ComplaintChild = {key: string; schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Ticket = {id: string; schoolId: string; studentId: string; kind: ComplaintKind; status: ComplaintStatus; details: string; eventDay: string; place: string; people: string; messages: number; createdAt: string; updatedAt: string; closedAt: string; closedBy: string; unread: boolean};
type Message = {id: string; by: 'parent' | 'school'; name: string; text: string; at: string};
type Tone = 'amber' | 'blue' | 'green' | 'slate';

const STATUS_TONE: Record<ComplaintStatus, Tone> = {open: 'amber', investigating: 'blue', answered: 'green', closed: 'slate'};
const dayOf = (stamp: string) => stamp.slice(0, 10);
const timeOf = (stamp: string) => `${stamp.slice(0, 10)} ${new Date(stamp).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Riyadh'})}`;
/** Today in Riyadh, as YYYY-MM-DD (the latest day a complaint may say it happened). */
const riyadhToday = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

/** How many replies of the school each child has waiting, keyed `${schoolId}:${studentId}`, for the badge on the tab. `refresh` reloads it. */
export function useUnreadComplaints(refresh: unknown): Record<string, number> {
  const [unread, setUnread] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    requestApi('/api/parent/complaints').then((answer) => {
      if (!live) return;
      const next: Record<string, number> = {};
      for (const item of answer.complaints as Ticket[]) {
        if (item.unread) {
          const key = `${item.schoolId}:${item.studentId}`;
          next[key] = (next[key] ?? 0) + 1;
        }
      }
      setUnread(next);
    }).catch(() => { if (live) setUnread({}); });
    return () => { live = false; };
  }, [refresh]);
  return unread;
}

export default function Complaints({child, language, onChanged}: {child: ComplaintChild; language: 'ar' | 'en'; onChanged?: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node: askNode} = useAsk();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  // The photos and files on the complaints (a failure of the family route leaves the complaints working).
  const [files, setFiles] = useState<PortalFile[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  const [kind, setKind] = useState<ComplaintKind>('hit');
  const [details, setDetails] = useState('');
  const [eventDay, setEventDay] = useState('');
  const [place, setPlace] = useState('');
  const [people, setPeople] = useState('');
  // A photo or file chosen with the new complaint: it is sent right after the complaint (the complaint must exist to hold it).
  const [pending, setPending] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const [openId, setOpenId] = useState('');
  const [thread, setThread] = useState<{complaint: Ticket; messages: Message[]} | null>(null);
  const [reply, setReply] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([requestApi('/api/parent/complaints'), requestApi('/api/parent/family').catch(() => ({files: []}))]).then(([answer, family]) => {
      if (!live) return;
      setTickets(answer.complaints);
      setFiles(family.files ?? []);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل الشكاوى', 'Could not load the complaints'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  // The open ticket with its conversation; opening a reply marks it read.
  useEffect(() => {
    if (!openId) return;
    let live = true;
    requestApi(`/api/parent/complaints?id=${encodeURIComponent(openId)}`).then(async (answer) => {
      if (!live) return;
      setThread(answer);
      if (answer.complaint.unread) {
        try {
          await requestApi('/api/parent/complaints', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'read', id: openId})});
          if (live) { reload(); onChanged?.(); }
        } catch { /* it stays unread and is marked the next time */ }
      }
    }).catch((e: unknown) => {
      if (live) setError(e instanceof Error ? e.message : t('تعذر تحميل الشكوى', 'Could not load the complaint'));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, tick, language]);

  const post = (body: Record<string, unknown>) => requestApi('/api/parent/complaints', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function run(work: () => Promise<string>, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await work()); } catch (e) { setError(e instanceof Error ? e.message : fallback); } finally { setBusy(false); reload(); onChanged?.(); }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const made = await post({op: 'create', schoolId: child.schoolId, studentId: child.id, kind, details, eventDay, place, people});
      const attached = pending;
      setDetails(''); setEventDay(''); setPlace(''); setPeople(''); setKind('hit'); setPending(null);
      if (picker.current) picker.current.value = '';
      setOpenId(made.id);
      if (attached) {
        try { await uploadFamilyFile('complaint', made.id, attached); } catch (e) {
          return t(`وصلت شكواك إلى المدرسة، لكن تعذر رفع المرفق (${e instanceof Error ? e.message : ''}). افتح الشكوى وأرفقه من جديد.`, `Your complaint reached the school, but the file could not be attached (${e instanceof Error ? e.message : ''}). Open the complaint and attach it again.`);
        }
      }
      return t('وصلت شكواك إلى وكيل شؤون الطلاب. ستجد الرد هنا في الشكوى نفسها.', 'Your complaint reached Student Affairs. You will find the reply here, on the same ticket.');
    }, t('تعذر إرسال الشكوى', 'Could not send the complaint'));
  }
  async function choosePending(picked: File | undefined) {
    if (!picked) return;
    setError('');
    const chosen = await chooseFamilyFile(picked, language);
    if ('problem' in chosen) { setPending(null); if (picker.current) picker.current.value = ''; setError(chosen.problem); return; }
    setPending(chosen.file);
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    await run(async () => { await post({op: 'reply', id: openId, text: reply}); setReply(''); return t('وصلت رسالتك إلى المدرسة.', 'Your message reached the school.'); }, t('تعذر إرسال الرسالة', 'Could not send the message'));
  }

  const mine = tickets.filter((ticket) => ticket.schoolId === child.schoolId && ticket.studentId === child.id);
  const statusName = (value: string) => STATUS_LABELS[value as ComplaintStatus]?.[language] ?? value;
  const kindName = (value: string) => KIND_LABELS[value as ComplaintKind]?.[language] ?? value;
  // The thread belongs to the ticket that is open now (a hidden ticket's thread is not shown), and to this child.
  const shown = openId !== '' && thread?.complaint.id === openId && thread.complaint.schoolId === child.schoolId && thread.complaint.studentId === child.id ? thread : null;
  const complaint = shown?.complaint;
  const closed = complaint?.status === 'closed';

  return <div className="kx-grid">
    {askNode}
    {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

    <Card tone="red" icon={<TriangleAlert size={18}/>} title={t(`شكاواي عن ${child.name}`, `My complaints about ${child.name}`)}
      description={t('إذا تعرّض ابنك للضرب أو للألفاظ السيئة أو للتنمر، اكتب شكوى هنا. يقرؤها وكيل شؤون الطلاب ويحقق فيها ويردّ عليك في الشكوى نفسها.', 'If your child was hit, spoken to with bad words or bullied, write a complaint here. Student Affairs reads it, investigates and replies on the same ticket.')}
      actions={<button type="button" className="kx-btn is-small" disabled={loading} onClick={reload}><RefreshCw size={13}/> {t('تحديث', 'Refresh')}</button>}>
      {mine.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('النوع', 'Kind')}</th><th>{t('الحالة', 'Status')}</th><th>{t('آخر تحديث', 'Last update')}</th><th/></tr></thead><tbody>{mine.map((ticket) => <tr key={ticket.id}>
          <td>{ticket.unread && <Badge tone="red">{t('رد جديد', 'New reply')}</Badge>} {kindName(ticket.kind)}</td>
          <td><Badge tone={STATUS_TONE[ticket.status]}>{statusName(ticket.status)}</Badge></td>
          <td dir="ltr">{dayOf(ticket.updatedAt)}</td>
          <td><button type="button" className="kx-btn is-small" onClick={() => { setOpenId(ticket.id === openId ? '' : ticket.id); setError(''); setMessage(''); }}>{ticket.id === openId ? t('إخفاء', 'Hide') : t('فتح', 'Open')}</button></td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<TriangleAlert size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم ترفع أي شكوى عن هذا الطالب', 'You have not raised any complaint about this student')}</Empty>}
    </Card>

    {complaint && shown && <Card tone="blue" icon={<TriangleAlert size={18}/>} title={`${kindName(complaint.kind)} — ${timeOf(complaint.createdAt)}`}
      actions={<Badge tone={STATUS_TONE[complaint.status]}>{statusName(complaint.status)}</Badge>}>
      <div className="kx-grid">
        <div style={{whiteSpace: 'pre-wrap'}}>{complaint.details}</div>
        {(complaint.eventDay || complaint.place || complaint.people) && <ul className="kx-list">
          {complaint.eventDay && <li><strong>{t('يوم الحادثة', 'Day it happened')}:</strong> <span dir="ltr">{complaint.eventDay}</span></li>}
          {complaint.place && <li><strong>{t('المكان', 'Place')}:</strong> {complaint.place}</li>}
          {complaint.people && <li><strong>{t('المعنيّون', 'People involved')}:</strong> {complaint.people}</li>}
        </ul>}
        <FamilyFiles kind="complaint" id={complaint.id} files={files} language={language} label={t('المرفقات (صور أو ملفات)', 'Attachments (photos or files)')} disabled={closed} onChanged={reload}/>
        <div role="log" aria-label={t('المحادثة', 'Conversation')}>
          {shown.messages.map((entry) => <div key={entry.id} style={{padding: '8px 10px', marginBlock: 6, borderRadius: 8, border: '1px solid #d9dee3', background: entry.by === 'school' ? '#eef6ff' : '#f6f7f8'}}>
            <small className="parent-small-time">{entry.by === 'parent' ? t('أنت', 'You') : entry.name || t('المدرسة', 'The school')} • {timeOf(entry.at)}</small>
            <div style={{whiteSpace: 'pre-wrap'}}>{entry.text}</div>
          </div>)}
          {!shown.messages.length && <small className="parent-small-time">{t('وصلت الشكوى إلى المدرسة. سيظهر الرد هنا.', 'The complaint reached the school. The reply will appear here.')}</small>}
        </div>
        {closed
          ? <Notice tone="slate" icon={<Check size={18}/>} role="status">{t(`أُغلقت هذه الشكوى بتاريخ ${dayOf(complaint.closedAt)}. إن حدث شيء جديد فافتح شكوى جديدة.`, `This complaint was closed on ${dayOf(complaint.closedAt)}. If something new happens, open a new complaint.`)}</Notice>
          : <>
            <form className="kx-grid" onSubmit={send}>
              <label className="kx-field">{t('اكتب ردًّا أو معلومة إضافية', 'Write a reply or more information')}
                <textarea className="kx-input" rows={3} required minLength={COMPLAINT_LIMITS.message.min} maxLength={COMPLAINT_LIMITS.message.max} value={reply} onChange={(e) => setReply(e.target.value)}/>
              </label>
              <div className="kx-btn-row">
                <button className="kx-btn is-solid" data-tone="blue" disabled={busy || reply.trim().length < COMPLAINT_LIMITS.message.min}><Send size={16}/> {t('إرسال', 'Send')}</button>
                <button type="button" className="kx-btn" disabled={busy} onClick={() => ask({message: t('هل انتهت المشكلة وتريد إغلاق الشكوى؟ لن تستطيع إضافة رسائل بعد الإغلاق.', 'Is the problem over, and do you want to close the complaint? You cannot add messages after it is closed.'), yes: t('إغلاق الشكوى', 'Close the complaint'), no: t('إلغاء', 'Cancel'), danger: true, run: () => void run(async () => { await post({op: 'close', id: openId}); return t('أُغلقت الشكوى.', 'The complaint was closed.'); }, t('تعذر الإغلاق', 'Could not close')) })}>{t('تم حل المشكلة — إغلاق', 'Solved — close it')}</button>
              </div>
            </form>
          </>}
      </div>
    </Card>}

    <Card tone="amber" icon={<Plus size={18}/>} title={t('شكوى جديدة', 'New complaint')}
      description={t('تصل إلى وكيل شؤون الطلاب فقط. لا تذكر في الشكوى بيانات غير ضرورية.', 'It reaches Student Affairs only. Do not include details that are not needed.')}>
      <form className="kx-grid" onSubmit={create}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('ماذا حدث؟', 'What happened?')}<select className="kx-input" value={kind} onChange={(e) => setKind(e.target.value as ComplaintKind)}>{COMPLAINT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k][language]}</option>)}</select></label>
          <label className="kx-field">{t('يوم الحادثة (اختياري)', 'Day it happened (optional)')}<input className="kx-input" type="date" dir="ltr" max={riyadhToday()} value={eventDay} onChange={(e) => setEventDay(e.target.value)}/></label>
          <label className="kx-field">{t('المكان (اختياري)', 'Place (optional)')}<input className="kx-input" maxLength={COMPLAINT_LIMITS.place.max} value={place} onChange={(e) => setPlace(e.target.value)} placeholder={t('الفصل، الساحة، الحافلة…', 'Classroom, playground, bus…')}/></label>
          <label className="kx-field">{t('من المعنيّون؟ (اختياري)', 'Who was involved? (optional)')}<input className="kx-input" maxLength={COMPLAINT_LIMITS.people.max} value={people} onChange={(e) => setPeople(e.target.value)} placeholder={t('كما يعرفهم ابنك', 'As your child knows them')}/></label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('اشرح ما حدث', 'Describe what happened')}
            <textarea className="kx-input" rows={5} required minLength={COMPLAINT_LIMITS.details.min} maxLength={COMPLAINT_LIMITS.details.max} value={details} onChange={(e) => setDetails(e.target.value)}
              placeholder={t('مثال: أخبرني ابني أن زميلًا ضربه في الفسحة وقال له كلامًا سيئًا…', 'For example: my son told me a classmate hit him at break and said bad words to him…')}/>
          </label>
        </div>
        <div className="kx-btn-row">
          <input ref={picker} type="file" hidden accept="application/pdf,image/jpeg" onChange={(e) => { void choosePending(e.target.files?.[0]); }}/>
          {pending
            ? <span className="parent-small-time"><Paperclip size={13}/> {pending.name} <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { setPending(null); if (picker.current) picker.current.value = ''; }}>{t('إزالة', 'Remove')}</button></span>
            : <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => picker.current?.click()}><Paperclip size={14}/> {t('إرفاق صورة أو ملف (اختياري)', 'Attach a photo or file (optional)')}</button>}
        </div>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="amber" disabled={busy || loading || details.trim().length < COMPLAINT_LIMITS.details.min}><Send size={18}/> {t('إرسال الشكوى للمدرسة', 'Send the complaint to the school')}</button></div>
      </form>
    </Card>
  </div>;
}
