'use client';
import {Fragment, useCallback, useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Bell, Check, Eye, Megaphone, RefreshCw, Send, Trash2, X} from 'lucide-react';
import '../ui/kx.css';
import './inbox.css';
import {Badge, Card, ConfirmButton, Empty, Notice} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {ANNOUNCEMENT_CATEGORIES, AUDIENCE_ROLES, LIMITS, ROLE_LABELS, saudiDay} from '../../lib/notifications';
import {CategoryPicker, PriorityToggle, TextFields} from './compose-fields';
import {CATEGORY_TONE, categoryLabel, formatWhen} from './inbox-ui';
import type {Language} from './inbox-ui';

export type AnnouncementSchool = {id: string; name: string; active?: boolean};
type Reach = {counts: Record<string, number>; total: number};
type Sent = {id: string; category: string; priority: string; title: string; preview: string; roles: string[]; schoolCount: number; expiresAt: string; createdAt: string; withdrawn: boolean; reads: number};

/**
 * The system administrator's announcements: one message to every account, or only to chosen kinds of account
 * (parents, school managers, Student Affairs, cafeteria administrators and agents), in every school or in chosen ones.
 * Accounts see it in their inbox, in the app and on the website. Nothing is e-mailed.
 */
export default function AnnouncementComposer({schools, language = 'ar'}: {schools: AnnouncementSchool[]; language?: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const rtl = language === 'ar';
  const [roles, setRoles] = useState<string[]>([...AUDIENCE_ROLES]);
  const [allSchools, setAllSchools] = useState(true);
  const [schoolIds, setSchoolIds] = useState<string[]>([]);
  const [category, setCategory] = useState<string>('announcement');
  const [priority, setPriority] = useState<'normal' | 'important'>('normal');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [reach, setReach] = useState<Reach | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Reach | null>(null);
  const [history, setHistory] = useState<Sent[] | null>(null);
  const [opened, setOpened] = useState<{id: string; body: string} | null>(null);

  const chosenSchools = allSchools ? [] : schoolIds;
  const schoolMissing = !allSchools && schoolIds.length === 0;
  const ready = roles.length > 0 && !schoolMissing && title.trim().length >= LIMITS.title.min && body.trim().length >= LIMITS.body.min;
  const rolesKey = roles.join(','), schoolsKey = chosenSchools.join(',');

  // How many accounts it would reach, asked again a moment after the audience changes.
  useEffect(() => {
    if (roles.length === 0 || schoolMissing) return undefined;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const answer = await requestApi(`/api/inbox?audience=1&roles=${encodeURIComponent(rolesKey)}&schools=${encodeURIComponent(schoolsKey)}`);
        if (live) setReach({counts: answer.counts ?? {}, total: answer.total ?? 0});
      } catch { if (live) setReach(null); }
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [roles.length, schoolMissing, rolesKey, schoolsKey]);

  const loadHistory = useCallback(async () => {
    try {
      const answer = await requestApi('/api/inbox?sent=announcement');
      setHistory(Array.isArray(answer.items) ? answer.items : []);
    } catch { setHistory((current) => current ?? []); }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void loadHistory(); }, 0);
    return () => clearTimeout(first);
  }, [loadHistory]);

  const toggleRole = (id: string) => { setDone(null); setRoles((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id])); };
  const toggleSchool = (id: string) => { setDone(null); setSchoolIds((current) => (current.includes(id) ? current.filter((x) => x !== id) : [...current, id])); };

  async function send(event?: FormEvent) {
    event?.preventDefault();
    // Enter inside a field never sends: an announcement goes out only through the "are you sure" button.
    if (event || !ready || sending) return;
    setSending(true); setError(''); setDone(null);
    try {
      const answer = await requestApi('/api/inbox', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'send-announcement', data: {category, priority, title, body, roles, schoolIds: chosenSchools, expiresAt}})});
      setDone({counts: answer.counts ?? {}, total: answer.total ?? 0});
      setTitle(''); setBody(''); setPriority('normal'); setExpiresAt('');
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

  const roleName = (id: string) => ROLE_LABELS[id]?.[language] ?? id;
  const today = saudiDay();

  return <div className="kx-scope ibx" data-accent="violet" dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    <Card tone="violet" icon={<Megaphone size={18}/>} title={t('إعلان لجميع الحسابات', 'Announce to all accounts')} description={t('رسالة جماعية للإعلانات والتنبيهات: لكل الحسابات أو لفئات ومدارس محددة. تصل داخل التطبيق والموقع.', 'A group message for announcements and alerts: to every account, or to chosen kinds of account and schools. It arrives inside the app and the website.')}>
      <form className="ibx-compose" onSubmit={send}>
        <div className="ibx-section" role="group" aria-label={t('من تصله الرسالة', 'Who receives it')}>
          <h3>{t('من تصله الرسالة', 'Who receives it')}</h3>
          <div className="ibx-roles">
            {AUDIENCE_ROLES.map((id) => <label key={id} className="kx-check"><input type="checkbox" checked={roles.includes(id)} onChange={() => toggleRole(id)}/>{roleName(id)}</label>)}
          </div>
          <label className="kx-check"><input type="checkbox" checked={allSchools} onChange={(event) => { setAllSchools(event.target.checked); setDone(null); }}/>{t('كل المدارس', 'Every school')}</label>
          {!allSchools && <div className="ibx-students" role="group" aria-label={t('المدارس', 'Schools')}>
            {schools.length === 0 && <p className="ibx-muted">{t('لا توجد مدارس', 'No schools')}</p>}
            {schools.map((school) => <label key={school.id} className="ibx-student"><input type="checkbox" checked={schoolIds.includes(school.id)} onChange={() => toggleSchool(school.id)}/><span>{school.name}</span>{school.active === false && <small>{t('موقوفة', 'inactive')}</small>}</label>)}
          </div>}
          {schoolMissing && <Notice tone="amber" icon={<Bell size={18}/>}>{t('اختر مدرسة واحدة على الأقل، أو اختر «كل المدارس».', 'Choose at least one school, or choose “Every school”.')}</Notice>}
          {reach && roles.length > 0 && !schoolMissing && <p className="ibx-reach" role="status">
            <span>{t('ستصل إلى', 'Reaches')} <b>{reach.total}</b> {t('حساب:', 'account(s):')}</span>
            {roles.map((id) => <span key={id}>{roleName(id)} <b>{reach.counts[id] ?? 0}</b></span>)}
          </p>}
          {roles.length === 0 && <Notice tone="amber" icon={<Bell size={18}/>}>{t('اختر فئة واحدة على الأقل.', 'Choose at least one kind of account.')}</Notice>}
        </div>

        <CategoryPicker categories={ANNOUNCEMENT_CATEGORIES} value={category} onChange={setCategory} language={language} legend={t('نوع الإعلان', 'Kind of announcement')}/>
        <TextFields title={title} body={body} onTitle={setTitle} onBody={setBody} language={language}/>
        <label className="kx-field">{t('ينتهي عرضه بعد (اختياري)', 'Stop showing after (optional)')}<input className="kx-input" type="date" dir="ltr" min={today} value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)}/><small>{t('يختفي من صناديق الوارد بعد هذا اليوم.', 'It disappears from inboxes after this day.')}</small></label>
        <PriorityToggle value={priority} onChange={setPriority} language={language}/>

        {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
        {done && <Notice tone="green" icon={<Check size={18}/>} title={t(`تم إرسال الإعلان إلى ${done.total} حساب`, `Announcement sent to ${done.total} account(s)`)}>{t('يظهر في صندوق الوارد عند كل حساب. تابع من قرأه في «الإعلانات المرسلة».', 'It appears in each account’s inbox. Follow who read it under “Sent announcements”.')}</Notice>}

        <div className="kx-btn-row">
          <ConfirmButton label={t('إرسال الإعلان', 'Send announcement')} icon={<Send size={18}/>} tone="violet" solid small={false} disabled={!ready || sending} message={reach ? t(`إرسال إلى ${reach.total} حساب؟`, `Send to ${reach.total} account(s)?`) : t('إرسال الإعلان؟', 'Send the announcement?')} confirmLabel={t('نعم، أرسل', 'Yes, send')} cancelLabel={t('رجوع', 'Back')} onConfirm={() => void send()}/>
        </div>
      </form>
    </Card>

    <Card tone="slate" icon={<Eye size={18}/>} title={t('الإعلانات المرسلة', 'Sent announcements')} description={t('آخر الإعلانات، وكم حساباً فتحها.', 'The latest announcements, and how many accounts opened them.')} actions={<button type="button" className="kx-btn is-small" onClick={() => void loadHistory()}><RefreshCw size={16}/>{t('تحديث', 'Refresh')}</button>}>
      {history === null
        ? <p className="ibx-muted" aria-busy="true">{t('جارٍ التحميل…', 'Loading…')}</p>
        : history.length === 0
          ? <Empty icon={<Megaphone size={24}/>}>{t('لم يُرسل أي إعلان بعد', 'No announcement has been sent yet')}</Empty>
          : <div className="kx-table-wrap ibx-sent"><table className="kx-table"><thead><tr><th>{t('الإعلان', 'Announcement')}</th><th>{t('الفئات', 'Audience')}</th><th>{t('قرأه', 'Read by')}</th><th>{t('التاريخ', 'Sent')}</th><th><span className="kx-sr">{t('إجراءات', 'Actions')}</span></th></tr></thead><tbody>
            {history.map((entry) => {
              const expired = entry.expiresAt !== '' && entry.expiresAt < today;
              return <Fragment key={entry.id}>
                <tr>
                  <td><span className="ibx-sent-title"><strong>{entry.title}</strong><small><Badge tone={CATEGORY_TONE[entry.category] || 'slate'}>{categoryLabel(entry.category, language)}</Badge></small></span></td>
                  <td>{entry.roles.map(roleName).join('، ')}<br/><small>{entry.schoolCount ? t(`${entry.schoolCount} مدرسة`, `${entry.schoolCount} school(s)`) : t('كل المدارس', 'Every school')}</small></td>
                  <td>{entry.withdrawn ? <Badge tone="slate">{t('مسحوب', 'Withdrawn')}</Badge> : <>{entry.reads}{expired && <> <Badge tone="slate">{t('منتهٍ', 'Ended')}</Badge></>}</>}</td>
                  <td>{formatWhen(entry.createdAt, language)}</td>
                  <td><span className="kx-btn-row">
                    <button type="button" className="kx-btn is-small" aria-expanded={opened?.id === entry.id} onClick={() => void toggle(entry.id)}><Eye size={15}/>{t('عرض', 'View')}</button>
                    {!entry.withdrawn && <ConfirmButton label={t('سحب', 'Withdraw')} icon={<Trash2 size={15}/>} message={t('سحب الإعلان من كل الصناديق؟', 'Remove it from every inbox?')} confirmLabel={t('نعم، اسحب', 'Yes, withdraw')} cancelLabel={t('رجوع', 'Back')} onConfirm={() => void withdraw(entry.id)}/>}
                  </span></td>
                </tr>
                {opened?.id === entry.id && <tr><td colSpan={5}><div className="ibx-body" dir="auto">{opened.body}</div></td></tr>}
              </Fragment>;
            })}
          </tbody></table></div>}
    </Card>
  </div>;
}
