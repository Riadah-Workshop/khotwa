// The public presentation and simulations (lib/showcase.ts, scripts/build-showcase.mjs, showcase/, docs/SHOWCASE.md):
//
//   - the generated file is exactly what the sources produce (so a change to a source without a rebuild fails)
//   - six addresses open without signing in, before any credential is configured, in Arabic (default) and English (?lang=en); nothing else under
//     /simulation or /presentation is public
//   - every page says its language and direction, loads nothing from another site, and carries a Content-Security-Policy that names the hash of
//     its own inline style and script and nothing more
//   - the simulations: every word has an English and an Arabic text, every key a module uses exists
//   - the presentation: both languages have the same slides in the same order, the narration badges are gone and the lab link is the simulation page
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {assertions} from './support/checks.mjs';
import {SIM_PAGES, SITE_I, buildShowcase, policyFor} from './build-showcase.mjs';
import {SHOWCASE_HEADERS, SHOWCASE_PATHS, showcasePath, showcaseResponse} from '../lib/showcase.ts';
import {SHOWCASE_PAGES} from '../lib/showcase-pages.generated.ts';
import {handleKhotwaAuthentication as gateway} from '../lib/standalone-auth.ts';

let checks = 0;
const {ok, eq, deep} = assertions(() => { checks++; });
const ORIGIN = 'https://khotwa-test.example.com';
const get = (p, method = 'GET') => new Request(ORIGIN + p, {method});
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');
const ARABIC = /[؀-ۿ]/;

// ---- the generated file -------------------------------------------------------------------------------------------------------------
eq(read('lib', 'showcase-pages.generated.ts'), buildShowcase(), 'lib/showcase-pages.generated.ts is what the sources produce (run scripts/build-showcase.mjs)');
deep(Object.keys(SHOWCASE_PAGES).sort(), [...SHOWCASE_PATHS].sort(), 'a generated page for each address, and no other');
deep([...SHOWCASE_PATHS].sort(), ['/presentation', ...SIM_PAGES.map((p) => p.path)].sort(), 'the addresses are the presentation and the simulation pages');

// ---- the addresses ------------------------------------------------------------------------------------------------------------------
eq(showcasePath('/simulation/'), '/simulation', 'one trailing slash is accepted');
for (const wrong of ['/simulation//', '/simulation/unknown', '/simulations', '/presentation/x', '/Presentation', '/simulation/bus.html', '/sim', '/']) eq(showcasePath(wrong), null, `${wrong} is not a showcase page`);

// ---- through the gateway, signed out, with nothing configured -----------------------------------------------------------------------
for (const p of SHOWCASE_PATHS) {
  for (const english of [false, true]) {
    const label = `${p}${english ? '?lang=en' : ''}`;
    const {response, request} = await gateway(get(label), {});
    ok(response && !request, `${label}: the gateway answers it itself, without a session`);
    eq(response.status, 200, `${label}: opens before any credential is configured`);
    eq(response.headers.get('content-language'), english ? 'en' : 'ar', `${label}: Arabic by default, English with ?lang=en`);
    ok(response.headers.get('content-type').startsWith('text/html'), `${label}: HTML`);
    eq(response.headers.get('x-robots-tag'), 'noindex', `${label}: not for search engines`);
    const html = await response.text();
    ok(html.startsWith(`<!doctype html><html lang="${english ? 'en' : 'ar'}" dir="${english ? 'ltr' : 'rtl'}">`), `${label}: says its language and direction`);
    eq(response.headers.get('content-security-policy'), policyFor(html), `${label}: the policy is the one its own style and script need`);
  }
}
for (const p of ['/simulation/unknown', '/simulation/bus/extra', '/presentation/x', '/simulations']) {
  const {response} = await gateway(get(p), {});
  ok(!response || response.status !== 200, `${p}: not a public page`);
}
{
  const head = await showcaseResponse(get('/simulation/bus', 'HEAD'), '/simulation/bus');
  eq(head.status, 200, 'HEAD answers 200');
  eq(await head.text(), '', 'HEAD has no body');
  const post = await showcaseResponse(get('/simulation/bus', 'POST'), '/simulation/bus');
  eq(post.status, 405, 'anything but GET or HEAD is refused');
  eq(post.headers.get('allow'), 'GET, HEAD', 'and says what is allowed');
  ok(!('Content-Security-Policy' in SHOWCASE_HEADERS) && /nosniff/.test(SHOWCASE_HEADERS['X-Content-Type-Options']), 'the fixed headers keep nosniff; the policy comes with each page');
}
const gatewaySource = read('lib', 'standalone-auth.ts');
ok(gatewaySource.indexOf('showcasePath(path)') > 0 && gatewaySource.indexOf('showcasePath(path)') < gatewaySource.indexOf('adminCredentials(env)'), 'the gateway serves the pages before it asks for any credential');

