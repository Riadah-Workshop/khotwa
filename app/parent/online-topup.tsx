'use client';
// Pay the cafeteria wallet online (docs/ONLINE-TOPUP.md). The parent picks an amount, we ask the server for the payment provider's page and send the
// parent there (mada, Apple Pay, STC Pay or a card are chosen on the provider's page: no card number ever touches this site). When the parent comes back
// (/parent?topup=<id>) TopupReturn asks the server, which asks the provider, and tells the parent what happened. The wallet is credited by the server only.
import {useEffect, useRef, useState} from 'react';
import {Check, Clock, CreditCard, ShieldCheck, X} from 'lucide-react';
import '../ui/kx.css';
import {Badge, Card, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';

export type OnlineTopupConfig = {enabled: boolean; mode: 'test' | 'live' | null; minMinor: number; maxMinor: number};
type Status = 'created' | 'paid' | 'failed' | 'review' | 'refunded';
type Payment = {id: string; status: Status; amountMinor: number; createdAt: string; paidAt: string; text: {ar: string; en: string}; checkoutUrl: string; verified: boolean};

const AMOUNTS = [20, 50, 100, 200, 500];
const TONE: Record<Status, Tone> = {created: 'amber', paid: 'green', failed: 'slate', review: 'amber', refunded: 'slate'};
export const WALLET_CHANGED = 'khotwa:wallet-changed';
const sar = (minor: number, language: 'ar' | 'en') => (language === 'en' ? `SAR ${(minor / 100).toFixed(2)}` : `${(minor / 100).toFixed(2)} ر.س`);
/** Only the provider's own https page is ever followed. */
const providerPage = (url: unknown) => { try { const u = new URL(String(url)); return u.protocol === 'https:' && (u.hostname === 'moyasar.com' || u.hostname.endsWith('.moyasar.com')) ? u.toString() : ''; } catch { return ''; } };

export default function OnlineTopup({language, cafeteriaId, studentId, config, disabled}: {language: 'ar' | 'en'; cafeteriaId: string; studentId: string; config: OnlineTopupConfig; disabled: boolean}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [amount, setAmount] = useState('50');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const waiting = useRef<Set<string>>(new Set());
  const locale = language === 'en' ? 'en-GB' : 'ar-SA';

  // The list is read inside the effect, like the return banner below, and only applied while the screen still wants it.
  useEffect(() => {
    let stopped = false;
    const look = async () => {
      try {
        const response = await fetch(`/api/fushati/topup?cafeteriaId=${encodeURIComponent(cafeteriaId)}&studentId=${encodeURIComponent(studentId)}`, {cache: 'no-store'});
        const body = (await response.json().catch(() => ({}))) as {payments?: Payment[]};
        if (stopped || !response.ok) return;
        const list = body.payments ?? [];
        setPayments(list);
        // Asking the server settles the open ones: when one that was waiting is now paid, the balance changed.
        if (list.some((payment) => payment.status === 'paid' && waiting.current.has(payment.id))) window.dispatchEvent(new Event(WALLET_CHANGED));
        waiting.current = new Set(list.filter((payment) => payment.status === 'created').map((payment) => payment.id));
      } catch { /* the list is a convenience; paying does not depend on it */ }
    };
    void look();
    return () => { stopped = true; };
  }, [cafeteriaId, studentId]);

  async function pay() {
    setError('');
    setWorking(true);
    try {
      const response = await fetch('/api/fushati/topup', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({cafeteriaId, studentId, amount})});
      const body = (await response.json().catch(() => ({}))) as {error?: string; url?: string};
      const page = providerPage(body.url);
      if (!response.ok || !page) throw new Error(body.error || t('تعذر بدء الدفع', 'The payment could not be started'));
      window.location.assign(page);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('تعذر بدء الدفع', 'The payment could not be started'));
      setWorking(false);
    }
  }

  const open = payments.find((payment) => payment.status === 'created' && providerPage(payment.checkoutUrl));
  return (
    <Card tourId="fsp-online" tone="green" icon={<CreditCard size={18} />} title={t('الدفع الإلكتروني', 'Pay online')} description={t('ادفع بمدى أو Apple Pay أو STC Pay أو بطاقة، ويُضاف الرصيد تلقائياً بعد تأكيد الدفع.', 'Pay with mada, Apple Pay, STC Pay or a card. The credit is added automatically once the payment is confirmed.')}>
      <div className="kx-grid">
        {config.mode === 'test' && <Notice tone="amber" icon={<ShieldCheck size={18} />}>{t('وضع تجريبي: لا يتم خصم أي مبلغ حقيقي.', 'Test mode: no real money is charged.')}</Notice>}
        {error && <Notice tone="red" icon={<X size={18} />} role="alert">{error}</Notice>}
        <div className="fsp-amounts" role="group" aria-label={t('مبالغ شائعة', 'Common amounts')}>
          {AMOUNTS.filter((preset) => preset * 100 >= config.minMinor && preset * 100 <= config.maxMinor).map((preset) => <button key={preset} type="button" className="fsp-chip" aria-pressed={amount === String(preset)} disabled={disabled || working} onClick={() => setAmount(String(preset))}>{preset}</button>)}
        </div>
        <label className="kx-field">{t('المبلغ (ر.س)', 'Amount (SAR)')}
          <input className="kx-input" inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} disabled={disabled || working} />
          <small>{t(`من ${config.minMinor / 100} إلى ${config.maxMinor / 100} ريال في المرة الواحدة.`, `From ${config.minMinor / 100} to ${config.maxMinor / 100} SAR each time.`)}</small>
        </label>
        <div className="kx-btn-row">
          <button type="button" className="kx-btn is-solid fsp-send" data-tone="green" disabled={disabled || working || !amount.trim()} onClick={() => void pay()}><CreditCard size={18} />{working ? t('جارٍ فتح صفحة الدفع…', 'Opening the payment page…') : t('ادفع الآن', 'Pay now')}</button>
          {open && <a className="kx-btn is-soft" data-tone="amber" href={providerPage(open.checkoutUrl)}><Clock size={17} />{t('متابعة عملية دفع مفتوحة', 'Continue an open payment')}</a>}
        </div>
        <Notice tone="slate" icon={<ShieldCheck size={18} />}>{t('تتم عملية الدفع في صفحة مزوّد الدفع الآمنة. لا يرى تطبيق خطوة بيانات بطاقتك.', 'The payment happens on the payment provider\'s secure page. Khotwa never sees your card details.')}</Notice>
        {payments.length > 0 && <ul className="kx-list" aria-label={t('عمليات الدفع الإلكتروني', 'Online payments')}>
          {payments.slice(0, 5).map((payment) => <li key={payment.id}><span>{sar(payment.amountMinor, language)}<small> · {new Date(payment.createdAt).toLocaleString(locale)}</small></span><Badge tone={TONE[payment.status]}>{language === 'en' ? payment.text.en : payment.text.ar}</Badge></li>)}
        </ul>}
      </div>
    </Card>
  );
}

