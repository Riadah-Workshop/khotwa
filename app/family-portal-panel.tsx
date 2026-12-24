'use client';
// What parents added about the family from the Parent Portal, for the school: the custody records («الحالة الاجتماعية وصك الحضانة») with their deeds, and the ideas box.
//   - mode 'school' (Student Affairs and the system administrator): check a record against its deed (verified, or sent back with what is missing), answer ideas;
//   - mode 'manager' (the school manager): the same lists, read only, with the parents' notes (health, allergy, diet) and their reports as a third tab.
// lib/family-portal.ts holds the rules, app/api/family and app/api/manager/family the routes, docs/FAMILY-PORTAL.md the screens.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, HeartPulse, Lightbulb, RefreshCw, Scale, Send, ShieldCheck, TriangleAlert, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Empty, Notice, Tabs} from './ui/kx';
import {requestApi} from '../lib/client-api';
import {AREA_LABELS, CUSTODY_LABELS, FAMILY_PORTAL_LIMITS, IDEA_STATUS_LABELS, PARENTS_LABELS, REVIEW_LABELS} from '../lib/family-portal';
import type {CustodyHolder, IdeaArea, IdeaStatus, ParentsStatus, ReviewStatus} from '../lib/family-portal';
import {CATEGORY_LABELS} from '../lib/family-info';
import type {NoteCategory} from '../lib/family-info';
import {FileLinks} from './family-file-links';
import type {StaffFile} from './family-file-links';

type Language = 'ar' | 'en';
type Mode = 'school' | 'manager';
export type StaffCustody = {
  id: string; studentId: string; studentName: string; grade: string; classroom: string; parentsStatus: ParentsStatus; custody: CustodyHolder; guardianName: string; deedNote: string; pickupRule: string;
  review: ReviewStatus; reviewNote: string; reviewedBy: string; reviewedAt: string; seen: boolean; updatedAt: string; files: StaffFile[];
};
type StaffIdea = {id: string; studentId: string; studentName: string; grade: string; classroom: string; area: IdeaArea; title: string; details: string; status: IdeaStatus; reply: string; repliedBy: string; repliedAt: string; unread: boolean; createdAt: string};
type ManagerNote = {id: string; studentName: string; grade: string; classroom: string; category: NoteCategory; text: string; share: boolean; updatedAt: string; files: StaffFile[]};
type Scope = 'custody' | 'ideas' | 'notes';
type Tone = 'amber' | 'green' | 'red' | 'blue' | 'slate';

const REVIEW_TONE: Record<ReviewStatus, Tone> = {submitted: 'amber', verified: 'green', needs_changes: 'red'};
const IDEA_TONE: Record<IdeaStatus, Tone> = {new: 'amber', review: 'blue', adopted: 'green', declined: 'slate'};
const dayOf = (stamp: string) => stamp.slice(0, 10);

