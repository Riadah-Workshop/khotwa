// Deleting students from the administrator console (docs/STUDENT-DELETE.md). Pure and import-free: the route, the screen and the tests share it.

export const CLEANUP_LIMITS = {
  /** Students one deletion may remove. More than this is done in several runs (the answer says how many are left). */
  run: 500,
  /** Students per page of the list on screen. */
  page: 50,
  /** Students one search may match. More than this asks for a narrower search. */
  matched: 10000,
  /** Rows of history (cases, attendance, ...) one student may have and still be deleted together with it. */
  history: 2000,
  /** Rows of history one deletion may remove in all (each is also copied into the 30-day undo copy). */
  runHistory: 20000,
  /** Days a deleted student can still be brought back. */
  trashDays: 30,
  ids: 500,
  exclude: 1000,
  /** Bytes of one request body. */
  body: 120_000,
  text: 100,
  /** Bytes of rows one statement carries when students are brought back. */
  restoreChunk: 300_000,
} as const;

export type Status = 'all' | 'active' | 'archived';
export type Source = 'any' | 'import' | 'manual' | 'unknown';
export type Mode = 'empty-only' | 'with-records';

/** What to look for. Every field narrows the result; an empty one does not. */
export type Filter = {
  q: string;
  grade: string;
  classroom: string;
  status: Status;
  source: Source;
  /** '' any, 'legacy-last' (the last import made before imports were recorded), or the id of a recorded import. */
  batch: string;
  /** '' any, 'unknown' (added before this was recorded), or the id of the person who added the student. */
  actor: string;
  /** ISO moments in UTC, '' for no limit. */
  from: string;
  to: string;
};
export const EMPTY_FILTER: Filter = {q: '', grade: '', classroom: '', status: 'all', source: 'any', batch: '', actor: '', from: '', to: ''};

export type Selection = {kind: 'ids'; ids: string[]} | {kind: 'filter'; filter: Filter; exclude: string[]};

const TEXT_BAD = /[\u0000-\u001f\u007f-\u009f]/;
function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const out = value.trim();
  if (out.length > max || TEXT_BAD.test(out)) return null;
  return out;
}
function moment(value: unknown): string | null {
  if (value === '' || value === undefined) return '';
  if (typeof value !== 'string' || value.length > 40) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}
function idList(value: unknown, max: number): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) return null;
  const out = new Set<string>();
  for (const item of value) {
    const id = text(item, 100);
    if (!id) return null;
    out.add(id);
  }
  return [...out];
}

/** Reads a filter from untrusted input; null when anything is of the wrong kind or too long. */
export function readFilter(value: unknown): Filter | null {
  if (value === undefined || value === null) return {...EMPTY_FILTER};
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const q = text(data.q ?? '', CLEANUP_LIMITS.text), grade = text(data.grade ?? '', 50), classroom = text(data.classroom ?? '', 50);
  const batch = text(data.batch ?? '', 64), actor = text(data.actor ?? '', 100);
  const from = moment(data.from), to = moment(data.to);
  const status = data.status ?? 'all', source = data.source ?? 'any';
  if (q === null || grade === null || classroom === null || batch === null || actor === null || from === null || to === null) return null;
  if (status !== 'all' && status !== 'active' && status !== 'archived') return null;
  if (source !== 'any' && source !== 'import' && source !== 'manual' && source !== 'unknown') return null;
  if (batch && batch !== 'legacy-last' && !/^[A-Za-z0-9-]{1,64}$/.test(batch)) return null;
  if (from && to && from > to) return null;
  return {q, grade, classroom, status, source, batch, actor, from, to};
}

/** Reads what to delete: either the students named one by one, or everything a filter finds minus the ones left out. */
export function readSelection(value: unknown): Selection | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (data.ids !== undefined) {
    const ids = idList(data.ids, CLEANUP_LIMITS.ids);
    return ids && ids.length > 0 && data.filter === undefined ? {kind: 'ids', ids} : null;
  }
  // A filter has to be sent, even an empty one (every student): a request with neither names nor a filter is never taken to mean "everybody".
  if (data.filter === undefined) return null;
  const filter = readFilter(data.filter), exclude = idList(data.exclude, CLEANUP_LIMITS.exclude);
  return filter && exclude ? {kind: 'filter', filter, exclude} : null;
}

// ---- What the filter means in SQL ---------------------------------------------------------------------------------------------

