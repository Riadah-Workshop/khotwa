// The small counting helpers the test scripts shared by copy (group B16 of docs/DUPLICATES-AUDIT.md).
// Every script keeps its own `let checks = 0` and passes a function that adds one, so a script can still count by hand
// (`checks++` after a plain `assert`) and print the total at the end.
import assert from 'node:assert/strict';

/** `ok(value, message)`, `eq(actual, expected, message)` (strict equal) and `deep(actual, expected, message)` (deep equal): each asserts, then counts. */
export function assertions(count) {
  return {
    ok: (value, message) => { assert.ok(value, message); count(); },
    eq: (actual, expected, message) => { assert.equal(actual, expected, message); count(); },
    deep: (actual, expected, message) => { assert.deepEqual(actual, expected, message); count(); },
  };
}

/** `check(name, fn)` runs a sync or async test body and counts it when it passes; with `{named: true}` a failure message starts with the name. */
export function runner(count, {named = false} = {}) {
  return (name, fn) => Promise.resolve(fn()).then(
    () => { count(); },
    named ? (error) => { error.message = `${name}: ${error.message}`; throw error; } : undefined,
  );
}
