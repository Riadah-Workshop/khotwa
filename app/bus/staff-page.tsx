'use client';
// The page of ONE driver or escort, opened from his line in the «الفريق» list: his name, his sign-in number (a mistake in it is put right here), whether the account is on, a new
// password, his papers (the driving licence and the residence permit: add, replace, change the day, ask him to scan again, delete) and the buses he crews. One «Save» keeps the name,
// the account's state and the buses together; a driver of a transport company can also be moved to another school of it (app/bus/move-school.tsx). A person of a transport company who works here from his own school has no page here: he is managed from his own account (the «Company» tab).
import {useEffect, useState} from 'react';
import {Bus, Check, FileText, KeyRound, Mail, Trash2, UserRound} from 'lucide-react';
import {Badge, EditorView} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {useAsk} from '../ui/ask';
import {NewPassword} from './staff-login';
import {SubjectPapersPanel} from './subject-papers';
import MoveSchool from './move-school';
import type {OperatorProps} from './operator-types';
import type {StaffOut} from './bus-types';

/** The number as people write it (digits in either script, spaces): the server reads it the same way; this only tells the person early that it is not ten digits. */
const digitsOf = (value: string) => value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[\s-]/g, '');
const idOk = (value: string) => /^[12]\d{9}$/.test(digitsOf(value));

