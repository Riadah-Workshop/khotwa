'use client';
import {useEffect, useState, type ReactNode} from 'react';
import {Check, Download, ShoppingBasket, Trash2, TriangleAlert, User, Users, UtensilsCrossed, X} from 'lucide-react';
import '../ui/kx.css';
import './student-cleanup.css';
import {Badge, Card, Empty, Notice, TypeToConfirm} from '../ui/kx';

// Deleting cafeteria (Fushati) data from the administrator console (docs/FUSHATI-DELETE.md): the cafeteria accounts of students, menu items,
// staff accounts, or a whole cafeteria. The screen only says what was picked; the server finds it again, counts what would go, and checks the typed
// confirmation. There is no undo here (the money records and receipt files cannot be brought back), so a backup link comes first.

type Cafe = {id: string; name: string; active: number; schoolId: string; schoolName: string; schoolCode: string; accounts: number; balanceMinor: number; transfers: number; purchases: number; menuItems: number; staff: number};
type Person = {id: string; name: string; role: string; active: number; phone: string; cafeterias: number; payments: number};
type Overview = {cafeterias: Cafe[]; users: Person[]; limits: {run: number; page: number}};
type Account = {id: string; name: string | null; grade: string | null; classroom: string | null; balanceMinor: number; active: boolean; transfers: number; purchases: number};
type Accounts = {total: number; tooMany: boolean; page: number; pageSize: number; rows: Account[]};
type MenuItem = {id: string; name: string; category: string; priceMinor: number; active: number};
type Target =
  | {kind: 'accounts'; cafeteriaId: string; ids?: string[]; all?: true; q?: string; exclude?: string[]}
  | {kind: 'cafeteria'; id: string}
  | {kind: 'menu'; cafeteriaId: string; ids: string[]}
  | {kind: 'user'; id: string};
type Preview = {
  kind: string; title: string; school: {name: string; code: string} | null; confirm: {type: 'school' | 'name'; expected: string};
  primary: number; later: number; balanceMinor: number; transfersMinor: number; files: number; purchasesWithItems: number;
  lines: {table: string; ar: string; en: string; count: number}[]; sample: string[];
};
type Kind = 'accounts' | 'menu' | 'staff' | 'cafeteria';
type Say = (ar: string, english: string) => string;

