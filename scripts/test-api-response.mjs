// The JSON answers of the API routes (lib/api-response.ts, group B5 of docs/DUPLICATES-AUDIT.md). 34 routes each wrote their own
// `json`; the three header sets stay exactly as they were. This runs the old functions (written out below) against the new ones,
// and checks every route still answers with the header set it had.
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {assertions} from './support/checks.mjs';
import {errorResponder, jsonNoSniff, jsonNoStore, jsonPrivate, problemResponder} from '../lib/api-response.ts';

let checks = 0;
const {eq, deep, ok} = assertions(() => { checks += 1; });

// The functions as the routes had them (types removed).
const oldPrivate = (value, status = 200) => Response.json(value, {status, headers: {'Cache-Control': 'private, no-store'}});
const oldNoStore = (value, status = 200) => Response.json(value, {status, headers: {'Cache-Control': 'no-store'}});
const oldNoStoreNoStatus = (value) => Response.json(value, {headers: {'Cache-Control': 'no-store'}}); // app/api/app/version
const oldNoSniff = (value, status = 200) => Response.json(value, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});
const oldFailMessage = (json) => (message, status) => json({error: message}, status);
const oldFailExtra = (json) => (error, status, extra = {}) => json({error, ...extra}, status);

const bodies = [null, {}, {ok: true}, [1, 2, 3], 'text', 0, true, {error: 'x', rows: [{a: 1}]}, {nested: {deep: [1, {two: 2}]}, ar: 'مرحبا'}];
const statuses = [undefined, 200, 201, 204 - 3, 400, 401, 403, 404, 409, 422, 429, 500, 503];

async function same(a, b, label) {
  eq(a.status, b.status, `${label}: status`);
  deep([...a.headers.entries()].sort(), [...b.headers.entries()].sort(), `${label}: headers`);
  eq(await a.text(), await b.text(), `${label}: body`);
}

for (const [name, fresh, old] of [['private', jsonPrivate, oldPrivate], ['no-store', jsonNoStore, oldNoStore], ['no-sniff', jsonNoSniff, oldNoSniff]]) {
  for (const body of bodies) for (const status of statuses) await same(fresh(body, status), old(body, status), `${name} ${JSON.stringify(body)} ${status}`);
}
// The version route called json(value) with no status: the same answer.
for (const body of bodies) await same(jsonNoStore(body), oldNoStoreNoStatus(body), `version ${JSON.stringify(body)}`);

// Exactly the header sets the routes had.
deep([...jsonPrivate({}).headers.entries()].filter(([key]) => key !== 'content-type'), [['cache-control', 'private, no-store']]);
deep([...jsonNoStore({}).headers.entries()].filter(([key]) => key !== 'content-type'), [['cache-control', 'no-store']]);
deep([...jsonNoSniff({}).headers.entries()].filter(([key]) => key !== 'content-type').sort(), [['cache-control', 'no-store'], ['x-content-type-options', 'nosniff']]);

// fail(): the three forms the routes had all give the same answer as the shared one.
const fail = errorResponder(jsonNoSniff);
for (const status of [400, 401, 403, 404, 409, 500]) {
  await same(fail('no', status), oldFailMessage(oldNoSniff)('no', status), `fail message ${status}`);
  await same(fail('no', status), oldFailExtra(oldNoSniff)('no', status), `fail extra ${status}`);
  await same(fail('no', status, {code: 'x', count: 2}), oldFailExtra(oldNoSniff)('no', status, {code: 'x', count: 2}), `fail with extra ${status}`);
  await same(errorResponder(jsonPrivate)('no', status, {a: 1}), oldFailExtra(oldPrivate)('no', status, {a: 1}), `private fail ${status}`);
}

// refuse(): the four copies (leave, parent leave, absence officer, attendance report) wrote {error: table[problem], problem}.
const oldRefuse = (json, table) => (problem, status = 400) => json({error: table[problem], problem}, status);
const tables = [{range: 'تاريخ غير صحيح', span: 'الفترة أطول من المسموح'}, {locked: 'انتهى الوقت', status: 'اختر غائب أو حاضر'}, {} ];
for (const table of tables) for (const json of [jsonPrivate, jsonNoStore]) for (const problem of [...Object.keys(table), 'unknown']) for (const status of [undefined, 400, 403, 404, 409]) {
  await same(problemResponder(json, table)(problem, status), oldRefuse(json, table)(problem, status), `refuse ${problem} ${status}`);
}

// --- every route uses the helper it used before -----------------------------------------------------------------------------
const routes = {
  jsonPrivate: ['absence-officer', 'absence-officers', 'account/profile', 'admin', 'admin/diagnostics', 'admin/fushati', 'admin/records', 'admin/restore', 'admin/students', 'app/report', 'attendance-report', 'compatibility', 'desk-close', 'evidence-file', 'leave', 'manager/overview', 'parent/leave', 'parents', 'platform-papers', 'school-work', 'student-care', 'student-care/import', 'student-movements', 'trip-cleanup'],
  jsonNoStore: ['app/version', 'data', 'messages', 'siblings', 'visitors'],
  jsonNoSniff: ['inbox', 'recovery-export', 'reply-templates', 'student-import', 'visit', 'visits'],
};
const withFail = ['admin/fushati', 'admin/restore', 'admin/students', 'inbox', 'student-import', 'visits'];
for (const [helper, list] of Object.entries(routes)) for (const route of list) {
  const file = `app/api/${route}/route.ts`;
  ok(existsSync(file), `${file} exists`);
  const source = readFileSync(file, 'utf8');
  ok(new RegExp(`import \\{${helper} as json[,}]`).test(source), `${file} uses ${helper}`);
  ok(/from '(\.\.\/)+lib\/api-response';/.test(source), `${file} imports lib/api-response`);
  ok(!/^\s*const json\s*=/m.test(source), `${file} defines its own json`);
  eq(/const fail = errorResponder\(json\);/.test(source), withFail.includes(route), `${file}: fail`);
}
eq(Object.values(routes).flat().length, 35, 'the routes that had their own json');
for (const route of ['leave', 'parent/leave', 'absence-officer', 'attendance-report']) {
  ok(/const refuse = problemResponder\(json, [A-Z_]+\);/.test(readFileSync(`app/api/${route}/route.ts`, 'utf8')), `${route}: refuse`);
}

// No route anywhere writes one by hand again.
const walk = (dir) => readdirSync(dir, {withFileTypes: true}).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]));
for (const file of walk('app/api').filter((name) => name.endsWith('/route.ts'))) {
  ok(!/^\s*(export )?const json\s*=\s*\(/m.test(readFileSync(file, 'utf8')), `${file} writes its own json: use lib/api-response.ts`);
}

console.log(`ok: API answers (${checks} checks)`);
