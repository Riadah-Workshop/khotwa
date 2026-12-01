'use client';
import {useEffect, useMemo, useRef, useState, type ChangeEvent} from 'react';
import {createPortal} from 'react-dom';
import {Download, FileSpreadsheet, FileText, Upload, X, CheckCircle2, AlertTriangle} from 'lucide-react';
import {useLocale} from './locale';
import {TableFileError, readTableSheets, toCsv, writeXlsx, type NamedSheet, type Table} from '../lib/table-file';
import {
  FIELDS, FIELD_LABELS, IMPORT_LIMITS, PROBLEM_TEXT, STATUS_TEXT, WARNING_TEXT, cleanRow, emptyMapping, exportFileName, exportRows, exportWidths, findHeading, looksLikeCodes, mapHeading, mapRows, pickSheet, templateRows,
  type ExportOptions, type Field, type Group, type Mapping, type Options, type Problem, type Status, type Summary, type Warning,
} from '../lib/student-import';
import {drawStudentsPdf, type PdfLike} from '../lib/student-export-pdf';
import './student-transfer.css';

type StudentRow = {id: string; name: string; grade: string; classroom: string; guardian: string; phone: string; notes: string; active: number};
type PreviewRow = {row: number; status: Status; problems: Problem[]; warnings: Warning[]; changes?: Field[]; shown?: {name: string; grade: string; classroom: string}};
type Preview = {summary: Summary; groups: Group[]; results: PreviewRow[]};
type Loaded = {fileName: string; sheets: NamedSheet[]; sheet: number};
type Answer = {error?: string; summary?: Summary; groups?: Group[]; results?: PreviewRow[]; written?: {added?: number; updated?: number}};

const ERROR_TEXT: Record<string, string> = {
  too_big: 'الملف كبير (الحد 10 ميجابايت). قسّمه إلى ملفات أصغر.',
  empty: 'الملف فارغ.',
  pdf: 'ملفات PDF لا تُقرأ. افتح الملف الأصلي في Excel واحفظه بصيغة xlsx أو csv.',
  xls: 'هذا النوع من ملفات xls لا يُقرأ (إصدار قديم جدًا من Excel أو صفحة ويب بامتداد xls). افتح الملف في Excel واختر حفظ باسم ثم "مصنف Excel (xlsx)" أو CSV.',
  unsupported: 'هذه الصيغة غير مدعومة. استخدم ملف Excel (xlsx أو xls) أو CSV.',
  corrupt: 'تعذرت قراءة الملف؛ قد يكون تالفًا. احفظه من جديد بصيغة xlsx أو csv.',
  encrypted: 'الملف محمي بكلمة مرور. أزل الحماية ثم أعد المحاولة.',
  no_sheet: 'لا توجد ورقة ظاهرة تحتوي بيانات في هذا الملف.',
};

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const columnName = (index: number) => { let n = index, out = ''; do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0); return out; };
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

