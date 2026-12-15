// What a parent tells the school about a child: emergency contacts and notes (the rules, with no database). Imports only lib/plain-text.ts (which has
// none of its own), so scripts can load this file on their own.
//
//   Emergency contacts: the mother, the father and other family members the school may call, up to six a child, each with a name, how they are
//   related and a phone number. A contact can be added for several of the parent's children at once.
//   Notes: health, allergy, diet, mental or learning needs, social or family circumstances, or anything else, up to 20 a child. Student Affairs always
//   reads them; the cafeteria's agent reads a note only when the parent ticked «share with the cafeteria» on that note.
//
// docs/FAMILY-INFO.md describes the screens; drizzle/0051_family_info.sql the tables.

import {cleanPlainText} from './plain-text.ts';

export const CONTACT_RELATIONS = ['father', 'mother', 'brother', 'sister', 'grandfather', 'grandmother', 'uncle', 'aunt', 'driver', 'other'] as const;
export type ContactRelation = (typeof CONTACT_RELATIONS)[number];
export const isContactRelation = (value: unknown): value is ContactRelation => typeof value === 'string' && (CONTACT_RELATIONS as readonly string[]).includes(value);

export const RELATION_LABELS: Record<ContactRelation, {ar: string; en: string}> = {
  father: {ar: 'الأب', en: 'Father'}, mother: {ar: 'الأم', en: 'Mother'}, brother: {ar: 'الأخ', en: 'Brother'}, sister: {ar: 'الأخت', en: 'Sister'},
  grandfather: {ar: 'الجد', en: 'Grandfather'}, grandmother: {ar: 'الجدة', en: 'Grandmother'}, uncle: {ar: 'العم أو الخال', en: 'Uncle'},
  aunt: {ar: 'العمة أو الخالة', en: 'Aunt'}, driver: {ar: 'السائق', en: 'Driver'}, other: {ar: 'قريب آخر', en: 'Another relative'},
};

export const NOTE_CATEGORIES = ['health', 'allergy', 'diet', 'mental', 'learning', 'social', 'family', 'other'] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];
export const isNoteCategory = (value: unknown): value is NoteCategory => typeof value === 'string' && (NOTE_CATEGORIES as readonly string[]).includes(value);

export const CATEGORY_LABELS: Record<NoteCategory, {ar: string; en: string}> = {
  health: {ar: 'حالة صحية', en: 'Health condition'}, allergy: {ar: 'حساسية', en: 'Allergy'}, diet: {ar: 'نظام غذائي', en: 'Diet'},
  mental: {ar: 'حالة نفسية', en: 'Mental health'}, learning: {ar: 'احتياج تعليمي', en: 'Learning need'}, social: {ar: 'ظرف اجتماعي', en: 'Social circumstance'},
  family: {ar: 'ظرف أسري', en: 'Family circumstance'}, other: {ar: 'أخرى', en: 'Other'},
};

/** The categories a food counter needs to know about: they start with «share with the cafeteria» ticked (the parent can untick). */
export const FOOD_CATEGORIES: readonly NoteCategory[] = ['allergy', 'diet'];

export const FAMILY_LIMITS = {
  contactsPerChild: 6,
  notesPerChild: 20,
  /** Children one add may reach (the parent's own children, any school). */
  childrenPerAdd: 10,
  name: {min: 2, max: 60},
  relationText: {min: 2, max: 30},
  note: {min: 3, max: 1000},
  /** Rows one parent may add in a day, over all children. */
  perParentPerDay: 60,
  list: 400,
} as const;

/**
 * A phone number for an emergency contact: digits only (Arabic-Indic digits are read), 8 to 15 of them, with a leading + or 00 for a number from
 * abroad. Spaces, dashes and brackets are dropped. A Saudi mobile («05…») stays as typed.
 */
export function contactPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const latin = value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  const plus = /^\s*(\+|00)/.test(latin);
  const digits = latin.replace(/^\s*(\+|00)/, '').replace(/[\s\-().]/g, '');
  if (!/^\d{8,15}$/.test(digits)) return null;
  return (plus ? '+' : '') + digits;
}

