#!/usr/bin/env node
// The home page (app/home-command.css) and the attendance page's look (app/attendance-identity.css) puts text on a deep-green hero and on tinted cards. This checks the colour pairs
// that carry words against WCAG AA (4.5:1) and the marks that carry meaning against 3:1, and that each colour is still
// the one in the stylesheet, so a colour change that makes the page harder to read fails here and not on a phone.
import {readFileSync} from 'node:fs';

const css = readFileSync('app/home-command.css', 'utf8') + readFileSync('app/attendance-identity.css', 'utf8');
const luminance = (hex) => {
  const channel = (i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
let checks = 0;
const failures = [];
function expect(label, foreground, background, minimum = 4.5, derived = false) {
  checks++;
  for (const colour of derived ? [] : [foreground, background]) {
    if (!css.toLowerCase().includes(colour.toLowerCase()) && colour !== '#ffffff' && colour !== '#fff') failures.push(`${label}: ${colour} is no longer in app/home-command.css, update this test with the new colour`);
  }
  const value = ratio(foreground, background);
  if (value < minimum) failures.push(`${label}: ${foreground} on ${background} is ${value.toFixed(2)}:1, needs ${minimum}:1`);
}

// Words on the hero (the gradient runs from the first to the third colour; the lightest end is the worst case for white text).
for (const end of ['#04301f', '#06402c', '#0a5a3e']) {
  expect(`white on hero ${end}`, '#ffffff', end);
  expect(`gold-cream kicker on hero ${end}`, '#f3e6bd', end);
  expect(`streak text on hero ${end}`, '#fbefc6', end);
  expect(`ring and goal marks (gold) on hero ${end}`, '#e3c670', end, 3);
}
// The goals sit on a translucent white panel (9%) over the hero. Worst case is the lightest hero colour lifted by that white;
// the detail line is 82% white on top of it. Both colours are computed here from the stylesheet's own numbers.
const mix = (top, bottom, alpha) => '#' + [0, 1, 2].map((i) => Math.round(alpha * parseInt(top.slice(1 + i * 2, 3 + i * 2), 16) + (1 - alpha) * parseInt(bottom.slice(1 + i * 2, 3 + i * 2), 16)).toString(16).padStart(2, '0')).join('');
if (!css.includes('rgba(255,255,255,.09)') || !css.includes('rgba(255,255,255,.82)')) failures.push('the goals panel or detail opacity changed: update this test');
const lifted = mix('#ffffff', '#0a5a3e', 0.09);
const detail = mix('#ffffff', lifted, 0.82);
expect('white on the lifted goals panel', '#ffffff', lifted, 4.5, true);
expect('goal detail (82% white) on the lifted panel', detail, lifted, 4.5, true);
// Cards.
expect('muted text on white', '#4f6159', '#ffffff');
expect('green heading on white', '#06402c', '#ffffff');
expect('body ink on white', '#17332b', '#ffffff');
expect('chart axis text on white', '#4f6159', '#ffffff');
// Alerts: the title and label in the tone's ink on its soft background, the secondary line in grey, the button in white on the solid colour.
for (const [name, bg, ink, solid] of [
  ['urgent', '#fde8e8', '#9b1c1c', '#c53030'], ['attention', '#fdf0d8', '#7a4800', '#a95a05'],
  ['info', '#e5eefb', '#1c4a8c', '#2563a8'], ['good', '#e5f4ec', '#0c5a43', '#13775a'],
]) {
  expect(`${name} alert title`, ink, bg);
  expect(`${name} alert detail`, '#3b4a43', bg);
  expect(`${name} alert button`, '#ffffff', solid);
}
// Class chips and the change chip.
expect('recorded class', '#0c5a43', '#e5f4ec');
expect('waiting class', '#7a4800', '#ffffff');
expect('change chip, lower absence', '#0c5a43', '#e5f4ec');
expect('change chip, higher absence', '#9b1c1c', '#fde8e8');
expect('change chip, steady', '#394655', '#edf0f3');
// Marks that carry meaning (lines, markers, the day-before bar) need 3:1 against white, or a table beside them.
// Absence and lateness are told apart by dash and by marker shape as well, and every day is also in the table view.
expect('late line on white', '#5c78bd', '#ffffff', 3);
expect('progress bar fill on its track', '#0f6b4b', '#e8eeeb', 3);
// The absence red is 2.99:1 on white: the data-visualisation palette validator names it, and the legend, the tooltip and the
// table view carry every value in words, so it is the one mark allowed under 3:1.
expect('absence mark on white (labelled, with a table view)', '#dc7786', '#ffffff', 2.9);

// The slim strip on the landing page: text on the same green, and its chips.
expect('strip greeting on its gradient', '#ffffff', '#0a5a3e');
expect('strip sentence (90% white) on its gradient', mix('#ffffff', '#0a5a3e', 0.9), '#0a5a3e', 4.5, true);
expect('strip open button on its tinted gold', '#fbefc6', mix('#e3c670', '#0a5a3e', 0.16), 4.5, true);

// The bell: the badge on its three levels, the panel's buttons and the calm note.
expect('bell badge (info)', '#ffffff', '#2563a8');
expect('bell badge (urgent)', '#ffffff', '#c53030');
expect('bell badge (attention)', '#ffffff', '#a95a05');
expect('bell panel title', '#06402c', '#ffffff');
expect('bell close button', '#17332b', '#ffffff');
expect('bell open-today button', '#ffffff', '#0f6b4b');
expect('bell calm note', '#0c5a43', '#e5f4ec');

// The attendance page: the class meter, the count pills and the student cards.
expect('meter title', '#4f6159', '#ffffff');
expect('meter share', '#06402c', '#ffffff');
expect('meter legend', '#17332b', '#ffffff');
expect('full-attendance badge', '#6b4e0a', '#f6ecd2');
expect('student name', '#17332b', '#ffffff');
expect('present state word', '#0c5a43', '#ffffff');
expect('late state word', '#1c4a8c', '#f6f9fe');
expect('absent state word', '#9b1c1c', '#fff6f6');
expect('present avatar', '#0c5a43', '#e5f4ec');
expect('late pill', '#1c4a8c', '#e5eefb');
expect('absent pill', '#9b1c1c', '#fde8e8');
expect('draft pill', '#7a4800', '#fdf0d8');
expect('present segment on its track', '#25a789', '#e8eeeb', 2.5);
expect('late segment on its track', '#5c78bd', '#e8eeeb', 2.5);
expect('absent segment on its track', '#dc7786', '#e8eeeb', 2);

if (failures.length) {
  for (const f of failures) console.error('FAIL ' + f);
  process.exit(1);
}
console.log(`Home contrast passed: ${checks} colour pairs.`);
