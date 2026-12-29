'use client';
// The page of ONE bus, opened from its line in the «الحافلات» list: everything about the bus is inside it, nothing outside. Its details (name, make, type, seats, plate, in service),
// its papers (the vehicle registration «استمارة السيارة» and the periodic inspection: add, replace, change the day, delete), the crew (who drives and who escorts it), the sticker behind
// the bus (show it to print, renew it), how its children are read (the driver's phone, or readers fixed in the bus: one or the other) and, when it is the fixed readers, the readers
// themselves (their key is shown once) and — for a school of a transport company — moving the bus to another school of it (app/bus/move-school.tsx). One «Save» keeps the details, the
// way of reading and the crew together.
import {useEffect, useState} from 'react';
import {Bus, Check, FileText, KeyRound, Plus, Printer, QrCode, RefreshCw, Trash2, Users, X} from 'lucide-react';
import {Badge, EditorView} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {timeText} from '../../lib/bus-client';
import {READ_BY, READ_BY_LABELS} from '../../lib/bus-rules';
import type {ReadBy} from '../../lib/bus-rules';
import FleetFields, {fleetBody, fleetReady} from './fleet-fields';
import type {Fleet} from './fleet-fields';
import {fleetTitle} from '../../lib/bus-fleet';
import {SubjectPapersPanel} from './subject-papers';
import MoveSchool from './move-school';
import type {OperatorProps} from './operator-types';
import type {BusOut} from './bus-types';

export const READER_MODES = {entry: {ar: 'قارئ دخول (يسجّل الصعود فقط)', en: 'Entry reader (boards only)'}, exit: {ar: 'قارئ خروج (يسجّل النزول فقط)', en: 'Exit reader (leaves only)'}, toggle: {ar: 'قارئ واحد في المنتصف للاثنين', en: 'One reader in the middle for both'}} as const;

