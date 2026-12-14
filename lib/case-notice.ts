// The in-app notice that goes with a case: Student Affairs records a case (an early leave, a late arrival, a visit…) and tells the parent.
// The same words can go by WhatsApp or into the parent's app; this says which notice category and title the app notice gets, so a parent
// who has the app is told on the phone (a push, lib/push.ts) even when the app is closed or the screen is locked. No imports on purpose:
// scripts load this file on their own, and scripts/test-case-notice.mjs checks the type names against lib/case-fields.ts.

/** The notice category (lib/notifications.ts STUDENT_CATEGORIES) for each case type (lib/case-fields.ts CASE_TYPES). */
export const NOTICE_CATEGORY_BY_CASE_TYPE: Readonly<Record<string, string>> = {
  'التأخر الصباحي': 'late',
  'الاستئذان': 'exit',
  'المخالفات السلوكية': 'behavior',
  'السلوك الإيجابي': 'commend',
  'الملاحظات': 'general',
  'التواصل مع ولي الأمر': 'general',
  'زيارة ولي الأمر': 'meeting',
  'التأخر عن دخول الحصة': 'late',
  'الوقائع والإسعافات': 'health',
};

/** The title that comes with each category (the same ones the notices screen suggests: app/inbox/inbox-ui.ts). */
export const NOTICE_TITLE_BY_CATEGORY: Readonly<Record<string, string>> = {
  late: 'إشعار تأخر',
  exit: 'إشعار استئذان وخروج',
  behavior: 'إشعار سلوكي',
  commend: 'شكر وتقدير',
  general: 'إشعار من المدرسة',
  meeting: 'دعوة لمراجعة المدرسة',
  health: 'إشعار صحي',
};

export const NOTICE_BODY_MAX = 4000;

export type CaseNotice = {category: string; title: string; body: string};

/** The app notice for a case and the message the agent wrote (the one he can also send by WhatsApp). */
export function caseNotice(caseType: string, message: string): CaseNotice {
  const category = NOTICE_CATEGORY_BY_CASE_TYPE[caseType] || 'general';
  return {category, title: NOTICE_TITLE_BY_CATEGORY[category] || NOTICE_TITLE_BY_CATEGORY.general, body: String(message ?? '').trim().slice(0, NOTICE_BODY_MAX)};
}

/** Why a send reached nobody, in words for the agent (the server's answer of POST /api/inbox send-student). */
export function caseNoticeProblem(answer: {sent?: number; withoutAccount?: number; skipped?: Array<{reason?: string}>}): 'duplicate' | 'no_phone' | 'inactive' | 'other' | null {
  if ((answer.sent ?? 0) > 0) return null;
  const reason = answer.skipped?.[0]?.reason;
  if (reason === 'duplicate') return 'duplicate';
  if (reason === 'no_phone') return 'no_phone';
  if (reason === 'inactive') return 'inactive';
  return 'other';
}
