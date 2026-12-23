'use client';
// The system administrator's «النقل المدرسي» tab (docs/SCHOOL-BUS.md): the transport manager («operator»), the drivers and the escorts of every school, made, switched on or
// off, sent the invitation again and deleted from here, and the way in: the administrator opens the school and runs its transport with the manager's powers.
// Every change goes through the console's own `save` (the same /api/admin route, the same change log); this file only draws the tab.
import {useState} from 'react';
import type {ReactNode} from 'react';
import {Bus, Check, DoorOpen, KeyRound, LockKeyhole, LockOpen, Mail, Power, Trash2, TriangleAlert, UserPlus, Users} from 'lucide-react';
import {Badge, Card, Chip, Empty, Notice, Stat} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';

export type BusSchool = {id: string; name: string; active: number};
export type BusAccountRow = {
  id: string; school_id: string; email: string; full_name: string; active: number; busKind?: 'operator' | 'driver' | 'escort';
  password_set_at: string | null; first_login_at: string | null; invitation_status: string; signInLocked?: boolean;
};
type Kind = 'operator' | 'driver' | 'escort';
const KINDS: readonly Kind[] = ['operator', 'driver', 'escort'];
const KIND_TEXT: Record<Kind, [string, string]> = {operator: ['مدير النقل المدرسي', 'School transport manager'], driver: ['سائق', 'Driver'], escort: ['مرافق', 'Escort']};

type Props = {
  schools: BusSchool[];
  accounts: BusAccountRow[];
  busy: boolean;
  en: boolean;
  /** The console's own save: posts the operation to /api/admin, shows the answer and reloads the lists. */
  save: (op: string, data: unknown) => Promise<boolean>;
  /** Opens the school as the administrator and goes to its transport page. */
  enter: (schoolId: string) => void;
  /** The invitation, password and first-login badges, drawn the way the Users tab draws them. */
  badges: (account: BusAccountRow) => ReactNode;
  cancelText: string;
};

