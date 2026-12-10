/**
 * One password rule for every place a password is chosen (activation, reset, change in the account page), shared by the server
 * (which decides) and the screen (which only explains). It follows NIST SP 800-63B §3.1.1 and OWASP ASVS V2.1:
 *
 *   - length is the rule: at least 12 and at most 128 characters (counted as characters, not bytes), spaces allowed;
 *   - the alphabet is the English keyboard: English letters, digits, symbols and the space, and nothing else (no Arabic, Urdu or any
 *     other script, no Arabic-Indic digits, no emoji). It limits what may be typed; it does not demand a mix of kinds;
 *   - no composition rules («one capital, one symbol…») and no forced expiry;
 *   - refuse what attackers try first: a common word with digits tacked on, one repeated character, a keyboard run, a counting run,
 *     and anything built from the person's own e-mail or name;
 *   - the strength shown is guidance only; the server enforces the rules, not the meter.
 */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export type PasswordProblem = 'characters' | 'short' | 'long' | 'common' | 'repeated' | 'sequence' | 'personal';
export type PasswordContext = {email?: string; name?: string};

/** What a password may be made of: the printable characters of the English keyboard (U+0020 to U+007E). */
export const PASSWORD_ALPHABET = /^[\u0020-\u007E]*$/;
/** True when every character is English-keyboard text. The server gates that only look at length use this alone. */
export const passwordUsesAllowedCharacters = (value: string): boolean => PASSWORD_ALPHABET.test(value);
export const PASSWORD_ALPHABET_TEXT = {
  ar: 'استخدم الحروف الإنجليزية والأرقام والرموز فقط، بدون عربي أو لغات أخرى',
  en: 'Use English letters, numbers and symbols only, with no Arabic or other languages'
};
export type PasswordCheck = {ok: boolean; problems: PasswordProblem[]; score: 0 | 1 | 2 | 3 | 4};

/** Letters-only cores of passwords people pick first, in Arabic and English spellings (matched after digits and symbols are removed). */
const COMMON_WORDS = new Set([
  'password', 'passw0rd', 'passcode', 'qwerty', 'qwertyuiop', 'qwertyuiopasdfghjkl', 'asdfghjkl', 'zxcvbnm', 'azerty', 'abcdefgh', 'abcdefghijkl',
  'letmein', 'welcome', 'iloveyou', 'admin', 'administrator', 'administrateur', 'root', 'master', 'login', 'secret', 'monkey', 'dragon',
  'football', 'baseball', 'sunshine', 'princess', 'superman', 'batman', 'trustno', 'trustnoone', 'changeme', 'default', 'guest', 'user', 'test', 'tester',
  'khotwa', 'khutwa', 'khotwah', 'school', 'schools', 'madrasa', 'madrasah', 'teacher', 'student', 'students', 'deputy', 'manager', 'principal', 'parent',
  'saudi', 'saudiarabia', 'ksa', 'riyadh', 'jeddah', 'dammam', 'khobar', 'makkah', 'madinah', 'haramain', 'noor', 'fushati', 'cafeteria',
  'ramadan', 'allah', 'muhammad', 'mohammed', 'ahmed', 'ahmad', 'abdullah', 'bismillah', 'alhamdulillah', 'inshallah', 'mashallah',
  'كلمةالمرور', 'كلمةالسر', 'باسوورد', 'باسورد', 'مرحبا', 'خطوة', 'مدرسة', 'السعودية', 'الرياض', 'جدة', 'الدمام', 'الخبر', 'مكة', 'المدينة', 'محمد', 'احمد', 'عبدالله', 'الله', 'بسمالله', 'الحمدلله', 'ياالله', 'اللهاكبر'
]);
const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', 'qwertyuiopasdfghjklzxcvbnm', '1234567890qwertyuiop', 'ضصثقفغعهخحجد', 'شسيبلاتنمكط', 'ئءؤرلاىةوزظ', 'ضصثقفغعهخحجدشسيبلاتنمكطئءؤرلاىةوزظ'];
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

const chars = (value: string) => Array.from(value);
const lower = (value: string) => value.toLocaleLowerCase('en-US');
/** Arabic-Indic digits to 0-9 so «١٢٣٤٥٦٧٨٩٠١٢» is judged like «123456789012». */
const westernDigits = (value: string) => value.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
const lettersOnly = (value: string) => lower(value).replace(/[^\p{L}]/gu, '');
const digitsOnly = (value: string) => westernDigits(value).replace(/[^0-9]/g, '');

