// Student import and export rules (see docs/STUDENT-IMPORT-EXPORT.md). Pure and import-free: the screen, the route and the tests share it.

export const FIELDS = ['name', 'grade', 'classroom', 'guardian', 'phone', 'notes'] as const;
export type Field = (typeof FIELDS)[number];
export const REQUIRED_FIELDS: readonly Field[] = ['name', 'grade', 'classroom'];
export const FIELD_LABELS: Record<Field, {ar: string; en: string}> = {
  name: {ar: 'اسم الطالب', en: 'Student name'},
  grade: {ar: 'الصف', en: 'Grade'},
  classroom: {ar: 'الفصل', en: 'Class'},
  guardian: {ar: 'ولي الأمر', en: 'Guardian'},
  phone: {ar: 'جوال ولي الأمر', en: 'Guardian mobile'},
  notes: {ar: 'ملاحظات', en: 'Notes'},
};
/** The same limits the single-student form has (app/api/data/route.ts), plus how many rows one import may carry. */
export const IMPORT_LIMITS = {rows: 3000, name: 150, minName: 2, grade: 50, classroom: 50, guardian: 150, phone: 30, notes: 3000, body: 2_000_000} as const;

// ---- Text ---------------------------------------------------------------------------------------------------------------------

function withoutControls(value: string, keepBreaks: boolean): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const breaks = code === 9 || code === 10 || code === 13;
    const control = (code < 32 && !(keepBreaks && breaks)) || (code >= 127 && code <= 159);
    const invisible = (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069) || code === 0xfeff;
    if (!control && !invisible) out += char;
  }
  return out;
}
/** One line of plain text from a cell: no control or direction-override characters, white space collapsed. */
export function cleanCell(value: unknown): string {
  // The apostrophe our CSV export puts before = + - @ (so a spreadsheet cannot run a cell as a formula) is not part of the value.
  return typeof value === 'string' ? withoutControls(value.normalize('NFC'), false).replace(/\s+/g, ' ').trim().replace(/^'(?=[=+@-])/, '') : '';
}
/** Notes keep their line breaks. */
export function cleanNotes(value: unknown): string {
  if (typeof value !== 'string') return '';
  return withoutControls(value.normalize('NFC').replace(/\r\n?/g, '\n'), true).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩', PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
/** For comparing: no diacritics or tatweel, one form of alef, yeh and teh marbuta, Western digits, lower case, one space. */
export function normText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return withoutControls(value.normalize('NFKC'), false)
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}
/** Two rows are the same student when this is the same: the name, the grade and the class, compared as above. */
export const studentKey = (name: string, grade: string, classroom: string): string => `${normText(name)}|${normText(grade)}|${normText(classroom)}`;

/**
 * A mobile number as the site keeps it: Saudi numbers as 05xxxxxxxx (also when Excel has dropped the zero or the number has +966),
 * numbers of other countries as +digits. Same rules as the visitor form (lib/visits.ts); the tests compare the two.
 */
export function studentPhone(value: unknown): {phone: string; state: 'empty' | 'ok' | 'invalid'} {
  if (typeof value !== 'string' || value.trim() === '') return {phone: '', state: 'empty'};
  const digits = value.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d))).replace(/[\s()+.\-]/g, '');
  if (!/^\d+$/.test(digits)) return {phone: '', state: 'invalid'};
  const saudi = digits.replace(/^00966|^966/, '0');
  if (/^05\d{8}$/.test(saudi)) return {phone: saudi, state: 'ok'};
  if (/^5\d{8}$/.test(digits)) return {phone: `0${digits}`, state: 'ok'};
  if (digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) return {phone: `+${digits}`, state: 'ok'};
  return {phone: '', state: 'invalid'};
}

// ---- Finding the columns --------------------------------------------------------------------------------------------------------