async function post<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const response = await fetch('/api/admin/fushati', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : fallback);
  return data as T;
}
const problem = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function FushatiCleanup({language}: {language: 'ar' | 'en'}) {
  const en = language === 'en';
  const t: Say = (ar, english) => (en ? english : ar);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [reloads, setReloads] = useState(0);
  const [kind, setKind] = useState<Kind>('accounts');
  const [chosenCafe, setChosenCafe] = useState('');
  const [review, setReview] = useState<{target: Target; nonce: number} | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await post<Overview>({op: 'overview'}, t('تعذر تحميل بيانات فسحتي.', 'Could not load the Fushati data.'));
        if (live) setOverview(data);
      } catch (e) { if (live) setError(problem(e)); }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloads]);

  const cafes = overview?.cafeterias ?? [];
  const cafe = cafes.find((c) => c.id === chosenCafe) ?? cafes[0];
  const money = (minor: number) => `${(minor / 100).toLocaleString(en ? 'en-GB' : 'ar-SA', {minimumFractionDigits: 2, maximumFractionDigits: 2})} ${t('ر.س', 'SAR')}`;
  const pick = (next: Kind) => { setKind(next); setReview(null); setMessage(''); setError(''); };
  const ask = (target: Target) => { setMessage(''); setError(''); setReview({target, nonce: Date.now()}); };
  const done = (text: string) => { setMessage(text); setReview(null); setReloads((n) => n + 1); };

  const kinds: {id: Kind; label: string; icon: ReactNode}[] = [
    {id: 'accounts', label: t('حسابات الطلاب في المقصف', 'Students\' accounts'), icon: <User size={16}/>},
    {id: 'menu', label: t('أصناف القائمة', 'Menu items'), icon: <UtensilsCrossed size={16}/>},
    {id: 'staff', label: t('موظفو المقاصف', 'Cafeteria staff'), icon: <Users size={16}/>},
    {id: 'cafeteria', label: t('مقصف كامل', 'A whole cafeteria'), icon: <ShoppingBasket size={16}/>},
  ];
  const needsCafe = kind !== 'staff';

  return <div className="cleanup">
    <Notice tone="red" icon={<TriangleAlert size={18}/>} title={t('حذف نهائي لا رجعة فيه', 'Permanent deletion, no undo')}>
      {t('بيانات فسحتي مالية: الأرصدة والحوالات والمشتريات وإيصالات البنك. على عكس حذف الطلاب لا توجد نسخة للتراجع. نزّل نسخة احتياطية قبل الحذف.', 'Fushati holds money records: balances, bank transfers, purchases and bank receipts. Unlike deleting students there is no undo. Download a backup before you delete.')}
      {' '}<a className="kx-btn is-small" href="/api/fushati/backup" download><Download size={15}/>{t('نسخة احتياطية', 'Backup')}</a>
    </Notice>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

    <Card tone="red" icon={<Trash2 size={18}/>} title={t('حذف بيانات فسحتي', 'Delete Fushati data')}
      description={t('احذف حسابات الطلاب في المقصف (فيصبح حذف الطالب ممكنًا)، أو أصناف القائمة، أو موظفًا، أو مقصفًا كاملًا بكل ما فيه.', 'Delete students\' cafeteria accounts (so the students can then be deleted), menu items, a staff account, or a whole cafeteria with everything in it.')}>
      <div className="kx-btn-row cleanup-presets" role="group" aria-label={t('ماذا تريد أن تحذف؟', 'What do you want to delete?')}>
        {kinds.map((k) => <button key={k.id} type="button" className={`kx-btn is-small${kind === k.id ? ' is-solid' : ''}`} data-tone={kind === k.id ? 'slate' : undefined} aria-pressed={kind === k.id} onClick={() => pick(k.id)}>{k.icon}{k.label}</button>)}
      </div>

      {needsCafe && <div className="kx-form-grid"><label className="kx-field">{t('المقصف', 'Cafeteria')}
        <select className="kx-select" value={cafe?.id ?? ''} onChange={(e) => { setChosenCafe(e.target.value); setReview(null); setMessage(''); }} disabled={!cafes.length}>
          {cafes.map((c) => <option key={c.id} value={c.id}>{c.schoolName} — {c.name}{c.active ? '' : ` (${t('موقوف', 'disabled')})`}</option>)}
        </select></label></div>}
      {!overview && !error && <p className="cleanup-meta">{t('جارٍ التحميل…', 'Loading…')}</p>}
      {overview && needsCafe && !cafe && <Empty icon={<ShoppingBasket size={18}/>}>{t('لا توجد مقاصف.', 'There are no cafeterias.')}</Empty>}

      {overview && kind === 'accounts' && cafe && <AccountsPicker key={`${cafe.id}-${reloads}`} cafe={cafe} limit={overview.limits.run} t={t} money={money} onReview={ask} disabled={Boolean(review)}/>}
      {overview && kind === 'menu' && cafe && <MenuPicker key={`${cafe.id}-${reloads}`} cafe={cafe} limit={overview.limits.run} t={t} money={money} onReview={ask} disabled={Boolean(review)}/>}
      {overview && kind === 'staff' && <StaffPicker people={overview.users} t={t} onReview={ask} disabled={Boolean(review)}/>}
      {overview && kind === 'cafeteria' && cafe && <div>
        <p className="cleanup-meta">{t(`في هذا المقصف: ${cafe.accounts} حساب طالب، أرصدتها ${money(cafe.balanceMinor)}، و${cafe.transfers} حوالة، و${cafe.purchases} عملية شراء، و${cafe.menuItems} صنف، و${cafe.staff} موظف معيّن.`,
          `This cafeteria has ${cafe.accounts} student accounts holding ${money(cafe.balanceMinor)}, ${cafe.transfers} bank transfers, ${cafe.purchases} purchases, ${cafe.menuItems} menu items and ${cafe.staff} assigned staff.`)}</p>
        <p className="cleanup-meta">{t('حسابات الموظفين نفسها لا تُحذف، فقط تعيينهم لهذا المقصف.', 'The staff accounts themselves stay; only their assignment to this cafeteria goes.')}</p>
        <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" data-tone="amber" disabled={Boolean(review)} onClick={() => ask({kind: 'cafeteria', id: cafe.id})}><TriangleAlert size={18}/>{t('معاينة حذف المقصف', 'Review deleting this cafeteria')}</button></div>
      </div>}

      {review && <ReviewPanel key={review.nonce} target={review.target} t={t} money={money} onDone={done} onCancel={() => setReview(null)}/>}
    </Card>
  </div>;
}

