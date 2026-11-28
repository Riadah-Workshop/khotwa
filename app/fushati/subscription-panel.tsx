'use client';
// The cafeteria administrator's subscription.
//   - SubscriptionNotice: one reminder row at the top of the administrator's page, only when there is something to say
//     (no subscription, ending soon, grace period, ended). It is not a popup and never blocks anything.
//   - SubscriptionPanel (the "Subscription" tab): for the cafeteria administrator his plan, the price, where to pay and what
//     he sent; for the system administrator the prices, the grace period and bank account, the payments waiting for approval,
//     and every administrator with free days, extension, an exact end date and exemption.
// The school manager, the Student Affairs agent, cafeteria agents and parents never see any of this.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Bell, CalendarClock, Check, CreditCard, Gift, Paperclip, Send, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {MAX_FREE_DAYS, MAX_QUANTITY} from '../../lib/fushati/subscription';
import type {Plan, SubscriptionStatus} from '../../lib/fushati/subscription';
import {prepareReceipt, RECEIPT_TYPES, sizeLabel} from '../parent/receipt-image';
import {TransferActions} from './admin-editors';
import {daysText, formatDay, lengthText, money, paymentStatusLabel, planLabel, stateLabel, statusLine} from './subscription-ui';
import type {Language} from './subscription-ui';
import './subscription.css';

type Settings = {enabled: boolean; monthlyMinor: number; yearlyMinor: number; graceDays: number; reminderDays: number; bankName: string; iban: string; beneficiary: string};
type Payment = {id: string; userId: string; adminName: string; plan: Plan; quantity: number; priceMinor: number; amountMinor: number; bankReference: string; status: string; reviewNote: string; reviewedAt: string | null; periodStart: string; periodEnd: string; createdAt: string};
type AdminRow = {userId: string; name: string; email: string; active: boolean; paidUntil: string; exempt: boolean; note: string; status: SubscriptionStatus};
type OwnView = {role: 'fushati_admin'; enabled: false} | {role: 'fushati_admin'; enabled: true; today: string; settings: Settings; status: SubscriptionStatus; payments: Payment[]; payBlocked: '' | 'exempt' | 'pending' | 'not_ready'};
type SystemView = {role: 'main_admin'; enabled: boolean; today: string; settings: Settings; admins: AdminRow[]; payments: Payment[]};
type View = OwnView | SystemView;

const ENDPOINT = '/api/fushati/subscription';
const TONES: Record<SubscriptionStatus['tone'], Tone> = {green: 'green', blue: 'blue', amber: 'amber', red: 'red', slate: 'slate'};

async function request(init?: RequestInit): Promise<unknown> {
  const response = await fetch(ENDPOINT, {cache: 'no-store', ...init});
  const text = await response.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok) throw new Error((body as {error?: string} | null)?.error || `HTTP ${response.status}`);
  return body;
}

const messageOf = (error: unknown, language: Language) => (error instanceof Error && error.message ? error.message : language === 'en' ? 'Something went wrong' : 'حدث خطأ');
const when = (iso: string | null, language: Language) => (iso ? new Date(iso).toLocaleDateString(language === 'en' ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn', {timeZone: 'Asia/Riyadh', day: 'numeric', month: 'short', year: 'numeric'}) : '');

/**
 * The reminder row. For a cafeteria administrator it shows the warning for his own subscription; for the system administrator,
 * how many payments are waiting for approval. It reports whether billing is on so the tab can appear only then.
 */
export function SubscriptionNotice({language, onOpen, onState, version = 0, hidden = false}: {language: Language; onOpen: () => void; onState?: (enabled: boolean) => void; version?: number; hidden?: boolean}) {
  const [shown, setShown] = useState<{kind: 'own'; status: SubscriptionStatus} | {kind: 'system'; pending: number} | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const body = (await request()) as View;
        if (!alive) return;
        onState?.(body.enabled);
        if (body.role === 'fushati_admin') setShown(body.enabled ? {kind: 'own', status: body.status} : null);
        else setShown(body.enabled ? {kind: 'system', pending: body.payments.filter((payment) => payment.status === 'pending').length} : null);
      } catch {
        // offline or not allowed to see subscriptions: no reminder
      }
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [version, onState]);
  const en = language === 'en';
  if (hidden || !shown) return null;
  if (shown.kind === 'system') {
    if (!shown.pending) return null;
    return (
      <div className="fsub-notice" data-tone="amber" role="status" data-tour="cfa-subscription-notice">
        <Bell size={18} aria-hidden="true" />
        <p><strong>{en ? `Subscription payments waiting for your approval: ${shown.pending}` : `حوالات اشتراك بانتظار اعتمادك: ${shown.pending}`}</strong></p>
        <button type="button" className="fsub-notice-open" onClick={onOpen}>{en ? 'Review' : 'مراجعة'}</button>
      </div>
    );
  }
  if (!shown.status.notice) return null;
  const line = statusLine(shown.status, language);
  return (
    <div className="fsub-notice" data-tone={TONES[shown.status.tone]} role="status" data-tour="cfa-subscription-notice">
      <Bell size={18} aria-hidden="true" />
      <p>
        <strong>{line.title}</strong> {line.detail}
      </p>
      <button type="button" className="fsub-notice-open" onClick={onOpen}>{shown.status.state === 'none' ? (en ? 'Subscribe' : 'اشترك') : en ? 'Renew' : 'تجديد'}</button>
    </div>
  );
}

