'use client';
// The operator's buses: name, make, type, seats (picked from lists) and plate; who crews each one; the readers fixed in it (their key is shown once); the sticker behind it.
import {useState} from 'react';
import {Bus, Check, KeyRound, Plus, Printer, QrCode, RefreshCw, Trash2, Users, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {timeText} from '../../lib/bus-client';
import FleetFields, {fleetBody, fleetReady} from './fleet-fields';
import type {Fleet} from './fleet-fields';
import {fleetTitle} from '../../lib/bus-fleet';
import type {OperatorProps} from './operator-types';
import type {BusOut} from './bus-types';

const MODES = {entry: {ar: 'قارئ دخول (يسجّل الصعود فقط)', en: 'Entry reader (boards only)'}, exit: {ar: 'قارئ خروج (يسجّل النزول فقط)', en: 'Exit reader (leaves only)'}, toggle: {ar: 'قارئ واحد في المنتصف للاثنين', en: 'One reader in the middle for both'}} as const;

function BusCard({bus, home, language, act, busy, showPrint, onKey}: OperatorProps & {bus: BusOut; onKey: (value: {bus: string; name: string; key: string}) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node} = useAsk();
  const [name, setName] = useState(bus.name);
  const [fleet, setFleet] = useState<Fleet>({make: bus.make, type: bus.type, seats: String(bus.capacity), plate: bus.plate});
  const [active, setActive] = useState(bus.active);
  const [crew, setCrew] = useState<string[]>(bus.crew.map((member) => member.accountId));
  const [reader, setReader] = useState('');
  const [mode, setMode] = useState<'entry' | 'exit' | 'toggle'>('entry');
  const people = home.staff.filter((member) => member.kind !== 'operator' && member.kind !== 'owner' && (member.active || crew.includes(member.accountId)));
  const dirty = name !== bus.name || fleet.plate !== bus.plate || fleet.seats !== String(bus.capacity) || fleet.make !== bus.make || fleet.type !== bus.type || active !== bus.active;
  const toggle = (id: string) => setCrew((list) => (list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]));

  async function sticker(renew: boolean) {
    const answer = await act<{code: string; version: number}>({op: renew ? 'renew-rear' : 'tag', busId: bus.id}, renew ? t('جُدّد الملصق. اطبعه وثبّته خلف الحافلة، فالقديم لم يعد يعمل.', 'The sticker was renewed. Print it and fix it behind the bus: the old one no longer works.') : undefined);
    if (answer.ok && answer.json) showPrint('stickers', [{key: bus.id, title: bus.name, subtitle: [bus.plate, `${t('الإصدار', 'Version')} ${answer.json.version}`].filter(Boolean).join(' • '), code: answer.json.code}]);
  }
  async function addReader() {
    const answer = await act<{id: string; key: string}>({op: 'add-device', busId: bus.id, name: reader, mode});
    if (answer.ok && answer.json) { setReader(''); onKey({bus: bus.name, name: reader, key: answer.json.key}); }
  }

  return <Card tone={bus.active ? 'green' : 'slate'} icon={<Bus size={18}/>} title={bus.name} description={[fleetTitle(bus.make, bus.type, language), bus.plate, `${bus.capacity} ${t('مقعدًا', 'seats')}`, bus.active ? '' : t('موقوفة', 'switched off')].filter(Boolean).join(' • ')}>
    {node}
    <div className="bus-form">
      <div className="bus-form-row">
        <label className="kx-field">{t('الاسم', 'Name')}<input className="kx-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)}/></label>
        <FleetFields fleet={fleet} onChange={setFleet} language={language}/>
      </div>
      <label className="kx-field"><span><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)}/> {t('الحافلة تعمل', 'The bus is in service')}</span></label>
      <div className="kx-btn-row">
        <button type="button" className="kx-btn is-solid" disabled={busy || !dirty || !name.trim() || !fleetReady(fleet)} onClick={() => { void act({op: 'save-bus', id: bus.id, name, ...fleetBody(fleet), active}, t('حُفظت الحافلة.', 'The bus was saved.')); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
        <button type="button" className="kx-btn" disabled={busy} onClick={() => ask({message: t(`حذف «${bus.name}»؟ لا يمكن الحذف إن كان لها مسارات أو رحلات سابقة؛ أوقفها بدلًا من ذلك.`, `Delete "${bus.name}"? It cannot be deleted if it has routes or past trips; switch it off instead.`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No'), danger: true, run: () => { void act({op: 'delete-bus', id: bus.id}, t('حُذفت الحافلة.', 'The bus was deleted.')); }})}><Trash2 size={18}/><span className="kx-btn-text">{t('حذف', 'Delete')}</span></button>
      </div>
    </div>

    <h3 className="bus-stophead"><span><Users size={16}/> {t('الطاقم', 'Crew')}</span></h3>
    {people.length === 0 ? <p className="bus-meta">{t('أنشئ حسابات السائقين والمرافقين من تبويب «الفريق» أولًا.', 'Create the drivers and escorts in the «Team» tab first.')}</p> : <div className="bus-chips">
      {people.map((member) => <label key={member.accountId} className="kx-btn is-small"><input type="checkbox" checked={crew.includes(member.accountId)} onChange={() => toggle(member.accountId)}/> {member.name} ({member.kind === 'driver' ? t('سائق', 'driver') : t('مرافق', 'escort')}){member.active ? '' : ` — ${t('موقوف', 'off')}`}</label>)}
    </div>}
    <div className="kx-btn-row"><button type="button" className="kx-btn" disabled={busy} onClick={() => { void act({op: 'set-crew', busId: bus.id, accountIds: crew}, t('حُفظ الطاقم.', 'The crew was saved.')); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ الطاقم', 'Save the crew')}</span></button></div>

    <h3 className="bus-stophead"><span><QrCode size={16}/> {t('ملصق مؤخرة الحافلة', 'The sticker behind the bus')}</span></h3>
    <p className="bus-meta">{t('يُثبَّت خلف الحافلة. على السائق مسحه في نهاية كل رحلة بعد التأكد أن الحافلة خالية، ولا تُغلق الرحلة بدونه.', 'Fixed behind the bus. The driver scans it at the end of every trip after checking the bus is empty; the trip does not close without it.')}</p>
    <div className="kx-btn-row">
      <button type="button" className="kx-btn" disabled={busy} onClick={() => { void sticker(false); }}><Printer size={18}/><span className="kx-btn-text">{t('عرض الملصق للطباعة', 'Show the sticker to print')}</span></button>
      <button type="button" className="kx-btn" disabled={busy} onClick={() => ask({message: t('تجديد الملصق يُبطل القديم فورًا، وتحتاج إلى طباعة الجديد وتثبيته. متابعة؟', 'Renewing the sticker cancels the old one at once; you have to print and fix the new one. Go on?'), yes: t('نعم، جدّد', 'Yes, renew'), no: t('لا', 'No'), danger: true, run: () => { void sticker(true); }})}><RefreshCw size={18}/><span className="kx-btn-text">{t('تجديد الملصق', 'Renew the sticker')}</span></button>
    </div>

    <h3 className="bus-stophead"><span><KeyRound size={16}/> {t('أجهزة القراءة الثابتة', 'Readers fixed in the bus')}</span></h3>
    <p className="bus-meta">{t('كاميرا أو قارئ QR يرسل إلى النظام عبر الإنترنت. مفتاح كل جهاز يظهر مرة واحدة فقط عند إضافته.', 'A camera or QR reader that sends to the system over the internet. Each device\'s key is shown once, when it is added.')}</p>
    <ul className="bus-list">
      {bus.devices.map((device) => <li key={device.id} className="bus-row" data-status={device.revoked ? 'skipped' : undefined}>
        <div><span className="bus-name">{device.name}</span><span className="bus-sub">{MODES[device.mode as keyof typeof MODES]?.[language] ?? device.mode} • {device.lastSeenAt ? `${t('آخر اتصال', 'last heard')} ${timeText(device.lastSeenAt)}` : t('لم يتصل بعد', 'never heard from')}</span></div>
        <div className="bus-actions">
          {device.revoked ? <Badge tone="slate">{t('أُبطل', 'Revoked')}</Badge> : <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => ask({message: t(`إبطال «${device.name}»؟ سيتوقف عن العمل فورًا.`, `Revoke "${device.name}"? It stops working at once.`), yes: t('نعم، أبطل', 'Yes, revoke'), no: t('لا', 'No'), danger: true, run: () => { void act({op: 'revoke-device', id: device.id}, t('أُبطل الجهاز.', 'The device was revoked.')); }})}><X size={16}/><span className="kx-btn-text">{t('إبطال', 'Revoke')}</span></button>}
        </div>
      </li>)}
    </ul>
    <div className="bus-form-row">
      <label className="kx-field">{t('اسم الجهاز', 'Device name')}<input className="kx-input" value={reader} maxLength={60} onChange={(event) => setReader(event.target.value)} placeholder={t('قارئ الباب الأمامي', 'Front door reader')}/></label>
      <label className="kx-field">{t('نوعه', 'Kind')}<select className="kx-select" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>{(Object.keys(MODES) as (keyof typeof MODES)[]).map((key) => <option key={key} value={key}>{MODES[key][language]}</option>)}</select></label>
      <button type="button" className="kx-btn" disabled={busy || reader.trim().length < 2} onClick={() => { void addReader(); }}><Plus size={18}/><span className="kx-btn-text">{t('إضافة جهاز', 'Add a device')}</span></button>
    </div>
  </Card>;
}

export default function BusesTab(props: OperatorProps) {
  const {home, language, act, busy} = props;
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [name, setName] = useState('');
  const [fleet, setFleet] = useState<Fleet>({make: '', type: '', seats: '', plate: ''});
  const [key, setKey] = useState<{bus: string; name: string; key: string} | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    const answer = await act({op: 'save-bus', name, ...fleetBody(fleet)}, t('أُضيفت الحافلة.', 'The bus was added.'));
    if (answer.ok) { setName(''); setFleet({make: '', type: '', seats: '', plate: ''}); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(key?.key ?? ''); setCopied(true); } catch { setCopied(false); }
  }

  return <>
    {key && <Notice tone="amber" icon={<KeyRound size={18}/>} title={t(`مفتاح «${key.name}» (${key.bus}) — يظهر هذه المرة فقط`, `Key of "${key.name}" (${key.bus}) — shown this once only`)} role="status">
      <p className="bus-key">{key.key}</p>
      <p className="bus-meta">{t('أدخله في إعدادات الجهاز بنفسك. لا ترسله في محادثة أو بريد أو طلب دمج. إن ضاع فأبطل الجهاز وأضف غيره.', 'Enter it in the device\'s settings yourself. Never send it in a chat, an e-mail or a pull request. If it is lost, revoke the device and add another.')}</p>
      <div className="kx-btn-row">
        <button type="button" className="kx-btn" onClick={() => { void copy(); }}><Check size={18}/><span className="kx-btn-text">{copied ? t('نُسخ', 'Copied') : t('نسخ المفتاح', 'Copy the key')}</span></button>
        <button type="button" className="kx-btn is-solid" onClick={() => { setKey(null); setCopied(false); }}><Check size={18}/><span className="kx-btn-text">{t('أدخلته في الجهاز', 'I entered it in the device')}</span></button>
      </div>
    </Notice>}
    <Card tone="blue" icon={<Plus size={18}/>} title={t('حافلة جديدة', 'A new bus')} description={t('اختر الماركة والنوع وعدد المقاعد من القوائم، واكتب رقم اللوحة. ثم ارفع رخصة الحافلة والفحص الدوري من تبويب «المستندات».', 'Pick the make, the type and the seats from the lists and type the plate. Then upload the bus licence and the periodic inspection in the «Papers» tab.')}>
      <div className="bus-form-row">
        <label className="kx-field">{t('الاسم', 'Name')}<input className="kx-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={t('الحافلة 1', 'Bus 1')}/></label>
        <FleetFields fleet={fleet} onChange={setFleet} language={language}/>
        <button type="button" className="kx-btn is-solid" disabled={busy || name.trim().length < 2 || !fleet.make || !fleetReady(fleet)} onClick={() => { void create(); }}><Plus size={18}/><span className="kx-btn-text">{t('إضافة', 'Add')}</span></button>
      </div>
    </Card>
    {home.buses.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا توجد حافلات بعد.', 'No buses yet.')}</Empty>}
    {home.buses.map((bus) => <BusCard key={`${bus.id}:${bus.name}:${bus.make}:${bus.type}:${bus.plate}:${bus.capacity}:${bus.active}:${bus.crew.map((member) => member.accountId).join(',')}`} bus={bus} {...props} onKey={setKey}/>)}
  </>;
}
