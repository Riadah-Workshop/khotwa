'use client';
// «سجل التغييرات»: who changed what and when, for the system administrator. Read-only: nothing here edits or removes a row.
// Every successful change a signed-in person makes is written by the worker (lib/change-log.ts, docs/CHANGE-LOG.md); this panel only
// lists them, with the person's name, role, e-mail and school, and lets the administrator narrow the list and export it.
import {useCallback, useEffect, useRef, useState} from 'react';
import {Download, History, RefreshCw, Search, TriangleAlert, Users, X} from 'lucide-react';
import {Badge, Card, Empty, Notice, Stat} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {CHANGE_LOG_RETENTION_DAYS, CHANGE_ROLE_LABEL, changeLabel} from '../../lib/change-log';
import type {ChangeView} from '../../lib/change-log';
import {addDays, riyadhToday} from '../../lib/dates';
import {csvQuote, downloadText} from '../../lib/download';

type Props = {lang: 'ar' | 'en'; active: boolean};
type Page = {rows: ChangeView[]; next: string | null; total: number; actors: number; schools: {id: string; name: string}[]; retentionDays: number};
type Range = 'today' | '7' | '30' | 'all' | 'custom';

const ROLE_TONE: Record<string, Tone> = {main_admin: 'violet', manager: 'teal', deputy: 'blue', absence_officer: 'amber', bus_staff: 'green', parent: 'slate', fushati_admin: 'green', fushati_agent: 'green'};
const CHANNEL: Record<string, [string, string]> = {web: ['الموقع', 'Website'], android: ['تطبيق أندرويد', 'Android app'], ios: ['تطبيق آيفون', 'iPhone app']};
const TARGET_NAME: Record<string, [string, string]> = {
  id: ['المعرّف', 'ID'], studentId: ['الطالب', 'Student'], caseId: ['الحالة', 'Case'], accountId: ['الحساب', 'Account'], userId: ['المستخدم', 'User'], schoolId: ['المدرسة', 'School'],
  cafeteriaId: ['المقصف', 'Cafeteria'], menuId: ['الصنف', 'Item'], itemId: ['الصنف', 'Item'], roundId: ['الجولة', 'Round'], familyId: ['العائلة', 'Family'], siblingId: ['الأخ', 'Sibling'],
  visitId: ['الزيارة', 'Visit'], paperId: ['الورقة', 'Paper'], templateId: ['القالب', 'Template'], transferId: ['الحوالة', 'Transfer'], messageId: ['الرسالة', 'Message'],
  recordId: ['السجل', 'Record'], table: ['الجدول', 'Table'], key: ['المفتاح', 'Key'], date: ['التاريخ', 'Date'], day: ['اليوم', 'Day'], status: ['الحالة', 'Status'],
  type: ['النوع', 'Type'], kind: ['النوع', 'Kind'], role: ['الدور', 'Role'], active: ['مفعّل', 'Active'], stage: ['المرحلة', 'Stage']
};

const short = (value: string) => (value.length > 14 ? value.slice(0, 8) + '…' : value);

