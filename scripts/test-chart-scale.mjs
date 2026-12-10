// The chart scale (lib/chart-scale.ts, group B15 of docs/DUPLICATES-AUDIT.md): the shared function gives exactly what the four
// copies it replaced gave, and no chart writes the formula by hand any more.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scaleY} from '../lib/chart-scale.ts';

let checks = 0;
const same = (actual, expected, message) => { assert.equal(Object.is(actual, expected) || actual === expected, true, message); checks += 1; };

// The old copies, written out as they were.
const oldCharts = (value, top, H, T, B) => T + (1 - value / top) * (H - T - B);
const oldHome = (v, max, height, top, bottom) => top + (1 - v / max) * (height - top - bottom);

const sizes = [[250, 18, 40], [240, 24, 44], [250, 24, 40], [180, 12, 34], [100, 0, 0], [0, 0, 0]];
const tops = [1, 2, 2.5, 5, 10, 20, 25, 50, 100, 0.5, 7];
const values = [0, 0.1, 1, 2.5, 3, 4.99, 5, 10, 33.3, 50, 99.9, 100, 150, -1, -0.5];
for (const [H, T, B] of sizes) for (const top of tops) for (const value of values) {
  same(scaleY(value, top, H, T, B), oldCharts(value, top, H, T, B), `charts ${value}/${top} in ${H}`);
  same(scaleY(value, top, H, T, B), oldHome(value, top, H, T, B), `home ${value}/${top} in ${H}`);
}
// A value of 0 sits on the baseline and the top of the scale at the top padding.
same(scaleY(0, 5, 250, 18, 40), 250 - 40, 'zero is on the baseline');
same(scaleY(5, 5, 250, 18, 40), 18, 'the top of the scale is at the top padding');
// Division by a zero top is what the old copies did too (Infinity or NaN), not a thrown error.
same(Number.isNaN(scaleY(0, 0, 250, 18, 40)), Number.isNaN(oldCharts(0, 0, 250, 18, 40)), 'zero over zero');
same(scaleY(1, 0, 250, 18, 40), oldCharts(1, 0, 250, 18, 40), 'one over zero');

// No chart writes the formula again.
const sources = ['app/attendance-report-charts.tsx', 'app/home-command.tsx'].map((file) => [file, readFileSync(file, 'utf8')]);
for (const [file, source] of sources) {
  assert.equal(/\(1 - [a-z]+ \/ (top|max)\)/.test(source.replace(/circumference \* \(1 - [^)]*\)/g, '')), false, `${file} writes the chart scale by hand`); checks += 1;
  assert.match(source, /from '\.\.\/lib\/chart-scale'/, `${file} uses lib/chart-scale.ts`); checks += 1;
}
assert.equal((sources[0][1].match(/scaleY\(/g) || []).length, 3, 'the report draws three charts with it'); checks += 1;

console.log(`ok: chart scale (${checks} checks)`);