export default function BusAccountsPanel({schools, accounts, busy, en, save, enter, badges, cancelText}: Props) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const open = schools.filter((school) => school.active);
  const [picked, setPicked] = useState('');
  const schoolId = open.some((school) => school.id === picked) ? picked : open[0]?.id ?? '';
  const school = open.find((entry) => entry.id === schoolId);
  const [form, setForm] = useState<{kind: Kind; fullName: string; email: string}>({kind: 'operator', fullName: '', email: ''});

  const crew = accounts.filter((account) => account.busKind !== undefined && account.school_id === schoolId);
  const count = (kind: Kind, activeOnly = true) => crew.filter((account) => account.busKind === kind && (!activeOnly || account.active)).length;
  const hasOperator = count('operator') > 0;
  const sorted = [...crew].sort((a, b) => KINDS.indexOf(a.busKind ?? 'escort') - KINDS.indexOf(b.busKind ?? 'escort') || a.full_name.localeCompare(b.full_name));

  return <>
    <Card tone="green" icon={<Bus size={18}/>} title={t('النقل المدرسي', 'School transport')}
      description={t('أنشئ حسابات مدير النقل والسائقين والمرافقين لأي مدرسة، واطّلع عليها واحذفها، ثم ادخل إلى نقل المدرسة بصلاحيات المدير الكاملة.', 'Create the transport manager, driver and escort accounts of any school, review and delete them, then enter the school’s transport with the manager’s full powers.')}>
      {open.length === 0 ? <Empty icon={<Bus size={24}/>}>{t('لا توجد مدارس فعّالة بعد. أنشئ مدرسة أولاً من تبويب المدارس.', 'No active school yet. Create a school first in the Schools tab.')}</Empty> : <>
        <div className="kx-form-grid">
          <label className="kx-field">{t('المدرسة', 'School')}<select className="kx-select" value={schoolId} onChange={(event) => setPicked(event.target.value)}>{open.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
        </div>
        <div className="kx-grid cols-3 keep-2">
          <Stat icon={<Users size={22}/>} tone={hasOperator ? 'green' : 'amber'} label={t('مدير النقل', 'Transport manager')} value={count('operator')} hint={hasOperator ? t('فعّال', 'Active') : t('لم يُنشأ بعد', 'Not made yet')}/>
          <Stat icon={<Bus size={22}/>} tone="blue" label={t('السائقون', 'Drivers')} value={count('driver')}/>
          <Stat icon={<Users size={22}/>} tone="teal" label={t('المرافقون', 'Escorts')} value={count('escort')}/>
        </div>
        {!hasOperator && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t('لا يوجد مدير نقل فعّال لهذه المدرسة. أنشئه من النموذج أدناه؛ ويمكنك دخول صفحة النقل بصلاحياته في كل حال.', 'This school has no active transport manager. Create one with the form below; you can still enter the transport page with his powers.')}</Notice>}
        <div className="kx-btn-row">
          <button type="button" className="kx-btn is-solid" data-tone="green" disabled={busy || !school} onClick={() => enter(schoolId)}><DoorOpen size={18}/>{t('الدخول كمدير النقل المدرسي', 'Enter as transport manager')}</button>
        </div>
        <Notice tone="blue" icon={<Bus size={18}/>}>{t('تُفتح المدرسة بصلاحيتك ثم صفحة النقل: الحافلات والمسارات والمحطات والطلاب والبطاقات والأجهزة والفريق والتنبيهات، ويُسجَّل في السجل باسم «مدير النظام». بدء الرحلة ومسح الطلاب وإغلاقها يبقى لطاقم الحافلة. للعودة اضغط «لوحة مدير النظام».', 'The school opens under your session, then the transport page: buses, routes, stops, riders, cards, readers, the team and the alerts, with «System administrator» written in the log. Starting a trip, scanning the children and closing it stay with the bus crew. To come back press «Administrator console».')}</Notice>
      </>}
    </Card>

    {school && <Card tone="blue" icon={<Users size={18}/>} title={t(`حسابات النقل في ${school.name}`, `Transport accounts at ${school.name}`)}>
      {sorted.length === 0 ? <Empty icon={<Users size={24}/>}>{t('لا توجد حسابات نقل لهذه المدرسة بعد.', 'This school has no transport accounts yet.')}</Empty>
        : <div className="admin-cards">{sorted.map((u) => <article key={u.id} className="admin-item" data-tone={u.active ? 'blue' : 'slate'}>
          <div className="admin-item-head"><Chip tone={u.busKind === 'operator' ? 'green' : 'blue'} icon={u.busKind === 'operator' ? <Bus size={20}/> : <Users size={20}/>}/><div><strong>{u.full_name}</strong><small>{KIND_TEXT[u.busKind ?? 'escort'][en ? 1 : 0]}</small></div>
            <ActionMenu label={t('إجراءات', 'Actions') + ': ' + u.full_name} actions={[
              {label: u.active ? t('إيقاف', 'Disable') : t('تفعيل', 'Enable'), icon: <Power size={18}/>, tone: u.active ? 'amber' : 'green', disabled: busy,
                onSelect: () => { void save('set-bus-account-active', {id: u.id, schoolId: u.school_id, active: !u.active}); }},
              {label: t('إعادة إرسال الدعوة', 'Resend the invitation'), icon: <Mail size={18}/>, disabled: busy || !u.active,
                confirm: {message: t('إرسال رابط آمن لتعيين كلمة المرور؟', 'Send a secure password-set/reset link?'), yes: t('نعم، أرسل', 'Yes, send'), no: t('لا', 'No')},
                onSelect: () => { void save('resend-account', {id: u.id}); }},
              {label: t('رفع قفل الدخول', 'Lift sign-in lock'), icon: <LockOpen size={18}/>, disabled: busy, onSelect: () => { void save('unlock-signin', {id: u.id}); }},
              {label: t('حذف', 'Delete'), icon: <Trash2 size={18}/>, tone: 'red', separatorBefore: true, disabled: busy,
                confirm: {message: t('حذف هذا الحساب بشكل نهائي؟ يخرج من كل الحافلات، ويبقى ما سجّله من رحلات وأحداث كما هو. اكتب البريد الإلكتروني للتأكيد:', 'Permanently delete this account? He leaves every bus; the trips and events he recorded stay as they are. Type the email address to confirm:'), yes: t('احذف نهائياً', 'Delete for good'), no: cancelText, expected: u.email},
                onSelect: () => { void save('delete-account', {id: u.id, confirmEmail: u.email}); }},
            ]}/></div>
          <dl className="admin-facts"><div className="wide"><dt>{t('البريد', 'Email')}</dt><dd dir="ltr">{u.email}</dd></div></dl>
          <div className="admin-steps">
            <Badge tone={u.active ? 'green' : 'slate'}>{u.active ? t('نشط', 'Active') : t('موقوف', 'Disabled')}</Badge>
            {badges(u)}
            {u.signInLocked && <Badge tone="red" icon={<LockKeyhole size={13}/>}>{t('الدخول مقفل مؤقتًا', 'Sign-in locked for now')}</Badge>}
          </div>
        </article>)}</div>}
    </Card>}

    {school && <Card tone="green" icon={<UserPlus size={18}/>} title={t('إنشاء حساب نقل', 'Create a transport account')} description={t('تصل صاحب الحساب دعوة على بريده ليضع كلمة المرور بنفسه ويدخل إلى التطبيق نفسه (الموقع والآيفون). مدير نقل واحد فعّال لكل مدرسة.', 'The person gets an invitation by e-mail to set his own password and sign in to the same app (website and iPhone). One active transport manager per school.')}>
      <form className="kx-grid" onSubmit={(event) => { event.preventDefault(); void save('create-bus-account', {schoolId, kind: form.kind, fullName: form.fullName, email: form.email}).then((ok) => { if (ok) setForm({...form, fullName: '', email: ''}); }); }}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('الدور', 'Role')}<select className="kx-select" value={form.kind} onChange={(event) => setForm({...form, kind: event.target.value as Kind})}>{KINDS.map((kind) => <option key={kind} value={kind}>{KIND_TEXT[kind][en ? 1 : 0]}</option>)}</select></label>
          <label className="kx-field">{t('الاسم', 'Full name')}<input className="kx-input" required minLength={3} maxLength={100} value={form.fullName} onChange={(event) => setForm({...form, fullName: event.target.value})}/></label>
          <label className="kx-field">{t('البريد الإلكتروني', 'Email')}<input className="kx-input" required type="email" dir="ltr" maxLength={160} value={form.email} onChange={(event) => setForm({...form, email: event.target.value})}/></label>
        </div>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="green" disabled={busy}><KeyRound size={18}/>{t('إنشاء وإرسال الدعوة', 'Create & send invitation')}</button></div>
      </form>
      <Notice tone="slate" icon={<Check size={18}/>}>{t('لإضافة مدير نقل ثانٍ أوقف الفعّال أولاً. حذف الحساب لا يمحو ما سجّله من رحلات.', 'To add a second manager, switch the active one off first. Deleting an account does not erase the trips he recorded.')}</Notice>
    </Card>}
  </>;
}
