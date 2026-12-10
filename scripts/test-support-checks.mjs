// The shared counting helpers (scripts/support/checks.mjs, group B16 of docs/DUPLICATES-AUDIT.md) behave like the copies they
// replaced: they assert first, count only what passed, and the named runner puts the name in front of a failure.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {assertions, runner} from './support/checks.mjs';

let checks = 0;
const count = () => { checks += 1; };
const throws = (fn, message) => { assert.throws(fn, message); count(); };

// --- assertions ---------------------------------------------------------------------------------------------------------------
let n = 0;
const {ok, eq, deep} = assertions(() => { n += 1; });
ok(1, 'truthy'); ok('x'); eq(2, 2); eq('a', 'a'); deep({a: [1, 2]}, {a: [1, 2]}); deep([], []);
assert.equal(n, 6); count();
// A failing assertion throws the assertion's own error and is not counted.
throws(() => ok(0, 'zero is not ok'), /zero is not ok/);
throws(() => eq(1, '1', 'strict'), /strict/);          // strict equal: 1 and '1' are different, as with node:assert/strict
throws(() => eq(NaN, 1), assert.AssertionError);
throws(() => deep({a: 1}, {a: 2}, 'deep'), /deep/);
assert.equal(n, 6, 'failed assertions are not counted'); count();
eq(NaN, NaN, 'NaN is NaN under strict equal, like the copies'); assert.equal(n, 7); count();

// --- runner -------------------------------------------------------------------------------------------------------------------
let m = 0;
const plain = runner(() => { m += 1; });
const named = runner(() => { m += 1; }, {named: true});
await plain('sync ok', () => {}); await plain('async ok', async () => {}); await named('named ok', () => 1);
assert.equal(m, 3); count();
// A body that throws before it returns anything throws out of `check` itself and is not renamed: that is how the copies behaved.
throws(() => plain('plain fails', () => { throw new Error('boom'); }), /^Error: boom$/);
throws(() => named('sync name', () => { throw new Error('boom'); }), /^Error: boom$/);
// A rejected promise is what carries the name.
await assert.rejects(plain('plain async fails', async () => { throw new Error('late'); }), (error) => error.message === 'late'); count();
await assert.rejects(named('async name', async () => { throw new Error('late'); }), (error) => error.message === 'async name: late'); count();
await assert.rejects(named('rejected', () => Promise.reject(new Error('no'))), (error) => error.message === 'rejected: no'); count();
assert.equal(m, 3, 'failed checks are not counted'); count();
// The result is a promise, so `await Promise.all([...])` and plain awaiting both work, as before.
assert.ok(plain('p', () => {}) instanceof Promise); count();

// --- no script writes these helpers again ---------------------------------------------------------------------------------------
const copies = [
  /const (ok|eq|same) = \([^)]*\) => \{[^}]*assert\.(ok|equal|deepEqual)\([^}]*checks(\+\+| \+= 1)/,
  /const check = \(name, fn\) => Promise\.resolve\(fn\(\)\)\.then\(/,
];
for (const file of readdirSync('scripts').filter((name) => /^test-.*\.mjs$/.test(name))) {
  const source = readFileSync(`scripts/${file}`, 'utf8');
  for (const pattern of copies) assert.equal(pattern.test(source), false, `${file} writes a counting helper by hand: use scripts/support/checks.mjs`);
  count();
}

console.log(`ok: shared test helpers (${checks} checks)`);