const compact = (value: string) => normText(value).replace(/[^a-z0-9\u0600-\u06ff]+/g, '');
const EXACT: Record<Field, string[]> = {
  name: ['اسم الطالب', 'اسم الطالبة', 'الطالب', 'الطالبة', 'الاسم', 'اسم', 'اسم الطالب الرباعي', 'اسم الطالب كاملا', 'student name', 'student', 'name', 'full name', 'studentname'],
  grade: ['الصف', 'صف', 'المرحلة', 'الصف الدراسي', 'المستوى', 'المرحلة الدراسية', 'رقم الصف', 'رمز الصف', 'كود الصف', 'grade', 'level', 'class level', 'year'],
  classroom: ['الفصل', 'فصل', 'الشعبة', 'شعبة', 'رقم الفصل', 'رمز الفصل', 'رقم الشعبة', 'section', 'classroom', 'class', 'room'],
  guardian: ['ولي الأمر', 'اسم ولي الأمر', 'ولي أمر الطالب', 'اسم ولي أمر الطالب', 'الأب', 'اسم الأب', 'guardian', 'guardian name', 'parent', 'parent name', 'father'],
  phone: ['الجوال', 'جوال', 'رقم الجوال', 'جوال ولي الأمر', 'رقم جوال ولي الأمر', 'رقم ولي الأمر', 'جوال الأب', 'الهاتف', 'هاتف', 'رقم الهاتف', 'الموبايل', 'رقم التواصل', 'phone', 'mobile', 'phone number', 'mobile number', 'guardian phone', 'parent phone', 'contact'],
  notes: ['ملاحظات', 'ملاحظة', 'notes', 'note', 'comments', 'comment', 'تعليق'],
};
const EXACT_SET: Record<Field, Set<string>> = Object.fromEntries(FIELDS.map((f) => [f, new Set(EXACT[f].map(compact))])) as Record<Field, Set<string>>;
// Headings that only contain the word ("جوال ولي الأمر (للتواصل)"). The first of these that fits wins, so a phone column that mentions the guardian is a phone.
const PARTIAL: [Field, RegExp][] = [
  ['phone', /جوال|هاتف|موبايل|mobile|phone|تواصل/], ['guardian', /ولي ?(ال)?ا?مر|guardian|parent/], ['notes', /ملاحظ|notes?|comment|تعليق/],
  ['classroom', /فصل|شعب|section|classroom/], ['grade', /صف|مرحل|grade|level/], ['name', /اسم|name|طالب|student/],
];
// A student's identity or file number is not the student's name, even though its heading says "student" ("رقم الطالب" in the Noor export).
// Such a column is never taken by the loose match below; it can still be chosen by hand.
const NOT_A_NAME = /رقم (ال)?(طالب|طالبه|هويه|سجل|اقامه|جواز|قيد|ملف|مدني)|هويه|سجل مدني|\bid\b|identity|national|iqama|passport/;
export type Mapping = Record<Field, number>;
export const emptyMapping = (): Mapping => ({name: -1, grade: -1, classroom: -1, guardian: -1, phone: -1, notes: -1});

/** Which column holds which field, from one heading row. Columns that are not recognised stay unmapped. */
export function mapHeading(heading: readonly string[]): Mapping {
  const mapping = emptyMapping();
  const taken = new Set<number>();
  heading.forEach((cell, index) => {
    const key = compact(cell);
    if (!key) return;
    for (const field of FIELDS) if (mapping[field] < 0 && EXACT_SET[field].has(key)) { mapping[field] = index; taken.add(index); break; }
  });
  heading.forEach((cell, index) => {
    if (taken.has(index)) return;
    const key = normText(cell);
    if (!key || NOT_A_NAME.test(key)) return;
    for (const [field, pattern] of PARTIAL) if (mapping[field] < 0 && pattern.test(key)) { mapping[field] = index; taken.add(index); break; }
  });
  return mapping;
}
const matched = (mapping: Mapping) => FIELDS.filter((f) => mapping[f] >= 0).length;

