'use client';
import {FileText,ChartColumn,CalendarDays,Users,DoorOpen,Mail,HeartPulse} from 'lucide-react';
import type {LucideIcon} from 'lucide-react';
import {useLocale} from './locale';
import './reports-picker.css';

/**
 * The report centre's chooser: seven reports in three labelled groups, one press to pick one. Each chip is short; the
 * line under the groups says what the chosen report shows. The health-and-family report opens its own dialog, so it is
 * drawn as an action beside the cases report, not as a choice.
 */
export const REPORT_GROUPS = [
  {id: 'cases', label: 'الحالات', reports: [
    ['cases', 'الحالات', 'الحالات والإجراءات والمتابعة', FileText],
  ]},
  {id: 'attendance', label: 'الحضور والغياب', reports: [
    ['attendance', 'الحضور', 'الحاضرون والمتأخرون والإحصائيات', ChartColumn],
    ['absence', 'الغياب', 'الغائبون وإشعارات أولياء الأمور', CalendarDays],
    ['absence-students', 'كشف الغياب', 'كل طالب لديه غياب يوم واحد فأكثر', Users],
    ['leave-report', 'الاستئذان', 'كل استئذانات الطلاب منذ بداية البرنامج', DoorOpen],
  ]},
  {id: 'contact', label: 'التواصل والزوار', reports: [
    ['visitors', 'زوار المدرسة', 'يومي • أسبوعي • شهري', Users],
    ['messages', 'رسائل الأولياء', 'الموضوعات والشكر والمعالجة', Mail],
  ]},
] as const;
export type ReportKey = (typeof REPORT_GROUPS)[number]['reports'][number][0];
type ReportGroup = {id: string; label: string; reports: readonly (readonly [key: string, title: string, note: string, icon: LucideIcon])[]};

export default function ReportsPicker({value, onChange, onCare}: {value: string; onChange: (key: ReportKey) => void; onCare?: () => void}) {
  const {ui} = useLocale();
  const groups: readonly ReportGroup[] = REPORT_GROUPS;
  const current = groups.flatMap((group) => group.reports).find((report) => report[0] === value);
  return <section className="panel no-print reports-picker" data-reports-picker aria-label={ui('مركز التقارير')}>
    <div className="reports-picker-head">
      <h2>{ui('مركز التقارير')}</h2>
      <p className="small muted">{ui('اختر التقرير ثم الفترة، وبعدها اعرضه أو اطبعه.')}</p>
    </div>
    {groups.map((group) => <div className="reports-picker-group" key={group.id} role="group" aria-label={ui(group.label)}>
      <span className="reports-picker-label">{ui(group.label)}</span>
      <div className="reports-picker-chips">
        {group.reports.map(([key, title, , Icon]) => <button type="button" key={key} className="reports-picker-chip" data-report={key} aria-pressed={value === key} onClick={() => onChange(key as ReportKey)}>
          <Icon size={17} aria-hidden="true" />{ui(title)}
        </button>)}
        {group.id === 'cases' && onCare && <button type="button" className="reports-picker-chip is-action" data-report="care" aria-haspopup="dialog" onClick={onCare}>
          <HeartPulse size={17} aria-hidden="true" />{ui('الصحية والأسرية')}
        </button>}
      </div>
    </div>)}
    {current && <p className="reports-picker-note" role="status">{ui(current[2])}</p>}
  </section>;
}
