// What a parent adds to the Parent Portal about the family (the rules, with no database). Imports only lib/plain-text.ts (which has none of its own), so
// scripts can load this file on their own.
//
//   The family's situation and custody («الحالة الاجتماعية وصك الحضانة»): one record a child. The parent says whether the parents live together, are
//   divorced, separated or one has died, who holds custody or guardianship, writes the deed's details, who may or may not collect the child, and attaches
//   the deed (a PDF or JPG). Student Affairs checks it against the deed and marks it verified, or sends it back with what is missing. A parent who changes
//   the record makes it new again.
//   Files: a medical report on a note, the deed on the custody record, a photo on a complaint. One PDF or JPG of at most 2 MB each, up to three to a subject.
//   The ideas box («الأفكار والاقتراحات»): an idea or a request to talk to the school, about the school, its transport, its cafeteria, its activities or
//   communication. Student Affairs replies and says whether it is being looked at, adopted or declined.
//
// docs/FAMILY-PORTAL.md describes the screens; drizzle/0059_family_portal.sql the tables.

import {cleanPlainText} from './plain-text.ts';

export const PARENTS_STATUSES = ['together', 'divorced', 'separated', 'widowed', 'other'] as const;
export type ParentsStatus = (typeof PARENTS_STATUSES)[number];
export const isParentsStatus = (value: unknown): value is ParentsStatus => typeof value === 'string' && (PARENTS_STATUSES as readonly string[]).includes(value);
export const PARENTS_LABELS: Record<ParentsStatus, {ar: string; en: string}> = {
  together: {ar: 'الوالدان معًا', en: 'Parents live together'}, divorced: {ar: 'منفصلان (طلاق)', en: 'Divorced'}, separated: {ar: 'منفصلان (دون طلاق)', en: 'Separated'},
  widowed: {ar: 'أحد الوالدين متوفى', en: 'One parent has died'}, other: {ar: 'حالة أخرى', en: 'Another situation'},
};

export const CUSTODY_HOLDERS = ['both', 'mother', 'father', 'guardian'] as const;
export type CustodyHolder = (typeof CUSTODY_HOLDERS)[number];
export const isCustodyHolder = (value: unknown): value is CustodyHolder => typeof value === 'string' && (CUSTODY_HOLDERS as readonly string[]).includes(value);
export const CUSTODY_LABELS: Record<CustodyHolder, {ar: string; en: string}> = {
  both: {ar: 'الأب والأم معًا', en: 'Father and mother together'}, mother: {ar: 'الأم', en: 'The mother'}, father: {ar: 'الأب', en: 'The father'},
  guardian: {ar: 'وصيّ أو ولي آخر', en: 'A guardian or another carer'},
};

