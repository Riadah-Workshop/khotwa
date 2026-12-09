/**
 * The pure parts of the choice dropdown (choice-menu.tsx): what the closed button says, how a count is written, and which
 * row a typed letter jumps to. No imports, so scripts/test-choice-menu.mjs can run it without a browser or a build.
 */

export type ChoiceLike = {id: string; label: string; count?: number; disabled?: boolean};

/** The choice whose id is the value, or undefined (a profile page that belongs to no tab, for instance). */
export function selectedChoice<T extends ChoiceLike>(choices: readonly T[], value: string): T | undefined {
  return choices.find((choice) => choice.id === value);
}

/** What the closed button says: the chosen row, else the placeholder, else the first row, else nothing. */
export function triggerText(choices: readonly ChoiceLike[], value: string, placeholder?: string): string {
  return selectedChoice(choices, value)?.label || placeholder || choices[0]?.label || '';
}

/** A count as a badge: nothing for zero or less, the number up to 9, then «9+» so the badge never grows wide. */
export function badgeText(count: number | undefined): string {
  if (!count || count < 1) return '';
  return count > 9 ? '9+' : String(Math.floor(count));
}

/** What waits in the rows that are NOT chosen, so the closed button can say that something is waiting elsewhere. */
export function waitingElsewhere(choices: readonly ChoiceLike[], value: string): number {
  return choices.reduce((total, choice) => total + (choice.id !== value && choice.count && choice.count > 0 ? choice.count : 0), 0);
}

/**
 * The row a typed letter jumps to: the next usable row after `from` (wrapping) whose label starts with what was typed.
 * Typing the same letter again steps through the rows that start with it. -1 when nothing matches.
 */
export function typeAheadIndex(labels: readonly string[], usable: readonly boolean[], typed: string, from: number): number {
  const needle = typed.trim().toLocaleLowerCase();
  if (!needle) return -1;
  const count = labels.length;
  const repeated = needle.length > 1 && [...needle].every((letter) => letter === needle[0]);
  const text = repeated ? needle[0] : needle;
  for (let step = 1; step <= count; step++) {
    const index = (from + step + count) % count;
    if (usable[index] && labels[index].trim().toLocaleLowerCase().startsWith(text)) return index;
  }
  return -1;
}

/** The accessible name of the closed button: what it is for, what is chosen, and how many things wait in the other rows. */
export function triggerLabel(label: string, current: string, waiting: number, waitingWord: string): string {
  const base = current ? `${label}: ${current}` : label;
  return waiting > 0 ? `${base}. ${waitingWord}: ${badgeText(waiting)}` : base;
}

/**
 * What the closed button of a multi-select says: nothing chosen → the empty text; one or two → their names;
 * more → how many (so the button never grows wider than a row).
 */
export function multiSummary(labels: readonly string[], emptyText: string, countWord: string, separator = ', '): string {
  const names = labels.map((label) => label.trim()).filter(Boolean);
  if (!names.length) return emptyText;
  if (names.length <= 2) return names.join(separator);
  return `${names.length} ${countWord}`;
}
