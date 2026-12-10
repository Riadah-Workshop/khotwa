#!/usr/bin/env node
// The case cards (app/ui/case-list.css + caseCard in app/dashboard.tsx): colours are readable, every action of the old card is
// still reachable, the short form on the home page does not lose any, and nothing else of the shell is touched.
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import fs from 'node:fs';

let checks = 0;
const {ok} = assertions(() => { checks++; });
const read = file => fs.readFileSync(file, 'utf8');
const css = read('app/ui/case-list.css').replace(/\/\*[\s\S]*?\*\//g, '');
const dash = read('app/dashboard.tsx');
const dict = read('lib/ui-translations.ts');

// --- contrast: WCAG ratio of every text/background pair that is drawn -------------------------------------------------
const lum = hex => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tones = [...css.matchAll(/\.cc-t(\d)\{--cc-a:(#[0-9a-f]{6});--cc-s:(#[0-9a-f]{6})\}/g)];
ok(tones.length === 9, 'nine kinds of case have a colour pair');
for (const [, index, a, s] of tones) ok(ratio(a, s) >= 4.5, `kind ${index}: ${a} on ${s} is ${ratio(a, s).toFixed(2)}:1`);
const qtones = [...css.matchAll(/\.qr-t(\d)\{--qa:(#[0-9a-f]{6});--qs:(#[0-9a-f]{6})\}/g)];
ok(qtones.length === 9, 'the follow-up list uses the same nine pairs');
for (const [, index, a, s] of qtones) { ok(ratio(a, s) >= 4.5, `queue ${index}: ${a} on ${s}`); const same = tones.find(t => t[1] === index); ok(same[2] === a && same[3] === s, `queue ${index} matches the card colours`); }
for (const [fg, bg, what] of [['#7a4b00', '#fff1cf', 'open chip'], ['#2a5f2e', '#dff1da', 'done chip'], ['#27528a', '#e4edfa', 'notified chip'], ['#3d5a4c', '#eef3f0', 'plain chip'], ['#ffffff', '#174f42', 'main button'], ['#ffffff', '#0f3d33', 'main button hover'], ['#52695d', '#ffffff', 'meta line'], ['#5a6f64', '#ffffff', 'registrar line'], ['#20362d', '#fbe5e2', 'note on the reddest tint'], ['#2a5f2e', '#e8f4e4', 'outcome label']]) ok(ratio(fg, bg) >= 4.5, `${what}: ${fg} on ${bg} is ${ratio(fg, bg).toFixed(2)}:1`);
for (const [, index, , s] of tones) ok(ratio('#20362d', s) >= 7, `note text on tint ${index} is readable`);

// --- the card keeps every action it had ------------------------------------------------------------------------------------
const card = dash.slice(dash.indexOf('function caseCard('), dash.indexOf(' function empty('));
ok(/function caseCard\(c:Case,compact=false\)/.test(card), 'the card takes a compact flag');
ok(!/\.map\(caseCard\)/.test(dash), 'no call passes the list index as the compact flag');
ok((dash.match(/caseCard\(c\)/g) || []).length === 5 && (dash.match(/caseCard\(c,true\)/g) || []).length === 1, 'five full lists, one short list (the home page)');
ok(/home-queue[\s\S]*cases\.slice\(0,5\)\.map\(c=>caseCard\(c,true\)\)/.test(dash), 'the short form is only on the home page');
for (const wanted of ['setProfile(c.studentId)', 'setViewCase(c)', 'setFollowEdit(c)', 'setContactEdit({c,message:messageFor(c,s)})', 'editCase(c)', 'setEvidenceCase(c)', "setScheduledCaseId(c.id)", 'openPrint(c)', 'setDeleteCase(c)', 'history.map(']) ok(card.includes(wanted), `the card lost: ${wanted}`);
ok(/hidden:!compact\|\|!s\?\.phone\|\|notified/.test(card) && /!compact&&s\?\.phone&&!notified&&<button/.test(card), 'WhatsApp is a button on the full card and a menu row on the short one, never both');
ok(/aria-label=\{ui\('إشعار واتساب'\)\}/.test(card), 'the WhatsApp button keeps its name when the label is hidden on a phone');
ok(/<time dateTime=\{c\.occurredAt\}>/.test(card), 'the time is a real <time>');
ok(/data-follow=\{c\.followStatus\|\|undefined\}/.test(card), 'the follow state is on the card for styling and tests');
ok(!/className="ghost"/.test(card), 'the old ghost buttons are gone from the card');
ok(/cc-chip cc-open/.test(card) && /cc-chip cc-done/.test(card) && /cc-chip cc-sent/.test(card), 'the three states are chips');

// --- the follow-up list -------------------------------------------------------------------------------------------------------
const queue = dash.slice(dash.indexOf('className="panel home-queue"'), dash.indexOf('className="panel home-queue"') + 2400);
ok(/queue-row qr qr-t/.test(queue) && /setProfile\(c\.studentId\)/.test(queue) && /setFollowEdit\(c\)/.test(queue), 'each follow-up row opens the student and the follow-up');

// --- styles ---------------------------------------------------------------------------------------------------------------------
ok(!/!important/.test(css), 'no !important');
const selectors = css.replace(/@media[^{]*\{/g, '{').split('}').map(chunk => chunk.split('{')[0].trim()).filter(Boolean);
for (const group of selectors) for (const one of group.split(',').map(x => x.trim()).filter(Boolean)) ok(/^\.app-shell\b/.test(one), `selector "${one}" is not scoped to .app-shell`);
ok(/min-block-size:40px/.test(css) && /min-block-size:38px/.test(css), 'buttons are at least 38px (40px on the full card)');
ok(/inline-size:40px;block-size:40px/.test(css), 'the three-dot button is 40px');
ok(/:focus-visible/.test(css), 'a keyboard focus ring is drawn');
ok(/prefers-reduced-motion:reduce/.test(css), 'transitions stop under reduced motion');
ok(/@media \(max-width:760px\)[\s\S]*\.cc-wa-text\{display:none\}/.test(css), 'on a phone the WhatsApp button is only its icon');
ok(/@media print/.test(css), 'a printed card does not break across pages');
ok(/-webkit-line-clamp:3/.test(css) && /-webkit-line-clamp:2/.test(css), 'long text is clamped (3 lines, 2 on the home page); «عرض» opens all of it');
ok(/\.home-queue\{position:sticky/.test(css) && /max-width:760px\)\{\.app-shell \.home-queue\{position:static\}/.test(css), 'the follow-up list stays in view on a desktop and flows on a phone');

// --- English ---------------------------------------------------------------------------------------------------------------------
for (const word of ['الإجراء', 'نتيجة المتابعة', 'متابعة', 'عرض', 'إشعار واتساب', 'قيد المتابعة', 'تمت المتابعة', 'تم إشعار ولي الأمر']) ok(dict.includes(`"${word}"`) || dict.includes(`'${word}'`), `no English for: ${word}`);

console.log(`ok: case list (${checks} checks)`);
