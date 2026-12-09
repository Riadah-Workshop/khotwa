/** The school's place and stage, kept beside its name so every screen and print says which school this is. */
export const SCHOOL_STAGES = ['kindergarten', 'primary', 'intermediate', 'secondary'] as const;
export type SchoolStage = (typeof SCHOOL_STAGES)[number];
export const SCHOOL_STAGE_LABEL: Record<SchoolStage, {ar: string; en: string}> = {
  kindergarten: {ar: 'رياض أطفال', en: 'Kindergarten'},
  primary: {ar: 'المرحلة الابتدائية', en: 'Primary stage'},
  intermediate: {ar: 'المرحلة المتوسطة', en: 'Intermediate stage'},
  secondary: {ar: 'المرحلة الثانوية', en: 'Secondary stage'}
};
export const SCHOOL_CITY_MAX = 80;
export type SchoolProfile = {city: string; stage: SchoolStage | ''};
export const EMPTY_SCHOOL_PROFILE: SchoolProfile = {city: '', stage: ''};

export function normalizeStage(value: unknown): SchoolStage | '' {
  return typeof value === 'string' && (SCHOOL_STAGES as readonly string[]).includes(value) ? (value as SchoolStage) : '';
}
/** Whitespace folded and capped, so a pasted line break or a very long value cannot spoil a printed header. */
export function cleanCity(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, SCHOOL_CITY_MAX) : '';
}
/** Reads the profile out of the per-school settings record (`schoolCity`, `schoolStage`). */
export function schoolProfileFrom(settings: Record<string, string> | null | undefined): SchoolProfile {
  return {city: cleanCity(settings?.schoolCity), stage: normalizeStage(settings?.schoolStage)};
}
export function stageLabel(stage: string, language: 'ar' | 'en' = 'ar'): string {
  const s = normalizeStage(stage);
  return s ? SCHOOL_STAGE_LABEL[s][language] : '';
}
/** «city • stage», or just the part that is known; empty when neither is set. */
export function placeLine(profile: Partial<SchoolProfile> | null | undefined, language: 'ar' | 'en' = 'ar'): string {
  return [cleanCity(profile?.city), stageLabel(profile?.stage || '', language)].filter(Boolean).join(' • ');
}
/** «school • city • stage» for places that need one line (window titles, labels). */
export function schoolLine(school: string, profile: Partial<SchoolProfile> | null | undefined, language: 'ar' | 'en' = 'ar'): string {
  return [school.trim(), placeLine(profile, language)].filter(Boolean).join(' • ');
}
