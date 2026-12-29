'use client';
// The operator's routes: for each bus its routes (to school, from school), the stops in order, and which child boards (or, on the way home, leaves) at which stop.
// A route that was ever run is switched off, never deleted, because its trips keep pointing at it.
import {useState} from 'react';
import {ArrowDown, ArrowUp, Check, Map, MapPin, Plus, Search, Trash2, UserPlus, X} from 'lucide-react';
import {Badge, Card, Empty} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {say} from '../../lib/bus-client';
import {mapLink} from '../../lib/bus-places';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import type {Direction} from '../../lib/bus-rules';
import {busPost} from './bus-api';
import type {OperatorProps} from './operator-types';
import RoutePlan from './route-plan';
import type {RouteOut, Student} from './bus-types';

function RouteCard({route, language, act, busy}: Pick<OperatorProps, 'language' | 'act' | 'busy'> & {route: RouteOut}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [name, setName] = useState(route.name);
  const [direction, setDirection] = useState<Direction>(route.direction);
  const [start, setStart] = useState(route.plannedStart);
  const [active, setActive] = useState(route.active);
  const [stopName, setStopName] = useState('');
  const [stopTime, setStopTime] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Student[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [stopFor, setStopFor] = useState(route.stops[0]?.id ?? '');
  const auto = route.planMode === 'auto';
  const [both, setBoth] = useState(true);
  const dirty = name !== route.name || direction !== route.direction || start !== route.plannedStart || active !== route.active;
  const move = (index: number, by: number) => {
    const ids = route.stops.map((stop) => stop.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + by, 0, moved);
    void act({op: 'order-stops', routeId: route.id, ids});
  };
  async function search() {
    const answer = await busPost<{students: Student[]}>({op: 'find-student', q: query});
    setFound(answer.json?.students ?? []);
    setChosen('');
  }
  async function addRider(studentId: string) {
    const answer = await act(auto ? {op: 'set-rider', routeId: route.id, studentId, both} : {op: 'set-rider', routeId: route.id, stopId: stopFor, studentId}, auto ? t('أُضيف الطالب إلى المسار.', 'The child was added to the route.') : t('وُضع الطالب على المحطة.', 'The child was put on the stop.'));
    if (answer.ok) { setFound(null); setQuery(''); setChosen(''); }
  }

  return <Card tone={route.active ? 'blue' : 'slate'} icon={<Map size={18}/>} title={route.name} description={`${auto ? `${t('مسار تلقائي', 'Automatic route')} • ` : ''}${say(DIRECTION_LABELS[route.direction], language)}${route.plannedStart ? ` • ${route.plannedStart}` : ''}${route.trip ? ` • ${t('جرت اليوم', 'run today')}` : ''}`}>
    <div className="bus-form">
      <div className="bus-form-row">
        <label className="kx-field">{t('اسم المسار', 'Route name')}<input className="kx-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)}/></label>
        <label className="kx-field">{t('الاتجاه', 'Direction')}<select className="kx-select" value={direction} onChange={(event) => setDirection(event.target.value as Direction)}>{(['to_school', 'from_school'] as const).map((value) => <option key={value} value={value}>{say(DIRECTION_LABELS[value], language)}</option>)}</select></label>
        <label className="kx-field">{t('وقت الانطلاق', 'Planned start')}<input className="kx-input" type="time" value={start} onChange={(event) => setStart(event.target.value)}/></label>
      </div>
      <label className="kx-field"><span><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)}/> {t('المسار فعّال', 'The route is active')}</span></label>
      <div className="kx-btn-row">
        <button type="button" className="kx-btn is-solid" disabled={busy || !dirty || name.trim().length < 2} onClick={() => { void act({op: 'save-route', id: route.id, name, direction, plannedStart: start, active}, t('حُفظ المسار.', 'The route was saved.')); }}><Check size={18}/><span className="kx-btn-text">{t('حفظ', 'Save')}</span></button>
        <ActionMenu label={`${t('المزيد', 'More')}: ${route.name}`} actions={[
          {label: t('حذف المسار', 'Delete the route'), icon: <Trash2 size={18}/>, tone: 'red', disabled: busy,
            confirm: {message: t(`حذف المسار «${route.name}» مع محطاته وطلابه؟ لا يمكن إن كانت له رحلات سابقة.`, `Delete the route "${route.name}" with its stops and children? Not possible if it has past trips.`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
            onSelect: () => { void act({op: 'delete-route', id: route.id}, t('حُذف المسار.', 'The route was deleted.')); }},
        ]}/>
      </div>
    </div>

    {auto && <p className="bus-meta">{t('لا تضيف محطات هنا: مكان صعود كل طالب يحدده ولي أمره من تطبيقه، ويُرتَّب المسار تلقائيًا كل يوم بحسب الأقرب إلى الأقرب، ويستثني الغائبين بعذر.', 'There are no stops to add: the parent puts each child\'s pick-up place in the app, and the route is ordered automatically each day, nearest first, leaving out the children with an excuse.')}</p>}
    {!auto && <>
    <h3 className="bus-stophead"><span><MapPin size={16}/> {t('المحطات بالترتيب', 'Stops in order')}</span></h3>
    {route.stops.length === 0 && <p className="bus-meta">{t('لا محطات بعد.', 'No stops yet.')}</p>}
    <ul className="bus-list">
      {route.stops.map((stop, index) => <li key={stop.id} className="bus-row has-menu">
        <div><span className="bus-name">{index + 1}. {stop.name}</span><span className="bus-sub">{stop.plannedTime || t('بلا وقت', 'no time')} • {stop.riders} {t('طلاب', 'children')} • {stop.lat === null ? t('الموقع غير محدد (يحدده السائق عند الوصول)', 'place not set (the driver sets it on arrival)') : t('الموقع محفوظ', 'place saved')}</span></div>
        <div className="bus-actions">
          <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${stop.name}`} actions={[
            {label: t('تقديم المحطة (أعلى)', 'Move the stop up'), icon: <ArrowUp size={18}/>, disabled: busy || index === 0, onSelect: () => move(index, -1)},
            {label: t('تأخير المحطة (أسفل)', 'Move the stop down'), icon: <ArrowDown size={18}/>, disabled: busy || index === route.stops.length - 1, onSelect: () => move(index, 1)},
            {label: stop.riders > 0 ? t('حذف المحطة (عليها طلاب، انقلهم أولًا)', 'Delete the stop (it has children: move them first)') : t('حذف المحطة', 'Delete the stop'), icon: <Trash2 size={18}/>, tone: 'red', separatorBefore: true, disabled: busy || stop.riders > 0,
              confirm: {message: t(`حذف المحطة «${stop.name}»؟`, `Delete the stop "${stop.name}"?`), yes: t('نعم، احذف', 'Yes, delete'), no: t('لا', 'No')},
              onSelect: () => { void act({op: 'delete-stop', id: stop.id}, t('حُذفت المحطة.', 'The stop was deleted.')); }},
          ]}/>
        </div>
      </li>)}
    </ul>
    <div className="bus-form-row">
      <label className="kx-field">{t('محطة جديدة', 'New stop')}<input className="kx-input" value={stopName} maxLength={60} onChange={(event) => setStopName(event.target.value)}/></label>
      <label className="kx-field">{t('الوقت المخطط', 'Planned time')}<input className="kx-input" type="time" value={stopTime} onChange={(event) => setStopTime(event.target.value)}/></label>
      <button type="button" className="kx-btn" disabled={busy || stopName.trim().length < 2} onClick={() => { void act({op: 'save-stop', routeId: route.id, name: stopName, plannedTime: stopTime}, t('أُضيفت المحطة.', 'The stop was added.')).then((answer) => { if (answer.ok) { setStopName(''); setStopTime(''); } }); }}><Plus size={18}/><span className="kx-btn-text">{t('إضافة محطة', 'Add a stop')}</span></button>
    </div>

    </>}
    <h3 className="bus-stophead"><span><UserPlus size={16}/> {t('الطلاب على المسار', 'Children on the route')} ({route.riders.length})</span></h3>
    {auto && route.riders.length === 0 && <p className="bus-meta">{t('لا طلاب على هذا المسار بعد.', 'No children on this route yet.')}</p>}
    {auto && <ul className="bus-list">{route.riders.map((rider) => <li key={rider.id} className="bus-row has-menu">
      <div><span className="bus-name">{rider.name}</span><span className="bus-sub">{rider.grade} / {rider.classroom} • {rider.home ? <a href={mapLink(rider.home)} target="_blank" rel="noopener noreferrer"><MapPin size={14}/> {rider.home.label || t('مكان الصعود محدد', 'Pick-up place set')}</a> : t('لم يحدد ولي الأمر مكان الصعود بعد', 'the parent has not put the pick-up place yet')}</span></div>
      <div className="bus-actions"><ActionMenu small label={`${t('إجراءات', 'Actions')}: ${rider.name}`} actions={[
        {label: t('إزالة من المسار', 'Take off the route'), icon: <X size={18}/>, tone: 'red', disabled: busy, onSelect: () => { void act({op: 'remove-rider', id: rider.id, both}, t('أُزيل الطالب من المسار.', 'The child was taken off the route.')); }},
      ]}/></div>
    </li>)}</ul>}
    {!auto && <>
    {route.stops.map((stop) => {
      const here = route.riders.filter((rider) => rider.stopId === stop.id);
      return here.length > 0 && <div key={stop.id}>
        <p className="bus-meta"><strong>{stop.name}</strong></p>
        <ul className="bus-list">{here.map((rider) => <li key={rider.id} className="bus-row has-menu">
          <div><span className="bus-name">{rider.name}</span><span className="bus-sub">{rider.grade} / {rider.classroom} • {rider.home ? <a href={mapLink(rider.home)} target="_blank" rel="noopener noreferrer"><MapPin size={14}/> {rider.home.label || t('مكان الصعود محدد', 'Pick-up place set')}</a> : t('لم يحدد ولي الأمر مكان الصعود', 'The parent has not set a pick-up place')}</span></div>
          <div className="bus-actions"><ActionMenu small label={`${t('إجراءات', 'Actions')}: ${rider.name}`} actions={[
            {label: t('إزالة من المحطة', 'Take off the stop'), icon: <X size={18}/>, tone: 'red', disabled: busy, onSelect: () => { void act({op: 'remove-rider', id: rider.id}, t('أُزيل الطالب من المسار.', 'The child was taken off the route.')); }},
          ]}/></div>
        </li>)}</ul>
      </div>;
    })}
    </>}
    {(auto || route.stops.length > 0) && <div className="bus-form">
      <form className="bus-scanner-box" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <label className="kx-field">{t('أضف طالبًا (ثلاثة أحرف من الاسم)', 'Add a child (three letters of the name)')}<input className="kx-input" value={query} maxLength={60} onChange={(event) => { setQuery(event.target.value); setFound(null); }}/></label>
        <button className="kx-btn" disabled={query.trim().length < 3}><Search size={18}/><span className="kx-btn-text">{t('بحث', 'Search')}</span></button>
      </form>
      {found && (found.length === 0 ? <p className="bus-meta">{t('لا نتائج.', 'No results.')}</p> : <>
        {!auto && <label className="kx-field">{t('على أي محطة؟', 'On which stop?')}<select className="kx-select" value={stopFor} onChange={(event) => setStopFor(event.target.value)}>{route.stops.map((stop) => <option key={stop.id} value={stop.id}>{stop.name}</option>)}</select></label>}
        {auto && <label className="kx-field"><span><input type="checkbox" checked={both} onChange={(event) => setBoth(event.target.checked)}/> {t('وفي المسار المقابل (ذهاب وعودة) أيضًا', 'And on the opposite route (to and from school) too')}</span></label>}
        <ul className="bus-list">{found.map((child) => <li key={child.id} className="bus-row" data-status={chosen === child.id ? 'on_bus' : undefined}>
          <div><span className="bus-name">{child.name}</span><span className="bus-sub">{child.grade} / {child.classroom}</span></div>
          <div className="bus-actions"><button type="button" className="kx-btn is-small is-solid" disabled={busy || (!auto && !stopFor)} onClick={() => { void addRider(child.id); }}><UserPlus size={16}/><span className="kx-btn-text">{t('أضف', 'Add')}</span></button></div>
        </li>)}</ul>
      </>)}
    </div>}

    {auto && <>
      <h3 className="bus-stophead"><span><Map size={16}/> {t('مسار اليوم على الخريطة', 'The day\'s route on the map')}</span></h3>
      <RoutePlan routeId={route.id} language={language} version={route.riders.length}/>
    </>}
  </Card>;
}

export default function RoutesTab(props: OperatorProps) {
  const {home, language, act, busy} = props;
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [chosen, setChosen] = useState('');
  const bus = home.buses.find((entry) => entry.id === chosen) ?? home.buses[0];
  const [name, setName] = useState('');
  const [direction, setDirection] = useState<Direction>('to_school');
  const [start, setStart] = useState('');
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');

  if (!bus) return <Empty icon={<Map size={24}/>}>{t('أضف حافلة أولًا من تبويب «الحافلات».', 'Add a bus first in the «Buses» tab.')}</Empty>;
  return <>
    <Card tone="blue" icon={<Map size={18}/>} title={t('مسارات الحافلة', 'The bus\'s routes')} description={t('لكل حافلة مسار ذهاب إلى المدرسة ومسار عودة. في المسار التلقائي لا تضيف محطات: تكفي أسماء الطلاب، ويرسم النظام أقصر طريق كل يوم من أماكن الصعود التي حدّدها أولياء الأمور. المسار اليدوي بمحطات ثابتة يبقى متاحًا.', 'Each bus has a route to school and a route home. On an automatic route you add no stops: the children\'s names are enough, and the system draws the shortest road each day from the pick-up places the parents put. A hand-made route with fixed stops stays available.')}>
      <label className="kx-field">{t('الحافلة', 'Bus')}<select className="kx-select" value={bus.id} onChange={(event) => setChosen(event.target.value)}>{home.buses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <div className="bus-form-row">
        <label className="kx-field">{t('مسار جديد', 'New route')}<input className="kx-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder={t('ذهاب حي الورود', 'To school, Al Worood')}/></label>
        <label className="kx-field">{t('الاتجاه', 'Direction')}<select className="kx-select" value={direction} onChange={(event) => setDirection(event.target.value as Direction)}>{(['to_school', 'from_school'] as const).map((value) => <option key={value} value={value}>{say(DIRECTION_LABELS[value], language)}</option>)}</select></label>
        <label className="kx-field">{t('وقت الانطلاق', 'Planned start')}<input className="kx-input" type="time" value={start} onChange={(event) => setStart(event.target.value)}/></label>
        <label className="kx-field">{t('نوع المسار', 'Route kind')}<select className="kx-select" value={mode} onChange={(event) => setMode(event.target.value as 'auto' | 'manual')}><option value="auto">{t('تلقائي (الموصى به)', 'Automatic (recommended)')}</option><option value="manual">{t('يدوي بمحطات ثابتة', 'By hand, with fixed stops')}</option></select></label>
        <button type="button" className="kx-btn is-solid" disabled={busy || name.trim().length < 2} onClick={() => { void act({op: 'save-route', busId: bus.id, name, direction, plannedStart: start, planMode: mode}, t('أُضيف المسار.', 'The route was added.')).then((answer) => { if (answer.ok) { setName(''); setStart(''); } }); }}><Plus size={18}/><span className="kx-btn-text">{t('إضافة مسار', 'Add a route')}</span></button>
      </div>
    </Card>
    {bus.routes.length === 0 && <Empty icon={<Map size={24}/>}>{t('لا مسارات لهذه الحافلة بعد.', 'This bus has no routes yet.')}</Empty>}
    {bus.routes.map((route) => <RouteCard key={`${route.id}:${route.planMode}:${route.name}:${route.direction}:${route.plannedStart}:${route.active}:${route.stops.map((stop) => stop.id).join(',')}`} route={route} language={language} act={act} busy={busy}/>)}
    <Badge tone="slate">{home.day}</Badge>
  </>;
}
