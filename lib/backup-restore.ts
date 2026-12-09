// Restoring a backup file into one school from the administrator console (docs/BACKUP-RESTORE.md). Pure: the route, the screen and the tests share it.
import {normText, studentKey} from './student-import.ts';

/** The format the backup download writes (app/api/backup/route.ts). A file with any other format is refused. */
export const BACKUP_FORMAT = 'shuoon-independent-v1';

export const RESTORE_LIMITS = {
  /** Bytes of the file the screen accepts. */
  file: 12_000_000,
  /** Rows of the whole file. */
  rows: 150_000,
  /** Rows one request carries. */
  chunkRows: 1000,
  /** Students with one name, grade and class that one request may carry on top of that (they are never split between requests). */
  group: 50,
  /** Bytes of rows one request carries (one database statement). */
  chunkBytes: 250_000,
  /** Bytes of one request body. */
  body: 800_000,
  /** Student ids one request may name (all the file's students, so the school's own students can be told apart from the file's). */
  ids: 5000,
  /** Bytes of one id, one text. */
  idBytes: 200,
  /** Problems and issues listed in one answer (the answer also gives the full count). */
  listed: 40,
  /** Hours a started restore may keep sending rows. */
  runHours: 12,
} as const;

export type Cell = string | number | null;
export type Row = Record<string, Cell>;

/** How a row points at another section: by this column (as the file names it), to the section called `to`. */
export type Ref = {column: string; to: string; optional?: boolean};
export type Section = {
  /** The name in the file. */
  key: string;
  /** The table in the school (without the school's prefix). */
  table: string;
  /** The column that names one row (the file's spelling). */
  pk: string;
  refs: readonly Ref[];
  /** The primary key is itself a student id (one row per student). */
  studentPk?: boolean;
  /** Columns that must be different in every row, together (a database rule the file must not break). */
  unique?: readonly (readonly string[])[];
  /** Care files: shown as counts only, never as text. */
  care?: boolean;
  /** Rows may point at a file kept outside the database. */
  files?: boolean;
  ar: string;
  en: string;
};

