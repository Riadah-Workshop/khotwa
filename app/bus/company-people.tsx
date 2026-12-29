'use client';
// «شركتي»: the owner's page for his transport company (docs/SCHOOL-BUS.md «The transport company»). The company's name and schools are the system administrator's; the owner chooses,
// for each operations manager and driver, which of the company's schools he works in and which actions are switched off for him. Everything here is saved as it is changed.
import {useCallback, useEffect, useState} from 'react';
import {Building2, KeyRound, Mail, Power, School, ShieldCheck, Users} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {NewPassword} from './staff-login';
import {companyGet, companyPost} from './bus-api';
import type {CompanyPerson, CompanySchool} from '../../lib/bus-companies';
import type {Capability} from '../../lib/bus-capabilities';
import type {Language} from '../../lib/bus-client';

type Label = {key: Capability; ar: string; en: string; hintAr: string; hintEn: string};
type Data = {company: {id: string; name: string; active: boolean}; schools: CompanySchool[]; people: CompanyPerson[]; capabilities: {operator: Label[]; driver: Label[]}};

export default function CompanyPeople({language, busy}: {language: Language; busy: boolean}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState('');
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState('');
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    void companyGet<Data>().then((answer) => {
      if (!live) return;
      if (answer.ok && answer.json) { setData(answer.json); setError(''); } else setError(answer.error);
    });
    return () => { live = false; };
  }, [tick]);

  /** One change, saved at once; a school the company could not give (a seat held by someone else) is told, not hidden. */
  async function change(accountId: string, body: Record<string, unknown>, done: string) {
    setSaving(accountId); setError(''); setNotice('');
    const answer = await companyPost<{blocked?: {name: string; schoolId: string; problem: string}[]}>({accountId, ...body});
    setSaving('');
    if (!answer.ok) { setError(answer.error); reload(); return; }
    const blocked = answer.json?.blocked ?? [];
    setNotice(blocked.length ? t('حُفظ، لكن بعض المدارس لم تُربط لأن فيها صاحب نقل أو مدير عمليات فعّالًا من خارج الشركة. أوقف حسابه ثم أعد الحفظ.', 'Saved, but some schools were not linked: they have an active owner or operations manager from outside the company. Switch his account off and save again.') : done);
    reload();
  }

  if (!data) return error ? <Notice tone="red" role="alert">{error}</Notice> : null;
  const schoolName = (id: string) => data.schools.find((school) => school.id === id)?.name ?? '';
  const people = data.people.filter((person) => person.kind !== 'owner');
  const owner = data.people.find((person) => person.kind === 'owner');

  return <Card tone="violet" icon={<Building2 size={18}/>} title={t(`شركتي: ${data.company.name}`, `My company: ${data.company.name}`)}
    description={t('المدارس التي تعمل فيها الشركة يحددها مدير النظام. مدير العمليات يُربط بكل مدارس الشركة تلقائيًا، وأنت تختار مدارس كل سائق، وتوقف أي إجراء لمن تريد.', 'The system administrator sets the schools the company works in. The operations manager is linked to every school of the company by himself; you choose each driver\'s schools, and switch off any action for anyone.')}>
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    {notice && <Notice tone="green" role="status">{notice}</Notice>}
    <p className="co-sub"><School size={16}/> {t('مدارس الشركة', 'The company\'s schools')}</p>
    <ul className="bus-list">
      {data.schools.map((school) => <li key={school.id} className="bus-row"><div><span className="bus-name">{school.name}</span>{school.city && <span className="bus-sub">{school.city}</span>}</div>{!school.active && <Badge tone="slate">{t('موقوفة', 'Off')}</Badge>}</li>)}
    </ul>
    {owner && <p className="bus-meta">{t('صاحب النقل: ', 'Owner: ')}<strong>{owner.name}</strong> · {owner.homeSchoolName}</p>}
    <p className="co-sub"><Users size={16}/> {t('مدير العمليات والسائقون', 'Operations manager and drivers')}</p>
    {people.length === 0 && <Empty icon={<Users size={24}/>}>{t('لا يوجد مدير عمليات أو سائقون في الشركة بعد. يُضافون من حسابات المدارس، ويربطهم مدير النظام بالشركة.', 'No operations manager or drivers in the company yet. They are made in the schools and joined to the company by the system administrator.')}</Empty>}
    {people.map((person) => {
      const labels = person.kind === 'operator' ? data.capabilities.operator : data.capabilities.driver;
      const working = busy || saving === person.id;
      const all = person.kind === 'operator' && person.scope === 'all';
      const current = person.schoolIds.filter((id) => id !== person.homeSchoolId);
      const saveSchools = (ids: string[]) => { void change(person.id, {op: 'set-schools', schoolIds: ids}, t('حُفظت المدارس.', 'The schools were saved.')); };
      const toggleSchool = (schoolId: string, on: boolean) => saveSchools(on ? [...new Set([...current, schoolId])] : current.filter((id) => id !== schoolId));
      const toggleAction = (key: Capability, allowed: boolean) => {
        const next = new Set<Capability>(person.denied);
        if (allowed) next.delete(key); else next.add(key);
        void change(person.id, {op: 'set-denied', denied: [...next]}, t('حُفظت الصلاحيات.', 'The actions were saved.'));
      };
      return <div key={person.id} className="co-person" data-status={person.active ? undefined : 'skipped'}>
        <div className="co-head">
          <button type="button" className="bus-open" aria-expanded={openId === person.id} onClick={() => setOpenId(openId === person.id ? '' : person.id)}>
            <span className="bus-name">{person.name}</span><span className="bus-sub">{person.kind === 'operator' ? t('مدير العمليات', 'Operations manager') : t('سائق', 'Driver')} · {t('حسابه الأصلي في', 'His own account is in')} {person.homeSchoolName}{person.loginHint && <> · <bdi dir="ltr">{person.loginHint}</bdi></>}</span>
          </button>
          <div className="bus-actions">
            <Badge tone={person.active ? 'green' : 'slate'}>{person.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
            <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${person.name}`} actions={[
              {label: openId === person.id ? t('إخفاء المدارس والإجراءات', 'Hide the schools and actions') : t('المدارس والإجراءات المسموحة', 'The schools and the actions allowed'), icon: <School size={18}/>, onSelect: () => setOpenId(openId === person.id ? '' : person.id)},
              {label: person.kind === 'driver' ? t('كلمة سر جديدة', 'New password') : t('إعادة إرسال الدعوة', 'Send the invitation again'), icon: person.kind === 'driver' ? <KeyRound size={18}/> : <Mail size={18}/>, disabled: working,
                onSelect: () => { if (person.kind === 'driver') setOpenId(person.id); else void change(person.id, {op: 'resend'}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }},
              {label: person.active ? t('إيقاف الحساب في كل المدارس', 'Switch off in every school') : t('تفعيل الحساب', 'Switch on'), icon: <Power size={18}/>, tone: person.active ? 'amber' : 'green', separatorBefore: true, disabled: working,
                onSelect: () => { void change(person.id, {op: 'set-active', active: !person.active}, person.active ? t('أُوقف الحساب في كل المدارس.', 'The account is off in every school.') : t('فُعّل الحساب.', 'The account is on.')); }},
            ]}/>
          </div>
        </div>
        {openId === person.id && <>
        {person.kind === 'driver' && <div className="bus-actions" style={{justifyContent: 'flex-start'}}>
          <NewPassword language={language} busy={working} name={person.name} send={(body) => companyPost<{generatedPassword?: string}>({op: 'set-password', accountId: person.id, ...body})}/>
        </div>}
        <p className="co-sub"><School size={16}/> {t('المدارس التي يعمل فيها', 'The schools he works in')}</p>
        {person.kind === 'operator' && <label className="kx-check"><input type="checkbox" checked={all} disabled={working} onChange={(event) => { if (event.target.checked) void change(person.id, {op: 'set-scope-all'}, t('رُبط بكل مدارس الشركة، وبكل مدرسة تُضاف لاحقًا.', 'Linked to every school of the company, and to any added later.')); else saveSchools(current); }}/><span>{t('كل مدارس الشركة تلقائيًا (والمدارس التي تُضاف لاحقًا)', 'Every school of the company, automatically (also those added later)')}</span></label>}
        <div className="co-checks">
          {data.schools.map((school) => {
            const home = school.id === person.homeSchoolId;
            return <label key={school.id} className="kx-check"><input type="checkbox" checked={person.schoolIds.includes(school.id)} disabled={working || home || all} onChange={(event) => toggleSchool(school.id, event.target.checked)}/><span>{school.name}{home && <small>{t('مدرسته الأصلية', 'His own school')}</small>}</span></label>;
          })}
        </div>
        <p className="co-sub"><ShieldCheck size={16}/> {t('الإجراءات المسموحة له', 'The actions he may take')}</p>
        <div className="co-checks">
          {labels.map((label) => <label key={label.key} className="kx-check"><input type="checkbox" checked={!person.denied.includes(label.key)} disabled={working} onChange={(event) => toggleAction(label.key, event.target.checked)}/><span>{language === 'en' ? label.en : label.ar}<small>{language === 'en' ? label.hintEn : label.hintAr}</small></span></label>)}
        </div>
        </>}
        <p className="bus-meta">{t('يعمل حاليًا في: ', 'Works now in: ')}{person.schoolIds.map(schoolName).filter(Boolean).join(language === 'en' ? ', ' : '، ')}</p>
      </div>;
    })}
  </Card>;
}
