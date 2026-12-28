// School buses: the papers of the buses and the drivers (lib/bus-fleet.ts has the rules, docs/SCHOOL-BUS.md «The fleet and its papers»). One current paper of each kind for each bus
// and each driver: a new upload replaces the old one and the old file is deleted from the private bucket. Every query names the signed school.
//
// The file is stored first and the row second, so a row never points at a missing file; if the row cannot be written the new file is taken back out. The old file goes last, and a
// failure to delete it only leaves a stray object (never a paper that is wrong).
//
// A driver adds his own papers once («مستنداتي الرقمية», docs/SCHOOL-BUS.md «The driver's digital papers»): the periodic inspection and the vehicle registration of a bus he crews, and his own
// residence permit and driving licence. A paper that is there is fixed for him: he can scan it again only when it has expired, or after the office asked (`rescan_requested_at`). The office
// is not bound by this: it can replace, change or delete any paper, and ask for a new scan.
import {evidenceFileName} from './evidence-files.ts';
import {DOC_KINDS, DOC_LABELS, cleanExpiry, docFileKey, docFileProblem, docStatus, isDocKind, isDocSubject} from './bus-fleet.ts';
import type {DocKind, DocStatus, DocSubject} from './bus-fleet.ts';
import type {BusProblem} from './bus-rules.ts';

type Ok<T = object> = ({ok: true} & T) | {ok: false; problem: BusProblem};
const fail = (problem: BusProblem): {ok: false; problem: BusProblem} => ({ok: false, problem});
const idOk = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);

/** The private bucket, as far as this file uses it. */
export type Store = {put(key: string, value: Uint8Array, options: {httpMetadata: {contentType: string}}): Promise<unknown>; delete(key: string): Promise<void>};

/** One paper's state. A paper that was never uploaded has no id, no day and status `missing`. */
export type DocOut = {id: string; kind: DocKind; label: {ar: string; en: string}; expiresOn: string; status: DocStatus; daysLeft: number | null; fileName: string; fileSize: number; uploadedAt: string; uploadedByName: string;
  /** The day and time the office asked the driver to scan this paper again ('' = it did not), and who asked. */ rescanRequestedAt: string; rescanRequestedByName: string};
/** One bus or one driver with its papers: every kind is there. */
export type SubjectPapers = {subjectKind: DocSubject; subjectId: string; name: string; sub: string; active: boolean; docs: DocOut[]};
export type PapersOut = {today: string; subjects: SubjectPapers[]; totals: {expired: number; soon: number; missing: number}};

type Row = {id: string; subject_kind: string; subject_id: string; doc_kind: string; expires_on: string; file_name: string; file_size: number; uploaded_at: string; uploaded_by_name: string; rescan_requested_at: string; rescan_requested_by_name: string};
const COLUMNS = 'id, subject_kind, subject_id, doc_kind, expires_on, file_name, file_size, uploaded_at, uploaded_by_name, rescan_requested_at, rescan_requested_by_name';

/** One row of the table as the paper it is today. */
function docOut(kind: DocKind, row: Row | undefined, today: string): DocOut {
  const state = docStatus(row?.expires_on, today);
  return {
    id: row?.id ?? '', kind, label: DOC_LABELS[kind], expiresOn: row?.expires_on ?? '', status: state.status, daysLeft: state.daysLeft,
    fileName: row?.file_name ?? '', fileSize: row?.file_size ?? 0, uploadedAt: row?.uploaded_at ?? '', uploadedByName: row?.uploaded_by_name ?? '',
    rescanRequestedAt: row?.rescan_requested_at ?? '', rescanRequestedByName: row?.rescan_requested_by_name ?? '',
  };
}