function AccountsPicker({cafe, limit, t, money, onReview, disabled}: {cafe: Cafe; limit: number; t: Say; money: (minor: number) => string; onReview: (target: Target) => void; disabled: boolean}) {
  const [text, setText] = useState('');
  const [applied, setApplied] = useState('');
  const [page, setPage] = useState(0);
  const [loaded, setLoaded] = useState<{key: string; data: Accounts} | null>(null);
  const [problemText, setProblemText] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const key = `${applied}|${page}`;
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await post<Accounts>({op: 'list', kind: 'accounts', cafeteriaId: cafe.id, q: applied, page}, t('تعذر تحميل الحسابات.', 'Could not load the accounts.'));
        if (live) setLoaded({key, data});
      } catch (e) { if (live) setProblemText(problem(e)); }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafe.id, key]);
  const list = loaded?.key === key ? loaded.data : null;
  const rows = list?.rows ?? [];
  const isOn = (id: string) => (allMatching ? !excluded.has(id) : picked.has(id));
  const selectedCount = allMatching ? Math.max(0, (loaded?.data.total ?? 0) - excluded.size) : picked.size;
  const flip = (id: string) => (set: Set<string>) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; };
  const togglePage = () => {
    const everyOn = rows.length > 0 && rows.every((row) => isOn(row.id));
    const apply = (set: Set<string>, wantIn: boolean) => { const next = new Set(set); for (const row of rows) { if (wantIn) next.add(row.id); else next.delete(row.id); } return next; };
    if (allMatching) setExcluded((set) => apply(set, everyOn)); else setPicked((set) => apply(set, !everyOn));
  };
  const clear = () => { setPicked(new Set()); setAllMatching(false); setExcluded(new Set()); };
  const search = () => { clear(); setPage(0); setApplied(text); };

  return <div>
    {problemText && <Notice tone="red" icon={<X size={18}/>} role="alert">{problemText}</Notice>}
    <form className="cleanup-filters" onSubmit={(e) => { e.preventDefault(); search(); }}>
      <div className="kx-form-grid"><label className="kx-field">{t('بحث باسم الطالب أو جواله', 'Search by student name or mobile')}<input className="kx-input" maxLength={100} value={text} onChange={(e) => setText(e.target.value)}/></label></div>
      <div className="kx-btn-row"><button type="submit" className="kx-btn is-solid" data-tone="slate" disabled={disabled}>{t('بحث', 'Search')}</button></div>
    </form>
    {!list ? <p className="cleanup-meta">{t('جارٍ التحميل…', 'Loading…')}</p> : list.total === 0 ? <Empty icon={<User size={18}/>}>{t('لا توجد حسابات مطابقة.', 'No accounts match.')}</Empty> : <>
      {list.tooMany && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t('البحث يطابق عددًا كبيرًا جدًا. ضيّقه قبل الحذف.', 'The search matches too many accounts. Narrow it before deleting.')}</Notice>}
      <div className="cleanup-bar">
        <Badge tone="slate">{t(`المطابق: ${list.total}`, `Matching: ${list.total}`)}</Badge>
        <Badge tone={selectedCount ? 'red' : 'slate'}>{t(`المحدد: ${selectedCount}`, `Selected: ${selectedCount}`)}</Badge>
        {!allMatching && list.total > rows.length && <button type="button" className="kx-btn is-small" disabled={disabled} onClick={() => { setAllMatching(true); setPicked(new Set()); setExcluded(new Set()); }}>{t(`تحديد كل المطابقين (${list.total})`, `Select all ${list.total} matching`)}</button>}
        {(allMatching || picked.size > 0) && <button type="button" className="kx-btn is-small" disabled={disabled} onClick={clear}>{t('إلغاء التحديد', 'Clear selection')}</button>}
      </div>
      <div className="kx-table-wrap"><table className="kx-table cleanup-table"><thead><tr>
        <th><input type="checkbox" aria-label={t('تحديد هذه الصفحة', 'Select this page')} checked={rows.length > 0 && rows.every((r) => isOn(r.id))} onChange={togglePage}/></th>
        <th>{t('الطالب', 'Student')}</th><th>{t('الصف والفصل', 'Grade and class')}</th><th>{t('الرصيد', 'Balance')}</th><th>{t('حوالات', 'Transfers')}</th><th>{t('مشتريات', 'Purchases')}</th>
      </tr></thead><tbody>{rows.map((row) => <tr key={row.id} className={isOn(row.id) ? 'is-picked' : ''}>
        <td><input type="checkbox" aria-label={t('تحديد ', 'Select ') + (row.name ?? '')} checked={isOn(row.id)} onChange={() => (allMatching ? setExcluded(flip(row.id)) : setPicked(flip(row.id)))}/></td>
        <td>{row.name ?? <Badge tone="amber">{t('الطالب غير موجود', 'Student not found')}</Badge>}{!row.active && <> <Badge tone="slate">{t('موقوف', 'Disabled')}</Badge></>}</td>
        <td>{row.name ? `${row.grade ?? ''} — ${row.classroom ?? ''}` : '—'}</td>
        <td>{row.balanceMinor > 0 ? <Badge tone="amber">{money(row.balanceMinor)}</Badge> : money(0)}</td>
        <td>{row.transfers}</td><td>{row.purchases}</td>
      </tr>)}</tbody></table></div>
      {(list.page > 0 || (list.page + 1) * list.pageSize < list.total) && <div className="kx-btn-row">
        <button type="button" className="kx-btn is-small" disabled={disabled || list.page === 0} onClick={() => setPage(list.page - 1)}>{t('السابق', 'Previous')}</button>
        <Badge tone="slate">{t('الصفحة', 'Page')} {list.page + 1}</Badge>
        <button type="button" className="kx-btn is-small" disabled={disabled || (list.page + 1) * list.pageSize >= list.total} onClick={() => setPage(list.page + 1)}>{t('التالي', 'Next')}</button>
      </div>}
      <p className="cleanup-meta">{t(`الحد في كل عملية ${limit} حساب. حذف الحساب لا يحذف الطالب نفسه؛ بعده يمكنك حذف الطالب من قسم "الطلاب".`, `One run deletes at most ${limit} accounts. Deleting an account does not delete the student; afterwards the student can be deleted from the "Students" section.`)}</p>
      <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" data-tone="amber" disabled={disabled || selectedCount === 0 || (!allMatching && picked.size > limit)}
        onClick={() => onReview(allMatching ? {kind: 'accounts', cafeteriaId: cafe.id, all: true, q: applied, exclude: [...excluded]} : {kind: 'accounts', cafeteriaId: cafe.id, ids: [...picked]})}><TriangleAlert size={18}/>{t('معاينة ما سيُحذف', 'Review what will be deleted')}</button></div>
    </>}
  </div>;
}

