'use client';
// The operator's buses: one short line for each bus (its name, what it is, who crews it) with a three-dot menu. Opening a bus opens its own page (app/bus/bus-page.tsx), where its
// details, its papers (the vehicle registration and the periodic inspection), its crew, the sticker behind it and the readers fixed in it all are. Making a new bus stays on top of the list.
import {useEffect, useRef, useState} from 'react';
import {Bus, Check, FileText, KeyRound, Pencil, Plus, QrCode, School, Trash2, Users} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import FleetFields, {fleetBody, fleetReady} from './fleet-fields';
import type {Fleet} from './fleet-fields';
import {fleetTitle} from '../../lib/bus-fleet';
import {READ_BY_LABELS} from '../../lib/bus-rules';
import BusPage from './bus-page';
import {worstOf} from './subject-papers';
import {STATUS_TEXT, STATUS_TONE} from './paper-status';
import type {OperatorProps} from './operator-types';

export default function BusesTab(props: OperatorProps) {
  const {home, language, act, busy, editing, open, papers} = props;
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [name, setName] = useState('');
  const [fleet, setFleet] = useState<Fleet>({make: '', type: '', seats: '', plate: ''});
  const [key, setKey] = useState<{bus: string; name: string; key: string} | null>(null);
  const [copied, setCopied] = useState(false);
  const keyBox = useRef<HTMLDivElement | null>(null);
  // The state of each bus's papers, for the badge on its line.
  // «Move to another school» is offered only to a school of a transport company that has another school this person reaches (and when the fleet is not switched off for him).
  const canMove = (home.moveTo ?? []).length > 0 && !home.me.denied?.includes('fleet');
  const worstById = new Map((papers?.subjects ?? []).filter((subject) => subject.subjectKind === 'bus').map((subject) => [subject.subjectId, worstOf(subject.docs)]));
  useEffect(() => { if (key) keyBox.current?.scrollIntoView({block: 'start'}); }, [key]);

  async function create() {
    const answer = await act({op: 'save-bus', name, ...fleetBody(fleet)}, t('أُضيفت الحافلة.', 'The bus was added.'));
    if (answer.ok) { setName(''); setFleet({make: '', type: '', seats: '', plate: ''}); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(key?.key ?? ''); setCopied(true); } catch { setCopied(false); }
  }

  const keyNotice = key && <div ref={keyBox}><Notice tone="amber" icon={<KeyRound size={18}/>} title={t(`مفتاح «${key.name}» (${key.bus}) — يظهر هذه المرة فقط`, `Key of "${key.name}" (${key.bus}) — shown this once only`)} role="status">
    <p className="bus-key">{key.key}</p>
    <p className="bus-meta">{t('أدخله في إعدادات الجهاز بنفسك. لا ترسله في محادثة أو بريد أو طلب دمج. إن ضاع فأبطل الجهاز وأضف غيره.', 'Enter it in the device\'s settings yourself. Never send it in a chat, an e-mail or a pull request. If it is lost, revoke the device and add another.')}</p>
    <div className="kx-btn-row">
      <button type="button" className="kx-btn" onClick={() => { void copy(); }}><Check size={18}/><span className="kx-btn-text">{copied ? t('نُسخ', 'Copied') : t('نسخ المفتاح', 'Copy the key')}</span></button>
      <button type="button" className="kx-btn is-solid" onClick={() => { setKey(null); setCopied(false); }}><Check size={18}/><span className="kx-btn-text">{t('أدخلته في الجهاز', 'I entered it in the device')}</span></button>
    </div>
  </Notice></div>;

  // A bus's own page replaces the list; Back returns to it.
  const opened = editing.kind === 'bus' ? home.buses.find((bus) => bus.id === editing.id) : undefined;
  if (opened) return <>{keyNotice}<BusPage key={opened.id} bus={opened} {...props} onKey={setKey}/></>;

  return <>
    {keyNotice}
    <Card tone="blue" icon={<Plus size={18}/>} title={t('حافلة جديدة', 'A new bus')} description={t('اختر الماركة والنوع وعدد المقاعد من القوائم، واكتب رقم اللوحة. ثم افتح الحافلة من القائمة لرفع استمارة السيارة والفحص الدوري وتحديد الطاقم وملصق المؤخرة وأجهزة القراءة.', 'Pick the make, the type and the seats from the lists and type the plate. Then open the bus from the list to upload its registration and periodic inspection, and to set its crew, the rear sticker and the readers.')}>
      <div className="bus-form-row">
        <label className="kx-field">{t('الاسم', 'Name')}<input className="kx-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={t('الحافلة 1', 'Bus 1')}/></label>
        <FleetFields fleet={fleet} onChange={setFleet} language={language}/>
        <button type="button" className="kx-btn is-solid" disabled={busy || name.trim().length < 2 || !fleet.make || !fleetReady(fleet)} onClick={() => { void create(); }}><Plus size={18}/><span className="kx-btn-text">{t('إضافة', 'Add')}</span></button>
      </div>
    </Card>
    <Card tone="slate" icon={<Bus size={18}/>} title={`${t('الحافلات', 'Buses')} (${home.buses.length})`}>
      {home.buses.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد حافلات بعد.', 'No buses yet.')}</Empty>}
      <ul className="bus-list">
        {home.buses.map((bus) => {
          const worst = worstById.get(bus.id);
          return <li key={bus.id} className="bus-row has-menu" data-status={bus.active ? undefined : 'skipped'}>
            <button type="button" className="bus-open" onClick={() => open('bus', bus.id)} aria-label={`${t('فتح', 'Open')} ${bus.name}`}>
              <span className="bus-name"><Bus size={14}/> {bus.name}</span>
              <span className="bus-sub">{[fleetTitle(bus.make, bus.type, language), bus.plate, `${bus.capacity} ${t('مقعدًا', 'seats')}`, bus.crew.map((member) => member.name).join('، ') || t('بلا طاقم', 'no crew'), `${t('القراءة', 'Reads with')}: ${READ_BY_LABELS[bus.readBy][language]}`].filter(Boolean).join(' • ')}</span>
            </button>
            <div className="bus-actions">
              {!bus.active && <Badge tone="slate">{t('موقوفة', 'Off')}</Badge>}
              {worst && worst !== 'valid' && <Badge tone={STATUS_TONE[worst]}>{`${t('المستندات', 'Papers')}: ${language === 'en' ? STATUS_TEXT[worst].en : STATUS_TEXT[worst].ar}`}</Badge>}
              <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${bus.name}`} actions={[
                {label: t('فتح الحافلة وتعديلها', 'Open and edit the bus'), icon: <Pencil size={18}/>, onSelect: () => open('bus', bus.id)},
                {label: t('المستندات: استمارة السيارة والفحص الدوري', 'Papers: registration and inspection'), icon: <FileText size={18}/>, onSelect: () => open('bus', bus.id, 'papers')},
                {label: t('الطاقم', 'Crew'), icon: <Users size={18}/>, onSelect: () => open('bus', bus.id, 'crew')},
                {label: t('ملصق مؤخرة الحافلة', 'The sticker behind the bus'), icon: <QrCode size={18}/>, onSelect: () => open('bus', bus.id, 'sticker')},
                {label: t('قراءة الطلاب: جوال السائق أو أجهزة ثابتة', 'How the children are read: phone or fixed readers'), icon: <KeyRound size={18}/>, onSelect: () => open('bus', bus.id, 'readers')},
                {label: t('نقل إلى مدرسة أخرى', 'Move to another school'), icon: <School size={18}/>, hidden: !canMove, onSelect: () => open('bus', bus.id, 'move')},
                {label: t('حذف الحافلة', 'Delete the bus'), icon: <Trash2 size={18}/>, tone: 'red', separatorBefore: true, disabled: busy,
                  confirm: {message: t(`حذف «${bus.name}»؟ لا يمكن الحذف إن كان لها مسارات أو رحلات سابقة؛ أوقفها بدلًا من ذلك.`, `Delete "${bus.name}"? It cannot be deleted if it has routes or past trips; switch it off instead.`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
                  onSelect: () => { void act({op: 'delete-bus', id: bus.id}, t('حُذفت الحافلة.', 'The bus was deleted.')); }},
              ]}/>
            </div>
          </li>;
        })}
      </ul>
    </Card>
  </>;
}
