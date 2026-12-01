'use client';
import {useEffect, useMemo, useState} from 'react';
import {Check, Clock, FileSpreadsheet, RefreshCw, RotateCcw, Search, Trash2, TriangleAlert, User, X} from 'lucide-react';
import '../ui/kx.css';
import './student-cleanup.css';
import {Badge, Card, Empty, Notice, TypeToConfirm} from '../ui/kx';

// Deleting students from the administrator console (docs/STUDENT-DELETE.md). The screen only says what was picked; the server finds
// the students again, decides what may be deleted and keeps a 30-day copy so a deletion can be undone.

type Overview = {
  school: {name: string; code: string};
  counts: {total: number; active: number};
  grades: {grade: string; classroom: string; count: number}[];
  actors: {id: string; name: string; count: number}[];
  unknown: number;
  batches: {id: string; file: string; actor: string; at: string; count: number}[];
  trash: {id: string; at: string; by: string; expiresAt: string; count: number; names: string[]}[];
  limits: {run: number; days: number};
};
type FoundRow = {
  id: string; name: string; grade: string; classroom: string; active: boolean; createdAt: string;
  source: string; actor: string; file: string; records: {cases: number; attendance: number; other: number}; blocked: string;
};
type Found = {total: number; tooMany: boolean; page: number; pageSize: number; rows: FoundRow[]};
type Preview = {
  matched: number; willDelete: number; later: number; withRecords: number;
  skipped: {has_records: number; fushati: number; files: number; too_large: number};
  records: {table: string; ar: string; en: string; count: number}[];
  sample: {name: string; grade: string; classroom: string}[];
};
type Mode = 'empty-only' | 'with-records';
type Form = {q: string; grade: string; classroom: string; status: string; source: string; batch: string; actor: string; from: string; to: string};
const EMPTY: Form = {q: '', grade: '', classroom: '', status: 'all', source: 'any', batch: '', actor: '', from: '', to: ''};

/** A `datetime-local` value (the administrator's own clock) as the UTC moment the server compares with. `to` runs to the end of its minute. */
function moment(value: string, endOfMinute: boolean): string {
  if (!value) return '';
  const at = new Date(value).getTime();
  return Number.isFinite(at) ? new Date(at + (endOfMinute ? 59_999 : 0)).toISOString() : '';
}
function localValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function payload(form: Form) {
  return {...form, from: moment(form.from, false), to: moment(form.to, true)};
}

/** Picks the school, then hands over to a screen that starts clean for it (the key makes React rebuild the screen when the school changes). */
export default function StudentCleanup({language, schools, legacyStudents = 0, onOpenCafeterias}: {language: 'ar' | 'en'; schools: {id: string; name: string}[]; legacyStudents?: number; onOpenCafeterias?: () => void}) {
  const [chosen, setChosen] = useState('');
  const schoolId = chosen === 'default' || schools.some((s) => s.id === chosen) ? chosen : schools[0]?.id ?? 'default';
  return <SchoolCleanup key={schoolId} language={language} schools={schools} schoolId={schoolId} onSchool={setChosen} legacy={legacyStudents} onOpenCafeterias={onOpenCafeterias}/>;
}

