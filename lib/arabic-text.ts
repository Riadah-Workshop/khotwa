// Arabic letters folded for comparing and searching (group B2 of docs/DUPLICATES-AUDIT.md).
// Six screens and libs each carried a copy of these two functions; they now import this file.
//
// Not merged on purpose: `normText` in lib/student-import.ts (it also converts digits and strips control characters,
// for imports), `careName` in lib/student-care.ts, `normalizeServiceSearch` in lib/service-catalog.ts and the
// normaliser of lib/care-report.ts: each folds more (ة, ٱ, NFKC, punctuation) and a search that used one must not change.

/** أ إ آ become ا, ى becomes ي, and the Arabic diacritics (U+064B to U+065F) are removed. Letter case is kept. */
export const foldArabic = (s: string): string => s.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[ً-ٟ]/g, '');

/** `foldArabic`, lower-cased: the key that two spellings of one name share. */
export const searchKey = (s: string): string => foldArabic(s).toLowerCase();