/** Looks for the heading in the first rows (school exports start with a title). -1 when no row looks like one. */
export function findHeading(table: readonly (readonly string[])[]): {headerRow: number; mapping: Mapping} {
  let best = {headerRow: -1, mapping: emptyMapping()}, bestScore = 0;
  for (let r = 0; r < Math.min(table.length, 12); r++) {
    const mapping = mapHeading(table[r]);
    const score = matched(mapping) + (mapping.name >= 0 ? 1 : 0);
    if (mapping.name >= 0 && matched(mapping) >= 2 && score > bestScore) { best = {headerRow: r, mapping}; bestScore = score; }
  }
  return best;
}

export type RawRow = {row: number} & Record<Field, string>;
/** The rows below the heading, as the six fields. `row` is the row's place in the file (1 = first). Blank rows and repeated headings are left out. */
export function mapRows(table: readonly (readonly string[])[], headerRow: number, mapping: Mapping): RawRow[] {
  const headings = headerRow >= 0 && table[headerRow] ? new Set(FIELDS.filter((f) => mapping[f] >= 0).map((f) => compact(table[headerRow][mapping[f]] ?? ''))) : new Set<string>();
  const out: RawRow[] = [];
  for (let r = headerRow + 1; r < table.length; r++) {
    const cells = table[r];
    const row = {row: r + 1} as RawRow;
    for (const field of FIELDS) row[field] = mapping[field] >= 0 ? String(cells[mapping[field]] ?? '') : '';
    if (FIELDS.every((f) => row[f].trim() === '')) continue;
    if (headings.size && row.name && headings.has(compact(row.name)) && FIELDS.filter((f) => row[f].trim() !== '').every((f) => headings.has(compact(row[f])))) continue;
    out.push(row);
  }
  return out;
}

// ---- Checking rows --------------------------------------------------------------------------------------------------------------

export type Clean = Record<Field, string>;
export type Problem = 'name' | 'grade' | 'classroom' | 'long' | 'grade_code' | 'class_code';
export type Warning = 'phone_invalid' | 'notes_trimmed' | 'new_grade' | 'new_classroom' | 'name_elsewhere';
export const PROBLEM_TEXT: Record<Problem, {ar: string; en: string}> = {
  name: {ar: 'اسم الطالب ناقص (حرفان على الأقل)', en: 'The student name is missing (at least two letters)'},
  grade: {ar: 'الصف ناقص', en: 'The grade is missing'},
  classroom: {ar: 'الفصل ناقص', en: 'The class is missing'},
  long: {ar: 'نص أطول من المسموح (الاسم 150، الصف والفصل 50، ولي الأمر 150)', en: 'A value is too long (name 150, grade and class 50, guardian 150)'},
  grade_code: {ar: 'رمز الصف ليس رمز نور معروفًا (المعتمد من 0130 إلى 0630)', en: 'The grade is not a known Noor code (0130 to 0630)'},
  class_code: {ar: 'رقم الفصل ليس رقمًا معروفًا (من 1 إلى 10)', en: 'The class is not a known number (1 to 10)'},
};
export const WARNING_TEXT: Record<Warning, {ar: string; en: string}> = {
  phone_invalid: {ar: 'رقم الجوال غير صالح فسيُحفظ فارغًا', en: 'The mobile number is not valid and will be saved empty'},
  notes_trimmed: {ar: 'اختُصرت الملاحظات إلى 3000 حرف', en: 'The notes were cut to 3000 characters'},
  new_grade: {ar: 'صف غير موجود في دليل المدرسة', en: 'A grade that is not in the school directory yet'},
  new_classroom: {ar: 'فصل غير موجود في هذا الصف', en: 'A class that is not in this grade yet'},
  name_elsewhere: {ar: 'يوجد طالب بالاسم نفسه في صف أو فصل آخر', en: 'A student with the same name is in another grade or class'},
};

// ---- Noor codes -----------------------------------------------------------------------------------------------------------------
// The Ministry's Noor export writes the grade as a code ("0430" is the fourth grade) and the class as its number ("1" is class أ).

/** The grade as the site writes it, by number: 1 to 6. */
export const GRADE_WORDS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'] as const;
/** Class numbers in the order of the Arabic letters (أ ب ج د ...), the way schools name their classes. */
export const CLASS_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ي'] as const;
const westernDigits = (value: string) => value.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));

