'use client';
import {CalendarDays, ClipboardList, TrendingUp} from 'lucide-react';
import {Badge, Card, Empty, Stat} from '../ui/kx';
import {TASK_LABELS, changeText, percentOf} from '../../lib/manager-insights';
import type {MonthRow, TaskRow} from '../../lib/manager-insights';
import {monthLabel} from './manager-logic';

type Direction = 'up-is-bad' | 'up-is-good' | 'neutral';

/** «▲ 12%»: green when it moved the good way, red when the bad way, grey when it did not move, there is nothing to compare with, or more or less is neither good nor bad. */
function Change({value, direction, unit, label}: {value: number | null; direction: Direction; unit?: string; label: string}) {
  const tone = value === null || value === 0 || direction === 'neutral' ? 'slate' : (value > 0) === (direction === 'up-is-good') ? 'green' : 'red';
  return <Badge tone={tone}><bdi dir="ltr">{changeText(value, unit)}</bdi><span className="kx-sr"> {label}</span></Badge>;
}

/** Each month against the month before it, newest first: the cases, the attendance rate and the absence rate with how they moved. */
export function MonthlyCompare({months, en}: {months: MonthRow[]; en: boolean}) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const rows = months.slice().reverse();
  const worked = rows.some(row => row.cases > 0 || row.attendance > 0);
  return <Card tone="violet" icon={<TrendingUp size={18}/>} title={t('كل شهر مقابل الشهر السابق', 'Each month against the month before')}
    description={t('نسبة التغير عن الشهر الذي قبله، لا الأرقام التراكمية. الشهر الجاري يُقارن بنفس عدد الأيام من الشهر السابق.', 'The change from the month before, not running totals. The month in progress is held against the same days of the month before.')} tourId="mgr-trend">
    {!worked
      ? <Empty icon={<TrendingUp size={24}/>}>{t('لا توجد حالات أو سجلات حضور في هذه الأشهر.', 'No cases or attendance records in these months.')}</Empty>
      : <div className="mgr-table-wrap"><table className="mgr-table">
        <caption className="kx-sr">{t('مقارنة شهرية', 'Month-by-month comparison')}</caption>
        <thead><tr>
          <th scope="col">{t('الشهر', 'Month')}</th>
          <th scope="col">{t('الحالات', 'Cases')}</th>
          <th scope="col">{t('نسبة الحضور', 'Attendance rate')}</th>
          <th scope="col">{t('نسبة الغياب', 'Absence rate')}</th>
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.month}>
          <th scope="row">{monthLabel(row.month, en)}{row.inProgress && <small>{t(` • ${row.daysIn ?? ''} يومًا حتى الآن`, ` • ${row.daysIn ?? ''} days so far`)}</small>}</th>
          <td><b>{row.cases}</b> <Change value={row.casesChange} direction="up-is-bad" label={t('عن الشهر السابق', 'from the month before')}/></td>
          <td>{row.attendanceRate === null ? '—' : <><b><bdi dir="ltr">{row.attendanceRate}%</bdi></b> <Change value={row.attendancePoints} direction="up-is-good" unit={t(' نقطة', ' pts')} label={t('عن الشهر السابق', 'from the month before')}/></>}</td>
          <td>{row.absenceRate === null ? '—' : <><b><bdi dir="ltr">{row.absenceRate}%</bdi></b> <Change value={row.absencePoints} direction="up-is-bad" unit={t(' نقطة', ' pts')} label={t('عن الشهر السابق', 'from the month before')}/></>}</td>
        </tr>)}</tbody>
      </table></div>}
  </Card>;
}

/** What Student Affairs did in the period, task by task: done out of total, the percentage, and how the volume moved from the period before. */
export function AgentWork({tasks, from, to, previous, en}: {tasks: TaskRow[]; from: string; to: string; previous: {from: string; to: string}; en: boolean}) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const countable = tasks.filter(task => task.done !== null && task.total > 0);
  const totalDone = countable.reduce((sum, task) => sum + (task.done ?? 0), 0);
  const totalAll = countable.reduce((sum, task) => sum + task.total, 0);
  const overall = percentOf(totalDone, totalAll);
  return <>
    <div className="kx-grid cols-2 keep-2 mgr-top">
      <Stat icon={<ClipboardList size={22}/>} tone="teal" label={t('نسبة الإنجاز الإجمالية', 'Overall completion')} value={overall === null ? '—' : <bdi dir="ltr">{overall}%</bdi>} hint={t(`${totalDone} من ${totalAll} بنداً`, `${totalDone} of ${totalAll} items`)}/>
      <Stat icon={<CalendarDays size={22}/>} tone="slate" label={t('المقارنة مع', 'Compared with')} value={<bdi dir="ltr">{previous.from} → {previous.to}</bdi>} hint={t('الفترة السابقة بالطول نفسه', 'The period before, of the same length')}/>
    </div>
    <Card tone="teal" icon={<ClipboardList size={18}/>} title={t('عمل وكيل شؤون الطلاب', 'Student Affairs work')}
      description={t(`من ${from} إلى ${to}. لكل مهمة: المنجز من الإجمالي ونسبته، وتغير العدد عن الفترة السابقة.`, `From ${from} to ${to}. For each task: done out of total with the percentage, and how the volume changed from the period before.`)}>
      {tasks.length === 0
        ? <Empty icon={<ClipboardList size={24}/>}>{t('لا توجد بيانات لمهام الوكيل في هذه الفترة.', 'There is no Student Affairs data for this period.')}</Empty>
        : <ol className="mgr-tasks">{tasks.map(task => {
          const label = TASK_LABELS[task.key];
          return <li key={task.key}>
            <span className="mgr-task-name">{en ? label.en : label.ar}</span>
            <span className="mgr-task-count"><b>{task.done === null ? task.total : `${task.done} / ${task.total}`}</b>{task.done !== null && <small> {en ? label.doneEn : label.doneAr}</small>}</span>
            {task.rate !== null
              ? <><span className="mgr-bar-track" aria-hidden="true"><i style={{inlineSize: `${task.rate}%`}}/></span><span className="mgr-bar-share"><bdi dir="ltr">{task.rate}%</bdi></span></>
              : <><span className="mgr-bar-track is-empty" aria-hidden="true"/><span className="mgr-bar-share">—</span></>}
            <Change value={task.change} direction="neutral" label={t('عن الفترة السابقة', 'from the period before')}/>
          </li>;
        })}</ol>}
    </Card>
  </>;
}
