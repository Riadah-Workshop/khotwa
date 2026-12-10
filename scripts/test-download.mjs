// lib/download.ts (group B3 of docs/DUPLICATES-AUDIT.md): one way to save a file from the browser and one CSV cell quoting.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {downloadBlob, downloadText, csvQuote} from '../lib/download.ts';

let checks = 0;
const same = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks += 1; };

// ---- the old cell quoting, exactly as the six copies wrote it ----------------------------------------------------------
const oldCell = (v) => '"' + (/^[=+@\-\t\r]/.test(v) ? "'" : '') + v.replace(/"/g, '""') + '"';
const cells = ['', 'plain', 'a,b', 'say "hi"', '=SUM(A1)', '+1', '-1', '@x', '\tcmd', '\rcmd', '=HYPERLINK("http://x")', 'أحمد', '0501234567', "it's", 'line\nbreak', 'a\r\nb', '"', '""', ' =space first'];
for (const value of cells) same(csvQuote(value), oldCell(value), `csvQuote ${JSON.stringify(value)}`);
same(csvQuote('=1+1'), '"\'=1+1"', 'a formula is neutralised');
same(csvQuote('x"y'), '"x""y"', 'quotes are doubled');

// ---- the download, with a stand-in for the browser ------------------------------------------------------------------------
const log = [];
const anchor = {click() { log.push('click'); }, set href(v) { log.push('href ' + v); }, set download(v) { log.push('download ' + v); }, set rel(v) { log.push('rel ' + v); }};
const timers = [];
const real = {document: globalThis.document, URL: {create: URL.createObjectURL, revoke: URL.revokeObjectURL}, setTimeout: globalThis.setTimeout};
globalThis.document = {createElement: (tag) => { log.push('create ' + tag); return anchor; }, body: {appendChild: (node) => { log.push('append'); assert.equal(node, anchor); }, removeChild: (node) => { log.push('remove'); assert.equal(node, anchor); }}};
URL.createObjectURL = (blob) => { log.push('object-url ' + blob.type + ' ' + blob.size); return 'blob:test'; };
URL.revokeObjectURL = (url) => { log.push('revoke ' + url); };
globalThis.setTimeout = (fn, ms) => { timers.push({fn, ms}); return 0; };
try {
  downloadBlob(new Blob(['abc'], {type: 'text/plain'}), 'a.txt');
  same(log, ['object-url text/plain 3', 'create a', 'href blob:test', 'download a.txt', 'rel noopener', 'append', 'click', 'remove'], 'link, click, tidy up');
  same(timers.map((t) => t.ms), [10000], 'the file is released after ten seconds, not at once');
  timers[0].fn();
  same(log.at(-1), 'revoke blob:test', 'and then it is released');

  log.length = 0; timers.length = 0;
  downloadText('f.json', '{"a":1}');
  same(log[0], 'object-url application/json 7', 'text defaults to JSON');
  log.length = 0;
  downloadText('f.csv', '﻿x', 'text/csv;charset=utf-8');
  same(log[0], 'object-url text/csv;charset=utf-8 4', 'the type is used (the BOM is three bytes)');
  same(log.includes('download f.csv'), true, 'the name is used');
} finally {
  globalThis.document = real.document; URL.createObjectURL = real.URL.create; URL.revokeObjectURL = real.URL.revoke; globalThis.setTimeout = real.setTimeout;
}

// ---- the screens use the shared file and no longer build their own link ----------------------------------------------------
const screens = ['app/attendance-panel.tsx', 'app/honor-panel.tsx', 'app/visitors-panel.tsx', 'app/dashboard.tsx', 'app/absence-student-report.tsx', 'app/repeated-cases-panel.tsx',
  'app/messages-panel.tsx', 'app/student-transfer.tsx', 'app/absence/absence-officer.tsx', 'app/attendance-report-panel.tsx', 'app/manager/school-manager-dashboard.tsx'];
for (const file of screens) {
  const source = fs.readFileSync(file, 'utf8');
  assert.ok(!/URL\.createObjectURL/.test(source), `${file} does not build its own download link`);
  assert.ok(/lib\/download'/.test(source), `${file} imports lib/download`);
  assert.ok(!/const cell=\(v:string\)=>'"'|const safe=\(s:string\)=>'"'|function csvCell\(value:string\)/.test(source), `${file} has no own copy of the CSV cell`);
  checks += 3;
}
assert.ok(/csvQuote/.test(fs.readFileSync('lib/repeated-cases.ts', 'utf8')) && !/const s=String\(v\?\?''\);return '"'/.test(fs.readFileSync('lib/repeated-cases.ts', 'utf8')), 'lib/repeated-cases.ts uses csvQuote');
checks += 1;
console.log(`Download passed: ${checks} checks (CSV cells against the old copies; the link, the click and the ten-second release with a stand-in browser; ${screens.length} screens use it).`);
