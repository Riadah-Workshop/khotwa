'use client';
// «مستنداتي الرقمية»: the papers a driver keeps himself (docs/SCHOOL-BUS.md «The driver's digital papers»). The periodic inspection and the vehicle registration belong to the bus he crews now, the residence
// permit and the driving licence to him. He scans each one once with the phone's camera (or picks a PDF/JPG) and types the day it ends. After that it is fixed: the button comes back only when the paper
// has ended, or when the office asked him to scan it again. A bus he is taken off leaves this page; the bus he is moved to shows its own papers (the missing ones he scans).
import {useCallback, useEffect, useRef, useState} from 'react';
import type {ChangeEvent} from 'react';
import {Bus, Camera, Check, FileText, Lock, RefreshCw, Upload, UserRound} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {prepareExcuseFile} from '../parent/excuse-file';
import {STATUS_TEXT, STATUS_TONE} from './paper-status';
import {myPapersGet, myPapersUpload} from './bus-api';
import type {DriverDoc, DriverPapersOut, DriverSubject} from '../../lib/bus-documents';
import type {Language} from '../../lib/bus-client';

/** The day after `day` ('YYYY-MM-DD'): a paper that ended is replaced by one that ends later. */
const dayAfter = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

type Send = (subject: DriverSubject, doc: DriverDoc, day: string, file: File) => void;

function PaperRow({subject, doc, language, busy, send}: {subject: DriverSubject; doc: DriverDoc; language: Language; busy: boolean; send: Send}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const camera = useRef<HTMLInputElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const [day, setDay] = useState('');
  const [problem, setProblem] = useState('');
  const has = doc.status !== 'missing';

  async function picked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    setProblem('');
    if (!file) return;
    if (!day) { setProblem(t('اكتب تاريخ انتهاء المستند أولًا.', 'Type the day the paper ends first.')); return; }
    const ready = await prepareExcuseFile(file);
    if (!ready.ok) { setProblem(ready.reason === 'type' ? t('الملف يجب أن يكون صورة JPG أو ملف PDF.', 'The file must be a JPG picture or a PDF.') : t('الملف أكبر من 2 ميغابايت ولم يمكن تصغيره.', 'The file is over 2 MB and could not be made smaller.')); return; }
    send(subject, doc, day, ready.file);
  }

  return <li className="bus-row" data-status={doc.status === 'expired' ? 'skipped' : undefined}>
    <div>
      <span className="bus-name"><FileText size={14}/> {language === 'en' ? doc.label.en : doc.label.ar}</span>
      <span className="bus-sub">
        {has
          ? <>{t('ينتهي', 'Ends')} <bdi dir="ltr">{doc.expiresOn}</bdi>{doc.daysLeft !== null && doc.status !== 'expired' ? ` (${doc.daysLeft} ${t('يومًا', 'days')})` : ''} • <a href={`/api/bus/my-documents?file=${encodeURIComponent(doc.id)}&view=1`} target="_blank" rel="noopener noreferrer">{t('عرض الملف', 'View the file')}</a>{doc.uploadedByName ? ` • ${doc.uploadedByName}` : ''}</>
          : t('لم يُمسح بعد.', 'Not scanned yet.')}
      </span>
      {doc.scan === 'locked' && <span className="bus-sub"><Lock size={12}/> {t('محفوظ ومقفل. تستطيع مسحه من جديد بعد انتهائه، أو إذا طلبت منك الإدارة ذلك.', 'Saved and fixed. You can scan it again after it ends, or when the office asks you to.')}</span>}
      {doc.scan === 'requested' && <span className="bus-sub">{t('طلبت الإدارة', 'The office')}{doc.rescanRequestedByName ? ` (${doc.rescanRequestedByName})` : ''} {t('مسحه من جديد.', 'asked you to scan it again.')}</span>}
      {doc.scan === 'expired' && <span className="bus-sub">{t('انتهى هذا المستند. امسح النسخة الجديدة لتحديث التاريخ.', 'This paper has ended. Scan the new one to update the day.')}</span>}
    </div>
    <div className="bus-actions">
      <Badge tone={STATUS_TONE[doc.status]}>{language === 'en' ? STATUS_TEXT[doc.status].en : STATUS_TEXT[doc.status].ar}</Badge>
    </div>
    {doc.canScan && <div className="bus-form-row" style={{flexBasis: '100%'}}>
      <label className="kx-field">{t('ينتهي في', 'Ends on')}<input className="kx-input" type="date" value={day} min={doc.scan === 'expired' ? dayAfter(doc.expiresOn) : undefined} onChange={(event) => setDay(event.target.value)}/></label>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(event) => { void picked(event); }}/>
      <input ref={picker} type="file" accept="application/pdf,image/jpeg" hidden onChange={(event) => { void picked(event); }}/>
      <button type="button" className="kx-btn is-solid" data-tone="green" disabled={busy || !day} onClick={() => camera.current?.click()}><Camera size={16}/><span className="kx-btn-text">{t('مسح بالكاميرا', 'Scan with the camera')}</span></button>
      <button type="button" className="kx-btn" disabled={busy || !day} onClick={() => picker.current?.click()}><Upload size={16}/><span className="kx-btn-text">{t('اختيار ملف', 'Pick a file')}</span></button>
      {problem && <Notice tone="red" role="alert">{problem}</Notice>}
    </div>}
  </li>;
}

