'use client';
// The absence officer's page: today's class lists with three buttons per student (absent, present, arrived late to classes), the counts, and the
// Noor absence list as an Excel file. Nothing else of the school is shown here. lib/absence-officer.ts holds the rules, app/api/absence-officer the API.
import {useEffect, useMemo, useState} from 'react';
import type {ChangeEvent} from 'react';
import {AlarmClock, CalendarCheck2, Check, ClipboardCheck, Download, FileSpreadsheet, Languages, LogOut, RefreshCw, UserRound, X} from 'lucide-react';
import '../ui/kx.css';
import './absence.css';
import {Badge, Card, Empty, Notice, PageHead, Stat} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {TableFileError, readTableSheets, writeXlsx} from '../../lib/table-file';
import {CUTOFF_TEXT, NOOR_REPORT_WIDTHS, STATUS_TEXT, countStatuses, noorNumbers, noorReportFileName, noorReportRows} from '../../lib/absence-officer';
import type {OfficerClass, OfficerStatus} from '../../lib/absence-officer';
import {downloadBlob as download} from '../../lib/download';

type Language = 'ar' | 'en';
type Day = {day: string; window: {open: boolean; closesAt: string; minutesLeft: number}; officer: string; school: string; classes: OfficerClass[]};
const TONE: Record<string, Tone> = {absent: 'red', late: 'amber', present: 'green', unmarked: 'slate'};
const CHOICES: {status: OfficerStatus; icon: typeof X}[] = [{status: 'absent', icon: X}, {status: 'late', icon: AlarmClock}, {status: 'present', icon: Check}];
const classKey = (entry: {grade: string; classroom: string}) => `${entry.grade}\u0000${entry.classroom}`;

