'use client';
// Attendance and absence reports for Student Affairs: a week, a month, a term, the year or any dates; the whole school, grades, classes or chosen
// students; detailed (with names) or brief (counts and charts only, never a name); and comparisons: class against class, period against period,
// a student against himself. lib/attendance-stats.ts computes, app/api/attendance-report reads the records, app/attendance-report-charts draws.
import {useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {Check, ChartColumn, Download, Eye, EyeOff, Printer, RefreshCw, Save, Search, TrendingUp, Users, X} from 'lucide-react';
import './ui/kx.css';
import './attendance-report.css';
import {Badge, Card, Empty, Notice, PageHead, Stat, TabPanel, Tabs} from './ui/kx';
import {ChoiceMenu} from './ui/choice-menu';
import {multiSummary} from './ui/choice-menu-logic';
import type {Tone} from './ui/kx';
import SchoolIdentity from './school-identity';
import {requestApi} from '../lib/client-api';
import {writeXlsx} from '../lib/table-file';
import {BandsChart, ChartDefs, GroupedBars, RankBars, StatusBar, TrendChart, WeekdayChart} from './attendance-report-charts';
import type {Series} from './attendance-report-charts';
import {DIRECTION_TEXT, REPORT_LIMITS, classKey, ltr, compareClasses, compareTotals, currentTerm, formatRange, previousOptions, rankBy, reportFileName, reportSheets, resolvePeriod, sortStudentRows, summarizeReport, totalsOf} from '../lib/attendance-stats';
import type {Calendar, Delta, Period, PeriodKind, PeriodOptions, ReportData, ReportMode, StudentRow} from '../lib/attendance-stats';

type Language = 'ar' | 'en';
type Setup = {today: string; calendar: Calendar; custom: boolean; stale: boolean; grades: Array<{grade: string; classes: string[]}>};
type Picked = {id: string; name: string; grade: string; classroom: string};
type Pick = {kind: PeriodKind; offset: number; term: number; from: string; to: string};
const SERIES_CLASSES = ['arp-fill-s1', 'arp-fill-s2', 'arp-fill-s3', 'arp-fill-s4'];
const MAX_COMPARED_CLASSES = 4;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Load a URL, keep the last answer on screen while the next one comes, and say whether the answer on screen is for this URL. */
function useJson<T>(url: string | null, fallback: string) {
  const [state, setState] = useState<{url: string | null; data: T | null; error: string}>({url: null, data: null, error: ''});
  useEffect(() => {
    if (!url) return;
    let live = true;
    requestApi(url).then((answer: T) => { if (live) setState({url, data: answer, error: ''}); })
      .catch((e: unknown) => { if (live) setState((previous) => ({url, data: previous.data, error: e instanceof Error ? e.message : fallback})); });
    return () => { live = false; };
  }, [url, fallback]);
  return {data: state.data, error: state.url === url ? state.error : '', loading: !!url && state.url !== url};
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.rel = 'noopener';
  document.body.appendChild(anchor); anchor.click(); document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const optionsOf = (pick: Pick): PeriodOptions => ({offset: pick.offset, term: pick.term, from: pick.from, to: pick.to});
const KIND_TEXT: Record<PeriodKind, [string, string]> = {week: ['أسبوع', 'Week'], month: ['شهر', 'Month'], term: ['فصل دراسي', 'Term'], year: ['العام الدراسي', 'School year'], custom: ['فترة محددة', 'Custom']};

/** Choose a period: a kind, then which one (back and forth for weeks and months, a term number, or two dates). */
function PeriodPicker({value, onChange, setup, language, label}: {value: Pick; onChange: (next: Pick) => void; setup: Setup; language: Language; label: string}) {
  const en = language === 'en';
  const t = (ar: string, e: string) => (en ? e : ar);
  const period = resolvePeriod(value.kind, setup.today, setup.calendar, optionsOf(value));
  const setKind = (kind: PeriodKind) => onChange({...value, kind, offset: 0, term: kind === 'term' ? currentTerm(setup.calendar, setup.today) : value.term, from: value.from || setup.today.slice(0, 8) + '01', to: value.to || setup.today});
  return <div className="arp-picker" role="group" aria-label={label}>
    <ChoiceMenu label={label} value={value.kind} choices={(Object.keys(KIND_TEXT) as PeriodKind[]).map((kind) => ({id: kind, label: en ? KIND_TEXT[kind][1] : KIND_TEXT[kind][0]}))} onChange={(kind) => setKind(kind as PeriodKind)}/>
    <div className="arp-picker-row">
      {(value.kind === 'week' || value.kind === 'month') ? <>
        <button type="button" className="kx-btn" onClick={() => onChange({...value, offset: value.offset - 1})}>{t('السابق', 'Earlier')}</button>
        <button type="button" className="kx-btn" disabled={value.offset >= 0} onClick={() => onChange({...value, offset: Math.min(0, value.offset + 1)})}>{t('التالي', 'Later')}</button>
      </> : null}
      {value.kind === 'term' ? <label className="arp-field"><span>{t('الفصل', 'Term')}</span><select value={value.term} onChange={(event) => onChange({...value, term: Number(event.target.value)})}>{setup.calendar.terms.map((_, index) => <option key={index} value={index + 1}>{t(`الفصل الدراسي ${index + 1}`, `Term ${index + 1}`)}</option>)}</select></label> : null}
      {value.kind === 'custom' ? <>
        <label className="arp-field"><span>{t('من', 'From')}</span><input type="date" value={value.from} max={setup.today} onChange={(event) => onChange({...value, from: event.target.value})}/></label>
        <label className="arp-field"><span>{t('إلى', 'To')}</span><input type="date" value={value.to} max={setup.today} onChange={(event) => onChange({...value, to: event.target.value})}/></label>
      </> : null}
      <strong className="arp-range" aria-live="polite">{period ? (en ? `${period.label.en} · ${formatRange(period.from, period.to).en}` : `${period.label.ar} · ${formatRange(period.from, period.to).ar}`) : t('هذه الفترة لم تبدأ بعد، أو أن التواريخ غير صحيحة', 'This period has not begun, or the dates are not right')}</strong>
    </div>
  </div>;
}

/** The period to compare with when the person has not chosen one: the one before, or the first of this month up to today. */
function defaultOtherPick(pick: Pick, setup: Setup): Pick {
  const before = previousOptions(pick.kind, optionsOf(pick));
  return before ? {...pick, offset: before.offset ?? pick.offset, term: before.term ?? pick.term} : {...pick, kind: 'custom', from: pick.from || setup.today.slice(0, 8) + '01', to: pick.to || setup.today};
}

function DeltaChip({delta, language}: {delta: Delta; language: Language}) {
  const en = language === 'en';
  const tone: Tone = delta.direction === 'better' ? 'green' : delta.direction === 'worse' ? 'red' : 'slate';
  const mark = delta.direction === 'better' ? '▼' : delta.direction === 'worse' ? '▲' : delta.direction === 'same' ? '＝' : '—';
  const points = delta.absencePoints === null ? '' : ` ${delta.absencePoints > 0 ? '+' : ''}${delta.absencePoints}`;
  return <Badge tone={tone}>{mark} {en ? DIRECTION_TEXT[delta.direction].en : DIRECTION_TEXT[delta.direction].ar}{points ? <bdi dir="ltr">{points}</bdi> : null}</Badge>;
}

export default function AttendanceReportPanel({language = 'ar', readOnly = false, school}: {language?: Language; readOnly?: boolean; school?: string}) {
  const en = language === 'en';
  const t = (ar: string, e: string) => (en ? e : ar);
  const fallback = t('تعذر تحميل التقرير', 'The report could not be loaded');
  const setupLoad = useJson<Setup>('/api/attendance-report?op=setup', fallback);
  const setup = setupLoad.data;
  const [tabId, setTabId] = useState('overview');
  const [mode, setMode] = useState<ReportMode>('detail');
  const [pick, setPick] = useState<Pick>({kind: 'month', offset: 0, term: 1, from: '', to: ''});
  const [selGrades, setSelGrades] = useState<string[]>([]);
  const [selClasses, setSelClasses] = useState<string[]>([]);
  const [people, setPeople] = useState<Picked[]>([]);
  const [rankMeasure, setRankMeasure] = useState<'absenceRate' | 'attendanceRate' | 'lateRate'>('absenceRate');
  const [compareKind, setCompareKind] = useState<'classes' | 'periods' | 'student'>('classes');
  const [comparedClasses, setComparedClasses] = useState<string[]>([]);
  const [otherPick, setOtherPick] = useState<Pick | null>(null);
  const [selfStudent, setSelfStudent] = useState<Picked | null>(null);
  const [studentFilter, setStudentFilter] = useState('');
  const [showAll, setShowAll] = useState(false);

  const effectiveTab = tabId === 'students' && mode === 'brief' ? 'overview' : tabId;
  const period = setup ? resolvePeriod(pick.kind, setup.today, setup.calendar, optionsOf(pick)) : null;

  // The selection sent to the route: chosen students; else classes (a grade with none chosen counts whole); else grades; else the whole school.
  const scopeQuery = (override?: {students?: string[]}) => {
    const params = new URLSearchParams();
    const students = override?.students ?? (mode === 'detail' ? people.map((person) => person.id) : []);
    if (students.length) { params.set('students', students.join(',')); return params; }
    if (selClasses.length && setup) {
      const keys = selGrades.flatMap((grade) => {
        const chosen = selClasses.filter((key) => key.startsWith(`${grade}|`));
        return chosen.length ? chosen : (setup.grades.find((entry) => entry.grade === grade)?.classes ?? []).map((classroom) => classKey(grade, classroom));
      });
      params.set('classes', keys.join(','));
    } else if (selGrades.length) params.set('grades', selGrades.join(','));
    return params;
  };
  const urlFor = (given: Period | null, override?: {students?: string[]}) => {
    if (!given) return null;
    const params = scopeQuery(override);
    params.set('from', given.from); params.set('to', given.to); params.set('mode', override?.students ? 'detail' : mode);
    return `/api/attendance-report?${params.toString()}`;
  };
  const mainUrl = urlFor(period);
  const main = useJson<ReportData>(mainUrl, fallback);
  const report = main.data;
  const summary = useMemo(() => (report ? summarizeReport(report) : null), [report]);

  const second = otherPick ?? (setup ? defaultOtherPick(pick, setup) : pick);
  const otherPeriod = setup ? resolvePeriod(second.kind, setup.today, setup.calendar, optionsOf(second)) : null;
  const wantsOther = effectiveTab === 'compare' && (compareKind === 'periods' || (compareKind === 'student' && mode === 'detail'));
  const selfUrlA = wantsOther && compareKind === 'student' && selfStudent ? urlFor(period, {students: [selfStudent.id]}) : null;
  const selfUrlB = wantsOther && compareKind === 'student' && selfStudent ? urlFor(otherPeriod, {students: [selfStudent.id]}) : null;
  const otherUrl = wantsOther && compareKind === 'periods' ? urlFor(otherPeriod) : null;
  const other = useJson<ReportData>(otherUrl, fallback);
  const selfA = useJson<ReportData>(selfUrlA, fallback);
  const selfB = useJson<ReportData>(selfUrlB, fallback);

  if (!setup) {
    return <div className="kx-scope arp" data-accent="teal" dir={en ? 'ltr' : 'rtl'} lang={language}>
      <PageHead icon={<ChartColumn size={22}/>} tone="teal" title={t('تقارير الحضور والغياب', 'Attendance and absence reports')}/>
      {setupLoad.error ? <Notice tone="red" role="alert">{setupLoad.error}</Notice> : <p className="arp-loading" role="status"><RefreshCw size={16} className="kx-spin"/> {t('جارٍ التحميل…', 'Loading…')}</p>}
    </div>;
  }

  const selClassLabel = (key: string) => key.split('|').join(' / ');
  const toggle = (list: string[], value: string, set: (next: string[]) => void, limit = Infinity) => set(list.includes(value) ? list.filter((item) => item !== value) : list.length < limit ? [...list, value] : list);
  const toggleGrade = (grade: string) => {
    const next = selGrades.includes(grade) ? selGrades.filter((item) => item !== grade) : [...selGrades, grade];
    setSelGrades(next);
    setSelClasses((classes) => classes.filter((key) => next.some((item) => key.startsWith(`${item}|`))));
  };
  const scopeText = people.length && mode === 'detail' ? t(`${people.length} طالب محدد`, `${people.length} chosen student(s)`)
    : selClasses.length ? selClasses.map((key) => key.replace('|', ' / ')).join('، ')
      : selGrades.length ? selGrades.join('، ') : t('كل المدرسة', 'The whole school');
  const periodText = period ? (en ? `${period.label.en} · ${formatRange(period.from, period.to).en}` : `${period.label.ar} · ${formatRange(period.from, period.to).ar}`) : '';

  const exportSheet = (index: number) => {
    if (!report) return;
    const sheet = reportSheets(report, language)[index];
    if (!sheet) return;
    download(new Blob([writeXlsx({sheet: sheet.name, rows: sheet.rows, rtl: !en}) as BlobPart], {type: XLSX}), reportFileName(report.range, report.mode).replace('.xlsx', index ? '-students.xlsx' : '-classes.xlsx'));
  };

  const tabs = [
    {id: 'overview', label: t('نظرة عامة', 'Overview'), icon: <ChartColumn size={16}/>},
    {id: 'compare', label: t('المقارنات', 'Comparisons'), icon: <TrendingUp size={16}/>},
    ...(mode === 'detail' ? [{id: 'students', label: t('الطلاب', 'Students'), icon: <Users size={16}/>}] : []),
    {id: 'calendar', label: t('التقويم الدراسي', 'School calendar')},
  ];

  const body = (content: ReactNode) => <div className={'arp-body' + (main.loading ? ' is-loading' : '')} aria-busy={main.loading}>{content}</div>;
  const noRecords = !!report && !!summary && summary.totals.recorded === 0;

  return <div className="kx-scope arp" data-accent="teal" dir={en ? 'ltr' : 'rtl'} lang={language}>
    <ChartDefs/>
    <div className="arp-print-only"><SchoolIdentity school={school} compact/><h2>{t('تقرير الحضور والغياب', 'Attendance and absence report')}{mode === 'brief' ? t(' (مختصر)', ' (brief)') : ''}</h2><p>{periodText} · {scopeText}</p></div>
    <PageHead icon={<ChartColumn size={22}/>} tone="teal" title={t('تقارير الحضور والغياب', 'Attendance and absence reports')} description={t('إحصاءات ورسوم بيانية لأي فترة، مع مقارنات بين الفصول والفترات والطلاب.', 'Statistics and charts for any period, with comparisons between classes, periods and students.')}
      actions={<span className="arp-actions no-print">
        <button type="button" className="kx-btn" onClick={() => window.print()} disabled={!report}><Printer size={16}/><span className="kx-btn-text">{t('طباعة', 'Print')}</span></button>
        <button type="button" className="kx-btn" onClick={() => exportSheet(0)} disabled={!report}><Download size={16}/><span className="kx-btn-text">{t('تصدير الفصول', 'Export classes')}</span></button>
        {mode === 'detail' ? <button type="button" className="kx-btn" onClick={() => exportSheet(1)} disabled={!report?.students}><Download size={16}/><span className="kx-btn-text">{t('تصدير الطلاب', 'Export students')}</span></button> : null}
      </span>}/>

    <Card title={t('ما الذي تريد أن تراه؟', 'What do you want to see?')} tourId="report-controls">
      <div className="arp-controls no-print">
        <div className="arp-control"><span className="arp-label-text">{t('الفترة', 'Period')}</span><PeriodPicker value={pick} onChange={setPick} setup={setup} language={language} label={t('الفترة', 'Period')}/></div>
        <div className="arp-control"><span className="arp-label-text">{t('نوع التقرير', 'Kind of report')}</span>
          <ChoiceMenu label={t('نوع التقرير', 'Kind of report')} value={mode} choices={[{id: 'detail', label: t('تفصيلي (بالأسماء)', 'Detailed (with names)'), icon: <Eye size={15}/>}, {id: 'brief', label: t('مختصر (بلا أسماء)', 'Brief (no names)'), icon: <EyeOff size={15}/>}]} onChange={(id) => setMode(id as ReportMode)}/>
          {mode === 'brief' ? <p className="arp-hint">{t('لا تصل أسماء الطلاب إلى هذه الصفحة إطلاقاً في التقرير المختصر. أعداد ورسوم فقط.', 'Student names never reach this page in a brief report. Counts and charts only.')}</p> : null}
        </div>
        <div className="arp-control"><span className="arp-label-text">{t('الصفوف', 'Grades')}</span>
          <ChoiceMenu label={t('الصفوف', 'Grades')} value="" choices={setup.grades.map((entry) => ({id: entry.grade, label: entry.grade}))} onChange={() => undefined}
            multi={{selected: selGrades, onToggle: toggleGrade, summary: multiSummary(selGrades, t('كل المدرسة', 'The whole school'), t('صفوف', 'grades'), t('، ', ', ')), onClear: () => { setSelGrades([]); setSelClasses([]); }, clearLabel: t('مسح الاختيار', 'Clear')}}/>
        </div>
        {selGrades.length ? <div className="arp-control"><span className="arp-label-text">{t('الفصول (اتركها فارغة لكل فصول الصف)', 'Classes (leave empty for the whole grade)')}</span>
          <ChoiceMenu label={t('الفصول', 'Classes')} value="" choices={selGrades.flatMap((grade) => (setup.grades.find((entry) => entry.grade === grade)?.classes ?? []).map((classroom) => ({id: classKey(grade, classroom), label: `${grade} / ${classroom}`})))} onChange={() => undefined}
            multi={{selected: selClasses, onToggle: (key) => toggle(selClasses, key, setSelClasses), summary: multiSummary(selClasses.map((key) => selClassLabel(key)), t('كل فصول الصف', 'The whole grade'), t('فصول', 'classes'), t('، ', ', ')), onClear: () => setSelClasses([]), clearLabel: t('مسح الاختيار', 'Clear')}}/>
        </div> : null}
        {mode === 'detail' ? <StudentFinder language={language} people={people} onChange={setPeople} limit={REPORT_LIMITS.students} label={t('أو طلاب محددون', 'Or chosen students')}/> : null}
      </div>
      <p className="arp-scope"><Badge tone="teal">{scopeText}</Badge> <span>{periodText}</span> {main.loading ? <span className="arp-loading" role="status"><RefreshCw size={14} className="kx-spin"/> {t('جارٍ التحديث…', 'Updating…')}</span> : null}</p>
    </Card>

    {main.error ? <Notice tone="red" role="alert">{main.error}</Notice> : null}
    {!period ? <Notice tone="amber">{t('اختر فترة بدأت بالفعل بتواريخ صحيحة.', 'Choose a period that has begun, with valid dates.')}</Notice> : null}

    <Tabs menu items={tabs} value={effectiveTab} onChange={setTabId} label={t('أقسام التقرير', 'Report sections')} idPrefix="arp" rtl={!en}/>

    <TabPanel menu idPrefix="arp" id="overview" active={effectiveTab === 'overview'}>
      {body(<>
        {!report || !summary ? (main.error ? null : <Empty icon={<ChartColumn size={20}/>}>{t('اختر الفترة لعرض التقرير.', 'Choose a period to see the report.')}</Empty>)
          : noRecords ? <Empty icon={<ChartColumn size={20}/>}>{t('لا يوجد حضور أو غياب مرصود في هذه الفترة والاختيار.', 'No attendance was recorded in this period and selection.')}</Empty>
            : <>
              <div className="arp-stats">
                <Stat icon={<Check size={18}/>} tone="green" label={t('نسبة الحضور', 'Attendance rate')} value={summary.totals.attendanceRate === null ? '—' : ltr(`${summary.totals.attendanceRate}%`)} hint={t(`${summary.totals.recorded} يوم طالب مرصود`, `${summary.totals.recorded} student-days recorded`)} tourId="report-stat-rate"/>
                <Stat icon={<X size={18}/>} tone="red" label={t('نسبة الغياب', 'Absence rate')} value={summary.totals.absenceRate === null ? '—' : ltr(`${summary.totals.absenceRate}%`)} hint={t(`${summary.totals.absent} يوم غياب`, `${summary.totals.absent} days of absence`)}/>
                <Stat icon={<RefreshCw size={18}/>} tone="blue" label={t('حضر متأخراً', 'Came late')} value={summary.totals.late} hint={summary.totals.lateRate === null ? '' : t(`${ltr(`${summary.totals.lateRate}%`)} من المرصودين`, `${summary.totals.lateRate}% of those recorded`)}/>
                <Stat icon={<Users size={18}/>} tone="violet" label={t('طلاب غابوا مرة على الأقل', 'Students absent at least once')} value={summary.studentsWithAbsence} hint={t(`من ${summary.studentsRecorded} طالباً مرصوداً`, `of ${summary.studentsRecorded} students recorded`)}/>
                <Stat icon={<ChartColumn size={18}/>} tone="slate" label={t('أيام دراسية مرصودة', 'School days recorded')} value={summary.schoolDays}/>
              </div>
              {summary.notes.length ? <section className="arp-notes" aria-label={t('ملاحظات على الأرقام', 'Notes on the numbers')}>{summary.notes.map((note) => <Notice key={note.id} tone={note.tone === 'good' ? 'green' : note.tone === 'warn' ? 'amber' : 'blue'}>{en ? note.text.en : note.text.ar}</Notice>)}</section> : null}
              <div className="arp-grid">
                <div className="arp-wide"><StatusBar totals={summary.totals} language={language}/></div>
                <TrendChart buckets={summary.buckets} language={language}/>
                <WeekdayChart rows={summary.weekdays} language={language}/>
                <BandsChart bands={report.bands} language={language}/>
                {summary.grades.length > 1 ? <RankBars measure="absenceRate" language={language} compact title={t('الصفوف', 'Grades')} note={t('نسبة الغياب في كل صف.', 'Absence rate in each grade.')} rows={rankBy(summary.grades, 'absenceRate').map((row) => ({key: row.grade, label: row.grade, counts: row}))}/> : null}
                <div className="arp-wide">
                  <div className="arp-rank-head no-print"><label className="arp-field"><span>{t('رتّب الفصول بحسب', 'Rank classes by')}</span><select value={rankMeasure} onChange={(event) => setRankMeasure(event.target.value as typeof rankMeasure)}>
                    <option value="absenceRate">{t('نسبة الغياب (الأعلى أولاً)', 'Absence rate (highest first)')}</option><option value="lateRate">{t('نسبة التأخر (الأعلى أولاً)', 'Late rate (highest first)')}</option><option value="attendanceRate">{t('نسبة الحضور (الأقل أولاً)', 'Attendance rate (lowest first)')}</option></select></label></div>
                  <RankBars measure={rankMeasure} language={language} title={t('الفصول', 'Classes')} note={t('كل فصل بنسبة من رُصد فيه.', 'Each class as a share of those recorded in it.')} tourId="report-classes"
                    rows={rankBy(summary.classes, rankMeasure).map((row) => ({key: classKey(row.grade, row.classroom), label: `${row.grade} / ${row.classroom}`, counts: row, students: row.students}))}/>
                </div>
              </div>
            </>}
      </>)}
    </TabPanel>

    <TabPanel menu idPrefix="arp" id="compare" active={effectiveTab === 'compare'}>
      {body(<>
        <div className="arp-compare-kind no-print"><ChoiceMenu label={t('نوع المقارنة', 'Kind of comparison')} value={compareKind} choices={[{id: 'classes', label: t('فصل مقابل فصل', 'Class against class')}, {id: 'periods', label: t('فترة مقابل فترة', 'Period against period')}, ...(mode === 'detail' ? [{id: 'student', label: t('الطالب مقابل نفسه', 'A student against himself')}] : [])]} onChange={(id) => setCompareKind(id as typeof compareKind)}/></div>

        {compareKind === 'classes' ? (!summary || noRecords ? <Empty icon={<ChartColumn size={20}/>}>{t('لا توجد بيانات في هذه الفترة لمقارنتها.', 'There is nothing in this period to compare.')}</Empty> : <>
          <Card title={t('اختر من فصلين إلى أربعة فصول', 'Choose two to four classes')} description={t('الفصول التي لها رصد في الفترة والاختيار الحاليين.', 'The classes recorded in the current period and selection.')}>
            <ChoiceMenu label={t('الفصول المقارَنة', 'Classes to compare')} value="" choices={summary.classes.map((row) => { const key = classKey(row.grade, row.classroom); return {id: key, label: `${row.grade} / ${row.classroom}`, disabled: comparedClasses.length >= MAX_COMPARED_CLASSES && !comparedClasses.includes(key)}; })} onChange={() => undefined}
              multi={{selected: comparedClasses, onToggle: (key) => toggle(comparedClasses, key, setComparedClasses, MAX_COMPARED_CLASSES), summary: multiSummary(comparedClasses.map((key) => selClassLabel(key)), t('اختر الفصول', 'Choose classes'), t('فصول', 'classes'), t('، ', ', ')), onClear: () => setComparedClasses([]), clearLabel: t('مسح الاختيار', 'Clear')}}/>
          </Card>
          {comparedClasses.length >= 2 ? (() => {
            const chosen = comparedClasses.map((key) => summary.classes.find((row) => classKey(row.grade, row.classroom) === key)).filter((row): row is NonNullable<typeof row> => !!row);
            const series: Series[] = chosen.map((row, index) => ({name: `${row.grade} / ${row.classroom}`, className: SERIES_CLASSES[index]}));
            const rates = chosen.map((row) => totalsOf(row));
            return <GroupedBars language={language} series={series} title={t('الفصول المختارة', 'The chosen classes')} note={t('نسبة الحضور والغياب والتأخر لكل فصل في الفترة نفسها.', 'Attendance, absence and lateness rates of each class over the same period.')} tourId="report-compare-classes"
              groups={[{label: t('الحضور', 'Attendance'), values: rates.map((rate) => rate.attendanceRate)}, {label: t('الغياب', 'Absence'), values: rates.map((rate) => rate.absenceRate)}, {label: t('التأخر', 'Late'), values: rates.map((rate) => rate.lateRate)}]}/>;
          })() : <Notice tone="blue">{t('اختر فصلين على الأقل لرؤية المقارنة.', 'Choose at least two classes to see the comparison.')}</Notice>}
        </>) : null}

        {compareKind === 'periods' ? <>
          <Card title={t('فترة المقارنة', 'The period to compare with')} description={t(`تُقارَن الفترة الحالية (${periodText}) بهذه الفترة، بالاختيار نفسه من الصفوف والفصول.`, `The current period (${periodText}) against this one, with the same grades and classes.`)}>
            <div className="no-print"><PeriodPicker value={second} onChange={setOtherPick} setup={setup} language={language} label={t('فترة المقارنة', 'Comparison period')}/></div>
          </Card>
          {other.error ? <Notice tone="red" role="alert">{other.error}</Notice> : null}
          {!otherPeriod ? <Notice tone="amber">{t('فترة المقارنة لم تبدأ بعد أو تواريخها غير صحيحة.', 'The comparison period has not begun, or its dates are not right.')}</Notice>
            : !report || !other.data || !summary ? <p className="arp-loading" role="status"><RefreshCw size={14} className="kx-spin"/> {t('جارٍ التحميل…', 'Loading…')}</p> : (() => {
              const before = summarizeReport(other.data), delta = compareTotals(before.totals, summary.totals);
              const names: Series[] = [{name: en ? `Before: ${otherPeriod.label.en}` : `السابقة: ${otherPeriod.label.ar}`, className: 'arp-fill-s1'}, {name: en ? `Now: ${period?.label.en ?? ''}` : `الحالية: ${period?.label.ar ?? ''}`, className: 'arp-fill-s2'}];
              const byClass = compareClasses(other.data.classes, report.classes);
              return <>
                <Card title={t('كيف تغيّر الغياب؟', 'How did absence change?')} actions={<DeltaChip delta={delta} language={language}/>}>
                  <p className="arp-delta-text">{delta.direction === 'unknown' ? t('لا توجد بيانات كافية في إحدى الفترتين.', 'One of the two periods has no records.')
                    : t(`نسبة الغياب من ${ltr(`${delta.before.absenceRate}%`)} إلى ${ltr(`${delta.after.absenceRate}%`)}، وأيام الغياب من ${delta.before.absent} إلى ${delta.after.absent}.`, `Absence went from ${delta.before.absenceRate}% to ${delta.after.absenceRate}%, and days of absence from ${delta.before.absent} to ${delta.after.absent}.`)}</p>
                </Card>
                <GroupedBars language={language} series={names} title={t('الفترتان معاً', 'The two periods together')} tourId="report-compare-periods"
                  groups={[{label: t('الحضور', 'Attendance'), values: [delta.before.attendanceRate, delta.after.attendanceRate]}, {label: t('الغياب', 'Absence'), values: [delta.before.absenceRate, delta.after.absenceRate]}, {label: t('التأخر', 'Late'), values: [delta.before.lateRate, delta.after.lateRate]}]}/>
                {byClass.length ? <Card title={t('الفصول: من تحسّن ومن تراجع', 'Classes: who improved and who slipped')} description={t('الفصول التي رُصدت في الفترتين، الأسوأ أولاً.', 'Classes recorded in both periods, worst first.')}>
                  <div className="arp-table-wrap"><table className="arp-table"><thead><tr><th scope="col">{t('الفصل', 'Class')}</th><th scope="col">{t('الغياب قبل %', 'Absence before %')}</th><th scope="col">{t('الغياب الآن %', 'Absence now %')}</th><th scope="col">{t('التغير', 'Change')}</th></tr></thead>
                    <tbody>{byClass.map((row) => <tr key={classKey(row.grade, row.classroom)}><th scope="row">{row.grade} / {row.classroom}</th><td>{row.delta.before.absenceRate ?? '—'}</td><td>{row.delta.after.absenceRate ?? '—'}</td><td><DeltaChip delta={row.delta} language={language}/></td></tr>)}</tbody></table></div>
                </Card> : null}
              </>;
            })()}
        </> : null}

        {compareKind === 'student' && mode === 'detail' ? <>
          <Card title={t('اختر الطالب', 'Choose the student')}>
            <div className="no-print"><StudentFinder language={language} people={selfStudent ? [selfStudent] : []} onChange={(next) => setSelfStudent(next[next.length - 1] ?? null)} limit={1} label={t('ابحث بالاسم', 'Search by name')} single/></div>
            <p className="arp-hint">{t(`تُقارَن فترته الحالية (${periodText}) بفترة المقارنة أدناه.`, `His current period (${periodText}) against the comparison period below.`)}</p>
            <div className="no-print"><PeriodPicker value={second} onChange={setOtherPick} setup={setup} language={language} label={t('فترة المقارنة', 'Comparison period')}/></div>
          </Card>
          {!selfStudent ? <Notice tone="blue">{t('اختر طالباً لرؤية مقارنته بنفسه.', 'Choose a student to see him against himself.')}</Notice>
            : !otherPeriod ? <Notice tone="amber">{t('فترة المقارنة لم تبدأ بعد أو تواريخها غير صحيحة.', 'The comparison period has not begun, or its dates are not right.')}</Notice>
              : !selfA.data || !selfB.data ? (selfA.error || selfB.error ? <Notice tone="red" role="alert">{selfA.error || selfB.error}</Notice> : <p className="arp-loading" role="status"><RefreshCw size={14} className="kx-spin"/> {t('جارٍ التحميل…', 'Loading…')}</p>)
                : (() => {
                  const then = summarizeReport(selfB.data).totals, now = summarizeReport(selfA.data).totals, delta = compareTotals(then, now);
                  const names: Series[] = [{name: en ? `Before: ${otherPeriod.label.en}` : `السابقة: ${otherPeriod.label.ar}`, className: 'arp-fill-s1'}, {name: en ? `Now: ${period?.label.en ?? ''}` : `الحالية: ${period?.label.ar ?? ''}`, className: 'arp-fill-s2'}];
                  return <>
                    <Card title={selfStudent.name} description={`${selfStudent.grade} / ${selfStudent.classroom}`} actions={<DeltaChip delta={delta} language={language}/>}>
                      <p className="arp-delta-text">{delta.direction === 'unknown' ? t('لا يوجد رصد لهذا الطالب في إحدى الفترتين.', 'This student has no records in one of the two periods.')
                        : t(`أيام الغياب: ${delta.before.absent} ثم ${delta.after.absent}. أيام التأخر: ${delta.before.late} ثم ${delta.after.late}.`, `Days absent: ${delta.before.absent}, then ${delta.after.absent}. Days late: ${delta.before.late}, then ${delta.after.late}.`)}</p>
                    </Card>
                    <GroupedBars language={language} series={names} title={t('الطالب في الفترتين', 'The student in both periods')} tourId="report-compare-self"
                      groups={[{label: t('الحضور', 'Attendance'), values: [delta.before.attendanceRate, delta.after.attendanceRate]}, {label: t('الغياب', 'Absence'), values: [delta.before.absenceRate, delta.after.absenceRate]}, {label: t('التأخر', 'Late'), values: [delta.before.lateRate, delta.after.lateRate]}]}/>
                  </>;
                })()}
        </> : null}
      </>)}
    </TabPanel>

    <TabPanel menu idPrefix="arp" id="students" active={effectiveTab === 'students'}>
      {body(!report?.students ? <Empty icon={<Users size={20}/>}>{t('لا توجد بيانات.', 'No data.')}</Empty> : (() => {
        const needle = studentFilter.trim();
        const list: StudentRow[] = sortStudentRows(report.students.filter((row) => !needle || row.name.includes(needle)), 'absent');
        const visible = showAll ? list : list.slice(0, 60);
        return <Card title={t('الطلاب بحسب أيام الغياب', 'Students by days of absence')} description={t(`${list.length} طالباً. الأكثر غياباً أولاً.`, `${list.length} student(s), most absent first.`)}>
          <label className="arp-field no-print"><span>{t('بحث بالاسم', 'Search by name')}</span><span className="arp-search"><Search size={15}/><input value={studentFilter} onChange={(event) => setStudentFilter(event.target.value)} maxLength={REPORT_LIMITS.search}/></span></label>
          <div className="arp-table-wrap"><table className="arp-table"><thead><tr><th scope="col">{t('الطالب', 'Student')}</th><th scope="col">{t('الفصل', 'Class')}</th><th scope="col">{t('حاضر', 'Present')}</th><th scope="col">{t('متأخر', 'Late')}</th><th scope="col">{t('غائب', 'Absent')}</th><th scope="col">{t('نسبة الغياب', 'Absence %')}</th><th scope="col" className="no-print"><span className="kx-sr">{t('مقارنة', 'Compare')}</span></th></tr></thead>
            <tbody>{visible.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.grade} / {row.classroom}</td><td>{row.present}</td><td>{row.late}</td><td>{row.absent}</td><td>{ltr(`${totalsOf(row).absenceRate ?? '—'}%`)}</td>
              <td className="no-print"><button type="button" className="kx-btn" onClick={() => { setSelfStudent({id: row.id, name: row.name, grade: row.grade, classroom: row.classroom}); setCompareKind('student'); setTabId('compare'); }}>{t('قارنه بنفسه', 'Against himself')}</button></td></tr>)}</tbody></table></div>
          {list.length > visible.length ? <button type="button" className="kx-btn no-print" onClick={() => setShowAll(true)}>{t(`عرض الكل (${list.length})`, `Show all (${list.length})`)}</button> : null}
        </Card>;
      })())}
    </TabPanel>

    <TabPanel menu idPrefix="arp" id="calendar" active={effectiveTab === 'calendar'}>
      <CalendarEditor setup={setup} language={language} readOnly={readOnly}/>
    </TabPanel>
  </div>;
}