export default function SubscriptionPanel({language, onChanged}: {language: Language; onChanged?: () => void}) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const body = (await request()) as View;
        if (alive) {
          setView(body);
          setError('');
        }
      } catch (problem) {
        if (alive) setError(messageOf(problem, language));
      }
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [version, language]);

  async function send(init: RequestInit, message: string): Promise<boolean> {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await request(init);
      setDone(message);
      setVersion((old) => old + 1);
      onChanged?.();
      return true;
    } catch (problem) {
      setError(messageOf(problem, language));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const post = (op: string, data: unknown, message: string) => send({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op, data})}, message);

  return (
    <div className="fsub" data-tour="cfa-subscription">
      {error && <p role="alert" className="fs-error">{error}</p>}
      {done && <p role="status" className="fs-notice">{done}</p>}
      {!view && !error && <p className="fs-muted">{t('جارٍ التحميل…', 'Loading…')}</p>}
      {view?.role === 'fushati_admin' && <OwnSide view={view} language={language} busy={busy} send={send} />}
      {view?.role === 'main_admin' && <SystemSide view={view} language={language} busy={busy} post={post} />}
    </div>
  );
}

// ---- The cafeteria administrator ------------------------------------------------------------------------------------------------

function OwnSide({view, language, busy, send}: {view: OwnView; language: Language; busy: boolean; send: (init: RequestInit, message: string) => Promise<boolean>}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  if (!view.enabled) return <Empty icon={<CreditCard size={22} />}>{t('الاشتراكات غير مفعّلة حالياً.', 'Subscriptions are not enabled at the moment.')}</Empty>;
  const line = statusLine(view.status, language);
  const {settings} = view;
  return (
    <>
      <Notice tone={TONES[view.status.tone]} icon={<CalendarClock size={20} aria-hidden="true" />} title={line.title} role="status">{line.detail}</Notice>
      <Card icon={<CreditCard size={20} />} tone="teal" title={t('الباقات والدفع', 'Plans and payment')} description={t('حوّل المبلغ إلى الحساب أدناه، ثم أرفق صورة الحوالة وأدخل رقم المرجع. يعتمدها مدير النظام بعد التحقق من البنك.', 'Transfer the amount to the account below, then attach the transfer screenshot and enter the reference. The system administrator approves it after checking the bank.')}>
        <dl className="fsub-prices">
          {settings.monthlyMinor > 0 && <div><dt>{planLabel('monthly', language)}</dt><dd><bdi dir="ltr">{money(settings.monthlyMinor)}</bdi> {t('ريال / شهر', 'SAR / month')}</dd></div>}
          {settings.yearlyMinor > 0 && <div><dt>{planLabel('yearly', language)}</dt><dd><bdi dir="ltr">{money(settings.yearlyMinor)}</bdi> {t('ريال / سنة', 'SAR / year')}</dd></div>}
          <div><dt>{t('فترة السماح بعد الانتهاء', 'Grace period after the end')}</dt><dd>{daysText(settings.graceDays, language)}</dd></div>
        </dl>
        <dl className="fsub-bank">
          <div><dt>{t('البنك', 'Bank')}</dt><dd>{settings.bankName}</dd></div>
          <div><dt>{t('المستفيد', 'Beneficiary')}</dt><dd>{settings.beneficiary}</dd></div>
          <div><dt>IBAN</dt><dd dir="ltr">{settings.iban}</dd></div>
        </dl>
        {view.payBlocked === 'exempt' && <p className="fs-muted">{t('حسابك معفى، فلا حاجة للدفع.', 'Your account is exempt, so there is nothing to pay.')}</p>}
        {view.payBlocked === 'pending' && <p className="fs-muted">{t('لديك حوالة قيد المراجعة. أرسل حوالة جديدة بعد أن يعتمدها مدير النظام أو يرفضها.', 'You have a payment under review. Send another one once the system administrator approves or rejects it.')}</p>}
        {view.payBlocked === 'not_ready' && <p className="fs-muted">{t('لم يُجهّز مدير النظام الأسعار أو الحساب البنكي بعد.', 'The system administrator has not finished setting the prices or the bank account yet.')}</p>}
        {view.payBlocked === '' && <PayForm settings={settings} language={language} busy={busy} send={send} />}
      </Card>
      <Card icon={<Send size={20} />} tone="slate" title={t('حوالاتي', 'My payments')}>
        <PaymentsTable payments={view.payments} language={language} showAdmin={false} />
      </Card>
    </>
  );
}

