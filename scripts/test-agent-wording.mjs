// The Student Affairs agent's screens: one short name for each, the same in the tabs and in the service search, with English;
// every screen is in exactly one section; the section texts stay short. Keeps the names from growing back.
import fs from 'node:fs';
import ts from 'typescript';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const load = (file) => { const out = {}; new Function('exports', 'require', ts.transpileModule(read(file), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText)(out, (name) => { throw new Error(`unexpected import ${name} in ${file}`); }); return out; };

const {UI_EN} = (() => { const exports = {}; new Function('exports', ts.transpileModule(read('lib/ui-translations.ts'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText)(exports); return exports; })();
const navigationSource = read('lib/navigation.ts');
const catalogSource = read('lib/service-catalog.ts');
const dashboard = read('app/dashboard.tsx');

const nav = [...(/const NAV=\[(.*?)\] as const;/s.exec(dashboard)?.[1] || '').matchAll(/\['([a-z0-9-]+)','([^']+)',\w+\]/g)].map((m) => ({id: m[1], label: m[2]}));
const groups = [...navigationSource.matchAll(/\{id:'(\w+)',label:'([^']+)',description:'([^']+)',defaultPage:'([\w-]+)',pages:\[([^\]]*)\]\}/g)].map((m) => ({id: m[1], label: m[2], description: m[3], defaultPage: m[4], pages: [...m[5].matchAll(/'([\w-]+)'/g)].map((x) => x[1])}));
const catalog = [...catalogSource.matchAll(/\{id:'([\w-]+)',label:'([^']+)'/g)].map((m) => ({id: m[1], label: m[2]}));

ok(nav.length >= 30 && groups.length === 7 && catalog.length >= 30, `the lists are read (${nav.length} screens, ${groups.length} sections, ${catalog.length} services)`);

// Every screen is in one section, and every section page is a screen.
const inGroups = groups.flatMap((g) => g.pages);
eq(new Set(inGroups).size, inGroups.length, 'no screen is in two sections');
for (const screen of nav.filter((n) => !['services'].includes(n.id))) ok(inGroups.includes(screen.id) || screen.id === 'settings', `screen "${screen.id}" is in a section`);
for (const page of inGroups) ok(nav.some((n) => n.id === page), `section page "${page}" is a screen`);
for (const g of groups) ok(g.pages.includes(g.defaultPage), `${g.label}: the opening page is one of its pages`);

// The tab name and the service-search name are the same text.
for (const service of catalog) {
  const screen = nav.find((n) => n.id === service.id);
  ok(screen, `service "${service.id}" is a screen`);
  eq(screen.label, service.label, `"${service.id}": the tab and the service search say the same`);
}

// Short: names up to 20 characters, section texts up to 36, and each has English text.
for (const item of nav) {
  ok(Array.from(item.label).length <= 20, `"${item.label}" is at most 20 characters`);
  ok(UI_EN[item.label], `"${item.label}" has English`);
}
for (const g of groups) {
  ok(Array.from(g.label).length <= 20, `section "${g.label}" is at most 20 characters`);
  ok(Array.from(g.description).length <= 36, `"${g.description}" is at most 36 characters`);
  ok(UI_EN[g.label] && UI_EN[g.description], `section "${g.label}" and its text have English`);
}

// Not touched: the case types kept in the school's records keep their long names (old records still match them).
const caseFields = read('lib/case-fields.ts');
ok(caseFields.includes('التأخر عن دخول الحصة') && caseFields.includes('الوقائع والإسعافات'), 'the saved case types keep their names');
ok(!catalogSource.includes("label:'التأخر عن دخول الحصة'"), 'the class-lateness screen is no longer named like the long case type');

console.log(`Agent wording: ${checks} checks passed.`);
