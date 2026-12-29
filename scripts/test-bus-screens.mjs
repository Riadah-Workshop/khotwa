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
  const unit = {exports: {}};
  cache.set(absolute, unit);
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
  new Function('exports', 'require', 'module', js)(unit.exports, local, unit);
  return unit.exports;
}
const render = (file, props) => renderToStaticMarkup(React.createElement(load(file).default, props));

const act = async () => ({ok: true, status: 200, json: {}, error: '', problem: '', network: false});
const bus = {id: 'b1', name: 'الحافلة 1', plate: 'ABC 123', capacity: 22, active: true, make: 'toyota', type: 'coaster', readBy: 'phone', crew: [], devices: [], routes: []};
const auto = {id: 'r1', name: 'ذهاب الورود', direction: 'to_school', plannedStart: '06:30', active: true, planMode: 'auto', stops: [], riders: [{id: 'x1', studentId: 's1', name: 'سارة', grade: 'الخامس', classroom: '2', stopId: 'a', home: null}], trip: null};
const manual = {id: 'r2', name: 'عودة', direction: 'from_school', plannedStart: '', active: true, planMode: 'manual', stops: [{id: 'st', name: 'الدوار', plannedTime: '', lat: null, lng: null, riders: 0}], riders: [], trip: null};
const staff = [{accountId: 'o', name: 'صاحب النقل', kind: 'owner', active: true, loginId: ''}, {accountId: 'p', name: 'مدير العمليات', kind: 'operator', active: true, loginId: ''}, {accountId: 'd', name: 'سائق', kind: 'driver', active: true, loginId: '******1234'}, {accountId: 'e', name: 'مرافق', kind: 'escort', active: true, loginId: '******5678'}, {accountId: 'k', name: 'سائق الشركة', kind: 'driver', active: true, loginId: '', linked: true}];
const home = (over = {}) => ({
  me: {name: 'مدير', kind: 'operator', kindLabel: 'مدير العمليات', runsTrips: false, owns: false}, school: 'مدرسة', day: '2026-12-24', now: '2026-12-24T05:00:00Z',
  buses: [{...bus, routes: [auto, manual]}], staff, alerts: [], absences: {today: '2026-12-24', next: '2026-12-27', list: []},
  company: {monthlyFeeSar: 150, school: {lat: 24.7, lng: 46.7}}, papers: {expired: 1, soon: 2, missing: 3}, ...over,
});
const none = {kind: '', id: '', section: ''};
const doc = (kind, ar, en, status, over = {}) => ({id: status === 'missing' ? '' : `doc-${kind}`, kind, label: {ar, en}, expiresOn: status === 'missing' ? '' : '2026-12-01', status, daysLeft: status === 'expired' ? -23 : status === 'missing' ? null : 200, fileName: status === 'missing' ? '' : 'paper.pdf', fileSize: 2048, uploadedAt: '', uploadedByName: '', rescanRequestedAt: '', rescanRequestedByName: '', ...over});
const papersOut = {today: '2026-12-24', totals: {expired: 1, soon: 0, missing: 1}, subjects: [
  {subjectKind: 'bus', subjectId: 'b1', name: 'الحافلة 1', sub: 'ABC 123', active: true, docs: [doc('bus_license', 'استمارة السيارة (رخصة السير)', 'Vehicle registration (bus licence)', 'expired'), doc('inspection', 'الفحص الدوري', 'Periodic inspection', 'missing')]},
  {subjectKind: 'driver', subjectId: 'd', name: 'سائق', sub: '', active: true, docs: [doc('driver_license', 'رخصة قيادة السائق', 'Driver licence', 'valid'), doc('iqama', 'هوية / إقامة السائق', 'Driver ID / residence', 'valid')]},
]};
const props = (language, over = {}, editing = none, papers = null) => ({home: home(over), language, act, busy: false, showPrint: () => {}, editing, setEditing: () => {}, open: () => {}, changed: () => {}, papers});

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

  // The buses tab: one short line for each bus («Toyota Coaster», the plate, the seats, the crew) with its three-dot menu, and nothing else of the bus outside its own page.
  const buses = render('app/bus/operator-buses.tsx', props(language));
  assert.ok(buses.includes(ar ? 'تويوتا' : 'Toyota'), 'the buses tab shows the make');
  assert.ok(buses.includes('ABC 123') && buses.includes(ar ? 'بلا طاقم' : 'no crew'), 'the line says what the bus is and who crews it');
  assert.ok(buses.includes(`aria-label="${ar ? 'إجراءات' : 'Actions'}: ${bus.name}"`) && buses.includes('aria-haspopup'), 'the line has its three-dot menu');
  for (const inside of ar ? ['حفظ الطاقم', 'عرض الملصق للطباعة', 'إضافة جهاز', 'اسم الجهاز'] : ['Save the crew', 'Show the sticker to print', 'Add a device', 'Device name']) assert.ok(!buses.includes(inside), `${inside} is inside the bus's page, not on the list`);
  assert.ok(buses.includes(ar ? 'حافلة جديدة' : 'A new bus'), 'a new bus is made on top of the list');
  // A bus whose paper ended or was never uploaded is flagged on its line; a driver whose papers are in order is not.
  const flagged = render('app/bus/operator-buses.tsx', props(language, {}, none, papersOut));
  assert.ok(flagged.includes(`${ar ? 'المستندات' : 'Papers'}: ${ar ? 'منتهٍ' : 'Expired'}`), 'the bus line says its papers need attention');
  assert.ok(!render('app/bus/operator-team.tsx', props(language, {}, none, papersOut)).includes(`${ar ? 'المستندات' : 'Papers'}:`), 'the driver whose papers are valid has no badge');
  // The page of one bus: its details, its papers, the crew, the sticker behind it and the fixed readers are all inside it.
  const inBus = render('app/bus/operator-buses.tsx', props(language, {}, {kind: 'bus', id: 'b1', section: ''}));
  for (const part of ar ? ['بيانات الحافلة', 'استمارة السيارة والفحص الدوري', 'الطاقم', 'ملصق مؤخرة الحافلة', 'قراءة الطلاب', 'جوال السائق', 'أجهزة قراءة ثابتة'] : ['Bus details', 'registration and periodic inspection', 'Crew', 'The sticker behind the bus', 'How the children are read', 'The driver&#x27;s phone', 'Fixed readers']) assert.ok(inBus.includes(part), `the bus's page has «${part}»`);
  assert.ok(!inBus.includes(ar ? 'حافلة جديدة' : 'A new bus'), 'the page replaces the list');
  // How the children are read: one of two, chosen inside the bus. On the driver's phone there is no reader to add; on fixed readers the readers and the form to add one are there.
  assert.ok(/aria-pressed="true"[^>]*>(جوال السائق|The driver&#x27;s phone)</.test(inBus) && !inBus.includes(ar ? 'اسم الجهاز' : 'Device name'), 'a bus on the phone has the phone chosen and no reader form');
  assert.ok(render('app/bus/operator-buses.tsx', props(language)).includes(`${ar ? 'القراءة' : 'Reads with'}: ${ar ? 'جوال السائق' : 'The driver&#x27;s phone'}`), 'the bus line says how it reads');
  const withReaders = {...bus, readBy: 'readers', devices: [{id: 'v1', name: 'قارئ الباب', mode: 'entry', lastSeenAt: '', revoked: false}], routes: []};
  const inReaders = render('app/bus/operator-buses.tsx', props(language, {buses: [withReaders]}, {kind: 'bus', id: 'b1', section: 'readers'}));
  assert.ok(/aria-pressed="true"[^>]*>(أجهزة قراءة ثابتة|Fixed readers)</.test(inReaders), 'a bus on fixed readers has them chosen');
  for (const part of ar ? ['اسم الجهاز', 'قارئ الباب', 'إضافة جهاز'] : ['Device name', 'قارئ الباب', 'Add a device']) assert.ok(inReaders.includes(part), `the readers are listed with «${part}»`);
  assert.ok(!inReaders.includes(ar ? 'اضغط «حفظ» لتعتمد الأجهزة الثابتة' : 'Press «Save» to switch'), 'nothing waits for a save when the readers are already chosen');
  assert.ok(inBus.includes(ar ? 'سائق (سائق)' : 'سائق (driver)') && inBus.includes(ar ? 'مرافق (مرافق)' : 'مرافق (escort)'), 'the crew can be picked from the team');
  assert.ok(!inBus.includes('صاحب النقل (') && inBus.includes('سائق الشركة ('), 'the owner is not a crew member, a company\'s driver working here is');

  // The team tab: a short line for each driver (name, role, the last digits of his number, his buses) with its menu; a company's person is only marked.
  const team = render('app/bus/operator-team.tsx', props(language));
  assert.ok(team.includes('******1234') && team.includes(`aria-label="${ar ? 'إجراءات' : 'Actions'}: سائق"`), 'the driver has his line and his menu');
  assert.ok(!team.includes(`aria-label="${ar ? 'إجراءات' : 'Actions'}: سائق الشركة"`), 'the company\'s person has no menu here');
  for (const inside of ar ? ['كلمة سر جديدة', 'تفعيل', 'إيقاف'] : ['New password']) assert.ok(!team.includes(`>${inside}<`) && !team.includes(`">${inside}</span>`), `«${inside}» is not a button of the line`);
  const inDriver = render('app/bus/operator-team.tsx', props(language, {}, {kind: 'driver', id: 'd', section: ''}));
  for (const part of ar ? ['بيانات الحساب', 'الدخول وكلمة السر', 'رقم جديد', 'مستندات السائق', 'الحافلات التي يعمل عليها', 'الحافلة 1'] : ['Account details', 'Sign-in and password', 'A new number', 'Driver papers', 'The buses he crews', 'الحافلة 1']) assert.ok(inDriver.includes(part), `the driver's page has «${part}»`);
  const inEscort = render('app/bus/operator-team.tsx', props(language, {}, {kind: 'driver', id: 'e', section: ''}));
  assert.ok(!inEscort.includes(ar ? 'مستندات السائق' : 'Driver papers') && inEscort.includes(ar ? 'الحافلات التي يعمل عليها' : 'The buses he crews'), 'an escort has no papers, but has his buses');
  const linked = render('app/bus/operator-team.tsx', props(language, {}, {kind: 'driver', id: 'k', section: ''}));
  assert.ok(!linked.includes(ar ? 'بيانات الحساب' : 'Account details'), 'a company\'s person has no page here');

  // Moving to another school (a school of a transport company with another school this person reaches): a part of the bus's page and of the driver's page, nowhere else, and only with a choice.
  const moveTitle = ar ? 'نقل إلى مدرسة أخرى' : 'Move to another school';
  const choices = [{schoolId: 's2', schoolName: 'مدرسة الورود'}];
  assert.ok(!inBus.includes(moveTitle) && !inDriver.includes(moveTitle), 'a school with no other school of its company has no move part');
  const crewed = {buses: [{...bus, crew: [{accountId: 'd', name: 'سائق', kind: 'driver'}], routes: [auto, manual]}]};
  const busMove = render('app/bus/operator-buses.tsx', props(language, {moveTo: choices, ...crewed}, {kind: 'bus', id: 'b1', section: 'move'}));
  assert.ok(busMove.includes(moveTitle) && busMove.includes('id="bus-sec-move"') && busMove.includes('مدرسة الورود'), 'the bus page offers the schools of the company');
  assert.ok(busMove.includes(ar ? 'انقل سائقيها معها' : 'Move its drivers with it'), 'a bus with a driver can take him along');
  assert.ok(!render('app/bus/operator-buses.tsx', props(language, {moveTo: choices}, {kind: 'bus', id: 'b1', section: ''})).includes(ar ? 'انقل سائقيها معها' : 'Move its drivers with it'), 'a bus with no driver has nothing to take along');
  assert.ok(!render('app/bus/operator-buses.tsx', props(language, {moveTo: choices, me: {...home().me, denied: ['fleet']}}, {kind: 'bus', id: 'b1', section: ''})).includes(moveTitle), 'switched off by the owner: no move part');
  assert.ok(!render('app/bus/operator-buses.tsx', props(language, {moveTo: choices}, none)).includes('id="bus-sec-move"'), 'the list itself has no move part');
  const driverMove = render('app/bus/operator-team.tsx', props(language, {moveTo: choices}, {kind: 'driver', id: 'd', section: 'move'}));
  assert.ok(driverMove.includes(moveTitle) && driverMove.includes('id="staff-sec-move"') && driverMove.includes('مدرسة الورود'), 'the driver page offers the schools of the company');
  assert.ok(!render('app/bus/operator-team.tsx', props(language, {moveTo: choices}, {kind: 'driver', id: 'e', section: ''})).includes(moveTitle), 'an escort is not moved');
  assert.ok(!render('app/bus/operator-team.tsx', props(language, {moveTo: choices, me: {...home().me, denied: ['team']}}, {kind: 'driver', id: 'd', section: ''})).includes(moveTitle), 'team switched off: no move part');

  // The company tab: the owner edits the fee and sees the operations manager; the operations manager only reads the fee.
  const owner = render('app/bus/operator-company.tsx', props(language, {me: {...home().me, kind: 'owner', owns: true}}));
  assert.ok(owner.includes('value="150"'), 'the owner has the fee to change');
  assert.ok(owner.includes(ar ? 'مدير العمليات' : 'The operations manager'), 'the owner sees the operations manager');
  const operator = render('app/bus/operator-company.tsx', props(language));
  assert.ok(!operator.includes('value="150"') && operator.includes('150'), 'the operations manager reads the fee only');
  assert.ok(!operator.includes(ar ? 'مدير العمليات</h2>' : 'The operations manager</h2>'), 'and does not make operations managers');

  // The papers tab draws its first state (the list is fetched after it is on the screen).
  assert.ok(render('app/bus/operator-papers.tsx', {language, open: () => {}, papers: null, error: ''}).length > 0);
  const overview = render('app/bus/operator-papers.tsx', {language, open: () => {}, papers: papersOut, error: ''});
  assert.ok(overview.includes('الحافلة 1') && overview.includes(ar ? 'استمارة السيارة (رخصة السير): منتهٍ' : 'Vehicle registration (bus licence): Expired') && overview.includes(ar ? 'الفحص الدوري: غير مرفوع' : 'Periodic inspection: Not uploaded'), 'the papers tab has one line for the bus with the state of each paper');
  assert.ok(overview.includes(`aria-label="${ar ? 'إجراءات' : 'Actions'}: الحافلة 1"`) && !overview.includes('type="file"'), 'with a menu, and no upload form outside the page of the bus');

  // One paper inside a bus's page: a paper that is there is one line with its menu; one never uploaded opens its form at once (the day, the file).
  const lines = load('app/bus/subject-papers.tsx');
  const paperLine = (subject, document) => renderToStaticMarkup(React.createElement(lines.PaperLine, {subject, doc: document, language, busy: false, send: async () => true, remove: () => {}, expiry: async () => true, rescan: async () => true}));
  const present = paperLine(papersOut.subjects[0], papersOut.subjects[0].docs[0]);
  const absent = paperLine(papersOut.subjects[0], papersOut.subjects[0].docs[1]);
  assert.ok(present.includes('paper.pdf') && present.includes('2026-12-01') && !present.includes('type="file"'), 'a paper that is there is one line, its form closed');
  assert.ok(present.includes(`aria-label="${ar ? 'إجراءات' : 'Actions'}: ${ar ? 'استمارة السيارة (رخصة السير)' : 'Vehicle registration (bus licence)'}"`), 'with its menu');
  assert.ok(absent.includes('type="file"') && absent.includes('type="date"'), 'a paper never uploaded opens its form');
  assert.equal(lines.worstOf(papersOut.subjects[0].docs), 'expired');
  assert.equal(lines.worstOf(papersOut.subjects[1].docs), 'valid');
  assert.equal(lines.worstOf([doc('x', 'a', 'a', 'soon'), doc('y', 'b', 'b', 'missing')]), 'missing', 'a missing paper is worse than one ending soon');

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
