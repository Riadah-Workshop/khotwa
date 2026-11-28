// The cafeteria administrator's subscription (rules in lib/fushati/subscription.ts).
//
//   cafeteria administrator   sees his own subscription and sends a bank-transfer payment with its screenshot
//   system administrator      sets prices, grace days and bank account, approves or rejects payments, and can give a free
//                             period, extend by hand, set an exact end date, or exempt an administrator
//   everyone else             refused: the school manager, the Student Affairs agent, cafeteria agents and parents are free
//
// Nothing in here blocks anything: the worst a lapsed subscription does is show a warning.
import {env} from 'cloudflare:workers';
import {z, ZodError} from 'zod';
import {getKhotwaAccess, getChatGPTUser} from '../../../chatgpt-auth';
import {trustedBrowserOrigin} from '../../../../lib/request-origin';
import {audit, db, keyDate, moneyMinor, mustChange, now, response} from '../../../../lib/fushati/core';
import {sniffReceiptType} from '../../../../lib/fushati/receipt-type';
import {MAX_FREE_DAYS, MAX_QUANTITY, MAX_SETTING_DAYS, extension, freePeriod, isDay, isPlan, priceFor, subscriptionStatus} from '../../../../lib/fushati/subscription';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 4 * 1024 * 1024;
const store = () => (env as unknown as {BUCKET?: R2Bucket}).BUCKET;
const err = (message: string, code = 400) => response({error: message}, code);
const IBAN = /^SA\d{2}[A-Z0-9]{20}$/;
const cash = z.union([z.string(), z.number()]);
const id = z.string().uuid();

type SettingsRow = {enabled: number; monthly_price_minor: number; yearly_price_minor: number; grace_days: number; reminder_days: number; bank_name: string; iban: string; beneficiary: string};

async function current() {
  const [access, user] = await Promise.all([getKhotwaAccess(), getChatGPTUser()]);
  return access && user ? {...access, userId: user.userId} : null;
}

async function loadSettings(): Promise<SettingsRow> {
  await db().prepare('INSERT OR IGNORE INTO fushati_subscription_settings(id) VALUES(1)').run();
  return (await db().prepare('SELECT enabled,monthly_price_minor,yearly_price_minor,grace_days,reminder_days,bank_name,iban,beneficiary FROM fushati_subscription_settings WHERE id=1').first<SettingsRow>())!;
}

const settingsView = (row: SettingsRow) => ({
  enabled: row.enabled === 1,
  monthlyMinor: row.monthly_price_minor,
  yearlyMinor: row.yearly_price_minor,
  graceDays: row.grace_days,
  reminderDays: row.reminder_days,
  bankName: row.bank_name,
  iban: row.iban,
  beneficiary: row.beneficiary,
});

const bankComplete = (row: SettingsRow) => !!(row.bank_name && row.iban && row.beneficiary);

const statusFor = (row: SettingsRow, paidUntil: string, exempt: boolean) =>
  subscriptionStatus({enabled: row.enabled === 1, exempt, paidUntil, today: keyDate().day, graceDays: row.grace_days, reminderDays: row.reminder_days});

const paymentView = (row: Record<string, unknown>) => ({
  id: row.id,
  userId: row.user_id,
  adminName: row.admin_name ?? '',
  plan: row.plan,
  quantity: row.quantity,
  priceMinor: row.price_minor,
  amountMinor: row.amount_minor,
  bankReference: row.bank_reference,
  status: row.status,
  reviewNote: row.review_note,
  reviewedAt: row.reviewed_at,
  periodStart: row.period_start,
  periodEnd: row.period_end,
  createdAt: row.created_at,
});

const PAYMENT_COLUMNS = 'p.id,p.user_id,p.plan,p.quantity,p.price_minor,p.amount_minor,p.bank_reference,p.status,p.review_note,p.reviewed_at,p.period_start,p.period_end,p.created_at,u.full_name AS admin_name';

