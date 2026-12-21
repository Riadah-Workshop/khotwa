'use client';
// The student report as a page: the layout of the Madrasati student report, drawn from a `StudentReportCard` (lib/student-report-card.ts, docs/STUDENT-REPORT.md).
// One component for the screen and for the paper: on the screen it is a column of cards, printed it is an A4 sheet (student-report-sheet.css).
// It takes the language as a prop (the parent portal and the school pages keep theirs in different places) and never reads a context.
import type {ReactNode} from 'react';
import './student-report-sheet.css';
import {formatClock} from '../lib/student-report-card';
import type {AttendanceStatus, DayText, StudentReportCard, SummaryLevel, Text, Tone} from '../lib/student-report-card';

export type SheetLanguage = 'ar' | 'en';

const WORDS = {
  title: {ar: 'تقرير الطالب', en: 'Student report'},
  student: {ar: 'اسم الطالب', en: 'Student'},
  place: {ar: 'الصف / الفصل', en: 'Grade / class'},
  period: {ar: 'الفترة', en: 'Period'},
  issued: {ar: 'تاريخ الإصدار', en: 'Issued'},
  general: {ar: 'الإحصاءات العامة', en: 'General statistics'},
  records: {ar: 'عدد السجلات', en: 'Records'},
  positive: {ar: 'سلوك إيجابي', en: 'Positive behaviour'},
  violations: {ar: 'مخالفات سلوكية', en: 'Behaviour violations'},
  lateness: {ar: 'حالات تأخر', en: 'Lateness cases'},
  recordDays: {ar: 'أيام فيها سجلات', en: 'Days with records'},
  leaveDays: {ar: 'أيام الاستئذان', en: 'Leave days'},
  summary: {ar: 'ملخص الأداء', en: 'Performance summary'},
  indicator: {ar: 'المؤشر', en: 'Indicator'},
  value: {ar: 'القيمة', en: 'Value'},
  lastRecord: {ar: 'آخر سجل', en: 'Last record'},
  mostFrequent: {ar: 'أكثر سجل تكرارًا', en: 'Most repeated record'},
  charts: {ar: 'التحليل البياني', en: 'Charts'},
  indicators: {ar: 'مؤشرات الطالب', en: 'Student indicators'},
  positiveShare: {ar: 'السلوك الإيجابي', en: 'Positive behaviour'},
  negativeShare: {ar: 'المخالفات السلوكية', en: 'Violations'},
  attendance: {ar: 'الحضور', en: 'Attendance'},
  shareNote: {ar: 'نسبتا السلوك الإيجابي والمخالفات من سجلات السلوك فقط؛ والحضور من الأيام المسجلة.', en: 'The behaviour shares come from the behaviour records only; attendance from the recorded school days.'},
  compare: {ar: 'مقارنة بـ', en: 'Compared with'},
  points: {ar: 'نقطة', en: 'points'},
  log: {ar: 'سجل السلوك', en: 'Behaviour log'},
  record: {ar: 'السجل', en: 'Record'},
  dates: {ar: 'تواريخ الرصد', en: 'Dates'},
  times: {ar: 'مرة', en: 'time(s)'},
  noLog: {ar: 'لا توجد سجلات سلوكية في هذه الفترة.', en: 'No behaviour records in this period.'},
  notes: {ar: 'ملاحظات المدرسة', en: "The school's notes"},
  date: {ar: 'التاريخ', en: 'Date'},
  time: {ar: 'الوقت', en: 'Time'},
  kind: {ar: 'النوع', en: 'Type'},
  note: {ar: 'الملاحظة', en: 'Note'},
  noNotes: {ar: 'لا توجد ملاحظات في هذه الفترة.', en: 'No notes in this period.'},
  parentNotice: {ar: 'لا تُعرض هنا التفاصيل التي يكتبها الموظفون بأيديهم؛ للاستفسار تواصل مع وكيل شؤون الطلاب.', en: 'What staff wrote by hand is not shown here; ask the Student Affairs agent if you want to know more.'},
  attendanceTitle: {ar: 'الحضور والغياب', en: 'Attendance and absence'},
  status: {ar: 'الحالة', en: 'Status'},
  days: {ar: 'عدد الأيام', en: 'Days'},
  detail: {ar: 'تفصيل الحالات', en: 'Day by day'},
  noDetail: {ar: 'لا توجد أيام غياب أو تأخر أو استئذان في هذه الفترة.', en: 'No absent, late or leave days in this period.'},
  recorded: {ar: 'الأيام المسجلة', en: 'Recorded days'},
  deputy: {ar: 'وكيل شؤون الطلاب', en: 'Student Affairs agent'},
  principal: {ar: 'مدير المدرسة', en: 'School principal'},
  more: {ar: 'والبقية في السجل', en: 'and more on file'},
  hijri: {ar: 'هـ', en: 'AH'},
} satisfies Record<string, Text>;
type Word = keyof typeof WORDS;

