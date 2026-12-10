'use client';
// The charts of the attendance and absence report (app/attendance-report-panel.tsx). Plain SVG, no library. Every chart:
//   - keeps one meaning per colour (present green, late blue, absent rose; the comparison series have their own four) and says it in a legend,
//   - has a tooltip on hover and on keyboard focus, whose numbers are also in the table view,
//   - has a table view («عرض كجدول»), for screen readers, for the colour-blind and for people who prefer numbers,
//   - prints with hatching instead of colour (see attendance-report.css).
import {useId, useState} from 'react';
import type {ReactNode} from 'react';
import type {Band, Bucket, Counts, Totals, WeekdayRow} from '../lib/attendance-stats';
import {ltr, totalsOf} from '../lib/attendance-stats';
import {scaleY} from '../lib/chart-scale';

type Language = 'ar' | 'en';
export type Series = {name: string; className: string};
export type TableData = {head: string[]; rows: Array<Array<string | number>>};

const pct = (value: number | null) => (value === null ? '—' : ltr(`${value}%`));
/** The top of an axis: the next round number (1, 2, 2.5, 5 or 10 of some power of ten) at or above the largest value. */
const nice = (value: number) => {
  if (!(value > 0)) return 5;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((limit) => limit >= value) ?? 10 * power;
};

/** The hatch patterns the charts use when printed or in forced-colours mode. One copy per page. */
export function ChartDefs() {
  const hatch = (id: string, color: string, angle: number) => (
    <pattern key={id} id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform={`rotate(${angle})`}><rect width="7" height="7" fill="#fff"/><rect width="3" height="7" fill={color}/></pattern>
  );
  return <svg width="0" height="0" aria-hidden="true" focusable="false" style={{position: 'absolute'}}><defs>
    {hatch('arp-hatch-present', '#25a789', 90)}{hatch('arp-hatch-late', '#5c78bd', 45)}{hatch('arp-hatch-absent', '#dc7786', 135)}
    {hatch('arp-hatch-s1', '#257de0', 45)}{hatch('arp-hatch-s2', '#f47230', 135)}{hatch('arp-hatch-s3', '#00b894', 0)}{hatch('arp-hatch-s4', '#f2a600', 90)}
  </defs></svg>;
}

/** A figure with a title, an optional legend, the chart and a switch to the same numbers as a table. */
export function ChartFrame({title, note, legend, table, language, children, tourId}: {title: string; note?: string; legend?: Series[]; table: TableData; language: Language; children: ReactNode; tourId?: string}) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  return <figure className="arp-figure" aria-labelledby={`${id}-t`} data-tour={tourId}>
    <figcaption className="arp-figure-head">
      <div><h3 id={`${id}-t`}>{title}</h3>{note ? <p className="arp-note">{note}</p> : null}</div>
      <button type="button" className="arp-switch no-print" aria-pressed={asTable} onClick={() => setAsTable((value) => !value)}>{asTable ? (language === 'en' ? 'Show the chart' : 'عرض الرسم') : (language === 'en' ? 'Show as a table' : 'عرض كجدول')}</button>
    </figcaption>
    {legend && legend.length > 1 ? <ul className="arp-legend" aria-label={language === 'en' ? 'Legend' : 'دليل الألوان'}>{legend.map((item) => <li key={item.name}><i className={`arp-key ${item.className}`}/>{item.name}</li>)}</ul> : null}
    {asTable
      ? <div className="arp-table-wrap"><table className="arp-table"><thead><tr>{table.head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead><tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => column === 0 ? <th key={column} scope="row">{cell}</th> : <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>
      : children}
  </figure>;
}

type Tip = {x: number; y: number; title: string; lines: Array<{className?: string; text: string}>};
function Tooltip({tip, width, height}: {tip: Tip | null; width: number; height: number}) {
  if (!tip) return null;
  return <div className="arp-tip" role="status" style={{left: `${(tip.x / width) * 100}%`, top: `${(tip.y / height) * 100}%`}}>
    <strong>{tip.title}</strong>
    {tip.lines.map((line) => <span key={line.text}>{line.className ? <i className={`arp-key ${line.className}`}/> : null}{line.text}</span>)}
  </div>;
}

