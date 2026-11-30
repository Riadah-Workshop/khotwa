// The text-size setting was removed from Student Affairs and the school screens: nothing offers it, and a size somebody
// chose earlier (kept in their browser) no longer changes the page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (path) => fs.readFileSync(path, 'utf8');
assert.ok(!fs.existsSync('app/text-size-control.tsx'), 'the control component is gone');
for (const file of ['app/dashboard.tsx', 'app/services-hub.tsx', 'app/use-workspace-preferences.ts']) {
  const source = read(file);
  assert.ok(!/TextSizeControl|setTextSize|text-size-control/.test(source), `${file} no longer offers a text size`);
}
const dashboard = read('app/dashboard.tsx');
assert.match(dashboard, /data-text-size="medium"/, 'the page always uses the default size');
assert.ok(!/data-text-size=\{/.test(dashboard), 'a size saved earlier is not applied');
assert.ok(!/text-size-control/.test(read('app/workspace-preferences.css')), 'its styles are gone');
// The default size and everything else about the settings page is still there.
assert.match(read('app/workspace-preferences.css'), /\[data-text-size="medium"\]\{--workspace-font-scale:1\}/);
assert.match(dashboard, /tab==='settings'&&<><InstallApp\/>/);
assert.ok(!/حجم الخط|font size/i.test(read('lib/service-catalog.ts')), 'the service search no longer finds the settings page by "font size"');
console.log('text size removed: ok');