/** 1 to 6 for a grade code (0130 ... 0630); null for any other code (three or more digits); undefined for a value that is not a code, which is left as it is. */
export function gradeCode(value: string): number | null | undefined {
  const digits = westernDigits(value.trim());
  if (!/^\d{3,}$/.test(digits)) return undefined;
  const match = /^0?([1-6])30$/.exec(digits);
  return match ? Number(match[1]) : null;
}
/** The letter of a class number (1 → أ); null for a number outside 1 to 10; undefined for a value that is not a number, which is left as it is. */
export function classCode(value: string): string | null | undefined {
  const digits = westernDigits(value.trim());
  if (!/^\d{1,3}$/.test(digits)) return undefined;
  const number = Number(digits);
  return number >= 1 && number <= CLASS_LETTERS.length ? CLASS_LETTERS[number - 1] : null;
}
/** Which of the six primary grades a grade is written as ("الرابع", "الصف الرابع", "Grade 4"); 0 for anything else. */
export function gradeNumber(grade: string): number {
  const text = normText(grade);
  if (!text || /ثانو|متوسط|secondary|intermediate|middle|high|عشر/.test(text)) return 0;
  const digit = /(^|\D)([1-6])(\D|$)/.exec(text);
  if (digit) return Number(digit[2]);
  for (const [word, rank] of ORDINALS) if (rank <= 6 && text.includes(word)) return rank;
  return 0;
}
/** The headings of the Noor student file. Only a file that has them is a Noor file. */
export const NOOR_HEADINGS = {name: 'اسم الطالب', grade: 'رقم الصف', classroom: 'الفصل', phone: 'الجوال', studentNumber: 'رقم الطالب'} as const;
export type NoorLayout = {sheet: number; headerRow: number; mapping: Mapping};
/**
 * Where the students are in a Noor file: the sheet and the row whose headings are exactly those of the Noor export (name, grade number, class;
 * the mobile is optional, the student number is never read). null when no sheet has them: it is not a Noor file.
 */
export function findNoor(tables: readonly (readonly (readonly string[])[])[]): NoorLayout | null {
  let best: NoorLayout | null = null, bestScore = 0;
  const wanted = {name: compact(NOOR_HEADINGS.name), grade: compact(NOOR_HEADINGS.grade), classroom: compact(NOOR_HEADINGS.classroom), phone: compact(NOOR_HEADINGS.phone)};
  for (let sheet = 0; sheet < tables.length; sheet++) {
    const table = tables[sheet];
    for (let r = 0; r < Math.min(table.length, 12); r++) {
      const keys = table[r].map(compact);
      const at = (key: string) => keys.indexOf(key);
      const mapping = {...emptyMapping(), name: at(wanted.name), grade: at(wanted.grade), classroom: at(wanted.classroom), phone: at(wanted.phone)};
      if (mapping.name < 0 || mapping.grade < 0 || mapping.classroom < 0) continue;
      const score = 1 + (mapping.phone >= 0 ? 1 : 0);
      if (score > bestScore) { best = {sheet, headerRow: r, mapping}; bestScore = score; }
      break;
    }
  }
  return best;
}

export type Translation = {
  /** A Noor file: the grade must be a code and the class a number (read as above), and only the name, grade, class and mobile are read. */
  noor: boolean;
  /** How the school already writes each grade, by number, so a code becomes the spelling its students have ("الرابع" or "الصف الرابع"). */
  gradeNames?: ReadonlyMap<number, string>;
};