function SchoolCleanup({language, schools, schoolId, onSchool, legacy, onOpenCafeterias}: {language: 'ar' | 'en'; schools: {id: string; name: string}[]; schoolId: string; onSchool: (id: string) => void; legacy: number; onOpenCafeterias?: () => void}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [reloads, setReloads] = useState(0);
  const [form, setForm] = useState<Form>(EMPTY);
  const [applied, setApplied] = useState<Form>(EMPTY);
  const [found, setFound] = useState<Found | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>('empty-only');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function call<T>(body: Record<string, unknown>): Promise<T> {
    const response = await fetch('/api/admin/students', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...body, schoolId})});
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : t('تعذر تنفيذ العملية.', 'The operation could not be completed.'));
    return data as T;
  }

  function clearSelection() { setPicked(new Set()); setAllMatching(false); setExcluded(new Set()); setPreview(null); }
  const refresh = () => setReloads((n) => n + 1);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const response = await fetch('/api/admin/students', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'overview', schoolId})});
        const data = (await response.json().catch(() => ({}))) as Overview & {error?: string};
        if (!response.ok) throw new Error(data.error || 'error');
        if (live) setOverview(data);
      } catch (e) { if (live) setError(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { live = false; };
  }, [schoolId, reloads]);

  async function search(next: Form, page = 0, keepMessage = false) {
    setBusy(true); setError('');
    if (!keepMessage) setMessage('');
    try {
      const data = await call<Found>({op: 'find', filter: payload(next), page});
      setApplied(next); setFound(data);
      if (page === 0) clearSelection(); else setPreview(null);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  function preset(change: Partial<Form>) {
    const next = {...EMPTY, ...change};
    setForm(next);
    void search(next);
  }

  const selection = useMemo(() => (allMatching ? {filter: payload(applied), exclude: [...excluded]} : {ids: [...picked]}), [allMatching, applied, excluded, picked]);
  const selectedCount = allMatching ? Math.max(0, (found?.total ?? 0) - excluded.size) : picked.size;
  const rows = found?.rows ?? [];
  const isOn = (id: string) => (allMatching ? !excluded.has(id) : picked.has(id));
  function toggle(id: string) {
    setPreview(null);
    const flip = (set: Set<string>) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; };
    if (allMatching) setExcluded(flip); else setPicked(flip);
  }
  function togglePage() {
    setPreview(null);
    const everyOn = rows.length > 0 && rows.every((row) => isOn(row.id));
    const apply = (set: Set<string>, wantIn: boolean) => { const next = new Set(set); for (const row of rows) { if (wantIn) next.add(row.id); else next.delete(row.id); } return next; };
    if (allMatching) setExcluded((set) => apply(set, everyOn)); else setPicked((set) => apply(set, !everyOn));
  }

  async function review() {
    setBusy(true); setError(''); setMessage('');
    try { setPreview(await call<Preview>({op: 'preview', selection, mode})); } catch (e) { setError(e instanceof Error ? e.message : String(e)); setPreview(null); } finally { setBusy(false); }
  }
  async function remove() {
    if (!preview || !overview) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const done = await call<{deleted: number; later: number}>({op: 'delete', selection, mode, expect: preview.willDelete, confirmCode: overview.school.code});
      setMessage(t(`حُذف ${done.deleted} طالب. يمكن التراجع خلال ${overview.limits.days} يومًا من القائمة أدناه.`, `Students deleted: ${done.deleted}. You can undo this for ${overview.limits.days} days from the list below.`)
        + (done.later > 0 ? ' ' + t(`بقي ${done.later} طالب في الاختيار؛ كرّر الحذف لإكمالهم.`, `Still selected: ${done.later}. Run the deletion again to remove them.`) : ''));
      clearSelection();
      refresh();
      await search(applied, 0, true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  async function restore(runId: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const done = await call<{restored: number}>({op: 'restore', runId});
      setMessage(t(`أُعيد ${done.restored} طالب مع سجلاتهم.`, `Students restored with their records: ${done.restored}.`));
      refresh();
      if (found) await search(applied, found.page, true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString(en ? 'en-GB' : 'ar-SA', {dateStyle: 'short', timeStyle: 'short'}) : '—');
  const classes = useMemo(() => [...new Set((overview?.grades ?? []).filter((g) => !form.grade || g.grade === form.grade).map((g) => g.classroom))].sort((a, b) => a.localeCompare(b, 'ar')), [overview, form.grade]);
  const grades = useMemo(() => [...new Set((overview?.grades ?? []).map((g) => g.grade))].sort((a, b) => a.localeCompare(b, 'ar')), [overview]);
  const lastBatch = overview?.batches[0];
  const skippedTotal = preview ? preview.skipped.has_records + preview.skipped.fushati + preview.skipped.files + preview.skipped.too_large : 0;
  const sourceText = (row: FoundRow) => (row.source === 'import' ? t('استيراد', 'Import') : row.source === 'manual' ? t('إضافة يدوية', 'Added by hand') : t('قبل التسجيل', 'Before records'));

  return <div className="cleanup">
    <Notice tone="red" icon={<TriangleAlert size={18}/>} title={t('منطقة حساسة', 'Sensitive area')}>
      {t(`حذف الطلاب يزيل بياناتهم من المدرسة. تُحفظ نسخة من كل حذف ${overview?.limits.days ?? 30} يومًا ويمكن التراجع عنه من قائمة "المحذوفات الأخيرة" أدناه. الطالب المرتبط بحساب مقصف لا يُحذف إلا بعد حذف حسابه في المقصف (تبويب المقاصف).`,
        `Deleting students removes them from the school. A copy of every deletion is kept for ${overview?.limits.days ?? 30} days and can be undone from "Recently deleted" below. A student linked to a cafeteria account is deleted only after that account is deleted (Cafeterias tab).`)}
    </Notice>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

    <Card tone="red" icon={<Trash2 size={18}/>} title={t('حذف الطلاب', 'Delete students')} description={t('اختر المدرسة ثم حدّد من تريد حذفهم: طالب واحد أو مجموعة أو آخر ملف استيراد أو ما أضافه مستخدم أو ما أُضيف في وقت معيّن.', 'Choose a school, then pick who to delete: one student, a group, the last import file, what one user added, or what was added at a certain time.')}>
      <div className="kx-form-grid">
        <label className="kx-field">{t('المدرسة', 'School')}
          <select className="kx-select" value={schoolId} onChange={(e) => onSchool(e.target.value)} disabled={busy}>
            <option value="default">{t('أرشيف MAIN القديم', 'Legacy MAIN records')}{legacy > 0 ? ` (${legacy})` : ''}</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      </div>
      {legacy > 0 && schoolId !== 'default' && <div className="kx-btn-row"><button type="button" className="kx-btn is-small" disabled={busy} onClick={() => onSchool('default')}>{t(`عرض طلاب MAIN القديمة (${legacy}) لحذفهم`, `Show the ${legacy} old MAIN student(s) to delete them`)}</button></div>}
      {overview && <p className="cleanup-meta">{t(`في هذه المدرسة ${overview.counts.total} طالب (${overview.counts.active} نشط).`, `This school has ${overview.counts.total} students (${overview.counts.active} active).`)}</p>}

      <h3 className="cleanup-h">{t('1. من تريد حذفهم؟', '1. Who do you want to delete?')}</h3>
      <div className="kx-btn-row cleanup-presets">
        <button type="button" className="kx-btn is-small" disabled={busy || !lastBatch} onClick={() => lastBatch && preset({batch: lastBatch.id})}><FileSpreadsheet size={16}/>{t('آخر ملف استيراد', 'Last import file')}</button>
        <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { const d = new Date(); d.setHours(0, 0, 0, 0); preset({from: localValue(d)}); }}><Clock size={16}/>{t('أُضيفوا اليوم', 'Added today')}</button>
        <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => preset({from: localValue(new Date(Date.now() - 3_600_000))})}><Clock size={16}/>{t('آخر ساعة', 'Last hour')}</button>
        <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => preset({})}><RefreshCw size={16}/>{t('كل الطلاب', 'All students')}</button>
      </div>
      {lastBatch && <p className="cleanup-meta">{t('آخر استيراد: ', 'Last import: ')}<b>{lastBatch.file || t('ملف غير مسمّى', 'unnamed file')}</b> — {fmt(lastBatch.at)}{lastBatch.actor ? ` — ${lastBatch.actor}` : ''} — {lastBatch.count} {t('طالب', 'students')}</p>}

      <form className="cleanup-filters" onSubmit={(e) => { e.preventDefault(); void search(form); }}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('بحث بالاسم أو الجوال', 'Search by name or mobile')}<input className="kx-input" maxLength={100} value={form.q} onChange={(e) => setForm({...form, q: e.target.value})}/></label>
          <label className="kx-field">{t('الصف', 'Grade')}<select className="kx-select" value={form.grade} onChange={(e) => setForm({...form, grade: e.target.value, classroom: ''})}><option value="">{t('كل الصفوف', 'All grades')}</option>{grades.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
          <label className="kx-field">{t('الفصل', 'Class')}<select className="kx-select" value={form.classroom} onChange={(e) => setForm({...form, classroom: e.target.value})}><option value="">{t('كل الفصول', 'All classes')}</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
          <label className="kx-field">{t('الحالة', 'Status')}<select className="kx-select" value={form.status} onChange={(e) => setForm({...form, status: e.target.value})}><option value="all">{t('الكل', 'All')}</option><option value="active">{t('نشط', 'Active')}</option><option value="archived">{t('مؤرشف', 'Archived')}</option></select></label>
          <label className="kx-field">{t('أضافه', 'Added by')}<select className="kx-select" value={form.actor} onChange={(e) => setForm({...form, actor: e.target.value})}>
            <option value="">{t('كل المستخدمين', 'All users')}</option>
            {(overview?.actors ?? []).map((a) => <option key={a.id} value={a.id}>{a.name || a.id} ({a.count})</option>)}
            {(overview?.unknown ?? 0) > 0 && <option value="unknown">{t('غير معروف (قبل التسجيل)', 'Unknown (before records)')} ({overview?.unknown})</option>}
          </select></label>
          <label className="kx-field">{t('طريقة الإضافة', 'How it was added')}<select className="kx-select" value={form.source} onChange={(e) => setForm({...form, source: e.target.value})}><option value="any">{t('الكل', 'Any')}</option><option value="import">{t('استيراد ملف', 'File import')}</option><option value="manual">{t('إضافة يدوية', 'Added by hand')}</option><option value="unknown">{t('قبل التسجيل', 'Before records')}</option></select></label>
          <label className="kx-field">{t('ملف الاستيراد', 'Import file')}<select className="kx-select" value={form.batch} onChange={(e) => setForm({...form, batch: e.target.value})}>
            <option value="">{t('أي ملف', 'Any file')}</option>
            {(overview?.batches ?? []).map((b) => <option key={b.id} value={b.id}>{(b.file || t('ملف غير مسمّى', 'unnamed file')) + ' — ' + fmt(b.at) + ' (' + b.count + ')'}</option>)}
          </select></label>
          <label className="kx-field">{t('أُضيف من', 'Added from')}<input className="kx-input" type="datetime-local" dir="ltr" value={form.from} onChange={(e) => setForm({...form, from: e.target.value})}/></label>
          <label className="kx-field">{t('أُضيف حتى', 'Added until')}<input className="kx-input" type="datetime-local" dir="ltr" value={form.to} onChange={(e) => setForm({...form, to: e.target.value})}/></label>
        </div>
        <div className="kx-btn-row"><button type="submit" className="kx-btn is-solid" data-tone="slate" disabled={busy || !overview}><Search size={18}/>{t('عرض الطلاب', 'Show students')}</button></div>
      </form>

      {found && <>
        <h3 className="cleanup-h">{t('2. اختر من القائمة', '2. Pick from the list')}</h3>
        {found.tooMany && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t('البحث يطابق عددًا كبيرًا جدًا من الطلاب. ضيّقه قبل الحذف.', 'The search matches too many students. Narrow it before deleting.')}</Notice>}
        {found.total === 0 ? <Empty icon={<User size={18}/>}>{t('لا يوجد طلاب يطابقون هذا البحث.', 'No students match this search.')}</Empty> : <>
          <div className="cleanup-bar">
            <Badge tone="slate">{t(`المطابق: ${found.total}`, `Matching: ${found.total}`)}</Badge>
            <Badge tone={selectedCount ? 'red' : 'slate'}>{t(`المحدد: ${selectedCount}`, `Selected: ${selectedCount}`)}</Badge>
            {!allMatching && found.total > rows.length && <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { setAllMatching(true); setPicked(new Set()); setExcluded(new Set()); setPreview(null); }}>{t(`تحديد كل المطابقين (${found.total})`, `Select all ${found.total} matching`)}</button>}
            {(allMatching || picked.size > 0) && <button type="button" className="kx-btn is-small" disabled={busy} onClick={clearSelection}>{t('إلغاء التحديد', 'Clear selection')}</button>}
          </div>
          {allMatching && <p className="cleanup-meta">{t('كل الطلاب المطابقين محددون، وليس الظاهرين هنا فقط. أزل العلامة عمّن تريد إبقاءه.', 'Every matching student is selected, not only those shown here. Untick anyone you want to keep.')}</p>}
          <div className="kx-table-wrap"><table className="kx-table cleanup-table"><thead><tr>
            <th><input type="checkbox" aria-label={t('تحديد هذه الصفحة', 'Select this page')} checked={rows.length > 0 && rows.every((r) => isOn(r.id))} onChange={togglePage}/></th>
            <th>{t('الطالب', 'Student')}</th><th>{t('الصف والفصل', 'Grade and class')}</th><th>{t('أُضيف', 'Added')}</th><th>{t('السجلات', 'Records')}</th>
          </tr></thead><tbody>{rows.map((row) => <tr key={row.id} className={isOn(row.id) ? 'is-picked' : ''}>
            <td><input type="checkbox" aria-label={t('تحديد ', 'Select ') + row.name} checked={isOn(row.id)} onChange={() => toggle(row.id)}/></td>
            <td>{row.name}{!row.active && <> <Badge tone="slate">{t('مؤرشف', 'Archived')}</Badge></>}</td>
            <td>{row.grade} — {row.classroom}</td>
            <td>{fmt(row.createdAt)}<br/><small>{sourceText(row)}{row.actor ? ` — ${row.actor}` : ''}{row.file ? ` — ${row.file}` : ''}</small></td>
            <td>{row.blocked === 'fushati' ? <Badge tone="amber">{t('مرتبط بحساب مقصف (احذفه من المقاصف أولًا)', 'Linked to a cafeteria account (delete it under Cafeterias first)')}</Badge>
              : row.blocked === 'files' ? <Badge tone="amber">{t('لديه مرفقات', 'Has attached files')}</Badge>
              : row.records.cases + row.records.attendance + row.records.other === 0 ? <Badge tone="green">{t('بلا سجلات', 'No records')}</Badge>
              : <span className="cleanup-records">{row.records.cases > 0 && <Badge tone="red">{t('حالات', 'Cases')} {row.records.cases}</Badge>}{row.records.attendance > 0 && <Badge tone="red">{t('حضور', 'Attendance')} {row.records.attendance}</Badge>}{row.records.other > 0 && <Badge tone="red">{t('أخرى', 'Other')} {row.records.other}</Badge>}</span>}</td>
          </tr>)}</tbody></table></div>
          {(found.page > 0 || (found.page + 1) * found.pageSize < found.total) && <div className="kx-btn-row">
            <button type="button" className="kx-btn is-small" disabled={busy || found.page === 0} onClick={() => void search(applied, found.page - 1)}>{t('السابق', 'Previous')}</button>
            <Badge tone="slate">{t('الصفحة', 'Page')} {found.page + 1}</Badge>
            <button type="button" className="kx-btn is-small" disabled={busy || (found.page + 1) * found.pageSize >= found.total} onClick={() => void search(applied, found.page + 1)}>{t('التالي', 'Next')}</button>
          </div>}

          <h3 className="cleanup-h">{t('3. ماذا يحدث لسجلاتهم؟', '3. What happens to their records?')}</h3>
          <div className="cleanup-modes" role="radiogroup" aria-label={t('نوع الحذف', 'Kind of deletion')}>
            <label className="cleanup-mode"><input type="radio" name="cleanup-mode" checked={mode === 'empty-only'} onChange={() => { setMode('empty-only'); setPreview(null); }}/><span><b>{t('حذف الطلاب بلا سجلات فقط (الأكثر أمانًا)', 'Only students with no records (safest)')}</b><br/><small>{t('مثل طلاب أُضيفوا بالخطأ أو بملف استيراد خاطئ. من لديه حالات أو غياب يبقى كما هو.', 'For students added by mistake or by a wrong import. Anyone with cases or attendance stays as they are.')}</small></span></label>
            <label className="cleanup-mode"><input type="radio" name="cleanup-mode" checked={mode === 'with-records'} onChange={() => { setMode('with-records'); setPreview(null); }}/><span><b>{t('حذف الطلاب مع كل سجلاتهم', 'Students together with all their records')}</b><br/><small>{t('يحذف الحالات والتواصل والحضور والغياب والمتابعات وكل ما يخصهم. يمكن التراجع عنه خلال المدة المحددة.', 'Deletes their cases, contacts, attendance, follow-ups and everything else of theirs. It can be undone within the time limit.')}</small></span></label>
          </div>
          <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" data-tone="amber" disabled={busy || selectedCount === 0 || (!allMatching && picked.size > (overview?.limits.run ?? 500))} onClick={() => void review()}><Search size={18}/>{t('معاينة ما سيُحذف', 'Review what will be deleted')}</button></div>
          {!allMatching && picked.size > (overview?.limits.run ?? 500) && <p className="cleanup-meta">{t(`حدّد يدويًا حتى ${overview?.limits.run} طالب، أو استخدم "تحديد كل المطابقين".`, `Pick at most ${overview?.limits.run} by hand, or use "Select all matching".`)}</p>}
        </>}
      </>}

      {preview && overview && <div className="cleanup-preview" role="region" aria-label={t('معاينة الحذف', 'Deletion preview')}>
        <h3 className="cleanup-h">{t('4. راجع ثم أكّد', '4. Review, then confirm')}</h3>
        {preview.willDelete === 0
          ? <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t('لا يوجد طلاب قابلون للحذف في هذا الاختيار.', 'No student in this selection can be deleted.')}</Notice>
          : <Notice tone="red" icon={<Trash2 size={18}/>} title={t(`سيُحذف ${preview.willDelete} طالب`, `Students to be deleted: ${preview.willDelete}`)}>
            {preview.sample.map((s) => `${s.name} (${s.grade} ${s.classroom})`).join('، ')}{preview.willDelete > preview.sample.length ? t(' ...', ' ...') : ''}
          </Notice>}
        {preview.records.length > 0 && <>
          <p className="cleanup-meta"><b>{t(`ومعهم ${preview.withRecords} طالب لديهم سجلات، وستُحذف:`, `Students with records: ${preview.withRecords}. These records will be deleted too:`)}</b></p>
          <ul className="cleanup-list">{preview.records.map((r) => <li key={r.table}>{en ? r.en : r.ar}: <b>{r.count}</b></li>)}</ul>
        </>}
        {skippedTotal > 0 && <>
          <p className="cleanup-meta"><b>{t(`${skippedTotal} طالب لن يُحذفوا:`, `Students left as they are: ${skippedTotal}`)}</b></p>
          <ul className="cleanup-list">
            {preview.skipped.has_records > 0 && <li>{t(`${preview.skipped.has_records} لديهم سجلات (اختر "مع كل سجلاتهم" لحذفهم)`, `With records: ${preview.skipped.has_records} (choose "together with all their records" to delete them)`)}</li>}
            {preview.skipped.fushati > 0 && <li>{t(`${preview.skipped.fushati} مرتبطون بحساب مقصف. احذف حساباتهم في المقصف أولًا ثم أعد المعاينة.`, `Linked to a cafeteria account: ${preview.skipped.fushati}. Delete their cafeteria accounts first, then review again.`)} {onOpenCafeterias && <button type="button" className="kx-btn is-small" onClick={onOpenCafeterias}>{t('فتح المقاصف', 'Open Cafeterias')}</button>}</li>}
            {preview.skipped.files > 0 && <li>{t(`${preview.skipped.files} لديهم مرفقات لا يمكن استعادتها (احذف المرفقات أولًا من قسم "السجلات")`, `With attached files that could not be restored: ${preview.skipped.files} (delete the attachments first from "Records")`)}</li>}
            {preview.skipped.too_large > 0 && <li>{t(`${preview.skipped.too_large} لديهم سجلات كثيرة جدًا (احذفهم من قسم "السجلات" أو أرشفهم)`, `With too many records: ${preview.skipped.too_large} (delete them from "Records" or archive them)`)}</li>}
          </ul>
        </>}
        {preview.later > 0 && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t(`الحد في كل عملية ${overview.limits.run} طالب. سيبقى ${preview.later} طالب في الاختيار؛ كرّر الحذف بعد انتهاء هذه العملية.`, `One run deletes at most ${overview.limits.run} students. Still selected after this run: ${preview.later}. Run the deletion again afterwards.`)}</Notice>}
        {preview.willDelete > 0 && <div className="kx-btn-row">
          <TypeToConfirm small={false} label={t(`احذف ${preview.willDelete} طالب`, `Delete ${preview.willDelete} student(s)`)} icon={<Trash2 size={18}/>} disabled={busy} expected={overview.school.code}
            message={t('للتأكيد اكتب رمز المدرسة حرفيًا:', "To confirm, type the school's code exactly:")} confirmLabel={t('احذف الآن', 'Delete now')} cancelLabel={t('إلغاء', 'Cancel')} onConfirm={() => void remove()}/>
        </div>}
      </div>}
    </Card>

    <Card tone="green" icon={<RotateCcw size={18}/>} title={t('المحذوفات الأخيرة', 'Recently deleted')} description={t(`تُحفظ نسخة كل حذف ${overview?.limits.days ?? 30} يومًا. الاستعادة تُعيد الطلاب مع سجلاتهم.`, `A copy of each deletion is kept for ${overview?.limits.days ?? 30} days. Restoring brings the students back with their records.`)}>
      {!overview || overview.trash.length === 0 ? <Empty icon={<RotateCcw size={18}/>}>{t('لا توجد عمليات حذف يمكن التراجع عنها.', 'There is no deletion that can be undone.')}</Empty>
        : <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الوقت', 'When')}</th><th>{t('الطلاب', 'Students')}</th><th>{t('بواسطة', 'By')}</th><th>{t('تنتهي', 'Expires')}</th><th>{t('الإجراء', 'Action')}</th></tr></thead><tbody>
          {overview.trash.map((run) => <tr key={run.id}>
            <td>{fmt(run.at)}</td>
            <td><b>{run.count}</b> — {run.names.join('، ')}{run.count > run.names.length ? ' ...' : ''}</td>
            <td dir="ltr">{run.by}</td><td>{fmt(run.expiresAt)}</td>
            <td><button type="button" className="kx-btn is-small is-soft" data-tone="green" disabled={busy} onClick={() => void restore(run.id)}><RotateCcw size={16}/>{t('استعادة', 'Restore')}</button></td>
          </tr>)}
        </tbody></table></div>}
    </Card>
  </div>;
}