function PayForm({settings, language, busy, send}: {settings: Settings; language: Language; busy: boolean; send: (init: RequestInit, message: string) => Promise<boolean>}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const first: Plan = settings.monthlyMinor > 0 ? 'monthly' : 'yearly';
  const priceOf = (plan: Plan) => (plan === 'yearly' ? settings.yearlyMinor : settings.monthlyMinor);
  const [plan, setPlan] = useState<Plan>(first);
  const [quantity, setQuantity] = useState(1);
  const [amount, setAmount] = useState(() => (priceOf(first) / 100).toFixed(2));
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);
  const total = priceOf(plan) * quantity;
  const retotal = (nextPlan: Plan, nextQuantity: number) => {
    setPlan(nextPlan);
    setQuantity(nextQuantity);
    setAmount((priceOf(nextPlan) * nextQuantity / 100).toFixed(2));
  };

  async function pick(chosen: File | undefined) {
    setProblem('');
    if (!chosen) return;
    setWorking(true);
    const prepared = await prepareReceipt(chosen);
    setWorking(false);
    if (!prepared.ok) {
      setFile(null);
      setProblem(prepared.reason === 'type' ? t('الصيغ المدعومة: صورة (PNG / JPG / WebP) أو PDF', 'Supported: an image (PNG / JPG / WebP) or a PDF') : t('الملف كبير جداً (الحد 4 ميغابايت)', 'The file is too large (limit 4 MB)'));
      return;
    }
    setFile(prepared.file);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      setProblem(t('أرفق صورة الحوالة أو ملف PDF', 'Attach the transfer screenshot or a PDF'));
      return;
    }
    const form = new FormData();
    form.set('plan', plan);
    form.set('quantity', String(quantity));
    form.set('amount', amount.trim());
    form.set('reference', reference.trim());
    form.set('file', file, file.name);
    const ok = await send({method: 'POST', body: form}, t('أُرسلت الحوالة وهي الآن قيد المراجعة.', 'Your payment was sent and is under review.'));
    if (ok) {
      setReference('');
      setFile(null);
    }
  }
  return (
    <form className="fs-fields fsub-form" onSubmit={submit}>
      <label>{t('الباقة', 'Plan')}
        <select className="kx-input" value={plan} onChange={(event) => retotal(event.target.value as Plan, 1)}>
          {settings.monthlyMinor > 0 && <option value="monthly">{planLabel('monthly', language)}</option>}
          {settings.yearlyMinor > 0 && <option value="yearly">{planLabel('yearly', language)}</option>}
        </select>
      </label>
      <label>{plan === 'yearly' ? t('عدد السنوات', 'Number of years') : t('عدد الأشهر', 'Number of months')}
        <select className="kx-input" value={quantity} onChange={(event) => retotal(plan, Number(event.target.value))}>
          {Array.from({length: MAX_QUANTITY[plan]}, (_, index) => index + 1).map((n) => <option key={n} value={n}>{lengthText(plan, n, language)}</option>)}
        </select>
      </label>
      <label>{t('المبلغ المحوَّل (ريال)', 'Amount transferred (SAR)')}
        <input className="kx-input" dir="ltr" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} />
        <small className="fs-muted">{t('المطلوب', 'Due')}: <bdi dir="ltr">{money(total)}</bdi></small>
      </label>
      <label>{t('رقم مرجع الحوالة', 'Bank reference')}
        <input className="kx-input" dir="ltr" required minLength={5} maxLength={80} value={reference} onChange={(event) => setReference(event.target.value)} />
      </label>
      <label className="fsub-file">{t('صورة الحوالة', 'Transfer screenshot')}
        <input className="kx-input" type="file" accept={RECEIPT_TYPES.join(',')} onChange={(event) => void pick(event.target.files?.[0])} />
        {file && <small className="fs-muted"><Paperclip size={14} aria-hidden="true" /> <bdi dir="ltr">{file.name}</bdi> · {sizeLabel(file.size)}</small>}
      </label>
      {problem && <p role="alert" className="fs-error fsub-wide">{problem}</p>}
      <button className="kx-btn is-solid" data-tone="teal" disabled={busy || working}><Send size={17} aria-hidden="true" /> {t('إرسال الحوالة', 'Send the payment')}</button>
    </form>
  );
}

