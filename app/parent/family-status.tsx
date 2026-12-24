'use client';
// The "Family situation and custody" section of the Parent Portal («الحالة الاجتماعية وصك الحضانة»): whether the parents live together, are divorced,
// separated or one has died, who holds custody or guardianship, the deed's details, who may or may not collect the child, and the deed itself (a PDF or JPG).
// Student Affairs checks it against the deed and marks it verified, or sends it back with what is missing; the school manager can read it. Nobody else.
// lib/family-portal.ts holds the rules, app/api/parent/family the route. The server decides; the form only says what is wrong early.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, RefreshCw, Save, Scale, ShieldCheck, Trash2, TriangleAlert, X} from 'lucide-react';
import {Badge, Card, Notice} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {requestApi} from '../../lib/client-api';
import {CUSTODY_HOLDERS, CUSTODY_LABELS, FAMILY_PORTAL_LIMITS, PARENTS_LABELS, PARENTS_STATUSES, REVIEW_LABELS} from '../../lib/family-portal';
import type {CustodyHolder, ParentsStatus, ReviewStatus} from '../../lib/family-portal';
import {FamilyFiles} from './family-files';
import type {PortalFile} from './family-files';
import type {FamilyChild} from './child-info';

export type Custody = {id: string; schoolId: string; studentId: string; parentsStatus: ParentsStatus; custody: CustodyHolder; guardianName: string; deedNote: string; pickupRule: string; review: ReviewStatus; reviewNote: string; reviewedAt: string; updatedAt: string};
type Tone = 'amber' | 'green' | 'red';
const REVIEW_TONE: Record<ReviewStatus, Tone> = {submitted: 'amber', verified: 'green', needs_changes: 'red'};

/** How many of the school's requests for a change each child has waiting, keyed `${schoolId}:${studentId}`, and how many replies to his ideas (the tabs' badges). */
export function useFamilyBadges(refresh: unknown): {custody: Record<string, number>; ideas: Record<string, number>} {
  const [badges, setBadges] = useState<{custody: Record<string, number>; ideas: Record<string, number>}>({custody: {}, ideas: {}});
  useEffect(() => {
    let live = true;
    requestApi('/api/parent/family').then((answer) => {
      if (!live) return;
      const custody: Record<string, number> = {};
      const ideas: Record<string, number> = {};
      for (const item of answer.statuses as Custody[]) if (item.review === 'needs_changes') custody[`${item.schoolId}:${item.studentId}`] = 1;
      for (const item of answer.ideas as {schoolId: string; studentId: string; unread: boolean}[]) if (item.unread) ideas[`${item.schoolId}:${item.studentId}`] = (ideas[`${item.schoolId}:${item.studentId}`] ?? 0) + 1;
      setBadges({custody, ideas});
    }).catch(() => { if (live) setBadges({custody: {}, ideas: {}}); });
    return () => { live = false; };
  }, [refresh]);
  return badges;
}