export default function AbsenceOfficerScreen() {
  const [language, setLanguage] = useState<Language>('ar');
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [tick, setTick] = useState(0);
  const [loaded, setLoaded] = useState(-1);
  const [data, setData] = useState<Day | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState('');
  const [includeLate, setIncludeLate] = useState(false);
  const [numbers, setNumbers] = useState<{map: ReadonlyMap<string, string>; file: string; rows: number; ambiguous: number} | null>(null);
  const [fileError, setFileError] = useState('');
  const loading = loaded !== tick;
  const reload = () => setTick((n) => n + 1);

  useEffect(() => {
    // The saved language is read after the first paint (the server cannot know it); the state is set from a callback, not inside the effect body.
    let live = true;
    void Promise.resolve().then(() => {
      try { if (live) setLanguage(localStorage.getItem('khotwa:absence-language') === 'en' ? 'en' : 'ar'); } catch { /* storage blocked: keep Arabic */ }
    });
    return () => { live = false; };
  }, []);
  function changeLanguage(value: Language) {
    setLanguage(value);
    try { localStorage.setItem('khotwa:absence-language', value); } catch { /* the choice lasts until reload */ }
  }

  // Today's lists, fetched inside the effect; the page asks again every minute so the 10:00 lock and a colleague's changes show up.
  useEffect(() => {
    let live = true;
    requestApi('/api/absence-officer').then((answer: Day) => {
      if (!live) return;
      setData(answer);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : language === 'en' ? 'Could not load the class lists' : 'تعذر تحميل قوائم الفصول');
    }).finally(() => {
      if (live) setLoaded(tick);
    });
    return () => { live = false; };
  }, [tick, language]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 60_000);
    return () => clearInterval(timer);
  }, []);

  const classes = useMemo(() => data?.classes ?? [], [data]);
  const current = classes.find((entry) => classKey(entry) === chosen) ?? classes[0];
  const open = !!data?.window.open;
  const everyone = useMemo(() => classes.flatMap((entry) => entry.students.map((student) => ({...student, grade: entry.grade, classroom: entry.classroom}))), [classes]);
  const counts = useMemo(() => countStatuses(everyone), [everyone]);

  /** Replace one class with what the server saved. */
  function applySaved(entry: OfficerClass, answer: {revision: number; students: OfficerClass['students']}) {
    setData((previous) => previous && {...previous, classes: previous.classes.map((c) => (classKey(c) === classKey(entry) ? {...c, revision: answer.revision, students: answer.students} : c))});
  }
  async function post(entry: OfficerClass, body: Record<string, unknown>, id: string, done?: string) {
    setBusy(id); setError(''); setNotice('');
    try {
      applySaved(entry, await requestApi('/api/absence-officer', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}));
      if (done) setNotice(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر حفظ الحضور', 'Could not save the attendance'));
      reload(); // the list may have changed, or the time may be up
    } finally {
      setBusy('');
    }
  }
  const setStatus = (entry: OfficerClass, studentId: string, status: OfficerStatus) => post(entry, {op: 'set', studentId, status}, studentId);
  const settle = (entry: OfficerClass) => post(entry, {op: 'settle', grade: entry.grade, classroom: entry.classroom}, 'settle', t('اعتُمد الفصل: الباقي حاضرون.', 'The class is closed: everyone else is present.'));

  async function chooseNoorFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    setFileError('');
    if (!file) return;
    try {
      const sheets = await readTableSheets(new Uint8Array(await file.arrayBuffer()));
      const found = noorNumbers(sheets.map((sheet) => sheet.table));
      if (!found) { setNumbers(null); setFileError(t('هذا ليس ملف نور للطلاب، أو لا يحتوي عمود «رقم الطالب».', 'This is not a Noor student file, or it has no "رقم الطالب" column.')); return; }
      setNumbers({map: found.numbers, file: file.name, rows: found.rows, ambiguous: found.ambiguous});
    } catch (e) {
      setNumbers(null);
      setFileError(e instanceof TableFileError ? t('تعذر قراءة الملف. استخدم ملف نور (xls أو xlsx).', 'The file could not be read. Use the Noor file (xls or xlsx).') : t('تعذر قراءة الملف.', 'The file could not be read.'));
    }
  }
  const reportRows = useMemo(
    () => noorReportRows(everyone, {day: data?.day ?? '', includeLate, numbers: numbers?.map}),
    [everyone, data?.day, includeLate, numbers],
  );
  const listed = reportRows.length - 1;
  const matched = numbers ? reportRows.slice(1).filter((row) => row[0]).length : 0;
  function downloadReport() {
    if (!data) return;
    download(new Blob([writeXlsx({sheet: t('الغياب', 'Absence'), rows: reportRows, widths: NOOR_REPORT_WIDTHS, rtl: !en}) as BlobPart], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), noorReportFileName(data.day));
  }

  const label = (status: string) => STATUS_TEXT[status as keyof typeof STATUS_TEXT]?.[language] ?? status;
  const minutes = data?.window.minutesLeft ?? 0;
  const left = minutes >= 60 ? t(`${Math.floor(minutes / 60)} ساعة و${minutes % 60} دقيقة`, `${Math.floor(minutes / 60)} h ${minutes % 60} min`) : t(`${minutes} دقيقة`, `${minutes} min`);

  return <div className="kx-scope" data-accent="red" dir={en ? 'ltr' : 'rtl'} lang={language}>
    <header className="kx-topbar">
      <div className="kx-brand"><span className="kx-brand-mark"><ClipboardCheck size={26}/></span><div><strong>{t('خطوة • مسؤول الغياب', 'Khotwa • Absence officer')}</strong><small>{data?.school || data?.officer || ''}</small></div></div>
      <div className="kx-topbar-actions">
        <button type="button" className="kx-btn" onClick={() => changeLanguage(en ? 'ar' : 'en')} aria-label={en ? 'العربية' : 'English'}><Languages size={18}/><span className="kx-btn-text">{en ? 'العربية' : 'English'}</span></button>
        <a className="kx-btn" href="/account" aria-label={t('حسابي', 'My account')}><UserRound size={18}/><span className="kx-btn-text">{t('حسابي', 'My account')}</span></a>
        <a className="kx-btn" href="/logout" aria-label={t('تسجيل الخروج', 'Sign out')}><LogOut size={18}/><span className="kx-btn-text">{t('تسجيل الخروج', 'Sign out')}</span></a>
      </div>
    </header>

    <main className="kx-page">
      <PageHead icon={<CalendarCheck2 size={26}/>} tone="red" title={t('غياب اليوم', "Today's absence")}
        description={t('اختر الفصل ثم اضغط على حالة كل طالب: غائب أو حاضر أو حضر متأخرًا للفصول. وفي النهاية اضغط «اعتماد الفصل» ليُعدّ الباقي حاضرين.', "Choose the class, then press each student's status: absent, present, or arrived late to classes. At the end press \"Close the class\" and everyone else is present.")}
        actions={<div className="kx-btn-row">
          {data && <Badge tone="slate">{data.day}</Badge>}
          <button type="button" className="kx-btn" onClick={reload} disabled={loading}><RefreshCw size={18} className={loading ? 'kx-spin' : undefined}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
        </div>}/>

      {data && (open
        ? <Notice tone="amber" icon={<AlarmClock size={18}/>} role="status">{t(`يمكنك تعديل الحالات حتى الساعة ${CUTOFF_TEXT} صباحًا. المتبقي: ${left}.`, `You can change statuses until ${CUTOFF_TEXT} a.m. Time left: ${left}.`)}</Notice>
        : <Notice tone="slate" icon={<AlarmClock size={18}/>} role="status">{t(`انتهى وقت التعديل (الساعة ${CUTOFF_TEXT} صباحًا). الصفحة للعرض واستخراج التقرير فقط، ويعدّل وكيل شؤون الطلاب بعد ذلك.`, `Editing closed at ${CUTOFF_TEXT} a.m. This page now only shows the lists and the report; Student Affairs makes any change after that.`)}</Notice>)}
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}

      {data && <div className="kx-grid cols-4 keep-2">
        <Stat icon={<X size={22}/>} tone="red" label={t('غائبون', 'Absent')} value={counts.absent}/>
        <Stat icon={<AlarmClock size={22}/>} tone="amber" label={t('حضروا متأخرين', 'Arrived late')} value={counts.late}/>
        <Stat icon={<Check size={22}/>} tone="green" label={t('حاضرون', 'Present')} value={counts.present}/>
        <Stat icon={<ClipboardCheck size={22}/>} tone="slate" label={t('لم يُحدَّدوا', 'Not marked')} value={counts.unmarked}/>
      </div>}

      {!data && loading && <Empty icon={<RefreshCw size={24}/>}>{t('جارٍ تحميل قوائم الفصول…', 'Loading the class lists…')}</Empty>}
      {data && !classes.length && <Empty icon={<ClipboardCheck size={24}/>}>{t('لا توجد فصول فيها طلاب نشطون.', 'There are no classes with active students.')}</Empty>}

      {current && <Card tone="red" icon={<ClipboardCheck size={18}/>} title={`${current.grade} / ${current.classroom}`}
        description={t('اضغط على الحالة لتسجيلها فورًا. يمكنك تغييرها ما دام الوقت مفتوحًا.', 'Press a status to save it at once. You can change it while the time is open.')}
        actions={open && <button type="button" className="kx-btn is-solid" data-tone="green" onClick={() => { void settle(current); }} disabled={!!busy}><Check size={18}/><span className="kx-btn-text">{t('اعتماد الفصل (الباقي حاضرون)', 'Close the class (the rest are present)')}</span></button>}>
        <div className="abs-toolbar">
          <label className="kx-field">{t('الفصل', 'Class')}
            <select className="kx-select" value={classKey(current)} onChange={(e) => { setChosen(e.target.value); setNotice(''); }}>
              {classes.map((entry) => {
                const absent = entry.students.filter((s) => s.status === 'absent').length;
                return <option key={classKey(entry)} value={classKey(entry)}>{entry.grade} / {entry.classroom} ({entry.students.length}{absent ? t(` • غائب ${absent}`, ` • ${absent} absent`) : ''})</option>;
              })}
            </select>
          </label>
        </div>
        <ul className="abs-list">
          {current.students.map((student) => <li key={student.id} className="abs-row" data-status={student.status}>
            <div><span className="abs-name">{student.name}</span><span className="abs-state">{label(student.status)}{student.notified && <> • {t('أبلغ ولي الأمر', 'Parent informed the school')}</>}</span></div>
            <div className="abs-choices" role="group" aria-label={t(`حالة ${student.name}`, `Status of ${student.name}`)}>
              {CHOICES.map(({status, icon: Icon}) => <button key={status} type="button" className="kx-btn is-small" data-tone={TONE[status]} aria-pressed={student.status === status}
                disabled={!open || !!busy} onClick={() => { void setStatus(current, student.id, status); }}>
                <Icon size={16}/><span className="kx-btn-text">{label(status)}</span>
              </button>)}
            </div>
          </li>)}
        </ul>
      </Card>}

      {data && <Card tone="blue" icon={<FileSpreadsheet size={18}/>} title={t('قائمة الغياب بصيغة نور', 'The absence list in the Noor layout')}
        description={t('ملف Excel بأعمدة ملف نور: رقم الطالب، اسم الطالب، رقم الصف، الفصل، ثم الحالة والتاريخ، مرتبًا بالصف والفصل. يمكن أخذه إلى نور أو مطابقته بسهولة.', "An Excel file with the columns of the Noor file: student number, name, grade number, class, then the status and the date, sorted by grade and class.")}>
        <label className="kx-field"><span><input type="checkbox" checked={includeLate} onChange={(e) => setIncludeLate(e.target.checked)}/> {t('أضف أيضًا من حضر متأخرًا للفصول', 'Also list those who arrived late to classes')}</span></label>
        <Notice tone="slate" icon={<FileSpreadsheet size={18}/>}>{t('لا يحتفظ النظام برقم الطالب. إن أردت أن يظهر في الملف فاختر ملف طلاب نور (xls أو xlsx)؛ يُقرأ داخل متصفحك فقط ولا يُرسل ولا يُحفظ.', 'The system does not keep student numbers. To have them in the file, choose the Noor student file (xls or xlsx); it is read inside your browser only and is never sent or saved.')}</Notice>
        <label className="kx-field">{t('ملف طلاب نور (اختياري)', 'Noor student file (optional)')}<input className="kx-input" type="file" accept=".xls,.xlsx" onChange={(e) => { void chooseNoorFile(e); }}/></label>
        {fileError && <Notice tone="red" icon={<X size={18}/>} role="alert">{fileError}</Notice>}
        {numbers && <p className="abs-meta">{t(`${numbers.file}: ${numbers.rows} طالبًا. وُجد رقم ${matched} من ${listed} في القائمة.`, `${numbers.file}: ${numbers.rows} students. A number was found for ${matched} of ${listed} in the list.`)}{numbers.ambiguous ? t(` (${numbers.ambiguous} اسمًا مكررًا في الملف تُرك بلا رقم)`, ` (${numbers.ambiguous} repeated name(s) in the file were left without a number)`) : ''}</p>}
        <div className="kx-btn-row">
          <button type="button" className="kx-btn is-solid" data-tone="blue" onClick={downloadReport} disabled={!listed}><Download size={18}/><span className="kx-btn-text">{t(`تنزيل الملف (${listed})`, `Download the file (${listed})`)}</span></button>
        </div>
        {!listed && <p className="abs-meta">{t('لا يوجد غائبون بعد.', 'Nobody is marked absent yet.')}</p>}
      </Card>}
    </main>
  </div>;
}
