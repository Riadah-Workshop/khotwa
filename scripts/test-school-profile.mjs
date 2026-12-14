// The school's city and stage, and the removal of the Khotwa picture.
//
//   - the helpers clean the city, accept only the four known stages, and build «city • stage» in Arabic and English
//   - the settings route saves schoolCity / schoolStage, and leaves them alone when an older screen sends neither
//   - the school header (screen and every printed report) shows the line under the name, from one shared context
//   - the Khotwa picture (/ats-logo.jpg) is not shown anywhere in the app; the school's own mark stays
//   - the Ministry of Education logo, the national emblem and the previous owner's certificate are not used anywhere
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';
import {
  SCHOOL_STAGES, SCHOOL_STAGE_LABEL, SCHOOL_CITY_MAX, cleanCity, normalizeStage, placeLine, schoolLine, schoolProfileFrom, stageLabel
} from '../lib/school-profile.ts';

const read = (file) => fs.readFileSync(file, 'utf8');
let checks = 0;
const {ok, eq} = assertions(() => { checks++; });

// helpers
eq(SCHOOL_STAGES.length, 4, 'four stages');
for (const key of SCHOOL_STAGES) ok(SCHOOL_STAGE_LABEL[key].ar && SCHOOL_STAGE_LABEL[key].en, `${key} has both labels`);
eq(normalizeStage('primary'), 'primary', 'a known stage stays');
eq(normalizeStage('PRIMARY'), '', 'an unknown spelling is dropped');
eq(normalizeStage(undefined), '', 'nothing is no stage');
eq(normalizeStage({}), '', 'a non-string is no stage');
eq(cleanCity('  الخبر \n\t  الشرقية  '), 'الخبر الشرقية', 'blanks and line breaks fold into one space');
eq(cleanCity('م'.repeat(500)).length, SCHOOL_CITY_MAX, 'a long city is capped');
eq(cleanCity(42), '', 'a non-string city is empty');
eq(stageLabel('secondary'), 'المرحلة الثانوية', 'Arabic stage label');
eq(stageLabel('secondary', 'en'), 'Secondary stage', 'English stage label');
eq(stageLabel('nope'), '', 'unknown stage has no label');
eq(placeLine({city: 'الخبر', stage: 'primary'}), 'الخبر • المرحلة الابتدائية', 'city and stage together');
eq(placeLine({city: 'الخبر', stage: ''}), 'الخبر', 'city alone');
eq(placeLine({city: '', stage: 'intermediate'}, 'en'), 'Intermediate stage', 'stage alone, in English');
eq(placeLine({city: '', stage: ''}), '', 'neither set shows nothing');
eq(placeLine(null), '', 'no profile shows nothing');
eq(schoolLine('مدرسة الحرمين', {city: 'الخبر', stage: 'primary'}), 'مدرسة الحرمين • الخبر • المرحلة الابتدائية', 'school • city • stage');
eq(schoolLine('مدرسة الحرمين', {}), 'مدرسة الحرمين', 'school alone when nothing else is known');
assert.deepEqual(schoolProfileFrom({schoolCity: ' جدة ', schoolStage: 'kindergarten'}), {city: 'جدة', stage: 'kindergarten'}); checks++;
assert.deepEqual(schoolProfileFrom({schoolStage: 'bad'}), {city: '', stage: ''}); checks++;
assert.deepEqual(schoolProfileFrom(undefined), {city: '', stage: ''}); checks++;

// the settings route
const route = read('app/api/data/route.ts');
ok(/city:str\.max\(SCHOOL_CITY_MAX\)\.optional\(\)/.test(route), 'the route accepts a city, optional');
ok(/stage:z\.enum\(\['',\.\.\.SCHOOL_STAGES\]\)\.optional\(\)/.test(route), 'the route accepts only known stages, optional');
ok(route.includes('rows.schoolCity=cleanCity(city)') && route.includes('rows.schoolStage=stage'), 'saved under schoolCity / schoolStage');
ok(/if\(city!==undefined\)/.test(route) && /if\(stage!==undefined\)/.test(route), 'a screen that sends neither leaves them untouched');
ok(route.includes("access?.role!=='main_admin'") && route.indexOf("op==='settings'") < route.indexOf('schoolCity'), 'still only the system administrator may save');

// the header
const identity = read('app/school-identity.tsx');
ok(identity.includes('useSchoolProfile()') && identity.includes('placeLine('), 'the header reads the shared profile');
ok(identity.includes('className="school-place"'), 'the line sits under the name');
ok(/city\?:string;stage\?:SchoolProfile\['stage'\]/.test(identity), 'a caller may still pass its own city and stage');
const dashboard = read('app/dashboard.tsx');
ok(dashboard.includes('<SchoolProfileProvider value={schoolProfileFrom(data?.settings)}>'), 'the workspace supplies the profile once');
ok(dashboard.includes('SCHOOL_STAGES.map(') && dashboard.includes('maxLength={SCHOOL_CITY_MAX}'), 'the settings form has the city box and the stage list');
ok(/disabled=\{!mainAdmin\|\|busy\} maxLength=\{SCHOOL_CITY_MAX\}/.test(dashboard), 'only the system administrator edits the city');
ok(/<select disabled=\{!mainAdmin\|\|busy\} value=\{settingsForm\.stage\}/.test(dashboard), 'only the system administrator edits the stage');

// the Khotwa picture, the ministry logo, the national emblem and the old certificate are gone from the app; the school's mark remains
const walk = (dir) => fs.readdirSync(dir, {withFileTypes: true}).flatMap((e) => e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
const appFiles = [...walk('app'), ...walk('lib')].filter((f) => /\.(tsx?|css)$/.test(f));
for (const file of appFiles) {
  const text = read(file);
  ok(!text.includes('ats-logo'), `${file} does not show the Khotwa picture`);
  ok(!/moe-logo|saudi-emblem|khotwa-registration/.test(text), `${file} does not use the ministry logo, the national emblem or the old certificate`);
  ok(!/\.brand-logo|\.report-logo|className="brand-logo"|className="report-logo"/.test(text), `${file} has no picture class left`);
}
ok(/<div className="brand"><div><b><UiText text=\{"خطوة"\}\/>/.test(dashboard), 'the side brand is the name only');
ok(identity.includes('/haramain-logo.png'), "the school's own mark stays");
for (const removed of ['moe-logo.png', 'moe-logo.svg', 'saudi-emblem.svg', 'khotwa-registration.pdf', 'khotwa-registration.png']) ok(!fs.existsSync(`public/${removed}`), `public/${removed} is no longer served`);

// English
const translations = read('lib/ui-translations.ts');
for (const key of ["'المدينة'", "'المرحلة'", "'غير محددة'"]) ok(translations.includes(key), `${key} is translated`);
console.log(`school profile: ${checks} checks passed`);
