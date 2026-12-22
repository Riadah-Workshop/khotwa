'use client';
// The children who will not ride because their parent sent an absence excuse (docs/SCHOOL-BUS.md): today's, and those of the next school day, so the driver and the
// operator know the evening before. The name, the bus, the stop and the day only: the kind of absence and the parent's words stay with Student Affairs.
import {UserRound} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Card} from '../ui/kx';
import type {AbsenceOut} from './bus-types';
import {say} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import {addDays} from '../../lib/school-calendar';

export default function AbsenceList({absences, language}: {absences: {today: string; next: string; list: AbsenceOut[]}; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const days = [
    {day: absences.today, title: t('لن يركبوا اليوم', 'Not riding today')},
    {day: absences.next, title: absences.next === addDays(absences.today, 1) ? t('لن يركبوا غدًا', 'Not riding tomorrow') : `${t('لن يركبوا يوم', 'Not riding on')} ${absences.next}`},
  ];
  return <>
    {days.map(({day, title}) => {
      const rows = absences.list.filter((row) => row.days.includes(day));
      if (!rows.length) return null;
      return <Card key={day} tone="amber" icon={<UserRound size={18}/>} title={`${title} (${rows.length})`}
        description={t('أرسل أولياء أمورهم عذر غياب. يُسجَّلون «لا يركبون» تلقائيًا عند بدء الرحلة.', 'Their parents sent an absence excuse. They are marked «not riding» when the trip starts.')}>
        <ul className="bus-list">
          {rows.map((row) => <li key={`${row.studentId}-${row.routeName}`} className="bus-row">
            <div><span className="bus-name">{row.name}</span><span className="bus-sub">{row.busName} • {row.routeName} • {say(DIRECTION_LABELS[row.direction], language)} • {row.stopName}</span></div>
          </li>)}
        </ul>
      </Card>;
    })}
  </>;
}