/**
 * The conditions of a filter on `students s` left-joined with `khotwa_student_origins o` (a student with no origin row has `o.student_id`
 * NULL). The name search (`q`) is not here: spelling variants are matched in code (`matchesQuery`). `legacyAt` is the moment of the last
 * import recorded in the school's settings, for the imports made before origins were kept.
 */
export function filterWhere(filter: Filter, legacyAt: string): {sql: string; args: string[]} {
  const parts: string[] = [], args: string[] = [];
  if (filter.grade) { parts.push('s.grade = ?'); args.push(filter.grade); }
  if (filter.classroom) { parts.push('s.classroom = ?'); args.push(filter.classroom); }
  if (filter.status === 'active') parts.push('s.active = 1');
  if (filter.status === 'archived') parts.push('s.active = 0');
  if (filter.source === 'import') parts.push("o.source = 'import'");
  if (filter.source === 'manual') parts.push("o.source = 'manual'");
  if (filter.source === 'unknown') parts.push('o.student_id IS NULL');
  if (filter.batch === 'legacy-last') {
    if (legacyAt) { parts.push('(o.student_id IS NULL AND s.created_at = ?)'); args.push(legacyAt); } else parts.push('0');
  } else if (filter.batch) { parts.push('o.batch_id = ?'); args.push(filter.batch); }
  if (filter.actor === 'unknown') parts.push('o.student_id IS NULL');
  else if (filter.actor) { parts.push('o.actor_id = ?'); args.push(filter.actor); }
  if (filter.from) { parts.push('s.created_at >= ?'); args.push(filter.from); }
  if (filter.to) { parts.push('s.created_at <= ?'); args.push(filter.to); }
  return {sql: parts.length ? parts.join(' AND ') : '1', args};
}

