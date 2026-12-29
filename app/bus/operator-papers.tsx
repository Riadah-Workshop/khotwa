'use client';
// The papers of the school's buses and drivers («المستندات»): the bus licence and the periodic inspection of each bus, the driving licence and the residence permit (iqama) of each
// driver, each with the day it ends. A paper that ends within 30 days, has ended, or was never uploaded is flagged here and counted on the «Today» tab. The papers warn; they never
// stop a trip (docs/SCHOOL-BUS.md «The fleet and its papers»). Only the transport's office sees this tab; a driver sees his own papers in «مستنداتي الرقمية» (app/bus/crew-papers.tsx), scans them once, and can scan a paper again only after it ended or when the office asks (the button here).
import {useCallback, useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {Bus, Check, FileText, ScanLine, Trash2, Upload, UserRound, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {papersGet, papersPost, papersUpload} from './bus-api';
import type {DocOut, PapersOut, SubjectPapers} from '../../lib/bus-documents';
import {STATUS_TEXT, STATUS_TONE} from './paper-status';
import type {Language} from '../../lib/bus-client';

const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

type Props = {language: Language; /** Tells the page that the papers changed, so the counts on «Today» are fetched again. */ changed: () => void};

function PaperRow({subject, doc, language, busy, send, remove, expiry, rescan}: {
  subject: SubjectPapers; doc: DocOut; language: Language; busy: boolean;
  send: (form: FormData) => Promise<boolean>; remove: (id: string) => void; expiry: (id: string, day: string) => Promise<boolean>; rescan: (id: string, on: boolean) => Promise<boolean>;
}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const input = useRef<HTMLInputElement | null>(null);
  const [day, setDay] = useState(doc.expiresOn);
  const has = doc.status !== 'missing';

  async function upload() {
    const file = input.current?.files?.[0];
    if (!file || !day) return;
    const form = new FormData();
    form.set('subjectKind', subject.subjectKind); form.set('subjectId', subject.subjectId); form.set('docKind', doc.kind); form.set('expiresOn', day); form.set('file', file);
    if (await send(form) && input.current) input.current.value = '';
  }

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
    </div>
    <div className="bus-form-row" style={{flexBasis: '100%'}}>
      <label className="kx-field">{t('ينتهي في', 'Ends on')}<input className="kx-input" type="date" value={day} onChange={(event) => setDay(event.target.value)}/></label>
      <label className="kx-field">{has ? t('استبدال الملف', 'Replace the file') : t('الملف', 'The file')}<input ref={input} className="kx-input" type="file" accept="application/pdf,image/jpeg"/></label>
      <button type="button" className="kx-btn is-solid" disabled={busy || !day} onClick={() => { void upload(); }}><Upload size={16}/><span className="kx-btn-text">{has ? t('استبدال', 'Replace') : t('رفع', 'Upload')}</span></button>
      {has && day !== doc.expiresOn && <button type="button" className="kx-btn" disabled={busy || !day} onClick={() => { void expiry(doc.id, day); }}><Check size={16}/><span className="kx-btn-text">{t('حفظ التاريخ فقط', 'Save the day only')}</span></button>}
      {has && !doc.rescanRequestedAt && <button type="button" className="kx-btn" disabled={busy} onClick={() => { void rescan(doc.id, true); }}><ScanLine size={16}/><span className="kx-btn-text">{t('طلب إعادة المسح من السائق', 'Ask the driver to scan again')}</span></button>}
      {has && doc.rescanRequestedAt && <button type="button" className="kx-btn" disabled={busy} onClick={() => { void rescan(doc.id, false); }}><X size={16}/><span className="kx-btn-text">{t('إلغاء طلب المسح', 'Take the request back')}</span></button>}
      {has && <button type="button" className="kx-btn" disabled={busy} aria-label={t('حذف المستند', 'Delete the paper')} onClick={() => remove(doc.id)}><Trash2 size={16}/></button>}
    </div>
  </li>;
}

export default function PapersTab({language, changed}: Props) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node} = useAsk();
  const [data, setData] = useState<PapersOut | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const answer = await papersGet<PapersOut>();
    if (answer.ok && answer.json) { setData(answer.json); setError(''); } else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'There is no internet connection.') : answer.error);
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load]);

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
  const remove = (id: string) => ask({
    message: t('حذف هذا المستند وملفه نهائيًا؟', 'Delete this paper and its file for good?'), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No'), danger: true,
    run: () => { void run(() => papersPost({op: 'delete', id}), t('حُذف المستند.', 'The paper was deleted.')); },
  });

  if (!data) return <>{error ? <Notice tone="red" role="alert">{error}</Notice> : <Empty icon={<FileText size={24}/>}>{t('جارٍ التحميل…', 'Loading…')}</Empty>}</>;
  const buses = data.subjects.filter((subject) => subject.subjectKind === 'bus');
  const drivers = data.subjects.filter((subject) => subject.subjectKind === 'driver');
  const {expired, soon, missing} = data.totals;

  const group = (list: SubjectPapers[], icon: ReactNode, title: string, none: string) => <>
    <h3 className="bus-stophead"><span>{icon} {title} ({list.length})</span></h3>
    {list.length === 0 && <p className="bus-meta">{none}</p>}
    {list.map((subject) => <Card key={`${subject.subjectKind}:${subject.subjectId}`} tone={subject.docs.some((doc) => doc.status === 'expired') ? 'red' : subject.docs.every((doc) => doc.status === 'valid') ? 'green' : 'amber'} icon={subject.subjectKind === 'bus' ? <Bus size={18}/> : <UserRound size={18}/>} title={subject.name} description={subject.sub}>
      <ul className="bus-list">
        {subject.docs.map((doc) => <PaperRow key={`${doc.kind}:${doc.id}:${doc.expiresOn}`} subject={subject} doc={doc} language={language} busy={busy} send={send} remove={remove} expiry={expiry} rescan={rescan}/>)}
      </ul>
    </Card>)}
  </>;

  return <>
    {node}
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
    <Card tone={expired > 0 ? 'red' : soon + missing > 0 ? 'amber' : 'green'} icon={<FileText size={18}/>} title={t('مستندات الحافلات والسائقين', 'Papers of the buses and drivers')} description={t('رخصة الحافلة والفحص الدوري لكل حافلة، ورخصة القيادة والإقامة لكل سائق. تنبّه الشاشة قبل الانتهاء بثلاثين يومًا ولا توقف أي رحلة.', 'The bus licence and the periodic inspection of each bus, the driving licence and the residence permit of each driver. The screen warns thirty days before a paper ends and never stops a trip.')}>
      <div className="bus-actions">
        <Badge tone={expired > 0 ? 'red' : 'slate'}>{expired} {t('منتهية', 'expired')}</Badge>
        <Badge tone={soon > 0 ? 'amber' : 'slate'}>{soon} {t('تنتهي قريبًا', 'ending soon')}</Badge>
        <Badge tone={missing > 0 ? 'amber' : 'slate'}>{missing} {t('غير مرفوعة', 'not uploaded')}</Badge>
      </div>
    </Card>
    {group(buses, <Bus size={16}/>, t('الحافلات', 'Buses'), t('لا توجد حافلات بعد.', 'No buses yet.'))}
    {group(drivers, <UserRound size={16}/>, t('السائقون', 'Drivers'), t('لا يوجد سائقون بعد. أنشئهم من تبويب «الفريق».', 'No drivers yet. Make them in the «Team» tab.'))}
  </>;
}
