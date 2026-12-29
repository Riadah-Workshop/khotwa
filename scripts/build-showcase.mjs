#!/usr/bin/env node
// Builds lib/showcase-pages.generated.ts: the public presentations and simulation pages (lib/showcase.ts serves them): /presentation, /simulation and its
// five simulations, and the school-transport solution /bus-solution (one simulation of the whole trip) with its deck /bus-solution/presentation.
//
//   node scripts/build-showcase.mjs            write the file
//   node scripts/build-showcase.mjs --check    exit 1 when the file on disk is not what the sources produce
//
// Sources live in showcase/ (docs/SHOWCASE.md): the simulations (showcase/sim), the slides of the presentation (showcase/presentation) and the
// small shell around them (showcase/site). Every page is one HTML document in each language with one inline <style> and one inline <script>;
// the Content-Security-Policy of each page names the hash of exactly those two, so the pages run nothing else.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'lib', 'showcase-pages.generated.ts');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);

export const LAB_ARTIFACT = 'https://claude.ai/artifact/U4FE9YWd6p5hjW1W5DRfRo';
export const SIM_FILES = ['core.js', 'm-fushati.js', 'm-fadmin.js', 'm-agent.js', 'm-bus.js', 'm-track.js', 'm-busall-words.js', 'm-busall.js', 'm-guide.js'];

/** The simulation pages: address, module, the title keys of its heading. */
export const SIM_PAGES = [
  {path: '/simulation', key: 'guide', files: ['m-guide.js'], title: 'ttl_guide', head: ['gd_h', 'gd_sub']},
  {path: '/simulation/fushati', key: 'fushati', files: ['m-fushati.js'], title: 'ttl_fushati', head: ['sim_h', 'sim_sub']},
  {path: '/simulation/fushati-admin', key: 'fadmin', files: ['m-fadmin.js'], title: 'ttl_fadmin', head: ['fa_h', 'fa_sub']},
  {path: '/simulation/agent', key: 'agent', files: ['m-agent.js'], title: 'ttl_agent', head: ['ag_h', 'ag_sub']},
  {path: '/simulation/bus', key: 'bus', files: ['m-bus.js'], title: 'ttl_bus', head: ['bs_h', 'bs_sub']},
  {path: '/simulation/tracking', key: 'track', files: ['m-track.js'], title: 'ttl_track', head: ['tk_h', 'tk_sub']},
  // The whole school transport on one trip (the words of the two simulations above are reused): its own small navigation, with its deck.
  {path: '/bus-solution', key: 'busall', files: ['m-bus.js', 'm-track.js', 'm-busall-words.js', 'm-busall.js'], css: ['busall.css'], nav: 'solution', title: 'ttl_sol_sim', head: ['ba_h', 'ba_sub']},
];

/** The decks: address, folder of the slides (one folder for each language), the simulation its bar links to. */
export const DECK_PAGES = [
  {path: '/presentation', dir: ['showcase', 'presentation'], title: 'ttl_pres', sim: '/simulation'},
  {path: '/bus-solution/presentation', dir: ['showcase', 'presentation', 'bus'], title: 'ttl_sol_pres', sim: '/bus-solution'},
];
const NAV_SOLUTION = {'/bus-solution': 'nav_sol_sim', '/bus-solution/presentation': 'nav_sol_pres'};
const NAV_KEYS = {'/simulation': 'nav_guide', '/simulation/fushati': 'nav_fushati', '/simulation/fushati-admin': 'nav_fadmin', '/simulation/agent': 'nav_agent', '/simulation/bus': 'nav_bus', '/simulation/tracking': 'nav_track'};