async function pdfFont(): Promise<string> {
  const response = await fetch('/fonts/arabic.ttf');
  if (!response.ok) throw new Error('font');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export default function StudentTransfer({students, school, readOnly, onClose, onImported}: {students: StudentRow[]; school: string; readOnly: boolean; onClose: () => void; onImported: () => void}) {
  const {ui, language} = useLocale();
  const t = (text: {ar: string; en: string}) => text[language];
  const [mode, setMode] = useState<'export' | 'import'>('export');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const old = document.body.style.overflow, focused = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', key);
    return () => { document.body.style.overflow = old; document.removeEventListener('keydown', key); focused?.focus?.(); };
  }, []);

  // ---- Export ----
  const [grade, setGrade] = useState(''), [classroom, setClassroom] = useState('');
  const [withArchived, setWithArchived] = useState(false), [withNotes, setWithNotes] = useState(false);
  const grades = useMemo(() => [...new Set(students.map((s) => s.grade))].sort((a, b) => a.localeCompare(b, 'ar', {numeric: true})), [students]);
  const classes = useMemo(() => [...new Set(students.filter((s) => !grade || s.grade === grade).map((s) => s.classroom))].sort((a, b) => a.localeCompare(b, 'ar', {numeric: true})), [students, grade]);
  const chosen = useMemo(() => students.filter((s) => (withArchived || s.active) && (!grade || s.grade === grade) && (!classroom || s.classroom === classroom)), [students, withArchived, grade, classroom]);
  const exportOptions: ExportOptions = {language, notes: withNotes, status: withArchived};

  async function saveExcel() {
    setError('');
    const rows = exportRows(chosen, exportOptions);
    download(new Blob([writeXlsx({sheet: ui('دليل الطلاب'), rows, widths: exportWidths(exportOptions), rtl: language === 'ar'}) as BlobPart], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), exportFileName('students', 'xlsx', today()));
  }
  function saveCsv() {
    setError('');
    download(new Blob([toCsv(exportRows(chosen, exportOptions))], {type: 'text/csv;charset=utf-8'}), exportFileName('students', 'csv', today()));
  }
  async function savePdf() {
    setError(''); setBusy(true);
    try {
      const [{jsPDF}, font] = await Promise.all([import('jspdf'), pdfFont()]);
      const landscape = withNotes;
      const doc = new jsPDF({unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait'});
      doc.addFileToVFS('arabic.ttf', font); doc.addFont('arabic.ttf', 'Arabic', 'normal'); doc.setFont('Arabic'); doc.setR2L(false);
      const scope = [grade || ui('كل الصفوف'), classroom].filter(Boolean).join(' / ');
      const rows = exportRows(chosen, exportOptions);
      drawStudentsPdf(doc as unknown as PdfLike, rows, {
        language, title: ui('دليل الطلاب'), subtitle: [school, scope, today(), `${chosen.length} ${ui('طالب')}`].filter(Boolean).join('  •  '),
        page: landscape ? {width: 297, height: 210} : {width: 210, height: 297},
        weights: [7, 60, 30, 14, 44, 26, ...(withNotes ? [70] : []), ...(withArchived ? [14] : [])], pageWord: language === 'ar' ? 'صفحة' : 'Page', ofWord: language === 'ar' ? 'من' : 'of',
      });
      download(doc.output('blob'), exportFileName('students', 'pdf', today()));
    } catch {
      setError(ui('تعذر إنشاء ملف PDF. جرّب Excel أو CSV.'));
    } finally { setBusy(false); }
  }
  function saveTemplate(kind: 'xlsx' | 'csv') {
    const rows = templateRows(language);
    if (kind === 'csv') download(new Blob([toCsv(rows)], {type: 'text/csv;charset=utf-8'}), exportFileName('template', 'csv', ''));
    else download(new Blob([writeXlsx({sheet: ui('الطلاب'), rows, widths: [34, 18, 10, 26, 16, 40], rtl: language === 'ar'}) as BlobPart], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}), exportFileName('template', 'xlsx', ''));
  }

  // ---- Import ----
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<Mapping>(emptyMapping());
  const [options, setOptions] = useState<Options>({updateExisting: false, sameName: 'skip', codes: false});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<{added: number; updated: number} | null>(null);

  const table: Table = useMemo(() => loaded?.sheets[loaded.sheet]?.table ?? [], [loaded]);
  const rows = useMemo(() => (loaded ? mapRows(table, headerRow, mapping) : []), [loaded, table, headerRow, mapping]);
  const widest = loaded ? Math.max(0, ...table.slice(0, 50).map((r) => r.length)) : 0;
  const required = mapping.name >= 0 && mapping.grade >= 0 && mapping.classroom >= 0;
  const headings = table[headerRow] ?? [];
  const fileTooBig = rows.length > IMPORT_LIMITS.rows;

  function resetImport() { setPreview(null); setDone(null); setError(''); }
  // A Noor export writes the grade as a code and the class as a number; when the grade column is all codes, reading them is the default.
  const detectCodes = (from: Table, header: number, columns: Mapping) => looksLikeCodes(mapRows(from, header, columns));
  function openSheet(fileName: string, sheets: NamedSheet[], index: number) {
    const from = sheets[index].table, found = findHeading(from);
    const header = found.headerRow >= 0 ? found.headerRow : 0, columns = found.headerRow >= 0 ? found.mapping : mapHeading(from[0] ?? []);
    setLoaded({fileName, sheets, sheet: index}); setHeaderRow(header); setMapping(columns);
    setOptions((old) => ({...old, codes: detectCodes(from, header, columns)}));
  }
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    resetImport(); setLoaded(null); setBusy(true);
    try {
      const sheets = await readTableSheets(new Uint8Array(await file.arrayBuffer()));
      openSheet(file.name, sheets, pickSheet(sheets.map((s) => s.table)));
    } catch (e) {
      setError(ui(ERROR_TEXT[e instanceof TableFileError ? e.code : 'corrupt'] ?? ERROR_TEXT.corrupt));
    } finally { setBusy(false); }
  }
  function changeSheet(index: number) {
    if (!loaded) return;
    resetImport(); openSheet(loaded.fileName, loaded.sheets, index);
  }
  function changeHeader(value: number) {
    if (!loaded) return;
    const next = Math.min(Math.max(0, value - 1), Math.max(0, table.length - 1)), columns = mapHeading(table[next] ?? []);
    resetImport(); setHeaderRow(next); setMapping(columns);
    setOptions((old) => ({...old, codes: detectCodes(table, next, columns)}));
  }
  function changeColumn(field: Field, value: string) {
    resetImport();
    const columns = {...mapping, [field]: value === '' ? -1 : Number(value)};
    setMapping(columns);
    if (field === 'grade') setOptions((old) => ({...old, codes: detectCodes(table, headerRow, columns)}));
  }
  function changeOption(next: Partial<Options>) { resetImport(); setOptions((old) => ({...old, ...next})); }

  async function send(op: 'preview' | 'import') {
    setError(''); setBusy(true);
    try {
      const body = JSON.stringify({op, rows, options});
      if (body.length > IMPORT_LIMITS.body) { setError(ui('الملف كبير. قسّمه إلى ملفات أصغر.')); return; }
      const response = await fetch('/api/student-import', {method: 'POST', headers: {'Content-Type': 'application/json'}, body});
      const data = (await response.json().catch(() => ({}))) as Answer;
      if (!response.ok || !data.summary || !data.results) { setError(typeof data.error === 'string' ? data.error : ui('تعذر إتمام العملية.')); return; }
      setPreview({summary: data.summary, groups: data.groups ?? [], results: data.results});
      if (op === 'import') { setDone({added: data.written?.added ?? 0, updated: data.written?.updated ?? 0}); onImported(); }
    } catch {
      setError(ui('تعذر الاتصال. تحقق من الشبكة ثم أعد المحاولة.'));
    } finally { setBusy(false); }
  }

  const byRow = useMemo(() => new Map(rows.map((r) => [r.row, r])), [rows]);
  const attention = (preview?.results ?? []).filter((r) => (r.status !== 'add' && r.status !== 'update') || r.warnings.length > 0).slice(0, 300);
  const willWrite = preview ? preview.summary.add + preview.summary.update : 0;
  const statuses: Status[] = ['add', 'update', 'same', 'exists', 'archived', 'duplicate', 'similar', 'invalid'];

  return createPortal(
    <div className="transfer-portal" role="dialog" aria-modal="true" aria-labelledby="transfer-title">
      <div className="transfer-box">
        <div className="section-head">
          <h2 id="transfer-title">{ui('استيراد وتصدير الطلاب')}</h2>
          <button className="icon-button" autoFocus aria-label={ui('إغلاق')} onClick={onClose}><X size={20}/></button>
        </div>
        <div className="transfer-tabs" role="tablist">
          <button role="tab" aria-selected={mode === 'export'} className={mode === 'export' ? 'on' : ''} onClick={() => { setMode('export'); setError(''); }}><Download size={16}/> {ui('تصدير')}</button>
          <button role="tab" aria-selected={mode === 'import'} className={mode === 'import' ? 'on' : ''} onClick={() => { setMode('import'); setError(''); }}><Upload size={16}/> {ui('استيراد')}</button>
        </div>
        {error && <div className="alert error" role="alert">{error}</div>}

        {mode === 'export' && <section className="transfer-section" aria-label={ui('تصدير')}>
          <p className="transfer-hint">{ui('يُصدَّر الدليل كما هو معروض لديك: الاسم والصف والفصل وولي الأمر والجوال. اختر النطاق ثم الصيغة.')}</p>
          <div className="transfer-grid">
            <label>{ui('الصف')}<select value={grade} onChange={(e) => { setGrade(e.target.value); setClassroom(''); }}><option value="">{ui('كل الصفوف')}</option>{grades.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
            <label>{ui('الفصل')}<select value={classroom} onChange={(e) => setClassroom(e.target.value)}><option value="">{ui('كل الفصول')}</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          </div>
          <label className="transfer-check"><input type="checkbox" checked={withArchived} onChange={(e) => setWithArchived(e.target.checked)}/> {ui('تضمين الطلاب المؤرشفين (مع عمود الحالة)')}</label>
          <label className="transfer-check"><input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)}/> {ui('تضمين الملاحظات (قد تحتوي معلومات حساسة؛ شارك الملف بحذر)')}</label>
          <p className="transfer-count"><b>{chosen.length}</b> {ui('طالب سيُصدَّرون')}</p>
          <div className="transfer-actions">
            <button className="primary" disabled={!chosen.length || busy} onClick={saveExcel}><FileSpreadsheet size={17}/> {ui('تنزيل Excel')}</button>
            <button className="secondary" disabled={!chosen.length || busy} onClick={saveCsv}><FileText size={17}/> {ui('تنزيل CSV')}</button>
            <button className="secondary" disabled={!chosen.length || busy} onClick={savePdf}><FileText size={17}/> {busy ? ui('جارٍ الإعداد…') : ui('تنزيل PDF')}</button>
          </div>
          <p className="transfer-hint">{ui('ملف Excel يحفظ الصفر الأول في أرقام الجوال. ملف PDF للطباعة والاطلاع فقط ولا يُقرأ عند الاستيراد.')}</p>
        </section>}

        {mode === 'import' && <section className="transfer-section" aria-label={ui('استيراد')}>
          {readOnly ? <div className="alert error">{ui('حسابك للمشاهدة فقط؛ لا يمكن الاستيراد.')}</div> : <>
          <ol className="transfer-steps">
            <li>{ui('نزّل النموذج أو استخدم ملفك الحالي؛ يكفي أن يحتوي الاسم والصف والفصل.')}</li>
            <li>{ui('اختر الملف وراجع الأعمدة ثم المعاينة. لا يُحفظ شيء قبل ضغط "استيراد".')}</li>
          </ol>
          <div className="transfer-actions">
            <button className="secondary" onClick={() => saveTemplate('xlsx')}><FileSpreadsheet size={17}/> {ui('نموذج Excel')}</button>
            <button className="secondary" onClick={() => saveTemplate('csv')}><FileText size={17}/> {ui('نموذج CSV')}</button>
          </div>
          <label className="transfer-file">
            <span>{ui('اختر ملف Excel (xlsx أو xls) أو CSV')}</span>
            <input type="file" accept=".xlsx,.xls,.csv,.txt,text/csv" onChange={choose} disabled={busy}/>
          </label>
          <p className="transfer-hint">{ui('تُقرأ ملفات Excel (xlsx وxls) وCSV، ومنها ملف نور (رموز الصف والفصل). لا يمكن قراءة PDF أو ods أو Word. الطلاب الجدد يظهرون في حصر اليوم بعد "تحديث قوائم حصر اليوم".')}</p>

          {loaded && <div className="transfer-card">
            <h3>{loaded.fileName}</h3>
            {loaded.sheets.length > 1 && <div className="transfer-grid">
              <label>{ui('ورقة الملف')}<select value={loaded.sheet} onChange={(e) => changeSheet(Number(e.target.value))}>{loaded.sheets.map((sheet, i) => <option key={i} value={i}>{sheet.name || `${i + 1}`}</option>)}</select></label>
            </div>}
            <div className="transfer-grid">
              <label>{ui('رقم صف العناوين في الملف')}<input type="number" min={1} max={Math.max(1, table.length)} value={headerRow + 1} onChange={(e) => changeHeader(Number(e.target.value) || 1)}/></label>
              <span className="transfer-count"><b>{rows.length}</b> {ui('صف بيانات')}</span>
            </div>
            <div className="transfer-map">
              {FIELDS.map((field) => (
                <label key={field}>{FIELD_LABELS[field][language]}{['name', 'grade', 'classroom'].includes(field) ? ' *' : ''}
                  <select value={mapping[field] < 0 ? '' : String(mapping[field])} onChange={(e) => changeColumn(field, e.target.value)}>
                    <option value="">{ui('— غير موجود —')}</option>
                    {Array.from({length: widest}, (_, i) => <option key={i} value={i}>{columnName(i)}{headings[i] ? ` — ${String(headings[i]).slice(0, 40)}` : ''}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {!required && <div className="alert error">{ui('حدّد عمود الاسم والصف والفصل.')}</div>}
            {fileTooBig && <div className="alert error">{ui('الحد الأقصى 3000 طالب في الملف الواحد. قسّم الملف.')}</div>}
            <label className="transfer-check"><input type="checkbox" checked={options.codes === true} onChange={(e) => changeOption({codes: e.target.checked})}/> {ui('قراءة رموز نور: رمز الصف (0430 ← الرابع، 0530 ← الخامس، 0630 ← السادس) ورقم الفصل (1 ← أ، 2 ← ب، 3 ← ج)')}</label>
            <label className="transfer-check"><input type="checkbox" checked={options.updateExisting} onChange={(e) => changeOption({updateExisting: e.target.checked})}/> {ui('تحديث ولي الأمر والجوال للطلاب الموجودين (لا يتغير الاسم ولا الصف ولا الملاحظات)')}</label>
            <label className="transfer-check"><input type="checkbox" checked={options.sameName === 'add'} onChange={(e) => changeOption({sameName: e.target.checked ? 'add' : 'skip'})}/> {ui('إضافة من يوجد له اسم مطابق في صف آخر')}</label>
            <div className="transfer-actions">
              <button className="primary" disabled={busy || !required || !rows.length || fileTooBig} onClick={() => send('preview')}>{busy ? ui('جارٍ الفحص…') : ui('معاينة')}</button>
            </div>
          </div>}

          {preview && <div className="transfer-card" aria-live="polite">
            <h3>{ui('نتيجة المعاينة')}</h3>
            <ul className="transfer-chips">
              {statuses.filter((s) => preview.summary[s] > 0).map((s) => <li key={s} className={`status-${s}`}><b>{preview.summary[s]}</b> {t(STATUS_TEXT[s])}</li>)}
            </ul>
            {preview.groups.length > 0 && <>
              <p className="transfer-hint">{ui('الطلاب الذين سيُضافون حسب الصف والفصل:')}</p>
              <ul className="transfer-chips">{preview.groups.slice(0, 60).map((g) => <li key={`${g.grade}|${g.classroom}`} className="status-add"><b>{g.count}</b> {g.grade} / {g.classroom}</li>)}</ul>
            </>}
            {attention.length > 0 && <div className="transfer-table-wrap"><table className="transfer-table"><thead><tr><th>{ui('الصف في الملف')}</th><th>{ui('الطالب')}</th><th>{ui('الحالة')}</th><th>{ui('ملاحظات الفحص')}</th></tr></thead><tbody>
              {attention.map((r) => {
                const raw = byRow.get(r.row);
                const clean = r.shown ?? (raw ? cleanRow(raw).clean : null);
                return <tr key={r.row} className={`status-${r.status}`}>
                  <td>{r.row}</td><td>{clean ? [clean.name, clean.grade, clean.classroom].filter(Boolean).join(' / ') : ''}</td><td>{t(STATUS_TEXT[r.status])}</td>
                  <td>{[...r.problems.map((p) => t(PROBLEM_TEXT[p])), ...r.warnings.map((w) => t(WARNING_TEXT[w]))].join('، ')}</td>
                </tr>;
              })}
            </tbody></table></div>}
            {(preview.results.length > 0 && attention.length === 0) && <p className="transfer-hint"><CheckCircle2 size={16}/> {ui('لا توجد ملاحظات على الصفوف.')}</p>}
            {done ? <div className="alert success" role="status"><CheckCircle2 size={18}/> {ui('تم الاستيراد:')} {done.added} {ui('طالب مضاف')}، {done.updated} {ui('طالب محدَّث')}.</div> : <div className="transfer-actions">
              <button className="primary" disabled={busy || willWrite === 0} onClick={() => send('import')}>{busy ? ui('جارٍ الحفظ…') : `${ui('استيراد')} ${willWrite} ${ui('طالب')}`}</button>
              {willWrite === 0 && <span className="transfer-hint"><AlertTriangle size={16}/> {ui('لا يوجد ما يُضاف أو يُحدَّث.')}</span>}
            </div>}
          </div>}
          </>}
        </section>}
      </div>
    </div>, document.body);
}
