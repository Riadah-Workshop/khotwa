'use client';
// «تغيير كلمة المرور» for a parent (app/api/parent/password). The gateway opens this page first while the parent still has the temporary password
// the school handed over (lib/parent-password.ts). On success every session of the account ends, so the parent signs in again with the new one.
import {useState, useSyncExternalStore} from 'react';
import type {FormEvent} from 'react';
import {Check, KeyRound, Languages, LogOut, X} from 'lucide-react';
import '../../ui/kx.css';
// No import of ../parent.css: shared with the portal, it became a CSS-only chunk that the build drops while a page still asks for it (a 404).
import {Card, Notice} from '../../ui/kx';
import {PasswordField} from '../../ui/password-field';

const LANGUAGE_KEY = 'khotwa:parent-language';
function savedLanguage(): 'ar' | 'en' {
  try { return localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'ar'; } catch { return 'ar'; /* storage blocked: keep Arabic */ }
}
function onStorage(changed: () => void) {
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

export default function ParentPasswordChange() {
  // The parent portal's saved language, read after hydration (Arabic on the server).
  const stored = useSyncExternalStore(onStorage, savedLanguage, () => 'ar' as const);
  const [chosen, setChosen] = useState<'ar' | 'en' | null>(null);
  const language = chosen ?? stored;
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  function toggleLanguage() {
    const next = language === 'en' ? 'ar' : 'en';
    setChosen(next);
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* storage blocked: the choice lasts until reload */ }
  }

  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setNotice('');
    if (newPassword !== again) { setError(t('كلمتا المرور الجديدتان غير متطابقتين', 'The two new passwords do not match')); return; }
    setBusy(true);
    try {
      const r = await fetch('/api/parent/password', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({oldPassword, newPassword})});
      const v = (await r.json()) as {error?: string};
      if (!r.ok) throw new Error(v.error || t('تعذر تغيير كلمة المرور', 'The password could not be changed'));
      setOldPassword(''); setNewPassword(''); setAgain('');
      setNotice(t('تم تغيير كلمة المرور. سجّل الدخول من جديد بكلمة المرور الجديدة.', 'Password changed. Sign in again with the new password.'));
      setTimeout(() => { window.location.assign('/logout'); }, 900);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر تغيير كلمة المرور', 'The password could not be changed'));
    } finally {
      setBusy(false);
    }
  }

  return <main className="kx-scope parent-page" style={{gap: 16}} data-accent="green" dir={language === 'en' ? 'ltr' : 'rtl'} lang={language}>
    <div className="kx-btn-row">
      <button type="button" className="kx-btn is-small" onClick={toggleLanguage}><Languages size={16}/>{language === 'en' ? 'العربية' : 'English'}</button>
      <a className="kx-btn is-small" href="/logout"><LogOut size={16}/>{t('تسجيل الخروج', 'Sign out')}</a>
    </div>
    <Card tone="amber" icon={<KeyRound size={18}/>} title={t('تغيير كلمة المرور', 'Change password')}
      description={t('إذا كانت كلمة المرور التي معك هي المؤقتة التي سلّمتها المدرسة، فاختر الآن كلمة مرور خاصة بك قبل متابعة أبنائك. بعد التغيير ستسجّل الدخول من جديد.', 'If the password you have is the temporary one the school gave you, choose your own now before following your children. You will sign in again afterwards.')}>
      {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      <form className="kx-grid" onSubmit={(e) => { void submit(e); }}>
        <PasswordField label={t('كلمة المرور الحالية (المؤقتة)', 'Current (temporary) password')} value={oldPassword} onChange={setOldPassword} autoComplete="current-password" disabled={busy}/>
        <PasswordField label={t('كلمة المرور الجديدة (12 حرفاً على الأقل)', 'New password (at least 12 characters)')} value={newPassword} onChange={setNewPassword} autoComplete="new-password" strength disabled={busy}/>
        <PasswordField label={t('أعد كتابة كلمة المرور الجديدة', 'New password again')} value={again} onChange={setAgain} autoComplete="new-password" disabled={busy}/>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="amber" disabled={busy || !oldPassword || !newPassword || !again}><Check size={18}/>{t('حفظ كلمة المرور', 'Save password')}</button></div>
      </form>
    </Card>
  </main>;
}