export default function FamilyStatus({child, language, onChanged}: {child: FamilyChild; language: 'ar' | 'en'; onChanged?: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node: askNode} = useAsk();
  const [records, setRecords] = useState<Custody[]>([]);
  const [files, setFiles] = useState<PortalFile[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => { setTick((n) => n + 1); onChanged?.(); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');

  const [parentsStatus, setParentsStatus] = useState<ParentsStatus>('together');
  const [custody, setCustody] = useState<CustodyHolder>('both');
  const [guardianName, setGuardianName] = useState('');
  const [deedNote, setDeedNote] = useState('');
  const [pickupRule, setPickupRule] = useState('');
  // The form follows the saved record of this child (and starts again when he changes).
  const [shownId, setShownId] = useState('');

  useEffect(() => {
    let live = true;
    requestApi('/api/parent/family').then((answer) => {
      if (!live) return;
      setRecords(answer.statuses);
      setFiles(answer.files);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل البيانات', 'Could not load the information'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  const record = records.find((entry) => entry.schoolId === child.schoolId && entry.studentId === child.id) ?? null;
  // Fill the form from the saved record once per record (not on every reload, so what the parent is typing is not overwritten).
  // (React's own pattern for this: adjust the state while rendering, guarded so it happens once per record, instead of in an effect.)
  if (!loading && shownId !== (record?.id ?? '-')) {
    setShownId(record?.id ?? '-');
    setParentsStatus(record?.parentsStatus ?? 'together'); setCustody(record?.custody ?? 'both'); setGuardianName(record?.guardianName ?? '');
    setDeedNote(record?.deedNote ?? ''); setPickupRule(record?.pickupRule ?? '');
  }

  const post = (body: Record<string, unknown>) => requestApi('/api/parent/family', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function run(work: () => Promise<string>, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await work()); } catch (e) { setError(e instanceof Error ? e.message : fallback); } finally { setBusy(false); reload(); }
  }
  async function saveRecord(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const made = await post({op: 'status_save', schoolId: child.schoolId, studentId: child.id, parentsStatus, custody, guardianName, deedNote, pickupRule});
      if (made.unchanged) return t('لا يوجد تغيير في البيانات.', 'Nothing changed.');
      return record
        ? t('تم حفظ التعديل وأُرسل لوكيل شؤون الطلاب للمراجعة من جديد.', 'The change was saved and sent to Student Affairs for a new check.')
        : t('تم حفظ البيانات. أرفق الآن صورة الصك ليتحقق منها وكيل شؤون الطلاب.', 'The information was saved. Now attach the deed so Student Affairs can check it.');
    }, t('تعذر حفظ البيانات', 'Could not save the information'));
  }

  const review = record?.review;
  const needsDeed = Boolean(record) && (record!.parentsStatus === 'divorced' || record!.parentsStatus === 'separated' || record!.custody === 'guardian') && !files.some((file) => file.kind === 'custody' && file.subjectId === record!.id);

  return <div className="kx-grid">
    {askNode}
    {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

    <Card tone="violet" icon={<Scale size={18}/>} title={t(`الحالة الاجتماعية وصك الحضانة — ${child.name}`, `Family situation and custody — ${child.name}`)}
      description={t('تساعد هذه البيانات المدرسة على معرفة من يحق له استلام الطالب والتواصل بشأنه. يراها وكيل شؤون الطلاب ومدير المدرسة فقط، ولا يراها المقصف ولا السائق.', 'This helps the school know who may collect the student and who to contact about the student. Only Student Affairs and the school manager see it; the cafeteria and the driver do not.')}
      actions={<button type="button" className="kx-btn is-small" disabled={loading} onClick={reload}><RefreshCw size={13}/> {t('تحديث', 'Refresh')}</button>}>
      {record && review && <Notice tone={REVIEW_TONE[review]} icon={review === 'verified' ? <ShieldCheck size={18}/> : <TriangleAlert size={18}/>} role="status"
        title={REVIEW_LABELS[review][language]}>
        {review === 'needs_changes' && (record.reviewNote || t('عدّل البيانات أو أرفق الصك ثم احفظ.', 'Change the information or attach the deed, then save.'))}
        {review === 'submitted' && t('وصلت بياناتك إلى وكيل شؤون الطلاب وتنتظر المراجعة.', 'Your information reached Student Affairs and is waiting to be checked.')}
        {review === 'verified' && t('تحقق وكيل شؤون الطلاب من بياناتك. أي تعديل تجريه سيُراجع من جديد.', 'Student Affairs checked your information. Any change you make is checked again.')}
      </Notice>}
      <form className="kx-grid" onSubmit={saveRecord}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('حالة الوالدين', 'The parents’ situation')}<select className="kx-input" value={parentsStatus} onChange={(e) => setParentsStatus(e.target.value as ParentsStatus)}>{PARENTS_STATUSES.map((v) => <option key={v} value={v}>{PARENTS_LABELS[v][language]}</option>)}</select></label>
          <label className="kx-field">{t('من يملك الحضانة أو الولاية؟', 'Who holds custody or guardianship?')}<select className="kx-input" value={custody} onChange={(e) => setCustody(e.target.value as CustodyHolder)}>{CUSTODY_HOLDERS.map((v) => <option key={v} value={v}>{CUSTODY_LABELS[v][language]}</option>)}</select></label>
          {custody === 'guardian' && <label className="kx-field">{t('اسم الوصيّ أو الولي', 'Name of the guardian')}<input className="kx-input" required minLength={FAMILY_PORTAL_LIMITS.guardianName.min} maxLength={FAMILY_PORTAL_LIMITS.guardianName.max} value={guardianName} onChange={(e) => setGuardianName(e.target.value)}/></label>}
          <label className="kx-field">{t('بيانات الصك (اختياري)', 'The deed’s details (optional)')}<input className="kx-input" maxLength={FAMILY_PORTAL_LIMITS.deedNote.max} value={deedNote} onChange={(e) => setDeedNote(e.target.value)} placeholder={t('رقم الصك وجهة الإصدار وتاريخه', 'Deed number, the court and the date')}/></label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('من يحق له استلام الطالب؟ ومن لا يحق؟ (اختياري)', 'Who may collect the student, and who may not? (optional)')}
            <textarea className="kx-input" rows={3} maxLength={FAMILY_PORTAL_LIMITS.pickupRule.max} value={pickupRule} onChange={(e) => setPickupRule(e.target.value)}
              placeholder={t('مثال: الأم والجدة فقط. لا يُسلَّم الطالب للأب إلا بموافقة كتابية.', 'For example: the mother and the grandmother only. Do not hand him to the father without written consent.')}/>
          </label>
        </div>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="violet" disabled={busy || loading || (custody === 'guardian' && guardianName.trim().length < FAMILY_PORTAL_LIMITS.guardianName.min)}><Save size={18}/> {record ? t('حفظ التعديل', 'Save the change') : t('حفظ البيانات', 'Save')}</button>
          {record && <button type="button" className="kx-btn" data-tone="red" disabled={busy} onClick={() => ask({
            message: t('سيُحذف سجل الحالة الاجتماعية والحضانة وصورة الصك المرفقة. هل تريد المتابعة؟', 'The family record and the attached deed will be deleted. Do you want to go on?'),
            yes: t('حذف السجل', 'Delete the record'), no: t('إلغاء', 'Cancel'), danger: true,
            run: () => void run(async () => { await post({op: 'status_remove', id: record.id}); setShownId(''); return t('حُذف السجل.', 'The record was deleted.'); }, t('تعذر الحذف', 'Could not delete')),
          })}><Trash2 size={16}/> {t('حذف السجل', 'Delete the record')}</button>}
        </div>
      </form>
    </Card>

    <Card tone="blue" icon={<ShieldCheck size={18}/>} title={t('صك الحضانة أو الولاية', 'The custody or guardianship deed')}
      description={t('أرفق صورة الصك (PDF أو JPG حتى 2 ميجابايت). تُحفظ في مكان خاص ولا تُعرض إلا لوكيل شؤون الطلاب ومدير المدرسة.', 'Attach the deed (PDF or JPG up to 2 MB). It is kept privately and shown only to Student Affairs and the school manager.')}>
      {record
        ? <>
          {needsDeed && <Notice tone="amber" icon={<TriangleAlert size={18}/>} role="status">{t('يُنصح بإرفاق صورة الصك حتى يتمكن وكيل شؤون الطلاب من التحقق.', 'Please attach the deed so Student Affairs can check it.')}</Notice>}
          <FamilyFiles kind="custody" id={record.id} files={files} language={language} onChanged={reload}/>
        </>
        : <Notice tone="slate" icon={<Check size={18}/>} role="status">{t('احفظ البيانات أولًا ثم أرفق صورة الصك هنا.', 'Save the information first, then attach the deed here.')}</Notice>}
      {record && <Badge tone={REVIEW_TONE[record.review]}>{REVIEW_LABELS[record.review][language]}</Badge>}
    </Card>
  </div>;
}
