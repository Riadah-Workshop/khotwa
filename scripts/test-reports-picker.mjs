// The report centre's chooser: seven reports in three groups, each one rendered by the dashboard; short names with English;
// the compatibility-test screen is gone from the agent's screens, search and sections.
import fs from 'node:fs';
import ts from 'typescript';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const {UI_EN} = (() => { const exports = {}; new Function('exports', ts.transpileModule(read('lib/ui-translations.ts'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText)(exports); return exports; })();
const picker = read('app/reports-picker.tsx');
const css = read('app/reports-picker.css');
const dashboard = read('app/dashboard.tsx');

// The groups, read from the source.
const groupsText = /export const REPORT_GROUPS = \[(.*?)\] as const;/s.exec(picker)?.[1] || '';
const groups = [...groupsText.matchAll(/\{id: '(\w+)', label: '([^']+)', reports: \[(.*?)\]\},?/gs)].map((m) => ({id: m[1], label: m[2], reports: [...m[3].matchAll(/\['([\w-]+)', '([^']+)', '([^']+)', (\w+)\]/g)].map((r) => ({key: r[1], title: r[2], note: r[3], icon: r[4]}))}));
const reports = groups.flatMap((g) => g.reports);
eq(groups.length, 3, 'three groups');
eq(reports.length, 7, 'seven reports');
eq(new Set(reports.map((r) => r.key)).size, 7, 'no report is in two groups');
eq(reports.map((r) => r.key).sort().join(), ['absence', 'absence-students', 'attendance', 'cases', 'leave-report', 'messages', 'visitors'].join(), 'the same seven reports the dashboard has always had');

// Every report the chooser offers is drawn by the dashboard, and the chooser is the one the dashboard uses.
ok(/<ReportsPicker value=\{reportSection\} onChange=\{setReportSection\}/.test(dashboard), 'the dashboard uses the chooser');
ok(/onCare=\{allowCare\?\(\)=>setCareReview\(true\):undefined\}/.test(dashboard), 'the health and family report is offered only when allowed');
for (const report of reports) ok(new RegExp(`reportSection===['"]${report.key}['"]|\\(reportSection==='${report.key}'|reportSection==='${report.key}'`).test(dashboard) || dashboard.includes(`'${report.key}'`), `report "${report.key}" is drawn`);
ok(!dashboard.includes('reports-hub'), 'the old card grid is gone from the dashboard');
for (const file of ['app/globals.css', 'app/workspace-icons.css']) ok(!read(file).includes('reports-hub'), `${file} has no styles for the old card grid`);

// Short names, English for each text.
for (const group of groups) { ok(Array.from(group.label).length <= 20, `"${group.label}" is short`); ok(UI_EN[group.label], `"${group.label}" has English`); }
for (const report of reports) {
  ok(Array.from(report.title).length <= 16, `"${report.title}" is at most 16 characters`);
  ok(Array.from(report.note).length <= 44, `"${report.note}" is at most 44 characters`);
  ok(UI_EN[report.title], `"${report.title}" has English`);
  ok(UI_EN[report.note], `"${report.note}" has English`);
}
for (const text of ['مركز التقارير', 'الصحية والأسرية', 'اختر التقرير ثم الفترة، وبعدها اعرضه أو اطبعه.', 'مسح التصفية', 'كامل الأرشيف', 'اليوم', 'هذا الأسبوع', 'هذا الشهر']) ok(UI_EN[text], `"${text}" has English`);

// Chips are real buttons that say which is chosen, and the screen-only styles stay out of the print.
ok(/<button type="button"[^>]*aria-pressed=\{value === key\}/.test(picker), 'a chip says whether it is chosen (aria-pressed)');
ok(/role="group" aria-label=\{ui\(group\.label\)\}/.test(picker), 'each group is labelled');
ok(/className="panel no-print reports-picker"/.test(picker), 'the chooser is not printed');
ok(/@media screen\{/.test(css) && /min-height:44px/.test(css), 'screen-only styles, chips at least 44px tall');
ok(/:focus-visible\{outline:3px/.test(css), 'a visible focus ring');

// Contrast (WCAG AA 4.5) of the chip colours.
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const [fg, bg, name] of [['#0c5a43', '#e5f4ec', 'idle chip'], ['#ffffff', '#13775a', 'chosen chip'], ['#0c5a43', '#ffffff', 'action chip'], ['#394655', '#f4f8f6', 'note']]) ok(ratio(fg, bg) >= 4.5, `${name}: ${fg} on ${bg} is ${ratio(fg, bg).toFixed(2)}:1`);

// The case report's period buttons say which is on, and the old "whole archive" button is now one of the periods.
ok(/\[\['today','اليوم'\],\['week','هذا الأسبوع'\],\['month','هذا الشهر'\],\['all','كامل الأرشيف'\]\]/.test(dashboard), 'today, week, month and the whole archive are the four periods');
ok(/aria-pressed=\{on\}/.test(dashboard), 'the period buttons say which one is on');

// The compatibility-test screen is not an agent screen any more.
ok(!/\['compatibility',/.test(dashboard) && !dashboard.includes("tab==='compatibility'") && !dashboard.includes('CompatibilityPanel'), 'no compatibility screen in the dashboard');
ok(!read('lib/navigation.ts').includes("'compatibility'"), 'not in a section');
ok(!read('lib/service-catalog.ts').includes("'compatibility'"), 'not in the service search');
ok(!fs.existsSync('app/compatibility-panel.tsx') && !fs.existsSync('app/compatibility.css'), 'the panel and its styles are deleted');
ok(fs.existsSync('app/api/compatibility/route.ts'), 'the saved records stay reachable on the server (nothing is deleted from the database)');

console.log(`Reports picker passed: ${checks} checks.`);
