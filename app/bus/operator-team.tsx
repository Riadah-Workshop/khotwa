'use client';
// The operator's team: the drivers and escorts of the school, one short line for each (his name, his role, the last digits of his sign-in number, the buses he crews) with a three-dot menu.
// Opening a person opens his own page (app/bus/staff-page.tsx): his name, sign-in number, password, papers and buses. A driver or an escort has no e-mail: the operator makes the
// account with the person's national ID or residence number and a password (typed, or made by the system and shown once). Switching a person off ends his session at once and takes
// him off every bus. One operator for the school is made by Student Affairs, never from here.
import {Bus, FileText, KeyRound, Mail, Pencil, Plus, Power, School, Trash2, Users} from 'lucide-react';
import {Badge, Card, Empty} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {NewStaffForm} from './staff-login';
import type {SendStaff} from './staff-login';
import StaffPage from './staff-page';
import {worstOf} from './subject-papers';
import {STATUS_TEXT, STATUS_TONE} from './paper-status';
import type {OperatorProps} from './operator-types';

export default function TeamTab(props: OperatorProps) {
  const {home, language, act, busy, editing, open, papers} = props;
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const people = home.staff.filter((member) => member.kind !== 'operator' && member.kind !== 'owner');
  const sendNew: SendStaff = (body) => act<{generatedPassword?: string}>({op: 'create-staff', ...body});
  // The state of each driver's papers, for the badge on his line.
  // «Move to another school» is for a driver of a school whose company has another school this person reaches (and when the team is not switched off for him).
  const canMove = (home.moveTo ?? []).length > 0 && !home.me.denied?.includes('team');
  const worstById = new Map((papers?.subjects ?? []).filter((subject) => subject.subjectKind === 'driver').map((subject) => [subject.subjectId, worstOf(subject.docs)]));

  // A person's own page replaces the list; Back returns to it.
  const opened = editing.kind === 'driver' ? people.find((member) => member.accountId === editing.id && !member.linked) : undefined;
  if (opened) return <StaffPage key={opened.accountId} member={opened} {...props}/>;

  return <>
    <Card tone="blue" icon={<Plus size={18}/>} title={t('سائق أو مرافق جديد', 'A new driver or escort')} description={t('بلا بريد إلكتروني: يدخل برقم هويته أو إقامته وكلمة السر التي تحددها. ثم افتحه من القائمة لرفع مستنداته وتحديد حافلاته.', 'No e-mail: he signs in with his national ID or residence number and the password you set. Then open him from the list to upload his papers and set his buses.')}>
      <NewStaffForm language={language} busy={busy} kinds={['driver', 'escort']} send={sendNew}/>
    </Card>
    <Card tone="slate" icon={<Users size={18}/>} title={`${t('الفريق', 'The team')} (${people.length})`}>
      {people.length === 0 && <Empty icon={<Users size={24}/>}>{t('لا يوجد سائقون أو مرافقون بعد.', 'No drivers or escorts yet.')}</Empty>}
      <ul className="bus-list">
        {people.map((member) => {
          const worst = worstById.get(member.accountId);
          const buses = home.buses.filter((bus) => bus.crew.some((entry) => entry.accountId === member.accountId)).map((bus) => bus.name);
          const line = [member.kind === 'driver' ? t('سائق', 'Driver') : t('مرافق', 'Escort'), member.loginId, buses.join('، ') || t('بلا حافلة', 'no bus')].filter(Boolean);
          return <li key={member.accountId} className="bus-row has-menu" data-status={member.active ? undefined : 'skipped'}>
            {member.linked
              ? <div><span className="bus-name">{member.name}</span><span className="bus-sub">{line.join(' • ')}</span></div>
              : <button type="button" className="bus-open" onClick={() => open('driver', member.accountId)} aria-label={`${t('فتح', 'Open')} ${member.name}`}>
                <span className="bus-name">{member.name}</span>
                <span className="bus-sub">{member.loginId ? <>{line[0]} • <bdi dir="ltr">{member.loginId}</bdi> • {line[2]}</> : line.join(' • ')}</span>
              </button>}
            <div className="bus-actions">
              <Badge tone={member.active ? 'green' : 'slate'}>{member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
              {member.linked && <Badge tone="violet">{t('من شركة النقل — يُدار من صاحب النقل', 'From the transport company — managed by its owner')}</Badge>}
              {!member.linked && worst && worst !== 'valid' && <Badge tone={STATUS_TONE[worst]}>{`${t('المستندات', 'Papers')}: ${language === 'en' ? STATUS_TEXT[worst].en : STATUS_TEXT[worst].ar}`}</Badge>}
              {!member.linked && <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${member.name}`} actions={[
                {label: t('فتح الحساب وتعديله', 'Open and edit the account'), icon: <Pencil size={18}/>, onSelect: () => open('driver', member.accountId)},
                {label: t('المستندات: رخصة القيادة والإقامة', 'Papers: licence and residence permit'), icon: <FileText size={18}/>, hidden: member.kind !== 'driver', onSelect: () => open('driver', member.accountId, 'papers')},
                {label: t('الحافلات التي يعمل عليها', 'The buses he crews'), icon: <Bus size={18}/>, onSelect: () => open('driver', member.accountId, 'buses')},
                {label: t('كلمة سر جديدة', 'New password'), icon: <KeyRound size={18}/>, hidden: !member.loginId, onSelect: () => open('driver', member.accountId, 'password')},
                {label: t('نقل إلى مدرسة أخرى', 'Move to another school'), icon: <School size={18}/>, hidden: !canMove || member.kind !== 'driver', onSelect: () => open('driver', member.accountId, 'move')},
                {label: t('إعادة إرسال الدعوة', 'Resend the invitation'), icon: <Mail size={18}/>, hidden: !!member.loginId, disabled: busy || !member.active,
                  onSelect: () => { void act({op: 'resend-staff', id: member.accountId}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }},
                {label: member.active ? t('إيقاف الحساب', 'Switch off') : t('تفعيل الحساب', 'Switch on'), icon: <Power size={18}/>, tone: member.active ? 'amber' : 'green', separatorBefore: true, disabled: busy,
                  onSelect: () => { void act({op: 'set-staff-active', id: member.accountId, active: !member.active}, member.active ? t('أُوقف الحساب وانتهت جلسته.', 'The account is off and its session has ended.') : t('أُعيد تفعيل الحساب.', 'The account is active again.')); }},
                {label: t('حذف الحساب', 'Delete the account'), icon: <Trash2 size={18}/>, tone: 'red', disabled: busy,
                  confirm: {message: t(`حذف حساب «${member.name}» نهائيًا؟ يخرج من كل الحافلات وتُحذف مستنداته وملفاتها، ويبقى ما سجّله من رحلات وأحداث كما هو.`, `Delete ${member.name}'s account for good? He leaves every bus and his papers and their files are deleted; the trips and events he recorded stay as they were.`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
                  onSelect: () => { void act({op: 'delete-staff', id: member.accountId}, t('حُذف الحساب.', 'The account was deleted.')); }},
              ]}/>}
            </div>
          </li>;
        })}
      </ul>
    </Card>
  </>;
}
