// The password alphabet: English letters, digits, symbols (and the space) and nothing else, in every place a password is chosen.
//
//   - lib/password-policy.ts: what is accepted and refused, and which problem comes first
//   - every server path that sets a password applies the alphabet (static: the route or library names the check)
//   - the screens that ask for a new password say so and set the browser's own check (pattern)
//   - sign-in itself is NOT restricted: an account whose password was set before this rule still opens
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';
import {PASSWORD_ALPHABET, PASSWORD_ALPHABET_TEXT, PASSWORD_PROBLEM_TEXT, checkPassword, firstPasswordProblem, passwordUsesAllowedCharacters} from '../lib/password-policy.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');

// ---- the rule ---------------------------------------------------------------------------------------------------------------
const printable = Array.from({length: 95}, (_, i) => String.fromCharCode(32 + i)).join('');
ok(passwordUsesAllowedCharacters(printable), 'every printable English-keyboard character is allowed (letters, digits, symbols, space)');
ok(passwordUsesAllowedCharacters('') && PASSWORD_ALPHABET.test('Tr0ub4dor&3-horse!'), 'plain English text is allowed');
for (const symbol of '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~') ok(passwordUsesAllowedCharacters('a' + symbol + 'b'), `symbol ${symbol} is allowed`);

const refused = {
  'Arabic letters': 'كلمة مرور طويلة وقوية',
  'Arabic mixed into English': 'strong-pass-كلمة-2026',
  'Urdu letters': 'اسکول کی پاس ورڈ ہے',
  'Persian digits': 'abcdef۱۲۳۴۵۶ghij',
  'Arabic-Indic digits': 'abcdef١٢٣٤٥٦ghij',
  'Hindi letters': 'पासवर्ड बहुत लंबा है',
  'Cyrillic look-alike of «a»': 'pаssword-long-enough',
  'accented letter': 'café-au-lait-long',
  'full-width Latin': 'ａｂｃｄｅｆｇｈｉｊｋｌ',
  'emoji': 'long-password-\u{1F600}',
  'tab': 'long-password\tmore',
  'new line': 'long-password\nmore',
  'no-break space': 'long password-more',
  'zero-width space': 'long-pass​word-more',
  'Arabic tatweel / mark': 'long-password-ـً'
};
for (const [why, value] of Object.entries(refused)) {
  const check = checkPassword(value + 'xxxxxxxx-Zq9');
  ok(!passwordUsesAllowedCharacters(value), `${why}: outside the alphabet`);
  ok(!check.ok && check.problems.includes('characters'), `${why}: refused as «characters» (got ${check.problems})`);
  eq(check.score, 0, `${why}: scores 0`);
}
const mixed = checkPassword('كلمة');
eq(mixed.problems[0], 'characters', 'the alphabet problem is listed first, so it is the one the person is told');
ok(mixed.problems.includes('short'), 'the other problems are still reported');
eq(firstPasswordProblem(checkPassword('كلمة مرور طويلة وقوية جدا')), PASSWORD_ALPHABET_TEXT.ar, 'the server error is the alphabet sentence in Arabic');
eq(firstPasswordProblem(checkPassword('كلمة مرور طويلة وقوية جدا'), 'en'), PASSWORD_ALPHABET_TEXT.en, 'and in English');
ok(PASSWORD_PROBLEM_TEXT.characters === PASSWORD_ALPHABET_TEXT, 'the screens and the server use one sentence');
ok(/الإنجليزية/.test(PASSWORD_ALPHABET_TEXT.ar) && /English/.test(PASSWORD_ALPHABET_TEXT.en), 'the sentence names the English alphabet');

// accepted: the usual kinds, and the length / common-word rules are untouched
for (const good of ['blue river quietly crosses', 'correct horse battery staple', 'T7#kq!9Lm@2zX', 'My-dog-eats-green-apples!', 'aB3$aB3$aB3$xY']) ok(checkPassword(good).ok, `${good} is accepted`);
ok(checkPassword('Password12345').problems.includes('common') && checkPassword('short').problems.includes('short'), 'the other rules still apply');
ok(!checkPassword('a'.repeat(129)).ok && checkPassword('a'.repeat(129)).problems.includes('long'), 'the length limit still applies');