const STATUS: Record<AttendanceStatus, {label: Text; tone: Tone}> = {
  present: {label: {ar: 'حاضر', en: 'Present'}, tone: 'good'},
  late: {label: {ar: 'متأخر', en: 'Late'}, tone: 'warn'},
  absent: {label: {ar: 'غائب', en: 'Absent'}, tone: 'bad'},
  excused: {label: {ar: 'غائب بعذر مقدّم', en: 'Absent, excuse sent'}, tone: 'info'},
  leave: {label: {ar: 'مستأذن', en: 'Left with permission'}, tone: 'info'},
};
const LEVEL_TONE: Record<SummaryLevel, Tone> = {excellent: 'good', good: 'good', watch: 'warn', support: 'bad', none: 'info'};

/** One ring of the charts: a share of 100, in the tone's colour, with the number in the middle. */
function Ring({pct, tone, label, text}: {pct: number | null; tone: Tone | 'blue'; label: string; text: string}) {
  const radius = 34, round = 2 * Math.PI * radius;
  return <figure className="srs-ring" data-tone={tone}>
    <svg viewBox="0 0 90 90" role="img" aria-label={`${label}: ${text}`}>
      <circle className="srs-ring-track" cx="45" cy="45" r={radius}/>
      {pct !== null && pct > 0 && <circle className="srs-ring-value" cx="45" cy="45" r={radius} strokeDasharray={`${(pct / 100) * round} ${round}`} transform="rotate(-90 45 45)"/>}
      <text x="45" y="50" textAnchor="middle" className="srs-ring-text">{text}</text>
    </svg>
    <figcaption>{label}</figcaption>
  </figure>;
}