function PaymentsTable({payments, language, showAdmin, onReview, busy}: {payments: Payment[]; language: Language; showAdmin: boolean; onReview?: (id: string, decision: 'approve' | 'reject', note: string) => void; busy?: boolean}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  if (!payments.length) return <Empty icon={<CreditCard size={22} />}>{t('لا توجد حوالات بعد.', 'No payments yet.')}</Empty>;
  const tone = (status: string): Tone => (status === 'approved' ? 'green' : status === 'rejected' ? 'red' : 'amber');
  return (
    <div className="fs-table">
      <table>
        <thead>
          <tr>
            {showAdmin && <th>{t('مدير المقصف', 'Administrator')}</th>}
            <th>{t('الباقة', 'Plan')}</th>
            <th>{t('المبلغ (ريال)', 'Amount (SAR)')}</th>
            <th>{t('المرجع', 'Reference')}</th>
            <th>{t('التاريخ', 'Sent')}</th>
            <th>{t('الحالة', 'Status')}</th>
            <th>{t('الفترة', 'Period')}</th>
            <th>{t('الإيصال', 'Receipt')}</th>
            {onReview && <th>{t('إجراءات', 'Actions')}</th>}
          </tr>
        </thead>
        <tbody>
          {payments.map((payment) => (
            <tr key={payment.id}>
              {showAdmin && <td>{payment.adminName}</td>}
              <td>{planLabel(payment.plan, language)} · {lengthText(payment.plan, payment.quantity, language)}</td>
              <td><bdi dir="ltr">{money(payment.amountMinor)}</bdi>{payment.amountMinor !== payment.priceMinor && <small className="fsub-due"> {t('المطلوب', 'due')} <bdi dir="ltr">{money(payment.priceMinor)}</bdi></small>}</td>
              <td dir="ltr">{payment.bankReference}</td>
              <td>{when(payment.createdAt, language)}</td>
              <td>
                <Badge tone={tone(payment.status)}>{paymentStatusLabel(payment.status, language)}</Badge>
                {payment.status === 'rejected' && payment.reviewNote && <small className="fsub-note">{payment.reviewNote}</small>}
              </td>
              <td>{payment.status === 'approved' ? <span className="fsub-period" dir="ltr">{payment.periodStart} → {payment.periodEnd}</span> : '—'}</td>
              <td><a href={`${ENDPOINT}?receipt=${encodeURIComponent(payment.id)}`} target="_blank" rel="noopener noreferrer">{t('عرض', 'Open')}</a></td>
              {onReview && <td>{payment.status === 'pending' ? <TransferActions language={language} busy={!!busy} onApprove={() => onReview(payment.id, 'approve', '')} onReject={(note) => onReview(payment.id, 'reject', note)} /> : '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---- The system administrator ---------------------------------------------------------------------------------------------------

function SystemSide({view, language, busy, post}: {view: SystemView; language: Language; busy: boolean; post: (op: string, data: unknown, message: string) => Promise<boolean>}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [managing, setManaging] = useState('');
  const pending = view.payments.filter((payment) => payment.status === 'pending').length;
  const selected = view.admins.find((admin) => admin.userId === managing);
  return (
    <>
      <Notice tone={view.enabled ? 'green' : 'slate'} icon={<CreditCard size={20} aria-hidden="true" />} title={view.enabled ? t('الاشتراكات مفعّلة', 'Subscriptions are on') : t('الاشتراكات غير مفعّلة', 'Subscriptions are off')} role="status">
        {view.enabled
          ? t('يرى كل مدير مقصف حالة اشتراكه وتنبيهاً عند اقتراب الانتهاء. لا شيء يُوقَف أبداً؛ التنبيه فقط.', 'Each cafeteria administrator sees his plan and a reminder as the end gets close. Nothing is ever stopped; it is a warning only.')
          : t('لا يرى أحد شيئاً ولا يُطلب من أحد دفع. فعّلها بعد ضبط الأسعار والحساب البنكي.', 'Nobody sees anything and nobody is asked to pay. Turn it on after setting the prices and the bank account.')}
      </Notice>
      <Card icon={<CreditCard size={20} />} tone="teal" title={t('الأسعار والإعدادات', 'Prices and settings')} description={t('الاشتراك على مدير المقصف فقط. مدير المدرسة وموظف شؤون الطلاب وموظفو المقصف وأولياء الأمور مجاناً.', 'Only the cafeteria administrator pays. The school manager, Student Affairs agent, cafeteria agents and parents are free.')}>
        <SettingsForm key={JSON.stringify(view.settings)} settings={view.settings} language={language} busy={busy} post={post} />
      </Card>
      <Card icon={<Send size={20} />} tone="amber" title={`${t('الحوالات', 'Payments')}${pending ? ` (${pending})` : ''}`} description={t('الحوالات قيد المراجعة أولاً. اعتمدها بعد التحقق من وصولها إلى الحساب البنكي.', 'Payments under review come first. Approve one after checking that it reached the bank account.')}>
        <PaymentsTable payments={view.payments} language={language} showAdmin busy={busy} onReview={(id, decision, note) => void post('review-payment', decision === 'reject' && note ? {id, decision, note} : {id, decision}, decision === 'approve' ? t('اعتُمدت الحوالة وتمدّد الاشتراك.', 'The payment was approved and the subscription extended.') : t('رُفضت الحوالة.', 'The payment was rejected.'))} />
      </Card>
      <Card icon={<CalendarClock size={20} />} tone="blue" title={t('مديرو المقاصف', 'Cafeteria administrators')} description={t('حالة اشتراك كل مدير مقصف، مع إعطاء فترة مجانية أو التمديد أو تحديد تاريخ الانتهاء أو الإعفاء.', 'Each administrator’s subscription, with free days, extension, an exact end date or exemption.')}>
        {view.admins.length === 0 ? <Empty icon={<CreditCard size={22} />}>{t('لا يوجد مديرو مقاصف بعد.', 'There are no cafeteria administrators yet.')}</Empty> : (
          <div className="fs-table">
            <table>
              <thead><tr><th>{t('مدير المقصف', 'Administrator')}</th><th>{t('الحالة', 'Status')}</th><th>{t('ينتهي في', 'Ends on')}</th><th>{t('إجراءات', 'Actions')}</th></tr></thead>
              <tbody>
                {view.admins.map((admin) => (
                  <tr key={admin.userId}>
                    <td>{admin.name}<small className="fsub-note" dir="ltr">{admin.email}</small>{!admin.active && <small className="fsub-note">{t('الحساب موقوف', 'Account disabled')}</small>}</td>
                    <td><Badge tone={TONES[admin.status.tone]}>{view.enabled || admin.exempt ? stateLabel(admin.status.state, language) : stateLabel('off', language)}</Badge>{admin.note && <small className="fsub-note">{admin.note}</small>}</td>
                    <td>{admin.paidUntil ? <bdi dir="ltr">{admin.paidUntil}</bdi> : '—'}</td>
                    <td><button type="button" className="kx-btn is-small is-soft" data-tone="blue" aria-expanded={managing === admin.userId} onClick={() => setManaging(managing === admin.userId ? '' : admin.userId)}><Gift size={15} aria-hidden="true" /> {t('إدارة', 'Manage')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selected && <ManageAdmin key={selected.userId} admin={selected} today={view.today} language={language} busy={busy} post={post} onClose={() => setManaging('')} />}
      </Card>
    </>
  );
}

function SettingsForm({settings, language, busy, post}: {settings: Settings; language: Language; busy: boolean; post: (op: string, data: unknown, message: string) => Promise<boolean>}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const price = (minor: number) => (minor > 0 ? (minor / 100).toFixed(2) : '');
  const [enabled, setEnabled] = useState(settings.enabled);
  const [monthly, setMonthly] = useState(price(settings.monthlyMinor));
  const [yearly, setYearly] = useState(price(settings.yearlyMinor));
  const [grace, setGrace] = useState(String(settings.graceDays));
  const [reminder, setReminder] = useState(String(settings.reminderDays));
  const [bankName, setBankName] = useState(settings.bankName);
  const [iban, setIban] = useState(settings.iban);
  const [beneficiary, setBeneficiary] = useState(settings.beneficiary);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void post('save-settings', {enabled, monthlyPrice: monthly.trim() || '0', yearlyPrice: yearly.trim() || '0', graceDays: Number(grace), reminderDays: Number(reminder), bankName: bankName.trim(), iban: iban.replace(/\s+/g, '').toUpperCase(), beneficiary: beneficiary.trim()}, t('حُفظت إعدادات الاشتراك.', 'Subscription settings saved.'));
  };
  return (
    <form onSubmit={submit}>
      <label className="fs-switch"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> <span>{t('تفعيل الاشتراكات لمديري المقاصف', 'Turn subscriptions on for cafeteria administrators')}</span></label>
      <p className="fs-muted">{t('عند التفعيل يرى كل مدير مقصف بلا اشتراك تنبيهاً. أعطِ فترة مجانية أو أعفِ من تريد قبل التفعيل.', 'When on, every administrator without a subscription sees a reminder. Give free days or exempt anyone you like before turning it on.')}</p>
      <div className="fs-fields">
        <label>{t('السعر الشهري (ريال، اتركه فارغاً لإيقاف الباقة)', 'Monthly price (SAR, empty = not offered)')}<input className="kx-input" dir="ltr" inputMode="decimal" value={monthly} onChange={(event) => setMonthly(event.target.value)} /></label>
        <label>{t('السعر السنوي (ريال، اتركه فارغاً لإيقاف الباقة)', 'Yearly price (SAR, empty = not offered)')}<input className="kx-input" dir="ltr" inputMode="decimal" value={yearly} onChange={(event) => setYearly(event.target.value)} /></label>
        <label>{t('فترة السماح بعد الانتهاء (أيام)', 'Grace period after the end (days)')}<input className="kx-input" dir="ltr" type="number" min={0} max={365} step={1} required value={grace} onChange={(event) => setGrace(event.target.value)} /></label>
        <label>{t('التذكير قبل الانتهاء بـ (أيام)', 'Remind before the end (days)')}<input className="kx-input" dir="ltr" type="number" min={0} max={365} step={1} required value={reminder} onChange={(event) => setReminder(event.target.value)} /></label>
      </div>
      <div className="fs-fields">
        <label>{t('اسم البنك', 'Bank name')}<input className="kx-input" maxLength={130} value={bankName} onChange={(event) => setBankName(event.target.value)} /></label>
        <label>{t('المستفيد', 'Beneficiary')}<input className="kx-input" maxLength={130} value={beneficiary} onChange={(event) => setBeneficiary(event.target.value)} /></label>
        <label>IBAN<input className="kx-input" dir="ltr" maxLength={40} placeholder="SA…" value={iban} onChange={(event) => setIban(event.target.value)} /></label>
      </div>
      <div className="fs-buttons"><button className="kx-btn is-solid" data-tone="teal" disabled={busy}><Check size={17} aria-hidden="true" /> {t('حفظ', 'Save')}</button></div>
    </form>
  );
}

function ManageAdmin({admin, today, language, busy, post, onClose}: {admin: AdminRow; today: string; language: Language; busy: boolean; post: (op: string, data: unknown, message: string) => Promise<boolean>; onClose: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [days, setDays] = useState('30');
  const [plan, setPlan] = useState<Plan>('monthly');
  const [quantity, setQuantity] = useState(1);
  const [date, setDate] = useState(admin.paidUntil || today);
  const [exempt, setExempt] = useState(admin.exempt);
  const [note, setNote] = useState(admin.note);
  const run = (event: FormEvent, op: string, data: Record<string, unknown>, message: string) => {
    event.preventDefault();
    void post(op, {userId: admin.userId, ...data}, message);
  };
  return (
    <section className="fsub-manage" aria-label={`${t('إدارة اشتراك', 'Manage subscription')}: ${admin.name}`}>
      <div className="fsub-manage-head">
        <h3>{admin.name}</h3>
        <button type="button" className="kx-btn is-small" onClick={onClose}><X size={15} aria-hidden="true" /> {t('إغلاق', 'Close')}</button>
      </div>
      <p className="fs-muted">{admin.paidUntil ? `${t('ينتهي في', 'Ends on')} ${formatDay(admin.paidUntil, language)}` : t('لا يوجد اشتراك مسجَّل.', 'No subscription recorded.')}</p>
      <div className="fsub-manage-grid">
        <form className="fsub-mini" onSubmit={(event) => run(event, 'grant-days', {days: Number(days)}, t('أُعطيت فترة مجانية.', 'Free days were added.'))}>
          <label>{t('فترة مجانية (أيام)', 'Free days')}<input className="kx-input" dir="ltr" type="number" min={1} max={MAX_FREE_DAYS} step={1} required value={days} onChange={(event) => setDays(event.target.value)} /></label>
          <button className="kx-btn is-small is-soft" data-tone="green" disabled={busy}><Gift size={15} aria-hidden="true" /> {t('إعطاء', 'Give')}</button>
        </form>
        <form className="fsub-mini" onSubmit={(event) => run(event, 'extend', {plan, quantity}, t('تمدّد الاشتراك.', 'The subscription was extended.'))}>
          <label>{t('تمديد يدوي', 'Extend by hand')}
            <span className="fsub-inline">
              <select className="kx-input" value={plan} onChange={(event) => { setPlan(event.target.value as Plan); setQuantity(1); }}>
                <option value="monthly">{planLabel('monthly', language)}</option>
                <option value="yearly">{planLabel('yearly', language)}</option>
              </select>
              <select className="kx-input" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))}>
                {Array.from({length: MAX_QUANTITY[plan]}, (_, index) => index + 1).map((n) => <option key={n} value={n}>{lengthText(plan, n, language)}</option>)}
              </select>
            </span>
          </label>
          <button className="kx-btn is-small is-soft" data-tone="blue" disabled={busy}><CalendarClock size={15} aria-hidden="true" /> {t('تمديد', 'Extend')}</button>
        </form>
        <form className="fsub-mini" onSubmit={(event) => run(event, 'set-end', {date}, t('عُدّل تاريخ الانتهاء.', 'The end date was set.'))}>
          <label>{t('تاريخ الانتهاء (آخر يوم مغطّى)', 'End date (last covered day)')}<input className="kx-input" dir="ltr" type="date" required value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <button className="kx-btn is-small is-soft" data-tone="amber" disabled={busy}><Check size={15} aria-hidden="true" /> {t('تعيين', 'Set')}</button>
        </form>
        <form className="fsub-mini" onSubmit={(event) => run(event, 'set-exempt', {exempt, note}, exempt ? t('أُعفي من الاشتراك.', 'Marked as exempt.') : t('أُلغي الإعفاء.', 'Exemption removed.'))}>
          <label className="fs-switch"><input type="checkbox" checked={exempt} onChange={(event) => setExempt(event.target.checked)} /> <span>{t('معفى من الاشتراك', 'Exempt from the subscription')}</span></label>
          <label>{t('ملاحظة (اختياري)', 'Note (optional)')}<input className="kx-input" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} /></label>
          <button className="kx-btn is-small is-soft" data-tone="slate" disabled={busy}><Check size={15} aria-hidden="true" /> {t('حفظ', 'Save')}</button>
        </form>
      </div>
      <p className="fs-muted">{t('كل تعديل يُسجَّل في سجل التدقيق.', 'Every change is written to the audit log.')}</p>
    </section>
  );
}
