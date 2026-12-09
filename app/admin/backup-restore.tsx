'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Check, TriangleAlert, Upload, X} from 'lucide-react';
import '../ui/kx.css';
import './backup-restore.css';
import {Badge, Card, Notice, TypeToConfirm} from '../ui/kx';
import {
  PROBLEM_TEXT, RESTORE_LIMITS, SECTIONS, SECTION_BY_KEY, WHY_TEXT, isComplete, isFill, parseBackup, planChunks, sweep,
  type CheckResult, type Chunk, type Parsed, type Problem,
} from '../../lib/backup-restore';

// Bringing a backup file back into a school from the administrator console (docs/BACKUP-RESTORE.md). The file is read and checked here, then sent
// to the server in small parts; the server compares every part with the school before writing it, and after the last part the whole file is
// compared again, record by record. Nothing here decides what is written: the server does, and it never replaces a record the school has.

type Overview = {school: {name: string; code: string}; counts: Record<string, number>; storage: boolean};
type Loaded = {name: string; size: number; parsed: Parsed | null; problems: Problem[]; problemCount: number};
type Phase = 'idle' | 'checking' | 'checked' | 'restoring' | 'verifying' | 'done';
type Report = {sections: Record<string, CheckResult>; map: Record<string, string>};
type Run = {id: string; cursor: number};
type Say = (ar: string, english: string) => string;

const LISTED = 50;

/** The page: picks the school and the file, then hands over to a screen that starts clean whenever either changes. */
export default function BackupRestore({language, schools}: {language: 'ar' | 'en'; schools: {id: string; name: string}[]}) {
  const en = language === 'en';
  const t: Say = (ar, english) => (en ? english : ar);
  const [chosen, setChosen] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const [version, setVersion] = useState(0);
  const schoolId = chosen === 'default' || schools.some((s) => s.id === chosen) ? chosen : schools[0]?.id ?? 'default';

  async function pick(file: File | undefined) {
    if (!file) return;
    setReadError(''); setLoaded(null); setVersion((n) => n + 1);
    if (file.size > RESTORE_LIMITS.file) { setReadError(t(`الملف أكبر من ${Math.round(RESTORE_LIMITS.file / 1_000_000)} ميغابايت.`, `The file is larger than ${Math.round(RESTORE_LIMITS.file / 1_000_000)} MB.`)); return; }
    setReading(true);
    try {
      const result = parseBackup(await file.text());
      setLoaded({name: file.name, size: file.size, parsed: result.ok ? result.file : null, problems: result.problems, problemCount: result.problemCount});
    } catch { setReadError(t('تعذرت قراءة الملف.', 'The file could not be read.')); } finally { setReading(false); }
  }

  return <div className="restore">
    <Notice tone="amber" icon={<TriangleAlert size={18}/>} title={t('كيف تعمل الاستعادة', 'How the restore works')}>
      {t('تُضاف سجلات الملف إلى المدرسة المختارة كما هي بمعرّفاتها وأوقاتها، دون تعديل أو حذف أي سجل موجود. قبل البدء تُفحص كل السجلات، وبعد الانتهاء تُقارن كل سجل بالملف مرة أخرى. إن تعذّر كتابة سجل بدقة لا تبدأ الاستعادة أصلًا.',
        'The records of the file are added to the chosen school exactly as they are, with their ids and times, without changing or deleting any record the school already has. Every record is checked first, and compared with the file again at the end. If a record cannot be written exactly, the restore does not start.')}
    </Notice>
    <Card tone="violet" icon={<Upload size={18}/>} title={t('استعادة نسخة احتياطية', 'Restore a backup file')} description={t('اختر المدرسة ثم ملف النسخة الاحتياطية (JSON).', 'Choose the school, then the backup file (JSON).')}>
      <div className="kx-form-grid">
        <label className="kx-field">{t('المدرسة', 'School')}
          <select className="kx-select" value={schoolId} onChange={(e) => setChosen(e.target.value)} disabled={reading}>
            <option value="default">{t('أرشيف MAIN القديم', 'Legacy MAIN records')}</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="kx-field">{t('ملف النسخة الاحتياطية', 'Backup file')}
          <input className="kx-input" type="file" accept=".json,application/json" disabled={reading} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }}/>
        </label>
      </div>
      {reading && <p className="restore-meta" role="status">{t('جارٍ قراءة الملف وفحصه...', 'Reading and checking the file...')}</p>}
      {readError && <Notice tone="red" icon={<X size={18}/>} role="alert">{readError}</Notice>}
      {loaded && !loaded.parsed && <>
        <Notice tone="red" icon={<X size={18}/>} role="alert" title={t('لا يمكن استعادة هذا الملف', 'This file cannot be restored')}>{t('لم يُكتب شيء. هذه هي الأسباب:', 'Nothing was written. These are the reasons:')}</Notice>
        <ul className="restore-list">{loaded.problems.map((p, i) => <li key={i}>{en ? PROBLEM_TEXT[p.code].en : PROBLEM_TEXT[p.code].ar}{p.section ? ` ${en ? SECTION_BY_KEY.get(p.section)?.en ?? p.section : SECTION_BY_KEY.get(p.section)?.ar ?? p.section}` : ''}{p.detail ? ` ${p.detail}` : ''}{p.id ? ` (${p.id})` : ''}</li>)}</ul>
        {loaded.problemCount > loaded.problems.length && <p className="restore-meta">{t(`وغيرها: ${loaded.problemCount - loaded.problems.length}`, `And more: ${loaded.problemCount - loaded.problems.length}`)}</p>}
      </>}
    </Card>
    {loaded?.parsed && <Run key={`${schoolId}:${version}`} language={language} schoolId={schoolId} loaded={loaded} parsed={loaded.parsed}/>}
  </div>;
}

