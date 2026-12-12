// Online top-up of a student's cafeteria wallet: the rules and the payment provider's shapes, with no database and no imports, so scripts can load this
// file on their own (docs/ONLINE-TOPUP.md).
//
// The provider is Moyasar (mada, Apple Pay, STC Pay, cards on its hosted invoice page). The site never touches a card: it creates an INVOICE, sends the
// parent to the provider's page, and credits the wallet only after asking the provider itself, with the secret key, whether that invoice is paid and for
// how much. What a webhook or a return address says is never believed; it is only the reason to ask.
//
//   POST {api}/invoices        {amount, currency, description, callback_url, success_url, back_url, expired_at}   -> {id, url, status, amount, currency, ...}
//   GET  {api}/invoices/{id}                                                                                       -> {id, status, amount, currency, ...}
//   HTTP Basic auth: the secret key (sk_test_… or sk_live_…) is the user name and the password is empty. Amounts are in halalas.

export const TOPUP = {
  currency: 'SAR',
  /** Ten riyals up to a thousand: small enough that a mistake is small, large enough that the gateway's fixed fee is not most of it. */
  minMinor: 1000,
  maxMinor: 100_000,
  /** Payment pages left open at once for one wallet. */
  openPerAccount: 3,
  /** Attempts one parent may start in a day (a loop or a bot cannot fill the table). */
  perParentPerDay: 20,
  /** The invoice cannot be paid after this long. */
  invoiceMinutes: 60,
  /** An unpaid attempt older than this is closed as failed the next time anybody looks at it. */
  closeAfterMinutes: 180,
  /** How long the website waits for the provider before it gives up for now (the parent can look again). */
  timeoutMs: 8000,
} as const;

export type PaymentStatus = 'created' | 'paid' | 'failed' | 'review' | 'refunded';
export type ProviderState = 'paid' | 'pending' | 'failed' | 'refunded';
export type TopupProblem = 'min' | 'max' | 'format';

export const API_BASE = 'https://api.moyasar.com/v1';

/** SAR written by a person ("50", "50.5", "٥٠", "50,50") -> halalas; or a problem. Never a float on the way: 0.1 + 0.2 is not money. */
export function topupMinor(value: unknown): {ok: true; minor: number} | {ok: false; problem: TopupProblem} {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value : '';
  const plain = text.trim().replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[,٫]/g, '.');
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(plain);
  if (!match) return {ok: false, problem: 'format'};
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || 0);
  if (minor < TOPUP.minMinor) return {ok: false, problem: 'min'};
  if (minor > TOPUP.maxMinor) return {ok: false, problem: 'max'};
  return {ok: true, minor};
}

export const TOPUP_PROBLEMS: Record<TopupProblem, string> = {
  min: 'أقل مبلغ للشحن الإلكتروني 10 ريالات',
  max: 'أكبر مبلغ للشحن الإلكتروني 1000 ريال في المرة الواحدة',
  format: 'اكتب المبلغ بالريال، مثل 50 أو 75.50',
};

/** 'test' | 'live' for a Moyasar secret key, null for anything else (a publishable key is not accepted: it cannot read invoices). */
export function moyasarKeyMode(key: unknown): 'test' | 'live' | null {
  const found = typeof key === 'string' ? /^sk_(test|live)_[A-Za-z0-9]{10,100}$/.exec(key.trim()) : null;
  return found ? (found[1] as 'test' | 'live') : null;
}

export const basicAuth = (secretKey: string): string => `Basic ${btoa(`${secretKey.trim()}:`)}`;

/** The exact public HTTPS origin the parent comes back to (the same setting the invitation e-mails use), or null. */
export function appOrigin(env: {KHOTWA_APP_URL?: string; KHOTWA_PUBLIC_ORIGINS?: string}): string | null {
  const raw = (env.KHOTWA_APP_URL || env.KHOTWA_PUBLIC_ORIGINS?.split(',')[0] || '').trim();
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash ? url.origin : null;
  } catch {
    return null;
  }
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
/** The secret part of the address the provider calls back: only this site can make it, so a stranger cannot call the webhook for a payment he did not start. */
export async function webhookToken(secret: string, paymentId: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`online-topup:${paymentId}`)));
}
export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !a) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The invoice request. The page the parent sees shows the description, so it names the wallet and a short reference, never a child. */
export function invoiceBody(input: {id: string; amountMinor: number; origin: string; token: string; now: Date}) {
  return {
    amount: input.amountMinor,
    currency: TOPUP.currency,
    description: `شحن رصيد المقصف - خطوة (${input.id.slice(0, 8)})`,
    callback_url: `${input.origin}/api/webhooks/moyasar?pid=${input.id}&t=${input.token}`,
    success_url: `${input.origin}/parent?topup=${input.id}`,
    back_url: `${input.origin}/parent`,
    expired_at: new Date(input.now.getTime() + TOPUP.invoiceMinutes * 60_000).toISOString(),
  };
}

/** Moyasar's invoice statuses -> what the site cares about. An unknown word is "pending": it never credits anything. */
export function providerState(status: unknown): ProviderState {
  switch (status) {
    case 'paid': return 'paid';
    case 'refunded': return 'refunded';
    case 'failed': case 'canceled': case 'expired': case 'voided': return 'failed';
    default: return 'pending'; // initiated, on_hold, anything new
  }
}

export type Invoice = {ref: string; url: string; state: ProviderState; amountMinor: number; currency: string};

/** An invoice answer, read defensively: null when it is not one. The checkout address must be Moyasar's, on HTTPS (the documentation's example says http). */
export function readInvoice(json: unknown): Invoice | null {
  if (!json || typeof json !== 'object') return null;
  const row = json as Record<string, unknown>;
  if (typeof row.id !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(row.id)) return null;
  if (typeof row.amount !== 'number' || !Number.isInteger(row.amount) || row.amount <= 0) return null;
  let url = '';
  if (typeof row.url === 'string' && row.url) {
    try {
      const parsed = new URL(row.url);
      if (!(parsed.hostname === 'moyasar.com' || parsed.hostname.endsWith('.moyasar.com')) || parsed.username || parsed.password) return null;
      parsed.protocol = 'https:';
      url = parsed.toString();
    } catch { return null; }
  }
  return {ref: row.id, url, state: providerState(row.status), amountMinor: row.amount, currency: typeof row.currency === 'string' ? row.currency.toUpperCase() : ''};
}

/** What the parent is told for each status. */
export const STATUS_TEXT: Record<PaymentStatus, {ar: string; en: string}> = {
  created: {ar: 'بانتظار الدفع', en: 'Waiting for payment'},
  paid: {ar: 'تم الدفع وأُضيف الرصيد', en: 'Paid and added to the balance'},
  failed: {ar: 'لم تكتمل عملية الدفع', en: 'The payment was not completed'},
  review: {ar: 'قيد المراجعة من المقصف', en: 'Under review by the cafeteria'},
  refunded: {ar: 'تم استرداد المبلغ', en: 'Refunded'},
};