/** What a row is, trimmed and checked; or why it cannot be imported. */
export function cleanRow(raw: Partial<Record<Field, unknown>>, translation?: Translation): {clean: Clean; problems: Problem[]; warnings: Warning[]} {
  const problems: Problem[] = [], warnings: Warning[] = [];
  let grade = cleanCell(raw.grade), classroom = cleanCell(raw.classroom);
  const noor = translation?.noor === true;
  const name = cleanCell(raw.name), guardian = noor ? '' : cleanCell(raw.guardian);
  if (noor) {
    const g = gradeCode(grade), c = classCode(classroom);
    if (g === null || (g === undefined && grade)) problems.push('grade_code'); // a code that is not one of the six, or not a code at all
    else if (g !== undefined) grade = translation?.gradeNames?.get(g) ?? GRADE_WORDS[g - 1];
    if (c === null || (c === undefined && classroom)) problems.push('class_code');
    else if (c !== undefined) classroom = c;
  }
  let notes = noor ? '' : cleanNotes(raw.notes);
  const phone = studentPhone(typeof raw.phone === 'string' ? cleanCell(raw.phone) : '');
  if (name.length < IMPORT_LIMITS.minName) problems.push('name');
  if (!grade) problems.push('grade');
  if (!classroom) problems.push('classroom');
  if (name.length > IMPORT_LIMITS.name || grade.length > IMPORT_LIMITS.grade || classroom.length > IMPORT_LIMITS.classroom || guardian.length > IMPORT_LIMITS.guardian) problems.push('long');
  if (phone.state === 'invalid') warnings.push('phone_invalid');
  if (notes.length > IMPORT_LIMITS.notes) { notes = notes.slice(0, IMPORT_LIMITS.notes); warnings.push('notes_trimmed'); }
  return {clean: {name, grade, classroom, guardian, phone: phone.phone, notes}, problems, warnings};
}

// ---- Deciding what happens to each row --------------------------------------------------------------------------------------------

export type ExistingStudent = {id: string; name: string; grade: string; classroom: string; guardian: string; phone: string; active: number};
export type Status = 'add' | 'update' | 'same' | 'exists' | 'archived' | 'duplicate' | 'similar' | 'invalid';
export type Options = {
  /** For a student that is already in the directory: update the guardian's name and number from the file (never the name, grade, class or notes). */
  updateExisting: boolean;
  /** A student with the same name already sits in another grade or class: 'skip' leaves the row out, 'add' adds it with a warning. */
  sameName: 'skip' | 'add';
  /** A Noor file: the grade is a code (0430 → الرابع) and the class a number (1 → أ); anything else in those columns makes the row not valid. */
  noor?: boolean;
};
export const DEFAULT_OPTIONS: Options = {updateExisting: false, sameName: 'skip', noor: false};
export type Result = {row: number; status: Status; problems: Problem[]; warnings: Warning[]; clean: Clean; existingId?: string; changes?: Field[]};

/**
 * The way the school already writes each primary grade: the spelling most of its students have for it ("الرابع" or "الصف الرابع"). A grade
 * none of its students is in yet follows the school's habit, so the sixth grade is not "السادس" in a school that writes "الصف الرابع".
 */
export function schoolGradeNames(existing: readonly {grade: string}[]): Map<number, string> {
  const counts = new Map<number, Map<string, number>>();
  let primary = 0, withWord = 0;
  for (const s of existing) {
    const grade = cleanCell(s.grade), number = gradeNumber(grade);
    if (!number || !grade) continue;
    const spellings = counts.get(number) ?? new Map<string, number>();
    spellings.set(grade, (spellings.get(grade) ?? 0) + 1);
    counts.set(number, spellings);
    primary++;
    if (/^الصف\s/.test(normText(grade))) withWord++;
  }
  const names = new Map<number, string>();
  for (const [number, spellings] of counts) names.set(number, [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]);
  if (primary > 0 && withWord * 2 > primary) GRADE_WORDS.forEach((word, i) => { if (!names.has(i + 1)) names.set(i + 1, `الصف ${word}`); });
  return names;
}