export const REVIEW_STATUSES = ['submitted', 'verified', 'needs_changes'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const isReviewStatus = (value: unknown): value is ReviewStatus => typeof value === 'string' && (REVIEW_STATUSES as readonly string[]).includes(value);
export const REVIEW_LABELS: Record<ReviewStatus, {ar: string; en: string}> = {
  submitted: {ar: 'بانتظار مراجعة المدرسة', en: 'Waiting for the school'}, verified: {ar: 'تم التحقق', en: 'Verified'}, needs_changes: {ar: 'مطلوب تعديل', en: 'Needs changes'},
};

export const FILE_SUBJECTS = ['note', 'custody', 'complaint'] as const;
export type FileSubject = (typeof FILE_SUBJECTS)[number];
export const isFileSubject = (value: unknown): value is FileSubject => typeof value === 'string' && (FILE_SUBJECTS as readonly string[]).includes(value);
/** The table of each subject, a constant of this file (never request data) so it can sit in SQL text. */
export const SUBJECT_TABLES: Record<FileSubject, 'khotwa_parent_notes' | 'khotwa_family_status' | 'khotwa_complaints'> = {
  note: 'khotwa_parent_notes', custody: 'khotwa_family_status', complaint: 'khotwa_complaints',
};

export const IDEA_AREAS = ['school', 'transport', 'cafeteria', 'activities', 'communication', 'other'] as const;
export type IdeaArea = (typeof IDEA_AREAS)[number];
export const isIdeaArea = (value: unknown): value is IdeaArea => typeof value === 'string' && (IDEA_AREAS as readonly string[]).includes(value);
export const AREA_LABELS: Record<IdeaArea, {ar: string; en: string}> = {
  school: {ar: 'المدرسة والدراسة', en: 'School and lessons'}, transport: {ar: 'النقل المدرسي', en: 'School transport'}, cafeteria: {ar: 'المقصف', en: 'Cafeteria'},
  activities: {ar: 'الأنشطة والرحلات', en: 'Activities and trips'}, communication: {ar: 'طلب تواصل مع المدرسة', en: 'A request to talk to the school'}, other: {ar: 'أخرى', en: 'Other'},
};

export const IDEA_STATUSES = ['new', 'review', 'adopted', 'declined'] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export const isIdeaStatus = (value: unknown): value is IdeaStatus => typeof value === 'string' && (IDEA_STATUSES as readonly string[]).includes(value);
export const IDEA_STATUS_LABELS: Record<IdeaStatus, {ar: string; en: string}> = {
  new: {ar: 'وصلت للمدرسة', en: 'Sent to the school'}, review: {ar: 'قيد الدراسة', en: 'Being looked at'}, adopted: {ar: 'تم اعتمادها', en: 'Adopted'}, declined: {ar: 'لم تُعتمد', en: 'Not adopted'},
};

export const FAMILY_PORTAL_LIMITS = {
  guardianName: {min: 2, max: 60},
  deedNote: {max: 200},
  pickupRule: {max: 500},
  reviewNote: {min: 3, max: 300},
  /** One PDF or JPG of at most 2 MB (the same as the absence excuse). */
  fileBytes: 2 * 1024 * 1024,
  filesPerSubject: 3,
  /** Files one parent may attach in a day, over all subjects. */
  filesPerParentPerDay: 30,
  idea: {title: {min: 3, max: 80}, details: {min: 10, max: 1500}, reply: {min: 2, max: 1000}},
  /** Times one parent may save the custody record in a day. */
  statusSavesPerParentPerDay: 20,
  /** Ideas one parent may send in a day. */
  ideasPerParentPerDay: 5,
  /** Ideas of one child that the school has not looked at yet. */
  newIdeasPerChild: 10,
  list: 300,
} as const;

/** The two kinds of file an attachment may be, read from the file's own first bytes by the route. */
export const FAMILY_FILE_TYPES = ['application/pdf', 'image/jpeg'] as const;
/** What is wrong with a chosen attachment, or null: its size first (cheap), then its type. */
export function familyFileProblem(mime: string, size: number): 'no_file' | 'file_big' | 'file_type' | null {
  if (!size) return 'no_file';
  if (size > FAMILY_PORTAL_LIMITS.fileBytes) return 'file_big';
  return (FAMILY_FILE_TYPES as readonly string[]).includes(mime) ? null : 'file_type';
}
/** The key of a stored file: under the school and the subject, with a random part nobody can guess. */
export const familyFileKey = (schoolId: string, kind: FileSubject, subjectId: string, random: string): string => `family-files/${schoolId}/${kind}/${subjectId}/${random}`;

export type StatusInput = {parentsStatus: ParentsStatus; custody: CustodyHolder; guardianName: string; deedNote: string; pickupRule: string};
/**
 * The family's situation and custody as the parent wrote it. A guardian has to be named; for the others the name is dropped. The deed's details and
 * the pick-up rule are optional plain text (the pick-up rule may keep line breaks: one person to a line).
 */
export function statusInput(body: Record<string, unknown>): {ok: true; value: StatusInput} | {ok: false; problem: string} {
  if (!isParentsStatus(body.parentsStatus)) return {ok: false, problem: 'parents_status'};
  if (!isCustodyHolder(body.custody)) return {ok: false, problem: 'custody'};
  const limits = FAMILY_PORTAL_LIMITS;
  let guardianName = '';
  if (body.custody === 'guardian') {
    guardianName = cleanPlainText(body.guardianName, limits.guardianName.max + 1).replace(/\s*\n+\s*/g, ' ');
    if (guardianName.length < limits.guardianName.min || guardianName.length > limits.guardianName.max) return {ok: false, problem: 'guardian_name'};
  }
  const deedNote = cleanPlainText(body.deedNote, limits.deedNote.max + 1).replace(/\s*\n+\s*/g, ' ');
  if (deedNote.length > limits.deedNote.max) return {ok: false, problem: 'deed_note'};
  const pickupRule = cleanPlainText(body.pickupRule, limits.pickupRule.max + 1);
  if (pickupRule.length > limits.pickupRule.max) return {ok: false, problem: 'pickup_rule'};
  return {ok: true, value: {parentsStatus: body.parentsStatus, custody: body.custody, guardianName, deedNote, pickupRule}};
}

/** Student Affairs' decision on a record: verified, or sent back with what is missing (the note is then required). */
export function reviewInput(body: Record<string, unknown>): {ok: true; status: 'verified' | 'needs_changes'; note: string} | {ok: false; problem: string} {
  if (body.status !== 'verified' && body.status !== 'needs_changes') return {ok: false, problem: 'review_status'};
  const note = cleanPlainText(body.note, FAMILY_PORTAL_LIMITS.reviewNote.max + 1);
  if (note.length > FAMILY_PORTAL_LIMITS.reviewNote.max) return {ok: false, problem: 'review_note_long'};
  if (body.status === 'needs_changes' && note.length < FAMILY_PORTAL_LIMITS.reviewNote.min) return {ok: false, problem: 'review_note'};
  return {ok: true, status: body.status, note};
}

export type IdeaInput = {area: IdeaArea; title: string; details: string};
export function ideaInput(body: Record<string, unknown>): {ok: true; value: IdeaInput} | {ok: false; problem: string} {
  if (!isIdeaArea(body.area)) return {ok: false, problem: 'area'};
  const limits = FAMILY_PORTAL_LIMITS.idea;
  const title = cleanPlainText(body.title, limits.title.max + 1).replace(/\s*\n+\s*/g, ' ');
  if (title.length < limits.title.min) return {ok: false, problem: 'title_short'};
  if (title.length > limits.title.max) return {ok: false, problem: 'title_long'};
  const details = cleanPlainText(body.details, limits.details.max + 1);
  if (details.length < limits.details.min) return {ok: false, problem: 'idea_short'};
  if (details.length > limits.details.max) return {ok: false, problem: 'idea_long'};
  return {ok: true, value: {area: body.area, title, details}};
}

/** The school's answer to an idea: the words, and what became of it (looked at, adopted or declined; looked at when it does not say). */
export function ideaReplyInput(body: Record<string, unknown>): {ok: true; reply: string; status: Exclude<IdeaStatus, 'new'>} | {ok: false; problem: string} {
  const limits = FAMILY_PORTAL_LIMITS.idea.reply;
  const reply = cleanPlainText(body.reply, limits.max + 1);
  if (reply.length < limits.min) return {ok: false, problem: 'reply_short'};
  if (reply.length > limits.max) return {ok: false, problem: 'reply_long'};
  const wanted = body.status === undefined || body.status === null || body.status === '' ? 'review' : body.status;
  if (wanted !== 'review' && wanted !== 'adopted' && wanted !== 'declined') return {ok: false, problem: 'idea_status'};
  return {ok: true, reply, status: wanted};
}

export const FAMILY_PORTAL_PROBLEMS: Record<string, string> = {
  parents_status: 'اختر حالة الوالدين',
  custody: 'اختر من يملك الحضانة أو الولاية',
  guardian_name: `اكتب اسم الوصيّ أو الولي (من ${FAMILY_PORTAL_LIMITS.guardianName.min} إلى ${FAMILY_PORTAL_LIMITS.guardianName.max} حرفًا)`,
  deed_note: `بيانات الصك أطول من ${FAMILY_PORTAL_LIMITS.deedNote.max} حرفًا`,
  pickup_rule: `ملاحظة الاستلام أطول من ${FAMILY_PORTAL_LIMITS.pickupRule.max} حرفًا`,
  review_status: 'اختر القرار: تم التحقق أو مطلوب تعديل',
  review_note: 'اكتب للأسرة ما المطلوب تعديله',
  review_note_long: `الملاحظة أطول من ${FAMILY_PORTAL_LIMITS.reviewNote.max} حرفًا`,
  area: 'اختر موضوع الفكرة',
  title_short: `اكتب عنوانًا (${FAMILY_PORTAL_LIMITS.idea.title.min} أحرف على الأقل)`,
  title_long: `العنوان أطول من ${FAMILY_PORTAL_LIMITS.idea.title.max} حرفًا`,
  idea_short: `اشرح فكرتك (${FAMILY_PORTAL_LIMITS.idea.details.min} أحرف على الأقل)`,
  idea_long: `الشرح أطول من ${FAMILY_PORTAL_LIMITS.idea.details.max} حرفًا`,
  reply_short: 'اكتب الرد',
  reply_long: `الرد أطول من ${FAMILY_PORTAL_LIMITS.idea.reply.max} حرفًا`,
  idea_status: 'حالة غير صحيحة',
  idea_new_full: `لهذا الطالب ${FAMILY_PORTAL_LIMITS.newIdeasPerChild} أفكار لم تنظر فيها المدرسة بعد. انتظر الرد أو احذف إحداها`,
  idea_answered: 'نظرت المدرسة في هذه الفكرة، فلا يمكن حذفها',
  child: 'اختر أحد أبنائك',
  subject: 'اختر ما تريد إرفاق الملف به',
  no_file: 'اختر ملفًا',
  file_big: 'الملف أكبر من 2 ميغابايت',
  file_type: 'الملف يجب أن يكون PDF أو صورة JPG',
  files_full: `يمكن إرفاق ${FAMILY_PORTAL_LIMITS.filesPerSubject} ملفات على الأكثر. احذف ملفًا أولًا`,
  files_off: 'رفع الملفات غير متاح الآن',
  finished: 'لا يمكن إضافة مرفق هنا الآن',
  limit: 'تجاوزت الحد اليومي. حاول غدًا أو تواصل مع المدرسة',
  not_found: 'العنصر غير موجود',
};

export type StatusRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string; parents_status: string; custody: string;
  guardian_name: string; deed_note: string; pickup_rule: string; review_status: string; review_note: string; reviewed_by_name: string; reviewed_at: string;
  seen_at: string; created_at: string; updated_at: string;
};
export type FileRow = {
  id: string; school_id: string; student_id: string; parent_phone: string; subject_kind: string; subject_id: string; file_key: string; file_name: string; file_mime: string;
  file_size: number; created_at: string;
};
export type IdeaRow = {
  id: string; school_id: string; student_id: string; student_name: string; grade: string; classroom: string; parent_phone: string; area: string; title: string; details: string;
  status: string; reply: string; replied_by_name: string; replied_at: string; staff_unread: number; parent_unread: number; created_at: string; updated_at: string;
};