/** Words of the shell around the simulations and the viewer: [English, Arabic]. */
export const SITE_I = {
  site_pres: ['Presentation', 'تقديمي'], site_sim: ['Simulation', 'المحاكاة'], nav_label: ['The simulations', 'المحاكاة المتاحة'],
  nav_guide: ['How it works', 'كيف تعمل المحاكاة'], nav_fushati: ['Fushati: parent and employee', 'فسحتي: ولي الأمر والموظف'], nav_fadmin: ['Fushati: manager and employee', 'فسحتي: المدير والموظف'],
  nav_agent: ['Student Affairs agent', 'وكيل شؤون الطلاب'], nav_bus: ['School bus', 'الحافلة المدرسية'], nav_track: ['Bus tracking and safe driving', 'تتبع الحافلات والقيادة الآمنة'],
  ttl_guide: ['How the simulation works | Khotwa', 'كيف تعمل المحاكاة | خطوة'], ttl_fushati: ['Fushati simulation: parent and employee | Khotwa', 'محاكاة فسحتي: ولي الأمر والموظف | خطوة'],
  ttl_fadmin: ['Fushati simulation: manager and employee | Khotwa', 'محاكاة فسحتي: المدير والموظف | خطوة'], ttl_agent: ['Student Affairs agent simulation | Khotwa', 'محاكاة وكيل شؤون الطلاب | خطوة'],
  ttl_bus: ['School bus simulation | Khotwa', 'محاكاة الحافلة المدرسية | خطوة'], ttl_track: ['Bus tracking and safe driving simulation | Khotwa', 'محاكاة تتبع الحافلات والقيادة الآمنة | خطوة'], ttl_pres: ['Khotwa and Fushati: presentation', 'خطوة وفسحتي: تقديمي'],
  need_js: ['The simulations run in your browser and need JavaScript. Turn it on and reload the page.', 'تعمل المحاكاة داخل المتصفح وتحتاج تفعيل JavaScript. فعّله ثم أعد تحميل الصفحة.'],
  foot_note: ['Simulations use made-up data and are not connected to the live system.', 'المحاكاة ببيانات وهمية وغير مرتبطة بالنظام الفعلي.'],
  foot_privacy: ['Privacy policy', 'سياسة الخصوصية'], foot_terms: ['Terms of use', 'شروط الاستخدام'], foot_signin: ['Sign in', 'تسجيل الدخول'],
  pv_jump: ['Go to a slide', 'الانتقال إلى شريحة'], pv_prev: ['Previous', 'السابق'], pv_next: ['Next', 'التالي'], pv_notes: ['Presenter notes', 'ملاحظات المقدّم'], pv_full: ['Full screen', 'ملء الشاشة'],
  pv_other: ['العربية', 'English'],
  nav_sol_sim: ['Interactive simulation', 'المحاكاة التفاعلية'], nav_sol_pres: ['Presentation of the solution', 'العرض التقديمي للحل'],
  ttl_sol_sim: ['School transport solution: interactive simulation | Khotwa', 'حل النقل المدرسي: محاكاة تفاعلية | خطوة'], ttl_sol_pres: ['School transport solution: presentation | Khotwa', 'حل النقل المدرسي: عرض تقديمي | خطوة'],
};

const sha = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/** The policy of one page: only its own inline style and script (by hash); style attributes are allowed, nothing is loaded from anywhere. */
export function policyFor(html) {
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if ((html.match(/<style/g) || []).length !== styles.length || (html.match(/<script/g) || []).length !== scripts.length) throw new Error('a page holds a <style> or <script> that is not the plain inline one');
  if (!styles.length || !scripts.length) throw new Error('a page has no inline style or script');
  return [
    "default-src 'none'", `style-src ${styles.map(sha).join(' ')}`, "style-src-attr 'unsafe-inline'", `script-src ${scripts.map(sha).join(' ')}`,
    'img-src data:', "connect-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join('; ');
}

/** Loads the simulation sources the way a browser would and returns the dictionary they define. */
function simDictionary() {
  const sandbox = {location: {search: ''}, document: {querySelector: () => null, querySelectorAll: () => [], documentElement: {}}};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of SIM_FILES) vm.runInContext(read('showcase', 'sim', file), sandbox, {filename: file});
  return {...sandbox.Sim.I, ...SITE_I};
}

function checkInline(name, source) {
  if (/<\/script|<!--/i.test(source)) throw new Error(`${name}: the inline script holds "</script" or "<!--"`);
  return source;
}

function footer(text, suffix) {
  return `<footer class="site-foot wrap"><span data-i="foot_note">${esc(text('foot_note'))}</span> · <a href="/privacy${suffix}" data-href="/privacy" data-i="foot_privacy">${esc(text('foot_privacy'))}</a> · <a href="/terms${suffix}" data-href="/terms" data-i="foot_terms">${esc(text('foot_terms'))}</a> · <a href="/login${suffix}" data-href="/login" data-i="foot_signin">${esc(text('foot_signin'))}</a></footer>`;
}

