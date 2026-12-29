// School buses: the actions a transport company's owner can switch off for his operations manager and his drivers (docs/SCHOOL-BUS.md «The transport company»). No database and no server
// code here: the screens read the labels, the server reads the rules, and both read the same list.
import type {BusKind} from './bus-rules.ts';

/**
 * The actions the owner may switch off for a person. Everything is allowed until it is switched off (an empty list), which is what every account had before this existed. Each action
 * is enforced in one place for every operation that belongs to it (`capabilityOf`, used by app/api/bus/route.ts, the papers routes).
 */
export const CAPABILITIES = {
  operator: ['fleet', 'team', 'papers', 'alerts', 'hand_entry'],
  driver: ['hand_entry', 'stops', 'papers'],
} as const;
export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES][number];
export const CAPABILITY_LABELS: Record<Capability, {ar: string; en: string; hintAr: string; hintEn: string}> = {
  fleet: {ar: 'إعداد الحافلات والمسارات', en: 'Buses and routes', hintAr: 'الحافلات، الطاقم، المسارات، الركاب، البطاقات، القارئات، سرعة الحد ومكان المدرسة', hintEn: 'Buses, crew, routes, riders, cards, readers, the speed limit and the school place'},
  team: {ar: 'إدارة السائقين والمرافقين', en: 'Drivers and escorts', hintAr: 'إنشاء الحسابات وتعديلها وإيقافها وحذفها وكلمات السر', hintEn: 'Making, editing, switching off and deleting accounts, passwords'},
  papers: {ar: 'المستندات', en: 'Papers', hintAr: 'رفع مستندات الحافلات والسائقين وتعديلها وطلب إعادة المسح', hintEn: 'Uploading, changing and asking for a new scan of papers'},
  alerts: {ar: 'معالجة التنبيهات', en: 'Settling alerts', hintAr: 'إغلاق التنبيهات بملاحظة', hintEn: 'Closing alerts with a note'},
  hand_entry: {ar: 'الإدخال اليدوي', en: 'Entry by hand', hintAr: 'إدخال طالب يدويًا، «لا يركب اليوم»، وإلغاء سجل خاطئ', hintEn: 'Entering a child by hand, «not riding today», taking a wrong row back'},
  stops: {ar: 'إضافة نقاط التوقف', en: 'Adding stops', hintAr: 'إضافة نقطة توقف ووضع طالب عليها بمسح بطاقته', hintEn: 'Adding a stop and putting a child on it by scanning his card'},
};
const OFFICE_OPS: Record<string, Capability> = {
  'save-bus': 'fleet', 'delete-bus': 'fleet', 'set-crew': 'fleet', 'tag': 'fleet', 'renew-rear': 'fleet', 'add-device': 'fleet', 'revoke-device': 'fleet', 'save-route': 'fleet', 'delete-route': 'fleet',
  'delete-stop': 'fleet', 'remove-rider': 'fleet', 'save-stop': 'fleet', 'order-stops': 'fleet', 'set-rider': 'fleet', 'cards': 'fleet', 'replace-card': 'fleet', 'set-scan-options': 'fleet',
  'set-speed-limit': 'fleet', 'set-school-place': 'fleet', 'find-student': 'fleet', 'move-bus': 'fleet',
  'create-staff': 'team', 'resend-staff': 'team', 'set-staff-password': 'team', 'set-staff-active': 'team', 'rename-staff': 'team', 'set-staff-login': 'team', 'delete-staff': 'team', 'move-driver': 'team',
  'resolve-alert': 'alerts', 'manual': 'hand_entry', 'skip': 'hand_entry', 'void': 'hand_entry',
};
const DRIVER_OPS: Record<string, Capability> = {'manual': 'hand_entry', 'skip': 'hand_entry', 'void': 'hand_entry', 'place': 'stops', 'save-stop': 'stops', 'order-stops': 'stops', 'set-rider': 'stops'};

/** The action a step of /api/bus needs for this kind of person, or null when it is not one the owner can switch off. The owner and the administrator never need one. */
export function capabilityOf(op: string, kind: BusKind): Capability | null {
  if (kind === 'operator') return OFFICE_OPS[op] ?? null;
  if (kind === 'driver') return DRIVER_OPS[op] ?? null;
  return null;
}
/** The actions the owner can switch off for this kind. */
export const capabilitiesOf = (kind: BusKind): readonly Capability[] => (kind === 'operator' ? CAPABILITIES.operator : kind === 'driver' ? CAPABILITIES.driver : []);
/** The stored text as a list; unknown words are dropped. */
export const deniedOf = (text: unknown): Capability[] => (typeof text === 'string' && text ? text.split(',').filter((word): word is Capability => word in CAPABILITY_LABELS) : []);
/** May this person take an action? The owner and the administrator always may. */
export const mayDo = (who: {kind: BusKind; admin?: boolean; denied: readonly string[]}, capability: Capability): boolean => who.admin === true || who.kind === 'owner' || !who.denied.includes(capability);

/** The actions asked for, checked against what this kind has (nothing else is accepted), without repeats. null = not a list or an action that kind does not have. */
export function cleanDenied(kind: BusKind, value: unknown): Capability[] | null {
  if (!Array.isArray(value) || value.length > 12) return null;
  const allowed = capabilitiesOf(kind) as readonly string[];
  const out: Capability[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !allowed.includes(item)) return null;
    if (!out.includes(item as Capability)) out.push(item as Capability);
  }
  return out;
}