function oneRepeatedCharacter(value: string): boolean {
  const list = chars(value);
  return list.length > 0 && new Set(list).size <= 2 && list.length >= 8;
}
/** A run that only walks along a keyboard row or counts up or down («qwertyuiopas», «123456789012», «abcdefghijkl»). */
function walksARun(value: string): boolean {
  const flat = lower(westernDigits(value)).replace(/[\s\-_.]/g, '');
  const list = chars(flat);
  if (list.length < 8) return false;
  const rows = [...KEYBOARD_ROWS, 'abcdefghijklmnopqrstuvwxyz', 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'];
  for (const row of rows) {
    const forward = row, backward = chars(row).reverse().join('');
    if ((forward + forward).includes(flat) || (backward + backward).includes(flat)) return true;
  }
  const codes = list.map((c) => c.codePointAt(0)!);
  let steps = 0;
  for (let i = 1; i < codes.length; i++) if (Math.abs(codes[i] - codes[i - 1]) === 1) steps++;
  return steps >= codes.length - 2;
}
function builtFromCommonWord(value: string): boolean {
  const core = lettersOnly(value);
  if (COMMON_WORDS.has(core)) return true;
  // «passwordpassword», «adminadmin»: the same common word repeated.
  for (const word of COMMON_WORDS) {
    if (word.length >= 4 && core.length >= word.length && core.length % word.length === 0 && word.repeat(core.length / word.length) === core) return true;
  }
  // Nothing but digits (a date, a phone number, a counting run) is no password at all.
  return core === '' && digitsOnly(value).length > 0 && chars(value).every((c) => /[\d٠-٩\s\-_.]/u.test(c));
}
function usesPersonalDetail(value: string, context: PasswordContext): boolean {
  const flat = lettersOnly(value) + digitsOnly(value);
  const parts: string[] = [];
  const local = lower((context.email || '').split('@')[0] || '').replace(/[^\p{L}\p{N}]/gu, '');
  if (chars(local).length >= 4) parts.push(local);
  for (const word of (context.name || '').split(/\s+/)) {
    const clean = lower(word).replace(/[^\p{L}]/gu, '');
    if (chars(clean).length >= 4) parts.push(clean);
  }
  // Strip every occurrence of the person's details, longest first. A password that is little more than those details (a year, a few
  // characters) is refused; a long phrase that merely mentions the person's name is not.
  let rest = flat, touched = false;
  for (const part of parts.sort((a, b) => b.length - a.length)) {
    if (rest.includes(part)) { touched = true; rest = rest.split(part).join(''); }
  }
  return touched && chars(rest).length <= 6;
}
/** 0 refused or very short, 1 weak, 2 fair, 3 good, 4 strong. Length first; a handful of distinct characters caps it. */
function scoreOf(value: string): PasswordCheck['score'] {
  const list = chars(value), n = list.length, distinct = new Set(list).size;
  if (n < PASSWORD_MIN) return 0;
  let score: PasswordCheck['score'] = n >= 20 ? 4 : n >= 16 ? 3 : n >= 14 ? 2 : 1;
  if (distinct < 6 && score > 1) score = 1;
  else if (distinct < 9 && score > 2) score = 2;
  return score;
}
export function checkPassword(value: string, context: PasswordContext = {}): PasswordCheck {
  const problems: PasswordProblem[] = [];
  const length = chars(value).length;
  if (!passwordUsesAllowedCharacters(value)) problems.push('characters');
  if (length < PASSWORD_MIN) problems.push('short');
  if (length > PASSWORD_MAX) problems.push('long');
  if (length >= 1 && length <= PASSWORD_MAX) {
    if (oneRepeatedCharacter(value)) problems.push('repeated');
    if (walksARun(value)) problems.push('sequence');
    if (builtFromCommonWord(value)) problems.push('common');
    if (usesPersonalDetail(value, context)) problems.push('personal');
  }
  const score = problems.length ? 0 : scoreOf(value);
  return {ok: problems.length === 0, problems, score};
}
export const PASSWORD_PROBLEM_TEXT: Record<PasswordProblem, {ar: string; en: string}> = {
  characters: PASSWORD_ALPHABET_TEXT,
  short: {ar: `اجعلها ${PASSWORD_MIN} حرفًا على الأقل`, en: `Use at least ${PASSWORD_MIN} characters`},
  long: {ar: `لا تزيد على ${PASSWORD_MAX} حرفًا`, en: `No more than ${PASSWORD_MAX} characters`},
  common: {ar: 'كلمة شائعة يسهل تخمينها؛ جرّب عبارة من عدة كلمات', en: 'A common word that is easy to guess; try a phrase of several words'},
  repeated: {ar: 'تكرار حرف أو حرفين فقط', en: 'Only one or two characters repeated'},
  sequence: {ar: 'تسلسل متتابع أو صف مفاتيح', en: 'A counting or keyboard run'},
  personal: {ar: 'مبنية على بريدك أو اسمك', en: 'Built from your e-mail or name'}
};
export const PASSWORD_STRENGTH_TEXT: Record<PasswordCheck['score'], {ar: string; en: string}> = {
  0: {ar: 'غير مقبولة', en: 'Not accepted'},
  1: {ar: 'ضعيفة', en: 'Weak'},
  2: {ar: 'مقبولة', en: 'Fair'},
  3: {ar: 'جيدة', en: 'Good'},
  4: {ar: 'قوية', en: 'Strong'}
};
/** One Arabic sentence for the first problem found, for the server's error reply. */
export function firstPasswordProblem(check: PasswordCheck, language: 'ar' | 'en' = 'ar'): string {
  return check.problems.length ? PASSWORD_PROBLEM_TEXT[check.problems[0]][language] : '';
}
