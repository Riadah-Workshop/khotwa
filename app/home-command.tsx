'use client';
// «مركز اليوم»: the top of the Student Affairs home page. A greeting and how far the day has got, the day's attendance
// at a glance, the classes still waiting, the last school days, and what needs the agent next. Every number comes from
// lib/home-insights.ts (tested); this file only draws it. Colour never carries a meaning alone: every state also has a
// word or an icon, every chart has a table view, and the animations stop for people who ask for less motion.
import {useEffect, useId, useMemo, useState, type CSSProperties} from 'react';
import {AlarmClock, ArrowUpLeft, BellRing, CalendarCheck2, CheckCircle2, Clock, MessagesSquare, Minus, School, Sparkles, TrendingUp, TriangleAlert, Trophy} from 'lucide-react';
import {useLocale} from './locale';
import './home-command.css';
import {
  dayLine, dayView, greeting, minutesOf, pick, riyadhClock, SEVERITY_TEXT,
  type Alert, type CaseLite, type DayTotals, type FollowLite, type Language, type RecordLite, type RoundLite, type Severity, type StudentLite, type Text,
} from '../lib/home-insights';

const SCHOOL_START_FALLBACK = 7 * 60 + 15;
const ltr = (text: string): string => `⁦${text}⁩`;
const t = (ar: string, en: string): Text => ({ar, en});
const WORDS = {
  today: t('اليوم', 'Today'),
  openToday: t('مركز اليوم', 'Today\'s centre'),
  rate: t('نسبة الحضور اليوم', 'Attendance today'),
  absent: t('غائبون اليوم', 'Absent today'),
  late: t('متأخرون اليوم', 'Late today'),
  classes: t('الفصول المحصورة', 'Classes recorded'),
  progress: t('تقدّم اليوم', 'Today\'s progress'),
  alerts: t('التنبيهات الذكية', 'Smart alerts'),
  alertsHint: t('الأهم أولًا. اضغط للانتقال مباشرة إلى العمل.', 'Most important first. Press to go straight to the work.'),
  trend: t('آخر الأيام الدراسية', 'Recent school days'),
  trendHint: t('نسبة الغياب والتأخر من المسجَّل في كل يوم.', 'Absence and lateness as a share of what was recorded each day.'),
  board: t('حالة الفصول اليوم', 'Classes today'),
  boardHint: t('كل فصل وهل حُصر غيابه.', 'Each class and whether its attendance is recorded.'),
  recorded: t('تم الحصر', 'Recorded'),
  waiting: t('بانتظار الحصر', 'Waiting'),
  absentWord: t('غياب', 'absent'),
  table: t('عرض كجدول', 'Show as a table'),
  chart: t('عرض كرسم', 'Show as a chart'),
  day: t('اليوم', 'Day'),
  absenceRate: t('الغياب %', 'Absence %'),
  tipAbsence: t('الغياب', 'Absence'),
  tipLate: t('التأخر', 'Late'),
  lateRate: t('التأخر %', 'Late %'),
  recordedCount: t('المسجَّلون', 'Recorded'),
  noDays: t('لم يُحصر غياب بعد. ستظهر هنا أيام الدراسة حين تبدأ.', 'No attendance recorded yet. School days appear here once you start.'),
  noClasses: t('أضف الطلاب وسيظهر هنا كل فصل.', 'Add students and every class appears here.'),
  sinceLast: t('مقارنة بآخر يوم دراسي قبله', 'Compared with the school day before'),
  steady: t('ثابت', 'Steady'),
  of: t('من', 'of'),
  points: t('نقطة', 'points'),
};

function daysText(n: number, language: Language): string {
  if (language === 'en') return `${n} ${n === 1 ? 'day' : 'days'} in a row`;
  if (n === 1) return 'يوم واحد متتالٍ';
  if (n === 2) return 'يومان متتاليان';
  return `${n} ${n <= 10 ? 'أيام' : 'يومًا'} متتالية`;
}

const fmt = (n: number | null): string => (n === null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1));
const pct = (n: number | null): string => (n === null ? '—' : ltr(`${fmt(n)}%`));

function dayLabel(day: string, language: Language): string {
  const date = new Date(`${day}T12:00:00Z`);
  const name = new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', {weekday: 'short', timeZone: 'UTC'}).format(date);
  return `${name} ${date.getUTCDate()}`;
}