function MenuPicker({cafe, limit, t, money, onReview, disabled}: {cafe: Cafe; limit: number; t: Say; money: (minor: number) => string; onReview: (target: Target) => void; disabled: boolean}) {
  const [items, setItems] = useState<MenuItem[] | null>(null);
  const [problemText, setProblemText] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await post<{rows: MenuItem[]}>({op: 'list', kind: 'menu', cafeteriaId: cafe.id}, t('تعذر تحميل القائمة.', 'Could not load the menu.'));
        if (live) setItems(data.rows);
      } catch (e) { if (live) setProblemText(problem(e)); }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafe.id]);
  const flip = (id: string) => setPicked((set) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  return <div>
    {problemText && <Notice tone="red" icon={<X size={18}/>} role="alert">{problemText}</Notice>}
    {!items ? <p className="cleanup-meta">{t('جارٍ التحميل…', 'Loading…')}</p> : items.length === 0 ? <Empty icon={<UtensilsCrossed size={18}/>}>{t('لا توجد أصناف.', 'There are no menu items.')}</Empty> : <>
      <div className="cleanup-bar">
        <Badge tone={picked.size ? 'red' : 'slate'}>{t(`المحدد: ${picked.size}`, `Selected: ${picked.size}`)}</Badge>
        <button type="button" className="kx-btn is-small" disabled={disabled} onClick={() => setPicked(picked.size === items.length ? new Set() : new Set(items.map((item) => item.id)))}>{picked.size === items.length ? t('إلغاء التحديد', 'Clear selection') : t('تحديد الكل', 'Select all')}</button>
      </div>
      <div className="kx-table-wrap"><table className="kx-table cleanup-table"><thead><tr><th/><th>{t('الصنف', 'Item')}</th><th>{t('التصنيف', 'Category')}</th><th>{t('السعر', 'Price')}</th></tr></thead>
        <tbody>{items.map((item) => <tr key={item.id} className={picked.has(item.id) ? 'is-picked' : ''}>
          <td><input type="checkbox" aria-label={t('تحديد ', 'Select ') + item.name} checked={picked.has(item.id)} onChange={() => flip(item.id)}/></td>
          <td>{item.name}{!item.active && <> <Badge tone="slate">{t('موقوف', 'Disabled')}</Badge></>}</td><td>{item.category}</td><td>{money(item.priceMinor)}</td>
        </tr>)}</tbody></table></div>
      <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" data-tone="amber" disabled={disabled || picked.size === 0 || picked.size > limit} onClick={() => onReview({kind: 'menu', cafeteriaId: cafe.id, ids: [...picked]})}><TriangleAlert size={18}/>{t('معاينة ما سيُحذف', 'Review what will be deleted')}</button></div>
    </>}
  </div>;
}

