import type {Tone} from '../ui/kx';
import {CATEGORY_LABELS} from '../../lib/notifications';

export type Language = 'ar' | 'en';

export type InboxItem = {
  id: string; kind: 'student' | 'announcement'; category: string; priority: 'normal' | 'important'; title: string; preview: string;
  studentName: string; schoolName: string; createdAt: string; read: boolean; body?: string; expiresAt?: string;
};

/** The colour of each category. Never the only signal: the label is always written. */
export const CATEGORY_TONE: Record<string, Tone> = {
  attendance: 'blue', late: 'amber', exit: 'violet', behavior: 'red', academic: 'teal', health: 'red', meeting: 'violet', activity: 'teal', commend: 'green', general: 'slate',
  announcement: 'blue', alert: 'red', event: 'violet', update: 'teal', ad: 'amber',
};

export const categoryLabel = (category: string, language: Language): string => CATEGORY_LABELS[category]?.[language] ?? category;

/** A suggested title for each kind of notice, so Student Affairs only has to add the details. */
export const SUGGESTED_TITLE: Record<string, {ar: string; en: string}> = {
  attendance: {ar: 'إشعار حضور وغياب', en: 'Attendance notice'},
  late: {ar: 'إشعار تأخر', en: 'Late arrival notice'},
  exit: {ar: 'إشعار استئذان وخروج', en: 'Early exit notice'},
  behavior: {ar: 'إشعار سلوكي', en: 'Behaviour notice'},
  academic: {ar: 'إشعار دراسي', en: 'Academic notice'},
  health: {ar: 'إشعار صحي', en: 'Health notice'},
  meeting: {ar: 'دعوة لمراجعة المدرسة', en: 'Invitation to visit the school'},
  activity: {ar: 'إشعار نشاط', en: 'Activity notice'},
  commend: {ar: 'شكر وتقدير', en: 'Commendation'},
  general: {ar: 'إشعار من المدرسة', en: 'Notice from the school'},
};

export function formatWhen(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(language === 'en' ? 'en-GB' : 'ar-SA', {dateStyle: 'medium', timeStyle: 'short'});
}