/** Every section the backup download writes, in the order they are written back: what a row points at is always written before it. */
export const SECTIONS: readonly Section[] = [
  {key: 'students', table: 'students', pk: 'id', refs: [], ar: 'الطلاب', en: 'Students'},
  {key: 'attendanceRounds', table: 'attendance_rounds', pk: 'id', refs: [], ar: 'جولات الحضور', en: 'Attendance rounds'},
  {key: 'schoolTrips', table: 'school_trips', pk: 'id', refs: [], ar: 'الرحلات', en: 'Trips'},
  {key: 'cases', table: 'cases', pk: 'id', refs: [{column: 'studentId', to: 'students'}], ar: 'الحالات', en: 'Cases'},
  {key: 'caseRevisions', table: 'case_revisions', pk: 'id', refs: [{column: 'caseId', to: 'cases'}], ar: 'سجل تعديلات الحالات', en: 'Case edit history'},
  {key: 'contacts', table: 'contacts', pk: 'id', refs: [{column: 'studentId', to: 'students'}, {column: 'caseId', to: 'cases'}], ar: 'سجلات التواصل', en: 'Contact records'},
  {key: 'followups', table: 'followups', pk: 'id', refs: [{column: 'caseId', to: 'cases'}], ar: 'متابعات الحالات', en: 'Case follow-ups'},
  {
    key: 'attendance', table: 'attendance', pk: 'id', unique: [['studentId', 'date']],
    refs: [{column: 'studentId', to: 'students'}, {column: 'roundId', to: 'attendanceRounds'}], ar: 'سجلات الحضور والغياب', en: 'Attendance records',
  },
  {key: 'attendanceAudit', table: 'attendance_audit', pk: 'id', refs: [{column: 'roundId', to: 'attendanceRounds'}], ar: 'سجل تعديلات الحضور', en: 'Attendance audit'},
  {key: 'absenceFollowups', table: 'absence_followups', pk: 'studentId', studentPk: true, refs: [{column: 'studentId', to: 'students'}], ar: 'متابعة الغياب', en: 'Absence follow-up'},
  {key: 'absenceEvents', table: 'absence_events', pk: 'id', refs: [{column: 'studentId', to: 'students'}], ar: 'أحداث متابعة الغياب', en: 'Absence follow-up events'},
  {key: 'studentFamilies', table: 'student_families', pk: 'studentId', studentPk: true, refs: [{column: 'studentId', to: 'students'}], ar: 'ربط الإخوة', en: 'Sibling links'},
  {key: 'studentCare', table: 'student_care', pk: 'studentId', studentPk: true, care: true, refs: [{column: 'studentId', to: 'students'}], ar: 'ملفات الرعاية', en: 'Care files'},
  {
    key: 'careIntake', table: 'care_intake', pk: 'id', unique: [['sourceKey']], care: true,
    refs: [{column: 'studentId', to: 'students', optional: true}], ar: 'بيانات الرعاية المستلمة', en: 'Care intake',
  },
  {
    key: 'schoolTripStudents', table: 'school_trip_students', pk: 'id',
    refs: [{column: 'studentId', to: 'students'}, {column: 'tripId', to: 'schoolTrips'}], ar: 'المشاركة في الرحلات', en: 'Trip participation',
  },
  {
    key: 'schoolTasks', table: 'school_tasks', pk: 'id',
    refs: [{column: 'caseId', to: 'cases', optional: true}, {column: 'studentId', to: 'students', optional: true}], ar: 'المهام', en: 'Tasks',
  },
  {
    key: 'schoolEvidence', table: 'school_evidence', pk: 'id', files: true,
    refs: [{column: 'studentId', to: 'students', optional: true}, {column: 'tripId', to: 'schoolTrips', optional: true}, {column: 'caseId', to: 'cases', optional: true}],
    ar: 'الشواهد', en: 'Evidence',
  },
  {key: 'deskClosures', table: 'desk_closures', pk: 'id', unique: [['taskId', 'version']], refs: [], ar: 'إغلاقات المكتب', en: 'Desk closures'},
  {key: 'studentMovements', table: 'student_movements', pk: 'id', refs: [], ar: 'حركة الطلاب', en: 'Student movements'},
  // The settings come last. They are only ever added, never replaced (`fill`): what the school already has is kept.
  {key: 'settings', table: 'settings', pk: 'id', refs: [], ar: 'الإعدادات', en: 'Settings'},
];
export const SECTION_BY_KEY: ReadonlyMap<string, Section> = new Map(SECTIONS.map((section) => [section.key, section]));
/** Settings are added when missing and never replaced. */
export const isFill = (section: Section): boolean => section.key === 'settings';
/** The columns of a section whose value is a student id (these are changed when a student of the file is the school's own student already). */
export const studentColumns = (section: Section): string[] => [...section.refs.filter((ref) => ref.to === 'students').map((ref) => ref.column), ...(section.studentPk ? [section.pk] : [])];

/** The file's spelling of a column (student_id → studentId): the same rule the backup download uses. */
export const camelOf = (column: string): string => column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
/** The file's spellings of a table's columns, to the columns. Anything in a row that is not in this map is not a column of the table. */
export function columnMap(columns: readonly string[]): Map<string, string> {
  return new Map(columns.map((column) => [camelOf(column), column]));
}

// ---- Reading the file ------------------------------------------------------------------------------------------------------------

export type Problem = {code: ProblemCode; section?: string; id?: string; detail?: string; count?: number};
export type ProblemCode =
  | 'not_json' | 'not_object' | 'format' | 'unknown_section' | 'section_shape' | 'row_shape' | 'no_id' | 'duplicate' | 'columns' | 'reference' | 'unique' | 'same_student' | 'too_many' | 'empty';
