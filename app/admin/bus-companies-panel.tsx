'use client';
// «شركات النقل»: the transport companies (app/api/admin/bus-companies, lib/bus-companies.ts, docs/SCHOOL-BUS.md «The transport company»). The system administrator gives each company its name and the
// schools it works in, and joins its owner, its operations manager and its drivers to it (they are made in one of its schools, in the accounts list below). From then on the owner and the operations
// manager are linked to every school of the company by themselves, and the owner chooses the rest from his own page.
import {useCallback, useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Building2, Check, Link2, Plus, RefreshCw, Trash2, Unlink} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {requestApi} from '../../lib/client-api';
import type {Candidate, CompanyOverview, CompanySchool} from '../../lib/bus-companies';

type Data = {companies: CompanyOverview[]; freeSchools: CompanySchool[]; candidates: Candidate[]};
type Blocked = {name: string; schoolId: string; problem: string}[];
const KIND = {owner: ['صاحب النقل', 'Owner'], operator: ['مدير العمليات', 'Operations manager'], driver: ['سائق', 'Driver'], escort: ['مرافق', 'Escort']} as const;

export default function BusCompaniesPanel({en}: {en: boolean}) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [blocked, setBlocked] = useState<Blocked>([]);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    requestApi('/api/admin/bus-companies')
      .then((answer: Data) => { if (alive) { setData(answer); setLoadError(''); } })
      .catch((e: unknown) => { if (alive) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل الشركات.', 'The companies could not be loaded.')); });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, en]);

  async function post(body: Record<string, unknown>, done: string): Promise<boolean> {
    setBusy(true); setError(''); setNotice(''); setBlocked([]);
    try {
      const answer = await requestApi('/api/admin/bus-companies', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}) as {blocked?: Blocked};
      setNotice(done); setBlocked(answer.blocked ?? []);
      reload();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر تنفيذ الطلب.', 'The request failed.'));
      return false;
    } finally { setBusy(false); }
  }
  async function create(event: FormEvent) {
    event.preventDefault();
    if (await post({op: 'create', name}, t('أُنشئت الشركة. اختر مدارسها ثم اربط صاحب النقل ومدير العمليات.', 'The company was made. Choose its schools, then join its owner and operations manager.'))) setName('');
  }
  const schoolLabel = (id: string, schools: CompanySchool[]) => schools.find((school) => school.id === id)?.name ?? id;

  return <>
    <Card tone="violet" icon={<Building2 size={18}/>} title={t('شركات النقل المدرسي', 'School transport companies')}
      description={t('شركة النقل تخدم عدة مدارس. تحدد أنت اسمها ومدارسها، ويُربط صاحب النقل ومدير العمليات بكل مدارسها تلقائيًا، ويختار صاحب النقل مدارس كل سائق ويوقف ما يشاء من إجراءات. المدرسة تتبع شركة واحدة فقط.', 'A transport company serves several schools. You set its name and schools; the owner and the operations manager are linked to all of them by themselves, and the owner chooses each driver\'s schools and switches actions off. A school belongs to one company.')}>
      {loadError && <Notice tone="red" role="alert">{loadError}</Notice>}
      {error && <Notice tone="red" role="alert">{error}</Notice>}
      {notice && <Notice tone="green" role="status">{notice}</Notice>}
      {blocked.length > 0 && <Notice tone="amber" role="status" title={t('لم تُربط بعض المدارس', 'Some schools were not linked')}>
        {blocked.map((entry, index) => <p key={index}>{entry.name}: {data ? schoolLabel(entry.schoolId, data.companies.flatMap((company) => company.schools)) : entry.schoolId} — {entry.problem === 'school_busy' ? t('فيها حساب فعّال من خارج الشركة (أوقفه ثم أعد الربط)', 'it has an active account from outside the company (switch it off, then link again)') : entry.problem === 'limit' ? t('وصلت المدرسة حد الحسابات', 'the school is at its account limit') : entry.problem}</p>)}
      </Notice>}
      <form className="kx-btn-row" onSubmit={(event) => { void create(event); }}>
        <label className="kx-field">{t('اسم الشركة', 'Company name')}<input className="kx-input" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)}/></label>
        <button className="kx-btn is-solid" disabled={busy || name.trim().length < 2}><Plus size={18}/><span className="kx-btn-text">{t('إنشاء الشركة', 'Make the company')}</span></button>
      </form>
    </Card>

    {data && data.companies.length === 0 && <Empty icon={<Building2 size={24}/>}>{t('لا توجد شركات نقل بعد.', 'No transport companies yet.')}</Empty>}
    {data?.companies.map((company) => <CompanyCard key={company.id} company={company} data={data} busy={busy} en={en} post={post}/>)}
  </>;
}

