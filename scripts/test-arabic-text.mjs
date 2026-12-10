// lib/arabic-text.ts (group B2 of docs/DUPLICATES-AUDIT.md): the shared folding gives what the six copies gave.
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';
import {foldArabic, searchKey} from '../lib/arabic-text.ts';

let checks = 0;
const {eq: same} = assertions(() => { checks += 1; });

// The copies, exactly as they were written.
const oldFold = (s) => s.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[ً-ٟ]/g, '');
const oldKey = (s) => s.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[ً-ٟ]/g, '').toLowerCase();

// Every character of the Arabic blocks, alone and inside a name; plus Latin letters in both cases and a few mixed strings.
const samples = ['', ' ', 'Ahmed AL-Harbi', 'أحمد', 'إبراهيم', 'آمنة', 'موسى', 'عيسى', 'مُحَمَّد', 'عَبْدُ اللّٰه', 'فاطمة الزهراء', 'ABC abc ١٢٣ 123', 'سارة Sara'];
for (let code = 0x0600; code <= 0x06ff; code += 1) samples.push(String.fromCodePoint(code), `أ${String.fromCodePoint(code)}ى`);
for (let code = 0x0750; code <= 0x077f; code += 1) samples.push(String.fromCodePoint(code));
for (const sample of samples) {
  same(foldArabic(sample), oldFold(sample), `foldArabic ${JSON.stringify(sample)}`);
  same(searchKey(sample), oldKey(sample), `searchKey ${JSON.stringify(sample)}`);
}
same(foldArabic('Ahmed'), 'Ahmed', 'foldArabic keeps the letter case');
same(searchKey('Ahmed'), 'ahmed', 'searchKey lower-cases');
same(searchKey('أَحْمَد'), searchKey('احمد'), 'two spellings of one name share a key');
same(searchKey('موسى'), searchKey('موسي'), 'ى and ي share a key');

// The screens and libs use the shared file and carry no copy.
const copy = /replace\(\/\[أإآ\]\/g,\s*'ا'\)\.replace\(\/ى\/g,\s*'ي'\)\.replace\(\/\[\\u064b-\\u065f\]\/g,\s*''\)/;
for (const [file, name] of [['app/dashboard.tsx', 'searchKey'], ['app/honor-panel.tsx', 'searchKey'], ['app/attendance-panel.tsx', 'foldArabic'], ['app/improvement-panel.tsx', 'foldArabic'], ['lib/student-file-cards.ts', 'searchKey'], ['lib/repeated-cases.ts', 'searchKey']]) {
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!copy.test(source), `${file} has no own copy of the letter folding`);
  assert.ok(new RegExp(`\\b${name}\\b`).test(source) && /arabic-text/.test(source), `${file} imports ${name} from arabic-text`);
  checks += 2;
}
// The stricter normalisers stay as they are: they fold more and a search that uses one must not change.
for (const [file, marker] of [['lib/student-import.ts', 'export function normText'], ['lib/student-care.ts', 'export function careName'], ['lib/service-catalog.ts', 'export function normalizeServiceSearch']]) {
  assert.ok(fs.readFileSync(file, 'utf8').includes(marker), `${file} keeps its own normaliser`);
  checks += 1;
}
console.log(`Arabic text passed: ${checks} checks over ${samples.length} samples (every character of the Arabic blocks) against the copies they replaced.`);
