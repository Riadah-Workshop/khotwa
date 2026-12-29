'use client';
// «نقل إلى مدرسة أخرى»: the part of a bus's page and of a driver's page that moves it to another school of the same transport company. The bus (or the driver) then appears under that
// ONE school only, and the person who runs the company's schools (the owner, an operations manager who works in both, the system administrator) controls it from there. Nothing here decides
// anything: it lists the schools the server offered (`home.moveTo`), asks once, and sends `move-bus` / `move-driver` (lib/bus-move.ts). The rules are in docs/SCHOOL-BUS.md
// «Moving a bus or a driver to another school».
import {useState} from 'react';
import {School} from 'lucide-react';
import {useAsk} from '../ui/ask';
import type {Act} from './operator-types';
import type {MoveChoice} from './bus-types';
import type {Language} from '../../lib/bus-client';

type Props = {
  /** `bus`: a bus (with its papers, readers and routes); `driver`: a driver's own account. */
  kind: 'bus' | 'driver';
  /** The bus id, or the driver's account id in this school. */
  id: string;
  name: string;
  targets: MoveChoice[];
  language: Language;
  act: Act;
  busy: boolean;
  /** Unsaved changes on the page: they would be lost by the move, so the page asks to save them first. */
  dirty: boolean;
  /** Called once the move is done (the page goes back to its list; the item is no longer in this school). */
  after: () => void;
  /** A bus only: how many of its routes are on, how many children ride them, and how many drivers crew it. */
  routes?: number;
  kids?: number;
  drivers?: number;
};

export default function MoveSchool({kind, id, name, targets, language, act, busy, dirty, after, routes = 0, kids = 0, drivers = 0}: Props) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node} = useAsk();
  const [to, setTo] = useState('');
  const [withDrivers, setWithDrivers] = useState(false);
  const target = targets.find((choice) => choice.schoolId === to);
  const isBus = kind === 'bus';

  async function move() {
    if (!target) return;
    const school = target.schoolName;
    const done = isBus
      ? t(`نُقلت «${name}» إلى «${school}». ${routes ? `أُوقف ${routes} من مساراتها هنا. ` : ''}اطبع ملصقها من جديد هناك.`, `"${name}" was moved to "${school}". ${routes ? `${routes} of its routes were switched off here. ` : ''}Print its sticker again there.`)
      : t(`نُقل «${name}» إلى «${school}». تنتهي جلسته فيدخل من جديد بالرقم وكلمة السر نفسيهما.`, `${name} was moved to "${school}". His session ended; he signs in again with the same number and password.`);
    const body: Record<string, unknown> = isBus ? {op: 'move-bus', busId: id, toSchoolId: target.schoolId, withDrivers} : {op: 'move-driver', id, toSchoolId: target.schoolId};
    const answer = await act(body, done);
    if (answer.ok) after();
  }

  function question() {
    if (!target) return;
    const school = target.schoolName;
    const message = isBus
      ? t(`نقل «${name}» إلى «${school}»؟ ${routes ? `تُوقف ${routes} من مساراتها${kids ? ` وفيها ${kids} طالبًا` : ''} وتبقى في هذه المدرسة بسجلها. ` : ''}تنتقل أوراقها وأجهزة قراءتها، ويجب طباعة ملصقها من جديد. ${withDrivers ? 'ينتقل معها سائقو الشركة، ويخرج غيرهم من طاقمها.' : 'يخرج طاقمها منها.'}`,
        `Move "${name}" to "${school}"? ${routes ? `${routes} of its routes${kids ? ` with ${kids} children` : ''} are switched off and stay in this school with their history. ` : ''}Its papers and fixed readers go with it, and its sticker must be printed again. ${withDrivers ? 'The company\'s drivers move with it; anyone else leaves its crew.' : 'Its crew leaves it.'}`)
      : t(`نقل «${name}» إلى «${school}»؟ يخرج من حافلات هذه المدرسة وتنتقل مستنداته، وتنتهي جلسته فيدخل من جديد بالرقم وكلمة السر نفسيهما. لا يُنقل أثناء رحلة مفتوحة.`,
        `Move ${name} to "${school}"? He leaves this school's buses, his papers go with him, and his session ends so he signs in again with the same number and password. He cannot be moved during an open trip.`);
    ask({message, yes: t('نعم، انقل', 'Yes, move'), no: t('لا', 'No'), run: () => { void move(); }});
  }

  return <section className="bus-section" id={`${isBus ? 'bus' : 'staff'}-sec-move`} aria-label={t('نقل إلى مدرسة أخرى', 'Move to another school')}>
    {node}
    <h3 className="bus-stophead"><span><School size={16}/> {t('نقل إلى مدرسة أخرى', 'Move to another school')}</span></h3>
    <p className="bus-meta">{isBus
      ? t('تنتقل الحافلة إلى مدرسة أخرى من مدارس شركتك وتظهر تحت مدرسة واحدة فقط، ويتحكم بها من هناك مدير العمليات. مساراتها وركابها تبقى هنا موقوفة، وأوراقها وأجهزة قراءتها تنتقل معها.', 'The bus moves to another school of your company and shows under that one school only; the operations manager controls it from there. Its routes and riders stay here, switched off; its papers and fixed readers go with it.')
      : t('ينتقل السائق إلى مدرسة أخرى من مدارس شركتك: يخرج من هذه المدرسة وحافلاتها ويعمل في الجديدة بالحساب نفسه. ثم يضيفه مدير العمليات إلى حافلة هناك.', 'The driver moves to another school of your company: he leaves this school and its buses and works in the new one with the same account. The operations manager then puts him on a bus there.')}</p>
    {dirty && <p className="bus-meta">{t('احفظ تغييراتك أولًا، ثم انقل.', 'Save your changes first, then move.')}</p>}
    <div className="bus-form-row">
      <label className="kx-field">{t('المدرسة الجديدة', 'The new school')}
        <select className="kx-select" value={to} onChange={(event) => setTo(event.target.value)}>
          <option value="">{t('اختر مدرسة', 'Choose a school')}</option>
          {targets.map((choice) => <option key={choice.schoolId} value={choice.schoolId}>{choice.schoolName}</option>)}
        </select>
      </label>
      <button type="button" className="kx-btn" disabled={busy || dirty || !target} onClick={question}><School size={18}/><span className="kx-btn-text">{t('نقل', 'Move')}</span></button>
    </div>
    {isBus && drivers > 0 && <label className="kx-field"><span><input type="checkbox" checked={withDrivers} onChange={(event) => setWithDrivers(event.target.checked)}/> {t('انقل سائقيها معها (سائقو الشركة فقط؛ المرافقون لا ينتقلون)', 'Move its drivers with it (the company\'s drivers only; escorts do not move)')}</span></label>}
  </section>;
}
