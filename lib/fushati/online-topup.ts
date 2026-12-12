// Online top-up of the cafeteria wallet: start a payment, ask the provider whether it was paid, credit the wallet once (docs/ONLINE-TOPUP.md).
//
// Nothing here believes a request. The parent's return to the site and the provider's call to the webhook are only reasons to ASK the provider, with the
// secret key, about the invoice we made. We credit only when the provider itself says it is paid, in our currency, for exactly the amount we asked, and the
// credit is one ledger row whose reference is our own payment id, so asking twice (or a hundred times, or both ways at once) credits once.
import {API_BASE, TOPUP, appOrigin, basicAuth, invoiceBody, moyasarKeyMode, readInvoice, webhookToken, STATUS_TEXT, type PaymentStatus} from './payment-rules';

export type TopupEnv = {MOYASAR_SECRET_KEY?: string; KHOTWA_SESSION_SECRET?: string; KHOTWA_APP_URL?: string; KHOTWA_PUBLIC_ORIGINS?: string};

export type PaymentRow = {
  id: string; account_id: string; cafeteria_id: string; school_id: string; parent_phone: string; amount_minor: number; currency: string; provider: string;
  provider_ref: string; checkout_url: string; status: PaymentStatus; note: string; created_at: string; paid_at: string;
};
export type PaymentView = {
  id: string; status: PaymentStatus; amountMinor: number; createdAt: string; paidAt: string; text: {ar: string; en: string};
  /** Only while the payment is still open, so the parent can go back to the same page. */
  checkoutUrl: string;
  /** False when the provider could not be asked just now: the status shown is the last one we know. */
  verified: boolean;
};

/** Whether the parent is offered "pay online" at all. The key, the public address and the signing secret must all be present and well formed. */
export function onlineTopupConfig(env: TopupEnv) {
  const mode = moyasarKeyMode(env.MOYASAR_SECRET_KEY);
  const enabled = Boolean(mode && appOrigin(env) && (env.KHOTWA_SESSION_SECRET ?? '').length >= 32);
  return {enabled, mode: enabled ? mode : null, minMinor: TOPUP.minMinor, maxMinor: TOPUP.maxMinor};
}

async function provider(env: TopupEnv, path: string, init: {method: 'GET' | 'POST'; body?: unknown}): Promise<unknown | null> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: init.method,
      headers: {Authorization: basicAuth(env.MOYASAR_SECRET_KEY ?? ''), Accept: 'application/json', ...(init.body === undefined ? {} : {'Content-Type': 'application/json'})},
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(TOPUP.timeoutMs),
      redirect: 'error',
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

const view = (row: PaymentRow, verified: boolean): PaymentView => ({
  id: row.id, status: row.status, amountMinor: row.amount_minor, createdAt: row.created_at, paidAt: row.paid_at, text: STATUS_TEXT[row.status],
  checkoutUrl: row.status === 'created' ? row.checkout_url : '', verified,
});
const byId = (database: D1Database, id: string) => database.prepare('SELECT * FROM fushati_online_payments WHERE id=?').bind(id).first<PaymentRow>();

export type StartResult = {ok: true; id: string; url: string} | {ok: false; status: number; error: string};

/** Makes the attempt and the provider's invoice. The caller has already checked that this parent may fund this student's account. */
export async function startOnlinePayment(
  database: D1Database, env: TopupEnv,
  input: {account: {id: string; school_id: string; cafeteria_id: string}; phone: string; amountMinor: number; now?: Date},
): Promise<StartResult> {
  const config = onlineTopupConfig(env);
  if (!config.enabled) return {ok: false, status: 503, error: 'الشحن الإلكتروني غير مفعّل حالياً'};
  const {account, phone, amountMinor} = input;
  if (!Number.isInteger(amountMinor) || amountMinor < TOPUP.minMinor || amountMinor > TOPUP.maxMinor) return {ok: false, status: 400, error: 'المبلغ غير مسموح'};
  const at = input.now ?? new Date();
  const openSince = new Date(at.getTime() - TOPUP.closeAfterMinutes * 60_000).toISOString();
  const daySince = new Date(at.getTime() - 86_400_000).toISOString();
  const id = crypto.randomUUID();
  // The limits and the insert are one statement, so two quick taps cannot both slip under a limit.
  const made = await database.prepare(
    `INSERT INTO fushati_online_payments(id,account_id,cafeteria_id,school_id,parent_phone,amount_minor,created_at)
     SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM fushati_online_payments WHERE account_id=? AND status='created' AND created_at>?)<?
     AND (SELECT COUNT(*) FROM fushati_online_payments WHERE parent_phone=? AND created_at>?)<?`,
  ).bind(id, account.id, account.cafeteria_id, account.school_id, phone, amountMinor, at.toISOString(), account.id, openSince, TOPUP.openPerAccount, phone, daySince, TOPUP.perParentPerDay).run();
  if (made.meta.changes !== 1) return {ok: false, status: 429, error: 'لديك عمليات دفع مفتوحة. أكملها أو انتظر قليلاً ثم حاول مرة أخرى'};

  const token = await webhookToken(env.KHOTWA_SESSION_SECRET as string, id);
  const invoice = readInvoice(await provider(env, '/invoices', {method: 'POST', body: invoiceBody({id, amountMinor, origin: appOrigin(env) as string, token, now: at})}));
  if (!invoice || !invoice.url || invoice.amountMinor !== amountMinor || invoice.currency !== TOPUP.currency) {
    await database.prepare("UPDATE fushati_online_payments SET status='failed',note=? WHERE id=? AND status='created'").bind(invoice ? 'invoice_mismatch' : 'invoice_not_created', id).run();
    return {ok: false, status: 502, error: 'تعذر فتح صفحة الدفع. حاول مرة أخرى بعد قليل'};
  }
  await database.prepare("UPDATE fushati_online_payments SET provider_ref=?,checkout_url=? WHERE id=? AND status='created'").bind(invoice.ref, invoice.url, id).run();
  return {ok: true, id, url: invoice.url};
}