export default function StudentReportSheet({card, language, header}: {card: StudentReportCard; language: SheetLanguage; header?: ReactNode}) {
  const en = language === 'en';
  const w = (word: Word) => WORDS[word][language];
  const t = (text: Text) => (en ? text.en : text.ar);
  const day = (d: DayText) => d.hijri || d.day;
  const number = (n: number) => String(n);
  const percent = (value: number | null) => (value === null ? '—' : en ? `${value}%` : `${value}٪`);
  const {stats, indicators, attendance: a, summary, previous} = card;
  const tone = LEVEL_TONE[summary.level];
  const clock = (time: string) => formatClock(time, language);
  const rows = a.groups.filter((g) => g.status === 'present' || g.count > 0);

  return <article className="srs" dir={en ? 'ltr' : 'rtl'} lang={language} data-audience={card.audience}>
    {header}
    <header className="srs-head">
      <h2>{w('title')}</h2>
      <p>{card.school}</p>
    </header>

    <section className="srs-info" aria-label={w('title')}>
      <div><span>{w('student')}</span><b>{card.student.name}</b></div>
      <div><span>{w('place')}</span><b>{card.student.grade} / {card.student.classroom}</b></div>
      <div><span>{w('period')}</span><b>{t(card.period.label)}</b><small dir="ltr">{card.period.fromHijri || card.period.from} → {card.period.toHijri || card.period.to} {w('hijri')}</small></div>
      <div><span>{w('issued')}</span><b dir="ltr">{card.issued.hijri || card.issued.day} {clock(card.issued.time)}</b></div>
    </section>

    <div className="srs-pair">
      <section className="srs-box" aria-label={w('general')}>
        <h3 className="srs-title">{w('general')}</h3>
        <dl className="srs-stats">
          {([
            ['records', stats.records, 'info'], ['positive', stats.positive, 'good'], ['violations', stats.negative, 'bad'],
            ['lateness', stats.warnings, 'warn'], ['recordDays', stats.daysWithRecords, 'info'], ['leaveDays', stats.leaves, 'info'],
          ] as [Word, number, Tone][]).map(([word, value, rowTone]) => <div key={word} data-tone={rowTone}><dt>{w(word)}</dt><dd>{number(value)}</dd></div>)}
        </dl>
      </section>

      <section className="srs-box" aria-label={w('summary')}>
        <h3 className="srs-title">{w('summary')}</h3>
        <p className="srs-banner" data-tone={tone} data-level={summary.level}>{t(summary.text)}</p>
        {summary.reasons.length > 0 && <ul className="srs-reasons">{summary.reasons.map((reason) => <li key={reason.ar}>{t(reason)}</li>)}</ul>}
        <table className="srs-table srs-indicators">
          <thead><tr><th>{w('indicator')}</th><th>{w('value')}</th></tr></thead>
          <tbody>
            <tr data-tone="good"><th scope="row">{w('positive')}</th><td>{number(stats.positive)}</td></tr>
            <tr data-tone="info"><th scope="row">{w('lastRecord')}</th><td dir="ltr">{indicators.lastRecord ? day(indicators.lastRecord) : '—'}</td></tr>
            <tr data-tone="warn"><th scope="row">{w('mostFrequent')}</th><td>{indicators.mostFrequent ? `${t(indicators.mostFrequent.label)} (${indicators.mostFrequent.count})` : '—'}</td></tr>
            <tr data-tone="bad"><th scope="row">{w('violations')}</th><td>{number(stats.negative)}</td></tr>
          </tbody>
        </table>
      </section>
    </div>

    <section className="srs-box srs-charts" aria-label={w('charts')}>
      <h3 className="srs-title">{w('charts')}</h3>
      <p className="srs-sub">{w('indicators')}</p>
      <div className="srs-rings">
        <Ring pct={indicators.positivePct} tone="good" label={w('positiveShare')} text={percent(indicators.positivePct)}/>
        <Ring pct={indicators.negativePct} tone="bad" label={w('negativeShare')} text={percent(indicators.negativePct)}/>
        <Ring pct={indicators.attendancePct} tone="blue" label={w('attendance')} text={percent(indicators.attendancePct)}/>
      </div>
      <p className="srs-fine">{w('shareNote')}</p>
      {previous && (previous.attendancePct !== null || previous.negative > 0 || previous.positive > 0) && <p className="srs-compare">
        {w('compare')} {t(previous.label)}:{' '}
        {previous.attendancePct !== null && indicators.attendancePct !== null && <span>{w('attendance')} {percent(previous.attendancePct)} ← {percent(indicators.attendancePct)}{previous.attendanceChange ? ` (${previous.attendanceChange > 0 ? '+' : ''}${previous.attendanceChange} ${w('points')})` : ''}{' • '}</span>}
        <span>{w('violations')} {number(previous.negative)} ← {number(stats.negative)}</span>
      </p>}
    </section>

    <section className="srs-block">
      <h3 className="srs-bar">{w('log')} ({number(stats.records)})</h3>
      {card.log.length ? <div className="srs-wrap"><table className="srs-table">
        <thead><tr><th>{w('record')}</th><th>{w('dates')}</th></tr></thead>
        <tbody>{card.log.map((row) => <tr key={row.key}>
          <td data-tone={row.tone}><b className="srs-record" data-tone={row.tone}>{t(row.label)}</b><small>{number(row.count)} {w('times')}</small></td>
          <td><div className="srs-chips">{row.days.map((d, i) => <span key={`${d.day}-${i}`} className="srs-chip" data-tone={row.tone} title={d.day} dir="ltr">{day(d)}</span>)}{row.count > row.days.length && <small>{w('more')}</small>}</div></td>
        </tr>)}</tbody>
      </table></div> : <p className="srs-empty">{w('noLog')}</p>}
    </section>

    <section className="srs-block">
      <h3 className="srs-bar">{w('notes')} ({number(card.notes.length)})</h3>
      {card.notes.length ? <div className="srs-wrap"><table className="srs-table">
        <thead><tr><th>{w('date')}</th><th>{w('time')}</th><th>{w('kind')}</th><th>{w('note')}</th></tr></thead>
        <tbody>{card.notes.map((row, i) => <tr key={`${row.day}-${row.time}-${i}`}>
          <td dir="ltr">{day(row)}<small>{row.day}</small></td>
          <td dir="ltr">{row.time ? clock(row.time) : '—'}</td>
          <td><b className="srs-record" data-tone={row.tone}>{t(row.label)}</b></td>
          <td>{row.text ? t(row.text) : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="srs-empty">{w('noNotes')}</p>}
      {card.audience === 'parent' && <p className="srs-fine">{w('parentNotice')}</p>}
    </section>

    <section className="srs-block">
      <h3 className="srs-bar">{w('attendanceTitle')} ({number(a.recorded)} {w('recorded')})</h3>
      <div className="srs-wrap"><table className="srs-table">
        <thead><tr><th>{w('status')}</th><th>{w('days')}</th><th>{w('dates')}</th></tr></thead>
        <tbody>{rows.map((g) => <tr key={g.status}>
          <td><b className="srs-record" data-tone={STATUS[g.status].tone}>{t(STATUS[g.status].label)}</b></td>
          <td>{number(g.count)}</td>
          <td>{g.days.length ? <div className="srs-chips">{g.days.map((d) => <span key={d.day} className="srs-chip" data-tone={STATUS[g.status].tone} title={d.day} dir="ltr">{day(d)}</span>)}{g.count > g.days.length && <small>{w('more')}</small>}</div> : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </section>

    <section className="srs-block">
      <h3 className="srs-bar">{w('detail')} ({number(a.detail.length)})</h3>
      {a.detail.length ? <div className="srs-wrap"><table className="srs-table">
        <thead><tr><th>{w('date')}</th><th>{w('status')}</th><th>{w('note')}</th></tr></thead>
        <tbody>{a.detail.map((row) => <tr key={`${row.day}-${row.status}`}>
          <td dir="ltr">{day(row)}<small>{row.day}</small></td>
          <td><b className="srs-record" data-tone={STATUS[row.status].tone}>{t(STATUS[row.status].label)}</b></td>
          <td>{row.note ? t(row.note) : '—'}</td>
        </tr>)}</tbody>
      </table></div> : <p className="srs-empty">{w('noDetail')}</p>}
    </section>

    <footer className="srs-sign">
      <div><b>{w('deputy')}</b><span>{card.signatures.deputy || '________________'}</span></div>
      <div><b>{w('principal')}</b><span>{card.signatures.principal || '________________'}</span></div>
    </footer>
  </article>;
}
