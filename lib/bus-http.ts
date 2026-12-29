// School buses: what every bus route does the same way (docs/SCHOOL-BUS.md): reading a small JSON body, plain values from it, the status each
// problem is answered with, and turning a scanned text into a child of this school.
import {readCode} from './bus-card.ts';
import {cardIsCurrent} from './bus-setup.ts';
import {schoolBarcodeOf, scanOptionsOf, studentOfSchoolBarcode} from './bus-scan-options.ts';
import {BUS_PROBLEMS} from './bus-rules.ts';
import type {BusProblem} from './bus-rules.ts';
import type {Student} from './bus-trips.ts';

export const REQUEST_ID = /^[\w-]{8,64}$/;
const ID = /^[\w-]{1,80}$/;

/** A small JSON object from the request, or the reason there is none: 'type' (not JSON), 'big' (over the limit) or 'bad' (not an object). */
export async function readBody(request: Request, maxChars = 6000): Promise<{ok: true; body: Record<string, unknown>; size: number} | {ok: false; why: 'type' | 'big' | 'bad'}> {
  if (!request.headers.get('content-type')?.includes('application/json')) return {ok: false, why: 'type'};
  const text = await request.text();
  if (text.length > maxChars) return {ok: false, why: 'big'};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? {ok: true, body: value as Record<string, unknown>, size: text.length} : {ok: false, why: 'bad'};
  } catch {
    return {ok: false, why: 'bad'};
  }
}

/** An id as the routes hand them out (letters, digits, dash, underscore), or ''. */
export const idOf = (value: unknown): string => (typeof value === 'string' && ID.test(value) ? value : '');
/** A plain string of at most `max` characters, or ''. */
export const textOf = (value: unknown, max = 200): string => (typeof value === 'string' ? value.slice(0, max) : '');
export const requestIdOf = (value: unknown): string => (typeof value === 'string' && REQUEST_ID.test(value) ? value : '');
export const numberOf = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** The body a refusal is answered with: the problem's sentence, or the more exact one the function gave (which rule a password broke). */
export const refusalBody = (refusal: {problem: BusProblem; detail?: string}): {error: string; problem: BusProblem} => ({error: refusal.detail || BUS_PROBLEMS[refusal.problem], problem: refusal.problem});

/** The status each problem is answered with. */
export function statusOf(problem: BusProblem): number {
  switch (problem) {
    case 'not_found': case 'no_open_trip': case 'no_student': return 404;
    case 'not_allowed': case 'not_crew': case 'other_school': case 'cap_off': case 'phone_scan_off': case 'reader_scan_off': return 403;
    case 'too_fast': return 429;
    case 'file_big': return 413;
    case 'files_off': return 503;
    case 'auto_route': return 409;
    case 'busy': return 503;
    case 'trip_closed': case 'trip_done': case 'bus_busy': case 'already_on_bus': case 'already_off': case 'duplicate': case 'has_history': case 'has_riders': case 'cannot_close': case 'cannot_void': case 'wrong_bus': case 'card_revoked': case 'id_taken': case 'inactive': case 'limit': case 'doc_locked': case 'company_taken': case 'school_taken': case 'school_busy': case 'phone_mode': case 'trip_open': case 'home_school': case 'has_company': case 'linked': return 409;
    default: return 400;
  }
}

/**
 * A scanned text as a child of this school: the code's signature is ours, it is a child's card of this school, the card is the child's current one, and the
 * child is still an active student. `tenant` is the school's own database.
 */
export async function resolveCard(db: D1Database, tenant: D1Database, input: {secret: string | undefined; schoolId: string; text: unknown}): Promise<{ok: true; student: Student} | {ok: false; problem: BusProblem}> {
  if (!input.secret) return {ok: false, problem: 'busy'};
  const code = await readCode(input.secret, input.text);
  if (!code) {
    // Not one of our signed codes. When the school accepts the child's school barcode (16 digits, off until the operations manager switches it on) it is read here;
    // otherwise, and for anything else, it is the same «bad code» as before.
    const barcode = schoolBarcodeOf(input.text);
    if (!barcode || !(await scanOptionsOf(db, input.schoolId)).schoolBarcode) return {ok: false, problem: 'bad_code'};
    const known = await studentOfSchoolBarcode(tenant, barcode);
    return known ? {ok: true, student: known} : {ok: false, problem: 'no_student'};
  }
  if (code.type !== 'card') return {ok: false, problem: 'bad_code'};
  if (code.schoolId !== input.schoolId) return {ok: false, problem: 'other_school'};
  const state = await cardIsCurrent(db, input.schoolId, code.studentId, code.nonce);
  if (state === 'revoked') return {ok: false, problem: 'card_revoked'};
  if (state === 'unknown') return {ok: false, problem: 'bad_code'};
  const student = await tenant.prepare('SELECT id, name, grade, classroom FROM students WHERE id = ? AND active = 1').bind(code.studentId).first<Student>();
  return student ? {ok: true, student} : {ok: false, problem: 'no_student'};
}
