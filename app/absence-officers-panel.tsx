'use client';
// Student Affairs: who may be an absence officer in this school. The Agent adds a person by name and e-mail (an invitation is sent to set a password),
// switches an officer off or on, sends the invitation again, or takes the permission away. lib/absence-officer.ts holds the rules,
// app/api/absence-officers the route; the system administrator can do the same from the administrator console.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, ClipboardCheck, LockOpen, Mail, Plus, RefreshCw, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Empty, Notice, TypeToConfirm} from './ui/kx';
import type {Tone} from './ui/kx';
import {requestApi} from '../lib/client-api';
import {CUTOFF_TEXT} from '../lib/absence-officer';

type Language = 'ar' | 'en';
type Officer = {id: string; name: string; email: string; active: boolean; signInLocked?: boolean; activated: boolean; signedIn: boolean; invitation: {status: string; errorCode: string; at: string}; grantedBy: string; grantedAt: string};
type Listing = {officers: Officer[]; limit: number; legacy?: boolean};

export default function AbsenceOfficersPanel({language = 'ar', readOnly = false}: {language?: Language; readOnly?: boolean}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [tick, setTick] = useState(0);
  const [loaded, setLoaded] = useState(-1);
  const [list, setList] = useState<Listing | null>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const loading = loaded !== tick;
  const reload = () => setTick((n) => n + 1);

  useEffect(() => {
    let live = true;
    requestApi('/api/absence-officers').then((answer: Listing) => {
      if (!live) return;
      setList(answer);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : language === 'en' ? 'Could not load the absence officers' : 'تعذر تحميل مسؤولي الغياب');
    }).finally(() => {
      if (live) setLoaded(tick);
    });
    return () => { live = false; };
  }, [tick, language]);

  async function send(body: Record<string, unknown>, id: string, done: (answer: {invitationStatus?: string; lifted?: boolean}) => string) {
    setBusy(id); setError(''); setNotice('');
    try {
      const answer = await requestApi('/api/absence-officers', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
      setNotice(done(answer));
      reload();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر تنفيذ الطلب', 'The request could not be completed'));
      return false;
    } finally {
      setBusy('');
    }
  }
  const sent = (answer: {invitationStatus?: string}) => answer.invitationStatus === 'failed'
    ? t('حُفظ الحساب لكن تعذر إرسال البريد. استخدم «إعادة إرسال الدعوة» لاحقًا.', 'The account was saved but the e-mail could not be sent. Use "Send the invitation again" later.')
    : t('أُرسلت دعوة إلى بريده لتعيين كلمة المرور وتفعيل الحساب.', 'An invitation was sent to his e-mail to set a password and activate the account.');
  async function add(e: FormEvent) {
    e.preventDefault();
    if (await send({op: 'add', fullName, email}, 'add', sent)) { setFullName(''); setEmail(''); }
  }

  const state = (officer: Officer): {tone: Tone; text: string} => {
    if (!officer.active) return {tone: 'slate', text: t('موقوف', 'Switched off')};
    if (!officer.activated) return {tone: 'amber', text: officer.invitation.status === 'failed' ? t('تعذر إرسال الدعوة', 'Invitation not sent') : t('بانتظار تفعيل الحساب', 'Waiting to activate')};
    return {tone: 'green', text: officer.signedIn ? t('فعّال', 'Active') : t('مفعّل ولم يسجّل الدخول', 'Activated, not signed in yet')};
  };
  const full = !!list && list.officers.length >= list.limit;

  return <div className="kx-scope" data-accent="red" dir={language === 'en' ? 'ltr' : 'rtl'} lang={language}>
    <Card tone="red" icon={<ClipboardCheck size={18}/>} title={t('مسؤولو الغياب', 'Absence officers')}
      description={t(`مسؤول الغياب حساب لا يرى إلا قوائم فصول اليوم ليحدد الغائب والحاضر ومن حضر متأخرًا للفصول، ويستخرج قائمة نور. لا يرى أي بيانات أخرى، ويعدّل حتى الساعة ${CUTOFF_TEXT} صباحًا فقط.`, `An absence officer account sees only today's class lists to mark absent, present or late to classes, and takes the Noor list. It sees nothing else, and can change statuses only until ${CUTOFF_TEXT} a.m.`)}
      actions={<button type="button" className="kx-btn is-small" data-tone="red" onClick={reload} disabled={loading}><RefreshCw size={16}/>{t('تحديث', 'Refresh')}</button>}>
      {readOnly && <Notice tone="slate" icon={<ClipboardCheck size={18}/>}>{t('حسابك للمشاهدة فقط.', 'Your account is view-only.')}</Notice>}
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      {list?.legacy && <Notice tone="amber" icon={<ClipboardCheck size={18}/>}>{t('هذه بيانات المدرسة القديمة (MAIN) ولا تقبل حسابات جديدة. يضيف مدير النظام المدرسة أولًا.', 'This is the old MAIN data and cannot have new accounts. The system administrator adds the school first.')}</Notice>}

      {!readOnly && !list?.legacy && <form className="kx-grid" onSubmit={(e) => { void add(e); }}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('اسم مسؤول الغياب', "The officer's name")}<input className="kx-input" required minLength={3} maxLength={150} value={fullName} onChange={(e) => setFullName(e.target.value)}/></label>
          <label className="kx-field">{t('البريد الإلكتروني', 'E-mail')}<input className="kx-input" type="email" required dir="ltr" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)}/></label>
        </div>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="red" disabled={busy === 'add' || full}><Plus size={18}/>{t('إعطاء الصلاحية وإرسال دعوة', 'Give the permission and send an invitation')}</button></div>
        {full && <Notice tone="amber" icon={<ClipboardCheck size={18}/>}>{t(`بلغت المدرسة الحد الأعلى (${list?.limit}) لمسؤولي الغياب.`, `The school has reached the limit (${list?.limit}) of absence officers.`)}</Notice>}
      </form>}

      {list && list.officers.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr>
          <th>{t('الاسم', 'Name')}</th><th>{t('الحالة', 'Status')}</th><th>{t('أُعطيت الصلاحية بواسطة', 'Permission given by')}</th><th/>
        </tr></thead><tbody>{list.officers.map((officer) => {
          const s = state(officer);
          return <tr key={officer.id}>
            <td><strong>{officer.name}</strong><span dir="ltr" style={{display: 'block', fontSize: 12.5, opacity: 0.75}}>{officer.email}</span></td>
            <td><Badge tone={s.tone}>{s.text}</Badge>{officer.signInLocked && <> <Badge tone="red">{t('الدخول مقفل مؤقتًا', 'Sign-in locked for now')}</Badge></>}</td>
            <td>{officer.grantedBy || '—'}</td>
            <td>{readOnly ? '' : <div className="kx-btn-row">
              <button type="button" className="kx-btn is-small" data-tone={officer.active ? 'amber' : 'green'} disabled={!!busy}
                onClick={() => { void send({op: 'set-active', id: officer.id, active: !officer.active}, officer.id, () => officer.active ? t('أُوقف الحساب وخرج صاحبه فورًا.', 'The account is switched off and its owner is signed out at once.') : t('أُعيد تفعيل الحساب.', 'The account is switched on again.')); }}>
                {officer.active ? t('إيقاف', 'Switch off') : t('تشغيل', 'Switch on')}
              </button>
              {officer.active && <button type="button" className="kx-btn is-small" data-tone="blue" disabled={!!busy}
                onClick={() => { void send({op: 'resend', id: officer.id}, officer.id, sent); }}><Mail size={16}/>{t('إعادة إرسال الدعوة', 'Send the invitation again')}</button>}
              {officer.signInLocked && <button type="button" className="kx-btn is-small" data-tone="green" disabled={!!busy}
                onClick={() => { void send({op: 'unlock', id: officer.id}, officer.id, (answer) => answer.lifted ? t('رُفع قفل الدخول. يستطيع الدخول الآن بكلمة مروره.', 'The sign-in lock was lifted. The officer can sign in now with their password.') : t('لم يكن الدخول مقفلًا.', 'Sign-in was not locked.')); }}><LockOpen size={16}/>{t('رفع قفل الدخول', 'Lift sign-in lock')}</button>}
              <TypeToConfirm label={t('سحب الصلاحية وحذف الحساب', 'Remove the permission and delete the account')} expected={officer.email}
                message={t('اكتب البريد الإلكتروني نفسه لتأكيد الحذف. لا يمكن التراجع.', 'Type the same e-mail to confirm. This cannot be undone.')}
                confirmLabel={t('حذف', 'Delete')} cancelLabel={t('إلغاء', 'Cancel')} disabled={!!busy}
                onConfirm={() => { void send({op: 'remove', id: officer.id, confirmEmail: officer.email}, officer.id, () => t('سُحبت الصلاحية وحُذف الحساب.', 'The permission was removed and the account deleted.')); }}/>
            </div>}</td>
          </tr>;
        })}</tbody></table></div>
        : <Empty icon={<ClipboardCheck size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لا يوجد مسؤولو غياب بعد.', 'There are no absence officers yet.')}</Empty>}
    </Card>
  </div>;
}