/** Every active bus and driver of the school with its papers and where each stands today, and how many are expired, ending soon or missing (a switched-off bus or driver is not counted). */
export async function papersOf(db: D1Database, schoolId: string, today: string): Promise<PapersOut> {
  const [buses, drivers, docs] = await db.batch([
    db.prepare('SELECT id, name, plate, make, body_type, active FROM khotwa_buses WHERE school_id = ? ORDER BY name').bind(schoolId),
    db.prepare("SELECT b.account_id AS id, a.full_name AS name, a.active FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.school_id = ? AND a.school_id = ? AND b.kind = 'driver' ORDER BY a.full_name").bind(schoolId, schoolId),
    db.prepare(`SELECT ${COLUMNS} FROM khotwa_bus_documents WHERE school_id = ?`).bind(schoolId),
  ]);
  const rows = docs.results as Row[];
  const subjects: SubjectPapers[] = [];
  const add = (subjectKind: DocSubject, subjectId: string, name: string, sub: string, active: boolean) => {
    subjects.push({
      subjectKind, subjectId, name, sub, active,
      docs: DOC_KINDS[subjectKind].map((kind) => docOut(kind as DocKind, rows.find((entry) => entry.subject_kind === subjectKind && entry.subject_id === subjectId && entry.doc_kind === kind), today)),
    });
  };
  for (const bus of buses.results as {id: string; name: string; plate: string; active: number}[]) add('bus', bus.id, bus.name, bus.plate, bus.active === 1);
  for (const driver of drivers.results as {id: string; name: string; active: number}[]) add('driver', driver.id, driver.name, '', driver.active === 1);
  const totals = {expired: 0, soon: 0, missing: 0};
  for (const subject of subjects) if (subject.active) for (const doc of subject.docs) if (doc.status !== 'valid') totals[doc.status] += 1;
  return {today, subjects, totals};
}

/** One paper of this school by id: its file key and the facts the download needs. */
export async function paperFile(db: D1Database, schoolId: string, id: string): Promise<{key: string; name: string; mime: string} | null> {
  if (!idOk(id)) return null;
  const row = await db.prepare('SELECT file_key, file_name, file_mime FROM khotwa_bus_documents WHERE id = ? AND school_id = ?').bind(id, schoolId).first<{file_key: string; file_name: string; file_mime: string}>();
  return row ? {key: row.file_key, name: row.file_name, mime: row.file_mime} : null;
}

/**
 * Keep a paper: a PDF or a JPG with the day it expires, for a bus or a driver of this school. `file.mime` is the type read from the file's own first bytes. A paper of the same kind
 * that is already there is replaced.
 */