function CompanyCard({company, data, busy, en, post}: {company: CompanyOverview; data: Data; busy: boolean; en: boolean; post: (body: Record<string, unknown>, done: string) => Promise<boolean>}) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const [title, setTitle] = useState(company.name);
  const [picked, setPicked] = useState('');
  const inCompany = new Set(company.schools.map((school) => school.id));
  const choices = [...company.schools, ...data.freeSchools].sort((a, b) => a.name.localeCompare(b.name));
  const homes = new Set(company.people.map((person) => person.homeSchoolId));
  const candidates = data.candidates.filter((candidate) => inCompany.has(candidate.schoolId));
  const toggle = (schoolId: string, on: boolean) => {
    const next = on ? [...inCompany, schoolId] : [...inCompany].filter((id) => id !== schoolId);
    void post({op: 'set-schools', id: company.id, schoolIds: next}, t('حُفظت مدارس الشركة.', 'The company\'s schools were saved.'));
  };

  return <Card tone="blue" icon={<Building2 size={18}/>} title={company.name}
    actions={<><Badge tone="blue">{t(`${company.schools.length} مدارس`, `${company.schools.length} schools`)}</Badge><Badge tone="slate">{t(`${company.drivers} سائقون`, `${company.drivers} drivers`)}</Badge>
      <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${company.name}`} actions={[
        {label: t('إعادة الربط', 'Link again'), icon: <RefreshCw size={18}/>, disabled: busy, onSelect: () => { void post({op: 'sync', id: company.id}, t('رُبط الجميع بمدارسهم من جديد.', 'Everybody was linked again.')); }},
        {label: t('حذف الشركة', 'Delete the company'), icon: <Trash2 size={18}/>, tone: 'red', separatorBefore: true, disabled: busy,
          confirm: {message: t('حذف الشركة؟ تُحذف الروابط وتبقى حسابات الجميع في مدارسهم كما كانت قبل الشركات.', 'Delete the company? The links go; everybody\'s own account stays in his school as before companies.'), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
          onSelect: () => { void post({op: 'delete', id: company.id}, t('حُذفت الشركة.', 'The company was deleted.')); }},
      ]}/></>}>
    <div className="kx-btn-row">
      <label className="kx-field">{t('اسم الشركة', 'Company name')}<input className="kx-input" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)}/></label>
      <button type="button" className="kx-btn" disabled={busy || title.trim().length < 2 || title.trim() === company.name} onClick={() => { void post({op: 'rename', id: company.id, name: title}, t('حُفظ الاسم.', 'The name was saved.')); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ الاسم', 'Save the name')}</span></button>
    </div>

    <p className="co-sub">{t('مدارس الشركة', 'The company\'s schools')}</p>
    <div className="co-checks">
      {choices.map((school) => <label key={school.id} className="kx-check"><input type="checkbox" checked={inCompany.has(school.id)} disabled={busy || (inCompany.has(school.id) && homes.has(school.id))} onChange={(event) => toggle(school.id, event.target.checked)}/><span>{school.name}{homes.has(school.id) && <small>{t('فيها حساب أصلي لأحد أفراد الشركة', 'one of the company\'s people has his own account here')}</small>}</span></label>)}
    </div>
    {choices.length === 0 && <p className="bus-meta">{t('لا توجد مدارس متاحة: كل المدارس تتبع شركات.', 'No school is free: every school belongs to a company.')}</p>}

    <p className="co-sub">{t('أفراد الشركة', 'The company\'s people')}</p>
    {company.people.length === 0 && <p className="bus-meta">{t('لم يُربط أحد بعد. أنشئ الحساب في إحدى مدارس الشركة (تبويب حسابات النقل أدناه) ثم اربطه هنا، أو أنشئ صاحب النقل/مدير العمليات داخل مدرسة تتبع الشركة فيرتبط تلقائيًا.', 'Nobody is joined yet. Make the account in one of the company\'s schools (the transport accounts below) and join it here, or make the owner/operations manager inside a school of the company and he joins by himself.')}</p>}
    <ul className="bus-list">
      {company.people.map((person) => <li key={person.id} className="bus-row has-menu" data-status={person.active ? undefined : 'skipped'}>
        <div><span className="bus-name">{person.name}</span><span className="bus-sub">{KIND[person.kind][en ? 1 : 0]} · {person.homeSchoolName} · {t('يعمل في', 'works in')} {person.schoolIds.length} {t('مدارس', 'schools')}</span></div>
        <div className="bus-actions">
          <Badge tone={person.active ? 'green' : 'slate'}>{person.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
          <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${person.name}`} actions={[
            {label: t('إخراج من الشركة', 'Take out of the company'), icon: <Unlink size={18}/>, tone: 'amber', disabled: busy,
              confirm: {message: t('إخراجه من الشركة؟ تُحذف حساباته في المدارس الأخرى ويبقى حسابه في مدرسته.', 'Take him out? His accounts in the other schools go; his own account stays.'), yes: t('نعم', 'Yes'), no: t('لا', 'No')},
              onSelect: () => { void post({op: 'detach', accountId: person.id}, t('أُخرج من الشركة.', 'He was taken out of the company.')); }},
          ]}/>
        </div>
      </li>)}
    </ul>

    <div className="kx-btn-row">
      <label className="kx-field">{t('ربط حساب موجود', 'Join an existing account')}
        <select className="kx-select" value={picked} onChange={(event) => setPicked(event.target.value)}>
          <option value="">{t('اختر حسابًا من مدارس الشركة…', 'Choose an account from the company\'s schools…')}</option>
          {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} — {KIND[candidate.kind][en ? 1 : 0]} — {candidate.schoolName}</option>)}
        </select>
      </label>
      <button type="button" className="kx-btn is-solid" disabled={busy || !picked} onClick={() => { void post({op: 'attach', companyId: company.id, accountId: picked}, t('رُبط الحساب بالشركة.', 'The account was joined to the company.')).then((ok) => { if (ok) setPicked(''); }); }}><Link2 size={18}/><span className="kx-btn-text">{t('ربط', 'Join')}</span></button>
    </div>

  </Card>;
}
