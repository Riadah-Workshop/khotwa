#!/usr/bin/env node
// The choice dropdown (app/ui/choice-menu.tsx): what the closed button says, how counts are written, where a typed letter
// goes, that every colour pair is readable, that the component keeps what a keyboard and a screen reader need, and that the
// screens use it (area pages, «آخر استخدام», the areas on the services page) instead of a row of buttons.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

function load(file) {
  const exports = {};
  new Function('exports', ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020}}).outputText)(exports);
  return exports;
}
const m = load('app/ui/choice-menu-logic.ts');
let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };
const eq = (actual, expected, message) => { checks++; assert.equal(actual, expected, message); };

// --- what the closed button says -------------------------------------------------------------------------------------
{
  const choices = [{id: 'a', label: 'الحضور والغياب'}, {id: 'b', label: 'التقارير', count: 3}, {id: 'c', label: 'متكررو الغياب', count: 2}];
  eq(m.triggerText(choices, 'b'), 'التقارير', 'the chosen row is shown');
  eq(m.triggerText(choices, 'zzz', 'ملف الطالب'), 'ملف الطالب', 'a page that belongs to no row shows the placeholder');
  eq(m.triggerText(choices, 'zzz'), 'الحضور والغياب', 'without a placeholder the first row is shown');
  eq(m.triggerText([], 'x'), '', 'nothing to show for an empty list');
  eq(m.selectedChoice(choices, 'c')?.label, 'متكررو الغياب');
  eq(m.selectedChoice(choices, 'nope'), undefined);
}

// --- counts ----------------------------------------------------------------------------------------------------------
{
  eq(m.badgeText(0), '', 'zero is not a badge');
  eq(m.badgeText(undefined), '', 'no count is not a badge');
  eq(m.badgeText(-4), '', 'a negative count is not a badge');
  eq(m.badgeText(1), '1');
  eq(m.badgeText(9), '9');
  eq(m.badgeText(10), '9+', 'the badge never grows wide');
  eq(m.badgeText(250), '9+');
  const choices = [{id: 'a', label: 'a', count: 4}, {id: 'b', label: 'b', count: 2}, {id: 'c', label: 'c'}];
  eq(m.waitingElsewhere(choices, 'a'), 2, 'what waits in the OTHER rows');
  eq(m.waitingElsewhere(choices, 'c'), 6, 'nothing chosen with a count: all of it waits elsewhere');
  eq(m.waitingElsewhere([], 'a'), 0);
  eq(m.triggerLabel('الأقسام', 'التقارير', 0, 'بانتظارك'), 'الأقسام: التقارير');
  eq(m.triggerLabel('الأقسام', 'التقارير', 3, 'بانتظارك'), 'الأقسام: التقارير. بانتظارك: 3');
  eq(m.triggerLabel('الأقسام', '', 0, 'بانتظارك'), 'الأقسام', 'without a current text only the purpose is said');
}

// --- the multi-select's closed button ----------------------------------------------------------------------------------
{
  eq(m.multiSummary([], 'كل المدرسة', 'صفوف', '، '), 'كل المدرسة', 'nothing chosen says the empty text');
  eq(m.multiSummary(['الرابع'], 'كل المدرسة', 'صفوف', '، '), 'الرابع', 'one name');
  eq(m.multiSummary(['الرابع', 'الخامس'], 'كل المدرسة', 'صفوف', '، '), 'الرابع، الخامس', 'two names joined with the language separator');
  eq(m.multiSummary(['الرابع', 'الخامس', 'السادس'], 'كل المدرسة', 'صفوف', '، '), '3 صفوف', 'three or more say how many');
  eq(m.multiSummary(['A', 'B'], 'All', 'grades'), 'A, B', 'English default separator');
  eq(m.multiSummary(['  ', 'A'], 'All', 'grades'), 'A', 'blank names are ignored');
}

