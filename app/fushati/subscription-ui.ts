// What the cafeteria administrator reads about his subscription: the wording for each state, dates and money.
// Pure functions, so scripts/test-cafeteria-subscription.mjs can load this file on its own. Type imports only.
import type {Plan, SubscriptionStatus} from '../../lib/fushati/subscription';

export type Language = 'ar' | 'en';
export type Line = {title: string; detail: string};

export const money = (minor: number): string => new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format((Number(minor) || 0) / 100);

/** "28 November 2026" / «28 نوفمبر 2026», with Latin digits as everywhere else. A day that is not a real date gives ''. */
export function formatDay(day: string, language: Language): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) return '';
  return date.toLocaleDateString(language === 'en' ? 'en-GB' : 'ar-SA-u-ca-gregory-nu-latn', {timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric'});
}

/** 1 → "يوم واحد", 2 → "يومان", 5 → "5 أيام", 15 → "15 يوماً"; "1 day" / "5 days". */
export function daysText(count: number, language: Language): string {
  const n = Math.max(0, Math.trunc(count));
  if (language === 'en') return `${n} ${n === 1 ? 'day' : 'days'}`;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  return n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوماً`;
}

export const planLabel = (plan: string, language: Language): string => (plan === 'yearly' ? (language === 'en' ? 'Yearly' : 'سنوي') : language === 'en' ? 'Monthly' : 'شهري');

/** "3 months" / «3 أشهر», "1 year" / «سنة واحدة». */
export function lengthText(plan: Plan | string, quantity: number, language: Language): string {
  const n = Math.max(1, Math.trunc(quantity));
  if (language === 'en') return plan === 'yearly' ? `${n} ${n === 1 ? 'year' : 'years'}` : `${n} ${n === 1 ? 'month' : 'months'}`;
  if (plan === 'yearly') return n === 1 ? 'سنة واحدة' : n === 2 ? 'سنتان' : n <= 10 ? `${n} سنوات` : `${n} سنة`;
  return n === 1 ? 'شهر واحد' : n === 2 ? 'شهران' : n <= 10 ? `${n} أشهر` : `${n} شهراً`;
}

export const paymentStatusLabel = (status: string, language: Language): string => {
  if (status === 'approved') return language === 'en' ? 'Approved' : 'معتمد';
  if (status === 'rejected') return language === 'en' ? 'Rejected' : 'مرفوض';
  return language === 'en' ? 'Under review' : 'قيد المراجعة';
};

/** The words for the reminder bar and the plan card. '' for the states that show nothing. */
export function statusLine(status: Pick<SubscriptionStatus, 'state' | 'paidUntil' | 'daysLeft' | 'daysOver' | 'graceLeft'>, language: Language): Line {
  const en = language === 'en';
  const date = formatDay(status.paidUntil, language);
  switch (status.state) {
    case 'none':
      return {
        title: en ? 'No active subscription' : 'لا يوجد اشتراك فعّال',
        detail: en ? 'Subscribe monthly or yearly by bank transfer. The system administrator approves it after checking the bank.' : 'اشترك شهرياً أو سنوياً بحوالة بنكية، ويعتمدها مدير النظام بعد التحقق من البنك.',
      };
    case 'active':
      return {
        title: en ? 'Your subscription is active' : 'اشتراكك فعّال',
        detail: en ? `It runs until ${date} (${daysText(status.daysLeft ?? 0, language)} left).` : `يستمر حتى ${date} (المتبقي ${daysText(status.daysLeft ?? 0, language)}).`,
      };
    case 'ending': {
      const left = status.daysLeft ?? 0;
      return {
        title: left === 0 ? (en ? 'Your subscription ends today' : 'ينتهي اشتراكك اليوم') : en ? `Your subscription ends in ${daysText(left, language)}` : `ينتهي اشتراكك خلال ${daysText(left, language)}`,
        detail: en ? `The last covered day is ${date}. Please renew before then.` : `آخر يوم مغطّى هو ${date}. يرجى التجديد قبل ذلك.`,
      };
    }
    case 'grace': {
      const left = status.graceLeft ?? 0;
      return {
        title: en ? 'Your subscription has ended: grace period' : 'انتهى اشتراكك: أنت في فترة السماح',
        detail: en
          ? `It ended on ${date}. ${left === 0 ? 'Today is the last day of the grace period.' : `${daysText(left, language)} of the grace period are left.`} Please renew.`
          : `انتهى في ${date}. ${left === 0 ? 'اليوم هو آخر يوم في فترة السماح.' : `المتبقي من فترة السماح ${daysText(left, language)}.`} يرجى التجديد.`,
      };
    }
    case 'expired':
      return {
        title: en ? 'Your subscription has ended' : 'انتهى اشتراكك',
        detail: en ? `It ended on ${date}, ${daysText(status.daysOver ?? 0, language)} ago, and the grace period is over. Please renew.` : `انتهى في ${date} منذ ${daysText(status.daysOver ?? 0, language)} وانتهت فترة السماح. يرجى التجديد.`,
      };
    case 'exempt':
      return {title: en ? 'Your account is exempt from the subscription' : 'حسابك معفى من الاشتراك', detail: en ? 'You do not need to pay anything.' : 'لا يلزمك دفع أي مبلغ.'};
    default:
      return {title: '', detail: ''};
  }
}

/** The short label shown in the administrators table. */
export function stateLabel(state: string, language: Language): string {
  const en = language === 'en';
  const labels: Record<string, [string, string]> = {
    off: ['غير مفعّل', 'Not enabled'],
    exempt: ['معفى', 'Exempt'],
    none: ['بلا اشتراك', 'No subscription'],
    active: ['فعّال', 'Active'],
    ending: ['ينتهي قريباً', 'Ending soon'],
    grace: ['فترة السماح', 'Grace period'],
    expired: ['منتهٍ', 'Expired'],
  };
  const pair = labels[state] ?? labels.off;
  return en ? pair[1] : pair[0];
}