export default function BusPage({bus, home, language, act, busy, showPrint, editing, setEditing, changed, onKey}: OperatorProps & {bus: BusOut; onKey: (value: {bus: string; name: string; key: string}) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [name, setName] = useState(bus.name);
  const [fleet, setFleet] = useState<Fleet>({make: bus.make, type: bus.type, seats: String(bus.capacity), plate: bus.plate});
  const [active, setActive] = useState(bus.active);
  const [readBy, setReadBy] = useState<ReadBy>(bus.readBy);
  const [crew, setCrew] = useState<string[]>(bus.crew.map((member) => member.accountId));
  const [reader, setReader] = useState('');
  const [mode, setMode] = useState<'entry' | 'exit' | 'toggle'>('entry');
  const people = home.staff.filter((member) => member.kind !== 'operator' && member.kind !== 'owner' && (member.active || crew.includes(member.accountId)));
  const detailsDirty = name !== bus.name || fleet.plate !== bus.plate || fleet.seats !== String(bus.capacity) || fleet.make !== bus.make || fleet.type !== bus.type || active !== bus.active || readBy !== bus.readBy;
  const saved = bus.crew.map((member) => member.accountId).sort().join(',');
  const crewDirty = [...crew].sort().join(',') !== saved;
  const dirty = detailsDirty || crewDirty;
  const toggle = (id: string) => setCrew((list) => (list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]));
  const back = () => setEditing({kind: '', id: '', section: ''});
  // The other schools of the company this bus can go to (none for a school with no company, or when the owner switched the fleet off for this account).
  const moveTo = home.me.denied?.includes('fleet') ? [] : home.moveTo ?? [];
  const activeRoutes = bus.routes.filter((route) => route.active);
  const crewDrivers = bus.crew.filter((member) => home.staff.some((person) => person.accountId === member.accountId && person.kind === 'driver')).length;

  // The part the person asked for («المستندات»، «الطاقم»…) is brought into view once the page is drawn (after the page has put its own heading in view).
  const section = editing.kind === 'bus' && editing.id === bus.id ? editing.section : '';
  useEffect(() => {
    if (!section) return;
    const timer = setTimeout(() => document.getElementById(`bus-sec-${section}`)?.scrollIntoView({block: 'start'}), 60);
    return () => clearTimeout(timer);
  }, [section]);

  async function saveAll() {
    const done = t('حُفظت الحافلة.', 'The bus was saved.');
    if (detailsDirty) {
      const answer = await act({op: 'save-bus', id: bus.id, name, ...fleetBody(fleet), active, readBy}, crewDirty ? undefined : done);
      if (!answer.ok) return;
    }
    if (crewDirty) await act({op: 'set-crew', busId: bus.id, accountIds: crew}, done);
  }
  async function sticker(renew: boolean) {
    const answer = await act<{code: string; version: number}>({op: renew ? 'renew-rear' : 'tag', busId: bus.id}, renew ? t('جُدّد الملصق. اطبعه وثبّته خلف الحافلة، فالقديم لم يعد يعمل.', 'The sticker was renewed. Print it and fix it behind the bus: the old one no longer works.') : undefined);
    if (answer.ok && answer.json) showPrint('stickers', [{key: bus.id, title: bus.name, subtitle: [bus.plate, `${t('الإصدار', 'Version')} ${answer.json.version}`].filter(Boolean).join(' • '), code: answer.json.code}]);
  }
  async function addReader() {
    const answer = await act<{id: string; key: string}>({op: 'add-device', busId: bus.id, name: reader, mode});
    if (answer.ok && answer.json) { setReader(''); onKey({bus: bus.name, name: reader, key: answer.json.key}); }
  }
  async function remove() {
    const answer = await act({op: 'delete-bus', id: bus.id}, t('حُذفت الحافلة.', 'The bus was deleted.'));
    if (answer.ok) back();
  }

  return <EditorView title={bus.name} icon={<Bus size={22}/>} tone={bus.active ? 'green' : 'slate'}
    description={[fleetTitle(bus.make, bus.type, language), bus.plate, `${bus.capacity} ${t('مقعدًا', 'seats')}`, bus.active ? '' : t('موقوفة', 'switched off')].filter(Boolean).join(' • ')}
    onBack={back} backLabel={t('الحافلات', 'Buses')} dirty={dirty}
    dirtyMessage={t('لم تحفظ تغييراتك على هذه الحافلة. تجاهلها والعودة؟', 'You have not saved your changes to this bus. Drop them and go back?')} keepLabel={t('أبقِ التعديل', 'Keep editing')} discardLabel={t('تجاهل وعودة', 'Drop and go back')}
    actions={<>
      <button type="button" className="kx-btn is-solid" disabled={busy || !dirty || !name.trim() || !fleetReady(fleet)} onClick={() => { void saveAll(); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
      <ActionMenu label={`${t('المزيد', 'More')}: ${bus.name}`} actions={[
        {label: t('حذف الحافلة', 'Delete the bus'), icon: <Trash2 size={18}/>, tone: 'red', disabled: busy,
          confirm: {message: t(`حذف «${bus.name}»؟ لا يمكن الحذف إن كان لها مسارات أو رحلات سابقة؛ أوقفها بدلًا من ذلك.`, `Delete "${bus.name}"? It cannot be deleted if it has routes or past trips; switch it off instead.`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
          onSelect: () => { void remove(); }},
      ]}/>
    </>}>
    <section className="bus-section" id="bus-sec-details" aria-label={t('بيانات الحافلة', 'Bus details')}>
      <h3 className="bus-stophead"><span><Bus size={16}/> {t('بيانات الحافلة', 'Bus details')}</span></h3>
      <div className="bus-form">
        <div className="bus-form-row">
          <label className="kx-field">{t('الاسم', 'Name')}<input className="kx-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)}/></label>
          <FleetFields fleet={fleet} onChange={setFleet} language={language}/>
        </div>
        <label className="kx-field"><span><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)}/> {t('الحافلة تعمل', 'The bus is in service')}</span></label>
      </div>
    </section>

    <section className="bus-section" id="bus-sec-papers" aria-label={t('مستندات الحافلة', 'Bus papers')}>
      <h3 className="bus-stophead"><span><FileText size={16}/> {t('مستندات الحافلة: استمارة السيارة والفحص الدوري', 'Bus papers: registration and periodic inspection')}</span></h3>
      <p className="bus-meta">{t('أضف استمارة السيارة (رخصة السير) والفحص الدوري: ملف PDF أو صورة JPG لا يتجاوز 2 ميغابايت، وتاريخ الانتهاء. تنبّه الشاشة قبل الانتهاء بثلاثين يومًا ولا توقف أي رحلة.', 'Add the vehicle registration (bus licence) and the periodic inspection: a PDF or a JPG of at most 2 MB, and the day it ends. The screen warns thirty days before and never stops a trip.')}</p>
      <SubjectPapersPanel subjectKind="bus" subjectId={bus.id} language={language} changed={changed}/>
    </section>

    <section className="bus-section" id="bus-sec-crew" aria-label={t('طاقم الحافلة', 'Bus crew')}>
      <h3 className="bus-stophead"><span><Users size={16}/> {t('الطاقم', 'Crew')}</span>{crewDirty && <Badge tone="amber">{t('لم يُحفظ', 'Not saved')}</Badge>}</h3>
      {people.length === 0 ? <p className="bus-meta">{t('أنشئ حسابات السائقين والمرافقين من تبويب «الفريق» أولًا.', 'Create the drivers and escorts in the «Team» tab first.')}</p> : <div className="bus-chips">
        {people.map((member) => <label key={member.accountId} className="kx-btn is-small"><input type="checkbox" checked={crew.includes(member.accountId)} onChange={() => toggle(member.accountId)}/> {member.name} ({member.kind === 'driver' ? t('سائق', 'driver') : t('مرافق', 'escort')}){member.active ? '' : ` — ${t('موقوف', 'off')}`}</label>)}
      </div>}
    </section>

    <section className="bus-section" id="bus-sec-sticker" aria-label={t('ملصق مؤخرة الحافلة', 'The sticker behind the bus')}>
      <h3 className="bus-stophead"><span><QrCode size={16}/> {t('ملصق مؤخرة الحافلة', 'The sticker behind the bus')}</span>
        <ActionMenu small label={`${t('الملصق', 'Sticker')}: ${bus.name}`} actions={[
          {label: t('عرض الملصق للطباعة', 'Show the sticker to print'), icon: <Printer size={18}/>, disabled: busy, onSelect: () => { void sticker(false); }},
          {label: t('تجديد الملصق', 'Renew the sticker'), icon: <RefreshCw size={18}/>, tone: 'amber', disabled: busy,
            confirm: {message: t('تجديد الملصق يُبطل القديم فورًا، وتحتاج إلى طباعة الجديد وتثبيته. متابعة؟', 'Renewing the sticker cancels the old one at once; you have to print and fix the new one. Go on?'), yes: t('نعم، جدّد', 'Yes, renew'), no: t('لا', 'No')},
            onSelect: () => { void sticker(true); }},
        ]}/></h3>
      <p className="bus-meta">{t('يُثبَّت خلف الحافلة. على السائق مسحه في نهاية كل رحلة بعد التأكد أن الحافلة خالية، ولا تُغلق الرحلة بدونه.', 'Fixed behind the bus. The driver scans it at the end of every trip after checking the bus is empty; the trip does not close without it.')}</p>
    </section>

    <section className="bus-section" id="bus-sec-readers" aria-label={t('قراءة الطلاب', 'How the children are read')}>
      <h3 className="bus-stophead"><span><KeyRound size={16}/> {t('قراءة الطلاب', 'How the children are read')}</span></h3>
      <p className="bus-meta">{t('اختر من يقرأ بطاقات الطلاب في هذه الحافلة: جوال السائق أو أجهزة قراءة ثابتة. يعمل أحدهما فقط، والإدخال اليدوي متاح دائمًا إن تعطل شيء.', 'Choose what reads the children\'s cards on this bus: the driver\'s phone or fixed readers. Only one of them works, and entering by hand is always there if something breaks.')}</p>
      <div className="bus-seg" role="group" aria-label={t('مصدر القراءة', 'What reads the children')}>
        {READ_BY.map((value) => <button key={value} type="button" className="kx-btn" aria-pressed={readBy === value} disabled={busy} onClick={() => setReadBy(value)}>{READ_BY_LABELS[value][language]}</button>)}
      </div>
      {readBy === 'phone' && <p className="bus-meta">{t('السائق (أو المرافق) يقرأ بطاقة كل طالب بكاميرا جواله أو بقارئ خارجي موصول به. لا حاجة إلى أي جهاز في الحافلة.', 'The driver (or the escort) reads each child\'s card with his phone\'s camera or an external reader joined to it. No device is needed in the bus.')}</p>}
      {readBy === 'phone' && bus.devices.some((device) => !device.revoked) && <p className="bus-meta">{t('في هذه الحافلة أجهزة ثابتة محفوظة، لكنها لا تسجّل شيئًا ما دامت الحافلة على جوال السائق. اختر «أجهزة قراءة ثابتة» لتعمل من جديد.', 'This bus still has fixed readers saved, but they record nothing while the bus reads with the driver\'s phone. Choose «Fixed readers» to bring them back.')}</p>}
      {readBy === 'readers' && <p className="bus-meta">{t('كاميرا أو قارئ QR يرسل إلى النظام عبر الإنترنت. مفتاح كل جهاز يظهر مرة واحدة فقط عند إضافته. جوال السائق لا يسجّل الطلاب في هذه الحافلة (يبقى لملصق المؤخرة وللإدخال اليدوي).', 'A camera or QR reader that sends to the system over the internet. Each device\'s key is shown once, when it is added. The driver\'s phone does not record the children on this bus (it stays for the sticker behind the bus and for entering by hand).')}</p>}
      {readBy === 'readers' && bus.readBy !== 'readers' && <p className="bus-meta">{t('اضغط «حفظ» لتعتمد الأجهزة الثابتة، ثم أضف أجهزة القراءة هنا.', 'Press «Save» to switch to fixed readers, then add the readers here.')}</p>}
      {readBy === 'readers' && bus.readBy === 'readers' && <>
        {bus.devices.length === 0 && <p className="bus-meta">{t('لا توجد أجهزة قراءة في هذه الحافلة بعد. أضف جهازًا قبل أول رحلة، وإلا فلن يُسجَّل أحد.', 'No readers fixed in this bus yet. Add one before the first trip, or nobody is recorded.')}</p>}
        <ul className="bus-list">
          {bus.devices.map((device) => <li key={device.id} className="bus-row has-menu" data-status={device.revoked ? 'skipped' : undefined}>
            <div><span className="bus-name">{device.name}</span><span className="bus-sub">{READER_MODES[device.mode as keyof typeof READER_MODES]?.[language] ?? device.mode} • {device.lastSeenAt ? `${t('آخر اتصال', 'last heard')} ${timeText(device.lastSeenAt)}` : t('لم يتصل بعد', 'never heard from')}</span></div>
            <div className="bus-actions">
              {device.revoked && <Badge tone="slate">{t('أُبطل', 'Revoked')}</Badge>}
              <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${device.name}`} actions={[
                {label: t('إبطال الجهاز', 'Revoke the device'), icon: <X size={18}/>, tone: 'red', hidden: device.revoked, disabled: busy,
                  confirm: {message: t(`إبطال «${device.name}»؟ سيتوقف عن العمل فورًا.`, `Revoke "${device.name}"? It stops working at once.`), yes: t('نعم، أبطل', 'Yes, revoke'), no: t('لا', 'No')},
                  onSelect: () => { void act({op: 'revoke-device', id: device.id}, t('أُبطل الجهاز.', 'The device was revoked.')); }},
              ]}/>
            </div>
          </li>)}
        </ul>
        <div className="bus-form-row">
          <label className="kx-field">{t('اسم الجهاز', 'Device name')}<input className="kx-input" value={reader} maxLength={60} onChange={(event) => setReader(event.target.value)} placeholder={t('قارئ الباب الأمامي', 'Front door reader')}/></label>
          <label className="kx-field">{t('نوعه', 'Kind')}<select className="kx-select" value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>{(Object.keys(READER_MODES) as (keyof typeof READER_MODES)[]).map((key) => <option key={key} value={key}>{READER_MODES[key][language]}</option>)}</select></label>
          <button type="button" className="kx-btn" disabled={busy || reader.trim().length < 2} onClick={() => { void addReader(); }}><Plus size={18}/><span className="kx-btn-text">{t('إضافة جهاز', 'Add a device')}</span></button>
        </div>
      </>}
    </section>

    {moveTo.length > 0 && <MoveSchool kind="bus" id={bus.id} name={bus.name} targets={moveTo} language={language} act={act} busy={busy} dirty={dirty} after={back}
      routes={activeRoutes.length} kids={activeRoutes.reduce((sum, route) => sum + route.riders.length, 0)} drivers={crewDrivers}/>}
  </EditorView>;
}
