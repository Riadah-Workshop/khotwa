'use client';
// Student Affairs: the complaints parents raised about their children from the Parent Portal. The page «الشكاوى» lists the school's tickets (the ones
// waiting for the school first); opening one shows what the parent wrote and the whole conversation, and the agent answers on the same ticket, sets it
// to «being investigated» or closes it, and can keep private notes the parent never sees.
// lib/complaints.ts holds the rules, app/api/complaints the route, docs/COMPLAINTS.md the screens.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, Lock, RefreshCw, Send, TriangleAlert, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Empty, Notice, Tabs} from './ui/kx';
import {useAsk} from './ui/ask';
import {requestApi} from '../lib/client-api';
import {COMPLAINT_LIMITS, KIND_LABELS, STATUS_LABELS} from '../lib/complaints';
import type {ComplaintKind, ComplaintStatus} from '../lib/complaints';
import {FileLinks} from './family-file-links';
import type {StaffFile} from './family-file-links';

type Language = 'ar' | 'en';
type Ticket = {
  id: string; kind: ComplaintKind; status: ComplaintStatus; details: string; eventDay: string; place: string; people: string; messages: number; createdAt: string; updatedAt: string;
  closedAt: string; closedBy: string; studentId: string; studentName: string; grade: string; classroom: string; unread: boolean; lastBy: string;
};
type Message = {id: string; by: 'parent' | 'staff' | 'note'; name: string; text: string; at: string};
type Tone = 'amber' | 'blue' | 'green' | 'slate';

const STATUS_TONE: Record<ComplaintStatus, Tone> = {open: 'amber', investigating: 'blue', answered: 'green', closed: 'slate'};
const dayOf = (stamp: string) => stamp.slice(0, 10);
const timeOf = (stamp: string) => `${stamp.slice(0, 10)} ${new Date(stamp).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Riyadh'})}`;