export async function GET(req: Request) {
  const me = await current();
  if (!me) return err('يرجى تسجيل الدخول', 401);
  if (me.role !== 'main_admin' && me.role !== 'fushati_admin') return err('الاشتراك لمدير المقصف ومدير النظام فقط', 403);
  if (me.role === 'fushati_admin' && (await mustChange(me))) return err('غيّر كلمة المرور المؤقتة أولاً', 403);
  const url = new URL(req.url);
  try {
    // A receipt: the administrator who sent it, or the system administrator. Nobody else, ever.
    const receipt = url.searchParams.get('receipt');
    if (receipt !== null) {
      if (!id.safeParse(receipt).success) return err('الإيصال غير موجود', 404);
      const row = await db().prepare('SELECT user_id,receipt_key,receipt_mime FROM fushati_subscription_payments WHERE id=?').bind(receipt).first<{user_id: string; receipt_key: string; receipt_mime: string}>();
      if (!row || (me.role !== 'main_admin' && row.user_id !== me.userId)) return err('الإيصال غير موجود', 404);
      const object = await store()?.get(row.receipt_key);
      if (!object) return err('ملف الإيصال غير متاح', 404);
      return new Response(object.body, {
        headers: {
          'Cache-Control': 'private, no-store',
          'Content-Type': row.receipt_mime,
          'Content-Disposition': `attachment; filename="subscription-receipt-${receipt}.${row.receipt_mime === 'application/pdf' ? 'pdf' : 'img'}"`,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'",
        },
      });
    }

    const settings = await loadSettings();
    if (me.role === 'fushati_admin') {
      // While subscriptions are off the administrator learns nothing about them (no prices, no bank account).
      if (settings.enabled !== 1) return response({role: 'fushati_admin', enabled: false});
      const [sub, payments] = await Promise.all([
        db().prepare('SELECT paid_until,exempt FROM fushati_subscriptions WHERE user_id=?').bind(me.userId).first<{paid_until: string; exempt: number}>(),
        db().prepare(`SELECT ${PAYMENT_COLUMNS} FROM fushati_subscription_payments p LEFT JOIN fushati_users u ON u.id=p.user_id WHERE p.user_id=? ORDER BY p.created_at DESC LIMIT 20`).bind(me.userId).all(),
      ]);
      const status = statusFor(settings, sub?.paid_until || '', sub?.exempt === 1);
      const pending = payments.results.some((row) => row.status === 'pending');
      return response({
        role: 'fushati_admin',
        enabled: true,
        today: keyDate().day,
        settings: settingsView(settings),
        status,
        payments: payments.results.map(paymentView),
        // Why he cannot pay right now (empty when he can).
        payBlocked: status.state === 'exempt' ? 'exempt' : pending ? 'pending' : !bankComplete(settings) || (!settings.monthly_price_minor && !settings.yearly_price_minor) ? 'not_ready' : '',
      });
    }

    const [admins, payments] = await Promise.all([
      db().prepare("SELECT u.id,u.full_name,u.email,u.active,s.paid_until,s.exempt,s.note FROM fushati_users u LEFT JOIN fushati_subscriptions s ON s.user_id=u.id WHERE u.role='fushati_admin' ORDER BY u.active DESC,u.full_name").all<{id: string; full_name: string; email: string; active: number; paid_until: string | null; exempt: number | null; note: string | null}>(),
      db().prepare(`SELECT ${PAYMENT_COLUMNS} FROM fushati_subscription_payments p LEFT JOIN fushati_users u ON u.id=p.user_id ORDER BY (p.status='pending') DESC,p.created_at DESC LIMIT 60`).all(),
    ]);
    return response({
      role: 'main_admin',
      enabled: settings.enabled === 1,
      today: keyDate().day,
      settings: settingsView(settings),
      admins: admins.results.map((row) => ({
        userId: row.id,
        name: row.full_name,
        email: row.email,
        active: row.active === 1,
        paidUntil: row.paid_until || '',
        exempt: row.exempt === 1,
        note: row.note || '',
        status: statusFor(settings, row.paid_until || '', row.exempt === 1),
      })),
      payments: payments.results.map(paymentView),
    });
  } catch {
    console.error('fushati_subscription_read_failed');
    return err('تعذر تحميل الاشتراك؛ تأكد من تطبيق الترحيل 0035', 503);
  }
}

