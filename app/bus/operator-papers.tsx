'use client';
// The papers of the school's buses and drivers at a glance («المستندات»): one line for each bus and each driver (its name, and the state of each of its papers), with a three-dot menu
// that opens the bus's or the driver's own page at its papers, where they are added, replaced and deleted. A paper that ends within 30 days, has ended, or was never uploaded is
// flagged here and counted on the «Today» tab. The papers warn; they never stop a trip (docs/SCHOOL-BUS.md «The fleet and its papers»). Only the transport's office sees this tab; a
// driver sees his own papers in «مستنداتي الرقمية» (app/bus/crew-papers.tsx).
import type {ReactNode} from 'react';
import {Bus, FileText, UserRound} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {worstOf} from './subject-papers';
import type {PapersOut, SubjectPapers} from '../../lib/bus-documents';
import type {OpenTarget} from './operator-types';
import {STATUS_TEXT, STATUS_TONE} from './paper-status';
import type {Language} from '../../lib/bus-client';

type Props = {language: Language; /** Opens the bus's or the driver's own page. */ open: OpenTarget; /** Every bus's and driver's papers (null until they are fetched), and the refusal if there was one. */ papers: PapersOut | null; error: string};

export default function PapersTab({language, open, papers: data, error}: Props) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);

  if (!data) return <>{error ? <Notice tone="red" role="alert">{error}</Notice> : <Empty icon={<FileText size={24}/>}>{t('جارٍ التحميل…', 'Loading…')}</Empty>}</>;
  const buses = data.subjects.filter((subject) => subject.subjectKind === 'bus');
  const drivers = data.subjects.filter((subject) => subject.subjectKind === 'driver');
  const {expired, soon, missing} = data.totals;

  const line = (subject: SubjectPapers) => {
    const worst = worstOf(subject.docs);
    return <li key={`${subject.subjectKind}:${subject.subjectId}`} className="bus-row" data-status={worst === 'expired' ? 'skipped' : undefined}>
      <div>
        <span className="bus-name">{subject.subjectKind === 'bus' ? <Bus size={14}/> : <UserRound size={14}/>} {subject.name}</span>
        <span className="bus-sub">{[subject.sub, ...subject.docs.map((doc) => `${language === 'en' ? doc.label.en : doc.label.ar}: ${language === 'en' ? STATUS_TEXT[doc.status].en : STATUS_TEXT[doc.status].ar}`)].filter(Boolean).join(' • ')}</span>
      </div>
      <div className="bus-actions">
        <Badge tone={STATUS_TONE[worst]}>{language === 'en' ? STATUS_TEXT[worst].en : STATUS_TEXT[worst].ar}</Badge>
        <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${subject.name}`} actions={[
          {label: subject.subjectKind === 'bus' ? t('فتح الحافلة ومستنداتها', 'Open the bus and its papers') : t('فتح السائق ومستنداته', 'Open the driver and his papers'), icon: <FileText size={18}/>, onSelect: () => open(subject.subjectKind, subject.subjectId, 'papers')},
          {label: subject.subjectKind === 'bus' ? t('فتح الحافلة', 'Open the bus') : t('فتح السائق', 'Open the driver'), icon: subject.subjectKind === 'bus' ? <Bus size={18}/> : <UserRound size={18}/>, onSelect: () => open(subject.subjectKind, subject.subjectId)},
        ]}/>
      </div>
    </li>;
  };
  const group = (list: SubjectPapers[], icon: ReactNode, title: string, none: string) => <Card tone={list.some((subject) => worstOf(subject.docs) === 'expired') ? 'red' : list.every((subject) => worstOf(subject.docs) === 'valid') ? 'green' : 'amber'} icon={icon} title={`${title} (${list.length})`}>
    {list.length === 0 ? <p className="bus-meta">{none}</p> : <ul className="bus-list">{list.map(line)}</ul>}
  </Card>;

  return <>
    {error && <Notice tone="red" role="alert">{error}</Notice>}
    <Card tone={expired > 0 ? 'red' : soon + missing > 0 ? 'amber' : 'green'} icon={<FileText size={18}/>} title={t('مستندات الحافلات والسائقين', 'Papers of the buses and drivers')} description={t('استمارة السيارة والفحص الدوري لكل حافلة، ورخصة القيادة والإقامة لكل سائق. افتح الحافلة أو السائق من قائمة ⋮ لإضافة مستند أو تعديله. تنبّه الشاشة قبل الانتهاء بثلاثين يومًا ولا توقف أي رحلة.', 'The vehicle registration and the periodic inspection of each bus, the driving licence and the residence permit of each driver. Open the bus or the driver from the ⋮ menu to add or change a paper. The screen warns thirty days before a paper ends and never stops a trip.')}>
      <div className="bus-actions">
        <Badge tone={expired > 0 ? 'red' : 'slate'}>{expired} {t('منتهية', 'expired')}</Badge>
        <Badge tone={soon > 0 ? 'amber' : 'slate'}>{soon} {t('تنتهي قريبًا', 'ending soon')}</Badge>
        <Badge tone={missing > 0 ? 'amber' : 'slate'}>{missing} {t('غير مرفوعة', 'not uploaded')}</Badge>
      </div>
    </Card>
    {group(buses, <Bus size={18}/>, t('الحافلات', 'Buses'), t('لا توجد حافلات بعد.', 'No buses yet.'))}
    {group(drivers, <UserRound size={18}/>, t('السائقون', 'Drivers'), t('لا يوجد سائقون بعد. أنشئهم من تبويب «الفريق».', 'No drivers yet. Make them in the «Team» tab.'))}
  </>;
}
