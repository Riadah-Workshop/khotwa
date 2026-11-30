'use client';
import {Fragment, useCallback, useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {Bell, Check, Eye, EyeOff, RefreshCw, Send, Trash2, Users, X} from 'lucide-react';
import '../ui/kx.css';
import './inbox.css';
import {Badge, Card, ConfirmButton, Empty, Notice} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {LIMITS, STUDENT_CATEGORIES} from '../../lib/notifications';
import {parentPhone} from '../../lib/parent-view';
import {CategoryPicker, PriorityToggle, TextFields} from './compose-fields';
import {CATEGORY_TONE, SUGGESTED_TITLE, categoryLabel, formatWhen} from './inbox-ui';
import type {Language} from './inbox-ui';

export type ComposerStudent = {id: string; name: string; grade: string; classroom: string; phone: string; active: number};
type Skipped = {studentId: string; name: string; reason: 'not_found' | 'inactive' | 'no_phone' | 'duplicate'};
type Result = {sent: number; withoutAccount: number; skipped: Skipped[]};
type Sent = {id: string; category: string; priority: string; title: string; preview: string; studentId: string; studentName: string; senderName: string; createdAt: string; withdrawn: boolean; read: boolean; parentHasAccount: boolean};

/**
 * Student Affairs writes to the parents of chosen students: pick the students, the kind of notice, write it, send.
 * The parent finds it in the inbox of the app and the website and opens it to read everything.
 * Below the form: what was sent, who read it, and a way to take one back.
 */
export default function StudentComposer({students, language = 'ar'}: {students: ComposerStudent[]; language?: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const rtl = language === 'ar';
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [grade, setGrade] = useState('');
  const [classroom, setClassroom] = useState('');
  const [category, setCategory] = useState<string>('general');
  const [priority, setPriority] = useState<'normal' | 'important'>('normal');
  const [title, setTitle] = useState(SUGGESTED_TITLE.general[language]);
  const [titleSuggested, setTitleSuggested] = useState(true);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [history, setHistory] = useState<Sent[] | null>(null);
  const [opened, setOpened] = useState<{id: string; body: string} | null>(null);

  const active = useMemo(() => students.filter((student) => student.active).sort((a, b) => a.name.localeCompare(b.name, 'ar')), [students]);
  const grades = useMemo(() => [...new Set(active.map((student) => student.grade))], [active]);
  const classes = useMemo(() => [...new Set(active.filter((student) => !grade || student.grade === grade).map((student) => student.classroom))], [active, grade]);
  const visible = active.filter((student) => (!grade || student.grade === grade) && (!classroom || student.classroom === classroom) && student.name.includes(query.trim()));
  const chosen = new Set(picked);
  const reachable = active.filter((student) => chosen.has(student.id) && parentPhone(student.phone)).length;
  const noPhone = picked.length - reachable;
  const tooMany = picked.length > LIMITS.students;
  const ready = picked.length > 0 && !tooMany && title.trim().length >= LIMITS.title.min && body.trim().length >= LIMITS.body.min;

  const loadHistory = useCallback(async () => {
    try {
      const answer = await requestApi('/api/inbox?sent=student');
      setHistory(Array.isArray(answer.items) ? answer.items : []);
    } catch { setHistory((current) => current ?? []); }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void loadHistory(); }, 0);
    return () => clearTimeout(first);
  }, [loadHistory]);

  function choose(id: string) { setResult(null); setPicked((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id])); }
  function chooseShown() { setResult(null); setPicked((current) => [...new Set([...current, ...visible.map((student) => student.id)])]); }
  function pickCategory(id: string) {
    setCategory(id);
    // The suggested title follows the category until Student Affairs writes his own.
    if (titleSuggested || !title.trim()) { setTitle(SUGGESTED_TITLE[id]?.[language] ?? ''); setTitleSuggested(true); }
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    // Enter inside a field must not send to many parents at once: that goes through the "are you sure" button.
    if (event && picked.length > 1) return;
    if (!ready || sending) return;
    setSending(true); setError(''); setResult(null);
    try {
      const answer = await requestApi('/api/inbox', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'send-student', data: {studentIds: picked, category, priority, title, body}})});
      setResult({sent: answer.sent ?? 0, withoutAccount: answer.withoutAccount ?? 0, skipped: Array.isArray(answer.skipped) ? answer.skipped : []});
      if ((answer.sent ?? 0) > 0) { setPicked([]); setBody(''); setPriority('normal'); }
      void loadHistory();
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : t('تعذر الإرسال', 'Could not send'));
    } finally {
      setSending(false);
    }
  }

  async function withdraw(id: string) {
    setError('');
    try {
      await requestApi('/api/inbox', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'withdraw', data: {id}})});
      void loadHistory();
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : t('تعذر السحب', 'Could not withdraw'));
    }
  }

  async function toggle(id: string) {
    if (opened?.id === id) { setOpened(null); return; }
    try {
      const answer = await requestApi(`/api/inbox?id=${encodeURIComponent(id)}`);
      setOpened({id, body: String(answer.item?.body ?? '')});
    } catch { setOpened(null); }
  }

  const reasonLabel = (reason: Skipped['reason']) => ({
    not_found: t('غير موجود', 'not found'), inactive: t('الطالب غير نشط', 'inactive student'), no_phone: t('لا يوجد رقم جوال صالح لولي الأمر', 'no valid parent mobile number'), duplicate: t('أُرسل الإشعار نفسه قبل لحظات', 'the same notice was just sent'),
  })[reason];

  return <div className="kx-scope ibx" data-accent="teal" dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    <Card tone="teal" icon={<Bell size={18}/>} title={t('إشعار لأولياء الأمور', 'Notify parents')} description={t('اختر الطلاب ونوع الإشعار واكتب النص. يصل لولي الأمر داخل التطبيق والموقع، ويفتحه ليرى التفاصيل كاملة.', 'Choose the students and the kind of notice, then write it. The parent gets it inside the app and the website and opens it to read everything.')}>
      <form className="ibx-compose" onSubmit={send}>
        <div className="ibx-section">
          <h3>{t('الطلاب', 'Students')} <Badge tone={picked.length ? 'teal' : 'slate'}>{picked.length}</Badge></h3>
          <div className="ibx-form-two">
            <label className="kx-field">{t('بحث بالاسم', 'Search by name')}<input className="kx-input" value={query} onChange={(event) => setQuery(event.target.value)}/></label>
            <div className="ibx-form-two">
              <label className="kx-field">{t('الصف', 'Grade')}<select className="kx-select" value={grade} onChange={(event) => { setGrade(event.target.value); setClassroom(''); }}><option value="">{t('الكل', 'All')}</option>{grades.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
              <label className="kx-field">{t('الفصل', 'Class')}<select className="kx-select" value={classroom} onChange={(event) => setClassroom(event.target.value)}><option value="">{t('الكل', 'All')}</option>{classes.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            </div>
          </div>
          <div className="kx-btn-row">
            <button type="button" className="kx-btn is-small" onClick={chooseShown} disabled={!visible.length}><Users size={16}/>{t(`تحديد الظاهر (${visible.length})`, `Select shown (${visible.length})`)}</button>
            <button type="button" className="kx-btn is-small" onClick={() => { setPicked([]); setResult(null); }} disabled={!picked.length}><X size={16}/>{t('إلغاء التحديد', 'Clear')}</button>
          </div>
          {visible.length === 0
            ? <Empty icon={<Users size={24}/>}>{t('لا يوجد طلاب مطابقون', 'No matching students')}</Empty>
            : <div className="ibx-students" role="group" aria-label={t('قائمة الطلاب', 'Students')}>
              {visible.slice(0, 400).map((student) => <label key={student.id} className="ibx-student">
                <input type="checkbox" checked={chosen.has(student.id)} onChange={() => choose(student.id)}/>
                <span>{student.name}</span>
                <small>{student.grade} / {student.classroom}{!parentPhone(student.phone) && <> · <b>{t('بلا رقم صالح', 'no valid number')}</b></>}</small>
              </label>)}
              {visible.length > 400 && <p className="ibx-muted">{t('تظهر أول 400 نتيجة. ضيّق البحث.', 'The first 400 are shown. Narrow the search.')}</p>}
            </div>}
          {tooMany && <Notice tone="red" icon={<X size={18}/>} role="alert">{t(`الحد الأقصى ${LIMITS.students} طالباً في المرة الواحدة`, `At most ${LIMITS.students} students at a time`)}</Notice>}
          {noPhone > 0 && !tooMany && <Notice tone="amber" icon={<Bell size={18}/>}>{t(`${noPhone} من الطلاب المحددين ليس لهم رقم جوال صالح لولي الأمر، ولن يصلهم الإشعار.`, `${noPhone} selected student(s) have no valid parent mobile number and will not get the notice.`)}</Notice>}
        </div>

        <CategoryPicker categories={STUDENT_CATEGORIES} value={category} onChange={pickCategory} language={language} legend={t('نوع الإشعار', 'Kind of notice')}/>
        <TextFields title={title} body={body} onTitle={(value) => { setTitle(value); setTitleSuggested(false); }} onBody={setBody} language={language}/>
        <PriorityToggle value={priority} onChange={setPriority} language={language}/>

        {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
        {result && <div className="ibx-result" role="status">
          <Notice tone={result.sent ? 'green' : 'amber'} icon={result.sent ? <Check size={18}/> : <Bell size={18}/>} title={result.sent ? t(`تم إرسال الإشعار إلى ${result.sent} من أولياء الأمور`, `Sent to ${result.sent} parent(s)`) : t('لم يُرسل أي إشعار', 'Nothing was sent')}>
            {result.withoutAccount > 0 && t(`${result.withoutAccount} منهم ليس لديهم حساب في التطبيق بعد؛ سيرون الإشعار حين ينشئون حسابهم. يمكنك إبلاغهم بالرسالة الجماعية.`, `${result.withoutAccount} of them have no app account yet; they will see it once they create one. You can also tell them with a group message.`)}
          </Notice>
          {result.skipped.length > 0 && <Notice tone="amber" icon={<Bell size={18}/>} title={t(`تعذر الإرسال لـ ${result.skipped.length}`, `Could not send to ${result.skipped.length}`)}>
            <span className="ibx-skipped" style={{display: 'block'}}>{result.skipped.slice(0, 20).map((entry) => <span key={entry.studentId} style={{display: 'block'}}>{entry.name || entry.studentId}: {reasonLabel(entry.reason)}</span>)}</span>
          </Notice>}
        </div>}

        <div className="kx-btn-row">
          {picked.length > 1
            ? <ConfirmButton label={t('إرسال الإشعار', 'Send notice')} icon={<Send size={18}/>} tone="teal" solid small={false} disabled={!ready || sending} message={t(`إرسال إلى ${reachable} ولي أمر؟`, `Send to ${reachable} parent(s)?`)} confirmLabel={t('نعم، أرسل', 'Yes, send')} cancelLabel={t('رجوع', 'Back')} onConfirm={() => void send()}/>
            : <button className="kx-btn is-solid" data-tone="teal" disabled={!ready || sending}><Send size={18}/>{sending ? t('جارٍ الإرسال…', 'Sending…') : t('إرسال الإشعار', 'Send notice')}</button>}
        </div>
      </form>
    </Card>

    <Card tone="slate" icon={<Eye size={18}/>} title={t('الإشعارات المرسلة', 'Sent notices')} description={t('آخر ما أرسلته المدرسة، ومن قرأه.', 'What the school sent most recently, and who has read it.')} actions={<button type="button" className="kx-btn is-small" onClick={() => void loadHistory()}><RefreshCw size={16}/>{t('تحديث', 'Refresh')}</button>}>
      {history === null
        ? <p className="ibx-muted" aria-busy="true">{t('جارٍ التحميل…', 'Loading…')}</p>
        : history.length === 0
          ? <Empty icon={<Bell size={24}/>}>{t('لم يُرسل أي إشعار بعد', 'Nothing has been sent yet')}</Empty>
          : <div className="kx-table-wrap ibx-sent"><table className="kx-table"><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('الإشعار', 'Notice')}</th><th>{t('الحالة', 'Status')}</th><th>{t('التاريخ', 'Sent')}</th><th><span className="kx-sr">{t('إجراءات', 'Actions')}</span></th></tr></thead><tbody>
            {history.map((entry) => <Fragment key={entry.id}>
              <tr>
                <td>{entry.studentName}</td>
                <td><span className="ibx-sent-title"><strong>{entry.title}</strong><small><Badge tone={CATEGORY_TONE[entry.category] || 'slate'}>{categoryLabel(entry.category, language)}</Badge></small></span></td>
                <td>{entry.withdrawn ? <Badge tone="slate">{t('مسحوب', 'Withdrawn')}</Badge> : entry.read ? <Badge tone="green" icon={<Check size={13}/>}>{t('قُرئ', 'Read')}</Badge> : entry.parentHasAccount ? <Badge tone="amber" icon={<EyeOff size={13}/>}>{t('لم يُقرأ', 'Unread')}</Badge> : <Badge tone="red">{t('بلا حساب في التطبيق', 'No app account')}</Badge>}</td>
                <td>{formatWhen(entry.createdAt, language)}</td>
                <td><span className="kx-btn-row">
                  <button type="button" className="kx-btn is-small" aria-expanded={opened?.id === entry.id} onClick={() => void toggle(entry.id)}><Eye size={15}/>{t('عرض', 'View')}</button>
                  {!entry.withdrawn && <ConfirmButton label={t('سحب', 'Withdraw')} icon={<Trash2 size={15}/>} message={t('سحب الإشعار من صندوق ولي الأمر؟', "Remove it from the parent's inbox?")} confirmLabel={t('نعم، اسحب', 'Yes, withdraw')} cancelLabel={t('رجوع', 'Back')} onConfirm={() => void withdraw(entry.id)}/>}
                </span></td>
              </tr>
              {opened?.id === entry.id && <tr><td colSpan={5}><div className="ibx-body" dir="auto">{opened.body}</div></td></tr>}
            </Fragment>)}
          </tbody></table></div>}
    </Card>
  </div>;
}
