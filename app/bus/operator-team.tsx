'use client';
// The operator's team: the drivers and escorts of the school. A driver or an escort has no e-mail: the operator makes the account with the person's national ID or
// residence number and a password (typed, or made by the system and shown once), and gives a new password the same way if it is lost. Switching a person off ends his
// session at once and takes him off every bus. One operator for the school is made by Student Affairs, never from here.
import {Mail, Plus, Power, Users} from 'lucide-react';
import {Badge, Card, Empty} from '../ui/kx';
import {NewPassword, NewStaffForm} from './staff-login';
import type {SendStaff} from './staff-login';
import type {OperatorProps} from './operator-types';

export default function TeamTab({home, language, act, busy}: OperatorProps) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const people = home.staff.filter((member) => member.kind !== 'operator' && member.kind !== 'owner');
  const sendNew: SendStaff = (body) => act<{generatedPassword?: string}>({op: 'create-staff', ...body});

  return <>
    <Card tone="blue" icon={<Plus size={18}/>} title={t('سائق أو مرافق جديد', 'A new driver or escort')} description={t('بلا بريد إلكتروني: يدخل برقم هويته أو إقامته وكلمة السر التي تحددها.', 'No e-mail: he signs in with his national ID or residence number and the password you set.')}>
      <NewStaffForm language={language} busy={busy} kinds={['driver', 'escort']} send={sendNew}/>
    </Card>
    <Card tone="slate" icon={<Users size={18}/>} title={t('الفريق', 'The team')}>
      {people.length === 0 && <Empty icon={<Users size={24}/>}>{t('لا يوجد سائقون أو مرافقون بعد.', 'No drivers or escorts yet.')}</Empty>}
      <ul className="bus-list">
        {people.map((member) => <li key={member.accountId} className="bus-row" data-status={member.active ? undefined : 'skipped'}>
          <div><span className="bus-name">{member.name}</span><span className="bus-sub">{member.kind === 'driver' ? t('سائق', 'Driver') : t('مرافق', 'Escort')}{member.loginId && <> · <bdi dir="ltr">{member.loginId}</bdi></>}</span></div>
          <div className="bus-actions">
            <Badge tone={member.active ? 'green' : 'slate'}>{member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
            {member.linked && <Badge tone="violet">{t('من شركة النقل — يُدار من صاحب النقل', 'From the transport company — managed by its owner')}</Badge>}
            {!member.linked && (member.loginId
              ? <NewPassword language={language} busy={busy} name={member.name} send={(body) => act<{generatedPassword?: string}>({op: 'set-staff-password', id: member.accountId, ...body})}/>
              : <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { void act({op: 'resend-staff', id: member.accountId}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }}><Mail size={16}/><span className="kx-btn-text">{t('إعادة إرسال الدعوة', 'Resend the invitation')}</span></button>)}
            {!member.linked && <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { void act({op: 'set-staff-active', id: member.accountId, active: !member.active}, member.active ? t('أُوقف الحساب وانتهت جلسته.', 'The account is off and its session has ended.') : t('أُعيد تفعيل الحساب.', 'The account is active again.')); }}><Power size={16}/><span className="kx-btn-text">{member.active ? t('إيقاف', 'Switch off') : t('تفعيل', 'Switch on')}</span></button>}
          </div>
        </li>)}
      </ul>
    </Card>
  </>;
}
