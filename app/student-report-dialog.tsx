'use client';
// The student report for Student Affairs (docs/STUDENT-REPORT.md): one student, or every student of a class to print together. A full-screen layer over
// the page with the period, the print button and the reports; what staff wrote (the details, the actions, the roll's notes) is in it.
import {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';
import {useLocale} from './locale';
import SchoolIdentity from './school-identity';
import StudentReportSheet from './student-report-sheet';
import {PeriodControls, PrintButton, useReportAnswer} from './student-report-viewer';
import type {ReportAnswer} from './student-report-viewer';
import {DEFAULT_REPORT_PERIOD} from './student-report-period';
import type {StudentReportCard} from '../lib/student-report-card';

export type ReportTarget = {studentId: string} | {grade: string; classroom: string};
type Answer = ReportAnswer & {cards: StudentReportCard[]};

export default function StudentReportDialog({target, onClose}: {target: ReportTarget; onClose: () => void}) {
  const {language} = useLocale();
  const lang = language === 'en' ? 'en' : 'ar';
  const t = (ar: string, en: string) => (lang === 'en' ? en : ar);
  const [period, setPeriod] = useState(DEFAULT_REPORT_PERIOD);
  const base = 'studentId' in target
    ? `/api/student-report?studentId=${encodeURIComponent(target.studentId)}`
    : `/api/student-report?grade=${encodeURIComponent(target.grade)}&classroom=${encodeURIComponent(target.classroom)}`;
  const {data, error, loading} = useReportAnswer<Answer>(base, period);

  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('srs-print-mode');
    return () => { document.body.style.overflow = before; document.body.classList.remove('srs-print-mode'); };
  }, []);
  if (typeof document === 'undefined') return null;
  const cards = data?.cards ?? [];

  return createPortal(<div className="srs-dialog" dir={lang === 'en' ? 'ltr' : 'rtl'} role="dialog" aria-modal="true" aria-label={t('تقرير الطالب', 'Student report')} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
    <div className="srs-dialog-inner">
      <div className="srs-dialog-bar srs-no-print">
        <PeriodControls value={period} onChange={setPeriod} language={lang} terms={data?.calendar.terms.length || 3} today={data?.today}/>
        <div className="actions">
          <PrintButton language={lang} disabled={!cards.length || loading}/>
          <button type="button" className="secondary" autoFocus onClick={onClose}>{t('إغلاق', 'Close')}</button>
        </div>
      </div>
      {!('studentId' in target) && cards.length > 0 && <p className="srs-note srs-no-print">{t(`${cards.length} طالبًا في الفصل: كل طالب في صفحة مستقلة عند الطباعة.`, `${cards.length} students in the class: each on a page of its own when printed.`)}</p>}
      {data && !data.custom && <p className="srs-note srs-no-print">{t('التواريخ التقريبية للعام والفصول من تقويم افتراضي حتى تحفظ المدرسة تقويمها في «تقارير الحضور والغياب».', 'The year and term dates are an assumed calendar until the school saves its own in the attendance reports.')}</p>}
      {error && <p role="alert" className="srs-note srs-no-print" style={{background: '#fde8e8', color: '#9b1c1c'}}>{error}</p>}
      {loading && !cards.length && <p className="srs-note srs-no-print" role="status">{t('جارٍ تحميل التقرير…', 'Loading the report…')}</p>}
      <div className="srs-stack" aria-busy={loading}>
        {cards.map((card) => <StudentReportSheet key={`${card.student.name}|${card.student.grade}|${card.student.classroom}`} card={card} language={lang} header={<SchoolIdentity compact school={card.school}/>}/>)}
      </div>
    </div>
  </div>, document.body);
}
