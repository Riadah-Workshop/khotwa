// The privacy policy (/privacy) and the terms of use (/terms), lib/legal-pages.ts:
//
//   - both pages open without signing in, before any credential is configured, in Arabic (default) and English (?lang=en)
//   - the Arabic and English texts have the same sections and the same number of [TO FILL: …] placeholders
//   - the pages run no script and load nothing from another site; placeholders are highlighted, never shown as plain fact
//   - the sign-in and forgot-password pages, the agent's and the parent's menus and the iPhone app link to both pages
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';
import {LEGAL_DRAFT, LEGAL_HEADERS, LEGAL_PATHS, PRIVACY, TERMS, isLegalPath, legalHtml, legalLinks, legalResponse, placeholders} from '../lib/legal-pages.ts';
import {handleKhotwaAuthentication as gateway} from '../lib/standalone-auth.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const ORIGIN = 'https://khotwa-test.example.com';

// ---- the texts ----------------------------------------------------------------------------------------------------------------------
for (const [name, doc] of [['privacy', PRIVACY], ['terms', TERMS]]) {
  eq(doc.ar.sections.map((s) => s.id).join(','), doc.en.sections.map((s) => s.id).join(','), `${name}: Arabic and English have the same sections in the same order`);
  for (const [index, section] of doc.ar.sections.entries()) {
    eq(placeholders({...doc.ar, updated: '', intro: [], sections: [section]}).length, placeholders({...doc.en, updated: '', intro: [], sections: [doc.en.sections[index]]}).length, `${name} § ${section.id}: as many placeholders in Arabic as in English`);
  }
  eq(placeholders(doc.ar).length, placeholders(doc.en).length, `${name}: the same number of placeholders in both languages`);
  ok(/[؀-ۿ]/.test(doc.ar.title) && !/[؀-ۿ]/.test(doc.en.sections.map((s) => s.title).join(' ')), `${name}: the Arabic text is Arabic and the English headings are English`);
  if (LEGAL_DRAFT) ok(placeholders(doc.ar).length > 0, `${name}: a draft still lists what is to fill`);
  else eq(placeholders(doc.ar).length + placeholders(doc.en).length, 0, `${name}: an approved page has nothing left to fill`);
}

