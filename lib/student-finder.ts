import {gradeRank, normText} from './student-import.ts';

/**
 * «Find a student» starts empty. The agent picks a grade, then a class (or «all classes of the grade»), and only then the
 * students appear; typing a name or a number also shows matches. Nothing is listed until one of those is done, so the page
 * never opens on hundreds of rows. Pure functions, so the rules are tested without a screen.
 */
export type FinderStudent = {id: string; name: string; grade: string; classroom: string; guardian?: string; phone?: string; active: boolean | number};
export type FinderPick = {grade: string; classroom: string; query: string; showArchived: boolean};

/** The «all classes of this grade» row of the class list. Not a real class name. */
export const ALL_CLASSES = '*';

const collator = new Intl.Collator('ar', {numeric: true, sensitivity: 'base'});
const visible = <T extends FinderStudent>(students: readonly T[], showArchived: boolean): T[] => students.filter(s => showArchived || !!s.active);

/** Each grade once, in school order (first grade before second; primary before intermediate before secondary). */
export function finderGrades(students: readonly FinderStudent[], showArchived: boolean): string[] {
  const seen = new Map<string, string>();
  for (const s of visible(students, showArchived)) {
    const key = normText(s.grade);
    if (key && !seen.has(key)) seen.set(key, s.grade.trim());
  }
  return [...seen.values()].sort((a, b) => gradeRank(a) - gradeRank(b) || collator.compare(normText(a), normText(b)));
}

/** The classes of one grade, each once, in order. */
export function finderClasses(students: readonly FinderStudent[], grade: string, showArchived: boolean): string[] {
  const wanted = normText(grade);
  if (!wanted) return [];
  const seen = new Map<string, string>();
  for (const s of visible(students, showArchived)) {
    if (normText(s.grade) !== wanted) continue;
    const key = normText(s.classroom);
    if (key && !seen.has(key)) seen.set(key, s.classroom.trim());
  }
  return [...seen.values()].sort((a, b) => collator.compare(normText(a), normText(b)));
}

/** A pick that names something that is no longer there (the class was emptied, the grade archived) counts as no pick. */
export function cleanPick(students: readonly FinderStudent[], pick: FinderPick): FinderPick {
  const grade = finderGrades(students, pick.showArchived).find(g => normText(g) === normText(pick.grade)) ?? '';
  const classroom = !grade ? '' : pick.classroom === ALL_CLASSES ? ALL_CLASSES : finderClasses(students, grade, pick.showArchived).find(c => normText(c) === normText(pick.classroom)) ?? '';
  return {...pick, grade, classroom};
}

export type FinderResult<T extends FinderStudent = FinderStudent> = {
  /** false: show the starting hint, no rows. */
  ready: boolean;
  /** What the starting hint should ask for next. */
  next: 'grade' | 'classroom' | 'none';
  list: T[];
};

/** Rows to show for what is picked. A grade alone is not enough (the class comes next); a typed word is. */
export function findStudents<T extends FinderStudent>(students: readonly T[], rawPick: FinderPick): FinderResult<T> {
  const pick = cleanPick(students, rawPick);
  const words = normText(pick.query);
  const placed = !!pick.grade && !!pick.classroom;
  if (!placed && !words) return {ready: false, next: pick.grade ? 'classroom' : 'grade', list: []};
  const grade = normText(pick.grade), classroom = pick.classroom === ALL_CLASSES ? '' : normText(pick.classroom);
  const list = visible(students, pick.showArchived).filter(s => {
    if (placed && (normText(s.grade) !== grade || (classroom && normText(s.classroom) !== classroom))) return false;
    // A grade picked without a class still narrows a typed search.
    if (!placed && grade && normText(s.grade) !== grade) return false;
    return !words || normText([s.name, s.grade, s.classroom, s.guardian, s.phone].join(' ')).includes(words);
  });
  return {ready: true, next: 'none', list: list.sort((a, b) => collator.compare(normText(a.classroom), normText(b.classroom)) || collator.compare(a.name, b.name))};
}