// ---- every page ----------------------------------------------------------------------------------------------------------------------
const sha = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
for (const [p, variants] of Object.entries(SHOWCASE_PAGES)) {
  for (const lang of ['ar', 'en']) {
    const {html, csp} = variants[lang];
    const label = `${p} (${lang})`;
    const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    eq(styles.length, 1, `${label}: one inline style`);
    eq(scripts.length, 1, `${label}: one inline script`);
    eq((html.match(/<script/gi) || []).length, 1, `${label}: no other script element`);
    const markup = html.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, '');
    ok(!/<(?:link|iframe|object|embed|img|video|audio|form|input|base|meta http-equiv)\b/i.test(markup), `${label}: the markup loads and submits nothing`);
    ok(!/\s(?:src|srcset|action|formaction|data|poster|ping)\s*=/i.test(markup), `${label}: no src, srcset or action attribute`);
    ok(!/\son[a-z]+\s*=/i.test(markup), `${label}: no inline event handler`);
    ok(!/(?:href|url\()\s*["']?(?:https?:)?\/\//i.test(html), `${label}: no link or style address on another site`);
    ok(!/https?:\/\/(?!www\.w3\.org\/)/i.test(html), `${label}: no web address in the page at all`);
    ok(csp.includes(`script-src ${sha(scripts[0])};`) || csp.includes(`script-src ${sha(scripts[0])}`), `${label}: the policy names the hash of its script`);
    ok(csp.includes(`style-src ${sha(styles[0])};`), `${label}: and of its style`);
    ok(/default-src 'none'/.test(csp) && /connect-src 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp) && /form-action 'none'/.test(csp) && /base-uri 'none'/.test(csp), `${label}: the policy closes everything else`);
    ok(!/script-src[^;]*'unsafe-(?:inline|eval)'/.test(csp) && !/(?:^|; )style-src [^;]*'unsafe-inline'/.test(csp), `${label}: no unsafe-inline for script or style elements`);
    ok(!/eval\(|new Function\(|document\.write|setTimeout\(\s*["']/.test(scripts[0]), `${label}: the script uses no eval`);
  }
  ok(ARABIC.test(variants.ar.html.replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>/g, '')), `${p}: the Arabic page has Arabic text`);
}

// ---- the simulations -----------------------------------------------------------------------------------------------------------------
const sandbox = {location: {search: ''}, document: {querySelector: () => null, querySelectorAll: () => [], documentElement: {}}};
sandbox.window = sandbox;
vm.createContext(sandbox);
const SIM_FILES = ['core.js', 'm-fushati.js', 'm-fadmin.js', 'm-agent.js', 'm-bus.js', 'm-track.js', 'm-guide.js'];
for (const f of SIM_FILES) vm.runInContext(read('showcase', 'sim', f), sandbox, {filename: f});
const I = sandbox.Sim.I;
const allWords = {...I, ...SITE_I};
ok(Object.keys(I).length > 300, 'the simulations define their words');
for (const [key, value] of Object.entries(allWords)) {
  if (key === 'pv_other') continue; // the name of the other language, written in that language
  if (!(Array.isArray(value) && value.length === 2 && value[0] && value[1])) throw new Error(`${key}: needs an English and an Arabic text`);
  if (!ARABIC.test(value[1]) || ARABIC.test(value[0].replace(/ هـ$/, ''))) throw new Error(`${key}: the Arabic text is Arabic and the English text is English`);
}
checks += 2;
for (const f of SIM_FILES.filter((x) => x !== 'core.js')) {
  const source = read('showcase', 'sim', f);
  const missing = new Set();
  for (const m of source.matchAll(/\bt\("([a-z_0-9]+)"\)/g)) if (!allWords[m[1]]) missing.add(m[1]);
  for (const m of source.matchAll(/Sim\.head\("([a-z_0-9]+)", "([a-z_0-9]+)"\)/g)) for (const key of [m[1], m[2]]) if (!allWords[key]) missing.add(key);
  for (const m of source.matchAll(/Sim\.steps\([^,]+, (\d+), "([a-z]+)"\)/g)) for (let i = 1; i <= Number(m[1]); i++) if (!allWords[m[2] + i]) missing.add(m[2] + i);
  deep([...missing], [], `${f}: every word it asks for exists`);
}
for (const def of SIM_PAGES) {
  ok(allWords[def.title] && allWords[def.head[0]] && allWords[def.head[1]], `${def.path}: title and heading exist in both languages`);
  ok(/data-mod="/.test(SHOWCASE_PAGES[def.path].ar.html) && SHOWCASE_PAGES[def.path].ar.html.includes(`data-mod="${def.key}"`), `${def.path}: mounts the ${def.key} simulation`);
  ok(sandbox.Sim.M[def.key] && typeof sandbox.Sim.M[def.key].view === 'function' && (def.key === 'guide' || typeof sandbox.Sim.M[def.key].demo === 'function'), `${def.key}: a module with a view${def.key === 'guide' ? '' : ' and a full demo'}`);
}
ok(SHOWCASE_PAGES['/simulation/bus'].en.html.includes('href="/simulation/agent?lang=en"') && SHOWCASE_PAGES['/simulation/bus'].ar.html.includes('href="/simulation/agent"'), 'the simulations link to each other in the page\'s language');
ok(SHOWCASE_PAGES['/simulation'].en.html.includes('href="/presentation?lang=en"'), 'the simulations link to the presentation');

// ---- the presentation ----------------------------------------------------------------------------------------------------------------
const decks = {ar: JSON.parse(read('showcase', 'presentation', 'ar', 'deck.json')), en: JSON.parse(read('showcase', 'presentation', 'en', 'deck.json'))};
deep(decks.ar.order, decks.en.order, 'the Arabic and English decks have the same slides in the same order');
ok(decks.ar.order.length >= 51 && decks.ar.order.includes('r-bus') && decks.ar.order.includes('scr-bus') && decks.ar.order.includes('demo-new'), 'the deck holds the school bus and the new-features slides');
ok(decks.ar.order.includes('bus-track') && decks.ar.order.includes('bus-safe') && decks.ar.order.indexOf('bus-track') === decks.ar.order.indexOf('bus-live') + 1, 'the deck holds the tracking and safe-driving slides after the live position');
for (const lang of ['ar', 'en']) {
  const html = SHOWCASE_PAGES['/presentation'][lang].html;
  const ids = [...html.matchAll(/<div class="pvsl" data-id="([^"]+)"/g)].map((m) => m[1]);
  deep(ids, decks[lang].order, `presentation (${lang}): every slide, in the deck's order`);
  eq((html.match(/<section /g) || []).length, ids.length, `presentation (${lang}): one section for each slide`);
  ok(!html.includes('data-video'), `presentation (${lang}): the narration badges are gone`);
  ok(!html.includes('claude.ai/artifact') && html.includes(lang === 'en' ? 'href="/simulation?lang=en"' : 'href="/simulation"'), `presentation (${lang}): the link to the lab is the simulation page`);
  ok(html.includes('id="pv-jump"') && html.includes('id="pv-notesb"') && html.includes('<aside>'), `presentation (${lang}): jump list, notes button and the notes`);
  const options = [...html.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1]);
  deep(options, decks[lang].order, `presentation (${lang}): the jump list names every slide`);
}
ok(SHOWCASE_PAGES['/presentation'].ar.html.includes('dir="rtl"') && SHOWCASE_PAGES['/presentation'].en.html.includes('dir="ltr"'), 'the presentation follows the language direction');

console.log(`showcase: ${checks} checks passed`);