// ---- the pages ----------------------------------------------------------------------------------------------------------------------
ok(isLegalPath('/privacy') && isLegalPath('/terms') && !isLegalPath('/privacy/') && !isLegalPath('/terms.html'), 'exactly two addresses');
for (const path of LEGAL_PATHS) {
  for (const english of [false, true]) {
    const html = legalHtml(path, english);
    const label = `${path}${english ? '?lang=en' : ''}`;
    ok(html.includes(english ? '<html lang="en" dir="ltr">' : '<html lang="ar" dir="rtl">'), `${label}: says its language and direction`);
    ok(!/<script/i.test(html) && !/\son[a-z]+=/i.test(html), `${label}: no script and no inline handler`);
    ok(!/\b(src|href)="(?:https?:)?\/\//i.test(html), `${label}: nothing is loaded from, or linked to, another site`);
    ok(!LEGAL_DRAFT || html.includes('<mark class="fill">[TO FILL: '), `${label}: placeholders are highlighted`);
    ok(!LEGAL_DRAFT || html.includes('class="draft"'), `${label}: a draft says it is a draft`);
    ok(html.includes(`href="${path === '/privacy' ? '/terms' : '/privacy'}${english ? '?lang=en' : ''}"`), `${label}: links to the other page in the same language`);
    ok(html.includes(`href="${path}${english ? '' : '?lang=en'}"`), `${label}: links to itself in the other language`);
    ok(!/<mark class="fill">[^<]*&lt;/.test(html), `${label}: placeholder text is escaped`);
  }
}
ok(!/script-src/.test(LEGAL_HEADERS['Content-Security-Policy']) && /default-src 'none'/.test(LEGAL_HEADERS['Content-Security-Policy']), 'the CSP allows no script and nothing from outside');

const get = (path, method = 'GET') => new Request(ORIGIN + path, {method});
{
  const page = legalResponse(get('/privacy'), '/privacy');
  eq(page.status, 200, 'GET /privacy answers 200');
  eq(page.headers.get('content-language'), 'ar', 'Arabic by default');
  ok((await page.text()).includes(PRIVACY.ar.title), 'the Arabic policy');
  const english = legalResponse(get('/terms?lang=en'), '/terms');
  eq(english.headers.get('content-language'), 'en', '?lang=en is English');
  ok((await english.text()).includes(TERMS.en.title), 'the English terms');
  const head = legalResponse(get('/terms', 'HEAD'), '/terms');
  eq(head.status, 200, 'HEAD answers 200');
  eq(await head.text(), '', 'HEAD has no body');
  const post = legalResponse(get('/privacy', 'POST'), '/privacy');
  eq(post.status, 405, 'anything but GET or HEAD is refused');
}

// ---- through the gateway, signed out, with nothing configured -----------------------------------------------------------------------
for (const path of ['/privacy', '/terms', '/privacy?lang=en', '/terms?lang=en']) {
  const {response, request} = await gateway(get(path), {});
  ok(response && !request, `${path}: the gateway answers it itself, without a session`);
  eq(response.status, 200, `${path}: opens before any credential is configured`);
  ok((await response.text()).includes('<h1>'), `${path}: the page itself, not a redirect to sign in`);
}
const gatewaySource = read('lib/standalone-auth.ts');
ok(gatewaySource.indexOf('isLegalPath(path)') > 0 && gatewaySource.indexOf('isLegalPath(path)') < gatewaySource.indexOf('adminCredentials(env)'), 'the gateway serves the pages before it asks for any credential');

// ---- where the links are ------------------------------------------------------------------------------------------------------------
for (const english of [false, true]) {
  const suffix = english ? '?lang=en' : '';
  for (const path of ['/login', '/forgot-password']) {
    const {response} = await gateway(get(path + suffix), {});
    const html = await response.text();
    ok(html.includes(`href="/privacy${suffix}"`) && html.includes(`href="/terms${suffix}"`), `${path}${suffix}: links to the privacy policy and the terms`);
  }
  ok(legalLinks(english).includes(english ? 'Privacy policy' : 'سياسة الخصوصية'), 'the links are in the page\'s language');
}
const dashboard = read('app/dashboard.tsx');
const menu = dashboard.slice(dashboard.indexOf('<UserMenu '), dashboard.indexOf('<SchoolClock/>'));
ok(menu.includes("'/privacy?lang=en':'/privacy'") && menu.includes("'/terms?lang=en':'/terms'"), 'the agent\'s user menu links to both pages');
ok(menu.indexOf("'/terms'") < menu.indexOf("href:'/logout'"), 'and sign out stays the last row');
const parent = read('app/parent/parent-portal.tsx');
ok(parent.includes("'/privacy?lang=en' : '/privacy'") && parent.includes("'/terms?lang=en' : '/terms'"), 'the parent\'s menu links to both pages');
ok(parent.indexOf("'/terms'") < parent.indexOf("href: '/logout'"), 'and sign out stays the last row');
const config = read('ios/Khotwa/Core/AppConfig.swift');
ok(/"\/" \+ name \+ \(english \? "\?lang=en" : ""\)/.test(config) && config.includes('legalPage("privacy"') && config.includes('legalPage("terms"'), 'the iPhone app builds both addresses on the website it talks to');
for (const file of ['ios/Khotwa/Features/Gateway/SignInView.swift', 'ios/Khotwa/Features/Common/AccountView.swift']) {
  const swift = read(file);
  ok(swift.includes('AppConfig.privacyURL(') && swift.includes('AppConfig.termsURL('), `${file}: links to both pages`);
}

if (LEGAL_DRAFT) {
  const todo = [...new Set([...placeholders(PRIVACY.en), ...placeholders(TERMS.en)])];
  console.log(`Still to fill (${todo.length}, English wording):\n  ${todo.join('\n  ')}`);
}
console.log(`legal pages: ${checks} checks passed`);