function StaffPicker({people, t, onReview, disabled}: {people: Person[]; t: Say; onReview: (target: Target) => void; disabled: boolean}) {
  const [chosen, setChosen] = useState('');
  if (!people.length) return <Empty icon={<Users size={18}/>}>{t('لا يوجد موظفون.', 'There is no staff.')}</Empty>;
  return <div>
    <div className="kx-table-wrap"><table className="kx-table cleanup-table"><thead><tr><th/><th>{t('الاسم', 'Name')}</th><th>{t('الدور', 'Role')}</th><th>{t('المقاصف', 'Cafeterias')}</th><th>{t('مدفوعات الاشتراك', 'Subscription payments')}</th></tr></thead>
      <tbody>{people.map((p) => <tr key={p.id} className={chosen === p.id ? 'is-picked' : ''}>
        <td><input type="radio" name="fushati-staff" aria-label={t('تحديد ', 'Select ') + p.name} checked={chosen === p.id} onChange={() => setChosen(p.id)}/></td>
        <td>{p.name}{!p.active && <> <Badge tone="slate">{t('موقوف', 'Disabled')}</Badge></>}</td>
        <td>{p.role === 'fushati_admin' ? t('مدير مقصف', 'Cafeteria administrator') : t('موظف', 'Agent')}</td><td>{p.cafeterias}</td><td>{p.payments}</td>
      </tr>)}</tbody></table></div>
    <p className="cleanup-meta">{t('يُحذف الحساب مع سجل دخوله وزياراته ودعواته ومدفوعات اشتراكه. ما أنشأه من أصناف وما سجّله من مشتريات يبقى.', 'The account goes with its sign-in history, visits, invitations and subscription payments. The menu items it created and the purchases it recorded stay.')}</p>
    <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" data-tone="amber" disabled={disabled || !chosen} onClick={() => onReview({kind: 'user', id: chosen})}><TriangleAlert size={18}/>{t('معاينة الحذف', 'Review the deletion')}</button></div>
  </div>;
}

