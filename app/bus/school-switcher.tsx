'use client';
// A transport company's person works in several schools with one login: this is how he opens another one (docs/SCHOOL-BUS.md «The transport company»). The server issues the session of
// that school's account; the page is then loaded again as that school's own. Nothing shows for a person who has one school.
import {useState} from 'react';
import {School} from 'lucide-react';
import {busPost} from './bus-api';
import type {SchoolChoice} from './bus-types';
import type {Language} from '../../lib/bus-client';

export default function SchoolSwitcher({schools, company, language}: {schools: SchoolChoice[]; company: string; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  if (schools.length < 2) return null;
  const current = schools.find((school) => school.current) ?? schools[0];

  async function change(schoolId: string) {
    if (schoolId === current.schoolId || working) return;
    setWorking(true); setError('');
    const answer = await busPost<{ok: boolean}>({op: 'switch-school', schoolId});
    if (answer.ok) { window.location.reload(); return; }
    setWorking(false); setError(answer.error);
  }

  return <div className="bus-switcher">
    <label className="kx-field"><span><School size={16}/> {company ? t(`مدارس ${company}`, `Schools of ${company}`) : t('المدرسة', 'School')}</span>
      <select className="kx-select" value={current.schoolId} disabled={working} onChange={(event) => { void change(event.target.value); }} aria-label={t('انتقل إلى مدرسة أخرى', 'Open another school')}>
        {schools.map((school) => <option key={school.schoolId} value={school.schoolId}>{school.schoolName}</option>)}
      </select>
    </label>
    {error && <p className="bus-meta" role="alert">{error}</p>}
  </div>;
}