export default function FamilyPortalPanel({language = 'ar', mode = 'school', readOnly = false, onCount, onOpenStudent}: {language?: Language; mode?: Mode; readOnly?: boolean; onCount?: (waiting: number) => void; onOpenStudent?: (id: string) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const base = mode === 'manager' ? '/api/manager/family' : '/api/family';
  const canWrite = mode === 'school' && !readOnly;
  const [scope, setScope] = useState<Scope>('custody');
  const [records, setRecords] = useState<StaffCustody[]>([]);
  const [ideas, setIdeas] = useState<StaffIdea[]>([]);
  const [notes, setNotes] = useState<ManagerNote[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${scope}:${tick}`;
  const loading = loadedKey !== key;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  // The record being sent back (its note), and the idea being answered (its reply and status).
  const [backId, setBackId] = useState('');
  const [backNote, setBackNote] = useState('');
  const [replyId, setReplyId] = useState('');
  const [reply, setReply] = useState('');
  const [replyStatus, setReplyStatus] = useState<'review' | 'adopted' | 'declined'>('review');

  useEffect(() => {
    let live = true;
    requestApi(`${base}?scope=${scope}`).then((answer) => {
      if (!live) return;
      if (scope === 'custody') setRecords(answer.records);
      else if (scope === 'ideas') setIdeas(answer.ideas);
      else setNotes(answer.notes);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل البيانات', 'Could not load the information'));
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    // The number on the menu (custody records waiting for a look plus ideas nobody has opened).
    requestApi(`${base}${mode === 'manager' ? '?scope=counts' : '?count=1'}`).then((answer) => { if (live) onCount?.((answer.custody ?? 0) + (answer.ideas ?? 0)); }).catch(() => { /* the number stays as it was */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, language]);

  const post = (body: Record<string, unknown>) => requestApi('/api/family', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function run(work: () => Promise<string>, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await work()); } catch (e) { setError(e instanceof Error ? e.message : fallback); } finally { setBusy(false); reload(); }
  }
  const verify = (record: StaffCustody) => run(async () => { await post({op: 'custody_review', id: record.id, status: 'verified'}); return t(`تم التحقق من بيانات ${record.studentName}.`, `The record of ${record.studentName} was verified.`); }, t('تعذر الحفظ', 'Could not save'));
  async function sendBack(e: FormEvent) {
    e.preventDefault();
    await run(async () => { await post({op: 'custody_review', id: backId, status: 'needs_changes', note: backNote}); setBackId(''); setBackNote(''); return t('أُرسل إلى ولي الأمر طلب التعديل.', 'The request for a change was sent to the parent.'); }, t('تعذر الحفظ', 'Could not save'));
  }
  async function answer(e: FormEvent) {
    e.preventDefault();
    await run(async () => { await post({op: 'idea_reply', id: replyId, reply, status: replyStatus}); setReplyId(''); setReply(''); setReplyStatus('review'); return t('وصل ردّك إلى ولي الأمر.', 'Your reply reached the parent.'); }, t('تعذر إرسال الرد', 'Could not send the reply'));
  }
  const seenIdea = (id: string) => run(async () => { await post({op: 'idea_seen', ids: [id]}); return ''; }, t('تعذر الحفظ', 'Could not save'));

  const student = (row: {studentId?: string; studentName: string; grade: string; classroom: string}) => <>
    {onOpenStudent && row.studentId ? <button type="button" className="ghost" onClick={() => onOpenStudent(row.studentId!)}>{row.studentName}</button> : row.studentName}
    <small className="muted"> {row.grade} / {row.classroom}</small>
  </>;
  const tabs = [
    {id: 'custody', label: t('الحالة الاجتماعية والحضانة', 'Family & custody'), icon: <Scale size={16}/>, tone: 'blue' as const},
    {id: 'ideas', label: t('الأفكار والتواصل', 'Ideas & contact'), icon: <Lightbulb size={16}/>, tone: 'amber' as const},
    ...(mode === 'manager' ? [{id: 'notes', label: t('الملاحظات الصحية والغذائية', 'Health & food notes'), icon: <HeartPulse size={16}/>, tone: 'red' as const}] : []),
  ];
  const waiting = records.filter((record) => record.review === 'submitted').length;

  return <div className="kx-grid">
    <Card tone="blue" icon={<Scale size={18}/>} title={mode === 'manager' ? t('الأسرة: الحضانة والأفكار والملاحظات', 'Families: custody, ideas and notes') : t('الحضانة والأفكار', 'Custody and ideas')}
      description={mode === 'manager'
        ? t('ما أضافه أولياء الأمور في بوابتهم (للاطلاع فقط). التحقق من الصكوك والرد على الأفكار من مهام وكيل شؤون الطلاب.', 'What parents added in their portal (read only). Checking the deeds and answering ideas is Student Affairs’ work.')
        : t('ما أرسله أولياء الأمور: الحالة الاجتماعية وصك الحضانة لتتحقق منه، والأفكار والاقتراحات وطلبات التواصل لتردّ عليها.', 'What parents sent: the family situation and custody deed for you to check, and ideas, suggestions and requests to talk for you to answer.')}
      actions={<button type="button" className="kx-btn is-small" disabled={loading} onClick={reload}><RefreshCw size={14}/> {t('تحديث', 'Refresh')}</button>}>
      <Tabs idPrefix="family-portal" label={t('عرض', 'Show')} value={scope} onChange={(id) => { setScope(id as Scope); setBackId(''); setReplyId(''); setMessage(''); setError(''); }} rtl={language === 'ar'} items={tabs}/>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

      {scope === 'custody' && (records.length
        ? <>
          {waiting > 0 && <Notice tone="amber" icon={<TriangleAlert size={18}/>} role="status">{t(`${waiting} سجل بانتظار المراجعة.`, `${waiting} record(s) waiting to be checked.`)}</Notice>}
          <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('الحالة والحضانة', 'Situation and custody')}</th><th>{t('الصك والاستلام', 'Deed and pick-up')}</th><th>{t('المراجعة', 'Review')}</th></tr></thead><tbody>{records.map((record) => <tr key={record.id}>
            <td>{student(record)}<br/><small className="muted" dir="ltr">{dayOf(record.updatedAt)}</small></td>
            <td>{PARENTS_LABELS[record.parentsStatus]?.[language] ?? record.parentsStatus}<br/><strong>{CUSTODY_LABELS[record.custody]?.[language] ?? record.custody}</strong>{record.guardianName && <small className="muted"> — {record.guardianName}</small>}</td>
            <td>
              {record.deedNote && <div>{record.deedNote}</div>}
              {record.pickupRule && <div style={{whiteSpace: 'pre-wrap'}}><small className="muted">{t('الاستلام', 'Pick-up')}:</small> {record.pickupRule}</div>}
              <div>{record.files.length ? <FileLinks files={record.files} mode={mode}/> : <small className="muted">{t('لا يوجد صك مرفق', 'No deed attached')}</small>}</div>
            </td>
            <td>
              <Badge tone={REVIEW_TONE[record.review]} icon={record.review === 'verified' ? <ShieldCheck size={13}/> : undefined}>{REVIEW_LABELS[record.review]?.[language] ?? record.review}</Badge>
              {record.reviewNote && <div><small className="muted">{record.reviewNote}</small></div>}
              {record.reviewedBy && <div><small className="muted">{record.reviewedBy} • {dayOf(record.reviewedAt)}</small></div>}
              {canWrite && backId !== record.id && <div className="kx-btn-row" style={{marginTop: 6}}>
                {record.review !== 'verified' && <button type="button" className="kx-btn is-small" data-tone="green" disabled={busy} onClick={() => void verify(record)}><Check size={14}/> {t('تم التحقق', 'Verified')}</button>}
                <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => { setBackId(record.id); setBackNote(record.review === 'needs_changes' ? record.reviewNote : ''); }}>{t('طلب تعديل', 'Ask for a change')}</button>
              </div>}
              {canWrite && backId === record.id && <form className="kx-grid" onSubmit={sendBack} style={{marginTop: 6}}>
                <label className="kx-field">{t('ما المطلوب تعديله؟', 'What has to be changed?')}<textarea className="kx-input" rows={2} required minLength={FAMILY_PORTAL_LIMITS.reviewNote.min} maxLength={FAMILY_PORTAL_LIMITS.reviewNote.max} value={backNote} onChange={(e) => setBackNote(e.target.value)} placeholder={t('مثال: صورة الصك غير واضحة، أرفقها من جديد', 'For example: the deed is not clear, attach it again')}/></label>
                <div className="kx-btn-row"><button className="kx-btn is-small is-solid" data-tone="red" disabled={busy || backNote.trim().length < FAMILY_PORTAL_LIMITS.reviewNote.min}><Send size={14}/> {t('إرسال', 'Send')}</button><button type="button" className="kx-btn is-small" onClick={() => setBackId('')}>{t('إلغاء', 'Cancel')}</button></div>
              </form>}
            </td>
          </tr>)}</tbody></table></div>
        </>
        : <Empty icon={<Scale size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم يرسل أولياء الأمور بيانات الحضانة بعد', 'Parents have not sent custody information yet')}</Empty>)}

      {scope === 'ideas' && (ideas.length
        ? <div className="kx-grid">{ideas.map((idea) => <div key={idea.id} style={{padding: '10px 12px', borderRadius: 8, border: '1px solid #d9dee3', background: '#fff'}}>
          <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
            {idea.unread && <Badge tone="red">{t('جديدة', 'New')}</Badge>}
            <strong>{idea.title}</strong>
            <Badge tone="blue">{AREA_LABELS[idea.area]?.[language] ?? idea.area}</Badge>
            <Badge tone={IDEA_TONE[idea.status] ?? 'slate'}>{IDEA_STATUS_LABELS[idea.status]?.[language] ?? idea.status}</Badge>
            <small className="muted" dir="ltr">{dayOf(idea.createdAt)}</small>
          </div>
          <div style={{marginBlock: 4}}>{student(idea)}</div>
          <div style={{whiteSpace: 'pre-wrap'}}>{idea.details}</div>
          {idea.reply && <div style={{padding: '8px 10px', marginTop: 6, borderRadius: 8, background: '#eef6ff'}}><small className="muted">{idea.repliedBy} • {dayOf(idea.repliedAt)}</small><div style={{whiteSpace: 'pre-wrap'}}>{idea.reply}</div></div>}
          {canWrite && replyId !== idea.id && <div className="kx-btn-row" style={{marginTop: 6}}>
            <button type="button" className="kx-btn is-small" data-tone="blue" disabled={busy} onClick={() => { setReplyId(idea.id); setReply(idea.reply); setReplyStatus(idea.status === 'adopted' || idea.status === 'declined' ? idea.status : 'review'); }}><Send size={14}/> {idea.reply ? t('تعديل الرد', 'Change the reply') : t('رد', 'Reply')}</button>
            {idea.unread && <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => void seenIdea(idea.id)}><Check size={14}/> {t('قرأتها', 'Read it')}</button>}
          </div>}
          {canWrite && replyId === idea.id && <form className="kx-grid" onSubmit={answer} style={{marginTop: 6}}>
            <label className="kx-field">{t('الرد', 'Reply')}<textarea className="kx-input" rows={3} required minLength={FAMILY_PORTAL_LIMITS.idea.reply.min} maxLength={FAMILY_PORTAL_LIMITS.idea.reply.max} value={reply} onChange={(e) => setReply(e.target.value)}/></label>
            <label className="kx-field">{t('ما مصير الفكرة؟', 'What became of the idea?')}<select className="kx-input" value={replyStatus} onChange={(e) => setReplyStatus(e.target.value as 'review' | 'adopted' | 'declined')}>
              <option value="review">{IDEA_STATUS_LABELS.review[language]}</option><option value="adopted">{IDEA_STATUS_LABELS.adopted[language]}</option><option value="declined">{IDEA_STATUS_LABELS.declined[language]}</option></select></label>
            <div className="kx-btn-row"><button className="kx-btn is-small is-solid" data-tone="blue" disabled={busy || reply.trim().length < FAMILY_PORTAL_LIMITS.idea.reply.min}><Send size={14}/> {t('إرسال الرد', 'Send the reply')}</button><button type="button" className="kx-btn is-small" onClick={() => setReplyId('')}>{t('إلغاء', 'Cancel')}</button></div>
          </form>}
        </div>)}</div>
        : <Empty icon={<Lightbulb size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم يرسل أولياء الأمور أفكارًا بعد', 'Parents have not sent ideas yet')}</Empty>)}

      {scope === 'notes' && (notes.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('النوع', 'Kind')}</th><th>{t('الملاحظة', 'Note')}</th></tr></thead><tbody>{notes.map((note) => <tr key={note.id}>
          <td>{student({studentName: note.studentName, grade: note.grade, classroom: note.classroom})}<br/><small className="muted" dir="ltr">{dayOf(note.updatedAt)}</small></td>
          <td><Badge tone="amber">{CATEGORY_LABELS[note.category]?.[language] ?? note.category}</Badge></td>
          <td><div style={{whiteSpace: 'pre-wrap'}}>{note.text}</div>{note.files.length > 0 && <div><FileLinks files={note.files} mode={mode}/></div>}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<HeartPulse size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم يكتب أولياء الأمور ملاحظات بعد', 'Parents have not written notes yet')}</Empty>)}
    </Card>
  </div>;
}
