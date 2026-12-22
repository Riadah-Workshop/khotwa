'use client';
// The operator's team: the drivers and escorts of the school. An invitation is e-mailed like every other staff invitation; switching a person off ends his session at once
// and takes him off every bus. One operator for the school is made by Student Affairs, never from here.
import {useState} from 'react';
import {Check, Mail, Plus, Power, Users} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {OperatorProps} from './operator-types';

export default function TeamTab({home, language, act, busy}: OperatorProps) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [kind, setKind] = useState<'driver' | 'escort'>('driver');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState('');
  const people = home.staff.filter((member) => member.kind !== 'operator');

  async function create() {
    const answer = await act<{invitationStatus: string}>({op: 'create-staff', kind, fullName, email});
    if (!answer.ok || !answer.json) return;
    setSent(answer.json.invitationStatus === 'failed' ? t('أُنشئ الحساب لكن تعذر إرسال الدعوة. اضغط «إعادة إرسال الدعوة».', 'The account was made but the invitation could not be sent. Press «Resend the invitation».') : t('أُنشئ الحساب وأُرسلت الدعوة إلى البريد.', 'The account was made and the invitation was e-mailed.'));
    setFullName(''); setEmail('');
  }

  return <>
    <Card tone="blue" icon={<Plus size={18}/>} title={t('سائق أو مرافق جديد', 'A new driver or escort')} description={t('تصله دعوة على بريده ليضع كلمة المرور ويدخل إلى التطبيق نفسه.', 'He gets an invitation by e-mail to set a password and sign in to the same app.')}>
      <div className="bus-form-row">
        <label className="kx-field">{t('الدور', 'Role')}<select className="kx-select" value={kind} onChange={(event) => setKind(event.target.value as 'driver' | 'escort')}><option value="driver">{t('سائق', 'Driver')}</option><option value="escort">{t('مرافق', 'Escort')}</option></select></label>
        <label className="kx-field">{t('الاسم الكامل', 'Full name')}<input className="kx-input" value={fullName} maxLength={100} onChange={(event) => setFullName(event.target.value)}/></label>
        <label className="kx-field">{t('البريد الإلكتروني', 'E-mail')}<input className="kx-input" type="email" dir="ltr" value={email} maxLength={160} onChange={(event) => setEmail(event.target.value)}/></label>
        <button type="button" className="kx-btn is-solid" disabled={busy || fullName.trim().length < 3 || !email.includes('@')} onClick={() => { void create(); }}><Mail size={18}/><span className="kx-btn-text">{t('إنشاء وإرسال الدعوة', 'Create and invite')}</span></button>
      </div>
      {sent && <Notice tone="green" icon={<Check size={18}/>} role="status">{sent}</Notice>}
    </Card>
    <Card tone="slate" icon={<Users size={18}/>} title={t('الفريق', 'The team')}>
      {people.length === 0 && <Empty icon={<Users size={24}/>}>{t('لا يوجد سائقون أو مرافقون بعد.', 'No drivers or escorts yet.')}</Empty>}
      <ul className="bus-list">
        {people.map((member) => <li key={member.accountId} className="bus-row" data-status={member.active ? undefined : 'skipped'}>
          <div><span className="bus-name">{member.name}</span><span className="bus-sub">{member.kind === 'driver' ? t('سائق', 'Driver') : t('مرافق', 'Escort')}</span></div>
          <div className="bus-actions">
            <Badge tone={member.active ? 'green' : 'slate'}>{member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
            <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { void act({op: 'resend-staff', id: member.accountId}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }}><Mail size={16}/><span className="kx-btn-text">{t('إعادة إرسال الدعوة', 'Resend the invitation')}</span></button>
            <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { void act({op: 'set-staff-active', id: member.accountId, active: !member.active}, member.active ? t('أُوقف الحساب وانتهت جلسته.', 'The account is off and its session has ended.') : t('أُعيد تفعيل الحساب.', 'The account is active again.')); }}><Power size={16}/><span className="kx-btn-text">{member.active ? t('إيقاف', 'Switch off') : t('تفعيل', 'Switch on')}</span></button>
          </div>
        </li>)}
      </ul>
    </Card>
  </>;
}
