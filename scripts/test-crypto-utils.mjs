// lib/crypto-utils.ts (group B6 of docs/DUPLICATES-AUDIT.md): the shared encoders give the same bytes as the copies they replaced.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {hex, base64Url, fromBase64Url, equalSecret} from '../lib/crypto-utils.ts';

let checks = 0;
const same = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks += 1; };

// The copies, exactly as they were written.
const oldHex = (bytes) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const oldB64Loop = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''); };
const oldB64Spread = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const oldDecoded = (value) => { try { if (!/^[A-Za-z0-9_-]+$/.test(value)) return null; const s = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); } catch { return null; } };
const oldEqual = (a, b) => { if (a.length !== b.length) return false; let difference = 0; for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i); return difference === 0; };

// Deterministic bytes: every length from 0 to 300, all 256 values, and long inputs (the spread copy only ever saw 32 bytes).
let seed = 12345;
const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8;
const inputs = [new Uint8Array(0), Uint8Array.from({length: 256}, (_, i) => i), new Uint8Array(32).fill(255), new Uint8Array(32)];
for (let length = 1; length <= 300; length += 1) inputs.push(Uint8Array.from({length}, () => next() & 255));
inputs.push(Uint8Array.from({length: 20000}, () => next() & 255));
for (const bytes of inputs) {
  same(hex(bytes), oldHex(bytes), `hex of ${bytes.length} bytes`);
  same(base64Url(bytes), oldB64Loop(bytes), `base64Url of ${bytes.length} bytes`);
  if (bytes.length <= 2000) same(base64Url(bytes), oldB64Spread(bytes), `same as the spread copy of fushati/core for ${bytes.length} bytes`);
  same(fromBase64Url(base64Url(bytes)), oldDecoded(oldB64Loop(bytes)), `round trip of ${bytes.length} bytes`);
  if (bytes.length) same(Array.from(fromBase64Url(base64Url(bytes))), Array.from(bytes), `decoding gives the bytes back (${bytes.length})`);
}
// Invalid text decodes to null in both.
for (const bad of ['', ' ', 'a b', 'abc=', 'abc+', 'abc/', '!!!!', 'a', 'ab', 'é', 'AAAA\n', 'AAAAA']) same(fromBase64Url(bad), oldDecoded(bad), `decode ${JSON.stringify(bad)}`);
same(hex(Uint8Array.of(0, 15, 16, 255)), '000f10ff', 'two lower-case characters per byte');
same(base64Url(Uint8Array.of(251, 255, 254)), '-__-', 'URL-safe alphabet, no padding');

// The comparison.
const pairs = [['', ''], ['a', 'a'], ['a', 'b'], ['abc', 'abd'], ['abc', 'ab'], ['ab', 'abc'], ['secret-value', 'secret-value'], ['secret-value', 'secret-valuf'], ['أحمد', 'أحمد'], ['أحمد', 'أحمر'], ['x'.repeat(5000), 'x'.repeat(5000)], ['x'.repeat(5000), 'x'.repeat(4999) + 'y']];
for (const [a, b] of pairs) same(equalSecret(a, b), oldEqual(a, b), `equalSecret ${a.slice(0, 12)} ${b.slice(0, 12)}`);

// No module carries its own copy any more.
const gone = [['lib/account-profile.ts', /const hex=/], ['lib/deputy-invites.ts', /const hex=/], ['lib/password-reset.ts', /const hex=/], ['lib/fushati/invitations.ts', /const hex=/],
  ['lib/account-security.ts', /const b64=|const fromB64=/], ['lib/standalone-auth.ts', /const encoded=|const decoded=/], ['lib/fushati/core.ts', /const b64=/],
  ['app/api/backup/route.ts', /function equalSecret/], ['app/api/recovery-export/route.ts', /function equal\(/]];
for (const [file, pattern] of gone) {
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!pattern.test(source), `${file} has no own copy`);
  assert.ok(/crypto-utils/.test(source), `${file} imports the shared file`);
  checks += 2;
}
console.log(`Crypto utils passed: ${checks} checks (${inputs.length} byte strings up to 20,000 bytes, invalid base64url, ${pairs.length} secret pairs) against the copies they replaced.`);