// ---- every place a password is chosen ---------------------------------------------------------------------------------------
const places = [
  ['app/api/account/profile/route.ts', 'checkPassword(body.newPassword', 'change in «حسابي»'],
  ['lib/password-reset.ts', 'checkPassword(password', 'reset by e-mailed link'],
  ['lib/standalone-auth.ts', 'checkPassword(password,{email:account', 'first password of an agent / manager'],
  ['lib/standalone-auth.ts', 'passwordUsesAllowedCharacters(password)', 'first password of a cafeteria administrator (page)'],
  ['lib/deputy-invites.ts', 'passwordUsesAllowedCharacters(password)', 'activateDeputy (last gate before the hash)'],
  ['lib/fushati/invitations.ts', 'passwordUsesAllowedCharacters(password)', 'activateFushatiAdmin (last gate before the hash)'],
  ['app/api/parent/password/route.ts', 'passwordUsesAllowedCharacters(v.newPassword)', 'parent change'],
  ['app/api/fushati/route.ts', 'passwordUsesAllowedCharacters(v.newPassword)', 'cafeteria staff change'],
  ['app/api/admin/route.ts', 'passwordUsesAllowedCharacters(v.newPassword)', 'system administrator change']
];
for (const [file, needle, what] of places) ok(read(file).includes(needle), `${what}: ${file} applies the alphabet`);
// every file that hashes a NEW password for a person-chosen value has to be on the list above
const hashing = ['app/api', 'lib'].flatMap((dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const p = d + '/' + e.name; if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && /hashPassword\(/.test(read(p)) && !/export (?:async )?function hashPassword/.test(read(p))) out.push(p); } };
  walk(dir); return out;
});
const covered = new Set(places.map(([file]) => file).concat(['lib/password-reset.ts', 'app/api/parents/route.ts', 'app/api/absence-officers/route.ts']));
for (const file of hashing) ok(covered.has(file) || /temporaryPassword\(\)/.test(read(file)) || /pending-/.test(read(file)), `${file} hashes a password and is either on the list above or only hashes generated ones`);
ok(/alphabet='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'/.test(read('lib/account-security.ts')), 'generated temporary passwords were already English letters and digits');

// ---- sign-in is not restricted ----------------------------------------------------------------------------------------------
const gateway = read('lib/standalone-auth.ts');
const login = gateway.slice(gateway.indexOf("if(login){\n  const rejection"), gateway.indexOf('// The gateway page'));
ok(login.includes('findPortals(env,adminInfo,who,password)') && !/passwordUsesAllowedCharacters|checkPassword/.test(login), 'the sign-in step does not apply the alphabet: older passwords still open the account');

// ---- the screens ----------------------------------------------------------------------------------------------------------------
const pages = read('lib/auth-pages.ts');
ok(pages.includes('pattern="[ -~]+"') && pages.includes('data-alphabet'), 'the e-mailed pages set the browser pattern and print the rule');
ok(/new-password'\?` minlength="12" maxlength="128" pattern=/.test(pages), 'the pattern is only on new-password boxes, not on sign-in');
ok(read('app/ui/password-field.tsx').includes('lang="en"') && /بحروف إنجليزية وأرقام ورموز فقط/.test(read('app/ui/password-field.tsx')), 'the shared password box says English only');
for (const file of ['app/parent/parent-portal.tsx', 'app/fushati/fushati-dashboard.tsx', 'app/admin/admin-console.tsx']) ok(read(file).includes('pattern="[ -~]+"') && read(file).includes('English letters, numbers and symbols only'), `${file}: the new-password box has the pattern and the reason`);
const patternRe = new RegExp('^(?:[ -~]+)$');
ok(patternRe.test('abc 123 !@#') && !patternRe.test('abc كلمة') && !patternRe.test('abcé'), 'the HTML pattern means the same as the server rule');

console.log(`password alphabet: ${checks} checks passed`);