export default function ChangeLogPanel({lang, active}: Props) {
  const en = lang === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [range, setRange] = useState<Range>('7');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [role, setRole] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [query, setQuery] = useState('');
  const [actor, setActor] = useState<{id: string; label: string} | null>(null);
  const [rows, setRows] = useState<ChangeView[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [actors, setActors] = useState(0);
  const [schools, setSchools] = useState<{id: string; name: string}[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const serial = useRef(0);

  const params = useCallback((extra: Record<string, string> = {}) => {
    const today = riyadhToday();
    const q = new URLSearchParams();
    const start = range === 'today' ? today : range === '7' ? addDays(today, -6) : range === '30' ? addDays(today, -29) : range === 'custom' ? from : '';
    const end = range === 'custom' ? to : '';
    if (start) q.set('from', start);
    if (end) q.set('to', end);
    if (role) q.set('role', role);
    if (schoolId) q.set('schoolId', schoolId);
    if (actor) q.set('actor', actor.id);
    if (query.trim()) q.set('q', query.trim());
    for (const [key, value] of Object.entries(extra)) q.set(key, value);
    return q;
  }, [range, from, to, role, schoolId, actor, query]);

  const load = useCallback(async (more = false) => {
    const mine = ++serial.current;
    setLoading(true); setError('');
    try {
      const r = await fetch('/api/admin/change-log?' + params(more && next ? {cursor: next} : {}), {cache: 'no-store'});
      const v = (await r.json()) as Partial<Page> & {error?: string};
      if (!r.ok) throw new Error(v.error || 'Could not load the change log');
      if (mine !== serial.current) return;
      const page = v as Page;
      setRows((old) => (more ? [...old, ...page.rows] : page.rows));
      setNext(page.next); setTotal(page.total); setActors(page.actors); setSchools(page.schools || []); setLoaded(true);
    } catch (e) {
      if (mine === serial.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === serial.current) setLoading(false);
    }
  }, [params, next]);

  // The list reloads whenever a filter changes (and the first time the section is opened); typing waits a moment.
  const first = useRef(true);
  useEffect(() => {
    if (!active) return;
    const wait = first.current ? 0 : 350;
    first.current = false;
    const timer = setTimeout(() => { void load(false); }, wait);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, range, from, to, role, schoolId, actor, query]);

  async function exportCsv() {
    setExporting(true); setError('');
    try {
      const lines = [[t('الوقت (توقيت الرياض)', 'Time (Riyadh)'), t('الاسم', 'Name'), t('الدور', 'Role'), t('البريد', 'E-mail'), t('الجوال', 'Mobile'), t('المدرسة', 'School'), t('الإجراء', 'Action'), t('الرمز', 'Code'), t('المعرّفات', 'IDs'), t('العدد', 'Count'), t('الحالة', 'HTTP'), t('المصدر', 'Source')].map(csvQuote).join(',')];
      let cursor = '', pages = 0;
      do {
        const r = await fetch('/api/admin/change-log?' + params({limit: '500', ...(cursor ? {cursor} : {})}), {cache: 'no-store'});
        const v = (await r.json()) as Partial<Page> & {error?: string};
        if (!r.ok) throw new Error(v.error || 'Export failed');
        for (const row of (v as Page).rows) {
          lines.push([when(row.at), row.actorName, CHANGE_ROLE_LABEL[row.actorRole]?.[en ? 1 : 0] || row.actorRole, row.actorEmail, row.actorPhone, row.schoolName, changeLabel(row.action, lang), row.action,
            Object.entries(row.targets).map(([k, x]) => `${k}=${x}`).join(' '), row.count ? String(row.count) : '', String(row.status), CHANNEL[row.channel]?.[en ? 1 : 0] || row.channel].map(csvQuote).join(','));
        }
        cursor = (v as Page).next || '';
        pages++;
      } while (cursor && pages < 20);
      downloadText(`khotwa-change-log-${riyadhToday()}.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
      if (cursor) setError(t('تم تصدير أحدث 10 آلاف تغيير فقط. ضيّق الفترة لتصدير الباقي.', 'Only the latest 10,000 changes were exported. Narrow the period to export the rest.'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  function when(iso: string) {
    return new Date(iso).toLocaleString(en ? 'en-GB' : 'ar-SA-u-nu-latn', {timeZone: 'Asia/Riyadh', dateStyle: 'short', timeStyle: 'medium'});
  }
  const filtered = !!(role || schoolId || actor || query.trim() || range !== '7');

  return <div className="kx-grid">
    <Card tone="violet" icon={<History size={18}/>} title={t('سجل التغييرات', 'Change log')}
      description={t(`كل تغيير ناجح يُجريه أي مستخدم، باسمه ودوره وبريده ومدرسته. للقراءة فقط، ويُحفظ ${CHANGE_LOG_RETENTION_DAYS} يومًا. لا يُسجَّل أي عنوان شبكة أو موقع أو محتوى (رسائل أو كلمات مرور).`, `Every successful change any user makes, with their name, role, e-mail and school. Read-only, kept ${CHANGE_LOG_RETENTION_DAYS} days. No network address, position or content (messages, passwords) is recorded.`)}
      actions={<div className="kx-btn-row">
        <button type="button" className="kx-btn is-soft" data-tone="slate" disabled={loading} onClick={() => load(false)}><RefreshCw size={17}/>{t('تحديث', 'Refresh')}</button>
        <button type="button" className="kx-btn is-soft" data-tone="blue" disabled={exporting || !total} onClick={exportCsv}><Download size={17}/>{exporting ? t('جارٍ التصدير…', 'Exporting…') : t('تصدير CSV', 'Export CSV')}</button>
      </div>}>
      <div className="kx-form-grid">
        <label className="kx-field">{t('الفترة', 'Period')}<select className="kx-select" value={range} onChange={(e) => setRange(e.target.value as Range)}>
          <option value="today">{t('اليوم', 'Today')}</option><option value="7">{t('آخر 7 أيام', 'Last 7 days')}</option><option value="30">{t('آخر 30 يومًا', 'Last 30 days')}</option>
          <option value="all">{t('كل المدة المحفوظة', 'Everything kept')}</option><option value="custom">{t('من تاريخ إلى تاريخ', 'Between two dates')}</option></select></label>
        <label className="kx-field">{t('الدور', 'Role')}<select className="kx-select" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">{t('كل الأدوار', 'All roles')}</option>{Object.entries(CHANGE_ROLE_LABEL).map(([id, label]) => <option key={id} value={id}>{label[en ? 1 : 0]}</option>)}</select></label>
        <label className="kx-field">{t('المدرسة', 'School')}<select className="kx-select" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
          <option value="">{t('كل المدارس', 'All schools')}</option><option value="none">{t('بدون مدرسة (النظام / أولياء الأمور / المقاصف)', 'No school (system / parents / cafeterias)')}</option>{schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label className="kx-field">{t('بحث بالاسم أو البريد أو الإجراء أو المعرّف', 'Search name, e-mail, action or ID')}<input className="kx-input" maxLength={100} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('مثال: case-edit أو اسم مستخدم', 'e.g. case-edit or a user name')}/></label>
        {range === 'custom' && <>
          <label className="kx-field">{t('من', 'From')}<input className="kx-input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)}/></label>
          <label className="kx-field">{t('إلى', 'To')}<input className="kx-input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)}/></label>
        </>}
      </div>
      {actor && <div className="kx-btn-row"><button type="button" className="kx-btn is-soft" data-tone="violet" onClick={() => setActor(null)}><X size={17}/>{t('عرض ', 'Showing only ')}{actor.label}{t(' فقط — إلغاء', ' — clear')}</button></div>}
    </Card>

    {error && <Notice tone="red" icon={<TriangleAlert size={18}/>} role="alert">{error}</Notice>}

    <div className="kx-grid cols-2 keep-2">
      <Stat icon={<History size={22}/>} tone="violet" label={t('عدد التغييرات', 'Changes')} value={total.toLocaleString(en ? 'en-GB' : 'ar-SA-u-nu-latn')} hint={filtered ? t('حسب التصفية الحالية', 'With the current filters') : t('آخر 7 أيام', 'Last 7 days')}/>
      <Stat icon={<Users size={22}/>} tone="blue" label={t('عدد الأشخاص', 'People')} value={actors.toLocaleString(en ? 'en-GB' : 'ar-SA-u-nu-latn')}/>
    </div>

    <Card>
      {!loaded && loading && <Empty icon={<RefreshCw size={24}/>}>{t('جارٍ التحميل…', 'Loading…')}</Empty>}
      {loaded && rows.length === 0 && <Empty icon={<Search size={24}/>}>{filtered ? t('لا توجد تغييرات بهذه التصفية.', 'No changes match these filters.') : t('لا توجد تغييرات مسجّلة بعد. تظهر هنا بعد أول تغيير يجريه أي مستخدم.', 'Nothing has been logged yet. Changes appear here after the first change anyone makes.')}</Empty>}
      {rows.length > 0 && <div className="kx-table-wrap"><table className="kx-table admin-changelog" aria-busy={loading}>
        <thead><tr><th>{t('الوقت (الرياض)', 'Time (Riyadh)')}</th><th>{t('من قام بالتغيير', 'Who')}</th><th>{t('المدرسة', 'School')}</th><th>{t('ما الذي تغيّر', 'What')}</th><th>{t('المعرّفات', 'IDs')}</th></tr></thead>
        <tbody>{rows.map((row) => {
          const name = row.actorName || (row.actorRole === 'parent' ? row.actorPhone : row.actorEmail) || '—';
          return <tr key={row.id}>
            <td className="admin-changelog-time" dir="ltr">{when(row.at)}</td>
            <td><button type="button" className="admin-changelog-person" title={t('عرض تغييرات هذا الشخص فقط', 'Show only this person\'s changes')} onClick={() => setActor({id: row.actorId, label: name})}>{name}</button>
              <div><Badge tone={ROLE_TONE[row.actorRole] || 'slate'}>{CHANGE_ROLE_LABEL[row.actorRole]?.[en ? 1 : 0] || row.actorRole}</Badge></div>
              {row.actorEmail && <div dir="ltr" className="admin-changelog-sub">{row.actorEmail}</div>}
              {row.actorPhone && <div dir="ltr" className="admin-changelog-sub">{row.actorPhone}</div>}
              <div className="admin-changelog-sub">{CHANNEL[row.channel]?.[en ? 1 : 0] || row.channel}{row.appVersion ? ' ' + row.appVersion : ''}</div></td>
            <td>{row.schoolName || <span className="admin-changelog-sub">—</span>}</td>
            <td><strong>{changeLabel(row.action, lang)}</strong>{row.count > 0 && <span className="admin-changelog-sub"> · {row.count}</span>}<div dir="ltr" className="admin-changelog-sub"><code className="admin-code">{row.method} {row.action}</code></div></td>
            <td>{Object.keys(row.targets).length === 0 ? <span className="admin-changelog-sub">—</span> : <ul className="admin-changelog-ids">{Object.entries(row.targets).map(([key, value]) => <li key={key} title={value}><span>{TARGET_NAME[key]?.[en ? 1 : 0] || key}</span> <code dir="ltr">{short(value)}</code></li>)}</ul>}</td>
          </tr>;
        })}</tbody></table></div>}
      {next && <div className="kx-btn-row"><button type="button" className="kx-btn is-soft" data-tone="slate" disabled={loading} onClick={() => load(true)}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('عرض المزيد', 'Show more')}</button></div>}
    </Card>
  </div>;
}
