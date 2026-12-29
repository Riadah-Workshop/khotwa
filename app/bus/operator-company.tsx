'use client';
// «الشركة»: what belongs to the school's transport as a whole. The monthly fee a child pays (set by the owner, «صاحب النقل المدرسي», or the administrator; the operations manager
// sees it), the place of the school (the morning route ends there and the afternoon route starts from it), and, for the owner, the operations manager he puts in charge of the buses.
// One owner and one operations manager are active at a time for a school; nothing here is shared with another school (docs/SCHOOL-BUS.md «The owner and the operations manager»).
import {useState} from 'react';
import {Banknote, Check, Mail, MapPin, Power, Users} from 'lucide-react';
import {Badge, Card, Empty} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import OsmMap from '../../components/osm-map';
import {currentPlace} from './bus-api';
import {NewStaffForm} from './staff-login';
import CompanyPeople from './company-people';
import type {SendStaff} from './staff-login';
import type {OperatorProps} from './operator-types';
import {FEE_MAX_SAR} from '../../lib/bus-company';

export default function CompanyTab({home, language, act, busy}: OperatorProps) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const owns = home.me.owns === true;
  const company = home.company ?? {monthlyFeeSar: 0, school: null};
  const [fee, setFee] = useState(String(company.monthlyFeeSar));
  const [picked, setPicked] = useState<{lat: number; lng: number} | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateFailed, setLocateFailed] = useState(false);
  const office = home.staff.filter((member) => member.kind === 'operator' || member.kind === 'owner');
  // The school belongs to a transport company: its owner's own page for it (the operations manager is the company's, made by the system administrator).
  const ofCompany = Boolean(home.transportCompany) && home.me.kind === 'owner' && !home.me.admin;
  const place = picked ?? company.school;
  const feeOk = /^\d{1,5}$/.test(fee) && Number(fee) <= FEE_MAX_SAR;
  const sendNew: SendStaff = (body) => act<{generatedPassword?: string}>({op: 'create-staff', ...body});

  async function here() {
    setLocating(true); setLocateFailed(false);
    const point = await currentPlace();
    setLocating(false);
    if (point) setPicked(point); else setLocateFailed(true);
  }

  return <>
    <Card tone="green" icon={<Banknote size={18}/>} title={t('الرسم الشهري للطالب', 'The monthly fee per child')}
      description={t('رسم النقل الذي يدفعه كل طالب مسجّل في الحافلات شهريًا بالريال. تُحسب منه تكلفة النقل في تقارير مدير المدرسة من عدد الراكبين، وهو لا يُخصم من أحد هنا.', 'The transport fee each child on the buses pays a month, in riyals. The school manager\'s reports work the transport cost out of it and the number of riders; nothing is charged here.')}>
      {owns
        ? <div className="bus-form-row">
          <label className="kx-field">{t('الرسم الشهري (ريال)', 'Monthly fee (SAR)')}<input className="kx-input" inputMode="numeric" value={fee} onChange={(event) => setFee(event.target.value.replace(/\D/g, '').slice(0, 5))}/></label>
          <button type="button" className="kx-btn is-solid" disabled={busy || !feeOk || Number(fee) === company.monthlyFeeSar} onClick={() => { void act({op: 'set-fee', feeSar: Number(fee)}, t('حُفظ الرسم الشهري.', 'The monthly fee was saved.')); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
        </div>
        : <p className="bus-meta">{company.monthlyFeeSar > 0 ? <><strong>{company.monthlyFeeSar}</strong> {t('ريال شهريًا للطالب. يحدده صاحب النقل المدرسي.', 'SAR a month per child. The owner of the school transport sets it.')}</> : t('لم يحدد صاحب النقل المدرسي الرسم بعد.', 'The owner of the school transport has not set the fee yet.')}</p>}
    </Card>

    <Card tone="blue" icon={<MapPin size={18}/>} title={t('مكان المدرسة', 'Where the school is')}
      description={t('نقطة النهاية لمسار الصباح ونقطة البداية لمسار العودة. بدونها يُرتَّب المسار من وسط بيوت الطلاب ولا يكون الأقصر. اضغط على الخريطة أو استخدم موقعك وأنت في المدرسة.', 'The end of the morning route and the start of the afternoon route. Without it the route is worked out from the middle of the children\'s homes and is not the shortest. Tap the map, or use your own place while you are at school.')}>
      <OsmMap
        markers={company.school ? [{id: 'school', lat: company.school.lat, lng: company.school.lng, kind: 'school', label: t('المدرسة', 'The school')}] : []}
        picked={picked} onPick={setPicked} height={300} fitKey={company.school ? 'school' : 'none'}
        labels={{map: t('مكان المدرسة', 'Where the school is'), zoomIn: t('تكبير', 'Zoom in'), zoomOut: t('تصغير', 'Zoom out'), fit: t('عرض الكل', 'Show everything'), attribution: '© OpenStreetMap'}}/>
      <p className="bus-meta">{place ? <>{t('المكان المختار: ', 'The place: ')}<bdi dir="ltr">{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</bdi>{picked ? ` • ${t('لم يُحفظ بعد', 'not saved yet')}` : ''}</> : t('لم يُحدَّد مكان المدرسة بعد.', 'The school\'s place is not set yet.')}</p>
      {locateFailed && <p className="bus-meta">{t('تعذّر معرفة موقعك. اسمح للمتصفح بذلك أو اضغط على الخريطة.', 'Your place could not be read. Allow it in the browser, or tap the map.')}</p>}
      <div className="kx-btn-row">
        <button type="button" className="kx-btn" disabled={busy || locating} onClick={() => { void here(); }}><MapPin size={18}/><span className="kx-btn-text">{t('أنا في المدرسة الآن', 'I am at the school now')}</span></button>
        <button type="button" className="kx-btn is-solid" disabled={busy || !picked} onClick={() => { if (picked) void act({op: 'set-school-place', lat: picked.lat, lng: picked.lng}, t('حُفظ مكان المدرسة.', 'The school\'s place was saved.')).then((answer) => { if (answer.ok) setPicked(null); }); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ المكان', 'Save the place')}</span></button>
      </div>
    </Card>

    {ofCompany && <CompanyPeople language={language} busy={busy}/>}

    {owns && !ofCompany && <Card tone="violet" icon={<Users size={18}/>} title={t('مدير العمليات', 'The operations manager')}
      description={t('يضيف الحافلات والسائقين والمرافقين ويتابع المسارات اليومية. يصله بريد دعوة ليختار كلمة سره. مدير عمليات واحد فعّال للمدرسة في كل وقت.', 'He adds the buses, the drivers and the escorts and follows the daily routes. An invitation by e-mail lets him choose his password. One operations manager is active for the school at a time.')}>
      <NewStaffForm language={language} busy={busy} kinds={['operator']} send={sendNew} onInvited={() => { /* the list below is reloaded by the screen */ }}/>
      {office.length === 0 && <Empty icon={<Users size={24}/>}>{t('لا يوجد مدير عمليات بعد.', 'No operations manager yet.')}</Empty>}
      <ul className="bus-list">
        {office.map((member) => <li key={member.accountId} className="bus-row has-menu" data-status={member.active ? undefined : 'skipped'}>
          <div><span className="bus-name">{member.name}</span><span className="bus-sub">{member.kind === 'owner' ? t('صاحب النقل المدرسي', 'Owner of the school transport') : t('مدير العمليات', 'Operations manager')}</span></div>
          <div className="bus-actions">
            <Badge tone={member.active ? 'green' : 'slate'}>{member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
            {member.kind === 'operator' && <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${member.name}`} actions={[
              {label: t('إعادة إرسال الدعوة', 'Send the invitation again'), icon: <Mail size={18}/>, disabled: busy || !member.active, onSelect: () => { void act({op: 'resend-staff', id: member.accountId}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }},
              {label: member.active ? t('إيقاف الحساب', 'Switch off') : t('تفعيل الحساب', 'Switch on'), icon: <Power size={18}/>, tone: member.active ? 'amber' : 'green', separatorBefore: true, disabled: busy,
                onSelect: () => { void act({op: 'set-staff-active', id: member.accountId, active: !member.active}, member.active ? t('أُوقف الحساب.', 'The account was switched off.') : t('فُعّل الحساب.', 'The account was switched on.')); }},
            ]}/>}
          </div>
        </li>)}
      </ul>
    </Card>}
  </>;
}
