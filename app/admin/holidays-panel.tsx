'use client';
// «الإجازات»: the school holidays, for the system administrator (app/api/admin/holidays, lib/school-calendar.ts, docs/LEAVE-REQUESTS.md).
// Friday and Saturday are always closed; a holiday is any other closed range (National Day, Eid, the school breaks). A parent's leave request
// is refused on these days. The list starts with the Ministry's calendar for the school year; the administrator adds, changes or removes rows.
import {useCallback, useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {CalendarDays, Check, Pencil, Plus, Trash2, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {riyadhToday} from '../../lib/dates';

type Holiday = {id: string; name: string; nameEn: string; start: string; end: string};
type Form = {id: string; name: string; nameEn: string; start: string; end: string};
const EMPTY: Form = {id: '', name: '', nameEn: '', start: '', end: ''};

const lengthOf = (holiday: {start: string; end: string}) => Math.round((Date.parse(`${holiday.end}T00:00:00Z`) - Date.parse(`${holiday.start}T00:00:00Z`)) / 86_400_000) + 1;

export default function HolidaysPanel({lang, active}: {lang: 'ar' | 'en'; active: boolean}) {
  const en = lang === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [holidays, setHolidays] = useState<Holiday[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState('');
  const [showPast, setShowPast] = useState(false);
  const today = riyadhToday();

  const load = useCallback(async () => {
    try {
      const answer = await requestApi('/api/admin/holidays');
      setHolidays(answer.holidays);
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : t('تعذر تحميل الإجازات', 'Could not load the holidays'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [en]);
  useEffect(() => { if (active && holidays === null) void load(); }, [active, holidays, load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await requestApi('/api/admin/holidays', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'save', id: form.id || undefined, name: form.name, nameEn: form.nameEn, start: form.start, end: form.end || form.start})});
      setNotice(form.id ? t('حُفظت التعديلات.', 'Changes saved.') : t('أُضيفت الإجازة.', 'Holiday added.'));
      setForm(EMPTY);
      await load();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : t('تعذر حفظ الإجازة', 'Could not save the holiday'));
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await requestApi('/api/admin/holidays', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'delete', id})});
      setNotice(t('حُذفت الإجازة.', 'Holiday removed.'));
      setRemoving('');
      if (form.id === id) setForm(EMPTY);
      await load();
    } catch (e2) {
      setError(e2 instanceof Error ? e2.message : t('تعذر حذف الإجازة', 'Could not remove the holiday'));
    } finally {
      setBusy(false);
    }
  }

  const rows = holidays ?? [];
  const upcoming = rows.filter((holiday) => holiday.end >= today);
  const past = rows.filter((holiday) => holiday.end < today).reverse();
  const nameOf = (holiday: Holiday) => (en && holiday.nameEn ? holiday.nameEn : holiday.name);
  const row = (holiday: Holiday) => {
    const now = holiday.start <= today && today <= holiday.end;
    return <tr key={holiday.id}>
      <td>{nameOf(holiday)}{now && <> <Badge tone="amber">{t('الآن', 'Now')}</Badge></>}</td>
      <td dir="ltr">{holiday.start}{holiday.end !== holiday.start && <> → {holiday.end}</>}</td>
      <td>{t(`${lengthOf(holiday)} يوم`, `${lengthOf(holiday)} day${lengthOf(holiday) === 1 ? '' : 's'}`)}</td>
      <td>
        <div className="kx-btn-row">
          <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { setForm({id: holiday.id, name: holiday.name, nameEn: holiday.nameEn, start: holiday.start, end: holiday.end}); setNotice(''); setError(''); setRemoving(''); }}><Pencil size={14}/>{t('تعديل', 'Edit')}</button>
          {removing === holiday.id
            ? <>
              <button type="button" className="kx-btn is-small is-solid" data-tone="red" disabled={busy} onClick={() => { void remove(holiday.id); }}><Trash2 size={14}/>{t('تأكيد الحذف', 'Confirm removal')}</button>
              <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => setRemoving('')}>{t('تراجع', 'Keep')}</button>
            </>
            : <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => setRemoving(holiday.id)}><Trash2 size={14}/>{t('حذف', 'Remove')}</button>}
        </div>
      </td>
    </tr>;
  };
  const table = (list: Holiday[]) => <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الإجازة', 'Holiday')}</th><th>{t('التواريخ', 'Dates')}</th><th>{t('المدة', 'Length')}</th><th/></tr></thead><tbody>{list.map(row)}</tbody></table></div>;

  return <div className="kx-grid">
    <Card tone="amber" icon={<CalendarDays size={18}/>} title={t('إجازات المدارس', 'School holidays')}
      description={t('الجمعة والسبت مغلقان دائمًا. أضف هنا الإجازات الأخرى (اليوم الوطني، الأعياد، إجازات الفصول). لا تُقبل طلبات الاستئذان في هذه الأيام ولا ليوم منها.', 'Friday and Saturday are always closed. Add the other holidays here (National Day, Eid, the school breaks). Leave requests are not taken on these days, or for them.')}>
      {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      <form className="kx-grid" onSubmit={save}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('اسم الإجازة', 'Name')}
            <input className="kx-input" required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({...form, name: e.target.value})} placeholder={t('مثال: إجازة يوم التأسيس', 'For example: Founding Day holiday')}/>
          </label>
          <label className="kx-field">{t('الاسم بالإنجليزية (اختياري)', 'English name (optional)')}
            <input className="kx-input" dir="ltr" maxLength={80} value={form.nameEn} onChange={(e) => setForm({...form, nameEn: e.target.value})}/>
          </label>
          <label className="kx-field">{t('من تاريخ', 'From')}
            <input className="kx-input" type="date" required dir="ltr" value={form.start} onChange={(e) => setForm({...form, start: e.target.value})}/>
          </label>
          <label className="kx-field">{t('إلى تاريخ (اتركه فارغًا ليوم واحد)', 'To (leave empty for one day)')}
            <input className="kx-input" type="date" dir="ltr" value={form.end} min={form.start || undefined} onChange={(e) => setForm({...form, end: e.target.value})}/>
          </label>
        </div>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="amber" disabled={busy || !form.name.trim() || !form.start}>{form.id ? <Check size={18}/> : <Plus size={18}/>}{form.id ? t('حفظ التعديلات', 'Save changes') : t('إضافة الإجازة', 'Add the holiday')}</button>
          {form.id && <button type="button" className="kx-btn" disabled={busy} onClick={() => setForm(EMPTY)}>{t('إلغاء التعديل', 'Cancel editing')}</button>}
        </div>
      </form>
    </Card>

    <Card tone="blue" icon={<CalendarDays size={18}/>} title={t('الإجازات القادمة', 'Upcoming holidays')} description={t('الحالية والقادمة بالترتيب.', 'Current and coming, in order.')}>
      {holidays === null && !loadError ? <Empty icon={<CalendarDays size={24}/>}>{t('جارٍ التحميل…', 'Loading…')}</Empty>
        : upcoming.length ? table(upcoming)
          : <Empty icon={<CalendarDays size={24}/>}>{t('لا توجد إجازات قادمة في القائمة. أضف إجازات العام الدراسي الجديد قبل بدايته.', 'No upcoming holidays in the list. Add the new school year’s holidays before it starts.')}</Empty>}
      {past.length > 0 && <>
        <div className="kx-btn-row"><button type="button" className="kx-btn is-small" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>{showPast ? t('إخفاء الإجازات المنتهية', 'Hide past holidays') : t(`عرض الإجازات المنتهية (${past.length})`, `Show past holidays (${past.length})`)}</button></div>
        {showPast && table(past)}
      </>}
    </Card>
  </div>;
}
