'use client';
// «تقرير الطالب» in the Parent Portal: one child's report for a period, in the layout of the Madrasati student report, to read on the screen and print or save as
// a PDF (lib/student-report-card.ts, app/api/parent/report, docs/STUDENT-REPORT.md). Her copy carries no free text staff wrote.
import {useState} from 'react';
import {createPortal} from 'react-dom';
import {FileText, Printer} from 'lucide-react';
import {Card, Notice} from '../ui/kx';
import StudentReportSheet from '../student-report-sheet';
import {PeriodControls, printReport, useReportAnswer} from '../student-report-viewer';
import type {ReportAnswer} from '../student-report-viewer';
import {DEFAULT_REPORT_PERIOD} from '../student-report-period';
import type {StudentReportCard} from '../../lib/student-report-card';

export type ReportChild = {schoolId: string; schoolName: string; id: string; name: string};
type Answer = ReportAnswer & {card: StudentReportCard};

export default function ChildReport({child, language}: {child: ReportChild; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [period, setPeriod] = useState(DEFAULT_REPORT_PERIOD);
  const {data, error, loading} = useReportAnswer<Answer>(`/api/parent/report?schoolId=${encodeURIComponent(child.schoolId)}&studentId=${encodeURIComponent(child.id)}`, period);

  return <Card tone="green" icon={<FileText size={18}/>} title={t('تقرير الطالب', 'Student report')} description={t('ملخص حضور ابنك وسلوكه في الفترة التي تختارها، للاطلاع أو الطباعة أو الحفظ PDF.', "A summary of your child's attendance and behaviour for the period you choose, to read, print or save as a PDF.")}
    actions={<button type="button" className="kx-btn is-solid" data-tone="green" disabled={!data || loading} onClick={printReport}><Printer size={18}/>{t('طباعة / حفظ PDF', 'Print / save PDF')}</button>}>
    <PeriodControls value={period} onChange={setPeriod} language={language} terms={data?.calendar.terms.length || 3} today={data?.today}/>
    {data && !data.custom && period.kind !== 'month' && period.kind !== 'week' && period.kind !== 'custom' && <Notice tone="blue">{t('تواريخ العام والفصول تقريبية حتى تضع المدرسة تقويمها.', "The year and term dates are approximate until the school sets its calendar.")}</Notice>}
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {loading && !data && <div className="parent-skeleton" aria-busy="true" aria-label={t('جارٍ تحميل التقرير…', 'Loading the report…')}/>}
    {data && <div aria-busy={loading}>
      <StudentReportSheet card={data.card} language={language}/>
      {typeof document !== 'undefined' && createPortal(<div className="srs-print-copy"><StudentReportSheet card={data.card} language={language}/></div>, document.body)}
    </div>}
  </Card>;
}
