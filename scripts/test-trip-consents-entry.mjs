// One entry for the trip and activity consents (C1 of docs/DUPLICATES-AUDIT.md). «موافقات أولياء الأمور» (`activities`) and
// «موافقات الرحلات والأنشطة» (`trip-consents`) opened the same screen; now there is one, named «الرحلات والأنشطة» (it was «موافقات الرحلات والأنشطة» until the names were shortened), and the old
// link, the old favourite and the old search words all still lead to it.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq, deep} = assertions(() => { checks += 1; });
const cache = {};
function load(file) {
  if (cache[file]) return cache[file];
  const exports = {}; cache[file] = exports;
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports', 'require', code)(exports, (name) => load(path.join(path.dirname(file), name.replace(/\.ts$/, '')) + '.ts'));
  return exports;
}
const catalog = load('lib/service-catalog.ts');
const nav = load('lib/navigation.ts');
const NAME = 'الرحلات والأنشطة';

// --- the catalog (service search, favourites) ---------------------------------------------------------------------------------
eq(catalog.SERVICE_CATALOG.filter((item) => item.id === 'trip-consents').length, 0, 'no second entry');
const entries = catalog.SERVICE_CATALOG.filter((item) => item.id === 'activities');
eq(entries.length, 1, 'one entry'); eq(entries[0].label, NAME, 'its name');
eq(new Set(catalog.SERVICE_CATALOG.map((item) => item.id)).size, catalog.SERVICE_CATALOG.length, 'ids are unique');
eq(catalog.serviceById('trip-consents'), undefined); ok(catalog.serviceById('activities'));
// Words that found either of the two old entries still find the one.
for (const query of ['رحلة', 'نشاط', 'موافقات', 'ولي أمر', 'طباعة', 'تقرير إنجاز', 'مشروع', 'trip consent', 'permission print', 'activities', 'achievement report', 'الأنشطة وتقارير الإنجاز', 'موافقات أولياء الأمور', 'موافقات الرحلات والأنشطة']) {
  ok(catalog.searchServices(query, 'ar').some((item) => item.id === 'activities'), `«${query}» finds the consents`);
}
ok(catalog.searchServices('Trip and activity consents', 'en').some((item) => item.id === 'activities'), 'the English name finds it');
eq(catalog.searchServices('موافقات الرحلات والأنشطة', 'ar').filter((item) => item.id === 'activities').length, 1, 'once in the results');

// --- saved favourites and recent pages ---------------------------------------------------------------------------------------
const prefs = (value) => catalog.parsePreferences(JSON.stringify(value));
deep(prefs({favorites: ['trip-consents', 'search'], recent: ['trip-consents'], textSize: 'large'}), {favorites: ['activities', 'search'], recent: ['activities'], textSize: 'large'}, 'an old favourite moves to the merged entry');
deep(prefs({favorites: ['activities', 'trip-consents', 'search'], recent: ['trip-consents', 'activities']}).favorites, ['activities', 'search'], 'no duplicate after the move');
deep(prefs({favorites: ['search', 'case', 'messages', 'trip-consents', 'home']}).favorites, ['search', 'case', 'messages', 'activities'], 'the limit of four still holds');
deep(prefs({favorites: ['nonsense', 5, null, 'search']}).favorites, ['search'], 'unknown ids are still dropped');
deep(catalog.parsePreferences(null).favorites, ['search', 'attendance', 'case', 'messages'], 'the defaults are unchanged');
deep(catalog.recentWithVisit([], 'activities'), ['activities']);

// --- the navigation and the dashboard ----------------------------------------------------------------------------------------
eq(nav.workspaceGroup('activities').id, 'activities'); eq(nav.workspaceGroup('trip-consents').id, 'activities', 'the old page still belongs to the group');
const dashboard = fs.readFileSync('app/dashboard.tsx', 'utf8');
ok(dashboard.includes(`['activities','${NAME}',CalendarDays]`), 'the page is named like the screen');
ok(!/\['trip-consents',/.test(dashboard), 'no second page entry');
ok(!dashboard.includes("tab==='trip-consents'"), 'no second tab');
ok(/hash==='trip-consents'\?'activities'/.test(dashboard), 'the old #trip-consents link opens the merged page');
ok(!dashboard.includes('موافقات أولياء الأمور'), 'the old title is gone from the dashboard');
eq((dashboard.match(/<TripConsents /g) || []).length, 1, 'the screen is opened from one place');
console.log(`ok: one trip-consents entry (${checks} checks)`);
