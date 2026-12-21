'use client';
// The pieces the screens of the student report share (docs/STUDENT-REPORT.md): the period controls, loading a report, and printing.
import {useEffect, useState} from 'react';
import {ChevronLeft, ChevronRight, Printer} from 'lucide-react';
import {requestApi} from '../lib/client-api';
import {DEFAULT_REPORT_PERIOD, REPORT_KINDS, periodQuery, periodReady, stepPeriod} from './student-report-period';
import type {ReportKind, ReportPeriodState} from './student-report-period';
import type {SheetLanguage} from './student-report-sheet';

const KIND_LABEL: Record<ReportKind, {ar: string; en: string}> = {
  year: {ar: 'العام الدراسي', en: 'School year'}, term: {ar: 'فصل دراسي', en: 'Term'}, month: {ar: 'شهر', en: 'Month'}, week: {ar: 'أسبوع', en: 'Week'}, custom: {ar: 'فترة محددة', en: 'Two dates'},
};

/** Prints what the report screens mark: the page gets a class for the time of the print, and the style sheet hides everything but the report. */
export function printReport(): void {
  const body = document.body;
  const already = body.classList.contains('srs-print-mode'); // the staff dialog keeps it for its whole life
  body.classList.add('srs-print-mode');
  const done = () => { if (!already) body.classList.remove('srs-print-mode'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } catch { done(); }
}

export function PrintButton({language, disabled, className = 'primary'}: {language: SheetLanguage; disabled?: boolean; className?: string}) {
  return <button type="button" className={className} disabled={disabled} onClick={printReport}><Printer size={16} aria-hidden="true"/> {language === 'en' ? 'Print / save PDF' : 'طباعة / حفظ PDF'}</button>;
}

/** The period of the report: the school year, a term, a month or a week (with arrows) or two dates. */
export function PeriodControls({value, onChange, language, terms = 3, today = ''}: {value: ReportPeriodState; onChange: (next: ReportPeriodState) => void; language: SheetLanguage; terms?: number; today?: string}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const back = language === 'en' ? <ChevronLeft size={16} aria-hidden="true"/> : <ChevronRight size={16} aria-hidden="true"/>;
  const forward = language === 'en' ? <ChevronRight size={16} aria-hidden="true"/> : <ChevronLeft size={16} aria-hidden="true"/>;
  return <div className="srs-controls srs-no-print" role="group" aria-label={t('فترة التقرير', 'Report period')}>
    <label>{t('الفترة', 'Period')}
      <select value={value.kind} onChange={(e) => onChange({...DEFAULT_REPORT_PERIOD, kind: e.target.value as ReportKind, term: value.term})}>
        {REPORT_KINDS.map((kind) => <option key={kind} value={kind}>{language === 'en' ? KIND_LABEL[kind].en : KIND_LABEL[kind].ar}</option>)}
      </select>
    </label>
    {value.kind === 'term' && <label>{t('الفصل', 'Term')}
      <select value={value.term} onChange={(e) => onChange({...value, term: Number(e.target.value)})}>
        <option value={0}>{t('الحالي', 'Current')}</option>
        {Array.from({length: terms}, (_, i) => <option key={i + 1} value={i + 1}>{t(`الفصل ${i + 1}`, `Term ${i + 1}`)}</option>)}
      </select>
    </label>}
    {(value.kind === 'month' || value.kind === 'week') && <div className="srs-step">
      <button type="button" className="secondary" onClick={() => onChange(stepPeriod(value, -1))} aria-label={value.kind === 'month' ? t('الشهر السابق', 'Previous month') : t('الأسبوع السابق', 'Previous week')}>{back}</button>
      <button type="button" className="secondary" disabled={value.offset >= 0} onClick={() => onChange(stepPeriod(value, 1))} aria-label={value.kind === 'month' ? t('الشهر التالي', 'Next month') : t('الأسبوع التالي', 'Next week')}>{forward}</button>
    </div>}
    {value.kind === 'custom' && <>
      <label>{t('من', 'From')}<input type="date" value={value.from} max={today || undefined} onChange={(e) => onChange({...value, from: e.target.value})}/></label>
      <label>{t('إلى', 'To')}<input type="date" value={value.to} max={today || undefined} onChange={(e) => onChange({...value, to: e.target.value})}/></label>
    </>}
  </div>;
}

export type ReportAnswer = {today: string; custom: boolean; calendar: {year: {from: string; to: string}; terms: {from: string; to: string}[]}};

/**
 * Loads one answer of a report route. The last answer stays on the screen while the next period loads (never one of another student's); a failure keeps it and says why.
 * «Loading» is worked out (the answer on hand is not for this address yet), so nothing sets state inside the effect except when an answer comes back.
 */
export function useReportAnswer<T extends ReportAnswer>(base: string | null, period: ReportPeriodState): {data: T | null; error: string; loading: boolean} {
  const [last, setLast] = useState<{base: string | null; url: string; data: T | null; error: string}>({base: null, url: '', data: null, error: ''});
  const ready = periodReady(period);
  const url = base && ready ? `${base}${base.includes('?') ? '&' : '?'}${periodQuery(period)}` : null;
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    requestApi(url, {signal: controller.signal})
      .then((data) => { if (!controller.signal.aborted) setLast({base, url, data: data as T, error: ''}); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setLast((previous) => ({base, url, data: previous.base === base ? previous.data : null, error: error instanceof Error ? error.message : 'تعذر تحميل التقرير'})); });
    return () => controller.abort();
  }, [base, url]);
  const current = Boolean(url) && last.url === url;
  return {data: last.base === base ? last.data : null, error: current ? last.error : '', loading: Boolean(url) && !current};
}
