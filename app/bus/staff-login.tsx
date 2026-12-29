'use client';
// Making a bus account, and giving a driver or an escort a new password (docs/SCHOOL-BUS.md). One piece of the screen for the three places that do it: the transport
// manager's team tab, Student Affairs' «النقل المدرسي» accounts and the system administrator's console. Each passes `send`, which posts the body to its own route.
//
// A driver or an escort has NO e-mail: the account is made with the national ID or residence number and a password that the maker types, or, left empty, that the system
// makes. The person signs in with that number and that password. The password is shown once, here, to the person handing the account over, and is never kept in clear.
// The transport manager (operator) still has an e-mail and the invitation.
import {useState} from 'react';
import type {FormEvent} from 'react';
import {Check, Copy, Eye, EyeOff, KeyRound, Mail, Plus} from 'lucide-react';
import type {Language} from '../../lib/bus-client';
import './bus.css';

export type StaffKind = 'owner' | 'operator' | 'driver' | 'escort';
/** What `send` answers. The screen that posts shows a refusal in its own notice (it also reloads its list); these pieces draw only a success. */
export type StaffAnswer = {ok: boolean; json?: {generatedPassword?: string; invitationStatus?: string} | null};
export type SendStaff = (body: Record<string, unknown>) => Promise<StaffAnswer>;

const KIND_TEXT: Record<StaffKind, {ar: string; en: string}> = {owner: {ar: 'صاحب النقل المدرسي', en: 'School transport owner'}, operator: {ar: 'مدير العمليات', en: 'Operations manager'}, driver: {ar: 'سائق', en: 'Driver'}, escort: {ar: 'مرافق', en: 'Escort'}};
type Given = {name: string; number: string; password: string; fresh: boolean};

/** What to hand over: the number and the password, once. Closing it forgets them. */
function HandOver({given, language, onClose}: {given: Given; language: Language; onClose: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(given.password); setCopied(true); } catch { setCopied(false); }
  }
  return <div className="kx-notice" data-tone="green" role="status">
    <KeyRound size={18}/>
    <div>
      <strong>{given.fresh ? t(`حساب ${given.name} جاهز`, `${given.name}'s account is ready`) : t(`كلمة سر جديدة لـ ${given.name}`, `A new password for ${given.name}`)}</strong>
      <p>{t('سلّم هذه البيانات لصاحب الحساب الآن. تظهر كلمة السر هنا مرة واحدة فقط ولا يمكن استرجاعها بعد الإغلاق، وإن ضاعت فعيّن كلمة جديدة.', 'Hand these to the person now. The password is shown here once and cannot be got back after you close this; if it is lost, set a new one.')}</p>
      <p>{t('يدخل بالموقع أو التطبيق في خانة «اسم المستخدم» برقم هويته أو إقامته، ثم كلمة السر.', 'He signs in on the website or in the app, in the «Username» box, with his national ID or residence number, then the password.')}</p>
      {given.number && <p>{t('رقم الدخول: ', 'Sign-in number: ')}<code dir="ltr">{given.number}</code></p>}
      <p>{t('كلمة السر: ', 'Password: ')}<code dir="ltr">{shown ? given.password : '•'.repeat(Math.min(given.password.length, 16))}</code></p>
      <div className="bus-actions">
        <button type="button" className="kx-btn is-small" onClick={() => setShown(!shown)}>{shown ? <EyeOff size={16}/> : <Eye size={16}/>}<span className="kx-btn-text">{shown ? t('إخفاء', 'Hide') : t('إظهار', 'Show')}</span></button>
        <button type="button" className="kx-btn is-small" onClick={() => { void copy(); }}><Copy size={16}/><span className="kx-btn-text">{copied ? t('نُسخت', 'Copied') : t('نسخ كلمة السر', 'Copy the password')}</span></button>
        <button type="button" className="kx-btn is-small" onClick={onClose}><Check size={16}/><span className="kx-btn-text">{t('تم التسليم', 'Handed over')}</span></button>
      </div>
    </div>
  </div>;
}

/** The ID is typed as people write it (digits in either script, spaces): the server reads it the same way; this only tells the maker early that it is not ten digits. */
const digitsOf = (value: string) => value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[\s-]/g, '');
const idOk = (value: string) => /^[12]\d{9}$/.test(digitsOf(value));