export async function savePaper(db: D1Database, store: Store, input: {
  schoolId: string; actor: {id: string; name: string}; subjectKind: unknown; subjectId: unknown; docKind: unknown; expiresOn: unknown; today: string;
  file: {bytes: Uint8Array; mime: string; name: string};
  /** A driver's scan: a paper that is there is replaced only when it has expired (with a later day) or the office asked for a new scan. The office never sets this. */
  driverLock?: boolean;
}): Promise<Ok<{id: string}>> {
  if (!isDocSubject(input.subjectKind) || !idOk(input.subjectId) || !isDocKind(input.subjectKind, input.docKind)) return fail('bad_input');
  const expires = cleanExpiry(input.expiresOn, input.today);
  if (!expires) return fail('bad_expiry');
  const problem = docFileProblem(input.file.mime, input.file.bytes.length);
  if (problem) return fail(problem);
  const found = input.subjectKind === 'bus'
    ? await db.prepare('SELECT 1 AS yes FROM khotwa_buses WHERE id = ? AND school_id = ?').bind(input.subjectId, input.schoolId).first()
    : await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts WHERE account_id = ? AND school_id = ? AND kind = 'driver'").bind(input.subjectId, input.schoolId).first();
  if (!found) return fail('not_found');
  const old = await db.prepare('SELECT id, file_key, expires_on, rescan_requested_at FROM khotwa_bus_documents WHERE school_id = ? AND subject_id = ? AND doc_kind = ?').bind(input.schoolId, input.subjectId, input.docKind).first<{id: string; file_key: string; expires_on: string; rescan_requested_at: string}>();
  if (input.driverLock && old) {
    const asked = old.rescan_requested_at !== '';
    if (!asked && old.expires_on >= input.today) return fail('doc_locked');
    // After the paper ended the new day must be later than the old one: the same photo with the same day would change nothing. When the office asked, the day may be the same (a blurred photo).
    if (!asked && expires <= old.expires_on) return fail('expiry_old');
  }
  const id = old?.id ?? crypto.randomUUID();
  const key = docFileKey(input.schoolId, id, crypto.randomUUID());
  await store.put(key, input.file.bytes, {httpMetadata: {contentType: input.file.mime}});
  let changed = 0;
  try {
    // The guard is in the statement itself, so two scans at the same moment cannot both replace a paper that is fixed for the driver.
    const guard = input.driverLock ? ' WHERE khotwa_bus_documents.expires_on < ? OR khotwa_bus_documents.rescan_requested_at != \'\'' : '';
    const done = await db.prepare(
      `INSERT INTO khotwa_bus_documents(id, school_id, subject_kind, subject_id, doc_kind, expires_on, file_key, file_name, file_mime, file_size, uploaded_at, uploaded_by, uploaded_by_name)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id, subject_id, doc_kind) DO UPDATE SET expires_on = excluded.expires_on, file_key = excluded.file_key, file_name = excluded.file_name, file_mime = excluded.file_mime,
         file_size = excluded.file_size, uploaded_at = excluded.uploaded_at, uploaded_by = excluded.uploaded_by, uploaded_by_name = excluded.uploaded_by_name,
         rescan_requested_at = '', rescan_requested_by_name = ''${guard}`,
    ).bind(id, input.schoolId, input.subjectKind, input.subjectId, input.docKind, expires, key, evidenceFileName(input.file.name), input.file.mime, input.file.bytes.length, new Date().toISOString(), input.actor.id, input.actor.name.slice(0, 100), ...(input.driverLock ? [input.today] : [])).run();
    changed = done.meta.changes;
  } catch (error) {
    try { await store.delete(key); } catch { /* a stray object, never a wrong paper */ }
    throw error;
  }
  if (!changed) {
    // Somebody else's scan got there first: the paper is fixed again, and the file that was just stored is taken back out.
    try { await store.delete(key); } catch { /* a stray object, never a wrong paper */ }
    return fail('doc_locked');
  }
  if (old) { try { await store.delete(old.file_key); } catch (error) { console.warn('khotwa_bus_document_old_file_kept', error instanceof Error ? error.name : 'unknown'); } }
  return {ok: true, id};
}

/** A new expiry day for a paper that is already there (a renewal that did not change the file). */
export async function setPaperExpiry(db: D1Database, input: {schoolId: string; id: unknown; expiresOn: unknown; today: string}): Promise<Ok> {
  if (!idOk(input.id)) return fail('not_found');
  const expires = cleanExpiry(input.expiresOn, input.today);
  if (!expires) return fail('bad_expiry');
  const done = await db.prepare('UPDATE khotwa_bus_documents SET expires_on = ? WHERE id = ? AND school_id = ?').bind(expires, input.id, input.schoolId).run();
  return done.meta.changes ? {ok: true} : fail('not_found');
}

/** Take a paper away: the row, then its file. */
export async function deletePaper(db: D1Database, store: Store | null, schoolId: string, id: unknown): Promise<Ok> {
  if (!idOk(id)) return fail('not_found');
  const row = await db.prepare('SELECT file_key FROM khotwa_bus_documents WHERE id = ? AND school_id = ?').bind(id, schoolId).first<{file_key: string}>();
  if (!row) return fail('not_found');
  await db.prepare('DELETE FROM khotwa_bus_documents WHERE id = ? AND school_id = ?').bind(id, schoolId).run();
  try { await store?.delete(row.file_key); } catch (error) { console.warn('khotwa_bus_document_file_kept', error instanceof Error ? error.name : 'unknown'); }
  return {ok: true};
}