/** The cafeteria administrator sends a payment: plan, how many months or years, the amount he transferred, the bank reference and the screenshot. */
async function pay(req: Request, me: {userId: string; role: string}) {
  if (me.role !== 'fushati_admin') return err('الدفع لمدير المقصف فقط', 403);
  if (await mustChange(me)) return err('غيّر كلمة المرور المؤقتة أولاً', 403);
  if (Number(req.headers.get('content-length') || 0) > MAX_BYTES + 100000) return err('حجم الملف يتجاوز 4 ميجابايت', 413);
  let key = '';
  try {
    const settings = await loadSettings();
    if (settings.enabled !== 1) return err('الاشتراكات غير مفعلة', 409);
    const form = await req.formData();
    const plan = form.get('plan');
    if (!isPlan(plan)) return err('اختر نوع الاشتراك: شهري أو سنوي', 400);
    const quantity = Number(form.get('quantity'));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY[plan]) return err(plan === 'yearly' ? 'عدد السنوات من 1 إلى 5' : 'عدد الأشهر من 1 إلى 12', 400);
    const amount = moneyMinor(form.get('amount'));
    if (!amount || amount > 100000000) return err('المبلغ يجب أن يكون أكبر من صفر', 400);
    const reference = z.string().trim().min(5).max(80).safeParse(form.get('reference'));
    if (!reference.success) return err('رقم مرجع الحوالة من 5 إلى 80 خانة', 400);
    const file = form.get('file');
    if (!(file instanceof File) || !file.size || file.size > MAX_BYTES) return err('اختر ملفاً لا يزيد عن 4 ميجابايت', 400);

    const sub = await db().prepare('SELECT exempt FROM fushati_subscriptions WHERE user_id=?').bind(me.userId).first<{exempt: number}>();
    if (sub?.exempt === 1) return err('حسابك معفى من الاشتراك', 409);
    const prices = {monthlyMinor: settings.monthly_price_minor, yearlyMinor: settings.yearly_price_minor};
    const price = priceFor(prices, plan, quantity);
    if (!price) return err('لم يحدد مدير النظام سعر هذا الاشتراك بعد', 409);
    if (!bankComplete(settings)) return err('بيانات البنك لم تكتمل بعد. تواصل مع مدير النظام.', 409);
    if (await db().prepare("SELECT 1 FROM fushati_subscription_payments WHERE user_id=? AND status='pending'").bind(me.userId).first()) return err('لديك دفعة قيد المراجعة. انتظر قرار مدير النظام قبل إرسال دفعة أخرى.', 409);
    if (await db().prepare('SELECT 1 FROM fushati_subscription_payments WHERE destination_iban=? AND bank_reference=?').bind(settings.iban, reference.data).first()) return err('رقم مرجع الحوالة مستخدم مسبقاً', 409);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffReceiptType(bytes);
    if (!type) return err('الصيغ المدعومة: JPG / PNG / WebP / PDF فقط', 400);
    const bucket = store();
    if (!bucket) return err('التخزين الخاص غير متاح حالياً', 503);

    const paymentId = crypto.randomUUID();
    key = `fushati-subscription-receipts/${me.userId}/${paymentId}/${crypto.randomUUID()}`;
    await bucket.put(key, bytes, {httpMetadata: {contentType: type}});
    await db()
      .prepare('INSERT INTO fushati_subscription_payments(id,user_id,plan,quantity,price_minor,amount_minor,bank_reference,destination_iban,receipt_key,receipt_mime,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .bind(paymentId, me.userId, plan, quantity, price, amount, reference.data, settings.iban, key, type, now())
      .run();
    return response({ok: true, id: paymentId, status: 'pending'});
  } catch (error) {
    if (key) {
      try {
        await store()?.delete(key);
      } catch {
        // the stray file is harmless; the payment row was not written
      }
    }
    if (/UNIQUE constraint/.test(String(error))) return err('مرجع الحوالة مسجل سابقاً', 409);
    console.error('fushati_subscription_pay_failed', error instanceof Error ? error.name : 'unknown');
    return err('تعذر حفظ الإيصال. تحقق من رقم المرجع أو الملف ثم أعد المحاولة.', 503);
  }
}

/** Moves one administrator's last covered day, only if nobody changed it since it was read (an approval and a manual change cannot overwrite each other). */
async function moveEnd(userId: string, actor: string, compute: (paidUntil: string) => string): Promise<{ok: true; end: string} | {ok: false}> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await db().prepare('INSERT OR IGNORE INTO fushati_subscriptions(user_id,updated_at,updated_by) VALUES(?,?,?)').bind(userId, now(), actor).run();
    const row = await db().prepare('SELECT paid_until FROM fushati_subscriptions WHERE user_id=?').bind(userId).first<{paid_until: string}>();
    const end = compute(row?.paid_until || '');
    const result = await db().prepare('UPDATE fushati_subscriptions SET paid_until=?,updated_at=?,updated_by=? WHERE user_id=? AND paid_until=?').bind(end, now(), actor, userId, row?.paid_until || '').run();
    if (result.meta.changes === 1) return {ok: true, end};
  }
  return {ok: false};
}

const adminUser = async (userId: string) => db().prepare("SELECT id,full_name FROM fushati_users WHERE id=? AND role='fushati_admin'").bind(userId).first<{id: string; full_name: string}>();
const note = z.string().trim().max(300).optional();