const ALERT_ICON: Record<Severity, typeof BellRing> = {urgent: TriangleAlert, attention: BellRing, info: MessagesSquare, good: CheckCircle2};

/** A smooth way to set the top of a scale: the smallest tidy number at or above the value. */
function niceMax(value: number): number {
  const steps = [2, 5, 10, 20, 25, 50, 100];
  return steps.find((s) => s >= value * 1.1) ?? 100;
}

function Ring({percent, label}: {percent: number; label: string}) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  return <figure className="hc-ring" style={{'--hc-circ': circumference.toFixed(1), '--hc-offset': (circumference * (1 - percent / 100)).toFixed(1)} as CSSProperties}>
    <svg viewBox="0 0 120 120" role="img" aria-label={`${label}: ${percent}%`}>
      <circle className="hc-ring-track" cx="60" cy="60" r={radius}/>
      <circle className="hc-ring-value" cx="60" cy="60" r={radius} transform="rotate(-90 60 60)"/>
    </svg>
    <figcaption><b>{ltr(`${percent}%`)}</b><span>{label}</span></figcaption>
  </figure>;
}

/** A line with no axes: the shape of the last days, with the latest point marked. */
function Spark({values, label}: {values: number[]; label: string}) {
  if (values.length < 2) return <span className="hc-spark-empty" aria-hidden="true"/>;
  const max = Math.max(...values, 1);
  const width = 120;
  const height = 36;
  const points = values.map((v, i) => [4 + (i * (width - 8)) / (values.length - 1), height - 6 - (v / max) * (height - 12)] as const);
  const path = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [lx, ly] = points[points.length - 1];
  return <svg className="hc-spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
    <path d={path} pathLength={1}/>
    <circle cx={lx} cy={ly} r="3.5"/>
  </svg>;
}

type TrendProps = {days: readonly DayTotals[]; language: Language};

/** Absence and lateness by school day. One axis (percent of what was recorded), two lines told apart by dash as well as colour. */
function Trend({days, language}: TrendProps) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const width = 560;
  const height = 230;
  const left = 40;
  const right = 30;
  const top = 14;
  const bottom = 34;
  const absence = days.map((d) => d.absenceRate ?? 0);
  const late = days.map((d) => (d.recorded ? Math.round((d.late / d.recorded) * 1000) / 10 : 0));
  const max = niceMax(Math.max(...absence, ...late, 1));
  const x = (i: number) => left + (days.length === 1 ? (width - left - right) / 2 : (i * (width - left - right)) / (days.length - 1));
  const y = (v: number) => top + (1 - v / max) * (height - top - bottom);
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const ticks = [0, max / 2, max];
  const active = hover === null ? null : days[hover];
  const summary = days.map((d) => `${dayLabel(d.date, language)}: ${pick(WORDS.absenceRate, language)} ${fmt(d.absenceRate)}, ${pick(WORDS.lateRate, language)} ${d.recorded ? fmt(Math.round((d.late / d.recorded) * 1000) / 10) : '—'}`).join('. ');
  return <figure className="hc-trend">
    <div className="hc-legend" aria-hidden={asTable}>
      <span><i className="hc-key hc-key-absent"/>{pick(WORDS.absenceRate, language)}</span>
      <span><i className="hc-key hc-key-late"/>{pick(WORDS.lateRate, language)}</span>
      <button type="button" className="hc-switch" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>{pick(asTable ? WORDS.chart : WORDS.table, language)}</button>
    </div>
    {asTable ? <div className="hc-table-wrap"><table className="hc-table">
      <thead><tr><th scope="col">{pick(WORDS.day, language)}</th><th scope="col">{pick(WORDS.absenceRate, language)}</th><th scope="col">{pick(WORDS.lateRate, language)}</th><th scope="col">{pick(WORDS.recordedCount, language)}</th></tr></thead>
      <tbody>{days.map((d, i) => <tr key={d.date}><th scope="row">{dayLabel(d.date, language)}</th><td>{pct(d.absenceRate)}</td><td>{d.recorded ? pct(late[i]) : '—'}</td><td>{d.recorded}</td></tr>)}</tbody>
    </table></div> : <div className="hc-plot" dir="ltr">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>{`${pick(WORDS.trend, language)}. ${summary}`}</title>
        {ticks.map((tick) => <g key={tick}><line className="hc-gridline" x1={left} x2={width - right} y1={y(tick)} y2={y(tick)}/><text className="hc-axis" x={left - 8} y={y(tick) + 4} textAnchor="end">{fmt(tick)}%</text></g>)}
        {days.map((d, i) => <text key={d.date} className="hc-axis" x={x(i)} y={height - 10} textAnchor="middle">{dayLabel(d.date, language)}</text>)}
        {days.length > 1 && <><path className="hc-line hc-line-absent" d={line(absence)} pathLength={1}/><path className="hc-line hc-line-late" d={line(late)} pathLength={1}/></>}
        {days.map((d, i) => <g key={d.date}>
          <circle className="hc-dot hc-dot-absent" cx={x(i)} cy={y(absence[i])} r="5"/>
          <rect className="hc-dot-late" x={x(i) - 4.5} y={y(late[i]) - 4.5} width="9" height="9" rx="2"/>
        </g>)}
        {days.map((d, i) => <rect key={d.date} className="hc-hit" x={x(i) - 22} y={top} width="44" height={height - top - bottom} tabIndex={0} role="img"
          aria-label={`${dayLabel(d.date, language)}: ${pick(WORDS.absenceRate, language)} ${fmt(d.absenceRate)}, ${pick(WORDS.lateRate, language)} ${fmt(late[i])}`}
          onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}/>)}
      </svg>
      {active && hover !== null && <div className="hc-tip" role="status" style={{insetInlineStart: `${(x(hover) / width) * 100}%`}}>
        <b>{dayLabel(active.date, language)}</b>
        <span><i className="hc-key hc-key-absent"/>{pick(WORDS.tipAbsence, language)} {pct(active.absenceRate)}</span>
        <span><i className="hc-key hc-key-late"/>{pick(WORDS.tipLate, language)} {active.recorded ? pct(late[hover]) : '—'}</span>
        <small>{pick(WORDS.recordedCount, language)}: {active.recorded}</small>
      </div>}
    </div>}
  </figure>;
}