/** The storage keys of every paper of a school, or of one subject (a driver whose account is deleted): they are deleted from the bucket with the rows. */
export async function paperKeys(db: D1Database, schoolId: string, subjectId?: string): Promise<string[]> {
  try {
    const rows = subjectId
      ? await db.prepare('SELECT file_key FROM khotwa_bus_documents WHERE school_id = ? AND subject_id = ?').bind(schoolId, subjectId).all<{file_key: string}>()
      : await db.prepare('SELECT file_key FROM khotwa_bus_documents WHERE school_id = ?').bind(schoolId).all<{file_key: string}>();
    return rows.results.map((row) => row.file_key);
  } catch {
    return [];
  }
}

/** The office asks the driver to scan a paper again (it is there, but wrong or blurred or changed): until a new scan arrives the driver may replace it. */
export async function requestRescan(db: D1Database, input: {schoolId: string; id: unknown; byName: string; now: string}): Promise<Ok> {
  if (!idOk(input.id)) return fail('not_found');
  const done = await db.prepare("UPDATE khotwa_bus_documents SET rescan_requested_at = ?, rescan_requested_by_name = ? WHERE id = ? AND school_id = ?").bind(input.now, input.byName.slice(0, 100), input.id, input.schoolId).run();
  return done.meta.changes ? {ok: true} : fail('not_found');
}

/** The office takes the request back: the paper is fixed again. */
export async function cancelRescan(db: D1Database, input: {schoolId: string; id: unknown}): Promise<Ok> {
  if (!idOk(input.id)) return fail('not_found');
  const done = await db.prepare("UPDATE khotwa_bus_documents SET rescan_requested_at = '', rescan_requested_by_name = '' WHERE id = ? AND school_id = ?").bind(input.id, input.schoolId).run();
  return done.meta.changes ? {ok: true} : fail('not_found');
}

/** Why a driver can or cannot scan a paper now: never uploaded, ended, asked for by the office, or fixed. */
export type ScanState = 'missing' | 'expired' | 'requested' | 'locked';
export type DriverDoc = DocOut & {canScan: boolean; scan: ScanState};
export type DriverSubject = {subjectKind: DocSubject; subjectId: string; name: string; sub: string; mine: boolean; docs: DriverDoc[]};
export type DriverPapersOut = {today: string; subjects: DriverSubject[]; todo: number};

/** What a driver can do with a paper today. */
export function scanState(doc: Pick<DocOut, 'status' | 'rescanRequestedAt'>): ScanState {
  if (doc.status === 'missing') return 'missing';
  if (doc.rescanRequestedAt) return 'requested';
  return doc.status === 'expired' ? 'expired' : 'locked';
}

/**
 * «مستنداتي الرقمية»: the papers of the driver himself and of the buses he crews now (a bus he was taken off is no longer here), each with whether he can scan it. `todo` counts the papers he
 * should scan: missing, ended or asked for again.
 */
