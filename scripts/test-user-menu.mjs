#!/usr/bin/env node
// The agent's user menu and the side-by-side section pages (H-3): one button with the person's name next to the language
// switch, everything about «me» under it; the pages of an area are buttons next to each other, not a drop-down.
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';

let checks = 0;
const {ok} = assertions(() => { checks++; });
const read = file => fs.readFileSync(file, 'utf8');

const menu = read('app/ui/action-menu.tsx');
const user = read('app/ui/user-menu.tsx');
const userCss = read('app/ui/user-menu.css').replace(/\/\*[\s\S]*?\*\//g, '');
const tabsCss = read('app/ui/subnav-tabs.css').replace(/\/\*[\s\S]*?\*\//g, '');
const dash = read('app/dashboard.tsx');
const tours = read('app/ui/tours.ts');
const dict = read('lib/ui-translations.ts');

// --- ActionMenu: two optional additions, the three dots stay the default --------------------------------------------
ok(/trigger\?: ReactNode/.test(menu) && /header\?: ReactNode/.test(menu), 'ActionMenu takes an optional trigger and header');
ok(/\{triggerContent \?\? <svg/.test(menu), 'without a trigger the button still shows the three dots');
ok(/\{!question && header && <div className="am-head"/.test(menu), 'the header sits above the rows and goes away while the list asks a question');
ok(!/role="menuitem"[^>]*am-head/.test(menu), 'the header is not a row, so the arrow keys skip it');

// --- UserMenu ---------------------------------------------------------------------------------------------------------
ok(/className="um-trigger"/.test(user) && /<ActionMenu /.test(user), 'the user menu is an ActionMenu');
ok(/um-name/.test(user) && /um-role/.test(user) && /um-avatar/.test(user), 'the button shows the picture, the name and the role');
ok(/dir="ltr"/.test(user), 'the e-mail is always read left to right');
ok(/Array\.from\(name\.trim\(\)\)\[0\]/.test(user), 'the picture is the first whole letter of the name');
ok(/aria-hidden="true"/.test(user), 'decorative parts are hidden from screen readers');

// --- the dashboard header -----------------------------------------------------------------------------------------------
const header = dash.slice(dash.indexOf('<header className="topbar"'), dash.indexOf('</header>'));
for (const wanted of ['<LanguageSwitch/>', '<AlertBell ', '<UserMenu ', 'data-tour="agent-tools"', "go('settings')", "href:'/account'", 'load()', 'tour.start()', 'setLanguage(', "href:'/admin'", "href:'/logout'", "tone:'red'"]) {
  ok(header.includes(wanted), `the header lost: ${wanted}`);
}
ok(/href:'\/account',hidden:mainAdmin\|\|readOnly/.test(header), 'the e-mail and password row is hidden for the system administrator and for read-only accounts');
ok(/hidden:!mainAdmin,href:'\/admin'/.test(header), 'the schools row shows only for the system administrator');
ok(header.indexOf("href:'/logout'") > header.indexOf('load()') && /separatorBefore:true\},?\s*\]/.test(header), 'sign out is the last row, set apart');
ok(!/className="(settings-access|user-name|top-menu|user-avatar)/.test(header), 'no loose icon buttons are left in the header');
ok(!/href="\/logout"/.test(header), 'the old loose sign-out link is gone');

// --- the pages of an area ---------------------------------------------------------------------------------------------------
ok(/className="subnav-tabs"/.test(dash) && /className="subnav-quick"/.test(dash), 'pages and quick actions are two groups of buttons');
ok(/currentGroup\.pages\.length>1&&<nav/.test(dash), 'a single-page area shows no tab row');
ok(!/<ChoiceMenu label=\{ui\(currentGroup\.label\)\}/.test(dash), 'not a drop-down any more');
for (const quick of ['TYPES[0]', 'TYPES[1]', 'TYPES[5]']) ok(dash.includes(`newCase('',${quick})`), `quick action ${quick} still reachable`);
ok(/aria-current=\{tab===key&&!profile\?'page':undefined\}/.test(dash), 'the open page is announced');
ok(/service-count/.test(dash), 'the number of waiting items is still shown on the page button');

// --- styles --------------------------------------------------------------------------------------------------------------------
ok(/block-size:46px/.test(userCss), 'the user button is at least 44px tall');
ok(/@media \(max-width:760px\)[\s\S]*\.um-text,[^{]*\.um-caret\{display:none\}/.test(userCss), 'on a phone only the picture is left on the button');
ok(/@media \(prefers-reduced-motion:no-preference\)/.test(userCss), 'the arrow turns only when motion is welcome');
ok(/min-block-size:42px/.test(tabsCss) && /min-block-size:40px/.test(tabsCss), 'tab buttons and quick buttons are large enough to press');
ok(/:focus-visible/.test(tabsCss), 'a keyboard focus ring is drawn on the tabs');
ok(/prefers-reduced-motion:reduce/.test(tabsCss), 'the tab transitions stop under reduced motion');
ok(/overflow-x:auto/.test(tabsCss), 'many pages scroll sideways on a phone');
ok(!/!important/.test(userCss + tabsCss), 'no !important');
ok(/section-services nav\.subnav-tabs/.test(tabsCss) && !/^\s*\.(?:section-services|subnav)/m.test(tabsCss), 'tab rules are scoped to the agent shell');

// --- the guided tour and English ---------------------------------------------------------------------------------------------
ok(!/قائمة منسدلة بصفحاته/.test(tours) && /أزرارًا متجاورة/.test(tours), 'the tour describes buttons side by side');
ok(/اضغط على اسمك/.test(tours) && /press your name/i.test(tours), 'the tour points to the name, in both languages');
for (const word of ['قائمة الحساب', 'تغيير البريد وكلمة المرور', 'مدير النظام']) ok(dict.includes(`'${word}'`), `no English for: ${word}`);

console.log(`ok: user menu and section pages (${checks} checks)`);