function AlertItem({alert, language, onGo}: {alert: Alert; language: Language; onGo: (page: string) => void}) {
  const Icon = ALERT_ICON[alert.severity];
  return <li className="hc-alert" data-severity={alert.severity}>
    <span className="hc-alert-icon" aria-hidden="true"><Icon size={20}/></span>
    <div className="hc-alert-body">
      <span className="hc-sev">{pick(SEVERITY_TEXT[alert.severity], language)}</span>
      <b>{pick(alert.title, language)}</b>
      <small>{pick(alert.detail, language)}</small>
    </div>
    <button type="button" className="hc-act" onClick={() => onGo(alert.page)}>{pick(alert.action, language)}<ArrowUpLeft size={16} aria-hidden="true"/></button>
  </li>;
}

export type HomeCommandProps = {
  user: string; schoolStart: string;
  students: readonly StudentLite[]; attendance: readonly RecordLite[]; rounds: readonly RoundLite[]; follows: readonly FollowLite[]; cases: readonly CaseLite[];
  leave: number; messages: number; visitors: number;
  onGo: (page: string) => void;
};

export default function HomeCommand({user, schoolStart, students, attendance, rounds, follows, cases, leave, messages, visitors, onGo}: HomeCommandProps) {
  const {language} = useLocale();
  const lang: Language = language === 'en' ? 'en' : 'ar';
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const clock = riyadhClock(now);
  const start = minutesOf(schoolStart, SCHOOL_START_FALLBACK);
  const view = useMemo(
    () => dayView({students, attendance, rounds, follows, cases, day: clock.day, minutes: clock.minutes, schoolStart: start, leave, messages, visitors}),
    [students, attendance, rounds, follows, cases, clock.day, clock.minutes, start, leave, messages, visitors],
  );
  const {alerts, goals, recorded, enrolled} = view;
  const dateText = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', {timeZone: 'Asia/Riyadh', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}).format(now);
  const hijriText = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-latn' : 'en-u-ca-islamic-umalqura', {timeZone: 'Asia/Riyadh', day: 'numeric', month: 'long', year: 'numeric'}).format(now);
  const move = view.move;
  const moveText = move.direction === 'unknown' ? '' : move.direction === 'steady' ? pick(WORDS.steady, lang) : `${ltr(fmt(Math.abs(move.points ?? 0)))} ${pick(WORDS.points, lang)}`;
  const moveWord = move.direction === 'better' ? (lang === 'ar' ? 'الغياب أقل' : 'Absence is lower') : move.direction === 'worse' ? (lang === 'ar' ? 'الغياب أعلى' : 'Absence is higher') : '';
  const hasToday = view.today.recorded > 0;

  return <section className="hc no-print" aria-label={pick(WORDS.today, lang)}>
    <div className="hc-hero">
      <div className="hc-hero-text">
        <p className="hc-kicker"><CalendarCheck2 size={16} aria-hidden="true"/><span>{dateText}</span><span className="hc-dot-sep" aria-hidden="true"/><span>{hijriText}</span></p>
        <h2>{greeting(clock.minutes, user, lang)}</h2>
        <p className="hc-line">{dayLine({day: clock.day, board: view.board, alerts}, lang)}</p>
        {view.streak >= 1 && <p className="hc-streak"><Trophy size={18} aria-hidden="true"/><span>{lang === 'ar' ? 'سلسلة الحصر الكامل: ' : 'Full-recording streak: '}<b>{daysText(view.streak, lang)}</b></span></p>}
      </div>
      <div className="hc-hero-goals">
        <Ring percent={goals.percent} label={pick(WORDS.progress, lang)}/>
        <ul className="hc-goals" aria-label={pick(WORDS.progress, lang)}>
          {goals.goals.map((g) => <li key={g.id} data-done={g.done}>
            <span className="hc-goal-mark" aria-hidden="true">{g.done ? <CheckCircle2 size={18}/> : <Clock size={18}/>}</span>
            <span className="hc-goal-text"><b>{pick(g.label, lang)}</b><small>{pick(g.progress, lang)}</small></span>
          </li>)}
        </ul>
      </div>
    </div>

    <div className="hc-kpis">
      <button type="button" className="hc-kpi" onClick={() => onGo('attendance')}>
        <span className="hc-kpi-label"><Sparkles size={16} aria-hidden="true"/>{pick(WORDS.rate, lang)}</span>
        <strong>{hasToday ? pct(view.today.attendanceRate) : '—'}</strong>
        <Spark values={view.days.map((d) => d.attendanceRate ?? 0)} label={`${pick(WORDS.trend, lang)}: ${view.days.map((d) => fmt(d.attendanceRate)).join(' · ')}`}/>
        {move.direction !== 'unknown' && hasToday && <span className="hc-move" data-direction={move.direction}>
          {move.direction === 'steady' ? <Minus size={14} aria-hidden="true"/> : <TrendingUp size={14} aria-hidden="true"/>}
          <span>{move.direction === 'steady' ? moveText : `${moveWord} ${moveText}`}</span>
        </span>}
        <small>{pick(WORDS.sinceLast, lang)}</small>
      </button>
      <button type="button" className="hc-kpi" data-tone="absent" onClick={() => onGo('attendance')}>
        <span className="hc-kpi-label"><AlarmClock size={16} aria-hidden="true"/>{pick(WORDS.absent, lang)}</span>
        <strong>{hasToday ? view.today.absent : '—'}</strong>
        <small>{hasToday ? `${pick(WORDS.of, lang)} ${view.today.recorded} ${lang === 'ar' ? 'مسجَّلًا' : 'recorded'}` : pick(WORDS.waiting, lang)}</small>
      </button>
      <button type="button" className="hc-kpi" data-tone="late" onClick={() => onGo('attendance')}>
        <span className="hc-kpi-label"><Clock size={16} aria-hidden="true"/>{pick(WORDS.late, lang)}</span>
        <strong>{hasToday ? view.today.late : '—'}</strong>
        <small>{lang === 'ar' ? `${enrolled} طالبًا في المدرسة` : `${enrolled} students enrolled`}</small>
      </button>
      <button type="button" className="hc-kpi" onClick={() => onGo('attendance')}>
        <span className="hc-kpi-label"><School size={16} aria-hidden="true"/>{pick(WORDS.classes, lang)}</span>
        <strong>{view.board.length ? <>{recorded}<span className="hc-of"> {pick(WORDS.of, lang)} {view.board.length}</span></> : '—'}</strong>
        <span className="hc-bar" role="progressbar" aria-valuemin={0} aria-valuemax={view.board.length} aria-valuenow={recorded} aria-label={pick(WORDS.classes, lang)}><i style={{inlineSize: view.board.length ? `${(recorded / view.board.length) * 100}%` : '0%'}}/></span>
        <small>{view.board.length ? pick(recorded === view.board.length ? WORDS.recorded : WORDS.waiting, lang) : pick(WORDS.noClasses, lang)}</small>
      </button>
    </div>

    <div className="hc-grid">
      <section className="hc-card hc-card-alerts" aria-labelledby="hc-alerts-h">
        <header><h3 id="hc-alerts-h">{pick(WORDS.alerts, lang)}</h3><p>{pick(WORDS.alertsHint, lang)}</p></header>
        <ul className="hc-alert-list">{alerts.map((a) => <AlertItem key={a.id} alert={a} language={lang} onGo={onGo}/>)}</ul>
      </section>
      <section className="hc-card" aria-labelledby="hc-trend-h">
        <header><h3 id="hc-trend-h">{pick(WORDS.trend, lang)}</h3><p>{pick(WORDS.trendHint, lang)}</p></header>
        {view.days.length ? <Trend days={view.days} language={lang}/> : <p className="hc-empty">{pick(WORDS.noDays, lang)}</p>}
      </section>
      <section className="hc-card hc-card-wide" aria-labelledby="hc-board-h">
        <header><h3 id="hc-board-h">{pick(WORDS.board, lang)}</h3><p>{pick(WORDS.boardHint, lang)}</p></header>
        {view.board.length ? <ul className="hc-board">{view.board.map((c) => <li key={c.key}>
          <button type="button" className="hc-class" data-recorded={c.recorded} onClick={() => onGo('attendance')}>
            <span className="hc-class-name">{c.grade} / {c.classroom}</span>
            <span className="hc-class-state">{c.recorded ? <CheckCircle2 size={15} aria-hidden="true"/> : <Clock size={15} aria-hidden="true"/>}{c.recorded ? `${pick(WORDS.absentWord, lang)} ${c.absent}` : pick(WORDS.waiting, lang)}</span>
          </button>
        </li>)}</ul> : <p className="hc-empty">{pick(WORDS.noClasses, lang)}</p>}
      </section>
    </div>
  </section>;
}

