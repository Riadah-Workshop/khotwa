'use client';
// «البريد الإلكتروني» in the parent portal (app/api/parent/email, lib/parent-email.ts). Optional: a parent who adds an address and confirms it from the
// mailbox can get a link by e-mail when the password is forgotten («نسيت كلمة المرور» on the sign-in page). Adding, changing or removing it asks for
// the current password. The screen never says whether an address could be used: it says a link was sent if it can.
import {useCallback, useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, Mail, Trash2, X} from 'lucide-react';
import {Card, Notice} from '../ui/kx';
import {PasswordField} from '../ui/password-field';
import {useAsk} from '../ui/ask';

type State = {email: string | null};

export default function ParentAccountEmail({language, onClose}: {language: 'ar' | 'en'; onClose: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node} = useAsk();
  const [state, setState] = useState<State | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => fetch('/api/parent/email', {cache: 'no-store'})
    .then((r) => r.json() as Promise<State & {error?: string}>)
    .then((v) => { if (v.error) throw new Error(v.error); setState({email: v.email}); })
    .catch(() => setError(t('تعذر تحميل البريد', 'The e-mail could not be loaded'))),
  // The wording depends on the language only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [language]);
  useEffect(() => { void load(); }, [load]);

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/parent/email', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...body, currentPassword: password})});
      const value = (await response.json()) as State & {error?: string};
      if (!response.ok) throw new Error(value.error || t('تعذر الحفظ', 'Could not save'));
      setState({email: value.email});
      setEmail(''); setPassword('');
      setNotice(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر الحفظ', 'Could not save'));
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void send({op: 'request', email: email.trim()}, t('إن كان البريد صالحًا للاستخدام فقد أرسلنا إليه رابط تأكيد صالحًا 30 دقيقة. لا يُحفظ البريد إلا بعد فتح الرابط.', 'If the address can be used, we sent it a confirmation link that lasts 30 minutes. The address is kept only after the link is opened.'));
  }
  const confirmed = state?.email || '';
  return <>
    {node}
    <Card tone="blue" icon={<Mail size={18}/>} title={t('البريد الإلكتروني لاستعادة كلمة المرور', 'E-mail to recover your password')}
      description={t('اختياري. يُستخدم هذا البريد وحده لإرسال رابط استعادة كلمة المرور إن نسيتها وللتنبيهات الأمنية، ولا تُرسل إليه إعلانات. ولا تعرضه خطوة لمنسوبي المدرسة.', 'Optional. This address is used only to send a password-recovery link if you forget it, and for security notices; no advertising is sent to it, and Khotwa does not show it to school staff.')}
      actions={<button type="button" className="kx-btn is-small" onClick={onClose}><X size={16}/>{t('إغلاق', 'Close')}</button>}>
      {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      {state && <p style={{color: 'var(--kx-muted)'}}>{confirmed
        ? <>{t('البريد المؤكَّد: ', 'Confirmed address: ')}<bdi dir="ltr" style={{fontWeight: 700}}>{confirmed}</bdi></>
        : t('لم تضف بريدًا بعد. إن نسيت كلمة المرور فاطلب من مدرسة ابنك تعيين كلمة جديدة.', 'You have not added an address yet. If you forget your password, ask your child\'s school for a new one.')}</p>}
      <form className="kx-grid" onSubmit={submit}>
        <label className="kx-field">{confirmed ? t('بريد جديد', 'New address') : t('البريد الإلكتروني', 'E-mail')}
          <input className="kx-input" type="email" dir="ltr" maxLength={200} required autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy}/>
        </label>
        <PasswordField label={t('كلمة المرور الحالية (للتأكيد)', 'Current password (to confirm)')} value={password} onChange={setPassword} autoComplete="current-password" disabled={busy}/>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="blue" disabled={busy || !email.trim() || !password}><Mail size={18}/>{confirmed ? t('إرسال رابط التغيير', 'Send the change link') : t('إرسال رابط التأكيد', 'Send the confirmation link')}</button>
          {confirmed && <button type="button" className="kx-btn" data-tone="red" disabled={busy || !password}
            onClick={() => ask({message: t('إزالة البريد؟ لن تصلك رسالة استعادة كلمة المرور بعد ذلك.', 'Remove the address? You will no longer get a password-recovery e-mail.'), yes: t('إزالة', 'Remove'), no: t('إلغاء', 'Cancel'), danger: true, run: () => { void send({op: 'remove'}, t('أُزيل البريد.', 'The address was removed.')); }})}>
            <Trash2 size={18}/>{t('إزالة البريد', 'Remove the address')}</button>}
        </div>
      </form>
    </Card>
  </>;
}
