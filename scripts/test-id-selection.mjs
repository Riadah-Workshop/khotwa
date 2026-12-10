// Picking rows by id (lib/id-selection.ts, group B11 of docs/DUPLICATES-AUDIT.md): the shared functions give what the copies in the
// clean-up screens and the file-cards picker gave, and those screens no longer write them by hand.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertions} from './support/checks.mjs';
import {flipId, isSelected, withIds} from '../lib/id-selection.ts';

let checks = 0;
const {ok, eq, deep} = assertions(() => { checks += 1; });

// The copies as they were.
const oldIsOn = (id, allMatching, picked, excluded) => (allMatching ? !excluded.has(id) : picked.has(id));
const oldFlip = (id) => (set) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; };
const oldFilesToggle = (old, id) => { const next = new Set(old); next.has(id) ? next.delete(id) : next.add(id); return next; };
const oldApply = (rows) => (set, wantIn) => { const next = new Set(set); for (const row of rows) { if (wantIn) next.add(row.id); else next.delete(row.id); } return next; };

const ids = ['a', 'b', 'c', 'd', 'e'];
const sets = [[], ['a'], ['a', 'b'], ['c', 'e'], ids];
for (const picked of sets) for (const excluded of sets) for (const id of [...ids, 'zzz']) for (const allMatching of [false, true]) {
  eq(isSelected(id, allMatching, new Set(picked), new Set(excluded)), oldIsOn(id, allMatching, new Set(picked), new Set(excluded)), `isSelected ${id}`);
}
for (const members of sets) for (const id of [...ids, 'zzz']) {
  const before = new Set(members);
  deep([...flipId(before, id)], [...oldFlip(id)(before)], `flip ${id}`);
  deep([...flipId(before, id)], [...oldFilesToggle(before, id)], `file toggle ${id}`);
  deep([...before], members, 'the set it was given is not changed'); ok(flipId(before, id) !== before, 'a new set');
}
for (const members of sets) for (const page of [[], [{id: 'a'}], [{id: 'a'}, {id: 'b'}, {id: 'x'}], ids.map((id) => ({id}))]) for (const wantIn of [false, true]) {
  const before = new Set(members);
  deep([...withIds(before, page.map((row) => row.id), wantIn)], [...oldApply(page)(before, wantIn)], 'withIds');
  deep([...before], members, 'withIds does not change its input');
}
// Flipping twice is the identity; add keeps what was there, remove keeps the rest.
deep([...flipId(flipId(new Set(['a']), 'b'), 'b')], ['a']);
deep([...withIds(new Set(['a']), ['b', 'c'], true)].sort(), ['a', 'b', 'c']);
deep([...withIds(new Set(['a', 'b']), ['b', 'zz'], false)], ['a']);
deep([...withIds(new Set(['a']), new Set(['b']), true)].sort(), ['a', 'b']); // any iterable

// The screens use them and no longer write them.
for (const file of ['app/admin/student-cleanup.tsx', 'app/admin/fushati-cleanup.tsx', 'app/student-file-cards.tsx']) {
  const source = readFileSync(file, 'utf8');
  ok(/lib\/id-selection'/.test(source), `${file} imports lib/id-selection`);
  ok(!/const next = ?new Set\((set|old)\)/.test(source), `${file} copies a set by hand`);
}
console.log(`ok: id selection (${checks} checks)`);