// --- typed letters ---------------------------------------------------------------------------------------------------
{
  const labels = ['Absence', 'Attendance', 'Reports', 'Admission'];
  const all = [true, true, true, true];
  eq(m.typeAheadIndex(labels, all, 'r', 0), 2, 'a letter jumps to the row that starts with it');
  eq(m.typeAheadIndex(labels, all, 'a', 0), 1, 'the same letter steps to the next row that starts with it');
  eq(m.typeAheadIndex(labels, all, 'a', 3), 0, 'and wraps around');
  eq(m.typeAheadIndex(labels, all, 'aa', 0), 1, 'a repeated letter keeps stepping');
  eq(m.typeAheadIndex(labels, all, 'att', 0), 1, 'several letters match the start of a label');
  eq(m.typeAheadIndex(labels, all, 'z', 0), -1, 'no match');
  eq(m.typeAheadIndex(labels, all, '  ', 0), -1, 'spaces alone match nothing');
  eq(m.typeAheadIndex(labels, [true, false, true, true], 'at', 0), -1, 'a row that cannot be used is skipped');
  eq(m.typeAheadIndex(['الحضور', 'الحالات', 'التقارير'], [true, true, true], 'الت', 0), 2, 'Arabic labels work the same');
}

// --- colours ---------------------------------------------------------------------------------------------------------
{
  const luminance = (hex) => { const c = (i) => { const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(0) + 0.7152 * c(1) + 0.0722 * c(2); };
  const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const css = fs.readFileSync('app/ui/choice-menu.css', 'utf8').toLowerCase();
  const hub = fs.readFileSync('app/services-theme.css', 'utf8').toLowerCase();
  const pairs = [
    ['button text', '#17332b', '#ffffff', css], ['button text, open', '#17332b', '#e1eee7', css], ['button text, hover', '#17332b', '#eef5f1', css],
    ['arrow on the button', '#4f6159', '#ffffff', css], ['count badge', '#ffffff', '#a8325a', css],
    ['chosen row', '#0c5a43', '#e5f4ec', css], ['action row', '#0c5a43', '#ffffff', css], ['caption', '#4f6159', '#ffffff', css],
    ['area row text', '#17332b', '#ffffff', hub], ['area row text, hover', '#17332b', '#f6faf7', hub], ['page button', '#17332b', '#f8fbf9', hub],
    ['area count badge', '#ffffff', '#a8325a', hub], ['page arrow', '#4f6159', '#f8fbf9', hub],
  ];
  for (const [label, fg, bg, sheet] of pairs) {
    checks++;
    assert.ok(ratio(fg, bg) >= 4.5, `${label}: ${fg} on ${bg} is only ${ratio(fg, bg).toFixed(2)}:1`);
    assert.ok(sheet.includes(fg) || sheet.includes(bg), `${label}: neither colour is in the stylesheet any more, so this check no longer matches it`);
  }
}

// --- the component keeps what keyboards and screen readers need -------------------------------------------------------
{
  const src = fs.readFileSync('app/ui/choice-menu.tsx', 'utf8');
  for (const [what, pattern] of [
    ['opens a menu', /aria-haspopup="menu"/], ['says if it is open', /aria-expanded=\{open\}/], ['names the button', /aria-label=\{triggerLabel\(/],
    ['rows are radio items (one choice) or checkboxes (several)', /'menuitemradio'/], ['the chosen row is marked', /aria-checked=\{checked\}/], ['action rows are menu items', /role="menuitem"/],
    ['Escape closes and returns focus', /event\.key === 'Escape'[\s\S]*close\(true\)/], ['arrows, Home and End move', /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]/],
    ['typed letters jump', /typeAheadIndex\(/], ['an outside press closes', /pointerdown/], ['drawn into the body', /createPortal\(/],
    ['takes the page direction', /setAttribute\('dir', direction\)/], ['the chosen row gets focus on open', /aria-checked'\) === 'true'/],
    ['a disabled row cannot be picked', /if \(choice\.disabled\) return/],
  ]) { checks++; assert.ok(pattern.test(src), `choice-menu.tsx lost: ${what}`); }
  const css = fs.readFileSync('app/ui/choice-menu.css', 'utf8');
  for (const [what, pattern] of [
    ['multi rows are checkboxes', /role=\{multi \? 'menuitemcheckbox' : 'menuitemradio'\}/], ['a multi-select stays open while rows are switched', /if \(multi\) \{ multi\.onToggle\(choice\.id\); return; \}/],
    ['a multi-select can be cleared', /multi\.onClear/], ['the closed button can skip the waiting count', /showWaiting/],
  ]) { checks++; assert.ok(pattern.test(src), `choice-menu.tsx lost: ${what}`); }
  ok(/prefers-reduced-motion/.test(css), 'motion stops under reduced motion');
  ok(/:focus-visible/.test(css), 'a keyboard focus ring is drawn');
  ok(/min-block-size:44px/.test(css), 'the button is at least 44px tall');
}

// --- the screens use it ----------------------------------------------------------------------------------------------
{
  const dash = fs.readFileSync('app/dashboard.tsx', 'utf8');
  const hub = fs.readFileSync('app/services-hub.tsx', 'utf8');
  ok(!/<ChoiceMenu label=\{ui\(currentGroup\.label\)\}/.test(dash), 'the pages of an area are side by side again, not a drop-down (H-3)');
  ok(/className="subnav-tabs"/.test(dash), 'the pages of an area are a row of tab buttons');
  for (const quick of ['TYPES[0]', 'TYPES[1]', 'TYPES[5]']) ok(dash.includes(`newCase('',${quick})`), `the quick action ${quick} is still reachable from the menu`);
  ok(/<ChoiceMenu label=\{ui\("آخر استخدام"\)\}/.test(hub), 'recently used services are a drop-down');
  ok(/aria-expanded=\{shown\}/.test(hub) && /aria-controls=\{'sg-'\+group\.id\}/.test(hub), 'each area on the services page opens to its pages');
  ok(!hub.includes('className="hub-attention"'), 'the waiting-work banner is left to the «نبض اليوم» strip');
  ok(!hub.includes('hub-preference-note"><UiText'), 'the two always-visible notes are gone');
  ok(hub.includes('data-tour="agent-categories"'), 'the tour still finds the areas');
}

// --- F-2: the report options, filters and long sentences ---------------------------------------------------------------
{
  const read = (file) => fs.readFileSync(file, 'utf8');
  const report = read('app/attendance-report-panel.tsx');
  ok(!/className="arp-segments/.test(report) && !/aria-pressed=/.test(report), 'the report has no row of toggle buttons left (the chips that remain are the removable chosen students)');
  ok((report.match(/<ChoiceMenu /g) || []).length >= 6, 'period kind, kind of report, grades, classes, comparison kind and compared classes are drop-downs');
  ok(/MAX_COMPARED_CLASSES && !comparedClasses\.includes\(key\)/.test(report), 'the limit of four compared classes is kept: the fifth row is disabled');
  ok(/<Tabs menu /.test(report) && !/<TabPanel idPrefix/.test(report), 'the report sections are a drop-down and their panels are regions');
  const kx = read('app/ui/kx.tsx');
  ok(/role=\{menu \? 'region' : 'tabpanel'\}/.test(kx) && /id=\{`\$\{idPrefix\}-tab-\$\{item\.id\}`\} hidden/.test(kx), 'in drop-down mode the panels are named by the hidden section labels');
  for (const [file, what] of [['app/messages-panel.tsx', 'message states'], ['app/period-report-panel.tsx', 'report period'], ['app/harvest-panel.tsx', 'harvest period'], ['app/repeated-absence-panel.tsx', 'kind of absence'], ['app/repeated-cases-panel.tsx', 'case types']]) ok(/<ChoiceMenu /.test(read(file)), `${what} is a drop-down`);
  ok(/<Tabs menu idPrefix="leave"/.test(read('app/leave-requests-panel.tsx')) && /<Tabs menu idPrefix="ntf"/.test(read('app/inbox/notifications-tab.tsx')), 'the leave filter and the notification sections are drop-downs');
  for (const file of ['app/repeated-absence-panel.tsx', 'app/period-report-panel.tsx', 'app/attendance-panel.tsx']) ok(/<InfoNote /.test(read(file)), `${file}: its long sentence is behind «شرح»`);
  const note = read('app/ui/info-note.tsx');
  ok(/<details /.test(note) && /<summary>/.test(note), 'the note is a native details element, so it needs no script');
}

console.log(`ok: choice dropdown (${checks} checks: closed text, counts, multi-select text, typed letters, colours, keyboard and screen reader, and where it is used)`);
