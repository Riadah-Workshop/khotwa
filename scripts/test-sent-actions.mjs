// «Open» and «withdraw» in the two sent lists of the inbox (app/inbox/use-sent-actions.ts, group B12 of docs/DUPLICATES-AUDIT.md):
// the hook does what the two copies did, and the composers use it. React and the API are stubbed so the code runs on its own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {assertions} from './support/checks.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
let checks = 0;
const {ok, eq, deep} = assertions(() => { checks += 1; });

const calls = [];
let reply = () => ({});
const stateCells = [];
const react = {useState(initial) { const cell = {value: initial}; stateCells.push(cell); return [cell.value, (next) => { cell.value = next; }]; }};
const api = {requestApi: async (url, options) => { calls.push({url, options}); return reply(url, options); }};
const code = ts.transpileModule(fs.readFileSync('app/inbox/use-sent-actions.ts', 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const exported = {};
new Function('exports', 'require', code)(exported, (name) => (name === 'react' ? react : name.endsWith('client-api') ? api : (() => { throw new Error(`Unexpected import ${name}`); })()));

const t = (ar, en) => `${ar}|${en}`;
function make(openedNow = null) {
  stateCells.length = 0; calls.length = 0;
  const errors = []; let reloads = 0;
  // The hook reads `opened` from the first render's state; start it where the test needs it.
  react.useState = (initial) => { const cell = {value: openedNow ?? initial}; stateCells.push(cell); return [cell.value, (next) => { cell.value = next; }]; };
  const hook = exported.useSentActions({t, setError: (message) => errors.push(message), reload: () => { reloads += 1; return Promise.resolve(); }});
  return {hook, errors, cell: stateCells[0], reloads: () => reloads};
}

// withdraw: posts the op, reloads, clears the error first.
{
  reply = () => ({ok: true});
  const {hook, errors, reloads} = make();
  await hook.withdraw('abc');
  deep(JSON.parse(calls[0].options.body), {op: 'withdraw', data: {id: 'abc'}}); eq(calls[0].url, '/api/inbox'); eq(calls[0].options.method, 'POST');
  deep(calls[0].options.headers, {'Content-Type': 'application/json'});
  deep(errors, ['']); eq(reloads(), 1);
}
// withdraw fails with a message / with an empty message / with something that is not an Error.
for (const [thrown, message] of [[new Error('no way'), 'no way'], [new Error(''), t('تعذر السحب', 'Could not withdraw')], ['plain', t('تعذر السحب', 'Could not withdraw')]]) {
  reply = () => { throw thrown; };
  const {hook, errors, reloads} = make();
  await hook.withdraw('abc');
  deep(errors, ['', message]); eq(reloads(), 0);
}
// toggle: opens a row with its body, closes the open one, and closes on failure.
{
  reply = () => ({item: {body: 'full text'}});
  const {hook, cell} = make();
  await hook.toggle('r1');
  eq(calls[0].url, '/api/inbox?id=r1'); deep(cell.value, {id: 'r1', body: 'full text'});
}
{
  reply = () => ({item: {}});
  const {hook, cell} = make();
  await hook.toggle('r 2/ا');
  eq(calls[0].url, `/api/inbox?id=${encodeURIComponent('r 2/ا')}`); deep(cell.value, {id: 'r 2/ا', body: ''});
}
{
  reply = () => ({item: {body: 'x'}});
  const {hook, cell} = make({id: 'r1', body: 'open'});
  await hook.toggle('r1');
  eq(calls.length, 0, 'a second press closes the open row without asking again'); eq(cell.value, null);
}
{
  reply = () => { throw new Error('offline'); };
  const {hook, cell} = make({id: 'other', body: 'o'});
  await hook.toggle('r1');
  eq(cell.value, null, 'a failed read closes the panel');
}

// The composers use the hook and no longer carry their own copy.
for (const file of ['app/inbox/student-composer.tsx', 'app/inbox/announcement-composer.tsx']) {
  const source = fs.readFileSync(file, 'utf8');
  ok(/useSentActions\(\{t, setError, reload: loadHistory\}\)/.test(source), `${file} uses the hook`);
  ok(!/async function (withdraw|toggle)\(/.test(source), `${file} defines withdraw/toggle itself`);
  ok(!/useState<\{id: string; body: string\} \| null>/.test(source), `${file} keeps its own opened state`);
}
console.log(`ok: inbox sent actions (${checks} checks)`);