export default function StaffPage({member, home, language, act, busy, editing, setEditing, changed}: OperatorProps & {member: StaffOut}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node} = useAsk();
  const isDriver = member.kind === 'driver';
  const [name, setName] = useState(member.name);
  const [active, setActive] = useState(member.active);
  const [number, setNumber] = useState('');
  const crewed = home.buses.filter((bus) => bus.crew.some((entry) => entry.accountId === member.accountId)).map((bus) => bus.id);
  const [buses, setBuses] = useState<string[]>(crewed);
  const nameDirty = name.trim() !== member.name;
  const activeDirty = active !== member.active;
  const busesDirty = [...buses].sort().join(',') !== [...crewed].sort().join(',');
  const dirty = nameDirty || activeDirty || busesDirty;
  const back = () => setEditing({kind: '', id: '', section: ''});
  // Only a driver moves (an escort belongs to his school), and only where the company has another school this person reaches.
  const moveTo = isDriver && !home.me.denied?.includes('team') ? home.moveTo ?? [] : [];
  const toggleBus = (id: string) => setBuses((list) => (list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]));

  const section = editing.kind === 'driver' && editing.id === member.accountId ? editing.section : '';
  useEffect(() => {
    if (!section) return;
    const timer = setTimeout(() => document.getElementById(`staff-sec-${section}`)?.scrollIntoView({block: 'start'}), 60);
    return () => clearTimeout(timer);
  }, [section]);

  async function save() {
    const done = t('حُفظت بيانات الحساب.', 'The account was saved.');
    const steps: Record<string, unknown>[] = [];
    if (nameDirty) steps.push({op: 'rename-staff', id: member.accountId, fullName: name});
    // The buses go before the account is switched off: switching off takes him off every bus anyway.
    for (const bus of home.buses) {
      const was = crewed.includes(bus.id), now = buses.includes(bus.id);
      if (was === now) continue;
      const ids = bus.crew.map((entry) => entry.accountId).filter((id) => id !== member.accountId);
      steps.push({op: 'set-crew', busId: bus.id, accountIds: now ? [...ids, member.accountId] : ids});
    }
    if (activeDirty) steps.push({op: 'set-staff-active', id: member.accountId, active});
    for (const [index, step] of steps.entries()) {
      const answer = await act(step, index === steps.length - 1 ? done : undefined);
      if (!answer.ok) return;
    }
  }
  async function changeNumber() {
    const answer = await act({op: 'set-staff-login', id: member.accountId, identifier: digitsOf(number)}, t('تغيّر رقم الدخول وانتهت جلساته. كلمة السر كما هي.', 'The sign-in number was changed and his sessions have ended. The password is the same.'));
    if (answer.ok) setNumber('');
  }
  async function remove() {
    const answer = await act({op: 'delete-staff', id: member.accountId}, t('حُذف الحساب.', 'The account was deleted.'));
    if (answer.ok) back();
  }

  return <EditorView title={member.name} icon={<UserRound size={22}/>} tone={member.active ? 'teal' : 'slate'}
    description={[isDriver ? t('سائق', 'Driver') : t('مرافق', 'Escort'), member.loginId, member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')].filter(Boolean).join(' • ')}
    onBack={back} backLabel={t('الفريق', 'Team')} dirty={dirty}
    dirtyMessage={t('لم تحفظ تغييراتك على هذا الحساب. تجاهلها والعودة؟', 'You have not saved your changes to this account. Drop them and go back?')} keepLabel={t('أبقِ التعديل', 'Keep editing')} discardLabel={t('تجاهل وعودة', 'Drop and go back')}
    actions={<>
      <button type="button" className="kx-btn is-solid" disabled={busy || !dirty || name.trim().length < 3} onClick={() => { void save(); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
      <ActionMenu label={`${t('المزيد', 'More')}: ${member.name}`} actions={[
        {label: t('حذف الحساب', 'Delete the account'), icon: <Trash2 size={18}/>, tone: 'red', disabled: busy,
          confirm: {message: t(`حذف حساب «${member.name}» نهائيًا؟ يخرج من كل الحافلات وتُحذف مستنداته وملفاتها، ويبقى ما سجّله من رحلات وأحداث كما هو. إن أردت إيقافه فقط فأوقفه بدلًا من الحذف.`, `Delete ${member.name}'s account for good? He leaves every bus and his papers and their files are deleted; the trips and events he recorded stay as they were. To only stop him, switch him off instead.`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
          onSelect: () => { void remove(); }},
      ]}/>
    </>}>
    {node}
    <section className="bus-section" id="staff-sec-details" aria-label={t('بيانات الحساب', 'Account details')}>
      <h3 className="bus-stophead"><span><UserRound size={16}/> {t('بيانات الحساب', 'Account details')}</span><Badge tone={member.active ? 'green' : 'slate'}>{member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge></h3>
      <div className="bus-form">
        <div className="bus-form-row">
          <label className="kx-field">{t('الاسم الكامل', 'Full name')}<input className="kx-input" value={name} maxLength={100} onChange={(event) => setName(event.target.value)}/></label>
        </div>
        <label className="kx-field"><span><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)}/> {t('الحساب فعّال (إيقافه ينهي جلسته فورًا ويُخرجه من كل الحافلات)', 'The account is on (switching it off ends his session at once and takes him off every bus)')}</span></label>
      </div>
    </section>

    <section className="bus-section" id="staff-sec-password" aria-label={t('الدخول وكلمة السر', 'Sign-in and password')}>
      <h3 className="bus-stophead"><span><KeyRound size={16}/> {t('الدخول وكلمة السر', 'Sign-in and password')}</span></h3>
      {member.loginId ? <>
        <p className="bus-meta">{t('يدخل برقم هويته أو إقامته. الرقم الحالي: ', 'He signs in with his national ID or residence number. The current number: ')}<bdi dir="ltr">{member.loginId}</bdi></p>
        <div className="bus-form-row">
          <label className="kx-field">{t('رقم جديد (إن كان الرقم خاطئًا)', 'A new number (if this one is wrong)')}<input className="kx-input" dir="ltr" inputMode="numeric" autoComplete="off" value={number} maxLength={14} placeholder="1xxxxxxxxx / 2xxxxxxxxx" onChange={(event) => setNumber(event.target.value)}/></label>
          <button type="button" className="kx-btn" disabled={busy || !idOk(number)} onClick={() => ask({message: t('تغيير رقم الدخول ينهي جلسات هذا الحساب فورًا، ويدخل بعدها بالرقم الجديد وكلمة السر نفسها. متابعة؟', 'Changing the sign-in number ends every session of this account at once; after that he signs in with the new number and the same password. Go on?'), yes: t('نعم، غيّر الرقم', 'Yes, change it'), no: t('لا', 'No'), danger: true, run: () => { void changeNumber(); }})}><Check size={18}/><span className="kx-btn-text">{t('تغيير الرقم', 'Change the number')}</span></button>
        </div>
        <div className="bus-actions" style={{justifyContent: 'flex-start'}}>
          <NewPassword language={language} busy={busy} name={member.name} send={(body) => act<{generatedPassword?: string}>({op: 'set-staff-password', id: member.accountId, ...body})}/>
        </div>
      </> : <>
        <p className="bus-meta">{t('هذا الحساب يدخل بالبريد الإلكتروني. إن نسي كلمة السر فأعد إرسال الدعوة إليه.', 'This account signs in with an e-mail. If he forgot the password, send the invitation again.')}</p>
        <div className="bus-actions" style={{justifyContent: 'flex-start'}}>
          <button type="button" className="kx-btn" disabled={busy || !member.active} onClick={() => { void act({op: 'resend-staff', id: member.accountId}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }}><Mail size={16}/><span className="kx-btn-text">{t('إعادة إرسال الدعوة', 'Resend the invitation')}</span></button>
        </div>
      </>}
    </section>

    {isDriver && <section className="bus-section" id="staff-sec-papers" aria-label={t('مستندات السائق', 'Driver papers')}>
      <h3 className="bus-stophead"><span><FileText size={16}/> {t('مستندات السائق: رخصة القيادة والإقامة', 'Driver papers: licence and residence permit')}</span></h3>
      <p className="bus-meta">{t('يمكنك رفعها هنا بدلًا من السائق، أو طلب إعادة مسح مستند منه من قائمة ⋮. ملف PDF أو صورة JPG لا يتجاوز 2 ميغابايت، وتاريخ الانتهاء.', 'You can upload them here for him, or ask him to scan a paper again from the ⋮ menu. A PDF or a JPG of at most 2 MB, and the day it ends.')}</p>
      <SubjectPapersPanel subjectKind="driver" subjectId={member.accountId} language={language} changed={changed}/>
    </section>}

    <section className="bus-section" id="staff-sec-buses" aria-label={t('الحافلات', 'Buses')}>
      <h3 className="bus-stophead"><span><Bus size={16}/> {t('الحافلات التي يعمل عليها', 'The buses he crews')}</span>{busesDirty && <Badge tone="amber">{t('لم يُحفظ', 'Not saved')}</Badge>}</h3>
      {home.buses.length === 0 ? <p className="bus-meta">{t('لا توجد حافلات بعد. أضفها من تبويب «الحافلات».', 'No buses yet. Add them in the «Buses» tab.')}</p> : <div className="bus-chips">
        {home.buses.map((bus) => <label key={bus.id} className="kx-btn is-small"><input type="checkbox" checked={buses.includes(bus.id)} onChange={() => toggleBus(bus.id)}/> {bus.name}{bus.active ? '' : ` — ${t('موقوفة', 'off')}`}</label>)}
      </div>}
    </section>

    {moveTo.length > 0 && <MoveSchool kind="driver" id={member.accountId} name={member.name} targets={moveTo} language={language} act={act} busy={busy} dirty={dirty} after={back}/>}
  </EditorView>;
}