export async function driverPapers(db: D1Database, schoolId: string, driverId: string, today: string): Promise<DriverPapersOut> {
  const [me, buses, docs] = await db.batch([
    db.prepare("SELECT a.full_name AS name FROM khotwa_bus_accounts b JOIN khotwa_accounts a ON a.id = b.account_id WHERE b.account_id = ? AND b.school_id = ? AND a.school_id = ? AND b.kind = 'driver'").bind(driverId, schoolId, schoolId),
    db.prepare('SELECT b.id, b.name, b.plate FROM khotwa_bus_crew c JOIN khotwa_buses b ON b.id = c.bus_id WHERE c.account_id = ? AND c.school_id = ? AND b.school_id = ? ORDER BY b.name').bind(driverId, schoolId, schoolId),
    db.prepare(`SELECT ${COLUMNS} FROM khotwa_bus_documents WHERE school_id = ? AND (subject_id = ? OR subject_id IN (SELECT bus_id FROM khotwa_bus_crew WHERE account_id = ? AND school_id = ?))`).bind(schoolId, driverId, driverId, schoolId),
  ]);
  const self = (me.results as {name: string}[])[0];
  if (!self) return {today, subjects: [], todo: 0};
  const rows = docs.results as Row[];
  const subjects: DriverSubject[] = [];
  const add = (subjectKind: DocSubject, subjectId: string, name: string, sub: string, mine: boolean) => subjects.push({
    subjectKind, subjectId, name, sub, mine,
    docs: DOC_KINDS[subjectKind].map((kind) => {
      const doc = docOut(kind as DocKind, rows.find((entry) => entry.subject_kind === subjectKind && entry.subject_id === subjectId && entry.doc_kind === kind), today);
      const scan = scanState(doc);
      return {...doc, scan, canScan: scan !== 'locked'};
    }),
  });
  for (const bus of buses.results as {id: string; name: string; plate: string}[]) add('bus', bus.id, bus.name, bus.plate, false);
  add('driver', driverId, self.name, '', true);
  return {today, subjects, todo: subjects.reduce((sum, subject) => sum + subject.docs.filter((doc) => doc.canScan).length, 0)};
}

/** Whether this driver may handle the papers of this subject: himself, or a bus of this school that he crews. */
async function driverMayUse(db: D1Database, schoolId: string, driverId: string, subjectKind: unknown, subjectId: unknown): Promise<boolean> {
  if (!idOk(subjectId)) return false;
  if (subjectKind === 'driver') return subjectId === driverId && !!(await db.prepare("SELECT 1 AS yes FROM khotwa_bus_accounts WHERE account_id = ? AND school_id = ? AND kind = 'driver'").bind(driverId, schoolId).first());
  if (subjectKind === 'bus') return !!(await db.prepare('SELECT 1 AS yes FROM khotwa_bus_crew c JOIN khotwa_bus_accounts a ON a.account_id = c.account_id AND a.school_id = c.school_id JOIN khotwa_buses b ON b.id = c.bus_id AND b.school_id = c.school_id WHERE c.account_id = ? AND c.bus_id = ? AND c.school_id = ? AND a.kind = ?').bind(driverId, subjectId, schoolId, 'driver').first());
  return false;
}

/** A driver's scan of one of his papers (see `savePaper`'s driverLock). He may not scan a paper of a bus he does not crew, nor another driver's. */
export async function saveDriverPaper(db: D1Database, store: Store, input: {
  schoolId: string; driver: {id: string; name: string}; subjectKind: unknown; subjectId: unknown; docKind: unknown; expiresOn: unknown; today: string; file: {bytes: Uint8Array; mime: string; name: string};
}): Promise<Ok<{id: string}>> {
  if (!(await driverMayUse(db, input.schoolId, input.driver.id, input.subjectKind, input.subjectId))) return fail('not_crew');
  return savePaper(db, store, {schoolId: input.schoolId, actor: input.driver, subjectKind: input.subjectKind, subjectId: input.subjectId, docKind: input.docKind, expiresOn: input.expiresOn, today: input.today, file: input.file, driverLock: true});
}

/** The file of one of the driver's own papers (or of a bus he crews): null for anything else. */
export async function driverPaperFile(db: D1Database, schoolId: string, driverId: string, id: string): Promise<{key: string; name: string; mime: string} | null> {
  if (!idOk(id)) return null;
  const row = await db.prepare('SELECT subject_kind, subject_id, file_key, file_name, file_mime FROM khotwa_bus_documents WHERE id = ? AND school_id = ?').bind(id, schoolId).first<{subject_kind: string; subject_id: string; file_key: string; file_name: string; file_mime: string}>();
  if (!row || !(await driverMayUse(db, schoolId, driverId, row.subject_kind, row.subject_id))) return null;
  return {key: row.file_key, name: row.file_name, mime: row.file_mime};
}
