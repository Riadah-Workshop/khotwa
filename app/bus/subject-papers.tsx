'use client';
// The papers of ONE bus or ONE driver, shown inside that bus's or driver's own page («استمارة السيارة» and the periodic inspection of a bus, the driving licence and the residence
// permit of a driver), and the small summary the lists use to flag a bus or a driver whose papers need attention. Each paper is one line (its name, the day it ends, the file, its
// state) with a three-dot menu: upload or replace the file, change the day, ask the driver to scan again, delete. The papers warn; they never stop a trip
// (docs/SCHOOL-BUS.md «The fleet and its papers»). A driver sees his own papers in «مستنداتي الرقمية» (app/bus/crew-papers.tsx) and can scan a paper again only after it ended or when the office asks.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Check, FileText, Pencil, ScanLine, Trash2, Upload, X} from 'lucide-react';
import {Badge, Notice} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import type {MenuAction} from '../ui/action-menu';
import {papersGet, papersPost, papersUpload} from './bus-api';
import type {DocOut, PapersOut, SubjectPapers} from '../../lib/bus-documents';
import type {DocStatus} from '../../lib/bus-fleet';
import {STATUS_TEXT, STATUS_TONE} from './paper-status';
import type {Language} from '../../lib/bus-client';

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const ORDER: DocStatus[] = ['expired', 'missing', 'soon', 'valid'];

/** The worst state among some papers, for the one badge a list row shows. */
export const worstOf = (docs: readonly DocOut[]): DocStatus => ORDER.find((status) => docs.some((doc) => doc.status === status)) ?? 'valid';

/**
 * One paper as a line, with its menu. `driver` is true for a driver's paper (the office may ask him to scan it again; a bus's paper is only ever uploaded by the office).
 * Editing (the day, the file) opens under the line, in the same place, and closes when it is done.
 */