// ---- The trend: absence and lateness rates over the period ---------------------------------------------------------------------------

export function TrendChart({buckets, language}: {buckets: Bucket[]; language: Language}) {
  const en = language === 'en';
  const [tip, setTip] = useState<Tip | null>(null);
  const W = 480, H = 250, L = 42, R = 16, T = 18, B = 40;
  const rates = buckets.map((bucket) => totalsOf(bucket));
  const top = nice(Math.max(0, ...rates.flatMap((rate) => [rate.absenceRate ?? 0, rate.lateRate ?? 0])));
  const x = (index: number) => (buckets.length === 1 ? (L + W - R) / 2 : L + (index * (W - L - R)) / (buckets.length - 1));
  const y = (value: number) => scaleY(value, top, H, T, B);
  const path = (pick: (rate: Totals) => number | null) => rates.map((rate, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(pick(rate) ?? 0).toFixed(1)}`).join(' ');
  const every = Math.max(1, Math.ceil(buckets.length / 6));
  const show = (index: number) => {
    const bucket = buckets[index], rate = rates[index];
    setTip({x: x(index), y: Math.min(y(rate.absenceRate ?? 0), y(rate.lateRate ?? 0)), title: en ? bucket.label.en : bucket.label.ar, lines: [
      {className: 'arp-fill-absent', text: `${en ? 'Absent' : 'غائب'}: ${bucket.absent} (${pct(rate.absenceRate)})`},
      {className: 'arp-fill-late', text: `${en ? 'Late' : 'متأخر'}: ${bucket.late} (${pct(rate.lateRate)})`},
      {className: 'arp-fill-present', text: `${en ? 'Present' : 'حاضر'}: ${bucket.present}`},
    ]});
  };
  const table: TableData = {
    head: [en ? 'Period' : 'الفترة', en ? 'Present' : 'حاضر', en ? 'Late' : 'متأخر', en ? 'Absent' : 'غائب', en ? 'Absence %' : 'نسبة الغياب %', en ? 'Late %' : 'نسبة التأخر %'],
    rows: buckets.map((bucket, index) => [en ? bucket.label.en : bucket.label.ar, bucket.present, bucket.late, bucket.absent, pct(rates[index].absenceRate), pct(rates[index].lateRate)]),
  };
  const last = rates.length - 1;
  return <ChartFrame title={en ? 'Absence and lateness over time' : 'الغياب والتأخر عبر الفترة'} note={en ? 'Each point is a share of the students recorded in that day, week or month.' : 'كل نقطة هي نسبة من الطلاب الذين رُصدوا في ذلك اليوم أو الأسبوع أو الشهر.'} language={language} table={table} tourId="report-trend"
    legend={[{name: en ? 'Absence rate' : 'نسبة الغياب', className: 'arp-fill-absent'}, {name: en ? 'Late rate' : 'نسبة التأخر', className: 'arp-fill-late'}]}>
    <div className="arp-plot" onPointerLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={en ? 'Line chart of absence and lateness rates' : 'رسم خطي لنسب الغياب والتأخر'} className="arp-svg">
        {[0, 1, 2, 3, 4].map((step) => <g key={step}><line x1={L} x2={W - R} y1={y((top * step) / 4)} y2={y((top * step) / 4)} className="arp-gridline"/><text x={L - 8} y={y((top * step) / 4) + 4} textAnchor="end" className="arp-axis">{Math.round((top * step) / 4 * 10) / 10}%</text></g>)}
        {buckets.map((bucket, index) => index % every === 0 || index === last ? <text key={bucket.key} x={x(index)} y={H - 14} textAnchor="middle" className="arp-axis">{en ? bucket.label.en : bucket.label.ar}</text> : null)}
        {tip ? <line x1={tip.x} x2={tip.x} y1={T} y2={H - B} className="arp-cross"/> : null}
        <path d={path((rate) => rate.lateRate)} className="arp-line arp-stroke-late" fill="none"/>
        <path d={path((rate) => rate.absenceRate)} className="arp-line arp-stroke-absent" fill="none"/>
        {rates.map((rate, index) => <g key={index}>
          <circle cx={x(index)} cy={y(rate.lateRate ?? 0)} r={4} className="arp-dot arp-fill-late"/>
          <rect x={x(index) - 4} y={y(rate.absenceRate ?? 0) - 4} width={8} height={8} rx={2} className="arp-dot arp-fill-absent"/>
        </g>)}
        {last >= 0 ? <><text x={Math.min(x(last), W - R - 4)} y={y(rates[last].absenceRate ?? 0) - 10} textAnchor="end" className="arp-direct">{pct(rates[last].absenceRate)}</text></> : null}
        {buckets.map((bucket, index) => <rect key={bucket.key} x={x(index) - (W - L - R) / Math.max(buckets.length, 1) / 2} y={T} width={(W - L - R) / Math.max(buckets.length, 1)} height={H - T - B} className="arp-hit" tabIndex={0} role="img" aria-label={`${en ? bucket.label.en : bucket.label.ar}: ${en ? 'absent' : 'غائب'} ${bucket.absent}, ${en ? 'late' : 'متأخر'} ${bucket.late}, ${en ? 'present' : 'حاضر'} ${bucket.present}`} onPointerEnter={() => show(index)} onFocus={() => show(index)} onBlur={() => setTip(null)}/>)}
      </svg>
      <Tooltip tip={tip} width={W} height={H}/>
    </div>
  </ChartFrame>;
}

// ---- One bar: how the recorded student-days split into present, late and absent ----------------------------------------------------------

export function StatusBar({totals, language}: {totals: Totals; language: Language}) {
  const en = language === 'en';
  const parts = [
    {key: 'present', className: 'arp-fill-present', name: en ? 'Present on time' : 'حاضر دون تأخر', value: totals.present},
    {key: 'late', className: 'arp-fill-late', name: en ? 'Late' : 'حضر متأخراً', value: totals.late},
    {key: 'absent', className: 'arp-fill-absent', name: en ? 'Absent' : 'غائب', value: totals.absent},
  ];
  const W = 640, H = 40, GAP = 2, inner = W - GAP * 2;
  let cursor = 0;
  const shown = parts.filter((part) => part.value > 0);
  const share = (value: number) => (totals.recorded ? Math.round((1000 * value) / totals.recorded) / 10 : null);
  const table: TableData = {head: [en ? 'Status' : 'الحالة', en ? 'Student-days' : 'أيام الطلاب', en ? 'Share' : 'النسبة'], rows: parts.map((part) => [part.name, part.value, pct(share(part.value))])};
  return <ChartFrame title={en ? 'How the recorded days split' : 'توزيع الحضور والتأخر والغياب'} note={en ? 'Every recorded student-day, by status.' : 'كل يوم رُصد فيه طالب، بحسب حالته.'} language={language} table={table} tourId="report-split">
    <svg viewBox={`0 0 ${W} ${H}`} className="arp-svg arp-bar-svg" role="group" aria-label={table.rows.map((row) => `${row[0]}: ${row[1]}`).join(', ')}>
      {shown.map((part, index) => {
        const width = Math.max(2, (part.value / totals.recorded) * inner);
        const start = cursor + index * GAP;
        cursor += width;
        return <g key={part.key}><title>{`${part.name}: ${part.value} (${share(part.value)}%)`}</title><rect x={start} y={4} width={width} height={32} rx={index === 0 || index === shown.length - 1 ? 8 : 0} className={part.className}/>
          {width > 60 ? <text x={start + width / 2} y={26} textAnchor="middle" className="arp-inbar">{share(part.value)}%</text> : null}</g>;
      })}
    </svg>
    <ul className="arp-split">{parts.map((part) => <li key={part.key}><i className={`arp-key ${part.className}`}/><span>{part.name}</span><strong>{part.value}</strong><small>{pct(share(part.value))}</small></li>)}</ul>
  </ChartFrame>;
}

// ---- Vertical columns: by weekday, and how many students per absence band ---------------------------------------------------------------

type Column = {key: string; label: string; value: number; lines: string[]; className: string};
function Columns({columns, unit, title, note, language, tableHead, tourId, max}: {columns: Column[]; unit: string; title: string; note?: string; language: Language; tableHead: string[]; tourId?: string; max?: number}) {
  const [tip, setTip] = useState<Tip | null>(null);
  const W = 480, H = 240, L = 42, R = 12, T = 24, B = 44;
  const top = max ?? nice(Math.max(0, ...columns.map((column) => column.value)));
  const slot = (W - L - R) / Math.max(columns.length, 1);
  const bar = Math.min(48, slot * 0.6);
  const y = (value: number) => scaleY(value, top, H, T, B);
  const table: TableData = {head: tableHead, rows: columns.map((column) => [column.label, ...column.lines])};
  return <ChartFrame title={title} note={note} language={language} table={table} tourId={tourId}>
    <div className="arp-plot" onPointerLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="arp-svg" role="group" aria-label={title}>
        {[0, 1, 2, 3, 4].map((step) => <g key={step}><line x1={L} x2={W - R} y1={y((top * step) / 4)} y2={y((top * step) / 4)} className="arp-gridline"/><text x={L - 8} y={y((top * step) / 4) + 4} textAnchor="end" className="arp-axis">{Math.round((top * step) / 4 * 10) / 10}{unit}</text></g>)}
        {columns.map((column, index) => {
          const cx = L + slot * index + slot / 2, top0 = y(column.value), height = Math.max(column.value > 0 ? 3 : 0, H - B - top0);
          const show = () => setTip({x: cx, y: top0, title: column.label, lines: column.lines.map((text) => ({text}))});
          return <g key={column.key}>
            <path d={`M${cx - bar / 2} ${H - B} V${H - B - height + 4} Q${cx - bar / 2} ${H - B - height} ${cx - bar / 2 + 4} ${H - B - height} H${cx + bar / 2 - 4} Q${cx + bar / 2} ${H - B - height} ${cx + bar / 2} ${H - B - height + 4} V${H - B} Z`} className={column.className}/>
            <text x={cx} y={top0 - 6} textAnchor="middle" className="arp-direct">{column.value}{unit}</text>
            <text x={cx} y={H - 16} textAnchor="middle" className="arp-axis">{column.label}</text>
            <rect x={cx - slot / 2} y={T} width={slot} height={H - T - B} className="arp-hit" tabIndex={0} role="img" aria-label={`${column.label}: ${column.lines.join(', ')}`} onPointerEnter={show} onFocus={show} onBlur={() => setTip(null)}/>
          </g>;
        })}
      </svg>
      <Tooltip tip={tip} width={W} height={H}/>
    </div>
  </ChartFrame>;
}

export function WeekdayChart({rows, language}: {rows: WeekdayRow[]; language: Language}) {
  const en = language === 'en';
  const columns = rows.map((row) => {
    const totals = totalsOf(row);
    return {key: String(row.weekday), label: en ? row.name.en : row.name.ar, value: totals.absenceRate ?? 0, className: 'arp-fill-absent',
      lines: [pct(totals.absenceRate), `${en ? 'Absent' : 'غائب'}: ${row.absent}`, `${en ? 'School days' : 'أيام دراسية'}: ${row.days}`]};
  });
  return <Columns columns={columns} unit="%" language={language} title={en ? 'Absence by day of the week' : 'الغياب بحسب أيام الأسبوع'} note={en ? 'Absence rate on each weekday.' : 'نسبة الغياب في كل يوم من أيام الأسبوع.'}
    tableHead={[en ? 'Day' : 'اليوم', en ? 'Absence %' : 'نسبة الغياب %', en ? 'Absent' : 'غائب', en ? 'School days' : 'أيام دراسية']} tourId="report-weekday"/>;
}

export function BandsChart({bands, language}: {bands: Band[]; language: Language}) {
  const en = language === 'en';
  const everyone = bands.reduce((sum, band) => sum + band.count, 0);
  const columns = bands.map((band) => ({key: band.id, label: en ? band.label.en : band.label.ar, value: band.count, className: 'arp-fill-absent', lines: [String(band.count), everyone ? pct(Math.round((1000 * band.count) / everyone) / 10) : '—']}));
  return <Columns columns={columns} unit="" language={language} title={en ? 'Students by days of absence' : 'الطلاب بحسب عدد أيام الغياب'} note={en ? 'How many students missed none, a few, or many days. Numbers only.' : 'كم طالباً لم يغب، وكم غاب قليلاً، وكم غاب كثيراً. أعداد فقط.'}
    tableHead={[en ? 'Days of absence' : 'أيام الغياب', en ? 'Students' : 'الطلاب', en ? 'Share' : 'النسبة']} tourId="report-bands"/>;
}

// ---- Horizontal bars: classes or grades, worst first -----------------------------------------------------------------------------------

export function RankBars({rows, language, title, note, measure, tourId, compact = false}: {rows: Array<{key: string; label: string; counts: Counts; students?: number}>; language: Language; title: string; note?: string; measure: 'absenceRate' | 'attendanceRate' | 'lateRate'; tourId?: string; compact?: boolean}) {
  const en = language === 'en';
  const [tip, setTip] = useState<Tip | null>(null);
  const ROW = 28, L = compact ? 104 : 150, R = 56, T = 8, W = compact ? 480 : 640;
  const H = T + rows.length * ROW + 8;
  const values = rows.map((row) => totalsOf(row.counts)[measure]);
  const top = measure === 'attendanceRate' ? 100 : nice(Math.max(0, ...values.map((value) => value ?? 0)));
  const className = measure === 'absenceRate' ? 'arp-fill-absent' : measure === 'lateRate' ? 'arp-fill-late' : 'arp-fill-present';
  const measureName = measure === 'absenceRate' ? (en ? 'Absence %' : 'نسبة الغياب %') : measure === 'lateRate' ? (en ? 'Late %' : 'نسبة التأخر %') : (en ? 'Attendance %' : 'نسبة الحضور %');
  const table: TableData = {head: [en ? 'Class' : 'الفصل', measureName, en ? 'Present' : 'حاضر', en ? 'Late' : 'متأخر', en ? 'Absent' : 'غائب'], rows: rows.map((row, index) => [row.label, pct(values[index]), row.counts.present, row.counts.late, row.counts.absent])};
  return <ChartFrame title={title} note={note} language={language} table={table} tourId={tourId}>
    <div className="arp-plot" onPointerLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="arp-svg" role="group" aria-label={title}>
        {rows.map((row, index) => {
          const value = values[index] ?? 0, width = Math.max(value > 0 ? 3 : 0, (value / top) * (W - L - R)), cy = T + index * ROW + ROW / 2;
          const show = () => setTip({x: L + width, y: cy, title: row.label, lines: [{className, text: `${measureName}: ${pct(values[index])}`}, {text: `${en ? 'Present' : 'حاضر'}: ${row.counts.present} · ${en ? 'Late' : 'متأخر'}: ${row.counts.late} · ${en ? 'Absent' : 'غائب'}: ${row.counts.absent}`}]});
          return <g key={row.key}>
            <text x={L - 10} y={cy + 4} textAnchor="end" className="arp-axis arp-label">{row.label}</text>
            <path d={`M${L} ${cy - 7} H${L + width - 4} Q${L + width} ${cy - 7} ${L + width} ${cy - 3} V${cy + 3} Q${L + width} ${cy + 7} ${L + width - 4} ${cy + 7} H${L} Z`} className={className}/>
            <text x={L + width + 8} y={cy + 4} className="arp-direct">{pct(values[index])}</text>
            <rect x={0} y={cy - ROW / 2} width={W} height={ROW} className="arp-hit" tabIndex={0} role="img" aria-label={`${row.label}: ${measureName} ${pct(values[index])}`} onPointerEnter={show} onFocus={show} onBlur={() => setTip(null)}/>
          </g>;
        })}
      </svg>
      <Tooltip tip={tip} width={W} height={H}/>
    </div>
  </ChartFrame>;
}

// ---- Grouped bars: the same measures for two periods, or for two to four classes ----------------------------------------------------------

export type Group = {label: string; values: Array<number | null>};
export function GroupedBars({groups, series, language, title, note, tourId}: {groups: Group[]; series: Series[]; language: Language; title: string; note?: string; tourId?: string}) {
  const en = language === 'en';
  const [tip, setTip] = useState<Tip | null>(null);
  const W = 640, H = 250, L = 44, R = 12, T = 24, B = 40;
  const top = nice(Math.max(0, ...groups.flatMap((group) => group.values.map((value) => value ?? 0))));
  const slot = (W - L - R) / Math.max(groups.length, 1);
  const bar = Math.min(34, (slot * 0.8) / Math.max(series.length, 1) - 2);
  const y = (value: number) => scaleY(value, top, H, T, B);
  const table: TableData = {head: [en ? 'Measure' : 'المقياس', ...series.map((item) => item.name)], rows: groups.map((group) => [group.label, ...group.values.map((value) => pct(value))])};
  return <ChartFrame title={title} note={note} language={language} table={table} legend={series} tourId={tourId}>
    <div className="arp-plot" onPointerLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="arp-svg" role="group" aria-label={title}>
        {[0, 1, 2, 3, 4].map((step) => <g key={step}><line x1={L} x2={W - R} y1={y((top * step) / 4)} y2={y((top * step) / 4)} className="arp-gridline"/><text x={L - 8} y={y((top * step) / 4) + 4} textAnchor="end" className="arp-axis">{Math.round((top * step) / 4 * 10) / 10}%</text></g>)}
        {groups.map((group, index) => {
          const start = L + slot * index + slot / 2 - ((bar + 2) * series.length) / 2;
          const show = () => setTip({x: L + slot * index + slot / 2, y: T + 20, title: group.label, lines: group.values.map((value, position) => ({className: series[position].className, text: `${series[position].name}: ${pct(value)}`}))});
          return <g key={group.label}>
            {group.values.map((value, position) => {
              const bx = start + position * (bar + 2), top0 = y(value ?? 0), height = Math.max(value ? 3 : 0, H - B - top0);
              return <g key={position}><path d={`M${bx} ${H - B} V${H - B - height + 4} Q${bx} ${H - B - height} ${bx + 4} ${H - B - height} H${bx + bar - 4} Q${bx + bar} ${H - B - height} ${bx + bar} ${H - B - height + 4} V${H - B} Z`} className={series[position].className}/>
                <text x={bx + bar / 2} y={top0 - 5} textAnchor="middle" className="arp-direct arp-small">{value === null ? '—' : value}</text></g>;
            })}
            <text x={L + slot * index + slot / 2} y={H - 16} textAnchor="middle" className="arp-axis">{group.label}</text>
            <rect x={L + slot * index} y={T} width={slot} height={H - T - B} className="arp-hit" tabIndex={0} role="img" aria-label={`${group.label}: ${group.values.map((value, position) => `${series[position].name} ${pct(value)}`).join(', ')}`} onPointerEnter={show} onFocus={show} onBlur={() => setTip(null)}/>
          </g>;
        })}
      </svg>
      <Tooltip tip={tip} width={W} height={H}/>
    </div>
  </ChartFrame>;
}