/**
 * Asks the provider about one payment and does what the answer allows. Safe to call any number of times, from the webhook and from the parent's screen at
 * once. `source` only says who asked: a paid payment is looked at again only when the provider itself called us (a refund is reported that way).
 * Returns null for an unknown id.
 */
export async function settleOnlinePayment(database: D1Database, env: TopupEnv, id: string, source: 'webhook' | 'parent'): Promise<PaymentView | null> {
  let row = await byId(database, id);
  if (!row) return null;
  // An account that was switched off when the money arrived is retried: a person switching it on again is all it takes.
  const open = row.status === 'created' || (row.status === 'review' && row.note === 'account_inactive');
  const recheck = row.status === 'paid' && source === 'webhook';
  if (!open && !recheck) return view(row, true);
  if (!row.provider_ref) {
    const stale = Date.parse(row.created_at) < Date.now() - TOPUP.closeAfterMinutes * 60_000;
    if (stale && row.status === 'created') await database.prepare("UPDATE fushati_online_payments SET status='failed',note='no_invoice' WHERE id=? AND status='created'").bind(id).run();
    row = (await byId(database, id)) ?? row;
    return view(row, true);
  }
  if (!onlineTopupConfig(env).enabled) return view(row, false);
  const invoice = readInvoice(await provider(env, `/invoices/${encodeURIComponent(row.provider_ref)}`, {method: 'GET'}));
  if (!invoice || invoice.ref !== row.provider_ref) return view(row, false);

  if (row.status === 'paid') {
    // Credited already. A refund afterwards is for a person to decide (the child may have spent it), so it is flagged and nothing is taken back by itself.
    if (invoice.state === 'refunded') await database.prepare("UPDATE fushati_online_payments SET status='review',note='refunded_after_credit' WHERE id=? AND status='paid'").bind(id).run();
  } else if (invoice.state === 'paid') {
    if (invoice.amountMinor !== row.amount_minor || invoice.currency !== row.currency) {
      await database.prepare("UPDATE fushati_online_payments SET status='review',note='amount_mismatch' WHERE id=? AND status IN ('created','review')").bind(id).run();
    } else {
      const at = new Date().toISOString();
      try {
        // One transaction: the payment becomes 'paid' and the wallet is credited, or neither happens. Whoever gets here second changes nothing.
        await database.batch([
          database.prepare("UPDATE fushati_online_payments SET status='paid',paid_at=?,note='' WHERE id=? AND (status='created' OR (status='review' AND note='account_inactive'))").bind(at, id),
          database.prepare(
            "INSERT INTO fushati_ledger(id,account_id,amount_minor,entry_type,reference_id,description,created_at) SELECT ?,account_id,amount_minor,'transfer',id,?,? FROM fushati_online_payments WHERE id=? AND status='paid' ON CONFLICT(entry_type,reference_id) DO NOTHING",
          ).bind(crypto.randomUUID(), 'شحن رصيد إلكتروني', at, id),
        ]);
      } catch (error) {
        if (!/FUSHATI_ACCOUNT_INACTIVE/.test(String(error))) throw error;
        await database.prepare("UPDATE fushati_online_payments SET status='review',note='account_inactive' WHERE id=? AND status IN ('created','review')").bind(id).run();
      }
    }
  } else if (invoice.state === 'refunded') {
    await database.prepare("UPDATE fushati_online_payments SET status='refunded',note='provider_refunded' WHERE id=? AND status IN ('created','review')").bind(id).run();
  } else if (invoice.state === 'failed') {
    await database.prepare("UPDATE fushati_online_payments SET status='failed',note='provider_failed' WHERE id=? AND status='created'").bind(id).run();
  }
  row = (await byId(database, id)) ?? row;
  return view(row, true);
}

/** This parent's own attempts for one student, newest first. */
export async function listParentPayments(database: D1Database, phone: string, studentId: string, limit = 10): Promise<PaymentView[]> {
  const rows = (await database.prepare(
    `SELECT p.* FROM fushati_online_payments p JOIN fushati_accounts a ON a.id=p.account_id WHERE p.parent_phone=? AND a.student_id=? ORDER BY p.created_at DESC LIMIT ?`,
  ).bind(phone, studentId, limit).all<PaymentRow>()).results;
  return rows.map((row) => view(row, true));
}

/** Settles this parent's few open payments that could still be paid, so money is credited even when the provider's call never reached us. */
export async function settleParentOpen(database: D1Database, env: TopupEnv, phone: string): Promise<void> {
  const since = new Date(Date.now() - TOPUP.closeAfterMinutes * 60_000).toISOString();
  const rows = (await database.prepare(
    "SELECT id FROM fushati_online_payments WHERE parent_phone=? AND (status='created' AND created_at>? OR status='review' AND note='account_inactive') AND provider_ref<>'' ORDER BY created_at DESC LIMIT 3",
  ).bind(phone, since).all<{id: string}>()).results;
  for (const {id} of rows) await settleOnlinePayment(database, env, id, 'parent');
}
