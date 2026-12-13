// The parent portal: a short top bar (bell + one three-dot menu), a pill row for several children, one card for the chosen child.
import fs from 'node:fs';
import {assertions} from './support/checks.mjs';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const read = (file) => fs.readFileSync(file, 'utf8');
const portal = read('app/parent/parent-portal.tsx');
const css = read('app/parent/parent.css');
const tours = read('app/ui/tours.ts');
const cafeteria = read('app/parent/fushati-parent.tsx');

// Top bar: the bell stays visible (with its unread number); everything else is in one menu.
const bar = portal.slice(portal.indexOf('className="kx-topbar-actions"'), portal.indexOf('</header>'));
eq((bar.match(/<button type="button" className="kx-btn"/g) || []).length, 1, 'the top bar has one button: the bell');
ok(/aria-expanded=\{inboxOpen\}/.test(bar) && /ibx-count/.test(bar), 'the bell opens the notifications and shows the unread number');
ok(/<ActionMenu label=\{t\('المزيد', 'More'\)\}/.test(bar), 'the rest is one three-dot menu');
for (const wanted of ['onSelect: toggleLanguage', "load(); }", 'setPasswordPanel', 'onSelect: tour.start', "href: '/logout'"]) ok(bar.includes(wanted), `the menu holds: ${wanted}`);
ok(/tone: 'red', href: '\/logout'/.test(bar), 'sign out is the red row of the menu');
ok(bar.includes('data-tour="tools"'), 'the tour still finds the tools');
ok(/الجرس يفتح إشعارات المدرسة/.test(tours) && /three-dot menu/.test(tours), 'the tour step for the tools describes the bell and the menu, in both languages');
ok(!/TourHelpButton/.test(portal), 'the help button is a menu row now');

// Children: pills only when there is more than one; the card of the chosen child always.
ok(/result\.students\.length > 1 && <div className="parent-switcher" data-tour="children"/.test(portal), 'several children: a pill row that the tour points at');
ok(/data-tour=\{result\.students\.length > 1 \? undefined : 'children'\}/.test(portal), 'one child: the card carries the tour anchor instead (never two anchors)');
eq((portal.match(/data-tour="children"|'children'/g) || []).length, 2, 'the children anchor appears once per case');
ok(/aria-pressed=\{selected === s\.key\}/.test(portal) && /title=\{`\$\{s\.name\} — \$\{s\.schoolName\}`\}/.test(portal), 'a pill is a toggle button with the full name and school as its title');
ok(/role="img" aria-label=\{attendanceLabel/.test(portal), "a pill's state mark has a text name (not colour alone)");
ok(!/parent-child\b|parent-children|parent-section-label/.test(portal + css), 'the old tall child cards are gone');
ok(/min-height:48px/.test(css) && /\.parent-pill:focus-visible/.test(css), 'a pill is at least 48 px tall and shows focus');
ok(/data-tour="leave-button"/.test(portal) && /setSection\('leave'\)/.test(portal), 'requesting leave is still one press from the child card');

// Shorter wording: no card repeats its title in a description line.
eq((portal.match(/description=\{t\(/g) || []).length, 3, 'the portal keeps only the three descriptions that carry information (page head, notifications, password)');
eq((cafeteria.match(/description=\{t\(/g) || []).length, 1, 'the cafeteria tab keeps one description (when the credit is added)');
ok(/\.kx-topbar \.am-trigger\{[^}]*color:#fff/.test(css), 'the menu button is drawn for the dark top bar');

console.log(`Parent portal layout: ${checks} checks passed.`);