function ReviewPanel({target, t, money, onDone, onCancel}: {target: Target; t: Say; money: (minor: number) => string; onDone: (message: string) => void; onCancel: () => void}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const data = await post<Preview>({op: 'preview', target}, t('تعذرت المعاينة.', 'The review failed.'));
        if (live) setPreview(data);
      } catch (e) { if (live) setError(problem(e)); }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function remove() {
    if (!preview) return;
    setBusy(true); setError('');
    try {
      const result = await post<{deleted: number; later: number; filesFailed: number}>({op: 'delete', target, expect: {primary: preview.primary, balanceMinor: preview.balanceMinor}, confirmCode: preview.confirm.expected}, t('تعذر الحذف.', 'The deletion failed.'));
      onDone(t(`تم الحذف: ${result.deleted}.`, `Deleted: ${result.deleted}.`)
        + (result.later > 0 ? ' ' + t(`بقي ${result.later} في الاختيار؛ كرّر الحذف لإكمالهم.`, `Still selected: ${result.later}. Run the deletion again to remove them.`) : '')
        + (result.filesFailed > 0 ? ' ' + t(`تعذر حذف ${result.filesFailed} ملف إيصال من التخزين؛ حُذفت سجلاتها.`, `${result.filesFailed} receipt file(s) could not be deleted from storage; their records are gone.`) : ''));
    } catch (e) { setError(problem(e)); setBusy(false); }
  }

  return <div className="cleanup-preview" role="region" aria-label={t('معاينة الحذف', 'Deletion preview')}>
    <h3 className="cleanup-h">{t('راجع ثم أكّد', 'Review, then confirm')}</h3>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {!preview && !error && <p className="cleanup-meta">{t('جارٍ المعاينة…', 'Reviewing…')}</p>}
    {preview && <>
      <Notice tone="red" icon={<Trash2 size={18}/>} title={t(`سيُحذف نهائيًا: ${preview.primary}`, `To be deleted for good: ${preview.primary}`)}>
        {preview.school ? `${preview.school.name} — ` : ''}{preview.kind === 'accounts' ? preview.sample.join('، ') + (preview.primary > preview.sample.length ? ' ...' : '') : preview.title}
      </Notice>
      <ul className="cleanup-list">{preview.lines.map((line) => <li key={line.table}>{t(line.ar, line.en)}: <b>{line.count}</b></li>)}</ul>
      {(preview.balanceMinor > 0 || preview.transfersMinor > 0) && <Notice tone="amber" icon={<TriangleAlert size={18}/>} title={t('أموال في هذه الحسابات', 'Money in these accounts')}>
        {t(`الأرصدة التي ستُمحى: ${money(preview.balanceMinor)}. ما دفعه أولياء الأمور بحوالات معتمدة: ${money(preview.transfersMinor)}.`, `Balances that will be erased: ${money(preview.balanceMinor)}. Paid in by parents through approved transfers: ${money(preview.transfersMinor)}.`)}
      </Notice>}
      {preview.files > 0 && <p className="cleanup-meta">{t(`${preview.files} ملف إيصال بنكي سيُحذف من التخزين الخاص.`, `Bank receipt files that will be deleted from private storage: ${preview.files}.`)}</p>}
      {preview.purchasesWithItems > 0 && <p className="cleanup-meta">{t(`${preview.purchasesWithItems} عملية شراء سابقة تحمل هذه الأصناف تبقى كما هي بأسمائها.`, `Past purchases that include these items stay as they are, with the names they were sold under: ${preview.purchasesWithItems}.`)}</p>}
      {preview.later > 0 && <Notice tone="amber" icon={<TriangleAlert size={18}/>}>{t(`الحد في كل عملية 500 حساب. سيبقى ${preview.later} في الاختيار؛ كرّر الحذف بعد انتهاء هذه العملية.`, `One run deletes at most 500 accounts. Still selected after this run: ${preview.later}. Run the deletion again afterwards.`)}</Notice>}
      {preview.primary > 0 && <div className="kx-btn-row">
        <TypeToConfirm small={false} label={t('احذف نهائيًا', 'Delete for good')} icon={<Trash2 size={18}/>} disabled={busy} expected={preview.confirm.expected}
          message={preview.confirm.type === 'school' ? t('للتأكيد اكتب رمز المدرسة حرفيًا:', "To confirm, type the school's code exactly:") : t('للتأكيد اكتب اسم الحساب حرفيًا:', "To confirm, type the account's name exactly:")}
          confirmLabel={t('احذف الآن', 'Delete now')} cancelLabel={t('إلغاء', 'Cancel')} onConfirm={() => void remove()}/>
        <button type="button" className="kx-btn" disabled={busy} onClick={onCancel}>{t('إلغاء المعاينة', 'Close the review')}</button>
      </div>}
    </>}
  </div>;
}