export function PaperLine({subject, doc, language, busy, send, remove, expiry, rescan}: {
  subject: SubjectPapers; doc: DocOut; language: Language; busy: boolean;
  send: (form: FormData) => Promise<boolean>; remove: (id: string) => void; expiry: (id: string, day: string) => Promise<boolean>; rescan: (id: string, on: boolean) => Promise<boolean>;
}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const input = useRef<HTMLInputElement | null>(null);
  const has = doc.status !== 'missing';
  // A paper that was never uploaded opens its form at once: adding it is the one thing to do there.
  const [editing, setEditing] = useState<'' | 'file' | 'day'>(has ? '' : 'file');
  const [day, setDay] = useState(doc.expiresOn);
  const driver = subject.subjectKind === 'driver';

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file || !day) return;
    const form = new FormData();
    form.set('subjectKind', subject.subjectKind); form.set('subjectId', subject.subjectId); form.set('docKind', doc.kind); form.set('expiresOn', day); form.set('file', file);
    if (await send(form)) { if (input.current) input.current.value = ''; setEditing(''); }
  }
  async function saveDay() {
    if (await expiry(doc.id, day)) setEditing('');
  }
  const actions: MenuAction[] = [
    {label: has ? t('استبدال الملف', 'Replace the file') : t('رفع الملف', 'Upload the file'), icon: <Upload size={18}/>, disabled: busy, onSelect: () => setEditing('file')},
    {label: t('تعديل تاريخ الانتهاء', 'Change the day it ends'), icon: <Pencil size={18}/>, hidden: !has, disabled: busy, onSelect: () => setEditing('day')},
    {label: t('طلب إعادة المسح من السائق', 'Ask the driver to scan again'), icon: <ScanLine size={18}/>, hidden: !driver || !has || !!doc.rescanRequestedAt, disabled: busy, onSelect: () => { void rescan(doc.id, true); }},
    {label: t('إلغاء طلب المسح', 'Take the scan request back'), icon: <X size={18}/>, hidden: !driver || !has || !doc.rescanRequestedAt, disabled: busy, onSelect: () => { void rescan(doc.id, false); }},
    {label: t('حذف المستند', 'Delete the paper'), icon: <Trash2 size={18}/>, tone: 'red', hidden: !has, separatorBefore: true, disabled: busy, onSelect: () => remove(doc.id)},
  ];

  return <li className="bus-row" data-status={doc.status === 'expired' ? 'skipped' : undefined}>
    <div>
      <span className="bus-name"><FileText size={14}/> {language === 'en' ? doc.label.en : doc.label.ar}</span>
      <span className="bus-sub">
        {has
          ? <>{t('ينتهي', 'Ends')} <bdi dir="ltr">{doc.expiresOn}</bdi>{doc.daysLeft !== null && doc.status !== 'expired' ? ` (${doc.daysLeft} ${t('يومًا', 'days')})` : ''} • <a href={`/api/bus/documents?file=${encodeURIComponent(doc.id)}${/\.(jpe?g)$/i.test(doc.fileName) ? '&view=1' : ''}`} target="_blank" rel="noopener noreferrer">{doc.fileName || t('الملف', 'The file')}</a> ({size(doc.fileSize)})</>
          : t('لم يُرفع بعد. ارفع ملف PDF أو صورة JPG لا يتجاوز 2 ميغابايت، وحدد تاريخ الانتهاء.', 'Not uploaded yet. Upload a PDF or a JPG of at most 2 MB and set the day it ends.')}
      </span>
    </div>
    <div className="bus-actions">
      {doc.rescanRequestedAt && <Badge tone="amber">{t('طُلب مسحه من جديد', 'Scan requested')}</Badge>}
      <Badge tone={STATUS_TONE[doc.status]}>{language === 'en' ? STATUS_TEXT[doc.status].en : STATUS_TEXT[doc.status].ar}</Badge>
      <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${language === 'en' ? doc.label.en : doc.label.ar}`} actions={actions}/>
    </div>
    {editing && <div className="bus-form-row" style={{flexBasis: '100%'}}>
      <label className="kx-field">{t('ينتهي في', 'Ends on')}<input className="kx-input" type="date" value={day} onChange={(event) => setDay(event.target.value)}/></label>
      {editing === 'file' && <label className="kx-field">{has ? t('استبدال الملف', 'Replace the file') : t('الملف', 'The file')}<input ref={input} className="kx-input" type="file" accept="application/pdf,image/jpeg"/></label>}
      {editing === 'file'
        ? <button type="button" className="kx-btn is-solid" disabled={busy || !day} onClick={() => { void upload(); }}><Upload size={16}/><span className="kx-btn-text">{has ? t('استبدال', 'Replace') : t('رفع', 'Upload')}</span></button>
        : <button type="button" className="kx-btn is-solid" disabled={busy || !day || day === doc.expiresOn} onClick={() => { void saveDay(); }}><Check size={16}/><span className="kx-btn-text">{t('حفظ التاريخ', 'Save the day')}</span></button>}
      {has && <button type="button" className="kx-btn" onClick={() => { setEditing(''); setDay(doc.expiresOn); }}><X size={16}/><span className="kx-btn-text">{t('إغلاق', 'Close')}</span></button>}
    </div>}
  </li>;
}

/** Fetches the school's papers (the list route answers every bus and driver at once) and says what changed afterwards. */
export function usePapers(language: Language, refresh: string) {
  const [data, setData] = useState<PapersOut | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const answer = await papersGet<PapersOut>();
    if (answer.ok && answer.json) { setData(answer.json); setError(''); } else setError(answer.network ? (language === 'en' ? 'There is no internet connection.' : 'لا يوجد اتصال بالإنترنت.') : answer.error);
  }, [language]);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => { if (live) void load(); });
    return () => { live = false; };
    // `refresh` changes when the page's own counts changed (a paper was added somewhere), so the lists show the new state.
  }, [load, refresh]);
  return {data, error, load, setError};
}

/** The papers of one subject: his lines, the notice of what was done, and the refusal if there was one. */
export function SubjectPapersPanel({subjectKind, subjectId, language, changed}: {subjectKind: 'bus' | 'driver'; subjectId: string; language: Language; /** Tells the page that the papers changed, so the counts on «Today» are fetched again. */ changed: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [asking, setAsking] = useState('');
  const {data, error, load, setError} = usePapers(language, '');
  const subject = data?.subjects.find((entry) => entry.subjectKind === subjectKind && entry.subjectId === subjectId);

  async function run(call: () => Promise<{ok: boolean; error: string; network: boolean}>, done: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice('');
    const answer = await call();
    setBusy(false);
    if (!answer.ok) { setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'There is no internet connection.') : answer.error); return false; }
    setNotice(done); await load(); changed();
    return true;
  }
  const send = (form: FormData) => run(() => papersUpload(form), t('حُفظ المستند.', 'The paper was saved.'));
  const expiry = (id: string, day: string) => run(() => papersPost({op: 'set-expiry', id, expiresOn: day}), t('حُفظ تاريخ الانتهاء.', 'The day was saved.'));
  const rescan = (id: string, on: boolean) => run(() => papersPost({op: on ? 'request-rescan' : 'cancel-rescan', id}), on ? t('طُلب من السائق مسح المستند من جديد.', 'The driver was asked to scan the paper again.') : t('أُلغي طلب المسح.', 'The request was taken back.'));

  if (!data) return error ? <Notice tone="red" role="alert">{error}</Notice> : <p className="bus-meta">{t('جارٍ التحميل…', 'Loading…')}</p>;
  if (!subject) return <p className="bus-meta">{t('لا مستندات لهذا الحساب.', 'No papers for this account.')}</p>;
  return <>
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
    {asking && <div className="kx-confirm is-wide" role="alert">
      <span>{t('حذف هذا المستند وملفه نهائيًا؟', 'Delete this paper and its file for good?')}</span>
      <button type="button" className="kx-btn is-small is-solid" data-tone="red" disabled={busy} onClick={() => { const id = asking; setAsking(''); void run(() => papersPost({op: 'delete', id}), t('حُذف المستند.', 'The paper was deleted.')); }}><Trash2 size={16} aria-hidden="true"/>{t('نعم، احذف', 'Yes, delete')}</button>
      <button type="button" className="kx-btn is-small" autoFocus onClick={() => setAsking('')}><X size={16} aria-hidden="true"/>{t('لا', 'No')}</button>
    </div>}
    <ul className="bus-list">
      {subject.docs.map((doc) => <PaperLine key={`${doc.kind}:${doc.id}:${doc.expiresOn}:${doc.rescanRequestedAt}`} subject={subject} doc={doc} language={language} busy={busy} send={send} remove={setAsking} expiry={expiry} rescan={rescan}/>)}
    </ul>
  </>;
}
