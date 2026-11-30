// Notifications and announcements: the rules, with no database and no imports (so scripts can load this file on its own).
//
//   student       Student Affairs -> the parent of one student, by category, with full details inside the app
//   announcement  the system administrator -> many accounts (everyone, or chosen roles and schools)

export const STUDENT_CATEGORIES = ['attendance', 'late', 'exit', 'behavior', 'academic', 'health', 'meeting', 'activity', 'commend', 'general'] as const;
export const ANNOUNCEMENT_CATEGORIES = ['announcement', 'alert', 'event', 'update', 'ad'] as const;
export type StudentCategory = (typeof STUDENT_CATEGORIES)[number];
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];
export type Kind = 'student' | 'announcement';
export type Priority = 'normal' | 'important';

/** Every role that has an inbox. The system administrator reads announcements he sent but is not in any audience. */
export const AUDIENCE_ROLES = ['parent', 'manager', 'deputy', 'fushati_admin', 'fushati_agent'] as const;
export type AudienceRole = (typeof AUDIENCE_ROLES)[number];
/** Roles that belong to one school (or several, for a parent). The cafeteria roles belong to no school. */
const SCHOOL_ROLES: readonly string[] = ['parent', 'manager', 'deputy'];

export const LIMITS = {title: {min: 3, max: 120}, body: {min: 3, max: 4000}, students: 150, perDay: 600, schools: 300, previewChars: 160, inbox: 100, daysBack: 120} as const;

export const CATEGORY_LABELS: Record<string, {ar: string; en: string}> = {
  attendance: {ar: 'الحضور والغياب', en: 'Attendance'},
  late: {ar: 'التأخر', en: 'Lateness'},
  exit: {ar: 'الاستئذان والانصراف', en: 'Early exit'},
  behavior: {ar: 'السلوك والانضباط', en: 'Behaviour'},
  academic: {ar: 'المستوى الدراسي', en: 'Academic'},
  health: {ar: 'الصحة والسلامة', en: 'Health and safety'},
  meeting: {ar: 'دعوة لمراجعة المدرسة', en: 'Invitation to the school'},
  activity: {ar: 'الأنشطة والرحلات', en: 'Activities and trips'},
  commend: {ar: 'شكر وتشجيع', en: 'Praise'},
  general: {ar: 'عام', en: 'General'},
  announcement: {ar: 'إعلان', en: 'Announcement'},
  alert: {ar: 'تنبيه مهم', en: 'Alert'},
  event: {ar: 'فعالية', en: 'Event'},
  update: {ar: 'تحديث', en: 'Update'},
  ad: {ar: 'إعلان ترويجي', en: 'Promotion'},
};
export const ROLE_LABELS: Record<string, {ar: string; en: string}> = {
  parent: {ar: 'أولياء الأمور', en: 'Parents'},
  manager: {ar: 'مديرو المدارس', en: 'School managers'},
  deputy: {ar: 'وكلاء شؤون الطلاب', en: 'Student Affairs agents'},
  fushati_admin: {ar: 'مديرو المقاصف', en: 'Cafeteria administrators'},
  fushati_agent: {ar: 'موظفو المقاصف', en: 'Cafeteria agents'},
};

export const isKind = (value: unknown): value is Kind => value === 'student' || value === 'announcement';
export const isPriority = (value: unknown): value is Priority => value === 'normal' || value === 'important';
export const categoriesFor = (kind: Kind): readonly string[] => (kind === 'student' ? STUDENT_CATEGORIES : ANNOUNCEMENT_CATEGORIES);
export const isCategory = (kind: Kind, value: unknown): boolean => typeof value === 'string' && categoriesFor(kind).includes(value);
export const isAudienceRole = (value: unknown): value is AudienceRole => typeof value === 'string' && (AUDIENCE_ROLES as readonly string[]).includes(value);

/** Plain text only: control characters go, line breaks stay, runs of blank lines collapse, ends are trimmed. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

export type Draft = {title: string; body: string};
/** null when the text is acceptable, otherwise which part is wrong. */
export function draftProblem(draft: Draft): 'title' | 'body' | null {
  if (draft.title.length < LIMITS.title.min || draft.title.length > LIMITS.title.max) return 'title';
  if (draft.body.length < LIMITS.body.min || draft.body.length > LIMITS.body.max) return 'body';
  return null;
}

/** The first characters of the body for the inbox list (one line, no more than previewChars). */
export function preview(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  return flat.length > LIMITS.previewChars ? `${flat.slice(0, LIMITS.previewChars - 1).trimEnd()}…` : flat;
}

export type Audience = {roles: string[]; schools: string[]};
export type Principal = {role: string; schools: readonly string[]};

/** Parse the stored JSON of an audience column to a clean list of strings. */
export function parseList(raw: unknown, max = LIMITS.schools): string[] {
  try {
    const value = JSON.parse(typeof raw === 'string' ? raw : '[]');
    return Array.isArray(value) ? [...new Set(value.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80))].slice(0, max) : [];
  } catch {
    return [];
  }
}

/**
 * Does an announcement reach this account? The role must be listed. When schools are listed the account must belong to one
 * of them; the cafeteria roles belong to no school, so a school list never excludes them.
 */
export function audienceMatches(audience: Audience, principal: Principal): boolean {
  if (!audience.roles.includes(principal.role)) return false;
  if (!audience.schools.length) return true;
  if (!SCHOOL_ROLES.includes(principal.role)) return true;
  return principal.schools.some((school) => audience.schools.includes(school));
}

/** A day (YYYY-MM-DD) that is a real date, or ''. */
export function cleanDay(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : '';
}

/** Still visible? An announcement with an end day is shown through that day (Saudi time). */
export function notExpired(expiresAt: string, today: string): boolean {
  return !expiresAt || expiresAt >= today;
}

/** Saudi Arabia day (UTC+3, no daylight saving) of an instant. */
export function saudiDay(instant: Date = new Date()): string {
  return new Date(instant.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}

/** The recipient key of a parent: what the gateway signs as his user id. */
export const parentKey = (phone: string): string => `parent:${phone}`;
