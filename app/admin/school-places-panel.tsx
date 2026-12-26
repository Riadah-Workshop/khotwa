'use client';
// «مواقع المدارس»: where each school is, for its transport (app/api/admin/bus-school-place, lib/bus-company.ts, docs/SCHOOL-BUS.md «Where the school is»). The morning route ends there
// and the afternoon route starts from it; once the parents have set their children's homes, the day's route is drawn from the homes to this place on its own. A school with no place
// has its route worked out from the middle of the children's homes, which is not the shortest. One box per school: its state, and a map to set or move the place, with a search by name,
// by coordinates or by a long map link.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Building2, Check, MapPin, Pencil, Search, TriangleAlert, X} from 'lucide-react';
import {Badge, Card, Chip, Empty, Notice, Stat} from '../ui/kx';
import OsmMap from '../../components/osm-map';
import {requestApi} from '../../lib/client-api';
import type {SchoolPlaceRow} from '../../lib/bus-company';
import type {FoundPlace, PlaceSearch} from '../../lib/school-place-search';

type Point = {lat: number; lng: number};

export default function SchoolPlacesPanel({en}: {en: boolean}) {
  const t = (ar: string, english: string) => (en ? english : ar);
  const [schools, setSchools] = useState<SchoolPlaceRow[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [openId, setOpenId] = useState('');
  const [picked, setPicked] = useState<Point | null>(null);
  const [focus, setFocus] = useState(0);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchNote, setSearchNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    requestApi('/api/admin/bus-school-place')
      .then((answer: {schools: SchoolPlaceRow[]}) => { if (alive) { setSchools(answer.schools); setLoadError(''); } })
      .catch((e: unknown) => { if (alive) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل مواقع المدارس.', 'The schools\' places could not be loaded.')); });
    return () => { alive = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, en]);

  function open(school: SchoolPlaceRow) {
    setOpenId(school.id); setPicked(null); setFound([]); setQuery(''); setSearchNote(''); setError(''); setNotice(''); setFocus((n) => n + 1);
  }
  function close() { setOpenId(''); setPicked(null); setFound([]); setQuery(''); setSearchNote(''); setError(''); }
  function choose(place: Point) { setPicked({lat: place.lat, lng: place.lng}); setFocus((n) => n + 1); }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (searching) return;
    setSearching(true); setSearchNote(''); setFound([]);
    try {
      const answer = await requestApi(`/api/admin/bus-school-place?${new URLSearchParams({q: query})}`) as PlaceSearch;
      setFound(answer.results);
      if (answer.from === 'text' && answer.results[0]) choose(answer.results[0]);
      else if (answer.unavailable) setSearchNote(t('تعذّر البحث بالاسم الآن. الصق رابط الموقع من خرائط Google أو الإحداثيات، أو اضغط على الخريطة.', 'Searching by name is not available now. Paste the place link from Google Maps or the coordinates, or tap the map.'));
      else if (answer.results.length === 0) setSearchNote(answer.from === 'none' ? t('اكتب ثلاثة أحرف على الأقل.', 'Type at least three letters.') : t('لا نتائج. جرّب اسمًا أقصر أو الحي والمدينة، أو الصق رابط الموقع أو الإحداثيات.', 'Nothing found. Try a shorter name, the district and the city, or paste the place link or the coordinates.'));
    } catch (e) {
      setSearchNote(e instanceof Error ? e.message : t('تعذّر البحث.', 'The search failed.'));
    } finally {
      setSearching(false);
    }
  }

  async function save(school: SchoolPlaceRow) {
    if (!picked || saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      await requestApi('/api/admin/bus-school-place', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({schoolId: school.id, lat: picked.lat, lng: picked.lng})});
      setNotice(t(`حُفظ مكان ${school.name}. يبدأ مسار العودة منه وينتهي مسار الصباح عنده.`, `${school.name}'s place was saved. The afternoon route starts from it and the morning route ends there.`));
      close();
      setTick((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر حفظ مكان المدرسة.', 'The school\'s place could not be saved.'));
    } finally {
      setSaving(false);
    }
  }

  const list = schools ?? [];
  const live = list.filter((school) => school.active);
  const missing = live.filter((school) => !school.place);
  const missingWithBuses = missing.filter((school) => school.buses > 0);

  return <Card tone="blue" icon={<MapPin size={18}/>} title={t('مواقع المدارس', 'Where the schools are')}
    description={t('لكل مدرسة مكان واحد: نقطة نهاية مسار الصباح ونقطة بداية مسار العودة. بعد أن يحدد أولياء الأمور منازل أبنائهم يُرسم المسار اليومي تلقائيًا من المنازل إلى هذا المكان. يستطيع صاحب النقل أو مدير العمليات تحديده من داخل المدرسة أيضًا.', 'Each school has one place: where the morning route ends and the afternoon route starts. Once the parents have set their children\'s homes, the day\'s route is drawn on its own from the homes to this place. The transport owner or the operations manager can also set it from inside the school.')}>
    {loadError && <Notice tone="red" icon={<X size={18}/>} role="alert">{loadError}</Notice>}
    {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
    {schools === null && !loadError && <p className="bus-meta">{t('جارٍ التحميل…', 'Loading…')}</p>}
    {schools !== null && <>
      <div className="kx-grid cols-3 keep-2">
        <Stat icon={<Building2 size={22}/>} tone="blue" label={t('مدارس فعّالة', 'Active schools')} value={live.length}/>
        <Stat icon={<Check size={22}/>} tone="green" label={t('مكانها محدد', 'With a place')} value={live.length - missing.length}/>
        <Stat icon={<TriangleAlert size={22}/>} tone={missing.length ? 'amber' : 'green'} label={t('بلا مكان', 'Without a place')} value={missing.length}/>
      </div>
      {missingWithBuses.length > 0 && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t(`${missingWithBuses.length} مدرسة لديها حافلات ولم يُحدَّد مكانها، فيُرتَّب مسارها من وسط بيوت الطلاب ولا يكون الأقصر: ${missingWithBuses.map((school) => school.name).join('، ')}.`, `${missingWithBuses.length} school(s) run buses but have no place, so the route is worked out from the middle of the children's homes and is not the shortest: ${missingWithBuses.map((school) => school.name).join(', ')}.`)}</Notice>}
      {list.length === 0 ? <Empty icon={<Building2 size={24}/>}>{t('لا توجد مدارس بعد. أنشئ مدرسة أولاً من تبويب المدارس.', 'No school yet. Create a school first in the Schools tab.')}</Empty> : <div className="admin-cards">
        {list.map((school) => {
          const editing = openId === school.id;
          const shown = picked ?? school.place;
          return <article key={school.id} className="admin-item" data-tone={school.place ? 'green' : 'amber'}>
            <div className="admin-item-head">
              <Chip tone={school.place ? 'green' : 'amber'} icon={<MapPin size={20}/>}/>
              <div><strong>{school.name}</strong><small>{[school.city, school.region].filter(Boolean).join('، ') || t('بلا مدينة', 'No city')}</small></div>
              <button type="button" className="kx-btn is-small" disabled={saving} onClick={() => (editing ? close() : open(school))}>{editing ? <X size={16}/> : <Pencil size={16}/>}<span className="kx-btn-text">{editing ? t('إغلاق', 'Close') : school.place ? t('تعديل المكان', 'Change the place') : t('تحديد المكان', 'Set the place')}</span></button>
            </div>
            <div className="admin-steps">
              <Badge tone={school.place ? 'green' : 'amber'} icon={school.place ? <Check size={13}/> : <TriangleAlert size={13}/>}>{school.place ? t('المكان محدد', 'Place set') : t('بلا مكان', 'No place yet')}</Badge>
              <Badge tone={school.buses ? 'blue' : 'slate'}>{t(`${school.buses} حافلة`, `${school.buses} bus(es)`)}</Badge>
              {!school.active && <Badge tone="slate">{t('موقوفة', 'Disabled')}</Badge>}
              {school.place && <bdi className="bus-meta" dir="ltr">{school.place.lat.toFixed(5)}, {school.place.lng.toFixed(5)}</bdi>}
            </div>
            {editing && <div className="admin-steps" style={{display: 'block'}}>
              <form className="kx-form-grid" onSubmit={(event) => { void search(event); }} role="search">
                <label className="kx-field">{t('ابحث عن المدرسة بالاسم، أو الصق رابط الموقع أو الإحداثيات', 'Search the school by name, or paste the place link or the coordinates')}
                  <input className="kx-input" value={query} maxLength={120} dir="auto" placeholder={t('مثال: مدرسة الأمل الابتدائية، الرياض', 'e.g. Al Amal Primary School, Riyadh')} onChange={(event) => setQuery(event.target.value)}/>
                </label>
                <div className="kx-btn-row"><button type="submit" className="kx-btn" disabled={searching || query.trim().length < 3}><Search size={18}/><span className="kx-btn-text">{searching ? t('جارٍ البحث…', 'Searching…') : t('بحث', 'Search')}</span></button></div>
              </form>
              {searchNote && <p className="bus-meta" role="status">{searchNote}</p>}
              {found.length > 0 && <ul className="bus-list" aria-label={t('نتائج البحث', 'Search results')}>
                {found.map((place) => <li key={`${place.lat},${place.lng}`} className="bus-row">
                  <div><span className="bus-name">{place.name}</span><span className="bus-sub"><bdi dir="ltr">{place.lat.toFixed(5)}, {place.lng.toFixed(5)}</bdi></span></div>
                  <div className="bus-actions"><button type="button" className="kx-btn is-small" onClick={() => choose(place)}><MapPin size={16}/><span className="kx-btn-text">{t('اختيار', 'Use it')}</span></button></div>
                </li>)}
              </ul>}
              <OsmMap
                markers={school.place ? [{id: 'school', lat: school.place.lat, lng: school.place.lng, kind: 'school', label: t('المكان المحفوظ', 'The saved place')}] : []}
                picked={picked} onPick={setPicked} height={320} fitKey={`${school.id}|${focus}`}
                labels={{map: t(`مكان ${school.name}`, `Where ${school.name} is`), zoomIn: t('تكبير', 'Zoom in'), zoomOut: t('تصغير', 'Zoom out'), fit: t('عرض الكل', 'Show everything'), attribution: '© OpenStreetMap'}}/>
              <p className="bus-meta">{shown ? <>{t('المكان المختار: ', 'The place: ')}<bdi dir="ltr">{shown.lat.toFixed(5)}, {shown.lng.toFixed(5)}</bdi>{picked ? ` • ${t('لم يُحفظ بعد', 'not saved yet')}` : ''}</> : t('اضغط على الخريطة عند المدرسة، أو ابحث عنها أعلاه.', 'Tap the map at the school, or search for it above.')}</p>
              {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
              <div className="kx-btn-row">
                <button type="button" className="kx-btn is-solid" data-tone="green" disabled={!picked || saving} onClick={() => { void save(school); }}><Check size={18}/><span className="kx-btn-text">{saving ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ مكان المدرسة', 'Save the school\'s place')}</span></button>
                <button type="button" className="kx-btn" disabled={saving} onClick={close}><X size={18}/><span className="kx-btn-text">{t('إلغاء', 'Cancel')}</span></button>
              </div>
            </div>}
          </article>;
        })}
      </div>}
    </>}
  </Card>;
}