export default function CrewPapers({language, changed}: {language: Language; /** Tells the home page how many papers still wait for a scan (for the notice on «Trips»). */ changed: (todo: number) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node} = useAsk();
  const [data, setData] = useState<DriverPapersOut | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const answer = await myPapersGet<DriverPapersOut>();
    if (answer.ok && answer.json) { setData(answer.json); setError(''); changed(answer.json.todo); } else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'There is no internet connection.') : answer.error);
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, changed]);
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load]);

  /** One scan, after the driver confirmed: it is kept once and fixed afterwards, so he is asked to look at the day first. */
  const send: Send = (subject, doc, day, file) => ask({
    message: t(`حفظ «${doc.label.ar}» (${file.name}) بتاريخ انتهاء ${day}؟ بعد الحفظ لا تستطيع تغييره إلا بعد انتهائه أو بطلب من الإدارة.`, `Save «${doc.label.en}» (${file.name}) ending ${day}? After saving you can change it only after it ends or when the office asks.`),
    yes: t('نعم، احفظ', 'Yes, save'), no: t('لا', 'No'),
    run: () => {
      void (async () => {
        setBusy(true); setError(''); setNotice('');
        const form = new FormData();
        form.set('subjectKind', subject.subjectKind); form.set('subjectId', subject.subjectId); form.set('docKind', doc.kind); form.set('expiresOn', day); form.set('file', file);
        const answer = await myPapersUpload(form);
        setBusy(false);
        if (!answer.ok) setError(answer.network ? t('لا يوجد اتصال بالإنترنت. أعد المحاولة عند عودة الاتصال.', 'There is no internet connection. Try again when it is back.') : answer.error);
        else setNotice(t('حُفظ المستند.', 'The paper was saved.'));
        await load();
      })();
    },
  });

  if (!data) return <>{node}{error ? <Notice tone="red" role="alert">{error}</Notice> : <Empty icon={<FileText size={24}/>}>{t('جارٍ التحميل…', 'Loading…')}</Empty>}</>;
  return <>
    {node}
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
    <Card tone={data.todo > 0 ? 'amber' : 'green'} icon={<FileText size={18}/>} title={t('مستنداتي الرقمية', 'My digital papers')}
      description={t('الفحص الدوري واستمارة السيارة للحافلة التي تعمل عليها، وإقامتك ورخصة القيادة. تمسح كل مستند مرة واحدة مع تاريخ انتهائه، ثم يبقى ثابتًا حتى ينتهي أو تطلب الإدارة مسحه من جديد.', 'The periodic inspection and the vehicle registration of the bus you crew, and your residence permit and driving licence. You scan each one once with the day it ends; it then stays fixed until it ends or the office asks you to scan it again.')}>
      <div className="bus-actions">
        <Badge tone={data.todo > 0 ? 'amber' : 'green'}>{data.todo > 0 ? `${data.todo} ${t('بانتظار المسح', 'waiting for a scan')}` : t('كل مستنداتك محفوظة', 'All your papers are saved')}</Badge>
        <button type="button" className="kx-btn" onClick={() => { void load(); }}><RefreshCw size={16}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
      </div>
    </Card>
    {data.subjects.filter((subject) => subject.subjectKind === 'bus').length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد حافلة مسندة إليك الآن، فلا مستندات حافلة لك. تظهر هنا عندما تُضاف إلى طاقم حافلة.', 'No bus is assigned to you now, so there are no bus papers. They show here when you are added to a bus crew.')}</Empty>}
    {data.subjects.map((subject) => <Card key={`${subject.subjectKind}:${subject.subjectId}`} tone={subject.docs.some((doc) => doc.status === 'expired') ? 'red' : subject.docs.every((doc) => doc.status === 'valid') ? 'green' : 'amber'}
      icon={subject.subjectKind === 'bus' ? <Bus size={18}/> : <UserRound size={18}/>} title={subject.mine ? t('أوراقي', 'My own papers') : subject.name} description={subject.mine ? subject.name : subject.sub}>
      <ul className="bus-list">
        {subject.docs.map((doc) => <PaperRow key={`${doc.kind}:${doc.id}:${doc.expiresOn}:${doc.rescanRequestedAt}`} subject={subject} doc={doc} language={language} busy={busy} send={send}/>)}
      </ul>
    </Card>)}
  </>;
}