/** A search box for students by name, with the chosen ones as removable chips. */
function StudentFinder({language, people, onChange, limit, label, single = false}: {language: Language; people: Picked[]; onChange: (next: Picked[]) => void; limit: number; label: string; single?: boolean}) {
  const en = language === 'en';
  const [text, setText] = useState('');
  const query = text.trim().length >= 2 ? `/api/attendance-report?op=students&q=${encodeURIComponent(text.trim())}` : null;
  const found = useJson<{students: Picked[]}>(query, en ? 'Search failed' : 'تعذر البحث');
  const results = (query && found.data ? found.data.students : []).filter((student) => !people.some((person) => person.id === student.id));
  return <div className="arp-control"><span className="arp-label-text">{label}</span>
    <span className="arp-search"><Search size={15}/><input value={text} onChange={(event) => setText(event.target.value)} maxLength={REPORT_LIMITS.search} placeholder={en ? 'Type two letters or more' : 'اكتب حرفين أو أكثر'} aria-label={label}/></span>
    {results.length ? <ul className="arp-results">{results.map((student) => <li key={student.id}><button type="button" onClick={() => { onChange(single ? [student] : people.length < limit ? [...people, student] : people); setText(''); }}>{student.name} <small>{student.grade} / {student.classroom}</small></button></li>)}</ul> : null}
    {people.length ? <div className="arp-chips">{people.map((person) => <span key={person.id} className="arp-chip is-person">{person.name}<button type="button" aria-label={en ? `Remove ${person.name}` : `إزالة ${person.name}`} onClick={() => onChange(people.filter((item) => item.id !== person.id))}><X size={13}/></button></span>)}</div> : null}
  </div>;
}

