'use client';
// Student Affairs: what parents told the school about their children from the Parent Portal. Two views of the same data:
//   - the default export is the page «ملاحظات الأسر»: the school's notes, new or changed ones first, with «قرأتها»;
//   - StudentFamilyInfo is the panel in a student's file: his emergency contacts (with the number to call) and his notes.
// lib/family-info.ts holds the rules, app/api/child-info the route, docs/FAMILY-INFO.md the screens.
import {useEffect, useState} from 'react';
import {Check, CheckCheck, ContactRound, HeartPulse, Phone, RefreshCw, Scale, UtensilsCrossed, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Empty, Notice, Tabs} from './ui/kx';
import {requestApi} from '../lib/client-api';
import {CATEGORY_LABELS, RELATION_LABELS} from '../lib/family-info';
import type {ContactRelation, NoteCategory} from '../lib/family-info';
import {CUSTODY_LABELS, PARENTS_LABELS, REVIEW_LABELS} from '../lib/family-portal';
import type {CustodyHolder, ParentsStatus, ReviewStatus} from '../lib/family-portal';
import {FileLinks} from './family-file-links';
import type {StaffFile} from './family-file-links';

type Language = 'ar' | 'en';
export type StaffNote = {id: string; studentId: string; studentName: string; grade: string; classroom: string; category: NoteCategory; text: string; share: boolean; seen: boolean; seenBy: string; updatedAt: string; files?: StaffFile[]};
type StudentCustody = {parentsStatus: ParentsStatus; custody: CustodyHolder; guardianName: string; deedNote: string; pickupRule: string; review: ReviewStatus; reviewNote: string};
type StaffContact = {id: string; name: string; relation: ContactRelation; relationText: string; phone: string};

const categoryName = (value: string, language: Language) => CATEGORY_LABELS[value as NoteCategory]?.[language] ?? value;
const dayOf = (stamp: string) => stamp.slice(0, 10);

