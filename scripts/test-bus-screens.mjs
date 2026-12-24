// Run: node --experimental-strip-types scripts/test-bus-screens.mjs  (needs the `typescript`, `react` and `react-dom` dev dependencies)
// The new school-transport screens are drawn on the server with real React and the real small pieces (app/ui/kx.tsx, the map), in Arabic and in English, with the shapes the
// API sends: the fleet lists, the company tab of the owner and of the operations manager, the papers tab (its first state), the routes tab with an automatic route, the driver's
// «المسار» tab, and the office page with the papers warning. Icons and style sheets are stubs; nothing is fetched (effects do not run on the server).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require = createRequire(import.meta.url);
const cache = new Map();
const icon = () => null;
const stubs = {
  'lucide-react': new Proxy({}, {get: () => icon}),
  'react': React, 'react/jsx-runtime': require('react/jsx-runtime'),
  'react-dom': {createPortal: () => null},
  qrcode: {toDataURL: async () => ''},
};
function load(file) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const module = {exports: {}};
  cache.set(absolute, module);
  const js = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true}}).outputText;
  const local = (specifier) => {
    if (specifier in stubs) return stubs[specifier];
    if (specifier.endsWith('.css')) return {};
    if (specifier.startsWith('.')) {
      const base = path.resolve(path.dirname(absolute), specifier);
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return load(candidate);
      }
      throw new Error(`Cannot resolve ${specifier} from ${file}`);
    }
    throw new Error(`Unexpected import ${specifier} in ${file}`);
  };
  new Function('exports', 'require', 'module', js)(module.exports, local, module);
  return module.exports;
}
const render = (file, props) => renderToStaticMarkup(React.createElement(load(file).default, props));

const act = async () => ({ok: true, status: 200, json: {}, error: '', problem: '', network: false});
const bus = {id: 'b1', name: 'الحافلة 1', plate: 'ABC 123', capacity: 22, active: true, make: 'toyota', type: 'coaster', crew: [], devices: [], routes: []};
const auto = {id: 'r1', name: 'ذهاب الورود', direction: 'to_school', plannedStart: '06:30', active: true, planMode: 'auto', stops: [], riders: [{id: 'x1', studentId: 's1', name: 'سارة', grade: 'الخامس', classroom: '2', stopId: 'a', home: null}], trip: null};
const manual = {id: 'r2', name: 'عودة', direction: 'from_school', plannedStart: '', active: true, planMode: 'manual', stops: [{id: 'st', name: 'الدوار', plannedTime: '', lat: null, lng: null, riders: 0}], riders: [], trip: null};
const staff = [{accountId: 'o', name: 'صاحب النقل', kind: 'owner', active: true, loginId: ''}, {accountId: 'p', name: 'مدير العمليات', kind: 'operator', active: true, loginId: ''}, {accountId: 'd', name: 'سائق', kind: 'driver', active: true, loginId: '******1234'}];
const home = (over = {}) => ({
  me: {name: 'مدير', kind: 'operator', kindLabel: 'مدير العمليات', runsTrips: false, owns: false}, school: 'مدرسة', day: '2026-12-24', now: '2026-12-24T05:00:00Z',
  buses: [{...bus, routes: [auto, manual]}], staff, alerts: [], absences: {today: '2026-12-24', next: '2026-12-27', list: []},
  company: {monthlyFeeSar: 150, school: {lat: 24.7, lng: 46.7}}, papers: {expired: 1, soon: 2, missing: 3}, ...over,
});
const props = (language, over = {}) => ({home: home(over), language, act, busy: false, showPrint: () => {}});

