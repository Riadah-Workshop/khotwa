'use client';
import {useCallback, useEffect, useState, type FormEvent} from 'react';
import {Check, Clock, Download, LogOut, Mail, ShieldCheck, UserRound} from 'lucide-react';
import {PasswordField} from '../ui/password-field';
import {checkPassword} from '../../lib/password-policy';
import './profile.css';

type SignIn = {at: string; channel: string};
type Profile = {email: string; loginId?: string; fullName: string; firstLoginAt: string | null; schoolName: string; roleLabel: string; role?: string; passwordSetAt: string | null; recentSignIns: SignIn[]; pendingEmail: string};
/** Where «العودة» goes: each of the school's staff roles has its own home. */
const HOME: Record<string, string> = {deputy: '/', manager: '/manager', absence_officer: '/absence', bus_staff: '/bus'};
const CHANNEL: Record<string, string> = {web: 'المتصفح', android: 'تطبيق أندرويد', ios: 'تطبيق آيفون'};
const when = (value: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('ar-SA', {timeZone: 'Asia/Riyadh', dateStyle: 'medium', timeStyle: 'short'}).format(date);
};

/**
 * «حسابي» — the own account of the school's staff (Student Affairs agent, school manager, absence officer): who the account is,
 * change the name, change the password (current password asked, a long phrase welcomed, no symbol rules), change the e-mail
 * (confirmed from the new address, the old address is told), see the latest sign-ins, end every session on every device and
 * download a copy of the account's data (/account/data, served by the gateway: lib/account-data.ts). There is no self-service
 * deletion: the records are kept for audit, and the school administration creates and switches off accounts. The rules are
 * lib/password-policy.ts; the server enforces them, the screen only explains.
 */