export default function FamilyNotesPanel({language = 'ar', readOnly = false, onCount, onOpenStudent}: {language?: Language; readOnly?: boolean; onCount?: (unseen: number) => void; onOpenStudent?: (id: string) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [scope, setScope] = useState<'new' | 'all'>('new');
  const [notes, setNotes] = useState<StaffNote[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${scope}:${tick}`;
  const loading = loadedKey !== key;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let live = true;
    requestApi(`/api/child-info?scope=${scope}`).then((answer) => {
      if (!live) return;
      setNotes(answer.notes);
      setLoadError('');
      if (scope === 'new') onCount?.(answer.counts.unseen);
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل ملاحظات الأسر', 'Could not load the family notes'));
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, language]);

  async function markSeen(ids: string[]) {
    if (!ids.length) return;
    setBusy(true); setError('');
    try {
      await requestApi('/api/child-info', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'seen', ids})});
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر الحفظ', 'Could not save'));
    } finally {
      setBusy(false);
      reload();
    }
  }
  const unseen = notes.filter((note) => !note.seen);

  return <div className="kx-grid">
    <Card tone="amber" icon={<HeartPulse size={18}/>} title={t('ملاحظات الأسر', 'Family notes')}
      description={t('ما كتبه أولياء الأمور عن أبنائهم: حالة صحية أو نفسية أو حساسية أو ظرف أسري. الجديد والمعدّل أولًا.', 'What parents wrote about their children: a health or mental condition, an allergy, a family circumstance. New and changed ones first.')}
      actions={<button type="button" className="secondary" disabled={loading} onClick={reload}><RefreshCw size={14}/> {t('تحديث', 'Refresh')}</button>}>
      <Tabs idPrefix="family-notes" label={t('عرض الملاحظات', 'Show notes')} value={scope} onChange={(id) => setScope(id as 'new' | 'all')} rtl={language === 'ar'}
        items={[{id: 'new', label: t('الجديدة', 'New'), icon: <HeartPulse size={16}/>, tone: 'amber'}, {id: 'all', label: t('الكل', 'All'), icon: <ContactRound size={16}/>, tone: 'blue'}]}/>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {!readOnly && unseen.length > 1 && <div className="kx-btn-row"><button type="button" className="secondary" disabled={busy} onClick={() => void markSeen(unseen.map((note) => note.id))}><CheckCheck size={16}/> {t('تعليم الكل كمقروء', 'Mark all as read')}</button></div>}
      {notes.length
        ? <div className="table-wrap"><table><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('النوع', 'Kind')}</th><th>{t('الملاحظة', 'Note')}</th><th>{t('التاريخ', 'Date')}</th><th/></tr></thead><tbody>{notes.map((note) => <tr key={note.id}>
          <td>{onOpenStudent ? <button type="button" className="ghost" onClick={() => onOpenStudent(note.studentId)}>{note.studentName}</button> : note.studentName}<small className="muted"> {note.grade} / {note.classroom}</small></td>
          <td><Badge tone="amber">{categoryName(note.category, language)}</Badge>{note.share && <small className="muted"> <UtensilsCrossed size={12}/> {t('يراها المقصف', 'Seen by the cafeteria')}</small>}</td>
          <td><div style={{whiteSpace: 'pre-wrap'}}>{note.text}</div>{note.files && note.files.length > 0 && <div><FileLinks files={note.files}/></div>}</td>
          <td dir="ltr">{dayOf(note.updatedAt)}</td>
          <td>{!readOnly && !note.seen && <button type="button" className="secondary" disabled={busy} onClick={() => void markSeen([note.id])}><Check size={14}/> {t('قرأتها', 'Read it')}</button>}{note.seen && <small className="muted">{note.seenBy}</small>}</td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<HeartPulse size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : scope === 'new' ? t('لا توجد ملاحظات جديدة', 'No new notes') : t('لم يكتب أولياء الأمور ملاحظات بعد', 'Parents have not written any notes yet')}</Empty>}
    </Card>
  </div>;
}

/** The panel in a student's file: his emergency contacts and his notes, as the parent wrote them. */
export function StudentFamilyInfo({studentId, language = 'ar', readOnly = false}: {studentId: string; language?: Language; readOnly?: boolean}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [contacts, setContacts] = useState<StaffContact[]>([]);
  const [notes, setNotes] = useState<StaffNote[]>([]);
  // The custody record of the student and the deed's files (the family route; a failure there leaves the contacts and notes working).
  const [custody, setCustody] = useState<StudentCustody | null>(null);
  const [deeds, setDeeds] = useState<StaffFile[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${studentId}:${tick}`;
  const loading = loadedKey !== key;
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    Promise.all([
      requestApi(`/api/child-info?student=${encodeURIComponent(studentId)}`),
      requestApi(`/api/family?student=${encodeURIComponent(studentId)}`).catch(() => ({status: null, files: []})),
    ]).then(([answer, family]) => {
      if (!live) return;
      setContacts(answer.contacts);
      setNotes(answer.notes);
      setCustody(family.status ?? null);
      setDeeds((family.files as StaffFile[]).filter((file) => file.kind === 'custody'));
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل بيانات ولي الأمر', 'Could not load what the parent wrote'));
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, language]);

  async function markSeen() {
    const ids = notes.filter((note) => !note.seen).map((note) => note.id);
    if (!ids.length) return;
    setError('');
    try {
      await requestApi('/api/child-info', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'seen', ids})});
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر الحفظ', 'Could not save'));
    } finally {
      setTick((n) => n + 1);
    }
  }
  const relation = (contact: StaffContact) => contact.relation === 'other' ? contact.relationText : RELATION_LABELS[contact.relation]?.[language] ?? contact.relation;
  if (loading && !contacts.length && !notes.length && !custody) return null;
  if (!loading && !loadError && !contacts.length && !notes.length && !custody) return null;
  return <section className="panel no-print">
    <div className="section-head"><h2><ContactRound size={18}/> {t('ما أضافه ولي الأمر', 'What the parent added')}</h2>
      {!readOnly && notes.some((note) => !note.seen) && <button type="button" className="secondary" onClick={() => void markSeen()}><Check size={14}/> {t('قرأتها', 'Read them')}</button>}</div>
    {(error || loadError) && <p className="alert error" role="alert">{error || loadError}</p>}
    {custody && <><h3><Scale size={15}/> {t('الحالة الاجتماعية وصك الحضانة', 'Family situation and custody')}</h3>
      <p>{PARENTS_LABELS[custody.parentsStatus]?.[language] ?? custody.parentsStatus} — <strong>{CUSTODY_LABELS[custody.custody]?.[language] ?? custody.custody}</strong>{custody.guardianName && ` (${custody.guardianName})`} <Badge tone={custody.review === 'verified' ? 'green' : custody.review === 'needs_changes' ? 'red' : 'amber'}>{REVIEW_LABELS[custody.review]?.[language] ?? custody.review}</Badge></p>
      {custody.deedNote && <p><small className="muted">{t('الصك', 'Deed')}:</small> {custody.deedNote}</p>}
      {custody.pickupRule && <p style={{whiteSpace: 'pre-wrap'}}><small className="muted">{t('الاستلام', 'Pick-up')}:</small> {custody.pickupRule}</p>}
      <p>{deeds.length ? <FileLinks files={deeds}/> : <small className="muted">{t('لا يوجد صك مرفق', 'No deed attached')}</small>}</p></>}
    {contacts.length > 0 && <><h3>{t('جهات اتصال الطوارئ', 'Emergency contacts')}</h3><div className="table-wrap"><table><thead><tr><th>{t('الاسم', 'Name')}</th><th>{t('الصلة', 'Relation')}</th><th>{t('الجوال', 'Phone')}</th></tr></thead><tbody>
      {contacts.map((contact) => <tr key={contact.id}><td>{contact.name}</td><td>{relation(contact)}</td><td dir="ltr"><a href={`tel:${contact.phone}`}><Phone size={13}/> {contact.phone}</a></td></tr>)}
    </tbody></table></div></>}
    {notes.length > 0 && <><h3>{t('ملاحظات ولي الأمر', "Parent's notes")}</h3><ul className="family-notes-list">
      {notes.map((note) => <li key={note.id}><Badge tone="amber">{categoryName(note.category, language)}</Badge>{!note.seen && <Badge tone="red">{t('جديدة', 'New')}</Badge>}{note.share && <small className="muted"> <UtensilsCrossed size={12}/> {t('يراها المقصف', 'Seen by the cafeteria')}</small>}<p style={{whiteSpace: 'pre-wrap', margin: '4px 0 10px'}}>{note.text}</p>{note.files && note.files.length > 0 && <p><FileLinks files={note.files}/></p>}</li>)}
    </ul></>}
  </section>;
}