for (const language of ['ar', 'en']) {
  const ar = language === 'ar';
  // The three lists and the plate: a coaster has its own seats, a bus from before the lists keeps its number.
  const fleet = load('app/bus/fleet-fields.tsx');
  const withType = renderToStaticMarkup(React.createElement(fleet.default, {fleet: {make: 'toyota', type: 'coaster', seats: '22', plate: 'ABC 123'}, onChange: () => {}, language}));
  assert.ok(withType.includes(ar ? 'تويوتا' : 'Toyota') && withType.includes(ar ? 'كوستر' : 'Coaster'), 'the make and the type are in the lists');
  assert.ok(['18', '22', '26', '30'].every((n) => withType.includes(`>${n}<`)) && !withType.includes('>40<'), 'only the coaster\'s own seats');
  const legacy = renderToStaticMarkup(React.createElement(fleet.default, {fleet: {make: '', type: '', seats: '31', plate: ''}, onChange: () => {}, language}));
  assert.ok(legacy.includes('value="31"') && /inputmode="numeric"/i.test(legacy), 'an old bus keeps a typed seat number');
  assert.equal(fleet.fleetReady({make: 'toyota', type: 'coaster', seats: '22', plate: 'ABC 123'}), true);
  assert.equal(fleet.fleetReady({make: 'toyota', type: 'coaster', seats: '40', plate: 'ABC 123'}), false, 'seats outside the type\'s list');
  assert.equal(fleet.fleetReady({make: 'toyota', type: '', seats: '22', plate: 'ABC 123'}), false, 'make without a type');
  assert.equal(fleet.fleetReady({make: '', type: '', seats: '31', plate: ''}), true, 'an old bus');
  assert.deepEqual(fleet.fleetBody({make: 'toyota', type: 'coaster', seats: '22', plate: 'ABC 123'}), {make: 'toyota', type: 'coaster', capacity: 22, plate: 'ABC 123'});

  // The buses tab: the bus card shows «Toyota Coaster».
  const buses = render('app/bus/operator-buses.tsx', props(language));
  assert.ok(buses.includes(ar ? 'تويوتا' : 'Toyota'), 'the buses tab shows the make');

  // The company tab: the owner edits the fee and sees the operations manager; the operations manager only reads the fee.
  const owner = render('app/bus/operator-company.tsx', props(language, {me: {...home().me, kind: 'owner', owns: true}}));
  assert.ok(owner.includes('value="150"'), 'the owner has the fee to change');
  assert.ok(owner.includes(ar ? 'مدير العمليات' : 'The operations manager'), 'the owner sees the operations manager');
  const operator = render('app/bus/operator-company.tsx', props(language));
  assert.ok(!operator.includes('value="150"') && operator.includes('150'), 'the operations manager reads the fee only');
  assert.ok(!operator.includes(ar ? 'مدير العمليات</h2>' : 'The operations manager</h2>'), 'and does not make operations managers');

  // The papers tab draws its first state (the list is fetched after it is on the screen).
  assert.ok(render('app/bus/operator-papers.tsx', {language, changed: () => {}}).length > 0);

  // The routes tab: an automatic route has no stops to add; a hand-made one still does.
  const routes = render('app/bus/operator-routes.tsx', props(language));
  assert.ok(routes.includes(ar ? 'مسار تلقائي' : 'Automatic route'), 'the automatic route is marked');
  assert.ok(routes.includes(ar ? 'نوع المسار' : 'Route kind'), 'the new route asks for its kind');
  assert.ok(!routes.includes(ar ? 'محطة جديدة' : 'New stop') || routes.split(ar ? 'محطة جديدة' : 'New stop').length === 2, 'the new-stop form is only on the hand-made route');

  // The driver's page has the «المسار» tab.
  const crew = render('app/bus/crew-home.tsx', {home: home({me: {name: 'سائق', kind: 'driver', kindLabel: 'سائق', runsTrips: true}, company: null, papers: null}), language, reload: () => {}});
  assert.ok(crew.includes(ar ? 'المسار' : 'Route') && crew.includes(ar ? 'الرحلات' : 'Trips'), 'the driver has the trips and the route tabs');

  // The office page: the papers warning on «Today», and the papers and company tabs.
  const office = render('app/bus/operator.tsx', {home: home(), language, reload: () => {}});
  assert.ok(office.includes(ar ? 'مستندات تحتاج متابعة' : 'Papers to follow up'), 'the papers warning');
  assert.ok(office.includes(ar ? 'الشركة' : 'Company') && office.includes(ar ? 'المستندات' : 'Papers'), 'the new tabs');
  assert.ok(!/<p[^>]*>(?:(?!<\/p>)[\s\S])*<div/.test(office), 'no block element inside a paragraph (the browser would warn and the markup would be re-arranged)');
  const calm = render('app/bus/operator.tsx', {home: home({papers: {expired: 0, soon: 0, missing: 0}}), language, reload: () => {}});
  assert.ok(!calm.includes(ar ? 'مستندات تحتاج متابعة' : 'Papers to follow up'), 'no warning when all papers are in order');
}
// The route of the day draws its first state in both languages.
for (const language of ['ar', 'en']) assert.ok(render('app/bus/route-plan.tsx', {routeId: 'r1', language, withLinks: true}).includes(language === 'ar' ? 'اليوم' : 'Today'));
console.log('bus screens: drawn in Arabic and English (fleet lists, buses, company of the owner and of the operations manager, papers, routes, driver route tab, office page)');
