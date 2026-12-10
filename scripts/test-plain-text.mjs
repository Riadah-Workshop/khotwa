// Plain text from a form field (lib/plain-text.ts, group B8 of docs/DUPLICATES-AUDIT.md): the one function gives what the two copies
// it replaced gave (cleanText of the notifications, cleanLeaveText of the leave requests), and both names point at it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertions} from './support/checks.mjs';
import {cleanPlainText} from '../lib/plain-text.ts';
import {cleanText} from '../lib/notifications.ts';
import {cleanLeaveText} from '../lib/leave-requests.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks += 1; });

// The two copies exactly as they were (types removed).
function oldClean(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function oldCleanLeave(value, max) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}


eq(cleanText, cleanPlainText, 'notifications use the shared function');
eq(cleanLeaveText, cleanPlainText, 'leave requests use the shared function');

// Every code unit that could be special, alone and between letters; line-break mixes; lengths.
const samples = [];
for (let code = 0; code <= 0x2100; code += 1) {
  const ch = String.fromCharCode(code);
  samples.push(ch, `a${ch}b`, ` ${ch} `, `x\n${ch}\ny`);
}
samples.push('', ' ', '\n', '\r\n', '\r', 'a\r\nb\rc\nd', 'a  \n\n\n\n  b', 'a \t\n b', '\n\n\n', '  trim me  ', 'مرحبا\u200Fبالعالم\u202Eسلام', '\u202A\u202B\u202C\u202D\u202E', '\u2066\u2067\u2068\u2069', 'x\u0000y\u0007z\u000Bw\u000Cv\u001Fu\u007Ft', 'a\u2028b\u2029c\u00ADd\uFEFFe', 'a'.repeat(5000), `${'سطر\n'.repeat(400)}`);
const values = [...samples, null, undefined, 0, 12, true, false, {}, [], ['a'], Symbol.iterator.description, new String('boxed')];
for (const max of [0, 1, 2, 5, 10, 80, 200, 1000, 100000]) {
  for (const value of values) {
    const expected = oldClean(value, max);
    eq(cleanPlainText(value, max), expected, `notifications copy, max ${max}`);
    eq(cleanPlainText(value, max), oldCleanLeave(value, max), `leave copy, max ${max}`);
  }
}
// What it is for, in plain examples.
eq(cleanPlainText('  hello\r\nworld  ', 100), 'hello\nworld');
eq(cleanPlainText('a\n\n\n\nb', 100), 'a\n\nb');
eq(cleanPlainText('a\u202Eb\u200Fc', 100), 'abc');
eq(cleanPlainText(42, 10), '');
eq(cleanPlainText('abcdef', 3), 'abc');

// The libs no longer carry the body.
for (const file of ['lib/notifications.ts', 'lib/leave-requests.ts']) {
  const source = readFileSync(file, 'utf8');
  ok(/from '\.\/plain-text\.ts'/.test(source), `${file} imports lib/plain-text.ts`);
  ok(!/\.replace\(\/\\r\\n\?\/g/.test(source), `${file} still has its own copy`);
}
console.log(`ok: plain text (${checks} checks)`);