async function operate(op: string, data: unknown, me: {userId: string}) {
  const actor = me.userId;
  if (op === 'save-settings') {
    const v = z
      .object({
        enabled: z.boolean(),
        monthlyPrice: cash,
        yearlyPrice: cash,
        graceDays: z.number().int().min(0).max(MAX_SETTING_DAYS),
        reminderDays: z.number().int().min(0).max(MAX_SETTING_DAYS),
        bankName: z.string().trim().max(130),
        iban: z.string().trim().toUpperCase().max(34),
        beneficiary: z.string().trim().max(130),
      })
      .parse(data);
    const monthly = moneyMinor(v.monthlyPrice);
    const yearly = moneyMinor(v.yearlyPrice);
    if (monthly === null || yearly === null || monthly > 100000000 || yearly > 100000000) return err('السعر غير صحيح', 400);
    if (v.iban && !IBAN.test(v.iban)) return err('رقم IBAN يجب أن يبدأ بـ SA ويتكون من 24 خانة', 400);
    // Turning subscriptions on with nothing to pay or nowhere to pay would only show a warning nobody can act on.
    if (v.enabled && ((!monthly && !yearly) || !v.bankName || !v.iban || !v.beneficiary)) return err('أدخل سعراً واحداً على الأقل وبيانات البنك كاملة قبل تفعيل الاشتراكات', 400);
    await loadSettings();
    await db()
      .prepare('UPDATE fushati_subscription_settings SET enabled=?,monthly_price_minor=?,yearly_price_minor=?,grace_days=?,reminder_days=?,bank_name=?,iban=?,beneficiary=?,updated_at=?,updated_by=? WHERE id=1')
      .bind(v.enabled ? 1 : 0, monthly, yearly, v.graceDays, v.reminderDays, v.bankName, v.iban, v.beneficiary, now(), actor)
      .run();
    await audit(actor, 'subscription-settings', 'subscription', 'settings', `${v.enabled ? 'on' : 'off'} m=${monthly} y=${yearly} grace=${v.graceDays} reminder=${v.reminderDays}`);
    return response({ok: true});
  }

  if (op === 'review-payment') {
    const v = z.object({id, decision: z.enum(['approve', 'reject']), note}).parse(data);
    const payment = await db().prepare('SELECT id,user_id,plan,quantity,status FROM fushati_subscription_payments WHERE id=?').bind(v.id).first<{id: string; user_id: string; plan: string; quantity: number; status: string}>();
    if (!payment) return err('الدفعة غير موجودة', 404);
    if (payment.status !== 'pending') return err('الدفعة تمت مراجعتها سابقاً', 409);
    if (v.decision === 'reject') {
      const rejected = await db().prepare("UPDATE fushati_subscription_payments SET status='rejected',review_note=?,reviewed_by=?,reviewed_at=? WHERE id=? AND status='pending'").bind(v.note || '', actor, now(), v.id).run();
      if (rejected.meta.changes !== 1) return err('الدفعة تمت مراجعتها سابقاً', 409);
      await audit(actor, 'subscription-reject', 'subscription', payment.user_id, v.id);
      return response({ok: true});
    }
    if (!isPlan(payment.plan)) return err('بيانات الدفعة غير صالحة', 409);
    const today = keyDate().day;
    // Claim the payment first so two approvals cannot both extend, then move the end date; give the payment back if that fails.
    const claimed = await db().prepare("UPDATE fushati_subscription_payments SET status='approved',review_note=?,reviewed_by=?,reviewed_at=? WHERE id=? AND status='pending'").bind(v.note || '', actor, now(), v.id).run();
    if (claimed.meta.changes !== 1) return err('الدفعة تمت مراجعتها سابقاً', 409);
    let period = {start: '', end: ''};
    const moved = await moveEnd(payment.user_id, actor, (paidUntil) => {
      period = extension(paidUntil, today, payment.plan as 'monthly' | 'yearly', payment.quantity);
      return period.end;
    });
    if (!moved.ok) {
      await db().prepare("UPDATE fushati_subscription_payments SET status='pending',review_note='',reviewed_by='',reviewed_at='' WHERE id=?").bind(v.id).run();
      return err('تغيّر الاشتراك أثناء الاعتماد. أعد المحاولة.', 409);
    }
    await db().prepare('UPDATE fushati_subscription_payments SET period_start=?,period_end=? WHERE id=?').bind(period.start, period.end, v.id).run();
    await audit(actor, 'subscription-approve', 'subscription', payment.user_id, `${v.id} ${payment.plan}x${payment.quantity} ${period.start}..${period.end}`);
    return response({ok: true, paidUntil: period.end});
  }

  if (op === 'grant-days') {
    const v = z.object({userId: id, days: z.number().int().min(1).max(MAX_FREE_DAYS), note}).parse(data);
    if (!(await adminUser(v.userId))) return err('مدير المقصف غير موجود', 404);
    const today = keyDate().day;
    const moved = await moveEnd(v.userId, actor, (paidUntil) => freePeriod(paidUntil, today, v.days).end);
    if (!moved.ok) return err('تغيّر الاشتراك أثناء الحفظ. أعد المحاولة.', 409);
    await audit(actor, 'subscription-grant', 'subscription', v.userId, `${v.days} days -> ${moved.end} ${v.note || ''}`);
    return response({ok: true, paidUntil: moved.end});
  }

  if (op === 'extend') {
    const v = z.object({userId: id, plan: z.enum(['monthly', 'yearly']), quantity: z.number().int().min(1).max(12), note}).parse(data);
    if (v.quantity > MAX_QUANTITY[v.plan]) return err(v.plan === 'yearly' ? 'عدد السنوات من 1 إلى 5' : 'عدد الأشهر من 1 إلى 12', 400);
    if (!(await adminUser(v.userId))) return err('مدير المقصف غير موجود', 404);
    const today = keyDate().day;
    const moved = await moveEnd(v.userId, actor, (paidUntil) => extension(paidUntil, today, v.plan, v.quantity).end);
    if (!moved.ok) return err('تغيّر الاشتراك أثناء الحفظ. أعد المحاولة.', 409);
    await audit(actor, 'subscription-extend', 'subscription', v.userId, `${v.plan}x${v.quantity} -> ${moved.end} ${v.note || ''}`);
    return response({ok: true, paidUntil: moved.end});
  }

  if (op === 'set-end') {
    const v = z.object({userId: id, date: z.string(), note}).parse(data);
    if (!isDay(v.date)) return err('التاريخ غير صحيح', 400);
    if (!(await adminUser(v.userId))) return err('مدير المقصف غير موجود', 404);
    const moved = await moveEnd(v.userId, actor, () => v.date);
    if (!moved.ok) return err('تغيّر الاشتراك أثناء الحفظ. أعد المحاولة.', 409);
    await audit(actor, 'subscription-set-end', 'subscription', v.userId, `${v.date} ${v.note || ''}`);
    return response({ok: true, paidUntil: v.date});
  }

  if (op === 'set-exempt') {
    const v = z.object({userId: id, exempt: z.boolean(), note}).parse(data);
    if (!(await adminUser(v.userId))) return err('مدير المقصف غير موجود', 404);
    await db().prepare('INSERT OR IGNORE INTO fushati_subscriptions(user_id,updated_at,updated_by) VALUES(?,?,?)').bind(v.userId, now(), actor).run();
    await db().prepare('UPDATE fushati_subscriptions SET exempt=?,note=?,updated_at=?,updated_by=? WHERE user_id=?').bind(v.exempt ? 1 : 0, v.note || '', now(), actor, v.userId).run();
    await audit(actor, 'subscription-exempt', 'subscription', v.userId, `${v.exempt ? 'exempt' : 'charged'} ${v.note || ''}`);
    return response({ok: true});
  }

  return err('عملية غير معروفة', 400);
}

export async function POST(req: Request) {
  const me = await current();
  if (!me) return err('يرجى تسجيل الدخول', 401);
  if (me.role !== 'main_admin' && me.role !== 'fushati_admin') return err('الاشتراك لمدير المقصف ومدير النظام فقط', 403);
  if (!trustedBrowserOrigin(req, env.KHOTWA_PUBLIC_ORIGINS)) return err('طلب غير مسموح', 403);
  const type = req.headers.get('content-type') || '';
  if (type.startsWith('multipart/form-data')) return pay(req, me);
  if (!type.startsWith('application/json')) return err('طلب غير مسموح', 403);
  if (me.role !== 'main_admin') return err('لمدير النظام فقط', 403);
  try {
    const raw = await req.text();
    if (raw.length > 4000) return err('الطلب أكبر من المسموح', 413);
    const body = z.object({op: z.string().min(1).max(40), data: z.unknown()}).parse(JSON.parse(raw));
    return await operate(body.op, body.data, me);
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) return err('المدخلات غير صحيحة: تحقق من الحقول المطلوبة', 400);
    console.error('fushati_subscription_failed', error instanceof Error ? error.name : 'unknown');
    return err('تعذرت العملية؛ تأكد من تطبيق الترحيل 0035', 503);
  }
}