export const PROBLEM_TEXT: Record<ProblemCode, {ar: string; en: string}> = {
  not_json: {ar: 'الملف ليس نسخة احتياطية صحيحة (لا يمكن قراءته).', en: 'The file is not a valid backup (it cannot be read).'},
  not_object: {ar: 'محتوى الملف ليس نسخة احتياطية.', en: 'The content of the file is not a backup.'},
  format: {ar: 'صيغة الملف غير معروفة، ولا تُستعاد إلا نسخة بصيغة هذا النظام.', en: 'The format of the file is not known. Only a backup in this system’s format is restored.'},
  unknown_section: {ar: 'في الملف قسم غير معروف، ولن يُستعاد بصمت:', en: 'The file has a section this tool does not know, and it will not be dropped silently:'},
  section_shape: {ar: 'قسم في الملف ليس بالشكل المتوقع:', en: 'A section of the file is not in the expected shape:'},
  row_shape: {ar: 'سجل في الملف ليس بالشكل المتوقع (قيمة غير نصية أو رقمية، أو نص لا تحفظه قاعدة البيانات كما هو):', en: 'A record in the file is not in the expected shape (a value that is not text or a number, or text the database cannot keep as it is):'},
  no_id: {ar: 'سجل بلا معرّف صالح:', en: 'A record without a valid id:'},
  duplicate: {ar: 'معرّف مكرر داخل الملف:', en: 'The same id appears twice in the file:'},
  columns: {ar: 'سجلات القسم نفسه لها أعمدة مختلفة:', en: 'Records of one section have different columns:'},
  reference: {ar: 'سجل يشير إلى سجل غير موجود في الملف:', en: 'A record points at a record that is not in the file:'},
  unique: {ar: 'سجلان في الملف لهما القيمة الفريدة نفسها:', en: 'Two records in the file have the same value that must be unique:'},
  same_student: {ar: 'أكثر من 50 طالبًا بالاسم والصف والفصل نفسها في الملف:', en: 'More than 50 students with the same name, grade and class in the file:'},
  too_many: {ar: 'الملف أكبر مما تقبله الأداة.', en: 'The file is larger than this tool accepts.'},
  empty: {ar: 'الملف لا يحتوي أي سجلات.', en: 'The file has no records.'},
};

export type Parsed = {exportedAt: string; sections: Record<string, Row[]>; total: number};
export type ParseResult = {ok: true; file: Parsed; problems: Problem[]; problemCount: number} | {ok: false; problems: Problem[]; problemCount: number};

const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Text the database cannot keep as it is: a NUL character, or half of a pair of surrogates. Such a value would come back changed, so the file is refused. */
const UNSAFE_TEXT = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const cellOk = (value: unknown): value is Cell => value === null || (typeof value === 'string' && !UNSAFE_TEXT.test(value)) || (typeof value === 'number' && Number.isFinite(value));

class Problems {
  list: Problem[] = [];
  count = 0;
  add(problem: Problem) {
    this.count++;
    if (this.list.length < RESTORE_LIMITS.listed) this.list.push(problem);
  }
}

/**
 * Reads the text of a backup file and checks it as a whole, before anything is sent anywhere: the format, the shape of every row,
 * that every row has an id, that no id and no unique value repeats, and that every row points at a row that is in the file.
 * A file with any problem is refused (`ok` is false); nothing is guessed or dropped.
 */
export function parseBackup(text: string): ParseResult {
  const found = new Problems();
  const fail = (): ParseResult => ({ok: false, problems: found.list, problemCount: found.count});
  let data: unknown;
  try { data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); } catch { found.add({code: 'not_json'}); return fail(); }
  if (!plain(data)) { found.add({code: 'not_object'}); return fail(); }
  if (data.format !== BACKUP_FORMAT) { found.add({code: 'format', detail: typeof data.format === 'string' ? data.format.slice(0, 60) : ''}); return fail(); }
  for (const key of Object.keys(data)) {
    if (key !== 'format' && key !== 'exportedAt' && !SECTION_BY_KEY.has(key)) found.add({code: 'unknown_section', detail: key.slice(0, 60)});
  }
  const sections: Record<string, Row[]> = {};
  let total = 0;
  for (const section of SECTIONS) {
    const value = data[section.key];
    if (value === undefined) continue;
    let rows: unknown[];
    if (section.key === 'settings') {
      if (!plain(value)) { found.add({code: 'section_shape', section: section.key}); continue; }
      rows = Object.entries(value).map(([id, setting]) => ({id, value: setting}));
    } else if (Array.isArray(value)) rows = value;
    else { found.add({code: 'section_shape', section: section.key}); continue; }
    total += rows.length;
    sections[section.key] = rows as Row[];
  }
  if (total > RESTORE_LIMITS.rows) { found.add({code: 'too_many'}); return fail(); }
  if (total === 0) found.add({code: 'empty'});

  const ids = new Map<string, Set<string>>();
  for (const section of SECTIONS) {
    const rows = sections[section.key];
    if (!rows) continue;
    const seen = new Set<string>();
    let columns = '';
    rows.forEach((row, index) => {
      if (!plain(row) || !Object.values(row).every(cellOk)) { found.add({code: 'row_shape', section: section.key, detail: String(index + 1)}); return; }
      const id = row[section.pk];
      if (typeof id !== 'string' || !id || id.length > RESTORE_LIMITS.idBytes) { found.add({code: 'no_id', section: section.key, detail: String(index + 1)}); return; }
      if (seen.has(id)) found.add({code: 'duplicate', section: section.key, id});
      seen.add(id);
      const shape = Object.keys(row).sort().join('\u0000');
      if (columns && shape !== columns) found.add({code: 'columns', section: section.key, id});
      columns ||= shape;
    });
    ids.set(section.key, seen);
  }
  for (const section of SECTIONS) {
    const rows = sections[section.key];
    if (!rows) continue;
    for (const row of rows) {
      if (!plain(row)) continue;
      const id = String(row[section.pk] ?? '');
      for (const ref of section.refs) {
        const value = row[ref.column];
        if (value === null || value === undefined) {
          if (!ref.optional) found.add({code: 'reference', section: section.key, id, detail: ref.column});
          continue;
        }
        if (typeof value !== 'string' || !ids.get(ref.to)?.has(value)) found.add({code: 'reference', section: section.key, id, detail: ref.column});
      }
    }
    for (const group of section.unique ?? []) {
      const seen = new Set<string>();
      for (const row of rows) {
        if (!plain(row)) continue;
        const key = JSON.stringify(group.map((column) => row[column] ?? null));
        if (seen.has(key)) found.add({code: 'unique', section: section.key, id: String(row[section.pk] ?? ''), detail: group.join('+')});
        seen.add(key);
      }
    }
  }
  const keys = new Map<string, number>();
  for (const row of sections.students ?? []) if (plain(row)) keys.set(keyOfStudent(row), (keys.get(keyOfStudent(row)) ?? 0) + 1);
  for (const [key, n] of keys) if (n > RESTORE_LIMITS.group) found.add({code: 'same_student', section: 'students', detail: key.split('|')[0].slice(0, 60)});
  const exportedAt = typeof data.exportedAt === 'string' ? data.exportedAt.slice(0, 40) : '';
  if (found.count) return fail();
  return {ok: true, file: {exportedAt, sections, total}, problems: [], problemCount: 0};
}

