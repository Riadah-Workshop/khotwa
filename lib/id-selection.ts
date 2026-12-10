// Picking rows by id in a list (group B11 of docs/DUPLICATES-AUDIT.md). The two clean-up screens (students and cafeteria accounts) and
// the file-cards picker each wrote these three small functions. Pure: sets in, a new set out, the old one is never changed.

/** Is this row ticked? With «all matching» on, a row is ticked unless it was left out; otherwise only if it was picked. */
export function isSelected(id: string, allMatching: boolean, picked: ReadonlySet<string>, excluded: ReadonlySet<string>): boolean {
  return allMatching ? !excluded.has(id) : picked.has(id);
}

/** A copy of the set with this id added when it was not there and removed when it was. */
export function flipId(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** A copy of the set with all of these ids added (`wantIn`) or removed. */
export function withIds(set: ReadonlySet<string>, ids: Iterable<string>, wantIn: boolean): Set<string> {
  const next = new Set(set);
  for (const id of ids) { if (wantIn) next.add(id); else next.delete(id); }
  return next;
}