function Run({language, schoolId, loaded, parsed}: {language: 'ar' | 'en'; schoolId: string; loaded: Loaded; parsed: Parsed}) {
  const en = language === 'en';
  const t: Say = (ar, english) => (en ? english : ar);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState({done: 0, total: 0, label: ''});
  const [report, setReport] = useState<Report | null>(null);
  const [final, setFinal] = useState<Report | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState('');
  const stop = useRef(false);
  const chunks = useMemo(() => planChunks(parsed), [parsed]);
  const fileIds = useMemo(() => (parsed.sections.students ?? []).map((row) => String(row.id)), [parsed]);
  const busy = phase === 'checking' || phase === 'restoring' || phase === 'verifying';

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const response = await fetch('/api/admin/restore', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'overview', schoolId})});
        const data = (await response.json().catch(() => ({}))) as Overview & {error?: string};
        if (!response.ok) throw new Error(data.error || 'error');
        if (live) setOverview(data);
      } catch (e) { if (live) setError(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { live = false; };
  }, [schoolId]);

  async function send<T>(body: Record<string, unknown>): Promise<T> {
    const response = await fetch('/api/admin/restore', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...body, schoolId})});
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : t('تعذر تنفيذ العملية.', 'The operation could not be completed.'));
    return data as T;
  }
  const post = (body: Record<string, unknown>) => send<{result: CheckResult}>(body);
  const label = (chunk: Chunk) => `${en ? SECTION_BY_KEY.get(chunk.section)?.en : SECTION_BY_KEY.get(chunk.section)?.ar} ${chunk.part}/${chunk.parts}`;

  /** Compares the whole file with the school, part by part. Writes nothing. */
  async function compare(next: Phase): Promise<Report | null> {
    const swept = await sweep({op: 'check', chunks, fileIds, post, progress: (i, chunk) => setProgress({done: i, total: chunks.length, label: label(chunk)}), stop: () => stop.current});
    if (swept.stopped) return null;
    setProgress({done: chunks.length, total: chunks.length, label: ''});
    setPhase(next);
    return {sections: swept.sections, map: swept.map};
  }

  async function check() {
    stop.current = false; setError(''); setFinal(null); setReport(null); setRun(null); setPhase('checking');
    try { const done = await compare('checked'); if (done) setReport(done); else setPhase('idle'); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setPhase('idle'); }
  }

  async function restore(resume: Run | null) {
    if (!report || !overview) return;
    stop.current = false; setError(''); setFinal(null); setPhase('restoring');
    let current = resume;
    try {
      if (!current) {
        const begun = await send<{runId: string}>({op: 'begin', confirmCode: overview.school.code, file: {name: loaded.name, exportedAt: parsed.exportedAt, total: parsed.total}});
        current = {id: begun.runId, cursor: 0};
        setRun(current);
      }
      const id = current.id;
      const swept = await sweep({
        op: 'apply', chunks, fileIds, post, extra: {runId: id}, map: report.map, from: current.cursor,
        progress: (i, chunk) => setProgress({done: i, total: chunks.length, label: label(chunk)}),
        done: (next) => { current = {id, cursor: next}; setRun(current); }, stop: () => stop.current,
      });
      if (swept.stopped) { setPhase('checked'); return; }
      await send({op: 'finish', runId: id});
      setPhase('verifying');
      const rechecked = await compare('done');
      if (rechecked) setFinal(rechecked); else setPhase('checked');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase('checked');
    }
  }

  const sum = (r: Report | null, pick: (x: CheckResult) => number) => (r ? Object.values(r.sections).reduce((n, x) => n + pick(x), 0) : 0);
  const toAdd = sum(report, (x) => x.missing);
  const stuck = sum(report, (x) => x.issueCount);
  const cannot = (r: Report | null) => Object.values(r?.sections ?? {}).filter((x) => x.issueCount > 0 || x.missing > 0);
  const verified = final && Object.values(final.sections).every(isComplete);
  const fmt = (iso: string) => (iso ? new Date(iso).toLocaleString(en ? 'en-GB' : 'ar-SA', {dateStyle: 'short', timeStyle: 'short'}) : '—');
  const nameOf = (key: string) => (en ? SECTION_BY_KEY.get(key)?.en : SECTION_BY_KEY.get(key)?.ar) ?? key;

  return <Card tone="blue" icon={<Check size={18}/>} title={t('الملف المختار', 'The chosen file')} description={`${loaded.name} — ${Math.round(loaded.size / 1024).toLocaleString(en ? 'en-GB' : 'ar-SA')} KB`}>
    <p className="restore-meta">{t(`تاريخ النسخة: ${fmt(parsed.exportedAt)} — إجمالي السجلات: ${parsed.total}`, `Backup made: ${fmt(parsed.exportedAt)} — records in all: ${parsed.total}`)}</p>
    {overview && <p className="restore-meta">{t(`المدرسة: ${overview.school.name}. فيها الآن ${overview.counts.students ?? 0} طالب و${overview.counts.cases ?? 0} حالة و${overview.counts.attendance ?? 0} سجل حضور.`,
      `School: ${overview.school.name}. It has ${overview.counts.students ?? 0} students, ${overview.counts.cases ?? 0} cases and ${overview.counts.attendance ?? 0} attendance records now.`)}</p>}
    {overview && (overview.counts.students ?? 0) > 0 && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>
      {t('في المدرسة طلاب بالفعل. الطالب في الملف الذي يطابق اسمه وصفّه وفصله طالبًا واحدًا فقط عند المدرسة تُربط سجلاته بذلك الطالب؛ ومن لا يطابق أو يلتبس يُضاف طالبًا جديدًا ويظهر في القائمة أدناه لتراجعه. لا يُغيَّر أي طالب موجود.',
        'The school already has students. A student of the file whose name, grade and class match exactly one student of the school gets their records linked to that student. Anyone who does not match, or matches more than one, is added as a new student and listed below for you to review. No existing student is changed.')}
    </Notice>}
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}

    <div className="kx-table-wrap"><table className="kx-table restore-table"><thead><tr>
      <th>{t('القسم', 'Section')}</th><th>{t('في الملف', 'In the file')}</th><th>{t('عند المدرسة الآن', 'In the school now')}</th>
      {report && <><th>{t('مطابق', 'Identical')}</th><th>{t('سيُضاف', 'To add')}</th><th>{t('لا يمكن', 'Cannot')}</th></>}
      {final && <th>{t('بعد الاستعادة', 'After the restore')}</th>}
    </tr></thead><tbody>
      {SECTIONS.filter((s) => parsed.sections[s.key]?.length).map((s) => {
        const r = report?.sections[s.key], f = final?.sections[s.key];
        return <tr key={s.key}>
          <td>{en ? s.en : s.ar}{s.care && <> <Badge tone="slate">{t('رعاية', 'Care')}</Badge></>}</td>
          <td>{parsed.sections[s.key].length}</td><td>{overview?.counts[s.key] ?? '…'}</td>
          {report && <>
            <td>{r ? (s.key === 'students' && r.students ? r.same + r.students.mapped.length : r.same + (isFill(s) ? r.kept : 0)) : '—'}</td>
            <td>{r?.missing ?? '—'}</td>
            <td>{r ? (r.issueCount > 0 ? <Badge tone="red">{r.issueCount}</Badge> : 0) : '—'}</td>
          </>}
          {final && <td>{f ? (isComplete(f) ? <Badge tone="green">{t('مطابق', 'Identical')}</Badge> : <Badge tone="red">{t('يوجد اختلاف', 'Differences')}</Badge>) : '—'}</td>}
        </tr>;
      })}
    </tbody></table></div>

    {busy && <div className="restore-progress" role="status" aria-live="polite">
      <progress max={Math.max(1, progress.total)} value={progress.done}/>
      <span>{phase === 'checking' ? t('فحص الملف مع المدرسة', 'Checking the file against the school') : phase === 'restoring' ? t('كتابة السجلات', 'Writing the records') : t('مقارنة كل سجل بالملف', 'Comparing every record with the file')}: {progress.label} ({progress.done}/{progress.total})</span>
      {phase !== 'verifying' && <button type="button" className="kx-btn is-small" onClick={() => { stop.current = true; }}>{t('إيقاف', 'Stop')}</button>}
    </div>}

    {(phase === 'idle' || (phase === 'checked' && !run)) && <div className="kx-btn-row">
      <button type="button" className="kx-btn is-solid" data-tone="blue" disabled={busy || !overview} onClick={() => void check()}><Check size={18}/>{report ? t('أعد الفحص', 'Check again') : t('افحص الملف مع المدرسة', 'Check the file against the school')}</button>
    </div>}

    {report && !final && <Findings report={report} en={en} t={t} nameOf={nameOf}/>}

    {report && phase === 'checked' && !run && stuck > 0 && <Notice tone="red" icon={<X size={18}/>} role="alert" title={t('لن تبدأ الاستعادة', 'The restore will not start')}>
      {t(`${stuck} سجل لا يمكن كتابته كما هو في هذه المدرسة. اختر مدرسة فارغة، أو عالج التعارض أولًا، ثم أعد الفحص.`, `${stuck} record(s) cannot be written exactly as they are in this school. Choose an empty school, or deal with the conflict first, then check again.`)}
    </Notice>}
    {report && phase === 'checked' && !run && stuck === 0 && toAdd === 0 && <Notice tone="green" icon={<Check size={18}/>} role="status">
      {t('المدرسة تحتوي كل سجلات هذا الملف كما هي. لا شيء يُضاف.', 'The school already holds every record of this file exactly. Nothing is added.')}
    </Notice>}
    {report && phase === 'checked' && !run && stuck === 0 && toAdd > 0 && overview && <div className="kx-btn-row">
      <TypeToConfirm small={false} tone="violet" label={t(`استعادة ${toAdd} سجل`, `Restore ${toAdd} record(s)`)} icon={<Upload size={18}/>} disabled={busy} expected={overview.school.code}
        message={t('للتأكيد اكتب رمز المدرسة حرفيًا:', "To confirm, type the school's code exactly:")} confirmLabel={t('ابدأ الاستعادة', 'Start the restore')} cancelLabel={t('إلغاء', 'Cancel')} onConfirm={() => void restore(null)}/>
    </div>}
    {run && phase === 'checked' && <Notice tone="amber" icon={<TriangleAlert size={18}/>} title={t('الاستعادة لم تكتمل', 'The restore is not finished')}>
      {t(`كُتب ${run.cursor} جزءًا من ${chunks.length}. المتابعة آمنة: ما كُتب لا يُكرَّر ولا يُغيَّر.`, `${run.cursor} of ${chunks.length} parts were written. Continuing is safe: what was written is never repeated or changed.`)}
    </Notice>}
    {run && phase === 'checked' && <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" data-tone="violet" disabled={busy} onClick={() => void restore(run)}>{t('تابع الاستعادة', 'Continue the restore')}</button></div>}

    {final && verified && <>
      <Notice tone="green" icon={<Check size={18}/>} role="status" title={t('تمت الاستعادة وتحققنا منها', 'Restored and verified')}>
        {t(`قورن كل سجل من سجلات الملف (${parsed.total}) بما في المدرسة الآن، ووُجد مطابقًا. الإعدادات الموجودة سابقًا بقيت كما هي.`, `All ${parsed.total} records of the file were compared with what the school holds now, and every one is identical. Settings the school already had were kept.`)}
      </Notice>
      <Findings report={final} en={en} t={t} nameOf={nameOf} compact/>
    </>}
    {final && !verified && <>
      <Notice tone="red" icon={<X size={18}/>} role="alert" title={t('بعد الاستعادة وُجدت اختلافات', 'Differences were found after the restore')}>{t('هذه الأقسام فيها سجلات ناقصة أو مختلفة عن الملف:', 'These sections have records that are missing or different from the file:')}</Notice>
      <ul className="restore-list">{cannot(final).map((x) => <li key={x.section}><b>{nameOf(x.section)}</b>: {t(`ناقص ${x.missing}`, `missing ${x.missing}`)}{x.issues.map((i) => ` — ${i.id}: ${en ? WHY_TEXT[i.why].en : WHY_TEXT[i.why].ar}${i.fields?.length ? ' (' + i.fields.join(', ') + ')' : ''}`).join('')}</li>)}</ul>
    </>}
  </Card>;
}