/** What anyone is shown of a file: its name, type and size. The storage key is never part of it. */
export function fileView(row: FileRow) {
  return {id: row.id, kind: row.subject_kind, subjectId: row.subject_id, name: row.file_name, mime: row.file_mime, size: row.file_size, at: row.created_at};
}
export function parentStatusView(row: StatusRow) {
  return {
    id: row.id, schoolId: row.school_id, studentId: row.student_id, parentsStatus: row.parents_status, custody: row.custody, guardianName: row.guardian_name,
    deedNote: row.deed_note, pickupRule: row.pickup_rule, review: row.review_status, reviewNote: row.review_note, reviewedAt: row.reviewed_at, updatedAt: row.updated_at,
  };
}
/** What Student Affairs and the school manager are shown (the parent's own account phone is not part of it). */
export function staffStatusView(row: StatusRow) {
  return {
    id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, parentsStatus: row.parents_status, custody: row.custody,
    guardianName: row.guardian_name, deedNote: row.deed_note, pickupRule: row.pickup_rule, review: row.review_status, reviewNote: row.review_note,
    reviewedBy: row.reviewed_by_name, reviewedAt: row.reviewed_at, seen: Boolean(row.seen_at), updatedAt: row.updated_at,
  };
}
export function parentIdeaView(row: IdeaRow) {
  return {
    id: row.id, schoolId: row.school_id, studentId: row.student_id, area: row.area, title: row.title, details: row.details, status: row.status, reply: row.reply,
    repliedBy: row.replied_by_name, repliedAt: row.replied_at, unread: row.parent_unread === 1, createdAt: row.created_at,
  };
}
export function staffIdeaView(row: IdeaRow) {
  return {
    id: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, classroom: row.classroom, area: row.area, title: row.title, details: row.details,
    status: row.status, reply: row.reply, repliedBy: row.replied_by_name, repliedAt: row.replied_at, unread: row.staff_unread === 1, createdAt: row.created_at,
  };
}