/**
 * The same day in one slim strip for the landing page: the progress ring, one sentence, the most pressing alerts as buttons,
 * and a way into the full page. It shares every number with the home page through dayView.
 */
export function TodayPulse({user, schoolStart, students, attendance, rounds, follows, cases, leave, messages, visitors, onGo}: HomeCommandProps) {
  const {language} = useLocale();
  const lang: Language = language === 'en' ? 'en' : 'ar';
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const clock = riyadhClock(now);
  const start = minutesOf(schoolStart, SCHOOL_START_FALLBACK);
  const view = useMemo(
    () => dayView({students, attendance, rounds, follows, cases, day: clock.day, minutes: clock.minutes, schoolStart: start, leave, messages, visitors}),
    [students, attendance, rounds, follows, cases, clock.day, clock.minutes, start, leave, messages, visitors],
  );
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const top = view.alerts.filter((a) => a.severity !== 'good').slice(0, 3);
  return <section className="tp no-print" aria-label={pick(WORDS.today, lang)}>
    <figure className="tp-ring" style={{'--hc-circ': circumference.toFixed(1), '--hc-offset': (circumference * (1 - view.goals.percent / 100)).toFixed(1)} as CSSProperties}>
      <svg viewBox="0 0 52 52" role="img" aria-label={`${pick(WORDS.progress, lang)}: ${view.goals.percent}%`}>
        <circle className="tp-ring-track" cx="26" cy="26" r={radius}/>
        <circle className="tp-ring-value" cx="26" cy="26" r={radius} transform="rotate(-90 26 26)"/>
      </svg>
      <figcaption>{ltr(`${view.goals.percent}%`)}</figcaption>
    </figure>
    <div className="tp-text">
      <b>{greeting(clock.minutes, user, lang)}</b>
      <span>{dayLine({day: clock.day, board: view.board, alerts: view.alerts}, lang)}</span>
    </div>
    {top.length > 0 && <ul className="tp-alerts" aria-label={pick(WORDS.alerts, lang)}>
      {top.map((a) => {
        const Icon = ALERT_ICON[a.severity];
        return <li key={a.id}><button type="button" className="tp-chip" data-severity={a.severity} onClick={() => onGo(a.page)}><Icon size={15} aria-hidden="true"/><span>{pick(a.title, lang)}</span></button></li>;
      })}
    </ul>}
    <button type="button" className="tp-open" onClick={() => onGo('home')}>{pick(WORDS.openToday, lang)}<ArrowUpLeft size={16} aria-hidden="true"/></button>
  </section>;
}
