// School buses: the fleet and its papers, with no database (docs/SCHOOL-BUS.md, «The fleet and its papers»).
//
// A bus is chosen from lists, never typed: the make (Toyota, Hyundai …), the type (Hiace van, Coaster, large bus) and the number of seats, which depends on the type. The plate is typed.
// A bus and a driver each have two papers that expire: the bus its licence and its periodic inspection, the driver his driving licence and his ID or residence card. Each is a PDF or a JPG
// of at most 2 MB with the day it expires; the file itself is kept in the private bucket (app/api/bus/documents).
import {cleanPlate} from './bus-rules.ts';

// ---- what a bus is -----------------------------------------------------------------------------------------------------------------------

export const BUS_MAKES = ['toyota', 'hyundai', 'isuzu', 'mitsubishi', 'nissan', 'mercedes', 'ford', 'other'] as const;
export type BusMake = (typeof BUS_MAKES)[number];
export const MAKE_LABELS: Record<BusMake, {ar: string; en: string}> = {
  toyota: {ar: 'تويوتا', en: 'Toyota'}, hyundai: {ar: 'هيونداي', en: 'Hyundai'}, isuzu: {ar: 'إيسوزو', en: 'Isuzu'}, mitsubishi: {ar: 'ميتسوبيشي', en: 'Mitsubishi'},
  nissan: {ar: 'نيسان', en: 'Nissan'}, mercedes: {ar: 'مرسيدس', en: 'Mercedes-Benz'}, ford: {ar: 'فورد', en: 'Ford'}, other: {ar: 'أخرى', en: 'Other'},
};

export const BUS_TYPES = ['hiace', 'coaster', 'large_bus'] as const;
export type BusType = (typeof BUS_TYPES)[number];
export const TYPE_LABELS: Record<BusType, {ar: string; en: string}> = {
  hiace: {ar: 'هايس (فان)', en: 'Hiace (van)'}, coaster: {ar: 'كوستر (حافلة متوسطة)', en: 'Coaster (midi bus)'}, large_bus: {ar: 'حافلة كبيرة', en: 'Large bus'},
};
/** The passenger seats a bus of each type is sold with: the list the operations manager picks from. */
export const SEAT_OPTIONS: Record<BusType, readonly number[]> = {hiace: [12, 14, 15], coaster: [18, 22, 26, 30], large_bus: [40, 45, 50, 55, 60]};

export const isMake = (value: unknown): value is BusMake => typeof value === 'string' && (BUS_MAKES as readonly string[]).includes(value);
export const isType = (value: unknown): value is BusType => typeof value === 'string' && (BUS_TYPES as readonly string[]).includes(value);

export type FleetFields = {make: BusMake | ''; type: BusType | ''; seats: number; plate: string};

/**
 * What a bus is, from what was sent. Make and type come together or not at all: a bus made before the lists existed has neither, and its seats are any whole number up to 100
 * as before. With a type, the seats must be one of that type's own numbers, and the plate must be there (three characters at least).
 */
export function cleanFleet(input: {make: unknown; type: unknown; seats: unknown; plate: unknown}): {ok: true; fleet: FleetFields} | {ok: false} {
  const none = (value: unknown) => value === undefined || value === null || value === '';
  const seats = Number(input.seats ?? 0);
  const plate = cleanPlate(input.plate);
  if (none(input.make) && none(input.type)) return Number.isInteger(seats) && seats >= 0 && seats <= 100 ? {ok: true, fleet: {make: '', type: '', seats, plate}} : {ok: false};
  if (!isMake(input.make) || !isType(input.type)) return {ok: false};
  if (!SEAT_OPTIONS[input.type].includes(seats) || plate.length < 3) return {ok: false};
  return {ok: true, fleet: {make: input.make, type: input.type, seats, plate}};
}

/** The name the screens show for a bus that was made from the lists: «Toyota Coaster». */
export const fleetTitle = (make: string, type: string, language: 'ar' | 'en'): string =>
  [isMake(make) ? MAKE_LABELS[make][language] : '', isType(type) ? TYPE_LABELS[type][language] : ''].filter(Boolean).join(' ');

// ---- the papers ------------------------------------------------------------------------------------------------------------------------------

export const DOC_SUBJECTS = ['bus', 'driver'] as const;
export type DocSubject = (typeof DOC_SUBJECTS)[number];
export const DOC_KINDS: Record<DocSubject, readonly string[]> = {bus: ['bus_license', 'inspection'], driver: ['driver_license', 'iqama']};
export type DocKind = 'bus_license' | 'inspection' | 'driver_license' | 'iqama';
export const DOC_LABELS: Record<DocKind, {ar: string; en: string}> = {
  bus_license: {ar: 'استمارة السيارة (رخصة السير)', en: 'Vehicle registration (bus licence)'}, inspection: {ar: 'الفحص الدوري', en: 'Periodic inspection'},
  driver_license: {ar: 'رخصة قيادة السائق', en: 'Driver licence'}, iqama: {ar: 'هوية / إقامة السائق', en: 'Driver ID / residence'},
};
export const isDocSubject = (value: unknown): value is DocSubject => value === 'bus' || value === 'driver';
export const isDocKind = (subject: DocSubject, value: unknown): value is DocKind => typeof value === 'string' && DOC_KINDS[subject].includes(value);

/** A paper is shown as «ending soon» this many days before the day it expires. */
export const DOC_SOON_DAYS = 30;
/** The largest file, in bytes (the same 2 MB as an absence excuse). */
export const DOC_FILE_BYTES = 2 * 1024 * 1024;
/** The two kinds of file a paper may be, read from the file's own first bytes by the route. */
export const DOC_FILE_TYPES = ['application/pdf', 'image/jpeg'] as const;

/** What is wrong with a chosen file, or null: its size first (cheap), then its type. */
export function docFileProblem(mime: string, size: number): 'no_file' | 'file_big' | 'file_type' | null {
  if (!size) return 'no_file';
  if (size > DOC_FILE_BYTES) return 'file_big';
  return (DOC_FILE_TYPES as readonly string[]).includes(mime) ? null : 'file_type';
}

/** The storage key of a paper: the school and the paper are in it, a random part makes it unguessable. */
export const docFileKey = (schoolId: string, docId: string, random: string): string => `bus-documents/${schoolId}/${docId}/${random}`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day written as YYYY-MM-DD. */
export const validDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
};
const dayNumber = (day: string): number => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);

/** The day a paper expires: a real day between the year 2000 and fifteen years from today (a paper that has already expired may still be kept on record). */
export function cleanExpiry(value: unknown, today: string): string | null {
  if (!validDay(value) || value < '2000-01-01') return null;
  return dayNumber(value) - dayNumber(today) > 15 * 366 ? null : value;
}

export type DocStatus = 'valid' | 'soon' | 'expired' | 'missing';
/** Where a paper stands today: valid, ending within DOC_SOON_DAYS (its last valid day included), expired (its last valid day was yesterday or earlier), or not uploaded. `daysLeft` is 0 on the last valid day. */
export function docStatus(expiresOn: string | null | undefined, today: string): {status: DocStatus; daysLeft: number | null} {
  if (!expiresOn || !validDay(expiresOn)) return {status: 'missing', daysLeft: null};
  const left = dayNumber(expiresOn) - dayNumber(today);
  if (left < 0) return {status: 'expired', daysLeft: left};
  return {status: left <= DOC_SOON_DAYS ? 'soon' : 'valid', daysLeft: left};
}