/** The school year and its terms, which the term and year reports use. The default is an approximation until the school saves its own. */
function CalendarEditor({setup, language, readOnly}: {setup: Setup; language: Language; readOnly: boolean}) {
  const en = language === 'en';
  const t = (ar: string, e: string) => (en ? e : ar);
  const [draft, setDraft] = useState<Calendar | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const calendar = draft ?? setup.calendar;
  const update = (next: Calendar) => { setDraft(next); setMessage(''); setError(''); };
  async function send(body: Record<string, unknown>) {
    setBusy(true); setError(''); setMessage('');
    try {
      await requestApi('/api/attendance-report', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
      setMessage(t('تم الحفظ. أعد فتح الصفحة لتظهر الفترات الجديدة.', 'Saved. Reopen the page to see the new periods.'));
    } catch (e) { setError(e instanceof Error ? e.message : t('تعذر الحفظ', 'Could not save')); } finally { setBusy(false); }
  }
  const dateField = (value: string, set: (next: string) => void, label: string) => <label className="arp-field"><span>{label}</span><input type="date" value={value} disabled={readOnly || busy} onChange={(event) => set(event.target.value)}/></label>;
  return <Card title={t('التقويم الدراسي', 'The school calendar')} description={t('تستخدمه تقارير «الفصل الدراسي» و«العام الدراسي».', 'Used by the term and school-year reports.')}>
    {!setup.custom ? <Notice tone="amber">{setup.stale ? t('انتهى العام الدراسي المحفوظ، فعُرض التقويم التقريبي لعام جديد. عدّله واحفظه.', 'The saved school year is over, so an approximate calendar for the new year is shown. Change it and save.')
      : t('هذا تقويم تقريبي وليس التقويم الرسمي للوزارة. عدّل التواريخ بحسب تقويم مدرستك ثم احفظ.', 'This is an approximate calendar, not the Ministry’s. Set the dates of your school and save.')}</Notice> : null}
    <div className="arp-calendar">
      <fieldset><legend>{t('العام الدراسي', 'School year')}</legend>{dateField(calendar.year.from, (value) => update({...calendar, year: {...calendar.year, from: value}}), t('من', 'From'))}{dateField(calendar.year.to, (value) => update({...calendar, year: {...calendar.year, to: value}}), t('إلى', 'To'))}</fieldset>
      {calendar.terms.map((term, index) => <fieldset key={index}><legend>{t(`الفصل الدراسي ${index + 1}`, `Term ${index + 1}`)}</legend>
        {dateField(term.from, (value) => update({...calendar, terms: calendar.terms.map((entry, position) => position === index ? {...entry, from: value} : entry)}), t('من', 'From'))}
        {dateField(term.to, (value) => update({...calendar, terms: calendar.terms.map((entry, position) => position === index ? {...entry, to: value} : entry)}), t('إلى', 'To'))}</fieldset>)}
    </div>
    {error ? <Notice tone="red" role="alert">{error}</Notice> : null}
    {message ? <Notice tone="green" role="status">{message}</Notice> : null}
    {!readOnly ? <div className="arp-actions">
      <button type="button" className="kx-btn is-solid" data-tone="teal" disabled={busy || !draft} onClick={() => send({op: 'calendar', calendar})}><Save size={16}/><span className="kx-btn-text">{t('حفظ التقويم', 'Save the calendar')}</span></button>
      <button type="button" className="kx-btn" disabled={busy || !setup.custom} onClick={() => { setDraft(null); void send({op: 'reset-calendar'}); }}>{t('العودة إلى التقويم التقريبي', 'Back to the approximate calendar')}</button>
    </div> : null}
  </Card>;
}