export function classify(rows: readonly RawRow[], existing: readonly ExistingStudent[], options: Options = DEFAULT_OPTIONS): Result[] {
  const byKey = new Map<string, ExistingStudent>();
  const byName = new Map<string, number>();
  const grades = new Map<string, Set<string>>();
  for (const s of existing) {
    const key = studentKey(s.name, s.grade, s.classroom);
    if (!byKey.has(key)) byKey.set(key, s);
    byName.set(normText(s.name), (byName.get(normText(s.name)) ?? 0) + 1);
    const g = normText(s.grade);
    if (!grades.has(g)) grades.set(g, new Set());
    grades.get(g)!.add(normText(s.classroom));
  }
  const seen = new Set<string>();
  const translation: Translation = {noor: options.noor === true, gradeNames: options.noor ? schoolGradeNames(existing) : undefined};
  return rows.map((raw): Result => {
    const {clean, problems, warnings} = cleanRow(raw, translation);
    if (problems.length) return {row: raw.row, status: 'invalid', problems, warnings, clean};
    const key = studentKey(clean.name, clean.grade, clean.classroom);
    if (seen.has(key)) return {row: raw.row, status: 'duplicate', problems, warnings, clean};
    seen.add(key);
    const match = byKey.get(key);
    if (match) {
      if (!match.active) return {row: raw.row, status: 'archived', problems, warnings, clean, existingId: match.id};
      if (!options.updateExisting) return {row: raw.row, status: 'exists', problems, warnings, clean, existingId: match.id};
      const changes: Field[] = [];
      if (clean.guardian && clean.guardian !== match.guardian) changes.push('guardian');
      if (clean.phone && clean.phone !== match.phone) changes.push('phone');
      return {row: raw.row, status: changes.length ? 'update' : 'same', problems, warnings, clean, existingId: match.id, changes};
    }
    if (existing.length) {
      const g = normText(clean.grade);
      if (!grades.has(g)) warnings.push('new_grade');
      else if (!grades.get(g)!.has(normText(clean.classroom))) warnings.push('new_classroom');
    }
    if ((byName.get(normText(clean.name)) ?? 0) > 0) {
      if (options.sameName === 'skip') return {row: raw.row, status: 'similar', problems, warnings: [...warnings, 'name_elsewhere'], clean};
      warnings.push('name_elsewhere');
    }
    return {row: raw.row, status: 'add', problems, warnings, clean};
  });
}

export type Summary = Record<Status, number> & {total: number; warnings: number};
export function summarize(results: readonly Result[]): Summary {
  const summary = {add: 0, update: 0, same: 0, exists: 0, archived: 0, duplicate: 0, similar: 0, invalid: 0, total: results.length, warnings: 0} as Summary;
  for (const r of results) { summary[r.status]++; if (r.warnings.length) summary.warnings++; }
  return summary;
}
export type Group = {grade: string; classroom: string; count: number};
/** How many students will be added to each grade and class, in school order. */
export function groupCounts(results: readonly Result[]): Group[] {
  const groups = new Map<string, Group>();
  for (const r of results) {
    if (r.status !== 'add') continue;
    const key = `${normText(r.clean.grade)}|${normText(r.clean.classroom)}`;
    const group = groups.get(key) ?? {grade: r.clean.grade, classroom: r.clean.classroom, count: 0};
    group.count++;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || collator.compare(normText(a.grade), normText(b.grade)) || collator.compare(normText(a.classroom), normText(b.classroom)));
}
export const STATUS_TEXT: Record<Status, {ar: string; en: string}> = {
  add: {ar: 'سيُضاف', en: 'Will be added'},
  update: {ar: 'سيُحدَّث', en: 'Will be updated'},
  same: {ar: 'موجود دون تغيير', en: 'Already there, no change'},
  exists: {ar: 'موجود مسبقًا (يُتخطى)', en: 'Already there (skipped)'},
  archived: {ar: 'موجود ومؤرشف (يُتخطى)', en: 'Already there, archived (skipped)'},
  duplicate: {ar: 'مكرر في الملف (يُتخطى)', en: 'Repeated in the file (skipped)'},
  similar: {ar: 'الاسم نفسه في صف آخر (يُتخطى)', en: 'Same name in another class (skipped)'},
  invalid: {ar: 'غير صالح (يُتخطى)', en: 'Not valid (skipped)'},
};
/** The statuses a row can have and still be written. */
export const WRITES: readonly Status[] = ['add', 'update'];

// ---- Export ---------------------------------------------------------------------------------------------------------------------