/** Spelling-blind text for the name search: alef forms, ى/ي, ة/ه, diacritics, tatweel, Arabic digits, case and spaces. */
export function searchKey(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
/** Every word of the search has to be found in the name, the guardian or the mobile. An empty search matches everything. */
export function matchesQuery(q: string, row: {name: string; guardian?: string; phone?: string}): boolean {
  const words = searchKey(q).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = searchKey(`${row.name} ${row.guardian ?? ''} ${row.phone ?? ''}`);
  return words.every((word) => hay.includes(word));
}

// ---- What belongs to a student ------------------------------------------------------------------------------------------------

export type Link = {
  table: string;
  /** How the table points at a student: by its own student column, through a case, or both. */
  owner: 'student' | 'case' | 'both';
  kind: 'cases' | 'attendance' | 'other';
  ar: string;
  en: string;
  /** The rows may carry a file kept outside the database; such a student is never deleted here. */
  files?: boolean;
};
/**
 * Every table that holds records about a student, children before the cases they hang on. This is the order rows are deleted in; bringing
 * a student back runs it backwards. A test compares it with the foreign keys of the real database, so a new table cannot be forgotten.
 */
export const LINKS: readonly Link[] = [
  {table: 'followups', owner: 'case', kind: 'other', ar: 'متابعات الحالات', en: 'Case follow-ups'},
  {table: 'case_revisions', owner: 'case', kind: 'other', ar: 'سجل تعديلات الحالات', en: 'Case edit history'},
  {table: 'contacts', owner: 'student', kind: 'other', ar: 'سجلات التواصل', en: 'Contact records'},
  {table: 'school_tasks', owner: 'both', kind: 'other', ar: 'المهام', en: 'Tasks'},
  {table: 'school_evidence', owner: 'both', kind: 'other', ar: 'الشواهد', en: 'Evidence', files: true},
  {table: 'cases', owner: 'student', kind: 'cases', ar: 'الحالات', en: 'Cases'},
  {table: 'attendance', owner: 'student', kind: 'attendance', ar: 'سجلات الحضور والغياب', en: 'Attendance records'},
  {table: 'absence_followups', owner: 'student', kind: 'other', ar: 'متابعة الغياب', en: 'Absence follow-up'},
  {table: 'absence_events', owner: 'student', kind: 'other', ar: 'أحداث متابعة الغياب', en: 'Absence follow-up events'},
  {table: 'student_families', owner: 'student', kind: 'other', ar: 'ربط الإخوة', en: 'Sibling links'},
  {table: 'student_care', owner: 'student', kind: 'other', ar: 'ملف الرعاية', en: 'Care file'},
  {table: 'care_intake', owner: 'student', kind: 'other', ar: 'بيانات الرعاية المستلمة', en: 'Care intake'},
  {table: 'school_trip_students', owner: 'student', kind: 'other', ar: 'المشاركة في الرحلات', en: 'Trip participation'},
  {table: 'platform_papers', owner: 'student', kind: 'other', ar: 'أوراق المنصة', en: 'Platform papers'},
];
export const LINK_TABLES: readonly string[] = LINKS.map((link) => link.table);
/** The order tables are written in when a student is brought back: the student, then the cases, then what hangs on them. */
export const RESTORE_ORDER: readonly string[] = ['students', ...[...LINKS].reverse().map((link) => link.table)];

export type Ids = {sql: string; binds: number};
/** The students a statement is about, passed as ONE bound JSON array (D1 allows 100 bound values, a run may carry 500 students). */
export const IDS_PARAM: Ids = {sql: '(SELECT value FROM json_each(?))', binds: 1};
/** The same, read from the statement's own `ids` CTE (no bound value). */
export const IDS_CTE: Ids = {sql: '(SELECT id FROM ids)', binds: 0};

type Names = (table: string) => string;

/** The WHERE of one link: which of its rows belong to the students. `binds` says how many `?` it holds (each takes the same JSON array). */
export function linkMatch(link: Link, name: Names, ids: Ids, alias = ''): {sql: string; binds: number} {
  const own = `${alias}student_id IN ${ids.sql}`;
  const caseOf = `${alias}case_id IN (SELECT id FROM ${name('cases')} WHERE student_id IN ${ids.sql})`;
  if (link.owner === 'student') return {sql: own, binds: ids.binds};
  if (link.owner === 'case') return {sql: caseOf, binds: ids.binds};
  return {sql: `(${own} OR ${caseOf})`, binds: ids.binds * 2};
}
/** The student a row of the link belongs to, as SQL, for grouping. `alias` is the table's alias with a dot, for example `t.`. */
export function linkStudent(link: Link, name: Names, alias: string): string {
  const viaCase = `(SELECT c.student_id FROM ${name('cases')} c WHERE c.id = ${alias}case_id)`;
  if (link.owner === 'student') return `${alias}student_id`;
  if (link.owner === 'case') return viaCase;
  return `COALESCE(${alias}student_id, ${viaCase})`;
}
/** Rows of the link per student, for the students in one JSON array (one bound value per `binds`). */
export function countSql(link: Link, name: Names, onlyFiles = false): {sql: string; binds: number} {
  const match = linkMatch(link, name, IDS_PARAM, 't.');
  const sql = `SELECT ${linkStudent(link, name, 't.')} AS sid, COUNT(*) AS n FROM ${name(link.table)} t WHERE ${match.sql}${onlyFiles ? " AND t.file_key <> ''" : ''} GROUP BY sid`;
  return {sql, binds: match.binds};
}
export function deleteSql(link: Link, name: Names): {sql: string; binds: number} {
  const match = linkMatch(link, name, IDS_PARAM);
  return {sql: `DELETE FROM ${name(link.table)} WHERE ${match.sql}`, binds: match.binds};
}

const COLUMN = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Only plain column names reach SQL (they come from the database's own table description, never from a request). */
export function safeColumns(columns: readonly string[]): string[] {
  return columns.filter((column) => COLUMN.test(column));
}
function jsonObject(alias: string, columns: readonly string[]): string {
  return `json_object(${safeColumns(columns).map((column) => `'${column}', ${alias}."${column}"`).join(', ')})`;
}

/**
 * The statement that copies the students and all their rows into the undo table, inside the same batch as the deletes, so the copy and
 * the deletion are one all-or-nothing step. Bind order: ids JSON, run id, school id, school id (origin), deleted by, deleted at, expires at.
 */
export function snapshotSql(name: Names, columns: Record<string, readonly string[]>): string {
  const ctes = ['ids(id) AS (SELECT value FROM json_each(?))'];
  const fields = [`'students', json_array(${jsonObject('s', columns.students ?? [])})`];
  LINKS.forEach((link, index) => {
    const match = linkMatch(link, name, IDS_CTE, 't.');
    ctes.push(`l${index}(sid, j) AS (SELECT ${linkStudent(link, name, 't.')}, json_group_array(${jsonObject('t', columns[link.table] ?? [])}) FROM ${name(link.table)} t WHERE ${match.sql} GROUP BY 1)`);
    fields.push(`'${link.table}', json(COALESCE((SELECT j FROM l${index} WHERE sid = s.id), '[]'))`);
  });
  return `WITH ${ctes.join(',\n ')}
INSERT INTO khotwa_student_trash(run_id, school_id, student_id, student_name, grade, classroom, snapshot, origin, deleted_by, deleted_at, expires_at)
SELECT ?, ?, s.id, s.name, s.grade, s.classroom, json_object(${fields.join(', ')}),
 COALESCE((SELECT json_object('source', o.source, 'batch_id', o.batch_id, 'file_name', o.file_name, 'actor_id', o.actor_id, 'actor_name', o.actor_name, 'created_at', o.created_at) FROM khotwa_student_origins o WHERE o.school_id = ? AND o.student_id = s.id), ''),
 ?, ?, ?
FROM ${name('students')} s WHERE s.id IN (SELECT id FROM ids)`;
}

/** Puts rows back: one statement per table and chunk, rows passed as one JSON array. Rows that already exist are left as they are. */
export function restoreSql(table: string, name: Names, columns: readonly string[]): string {
  const safe = safeColumns(columns);
  return `INSERT OR IGNORE INTO ${name(table)}(${safe.map((c) => `"${c}"`).join(', ')}) SELECT ${safe.map((c) => `json_extract(value, '$."${c}"')`).join(', ')} FROM json_each(?)`;
}

export type SnapshotRows = Record<string, Record<string, unknown>[]>;
/** Reads a stored copy; only the known tables, only rows that are plain objects of plain values. Anything else is dropped. */
export function readSnapshot(textValue: string): SnapshotRows {
  let data: unknown;
  try { data = JSON.parse(textValue); } catch { return {}; }
  const out: SnapshotRows = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const table of RESTORE_ORDER) {
    const rows = (data as Record<string, unknown>)[table];
    if (!Array.isArray(rows)) continue;
    const clean = rows.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row)
      && Object.values(row as Record<string, unknown>).every((v) => v === null || ['string', 'number'].includes(typeof v)));
    if (clean.length) out[table] = clean;
  }
  return out;
}
/** Splits rows so that no chunk is much larger than `max` bytes of JSON (a single bigger row travels alone). */
export function chunkRows<T>(rows: readonly T[], max: number = CLEANUP_LIMITS.restoreChunk): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [], size = 0;
  for (const row of rows) {
    const bytes = JSON.stringify(row).length + 1;
    if (current.length && size + bytes > max) { chunks.push(current); current = []; size = 0; }
    current.push(row);
    size += bytes;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

// ---- What may be deleted ------------------------------------------------------------------------------------------------------

export type Why = 'delete' | 'has_records' | 'fushati' | 'files' | 'too_large';
/**
 * Whether one student is deleted. `history` is the rows of every link table; `fushati` is a cafeteria account linked to the student (a
 * financial record, never deleted here); `files` is evidence with an attached file (the file would be lost, so such a student is left).
 */
export function decide(mode: Mode, history: number, fushati: boolean, files: boolean): Why {
  if (fushati) return 'fushati';
  if (mode === 'empty-only' && history > 0) return 'has_records';
  if (files) return 'files';
  if (history > CLEANUP_LIMITS.history) return 'too_large';
  return 'delete';
}
/** Takes the students to delete in this run, in order, and counts what is left for a later run. */
export function planRun<T extends {history: number}>(deletable: readonly T[]): {run: T[]; later: number} {
  const run: T[] = [];
  let rows = 0;
  for (const item of deletable) {
    if (run.length >= CLEANUP_LIMITS.run) break;
    if (run.length > 0 && rows + item.history > CLEANUP_LIMITS.runHistory) break;
    run.push(item);
    rows += item.history;
  }
  return {run, later: deletable.length - run.length};
}

export function trashExpiry(now: Date): string {
  return new Date(now.getTime() + CLEANUP_LIMITS.trashDays * 86_400_000).toISOString();
}

// ---- Who added a student ------------------------------------------------------------------------------------------------------

/** A file name for the record of an import: no path, no control characters, at most 120 characters. Empty when there is none. */
export function cleanFileName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const last = value.split(/[\\/]/).pop() ?? '';
  let out = '';
  for (const char of last) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || (code >= 127 && code <= 159) || (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || code === 0xfeff) continue;
    out += char;
  }
  return out.trim().slice(0, 120);
}
/**
 * Records who added a student, after the student is saved. It reads the student's own row (so a student that was not saved gets no
 * origin) and never replaces an origin that exists. Bind order: school id, source, batch id, file name, actor id, actor name, student id.
 */
export const ORIGIN_SQL = 'INSERT OR IGNORE INTO khotwa_student_origins(school_id, student_id, source, batch_id, file_name, actor_id, actor_name, created_at) SELECT ?, id, ?, ?, ?, ?, ?, created_at FROM students WHERE id = ?';