export default function AccountPage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [passwordCurrent, setPasswordCurrent] = useState(''), [passwordNew, setPasswordNew] = useState(''), [passwordAgain, setPasswordAgain] = useState('');
  const [emailCurrent, setEmailCurrent] = useState(''), [newEmail, setNewEmail] = useState('');
  const [name, setName] = useState(''), [editingName, setEditingName] = useState(false);
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [notice, setNotice] = useState(''), [confirmAll, setConfirmAll] = useState(false);
  const load = useCallback(() => fetch('/api/account/profile', {cache: 'no-store'}).then((r) => r.json() as Promise<Profile & {error?: string}>).then((v) => { if (v.error) throw new Error(v.error); setProfile(v); }).catch(() => setError('تعذر تحميل الحساب')), []);
  useEffect(() => { void load(); }, [load]);

  async function send(op: 'password' | 'email' | 'signout-all' | 'name', payload: Record<string, string>) {
    setBusy(op); setError(''); setNotice('');
    try {
      const response = await fetch('/api/account/profile', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op, ...payload})});
      const value = (await response.json()) as {error?: string; relogin?: boolean};
      if (!response.ok) throw new Error(value.error || 'تعذر الحفظ');
      if (value.relogin) { window.location.assign('/logout'); return false; }
      return true;
    } catch (err) { setError(err instanceof Error ? err.message : 'تعذر الحفظ'); return false; } finally { setBusy(''); }
  }
  const context = {email: profile?.email, name: profile?.fullName};
  const newCheck = passwordNew ? checkPassword(passwordNew, context) : null;
  const mismatch = passwordAgain !== '' && passwordAgain !== passwordNew;
  const canSavePassword = !busy && passwordCurrent !== '' && !!newCheck?.ok && passwordNew === passwordAgain && passwordNew !== passwordCurrent;
  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (canSavePassword) await send('password', {currentPassword: passwordCurrent, newPassword: passwordNew, confirmPassword: passwordAgain});
  }
  async function changeEmail(event: FormEvent) {
    event.preventDefault();
    if (await send('email', {currentPassword: emailCurrent, newEmail})) {
      setNotice('أرسلنا رابط تأكيد إلى البريد الجديد. لن يتغير بريدك الحالي إلا بعد فتح الرابط (صالح 30 دقيقة).');
      setNewEmail(''); setEmailCurrent(''); void load();
    }
  }
  const trimmedName = name.trim();
  const canSaveName = !busy && trimmedName.length >= 3 && trimmedName.length <= 150 && trimmedName !== profile?.fullName;
  async function changeName(event: FormEvent) {
    event.preventDefault();
    if (canSaveName && await send('name', {fullName: trimmedName})) { setEditingName(false); setNotice('حُفظ الاسم.'); void load(); }
  }
  const home = HOME[profile?.role || 'deputy'] || '/';
  const first = profile?.fullName?.trim().slice(0, 1) || 'خ';
  return <main className="khotwa-profile" dir="rtl">
    <header className="acct-head">
      <span className="acct-avatar" aria-hidden="true">{first}</span>
      <div><h1>حسابي</h1><p className="acct-sub">{profile ? `${profile.roleLabel} • ${profile.schoolName}` : 'جارٍ التحميل…'}</p></div>
      <a href={home} className="acct-back">العودة إلى المنصة</a>
    </header>
    {error && <p role="alert" className="acct-msg error">{error}</p>}
    {notice && <p role="status" className="acct-msg success"><Check size={16}/> {notice}</p>}
    {!profile?.firstLoginAt && profile && <p role="status" className="acct-msg">يمكنك تعديل بريدك وكلمة المرور بعد تسجيل الدخول لأول مرة.</p>}

    <div className="acct-grid">
      <section className="acct-card" aria-labelledby="acct-info">
        <h2 id="acct-info"><ShieldCheck size={19}/> بيانات الحساب</h2>
        {profile ? <dl className="acct-list">
          <div><dt>الاسم</dt><dd>{profile.fullName}</dd></div>
          {profile.loginId ? <div><dt>رقم الدخول (هوية أو إقامة)</dt><dd dir="ltr">{profile.loginId}</dd></div> : <div><dt>البريد الإلكتروني</dt><dd dir="ltr">{profile.email}</dd></div>}
          {profile.pendingEmail && <div><dt>بريد بانتظار التأكيد</dt><dd dir="ltr">{profile.pendingEmail}</dd></div>}
          <div><dt>الدور</dt><dd>{profile.roleLabel}</dd></div>
          <div><dt>المدرسة</dt><dd>{profile.schoolName}</dd></div>
          <div><dt>آخر تغيير لكلمة المرور</dt><dd>{when(profile.passwordSetAt)}</dd></div>
        </dl> : <p className="acct-muted">…</p>}
        {editingName
          ? <form onSubmit={changeName}>
              <label className="acct-label">الاسم كما يظهر للمدرسة
                <input type="text" required minLength={3} maxLength={150} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)}/>
              </label>
              <button className="acct-primary" disabled={!canSaveName}>{busy === 'name' ? 'جارٍ الحفظ…' : 'حفظ الاسم'}</button>
              <button type="button" className="acct-ghost" onClick={() => setEditingName(false)}>إلغاء</button>
            </form>
          : <button type="button" className="acct-ghost" disabled={!profile?.firstLoginAt} onClick={() => { setName(profile?.fullName || ''); setEditingName(true); }}><UserRound size={16}/> تعديل الاسم</button>}
        <p className="acct-muted">الدور والمدرسة يديرهما مدير النظام.</p>
      </section>

      <section className="acct-card" aria-labelledby="acct-password">
        <h2 id="acct-password"><ShieldCheck size={19}/> تغيير كلمة المرور</h2>
        <form onSubmit={changePassword} autoComplete="on">
          <PasswordField label="كلمة المرور الحالية" value={passwordCurrent} onChange={setPasswordCurrent} autoComplete="current-password" disabled={!profile?.firstLoginAt}/>
          <PasswordField label="كلمة المرور الجديدة" value={passwordNew} onChange={setPasswordNew} autoComplete="new-password" strength context={context} disabled={!profile?.firstLoginAt}/>
          <PasswordField label="تأكيد كلمة المرور الجديدة" value={passwordAgain} onChange={setPasswordAgain} autoComplete="new-password" disabled={!profile?.firstLoginAt}/>
          <p className="pwf-hint" aria-live="polite">{passwordAgain ? (mismatch ? <b className="pwf-bad">✗ غير متطابقتين</b> : <b className="pwf-good">✓ متطابقتان</b>) : ' '}</p>
          {passwordNew && passwordNew === passwordCurrent && <p className="pwf-hint"><b className="pwf-bad">اختر كلمة مرور مختلفة عن الحالية</b></p>}
          <button className="acct-primary" disabled={!canSavePassword}>{busy === 'password' ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}</button>
          <p className="acct-muted">بعد الحفظ تنتهي جميع جلساتك على كل الأجهزة وتسجّل الدخول من جديد، ونرسل لبريدك إشعارًا بالتغيير.</p>
          {profile?.loginId ? <p className="acct-muted">إذا نسيت كلمة المرور فاطلب من المدرسة أو من مسؤول النقل تعيين كلمة جديدة.</p> : <p className="acct-muted"><a href="/forgot-password">نسيت كلمة المرور الحالية؟</a></p>}
        </form>
      </section>

      {!profile?.loginId && <section className="acct-card" aria-labelledby="acct-email">
        <h2 id="acct-email"><Mail size={19}/> تغيير البريد الإلكتروني</h2>
        <form onSubmit={changeEmail}>
          <label className="acct-label">البريد الجديد
            <input type="email" dir="ltr" required maxLength={200} autoComplete="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} disabled={!profile?.firstLoginAt}/>
          </label>
          <PasswordField label="كلمة المرور الحالية" value={emailCurrent} onChange={setEmailCurrent} autoComplete="current-password" disabled={!profile?.firstLoginAt}/>
          <button className="acct-primary" disabled={!!busy || !newEmail || !emailCurrent}>{busy === 'email' ? 'جارٍ الإرسال…' : 'إرسال رابط التأكيد'}</button>
          <p className="acct-muted">يصل الرابط إلى البريد الجديد، ولا يتغير بريدك الحالي إلا بعد فتحه.</p>
        </form>
      </section>}

      <section className="acct-card" aria-labelledby="acct-sessions">
        <h2 id="acct-sessions"><Clock size={19}/> آخر عمليات الدخول</h2>
        {profile?.recentSignIns.length ? <ul className="acct-signins">
          {profile.recentSignIns.map((s, i) => <li key={s.at + i}><span>{when(s.at)}</span><span className="acct-chip">{CHANNEL[s.channel] || 'المتصفح'}</span></li>)}
        </ul> : <p className="acct-muted">لا توجد عمليات دخول مسجلة بعد.</p>}
        <p className="acct-muted">إن رأيت دخولًا لا تعرفه فغيّر كلمة المرور ثم أنهِ كل الجلسات.</p>
        {confirmAll
          ? <div className="acct-confirm" role="alert"><span>سيتم إنهاء جلستك الحالية وكل الجلسات الأخرى. متابعة؟</span>
              <button type="button" className="acct-danger" disabled={!!busy} onClick={() => void send('signout-all', {})}>نعم، اخرج من كل الأجهزة</button>
              <button type="button" className="acct-ghost" onClick={() => setConfirmAll(false)}>إلغاء</button></div>
          : <button type="button" className="acct-ghost" onClick={() => setConfirmAll(true)}><LogOut size={16}/> الخروج من كل الأجهزة</button>}
      </section>
    </div>

    <section className="acct-card" aria-labelledby="acct-data">
      <h2 id="acct-data"><Download size={19}/> بياناتك</h2>
      <p className="acct-muted">نزّل نسخة من بيانات حسابك (الاسم والبريد وعمليات الدخول وما غيّرته).</p>
      <p><a className="acct-ghost" href="/account/data" download><Download size={16}/> تنزيل بياناتي</a></p>
    </section>

    <details className="acct-card acct-tips">
      <summary>نصائح لكلمة مرور قوية</summary>
      <ul>
        <li>الطول أهم من التعقيد: عبارة من عدة كلمات (١٦ حرفًا فأكثر) أقوى من كلمة قصيرة مليئة بالرموز.</li>
        <li>لا تعيد استعمال كلمة مرور حساب آخر، ولا تبنِها على اسمك أو بريدك أو سنة ميلادك.</li>
        <li>يمكنك استعمال مدير كلمات المرور في جوالك أو متصفحك؛ اللصق مسموح.</li>
        <li>لا نفرض تغيير كلمة المرور كل فترة؛ غيّرها عند الشك في تسريبها فقط.</li>
      </ul>
    </details>
  </main>;
}