export type ExportStudent = {name: string; grade: string; classroom: string; guardian: string; phone: string; notes: string; active: number};
export type ExportOptions = {language: 'ar' | 'en'; notes: boolean; status: boolean};
const STATUS_WORDS = {ar: {on: 'نشط', off: 'مؤرشف'}, en: {on: 'Active', off: 'Archived'}};

const collator = new Intl.Collator('ar', {numeric: true, sensitivity: 'base'});
const ORDINALS: [string, number][] = [['حادي عشر', 11], ['ثاني عشر', 12], ['ثالث عشر', 13], ['اول', 1], ['ثاني', 2], ['ثالث', 3], ['رابع', 4], ['خامس', 5], ['سادس', 6], ['سابع', 7], ['ثامن', 8], ['تاسع', 9], ['عاشر', 10]];
/** Where a grade comes in a school: "الصف الأول" before "الصف الثاني" (not alphabetical), primary before intermediate before secondary; a digit counts too ("Grade 10" after "Grade 4"). */
export function gradeRank(grade: string): number {
  const text = normText(grade);
  const stage = /ثانو|secondary|high/.test(text) ? 200 : /متوسط|intermediate|middle/.test(text) ? 100 : 0;
  const digits = text.match(/\d+/);
  if (digits) return stage + Math.min(99, Number(digits[0]));
  for (const [word, rank] of ORDINALS) if (text.includes(word)) return stage + rank;
  return 999;
}
/** Grade, then class, then name, the way a school lists a roll. */
export function sortStudents<T extends {name: string; grade: string; classroom: string}>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || collator.compare(normText(a.grade), normText(b.grade)) || collator.compare(normText(a.classroom), normText(b.classroom)) || collator.compare(a.name, b.name));
}
export function exportHeading(options: ExportOptions): string[] {
  const l = options.language;
  return [l === 'ar' ? 'م' : '#', FIELD_LABELS.name[l], FIELD_LABELS.grade[l], FIELD_LABELS.classroom[l], FIELD_LABELS.guardian[l], FIELD_LABELS.phone[l], ...(options.notes ? [FIELD_LABELS.notes[l]] : []), ...(options.status ? [l === 'ar' ? 'الحالة' : 'Status'] : [])];
}
/** The heading row and one row per student, sorted. These are the words of the file: nothing else is added. */
export function exportRows(students: readonly ExportStudent[], options: ExportOptions): string[][] {
  const words = STATUS_WORDS[options.language];
  return [exportHeading(options), ...sortStudents(students).map((s, i) => [String(i + 1), s.name, s.grade, s.classroom, s.guardian, s.phone, ...(options.notes ? [s.notes] : []), ...(options.status ? [s.active ? words.on : words.off] : [])])];
}
/** The file to fill in: the six columns an import reads, and two example rows. */
export function templateRows(language: 'ar' | 'en'): string[][] {
  const l = language;
  return [
    FIELDS.map((f) => FIELD_LABELS[f][l]),
    l === 'ar' ? ['أحمد بن خالد الحربي', 'الصف الرابع', 'أ', 'خالد الحربي', '0501234567', ''] : ['Ahmed Khalid Alharbi', 'Grade 4', 'A', 'Khalid Alharbi', '0501234567', ''],
    l === 'ar' ? ['سارة محمد العتيبي', 'الصف الرابع', 'ب', 'محمد العتيبي', '0551234567', 'تحتاج متابعة صحية'] : ['Sara Mohammed Alotaibi', 'Grade 4', 'B', 'Mohammed Alotaibi', '0551234567', 'Needs health follow-up'],
  ];
}
/** The widths (in characters) of the exported columns. */
export const exportWidths = (options: ExportOptions): number[] => [5, 34, 18, 10, 26, 16, ...(options.notes ? [40] : []), ...(options.status ? [10] : [])];
export const exportFileName = (kind: 'students' | 'template', extension: 'xlsx' | 'csv' | 'pdf', day: string): string => (kind === 'students' ? `students-${day}.${extension}` : `students-template.${extension}`);