export default function ComplaintsPanel({language = 'ar', readOnly = false, onCount, onOpenStudent}: {language?: Language; readOnly?: boolean; onCount?: (waiting: number) => void; onOpenStudent?: (id: string) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node: askNode} = useAsk();
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${scope}:${tick}`;
  const loading = loadedKey !== key;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  const [openId, setOpenId] = useState('');
  const [thread, setThread] = useState<{complaint: Ticket; messages: Message[]} | null>(null);
  // The photos and files the parent attached to the open ticket (the family route; a failure there leaves the ticket working).
  const [attachments, setAttachments] = useState<StaffFile[]>([]);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'answered' | 'investigating' | 'closed'>('answered');
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    requestApi(`/api/complaints?scope=${scope}`).then((answer) => {
      if (!live) return;
      setTickets(answer.complaints);
      setLoadError('');
      if (scope === 'open') onCount?.(answer.counts.waiting);
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل الشكاوى', 'Could not load the complaints'));
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, language]);

  // The open ticket: its messages, loaded again after every change. Opening it marks it read.
  useEffect(() => {
    if (!openId) return;
    let live = true;
    requestApi(`/api/complaints?id=${encodeURIComponent(openId)}`).then(async (answer) => {
      if (!live) return;
      setThread(answer);
      try {
        const family = await requestApi(`/api/family?student=${encodeURIComponent(answer.complaint.studentId)}`);
        if (live) setAttachments((family.files as StaffFile[]).filter((file) => file.kind === 'complaint' && file.subjectId === openId));
      } catch { if (live) setAttachments([]); }
      if (answer.complaint.unread && !readOnly) {
        try {
          await requestApi('/api/complaints', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'seen', id: openId})});
          if (live) reload();
        } catch { /* the ticket stays «new» and is marked the next time */ }
      }
    }).catch((e: unknown) => {
      if (live) setError(e instanceof Error ? e.message : t('تعذر تحميل الشكوى', 'Could not load the complaint'));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, tick, language]);

  const post = (body: Record<string, unknown>) => requestApi('/api/complaints', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: openId, ...body})});
  async function run(work: () => Promise<string>, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await work()); } catch (e) { setError(e instanceof Error ? e.message : fallback); } finally { setBusy(false); reload(); }
  }
  async function reply(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const answer = await post({op: 'reply', text, status});
      setText(''); setStatus('answered');
      return answer.told === false ? t('وصل الرد إلى الشكوى، لكن تعذر إرسال إشعار لولي الأمر.', 'The reply reached the ticket, but the parent could not be notified.') : t('تم الرد على ولي الأمر.', 'The parent was answered.');
    }, t('تعذر إرسال الرد', 'Could not send the reply'));
  }
  async function addNote(e: FormEvent) {
    e.preventDefault();
    await run(async () => { await post({op: 'note', text: note}); setNote(''); return t('حُفظت الملاحظة الداخلية. لا يراها ولي الأمر.', 'The private note was saved. The parent does not see it.'); }, t('تعذر حفظ الملاحظة', 'Could not save the note'));
  }
  const statusName = (value: string) => STATUS_LABELS[value as ComplaintStatus]?.[language] ?? value;
  const kindName = (value: string) => KIND_LABELS[value as ComplaintKind]?.[language] ?? value;
  // The thread belongs to the ticket that is open now (a hidden ticket's thread is not shown).
  const shown = openId !== '' && thread?.complaint.id === openId ? thread : null;
  const complaint = shown?.complaint;
  const closed = complaint?.status === 'closed';
  const waiting = tickets.filter((ticket) => ticket.unread && ticket.status !== 'closed').length;

  return <div className="kx-grid">
    {askNode}
    <Card tone="red" icon={<TriangleAlert size={18}/>} title={t('الشكاوى', 'Complaints')}
      description={t('ما رفعه أولياء الأمور عن أبنائهم (اعتداء، ألفاظ سيئة، تنمر وغيرها). افتح الشكوى، حقّق فيها، وردّ على ولي الأمر في الشكوى نفسها.', 'What parents raised about their children (being hit, bad words, bullying and more). Open a complaint, look into it, and answer the parent on the same ticket.')}
      actions={<button type="button" className="secondary" disabled={loading} onClick={reload}><RefreshCw size={14}/> {t('تحديث', 'Refresh')}</button>}>
      <Tabs idPrefix="complaints" label={t('عرض الشكاوى', 'Show complaints')} value={scope} onChange={(id) => setScope(id as 'open' | 'all')} rtl={language === 'ar'}
        items={[{id: 'open', label: t('المفتوحة', 'Open'), icon: <TriangleAlert size={16}/>, tone: 'amber'}, {id: 'all', label: t('الكل', 'All'), icon: <Check size={16}/>, tone: 'blue'}]}/>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}
      {scope === 'open' && waiting > 0 && <Notice tone="amber" icon={<TriangleAlert size={18}/>} role="status">{t(`${waiting} شكوى بانتظار المدرسة`, `${waiting} complaint(s) waiting for the school`)}</Notice>}
      {tickets.length
        ? <div className="table-wrap"><table><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('النوع', 'Kind')}</th><th>{t('الحالة', 'Status')}</th><th>{t('آخر نشاط', 'Last activity')}</th><th/></tr></thead><tbody>{tickets.map((ticket) => <tr key={ticket.id} className={ticket.id === openId ? 'is-selected' : ''}>
          <td>{ticket.unread && ticket.status !== 'closed' && <Badge tone="red">{t('جديدة', 'New')}</Badge>} {ticket.studentName}<small className="muted"> {ticket.grade} / {ticket.classroom}</small></td>
          <td>{kindName(ticket.kind)}</td>
          <td><Badge tone={STATUS_TONE[ticket.status]}>{statusName(ticket.status)}</Badge></td>
          <td dir="ltr">{dayOf(ticket.updatedAt)}</td>
          <td><button type="button" className="secondary" onClick={() => { setOpenId(ticket.id === openId ? '' : ticket.id); setError(''); setMessage(''); }}>{ticket.id === openId ? t('إخفاء', 'Hide') : t('فتح', 'Open')}</button></td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<TriangleAlert size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : scope === 'open' ? t('لا توجد شكاوى مفتوحة', 'No open complaints') : t('لم يرفع أولياء الأمور شكاوى بعد', 'Parents have not raised any complaints yet')}</Empty>}
    </Card>

    {complaint && shown && <Card tone="blue" icon={<TriangleAlert size={18}/>} title={`${kindName(complaint.kind)} — ${complaint.studentName}`}
      description={`${complaint.grade} / ${complaint.classroom} • ${timeOf(complaint.createdAt)}`}
      actions={<><Badge tone={STATUS_TONE[complaint.status]}>{statusName(complaint.status)}</Badge>{onOpenStudent && <button type="button" className="ghost" onClick={() => onOpenStudent(complaint.studentId)}>{t('ملف الطالب', 'Student file')}</button>}</>}>
      <div className="kx-grid">
        <div style={{whiteSpace: 'pre-wrap'}}><strong>{t('ما كتبه ولي الأمر', 'What the parent wrote')}</strong><p>{complaint.details}</p></div>
        {(complaint.eventDay || complaint.place || complaint.people) && <ul className="kx-list">
          {complaint.eventDay && <li><strong>{t('يوم الحادثة', 'Day it happened')}:</strong> <span dir="ltr">{complaint.eventDay}</span></li>}
          {complaint.place && <li><strong>{t('المكان', 'Place')}:</strong> {complaint.place}</li>}
          {complaint.people && <li><strong>{t('المعنيّون كما ذكرهم ولي الأمر', 'People involved, as the parent named them')}:</strong> {complaint.people}</li>}
        </ul>}
        {attachments.length > 0 && <div><strong>{t('مرفقات ولي الأمر', 'Attachments from the parent')}:</strong> <FileLinks files={attachments}/></div>}
        <div role="log" aria-label={t('المحادثة', 'Conversation')}>
          {shown.messages.map((entry) => <div key={entry.id} className={`complaint-message is-${entry.by}`} style={{padding: '8px 10px', marginBlock: 6, borderRadius: 8, border: '1px solid var(--kx-line, #d9dee3)', background: entry.by === 'note' ? '#fff8e1' : entry.by === 'staff' ? '#eef6ff' : '#f6f7f8'}}>
            <small className="muted">{entry.by === 'parent' ? t('ولي الأمر', 'Parent') : entry.by === 'staff' ? entry.name || t('المدرسة', 'The school') : <><Lock size={12}/> {t('ملاحظة داخلية', 'Private note')} • {entry.name}</>} • {timeOf(entry.at)}</small>
            <div style={{whiteSpace: 'pre-wrap'}}>{entry.text}</div>
          </div>)}
          {!shown.messages.length && <small className="muted">{t('لا توجد رسائل بعد. اكتب أول رد لولي الأمر.', 'No messages yet. Write the first reply to the parent.')}</small>}
        </div>
        {closed
          ? <Notice tone="slate" icon={<Check size={18}/>} role="status">{t(`أُغلقت هذه الشكوى (${complaint.closedBy === 'parent' ? 'من ولي الأمر' : 'من المدرسة'}) بتاريخ ${dayOf(complaint.closedAt)}.`, `This complaint was closed (by the ${complaint.closedBy === 'parent' ? 'parent' : 'school'}) on ${dayOf(complaint.closedAt)}.`)}</Notice>
          : !readOnly && <>
            {complaint.status === 'open' && <div className="kx-btn-row"><button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => { await post({op: 'status', status: 'investigating'}); return t('أُعلم ولي الأمر أن التحقيق بدأ.', 'The parent was told the investigation started.'); }, t('تعذر التحديث', 'Could not update'))}>{t('بدء التحقيق وإبلاغ ولي الأمر', 'Start the investigation and tell the parent')}</button></div>}
            <form className="kx-grid" onSubmit={reply}>
              <label className="kx-field">{t('الرد على ولي الأمر', 'Reply to the parent')}
                <textarea className="kx-input" rows={4} required minLength={COMPLAINT_LIMITS.message.min} maxLength={COMPLAINT_LIMITS.message.max} value={text} onChange={(e) => setText(e.target.value)}
                  placeholder={t('اكتب ما تبيّن من التحقيق وما اتُّخذ من إجراء. لا تذكر أسماء طلاب آخرين.', 'Write what the investigation found and what was done. Do not name other students.')}/>
              </label>
              <label className="kx-field">{t('حالة الشكوى بعد الرد', 'Status after the reply')}
                <select className="kx-input" value={status} onChange={(e) => setStatus(e.target.value as 'answered' | 'investigating' | 'closed')}>
                  <option value="answered">{t('تم الرد (يمكن لولي الأمر التعقيب)', 'Answered (the parent can write back)')}</option>
                  <option value="investigating">{t('ما زال التحقيق مستمرًا', 'Still investigating')}</option>
                  <option value="closed">{t('إغلاق الشكوى', 'Close the complaint')}</option>
                </select>
              </label>
              <div className="kx-btn-row"><button className="primary" disabled={busy || text.trim().length < COMPLAINT_LIMITS.message.min}><Send size={16}/> {t('إرسال الرد', 'Send the reply')}</button>
                <button type="button" className="ghost" disabled={busy} onClick={() => ask({message: t('إغلاق الشكوى دون رد؟ لن يمكن إضافة رسائل بعد الإغلاق.', 'Close the complaint without a reply? Nothing can be added after it is closed.'), yes: t('إغلاق', 'Close'), no: t('إلغاء', 'Cancel'), danger: true, run: () => void run(async () => { await post({op: 'status', status: 'closed'}); return t('أُغلقت الشكوى.', 'The complaint was closed.'); }, t('تعذر الإغلاق', 'Could not close')) })}>{t('إغلاق دون رد', 'Close without a reply')}</button></div>
            </form>
            <form className="kx-grid" onSubmit={addNote}>
              <label className="kx-field"><span><Lock size={13}/> {t('ملاحظة داخلية (لا يراها ولي الأمر)', 'Private note (the parent does not see it)')}</span>
                <textarea className="kx-input" rows={2} required minLength={COMPLAINT_LIMITS.message.min} maxLength={COMPLAINT_LIMITS.message.max} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder={t('مثال: تحدثت مع الطلاب المعنيين ومشرف الفسحة', 'For example: spoke to the students involved and the break supervisor')}/>
              </label>
              <div className="kx-btn-row"><button className="secondary" disabled={busy || note.trim().length < COMPLAINT_LIMITS.message.min}><Lock size={14}/> {t('حفظ الملاحظة الداخلية', 'Save the private note')}</button></div>
            </form>
          </>}
      </div>
    </Card>}
  </div>;
}
