// lib/html-escape.ts (group B4 of docs/DUPLICATES-AUDIT.md): one escaping function instead of four copies.
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';
import {escapeHtml} from '../lib/html-escape.ts';
import {safeHtml} from '../lib/deputy-invites.ts';
import {escapeAuthHtml} from '../lib/auth-pages.ts';

let checks = 0;
const {eq: same} = assertions(() => { checks += 1; });

// The four copies, exactly as they were written.
const oldAuth = (v) => v.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c] || ''));
const oldMail = (value) => value.replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char] || char);

const samples = ['', 'plain', 'a & b', '<script>alert("x")</script>', "O'Brien", '"quoted"', '&amp; already', '<>&"\'', 'أحمد <b>محمد</b> & "ولي الأمر"', 'a\nb\tc', '𝒳 < 𝒴', '&&&&', "'''", 'constructor', '__proto__', 'toString'];
for (let code = 0; code < 0x250; code += 1) samples.push(String.fromCodePoint(code), `x${String.fromCodePoint(code)}y`);
for (const sample of samples) {
  same(escapeHtml(sample), oldAuth(sample), `same as escapeAuthHtml/safeHtml/escapeHtml of standalone-auth for ${JSON.stringify(sample)}`);
  same(escapeHtml(sample), oldMail(sample), `same as escapeHtml of presence-mail for ${JSON.stringify(sample)}`);
}
same(escapeHtml('<a href="x">\'&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;', 'the five characters');
assert.equal(safeHtml, escapeHtml, 'deputy-invites exports the shared function under its old name');
assert.equal(escapeAuthHtml, escapeHtml, 'auth-pages exports the shared function under its old name');
checks += 2;

// No module carries its own copy any more.
const copy = /\/\[&<>"'\]\/g/;
for (const file of ['lib/deputy-invites.ts', 'lib/auth-pages.ts', 'lib/standalone-auth.ts', 'lib/fushati/presence-mail.ts']) {
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!copy.test(source), `${file} has no own copy of the escaping`);
  assert.ok(/html-escape/.test(source), `${file} imports the shared file`);
  checks += 2;
}
assert.ok(copy.test(fs.readFileSync('lib/html-escape.ts', 'utf8')), 'the shared file is the one place');
console.log(`HTML escape passed: ${checks} checks over ${samples.length} samples against the four copies it replaced.`);
