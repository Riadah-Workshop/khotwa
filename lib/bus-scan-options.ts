// School bus: which codes the buses read (docs/SCHOOL-BUS.md «Ways to read a child»).
//
// The bus card is always read. A school may also accept the child's school barcode, the 16 digits printed in «بطاقات الباركود» (lib/attendance.ts
// barcodeForStudent) that the attendance round already reads, so it needs no second card. That barcode is not signed and cannot be replaced
// like a bus card, so it is off until the operations manager switches it on (khotwa_bus_settings.school_barcode, migration 0064).
import {barcodeForStudent} from './attendance.ts';
import type {Student} from './bus-trips.ts';

export type ScanOptions = {schoolBarcode: boolean};
export const DEFAULT_SCAN_OPTIONS: ScanOptions = {schoolBarcode: false};

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
/** A typed or scanned text as a school barcode: exactly 16 digits (Arabic-Indic digits from a keyboard count), or null for anything else. */
export function schoolBarcodeOf(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > 40) return null;
  const latin = text.trim().replace(/[٠-٩۰-۹]/g, (digit) => String(Math.max(ARABIC_DIGITS.indexOf(digit), PERSIAN_DIGITS.indexOf(digit))));
  return /^[0-9]{16}$/.test(latin) ? latin : null;
}

export async function scanOptionsOf(db: D1Database, schoolId: string): Promise<ScanOptions> {
  const row = await db.prepare('SELECT school_barcode FROM khotwa_bus_settings WHERE school_id = ?').bind(schoolId).first<{school_barcode: number}>();
  return row ? {schoolBarcode: row.school_barcode === 1} : DEFAULT_SCAN_OPTIONS;
}

export async function setScanOptions(db: D1Database, input: {schoolId: string; schoolBarcode: unknown; actorId: string; actorName: string; nowIso: string}): Promise<{ok: true; options: ScanOptions} | {ok: false; problem: 'bad_input'}> {
  if (typeof input.schoolBarcode !== 'boolean') return {ok: false, problem: 'bad_input'};
  await db.prepare(
    `INSERT INTO khotwa_bus_settings(school_id, school_barcode, updated_at, updated_by, updated_by_name) VALUES(?, ?, ?, ?, ?)
     ON CONFLICT(school_id) DO UPDATE SET school_barcode = excluded.school_barcode, updated_at = excluded.updated_at, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name`,
  ).bind(input.schoolId, input.schoolBarcode ? 1 : 0, input.nowIso, input.actorId, input.actorName.slice(0, 100)).run();
  return {ok: true, options: {schoolBarcode: input.schoolBarcode}};
}

/**
 * The active student of this school (`tenant` is the school's own database) whose school barcode this is. The number holds the first 48 bits of the student's
 * id, so the candidates are found by those digits and each is checked against the very function that printed the barcode. Two students with the same number
 * (the attendance cards warn about that too) are refused: a child is never guessed.
 */
export async function studentOfSchoolBarcode(tenant: D1Database, barcode: string): Promise<Student | null> {
  const hex = BigInt(barcode).toString(16).padStart(12, '0');
  if (hex.length > 12) return null;
  const rows = (await tenant.prepare("SELECT id, name, grade, classroom FROM students WHERE active = 1 AND (substr(replace(lower(id), '-', ''), 1, 12) = ? OR id = ?)").bind(hex, barcode).all<Student>()).results;
  const found = rows.filter((row) => barcodeForStudent(row.id) === barcode);
  return found.length === 1 ? found[0] : null;
}
