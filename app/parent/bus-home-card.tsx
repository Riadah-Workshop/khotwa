'use client';
// «مكان صعود ابني» in the Parent Portal (docs/SCHOOL-BUS.md): the parent puts the place where the bus should pick his child up on the map, and agrees in so many words that it is kept
// and shown to the school's bus operator and the crew of his child's own bus only. He can change or remove it at any time (the row is deleted). The place is taken one of three
// ways: a tap on the map, the phone's place now, or a pasted map link (a long address; a short link cannot be read without opening it).
import {useState} from 'react';
import {Check, MapPin, Search, Trash2} from 'lucide-react';
import {Card, Notice} from '../ui/kx';
import OsmMap from '../../components/osm-map';
import type {MapMarker} from '../../components/osm-map';
import {useAsk} from '../ui/ask';
import {currentPlace, parentBusPost} from '../bus/bus-api';
import {HOME_LABEL_MAX, parsePlaceText} from '../../lib/bus-places';
import {BUS_PROBLEMS} from '../../lib/bus-rules';

type Home = {lat: number; lng: number; label: string} | null;
type Point = {lat: number; lng: number};

export default function BusHomeCard({schoolId, studentId, childName, saved, language, onChanged}: {schoolId: string; studentId: string; childName: string; saved: Home; language: 'ar' | 'en'; onChanged: () => void}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const {ask, node: askNode} = useAsk();
  // What the parent changed on this screen; until he changes something the saved place is shown.
  const [draft, setDraft] = useState<Point | null>(null);
  const [labelDraft, setLabelDraft] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{tone: 'green' | 'amber' | 'red'; text: string} | null>(null);

  const point: Point | null = draft ?? (saved ? {lat: saved.lat, lng: saved.lng} : null);
  const label = labelDraft ?? saved?.label ?? '';
  const changed = !!draft || (labelDraft !== null && labelDraft !== (saved?.label ?? ''));
  const markers: MapMarker[] = saved && !draft ? [{id: 'saved', lat: saved.lat, lng: saved.lng, kind: 'home', label: saved.label || childName}] : [];

  const choose = (place: Point) => { setDraft({lat: place.lat, lng: place.lng}); setNotice(null); };
  const takeMyPlace = async () => {
    setNotice(null);
    const place = await currentPlace();
    if (place) choose(place); else setNotice({tone: 'amber', text: t('تعذر معرفة موقعك. اسمح بالموقع للمتصفح، أو اضغط على الخريطة.', 'Your position is not available. Allow location for the browser, or tap the map.')});
  };
  const readLink = () => {
    const place = parsePlaceText(link);
    if (place) { choose(place); setLink(''); } else setNotice({tone: 'amber', text: t('لم أستطع قراءة المكان من هذا النص. الصق الرابط الطويل (بعد فتحه في الخرائط) أو اكتب الإحداثيات مثل 24.7136, 46.6753، أو اضغط على الخريطة.', 'The place could not be read from this text. Paste the long link (after opening it in Maps), type coordinates such as 24.7136, 46.6753, or tap the map.')});
  };
  const save = async () => {
    if (!point || !consent || busy) return;
    setBusy(true); setNotice(null);
    const answer = await parentBusPost<{ok: boolean}>({op: 'save-home', schoolId, studentId, lat: point.lat, lng: point.lng, label, consent: true});
    setBusy(false);
    if (answer.ok) { setDraft(null); setLabelDraft(null); setConsent(false); setNotice({tone: 'green', text: t('تم حفظ مكان الصعود.', 'The pick-up place is saved.')}); onChanged(); }
    else setNotice({tone: 'red', text: answer.problem in BUS_PROBLEMS ? BUS_PROBLEMS[answer.problem as keyof typeof BUS_PROBLEMS] : answer.error});
  };
  const remove = () => ask({
    message: t(`حذف مكان صعود ${childName} من النظام؟ لن يراه المشغّل ولا السائق بعد الآن.`, `Remove ${childName}'s pick-up place? The operator and the driver will no longer see it.`),
    yes: t('نعم، احذف', 'Yes, remove'), no: t('لا', 'No'), danger: true,
    run: () => { void (async () => {
      setBusy(true);
      const answer = await parentBusPost<{ok: boolean}>({op: 'remove-home', schoolId, studentId});
      setBusy(false);
      if (answer.ok) { setDraft(null); setLabelDraft(null); setConsent(false); setNotice({tone: 'green', text: t('تم حذف مكان الصعود.', 'The pick-up place was removed.')}); onChanged(); } else setNotice({tone: 'red', text: answer.error});
    })(); },
  });

  return <Card tone="violet" icon={<MapPin size={18}/>} title={t('مكان صعود ابني', 'My child\'s pick-up place')}
    description={saved ? t('هذا هو المكان الذي ستمرّ منه الحافلة لتقلّ ابنك. يمكنك تغييره أو حذفه في أي وقت.', 'This is where the bus will pick your child up. You can change or remove it at any time.') : t('حدّد على الخريطة مكان صعود ابنك لتصل الحافلة إليه بأقرب طريق. اختياري.', 'Mark on the map where your child is picked up so the bus can reach him by the best way. Optional.')}>
    {askNode}
    <OsmMap markers={markers} picked={draft} onPick={choose} height={300} fitKey={`${studentId}|${saved ? 's' : ''}`}
      labels={{map: t('خريطة مكان الصعود، اضغط لتحديد المكان', 'Pick-up map, tap to choose the place'), zoomIn: t('تكبير', 'Zoom in'), zoomOut: t('تصغير', 'Zoom out'), fit: t('عرض الكل', 'Show everything'), attribution: '© OpenStreetMap'}}/>
    <div className="kx-btn-row">
      <button type="button" className="kx-btn" onClick={() => void takeMyPlace()}><MapPin size={18}/><span className="kx-btn-text">{t('استخدم موقعي الحالي', 'Use my position now')}</span></button>
    </div>
    <label className="kx-field">{t('أو الصق رابط الموقع من الخرائط', 'Or paste a map link')}
      <span className="parent-field-row">
        <input className="kx-input" dir="ltr" inputMode="url" value={link} placeholder="https://www.google.com/maps/@24.71,46.67" onChange={(event) => setLink(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); readLink(); } }}/>
        <button type="button" className="kx-btn" disabled={!link.trim()} onClick={readLink}><Search size={18}/><span className="kx-btn-text">{t('قراءة', 'Read')}</span></button>
      </span>
    </label>
    <label className="kx-field">{t('وصف قصير (اختياري)', 'A short description (optional)')}
      <input className="kx-input" maxLength={HOME_LABEL_MAX} value={label} placeholder={t('مثال: بوابة المنزل الشرقية', 'e.g. The east gate of the house')} onChange={(event) => setLabelDraft(event.target.value)}/>
    </label>
    {(changed || !saved) && <label className="kx-check">
      <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)}/>
      {t('أوافق على حفظ موقع ركوب ابني ومشاركته مع مشغّل النقل المدرسي وسائق حافلته فقط، ويمكنني حذفه في أي وقت.', 'I agree that my child\'s pick-up place is kept and shared only with the school\'s bus operator and the driver of his bus, and that I can remove it at any time.')}
    </label>}
    {notice && <Notice tone={notice.tone} icon={<Check size={18}/>} role={notice.tone === 'red' ? 'alert' : 'status'}>{notice.text}</Notice>}
    <div className="kx-btn-row">
      <button type="button" className="kx-btn is-solid" data-tone="green" disabled={!point || !consent || busy || (!changed && !!saved)} onClick={() => void save()}><Check size={18}/><span className="kx-btn-text">{t('حفظ المكان', 'Save the place')}</span></button>
      {saved && <button type="button" className="kx-btn" data-tone="red" disabled={busy} onClick={remove}><Trash2 size={18}/><span className="kx-btn-text">{t('حذف المكان', 'Remove the place')}</span></button>}
    </div>
  </Card>;
}
