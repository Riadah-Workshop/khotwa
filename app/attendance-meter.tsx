'use client';
// The class's attendance at a glance while the agent marks it: one bar split into on time, late and absent, with the
// share present in words and numbers. It only draws the counts the roster already has; it changes nothing it is given.
// Colour never stands alone: every segment is named with its count underneath, and the bar has a text equivalent.
import {Sparkles} from 'lucide-react';
import {useLocale} from './locale';
import {presentShare} from '../lib/home-insights';
import './attendance-identity.css';

const WORDS = {
  title: {ar: 'نسبة الحضور في الفصل', en: 'Attendance in this class'},
  onTime: {ar: 'حاضرون في الوقت', en: 'On time'},
  late: {ar: 'حضروا متأخرين', en: 'Late'},
  absent: {ar: 'غائبون', en: 'Absent'},
  full: {ar: 'حضور كامل', en: 'Everyone is here'},
};

export default function AttendanceMeter({total, late, absent}: {total: number; late: number; absent: number}) {
  const {language} = useLocale();
  const lang = language === 'en' ? 'en' : 'ar';
  const share = presentShare(total, absent);
  if (share === null) return null;
  const onTime = Math.max(total - absent - late, 0);
  const segments = [
    {key: 'ontime', label: WORDS.onTime[lang], count: onTime},
    {key: 'late', label: WORDS.late[lang], count: late},
    {key: 'absent', label: WORDS.absent[lang], count: absent},
  ];
  const text = `${WORDS.title[lang]}: ${share}%. ${segments.map((s) => `${s.label} ${s.count}`).join(lang === 'ar' ? '، ' : ', ')}`;
  return <section className="am no-print" aria-label={WORDS.title[lang]}>
    <div className="am-head">
      <span className="am-title">{WORDS.title[lang]}</span>
      <strong className="am-share">{`⁦${share}%⁩`}</strong>
      {absent === 0 && <span className="am-full"><Sparkles size={15} aria-hidden="true"/>{WORDS.full[lang]}</span>}
    </div>
    <div className="am-bar" role="img" aria-label={text}>
      {segments.filter((s) => s.count > 0).map((s) => <i key={s.key} className={`am-seg am-${s.key}`} style={{flexGrow: s.count}}/>)}
    </div>
    <ul className="am-legend">
      {segments.map((s) => <li key={s.key}><i className={`am-key am-${s.key}`} aria-hidden="true"/>{s.label} <b>{s.count}</b></li>)}
    </ul>
  </section>;
}