export type ContactInput = {name: string; relation: ContactRelation; relationText: string; phone: string};
export function contactInput(body: Record<string, unknown>): {ok: true; value: ContactInput} | {ok: false; problem: string} {
  const name = cleanPlainText(body.name, FAMILY_LIMITS.name.max + 1);
  if (name.length < FAMILY_LIMITS.name.min || name.length > FAMILY_LIMITS.name.max) return {ok: false, problem: 'contact_name'};
  if (!isContactRelation(body.relation)) return {ok: false, problem: 'relation'};
  const relationText = body.relation === 'other' ? cleanPlainText(body.relationText, FAMILY_LIMITS.relationText.max + 1) : '';
  if (body.relation === 'other' && (relationText.length < FAMILY_LIMITS.relationText.min || relationText.length > FAMILY_LIMITS.relationText.max)) return {ok: false, problem: 'relation_text'};
  const phone = contactPhone(body.phone);
  if (!phone) return {ok: false, problem: 'contact_phone'};
  return {ok: true, value: {name, relation: body.relation, relationText, phone}};
}

export type NoteInput = {category: NoteCategory; text: string; share: boolean};
export function noteInput(body: Record<string, unknown>): {ok: true; value: NoteInput} | {ok: false; problem: string} {
  if (!isNoteCategory(body.category)) return {ok: false, problem: 'category'};
  const text = cleanPlainText(body.text, FAMILY_LIMITS.note.max + 1);
  if (text.length < FAMILY_LIMITS.note.min) return {ok: false, problem: 'note_short'};
  if (text.length > FAMILY_LIMITS.note.max) return {ok: false, problem: 'note_long'};
  if (body.share !== undefined && typeof body.share !== 'boolean') return {ok: false, problem: 'share'};
  return {ok: true, value: {category: body.category, text, share: body.share === true}};
}

export const FAMILY_PROBLEMS: Record<string, string> = {
  contact_name: `اكتب اسم جهة الاتصال (من ${FAMILY_LIMITS.name.min} إلى ${FAMILY_LIMITS.name.max} حرفًا)`,
  relation: 'اختر صلة القرابة',
  relation_text: 'اكتب صلة القرابة عند اختيار «قريب آخر»',
  contact_phone: 'اكتب رقم جوال أو هاتف صحيحًا (من 8 إلى 15 رقمًا)',
  category: 'اختر نوع الملاحظة',
  note_short: `اكتب الملاحظة (ثلاثة أحرف على الأقل)`,
  note_long: `الملاحظة أطول من ${FAMILY_LIMITS.note.max} حرفًا`,
  share: 'طلب غير صحيح',
  children: 'اختر ابنًا واحدًا على الأقل من أبنائك',
  child: 'اختر أحد أبنائك',
  duplicate: 'هذا الرقم مضاف لهذا الابن من قبل',
  contacts_full: `لكل طالب ${FAMILY_LIMITS.contactsPerChild} جهات اتصال على الأكثر. احذف إحداها أولًا`,
  notes_full: `لكل طالب ${FAMILY_LIMITS.notesPerChild} ملاحظة على الأكثر. احذف إحداها أولًا`,
  limit: 'تجاوزت الحد اليومي. حاول غدًا أو تواصل مع المدرسة',
  not_found: 'العنصر غير موجود',
};

export type ContactRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string; name: string;
  relation: string; relation_text: string; phone: string; created_at: string; updated_at: string;
};
export type NoteRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string; category: string;
  note: string; share_cafeteria: number; seen_at: string; seen_by_name: string; created_at: string; updated_at: string;
};

/** What the parent is shown of a contact: the one he wrote (his own account phone is not in it). */
export function parentContactView(row: ContactRow) {
  return {id: row.id, schoolId: row.school_id, studentId: row.student_id, name: row.name, relation: row.relation, relationText: row.relation_text, phone: row.phone, updatedAt: row.updated_at};
}
export function parentNoteView(row: NoteRow) {
  return {id: row.id, schoolId: row.school_id, studentId: row.student_id, category: row.category, text: row.note, share: row.share_cafeteria === 1, seen: Boolean(row.seen_at), updatedAt: row.updated_at};
}
/** What Student Affairs is shown of a contact: the number to call. The parent's own account phone is not part of it (the student's record has it). */
export function staffContactView(row: ContactRow) {
  return {id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, name: row.name, relation: row.relation, relationText: row.relation_text, phone: row.phone, updatedAt: row.updated_at};
}
export function staffNoteView(row: NoteRow) {
  return {id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, category: row.category, text: row.note, share: row.share_cafeteria === 1, seen: Boolean(row.seen_at), seenBy: row.seen_by_name, createdAt: row.created_at, updatedAt: row.updated_at};
}
/** What the cafeteria's agent is shown at the counter: the kind and the words of the notes the parent shared, and nothing else about them. */
export function cafeteriaNoteView(row: Pick<NoteRow, 'category' | 'note' | 'share_cafeteria'>) {
  return {category: row.category, label: CATEGORY_LABELS[row.category as NoteCategory]?.ar ?? '', text: row.note};
}