function simPage(def, lang, dict) {
  const en = lang === 'en';
  const suffix = en ? '?lang=en' : '';
  const text = (key) => {
    if (!dict[key]) throw new Error(`missing text: ${key}`);
    return dict[key][en ? 0 : 1];
  };
  const css = [read('showcase', 'sim', 'core.css'), read('showcase', 'site', 'site.css'), ...(def.css || []).map((f) => read('showcase', 'sim', f))].join('\n');
  const solution = def.nav === 'solution';
  const home = solution ? {pres: '/bus-solution/presentation', sim: '/bus-solution'} : {pres: '/presentation', sim: '/simulation'};
  const boot = `Sim.D(${JSON.stringify(SITE_I)});\nSim.keepUrl = true;\nSim.links = true;\nSim.start(document.documentElement.lang === "en" ? "en" : "ar");\n`;
  const js = checkInline(def.path, ['core.js', ...def.files].map((f) => read('showcase', 'sim', f)).join('\n') + '\n' + boot);
  const nav = Object.entries(solution ? NAV_SOLUTION : NAV_KEYS).map(([p, key]) => `<a href="${p}${suffix}" data-href="${p}"${p === def.path ? ' aria-current="page"' : ''} data-i="${key}">${esc(text(key))}</a>`).join('');
  const header = `<header class="site-head"><div class="wrap"><a class="brandname" href="/">خطوة • Khotwa</a><nav aria-label="${esc(text('site_sim'))}"><a href="${home.pres}${suffix}" data-href="${home.pres}" data-i="site_pres">${esc(text('site_pres'))}</a><a href="${home.sim}${suffix}" data-href="${home.sim}" aria-current="page" data-i="site_sim">${esc(text('site_sim'))}</a><div class="lang" role="group" aria-label="Language"><button type="button" data-lang="en" aria-pressed="${en}">English</button><button type="button" data-lang="ar" aria-pressed="${!en}">العربية</button></div></nav></div></header>`;
  const banner = `<div class="banner"><div class="wrap"><b data-i="sample_tag">${esc(text('sample_tag'))}</b><span data-i="sample_banner">${esc(text('sample_banner'))}</span></div></div>`;
  return `<!doctype html><html lang="${lang}" dir="${en ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex"/><title>${esc(text(def.title))}</title><meta name="description" content="${esc(text(def.head[1]))}"/><style>${css}</style></head><body data-title="${def.title}">${header}${banner}<main class="wrap site-main"><nav class="subnav" aria-label="${esc(text('nav_label'))}">${nav}</nav><section data-mod="${def.key}" id="sim"></section><noscript><p class="needjs">${esc(text('need_js'))}</p></noscript></main>${footer(text, suffix)}<script>${js}</script></body></html>`;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** One slide as the website shows it: the narration badge is dropped and the link to the Claude lab becomes the simulation page. */
function cleanSlide(html, id, suffix, sim) {
  const out = html
    .replace(/<img [^>]*data-video[^>]*>/g, '')
    .split(LAB_ARTIFACT).join(`${sim}${suffix}`);
  if (/<script|<iframe|<link|<style|<img|<video|<audio|<object|<embed/i.test(out)) throw new Error(`slide ${id}: holds an element the pages do not allow`);
  // Text such as «khotwa-ksa.com/simulation/bus» is only shown; an address that is loaded or linked (src, href, url()) must not leave the site.
  if (/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(out) || /url\(\s*["']?(?:https?:)?\/\//i.test(out)) throw new Error(`slide ${id}: loads or links to another site`);
  return out;
}

function slideTitle(html, id) {
  const m = /<h[12][^>]*>([\s\S]*?)<\/h[12]>/.exec(html);
  return m ? decode(m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : id;
}

function presentationPage(def, lang, dict) {
  const en = lang === 'en';
  const suffix = en ? '?lang=en' : '';
  const text = (key) => dict[key][en ? 0 : 1];
  const dir = [...def.dir, lang];
  const deck = JSON.parse(read(...dir, 'deck.json'));
  const order = deck.order;
  if (new Set(order).size !== order.length) throw new Error(`${lang}: a slide is listed twice`);
  const files = fs.readdirSync(path.join(ROOT, ...dir)).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5)).sort();
  if (files.join() !== [...order].sort().join()) throw new Error(`${lang}: deck.json and the slide files do not match`);
  const raw = Object.fromEntries(order.map((id) => [id, read(...dir, `${id}.html`)]));
  const sections = Object.values(deck.sections).map((s) => ({start: order.indexOf(s.start), label: s.description})).filter((s) => s.start >= 0).sort((a, b) => a.start - b.start);
  let options = '';
  order.forEach((id, i) => {
    const section = sections.filter((s) => s.start === i)[0];
    if (section) options += `${i ? '</optgroup>' : ''}<optgroup label="${esc(section.label)}">`;
    options += `<option value="${esc(id)}">${i + 1}. ${esc(slideTitle(raw[id], id))}</option>`;
  });
  options += '</optgroup>';
  const slides = order.map((id, i) => `<div class="pvsl" data-id="${esc(id)}" style="counter-reset:page ${i}">${cleanSlide(raw[id], id, suffix, def.sim)}</div>`).join('\n');
  const deckCss = read(...dir, 'deck.css').split('Arial,sans-serif').join('system-ui,Tahoma,Arial,sans-serif');
  const icons = JSON.stringify(JSON.parse(read('showcase', 'presentation', 'icons.json')));
  const js = checkInline('presentation', read('showcase', 'presentation', 'viewer.js').replace('__ICONS__', () => icons));
  const css = `${deckCss}\n${read('showcase', 'presentation', 'viewer.css')}`;
  const [prevArrow, nextArrow] = en ? ['‹', '›'] : ['›', '‹'];
  const other = en ? def.path : `${def.path}?lang=en`;
  const bar = `<header class="pvbar"><a class="pvbrand" href="/">خطوة • Khotwa</a><a href="${def.sim}${suffix}">${esc(text('site_sim'))}</a><span class="pvgrow"></span><select id="pv-jump" aria-label="${esc(text('pv_jump'))}">${options}</select><button type="button" id="pv-prev" aria-label="${esc(text('pv_prev'))}">${prevArrow}</button><span id="pv-count" aria-live="polite"></span><button type="button" id="pv-next" aria-label="${esc(text('pv_next'))}">${nextArrow}</button><button type="button" id="pv-notesb" aria-pressed="false" title="N">${esc(text('pv_notes'))}</button><button type="button" id="pv-full" title="F">${esc(text('pv_full'))}</button><a id="pv-lang" href="${other}" data-base="${other}" hreflang="${en ? 'ar' : 'en'}" lang="${en ? 'ar' : 'en'}">${esc(text('pv_other'))}</a></header>`;
  return `<!doctype html><html lang="${lang}" dir="${en ? 'ltr' : 'rtl'}"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="robots" content="noindex"/><title>${esc(text(def.title))}</title><style>${css}</style></head><body>${bar}<div id="pv-view"><div id="pv-box"><div id="pv-stage">\n${slides}\n</div></div></div><div id="pv-notes" hidden role="region" aria-label="${esc(text('pv_notes'))}"><p></p></div><script>${js}</script></body></html>`;
}

/** Every page, in both languages: {path: {ar: {html, csp}, en: {html, csp}}}. */
export function buildPages() {
  const dict = simDictionary();
  const pages = {};
  const variant = (html) => ({html, csp: policyFor(html)});
  for (const def of DECK_PAGES) pages[def.path] = {ar: variant(presentationPage(def, 'ar', dict)), en: variant(presentationPage(def, 'en', dict))};
  for (const def of SIM_PAGES) pages[def.path] = {ar: variant(simPage(def, 'ar', dict)), en: variant(simPage(def, 'en', dict))};
  return pages;
}

/** The text of lib/showcase-pages.generated.ts. */
export function buildShowcase() {
  const pages = buildPages();
  const body = Object.entries(pages).map(([p, v]) => ` ${JSON.stringify(p)}: {\n  "ar": ${JSON.stringify(v.ar)},\n  "en": ${JSON.stringify(v.en)},\n },`).join('\n');
  return `// GENERATED by scripts/build-showcase.mjs from showcase/. Do not edit by hand: run \`node scripts/build-showcase.mjs\` after changing a source.
// scripts/test-showcase.mjs fails when this file is not what the sources produce. See docs/SHOWCASE.md.
export type ShowcaseVariant = {readonly html: string; readonly csp: string};
export const SHOWCASE_PAGES: Readonly<Record<string, Readonly<Record<'ar' | 'en', ShowcaseVariant>>>> = {\n${body}\n};\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const next = buildShowcase();
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== next) {
      console.error('lib/showcase-pages.generated.ts is out of date: run `node scripts/build-showcase.mjs`.');
      process.exit(1);
    }
    console.log('showcase pages: up to date');
  } else {
    fs.writeFileSync(OUT, next);
    console.log(`wrote ${path.relative(ROOT, OUT)} (${Math.round(next.length / 1024)} KB)`);
  }
}