/** A new account. A driver or an escort: name, ID or residence number, password (optional). The transport manager: name and e-mail (the invitation). */
export function NewStaffForm({language, busy, kinds, title, onInvited, send}: {language: Language; busy: boolean; kinds: readonly StaffKind[]; title?: string; onInvited?: (answer: StaffAnswer) => void; send: SendStaff}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [kind, setKind] = useState<StaffKind>(kinds[0] ?? 'driver');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [number, setNumber] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [working, setWorking] = useState(false);
  const [given, setGiven] = useState<Given | null>(null);
  const byNumber = kind !== 'operator' && kind !== 'owner';
  const ready = fullName.trim().length >= 3 && (byNumber ? idOk(number) : email.includes('@'));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || working) return;
    setWorking(true); setGiven(null);
    const answer = byNumber ? await send({kind, fullName, identifier: digitsOf(number), ...(password ? {password} : {})}) : await send({kind, fullName, email});
    setWorking(false);
    // A refusal is shown by the screen that posted (its own notice); only a success is drawn here.
    if (!answer.ok) return;
    if (byNumber) setGiven({name: fullName.trim(), number: digitsOf(number), password: answer.json?.generatedPassword ?? password, fresh: true});
    else onInvited?.(answer);
    setFullName(''); setEmail(''); setNumber(''); setPassword(''); setReveal(false);
  }

  return <form onSubmit={(event) => { void submit(event); }} aria-label={title}>
    <div className="bus-form-row">
      <label className="kx-field">{t('الدور', 'Role')}<select className="kx-select" value={kind} onChange={(event) => { setKind(event.target.value as StaffKind); }}>{kinds.map((value) => <option key={value} value={value}>{KIND_TEXT[value][language]}</option>)}</select></label>
      <label className="kx-field">{t('الاسم الكامل', 'Full name')}<input className="kx-input" value={fullName} maxLength={100} onChange={(event) => setFullName(event.target.value)}/></label>
      {byNumber ? <>
        <label className="kx-field">{t('رقم الهوية أو الإقامة', 'National ID or residence number')}<input className="kx-input" dir="ltr" inputMode="numeric" autoComplete="off" value={number} maxLength={14} placeholder="1xxxxxxxxx / 2xxxxxxxxx" onChange={(event) => setNumber(event.target.value)}/></label>
        <label className="kx-field">{t('كلمة السر (اتركها فارغة لتُنشأ تلقائيًا)', 'Password (leave empty to have one made)')}
          <span className="bus-pass-row"><input className="kx-input" dir="ltr" type={reveal ? 'text' : 'password'} autoComplete="new-password" value={password} maxLength={128} onChange={(event) => setPassword(event.target.value)}/>
            <button type="button" className="kx-btn is-small" aria-label={reveal ? t('إخفاء كلمة السر', 'Hide the password') : t('إظهار كلمة السر', 'Show the password')} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span>
        </label>
      </> : <label className="kx-field">{t('البريد الإلكتروني', 'E-mail')}<input className="kx-input" type="email" dir="ltr" value={email} maxLength={160} onChange={(event) => setEmail(event.target.value)}/></label>}
      <button type="submit" className="kx-btn is-solid" disabled={busy || working || !ready}>{byNumber ? <Plus size={18}/> : <Mail size={18}/>}<span className="kx-btn-text">{byNumber ? t('إنشاء الحساب', 'Make the account') : t('إنشاء وإرسال الدعوة', 'Make and send the invitation')}</span></button>
    </div>
    {byNumber && <p className="bus-hint">{t('لا بريد إلكتروني للسائق والمرافق: يدخلان برقم الهوية أو الإقامة وكلمة السر التي تحددونها. 12 حرفًا على الأقل بحروف إنجليزية وأرقام ورموز، دون رقم الهوية.', 'Drivers and escorts have no e-mail: they sign in with the national ID or residence number and the password you set. At least 12 characters, English letters, digits and marks, not containing the ID number.')}</p>}
    {given && <HandOver given={given} language={language} onClose={() => setGiven(null)}/>}
  </form>;
}

/** «كلمة سر جديدة» for a driver or an escort who signs in with a number: a button that opens a small form (a password or none) and then shows what to hand over. */
export function NewPassword({language, busy, name, send, controlled}: {language: Language; busy: boolean; name: string; send: SendStaff; /** The three-dot menu of the line opens and closes the form: no button of its own is drawn. */ controlled?: {open: boolean; setOpen: (open: boolean) => void}}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlled ? controlled.open : innerOpen;
  const setOpen = controlled ? controlled.setOpen : setInnerOpen;
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [working, setWorking] = useState(false);
  const [given, setGiven] = useState<Given | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    const answer = await send(password ? {password} : {});
    setWorking(false);
    if (!answer.ok) return;
    setGiven({name, number: '', password: answer.json?.generatedPassword ?? password, fresh: false});
    setPassword(''); setReveal(false); setOpen(false);
  }

  return <>
    {!controlled && <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { setOpen(!open); setGiven(null); }}><KeyRound size={16}/><span className="kx-btn-text">{t('كلمة سر جديدة', 'New password')}</span></button>}
    {(open || given) && <div className="bus-pass-panel">
      {open && <form onSubmit={(event) => { void submit(event); }}>
        <label className="kx-field">{t('كلمة السر الجديدة (فارغة = تُنشأ تلقائيًا)', 'New password (empty = one is made)')}
          <span className="bus-pass-row"><input className="kx-input" dir="ltr" type={reveal ? 'text' : 'password'} autoComplete="new-password" value={password} maxLength={128} onChange={(event) => setPassword(event.target.value)}/>
            <button type="button" className="kx-btn is-small" aria-label={reveal ? t('إخفاء كلمة السر', 'Hide the password') : t('إظهار كلمة السر', 'Show the password')} onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff size={16}/> : <Eye size={16}/>}</button></span>
        </label>
        <div className="bus-actions"><button type="submit" className="kx-btn is-solid is-small" disabled={busy || working}><Check size={16}/><span className="kx-btn-text">{t('تعيين', 'Set it')}</span></button>
          <button type="button" className="kx-btn is-small" onClick={() => { setOpen(false); setPassword(''); }}><span className="kx-btn-text">{t('إلغاء', 'Cancel')}</span></button></div>
        <p className="bus-hint">{t('تنتهي كل جلسات هذا الحساب فورًا، ويُرفع قفل الدخول إن وُجد.', 'Every session of this account ends at once, and a sign-in lock, if any, is lifted.')}</p>
      </form>}
      {given && <HandOver given={given} language={language} onClose={() => setGiven(null)}/>}
    </div>}
  </>;
}