/** What the check found beyond the counts: students linked to the school's own, students to review, what cannot be written, files. */
function Findings({report, en, t, nameOf, compact = false}: {report: Report; en: boolean; t: Say; nameOf: (key: string) => string; compact?: boolean}) {
  const students = report.sections.students?.students;
  const evidence = report.sections.schoolEvidence?.files;
  const problems = Object.values(report.sections).filter((x) => x.issues.length > 0);
  const more = (n: number, shown = LISTED) => (n > shown ? <p className="restore-meta">{t(`وغيرهم: ${n - shown}`, `And more: ${n - shown}`)}</p> : null);
  return <div className="restore-findings">
    {students && students.mapped.length > 0 && <details open={!compact}><summary>{t(`طلاب رُبطت سجلاتهم بطلاب المدرسة الحاليين (${students.mapped.length})`, `Students linked to the school’s own students (${students.mapped.length})`)}</summary>
      <ul className="restore-list">{students.mapped.slice(0, LISTED).map((m) => <li key={m.id}>{m.name}</li>)}</ul>{more(students.mapped.length)}</details>}
    {students && students.ambiguous.length > 0 && <details open><summary>{t(`طلاب التبس تطابقهم فأُضيفوا طلابًا جددًا — راجعهم (${students.ambiguous.length})`, `Students whose match was not clear, added as new students — please review (${students.ambiguous.length})`)}</summary>
      <ul className="restore-list">{students.ambiguous.slice(0, LISTED).map((a) => <li key={a.id}>{a.name} — {a.grade} {a.classroom} — {a.why === 'several_in_file' ? t('أكثر من طالب في الملف بالاسم والصف والفصل نفسها', 'more than one student in the file has the same name, grade and class') : t('أكثر من طالب في المدرسة بالاسم والصف والفصل نفسها', 'more than one student in the school has the same name, grade and class')}</li>)}</ul>{more(students.ambiguous.length)}</details>}
    {students && students.sameName.length > 0 && <details><summary>{t(`طلاب بالاسم نفسه عند المدرسة في صف أو فصل آخر — قد يكونون مكررين (${students.sameName.length})`, `Students with the same name in another grade or class at the school — possible duplicates (${students.sameName.length})`)}</summary>
      <ul className="restore-list">{students.sameName.slice(0, LISTED).map((s) => <li key={s.id}>{s.name} — {t('الملف', 'file')}: {s.grade} {s.classroom} — {t('المدرسة', 'school')}: {s.otherGrade} {s.otherClassroom}</li>)}</ul></details>}
    {Object.values(report.sections).some((x) => x.kept > 0) && <p className="restore-meta">{t('إعدادات موجودة عند المدرسة بقيمة أخرى بقيت كما هي (لا تُستبدل).', 'Settings the school already has with another value were kept (never replaced).')}</p>}
    {evidence && <p className="restore-meta">{t(`شواهد لها ملفات مرفقة: ${evidence.found} موجودة في التخزين و${evidence.absent} غير موجودة${evidence.unchecked ? ` و${evidence.unchecked} لم تُفحص` : ''}. ملفات الشواهد لا تُحفظ داخل النسخة الاحتياطية؛ تُستعاد بياناتها وتظهر الملفات فقط إن كانت ما تزال في التخزين.`,
      `Evidence with an attached file: ${evidence.found} in storage, ${evidence.absent} not in storage${evidence.unchecked ? `, ${evidence.unchecked} not checked` : ''}. Evidence files are not inside the backup file; their records are restored and the files show only if they are still in storage.`)}</p>}
    {evidence === null && <p className="restore-meta">{t('تعذّر فحص وجود ملفات الشواهد في التخزين.', 'The storage could not be asked whether the evidence files are there.')}</p>}
    {!compact && problems.map((x) => <details key={x.section} open><summary>{t(`${nameOf(x.section)}: سجلات لا يمكن كتابتها (${x.issueCount})`, `${nameOf(x.section)}: records that cannot be written (${x.issueCount})`)}</summary>
      <ul className="restore-list">{x.issues.map((i) => <li key={i.id}><code dir="ltr">{i.id}</code> — {en ? WHY_TEXT[i.why].en : WHY_TEXT[i.why].ar}{i.fields?.length ? ` (${i.fields.join(', ')})` : ''}</li>)}</ul>{more(x.issueCount, x.issues.length)}</details>)}
  </div>;
}