// ---- Cutting the file into requests ----------------------------------------------------------------------------------------------

export type Chunk = {section: string; part: number; parts: number; rows: Row[]};

/** The key students are matched by: the name, the grade and the class. A row without a name gets a key of its own and never matches. */
export const keyOfStudent = (row: Row): string => studentKey(String(row.name ?? ''), String(row.grade ?? ''), String(row.classroom ?? ''));

/**
 * Splits rows into requests of at most `chunkRows` rows and `chunkBytes` bytes. Rows with the same `group` are never split from each other
 * (a request may then carry up to `group` rows more); no file may have a group larger than that (the file is refused).
 */
export function splitRows(rows: readonly Row[], group?: (row: Row) => string): Row[][] {
  const chunks: Row[][] = [];
  let current: Row[] = [], size = 0, last = '';
  for (const row of rows) {
    const bytes = JSON.stringify(row).length + 1;
    const key = group ? group(row) : '';
    const full = current.length >= RESTORE_LIMITS.chunkRows || size + bytes > RESTORE_LIMITS.chunkBytes;
    const together = !!group && key === last && current.length < RESTORE_LIMITS.chunkRows + RESTORE_LIMITS.group && size + bytes <= RESTORE_LIMITS.chunkBytes + 100_000;
    if (current.length && full && !together) { chunks.push(current); current = []; size = 0; }
    current.push(row);
    size += bytes;
    last = key;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

/**
 * The requests that bring a file back, in the order they must run. Students are sorted by their matching key and rows with the same key stay
 * together, so that one request sees every student a school's student could be matched with.
 */
export function planChunks(file: Parsed): Chunk[] {
  const out: Chunk[] = [];
  for (const section of SECTIONS) {
    const rows = file.sections[section.key];
    if (!rows?.length) continue;
    const ordered = section.key === 'students' ? [...rows].sort((a, b) => { const x = keyOfStudent(a), y = keyOfStudent(b); return x < y ? -1 : x > y ? 1 : 0; }) : rows;
    const parts = splitRows(ordered, section.key === 'students' ? keyOfStudent : undefined);
    parts.forEach((part, index) => out.push({section: section.key, part: index + 1, parts: parts.length, rows: part}));
  }
  return out;
}

// ---- Matching students -----------------------------------------------------------------------------------------------------------

export type Target = {id: string; name: string; grade: string; classroom: string};
export type Decision =
  | {kind: 'id'}
  | {kind: 'mapped'; to: string}
  | {kind: 'fresh'; sameName?: {grade: string; classroom: string}}
  | {kind: 'ambiguous'; why: 'several_here' | 'several_in_file'};

/**
 * What to do with each student of one request. `existing` are the ids of the file's students the school has already; `targets` are the
 * school's students; `fileIds` are the ids of every student in the file (so a student this restore has added is never taken for one the
 * school already had). A student is matched with a school student only when exactly one has the same name, grade and class and no other
 * student of the file has them either; anything else is added as its own student and listed, so no record ever lands on the wrong child.
 */
export function matchStudents(rows: readonly Row[], existing: ReadonlySet<string>, targets: readonly Target[], fileIds: ReadonlySet<string>): Decision[] {
  const pool = targets.filter((target) => !fileIds.has(target.id));
  const byKey = new Map<string, Target[]>();
  const byName = new Map<string, Target[]>();
  for (const target of pool) {
    const key = studentKey(target.name, target.grade, target.classroom);
    byKey.set(key, [...(byKey.get(key) ?? []), target]);
    const name = normText(target.name);
    byName.set(name, [...(byName.get(name) ?? []), target]);
  }
  const waiting = new Map<string, number>();
  for (const row of rows) if (!existing.has(String(row.id))) waiting.set(keyOfStudent(row), (waiting.get(keyOfStudent(row)) ?? 0) + 1);
  return rows.map((row): Decision => {
    if (existing.has(String(row.id))) return {kind: 'id'};
    const key = keyOfStudent(row);
    const candidates = String(row.name ?? '').trim() ? byKey.get(key) ?? [] : [];
    const several = (waiting.get(key) ?? 0) > 1;
    if (candidates.length === 1 && !several) return {kind: 'mapped', to: candidates[0].id};
    if (candidates.length > 1 || (candidates.length === 1 && several)) return {kind: 'ambiguous', why: several ? 'several_in_file' : 'several_here'};
    const name = normText(row.name);
    const other = name ? byName.get(name) : undefined;
    return other?.length ? {kind: 'fresh', sameName: {grade: other[0].grade, classroom: other[0].classroom}} : {kind: 'fresh'};
  });
}

// ---- Comparing rows --------------------------------------------------------------------------------------------------------------

/** The columns (the file's spelling) in which what the school holds is not what the file says. Compared exactly: same type, same value. */
export function diffRow(expected: Row, actual: Row | undefined): string[] {
  if (!actual) return Object.keys(expected);
  return Object.keys(expected).filter((column) => (actual[column] ?? null) !== (expected[column] ?? null));
}

/** The row as the school must hold it: the student ids of the file replaced by the school's own students where they were matched. */
export function mapRow(section: Section, row: Row, map: Readonly<Record<string, string>>): Row {
  const columns = studentColumns(section);
  if (!columns.length) return row;
  const out: Row = {...row};
  for (const column of columns) {
    const value = out[column];
    if (typeof value === 'string' && Object.hasOwn(map, value)) out[column] = map[value];
  }
  return out;
}

// ---- What the route answers ------------------------------------------------------------------------------------------------------

export type Why = 'differs' | 'unique' | 'required' | 'column';
export const WHY_TEXT: Record<Why, {ar: string; en: string}> = {
  differs: {ar: 'عند المدرسة سجل بالمعرّف نفسه لكن بمحتوى مختلف (لا يُستبدل)', en: 'The school has a record with the same id but different content (it is not replaced)'},
  unique: {ar: 'عند المدرسة سجل آخر بالقيمة الفريدة نفسها (مثلاً الطالب والتاريخ)', en: 'The school has another record with the same unique value (for example the same student and date)'},
  required: {ar: 'قيمة مطلوبة فارغة في الملف', en: 'A required value is empty in the file'},
  column: {ar: 'عمود غير موجود في جداول المدرسة', en: 'A column the school’s tables do not have'},
};
export type Issue = {id: string; why: Why; fields?: string[]};

export type StudentReport = {
  /** Students the school already has by id. */
  exact: number;
  /** Students of the file that are the school's own students (same name, grade and class), by the file's id. */
  mapped: {id: string; to: string; name: string}[];
  fresh: number;
  ambiguous: {id: string; name: string; grade: string; classroom: string; why: 'several_here' | 'several_in_file'}[];
  sameName: {id: string; name: string; grade: string; classroom: string; otherGrade: string; otherClassroom: string}[];
};

export type CheckResult = {
  section: string;
  received: number;
  /** Rows the school already holds, exactly as the file says. */
  same: number;
  /** Rows the school does not have yet (and nothing stops them being added). */
  missing: number;
  /** Settings the school already has with another value: kept, never replaced. */
  kept: number;
  issues: Issue[];
  issueCount: number;
  students?: StudentReport;
  /** Evidence that points at a file: how many files are in storage. `null` when the storage cannot be asked. */
  files?: {found: number; absent: number; unchecked: number} | null;
};

export function emptyCheck(section: string, received: number): CheckResult {
  return {section, received, same: 0, missing: 0, kept: 0, issues: [], issueCount: 0};
}
/** Adds the answers of several requests of one section (or of all sections). */
export function addChecks(into: CheckResult, more: CheckResult): CheckResult {
  into.received += more.received;
  into.same += more.same;
  into.missing += more.missing;
  into.kept += more.kept;
  into.issueCount += more.issueCount;
  into.issues.push(...more.issues.slice(0, Math.max(0, RESTORE_LIMITS.listed - into.issues.length)));
  if (more.files) into.files = {found: (into.files?.found ?? 0) + more.files.found, absent: (into.files?.absent ?? 0) + more.files.absent, unchecked: (into.files?.unchecked ?? 0) + more.files.unchecked};
  else if (more.files === null) into.files = null;
  if (more.students) {
    const s = (into.students ??= {exact: 0, mapped: [], fresh: 0, ambiguous: [], sameName: []});
    s.exact += more.students.exact;
    s.fresh += more.students.fresh;
    s.mapped.push(...more.students.mapped);
    s.ambiguous.push(...more.students.ambiguous);
    s.sameName.push(...more.students.sameName);
  }
  return into;
}
/** True when nothing is left to do and nothing is wrong: every row of the file is held by the school as the file says (settings kept as they are, and matched students, count as held). */
export function isComplete(result: CheckResult): boolean {
  return result.missing === 0 && result.issueCount === 0;
}

// ---- Sending the file, part by part ----------------------------------------------------------------------------------------------

/** What one request carries: the rows of a part and, for other sections than the students, the school's students the file's students were matched with (only those the part names). */
export function requestBody(op: 'check' | 'apply', chunk: Chunk, map: Readonly<Record<string, string>>, fileIds: readonly string[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  const section = SECTION_BY_KEY.get(chunk.section);
  if (!section) throw new Error('unknown section');
  if (section.key === 'students') return {op, section: chunk.section, rows: chunk.rows, fileIds, ...extra};
  const used: Record<string, string> = {};
  for (const row of chunk.rows) {
    for (const column of studentColumns(section)) {
      const value = row[column];
      if (typeof value === 'string' && Object.hasOwn(map, value)) used[value] = map[value];
    }
  }
  return {op, section: chunk.section, rows: chunk.rows, map: used, ...extra};
}

export type Post = (body: Record<string, unknown>) => Promise<{result: CheckResult}>;
export type Swept = {sections: Record<string, CheckResult>; map: Record<string, string>; stopped: boolean};
/**
 * Sends every part of the file in order, `check` (reads only) or `apply` (adds what is missing), and adds up the answers. The students come first;
 * the school's own students they were matched with are carried to the later parts. `from` resumes at a part; `done` is told the next part after
 * each one, so that a failure in the middle still says where to continue.
 */
export async function sweep(options: {
  op: 'check' | 'apply'; chunks: readonly Chunk[]; fileIds: readonly string[]; post: Post; extra?: Record<string, unknown>; map?: Record<string, string>; from?: number;
  progress?: (index: number, chunk: Chunk) => void; done?: (next: number) => void; stop?: () => boolean;
}): Promise<Swept> {
  const sections: Record<string, CheckResult> = {};
  const map: Record<string, string> = {...(options.map ?? {})};
  for (let index = options.from ?? 0; index < options.chunks.length; index++) {
    if (options.stop?.()) return {sections, map, stopped: true};
    const chunk = options.chunks[index];
    options.progress?.(index, chunk);
    const answer = await options.post(requestBody(options.op, chunk, map, options.fileIds, options.extra));
    addChecks(sections[chunk.section] ??= emptyCheck(chunk.section, 0), answer.result);
    for (const match of answer.result.students?.mapped ?? []) map[match.id] = match.to;
    options.done?.(index + 1);
  }
  return {sections, map, stopped: false};
}
