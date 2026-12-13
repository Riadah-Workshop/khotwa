// The Visitors screen: state chips, a portal row, one card per visit; the report is drawn only while printing.
import fs from 'node:fs';
import ts from 'typescript';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq, deep} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const panel = read('app/visitors-panel.tsx');
const css = read('app/visitors.css');
const globals = read('app/globals.css');

// The server's own rules for moving a visit forward (lib/visits.ts).
const out = ts.transpileModule(read('lib/visits.ts'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const visits = {};
new Function('exports', 'require', out)(visits, () => ({}));
const {VISIT_STATUSES, STATUS_LABELS} = visits;

// The screen's own table of colours and next steps, read from its source.
const tones = Object.fromEntries([...panel.match(/const TONES:Record<string,string>=\{([^}]*)\}/)[1].matchAll(/(\w+):'(\w+)'/g)].map((m) => [m[1], m[2]]));
const next = Object.fromEntries([...panel.match(/const NEXT:Record<[^=]*=\{(.*)\};/)[1].matchAll(/(\w+):\{label:'([^']+)',to:'(\w+)'\}/g)].map((m) => [m[1], {label: m[2], to: m[3]}]));
const labels = Object.fromEntries([...panel.match(/const LABELS:Record<string,string>=\{([^}]*)\}/)[1].matchAll(/(\w+):'([^']+)'/g)].map((m) => [m[1], m[2]]));

deep(Object.keys(labels), [...VISIT_STATUSES], 'the screen lists the same states, in the same order, as the server');
for (const status of VISIT_STATUSES) eq(labels[status], STATUS_LABELS[status], `the label of "${status}" is the server's`);
deep(Object.keys(tones), [...VISIT_STATUSES], 'every state has a colour');

// A button on the screen may only ask for a step the server accepts.
const allowed = {waiting: ['inside', 'cancelled'], inside: ['met', 'left'], met: ['left'], left: [], cancelled: []};
const serverNext = out.match(/const NEXT = (\{[^;]*\});/);
ok(serverNext, 'the server table of steps is found');
deep(Function('return ' + serverNext[1])(), allowed, 'the server table is the one this test checks against');
for (const [from, step] of Object.entries(next)) ok(allowed[from].includes(step.to), `the main button of "${from}" asks for "${step.to}", which the server accepts`);
ok(panel.includes("hidden:v.status!=='inside'") && panel.includes("onSelect:()=>change(v,'left')"), 'leaving straight from "inside" is in the visit menu');
ok(panel.includes("hidden:v.status!=='waiting'") && panel.includes("onSelect:()=>change(v,'cancelled')"), 'cancelling a waiting visit is in the visit menu');
ok(/label:ui\('إلغاء الطلب'\)[^\n]*confirm:\{/.test(panel), 'cancelling asks inside the menu first (yes / no)');
for (const op of ['portal-enable', 'portal-rotate', 'portal-disable']) ok(panel.includes(`portalOp('${op}')`), `the portal step ${op} is wired`);
for (const op of ['portal-rotate', 'portal-disable']) ok(new RegExp(`confirm:\\{[^}]*\\}[^}]*portalOp\\('${op}'\\)`).test(panel.replace(/\n/g, ' ')), `${op} asks inside the menu first`);
ok(!/window\.confirm|\bconfirm\(/.test(panel), 'no pop-up question');

// What stays printable: only direct children of the area that are print targets are printed.
ok(panel.includes('className="visitor-area"'), 'everything sits in one area');
ok(/print==='report'&&<section className="panel visitor-report visitor-print-target"/.test(panel), 'the report is drawn only while printing');
ok(/print==='qr'&&<section className="visitor-qr-sheet visitor-print-target"/.test(panel), 'the QR poster is drawn only while printing');
ok(globals.includes('body.visitor-print-mode .visitor-area> :not(.visitor-print-target){display:none!important}'), 'printing hides everything but the print target');
eq((panel.match(/panel no-print visitor-(head|portal|list)/g) || []).length, 3, 'the head, the portal row and the list never print');
ok(panel.includes('data-khotwa-table="visitors-panel-1"') && !/<th className="no-print">/.test(panel), 'the report table has no actions column');
ok(!/@media print/.test(css), 'the new styles are for the screen only');

// Colours: the tones are the kit's; text on a soft tone and white text on a solid tone must read (WCAG AA, 4.5).
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const kit = read('app/ui/kx.css');
for (const tone of ['amber', 'green', 'blue', 'red', 'slate']) {
  const mine = css.match(new RegExp(`data-tone=${tone}\\]\\{--t-bg:(#\\w+);--t-ink:(#\\w+);--t-line:(#\\w+);--t-solid:(#\\w+)\\}`));
  ok(mine, `${tone} is defined`);
  const [bg, ink, line, solid] = mine.slice(1);
  for (const [name, value] of [['bg', bg], ['ink', ink], ['line', line], ['solid', solid]]) ok(kit.includes(`--kx-${tone}-${name}:${value}`), `${tone} ${name} is the design kit's colour`);
  ok(ratio(bg, ink) >= 4.5, `${tone}: text on the soft background reads (${ratio(bg, ink).toFixed(1)})`);
  ok(ratio('#ffffff', ink) >= 4.5, `${tone}: text on the white count bubble reads`);
  ok(ratio(solid, '#ffffff') >= 4.5, `${tone}: white text on the solid colour reads (${ratio(solid, '#ffffff').toFixed(1)})`);
}

console.log(`Visitors screen: ${checks} checks passed.`);