/** The banner shown when the parent comes back from the provider's page: it asks until the payment is settled, and tells the parent the outcome. */
export function TopupReturn({language, onPaid}: {language: 'ar' | 'en'; onPaid: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('topup') ?? '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return;
    // The address is cleaned at once, so a refresh does not start it all again.
    params.delete('topup');
    const rest = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const look = async () => {
      tries++;
      try {
        const response = await fetch(`/api/fushati/topup?id=${id}`, {cache: 'no-store'});
        const body = (await response.json().catch(() => ({}))) as {payment?: Payment};
        if (stopped) return;
        if (response.ok && body.payment) {
          setPayment(body.payment);
          if (body.payment.status === 'paid') { onPaid(); return; }
          if (body.payment.status !== 'created' && body.payment.verified) return;
        }
      } catch { /* try again */ }
      if (stopped) return;
      if (tries >= 12) { setGaveUp(true); return; }
      timer = setTimeout(() => void look(), 3000);
    };
    void look();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!payment && !gaveUp) return null;
  const amount = payment ? sar(payment.amountMinor, language) : '';
  if (payment?.status === 'paid') return <Notice tone="green" icon={<Check size={18} />} role="status" title={t('تم الدفع', 'Payment received')}>{t(`أُضيف ${amount} إلى رصيد الطالب.`, `${amount} was added to the student's balance.`)}</Notice>;
  if (payment?.status === 'failed') return <Notice tone="red" icon={<X size={18} />} role="alert" title={t('لم تكتمل عملية الدفع', 'The payment was not completed')}>{t('لم يُضف أي مبلغ إلى الرصيد. يمكنك المحاولة مرة أخرى.', 'Nothing was added to the balance. You can try again.')}</Notice>;
  if (payment?.status === 'review') return <Notice tone="amber" icon={<Clock size={18} />} role="status" title={t('قيد المراجعة', 'Under review')}>{t('عملية الدفع بحاجة إلى مراجعة من المقصف قبل إضافة الرصيد. تواصل مع إدارة المقصف إن طال الانتظار.', 'The payment needs the cafeteria to look at it before the credit is added. Contact the cafeteria if it takes long.')}</Notice>;
  if (payment?.status === 'refunded') return <Notice tone="slate" icon={<Clock size={18} />} role="status" title={t('تم استرداد المبلغ', 'Refunded')}>{t('أُعيد المبلغ إليك ولم يُضف إلى الرصيد.', 'The money was returned to you and not added to the balance.')}</Notice>;
  return <Notice tone="blue" icon={<Clock size={18} />} role="status" title={gaveUp ? t('لم يصلنا تأكيد الدفع بعد', 'The payment is not confirmed yet') : t('نتحقق من عملية الدفع…', 'Checking your payment…')}>{gaveUp ? t('إن كنت قد دفعت فسيُضاف الرصيد تلقائياً خلال دقائق. يمكنك تحديث الصفحة لاحقاً.', 'If you paid, the credit will be added automatically within minutes. You can refresh the page later.') : t('قد يستغرق ذلك لحظات.', 'This can take a few moments.')}</Notice>;
}
