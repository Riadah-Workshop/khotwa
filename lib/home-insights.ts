// What the Student Affairs home page says about today: how far the day's attendance has got, how the last
// school days compare, what needs the agent next, and how far along the day is. Pure functions over the records
// the page already holds, so every number is checked by scripts/test-home-insights.mjs and nothing here reads
// the network or the clock (the caller gives the time).
import {sortStudents} from './student-import.ts';

export type Language = 'ar' | 'en';
export type Text = {ar: string; en: string};
export const pick = (text: Text, language: Language): string => text[language];

export type StudentLite = {id: string; grade: string; classroom: string; active: number};
export type RecordLite = {studentId: string; roundId: string; date: string; status: string};
export type RoundLite = {id: string; date: string; grade: string; classroom: string; completed: number};
export type CaseLite = {occurredAt: string; followStatus: string; deletedAt?: string};
export type FollowLite = {studentId: string; status: string; contactStatus: string};

/** Friday and Saturday are the weekend. A date that is not a real day is never a school day. */
export function isSchoolDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return false;
  const weekday = date.getUTCDay();
  return weekday !== 5 && weekday !== 6;
}

export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** The day and the minutes since midnight in Riyadh (UTC+3, no daylight saving) for an instant. */
export function riyadhClock(instant: Date): {day: string; minutes: number} {
  const shifted = new Date(instant.getTime() + 3 * 3600_000);
  return {day: shifted.toISOString().slice(0, 10), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes()};
}

/** "07:15" to minutes after midnight; anything else gives the fallback. */
export function minutesOf(time: string | undefined, fallback: number): number {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((time || '').trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : fallback;
}

export type ClassRow = {key: string; grade: string; classroom: string; students: number};
export const classKey = (grade: string, classroom: string): string => JSON.stringify([grade, classroom]);

/** Every class that has at least one active student, in the order a school lists them. */
export function classesOf(students: readonly StudentLite[]): ClassRow[] {
  const counts = new Map<string, ClassRow>();
  for (const s of students) {
    if (!s.active) continue;
    const key = classKey(s.grade, s.classroom);
    const row = counts.get(key);
    if (row) row.students += 1;
    else counts.set(key, {key, grade: s.grade, classroom: s.classroom, students: 1});
  }
  return sortStudents([...counts.values()].map((c) => ({...c, name: ''})))
    .map(({key, grade, classroom, students: n}) => ({key, grade, classroom, students: n}));
}

/** The rounds an agent has finished (saved and approved) for a day, by class. */
function doneRounds(rounds: readonly RoundLite[], day: string): Map<string, RoundLite> {
  const done = new Map<string, RoundLite>();
  for (const r of rounds) if (r.completed && r.date === day) done.set(classKey(r.grade, r.classroom), r);
  return done;
}

export type Counts = {present: number; late: number; absent: number};
const empty = (): Counts => ({present: 0, late: 0, absent: 0});
const addStatus = (counts: Counts, status: string): void => {
  if (status === 'present' || status === 'late' || status === 'absent') counts[status] += 1;
};

export type DayTotals = Counts & {date: string; recorded: number; classes: number; attendanceRate: number | null; absenceRate: number | null};

function tally(date: string, counts: Counts, classes: number): DayTotals {
  const recorded = counts.present + counts.late + counts.absent;
  const rate = (n: number): number | null => (recorded ? Math.round((n / recorded) * 1000) / 10 : null);
  return {date, ...counts, recorded, classes, attendanceRate: rate(counts.present + counts.late), absenceRate: rate(counts.absent)};
}

/** What was recorded on one day: only finished rounds count, and a student not marked yet is not counted at all. */
export function dayTotals(records: readonly RecordLite[], rounds: readonly RoundLite[], day: string): DayTotals {
  const done = new Set([...doneRounds(rounds, day).values()].map((r) => r.id));
  const counts = empty();
  for (const r of records) if (r.date === day && done.has(r.roundId)) addStatus(counts, r.status);
  return tally(day, counts, done.size);
}

/** Totals for each school day that has a finished round, up to and including `today`, newest last. */
export function recentDays(records: readonly RecordLite[], rounds: readonly RoundLite[], today: string, count = 7): DayTotals[] {
  const days = [...new Set(rounds.filter((r) => r.completed && r.date <= today && isSchoolDay(r.date)).map((r) => r.date))].sort().slice(-count);
  const doneByDay = new Map<string, Set<string>>();
  for (const day of days) doneByDay.set(day, new Set([...doneRounds(rounds, day).values()].map((r) => r.id)));
  const counts = new Map<string, Counts>(days.map((d) => [d, empty()]));
  for (const r of records) {
    const wanted = doneByDay.get(r.date);
    if (wanted?.has(r.roundId)) addStatus(counts.get(r.date)!, r.status);
  }
  return days.map((d) => tally(d, counts.get(d)!, doneByDay.get(d)!.size));
}

export type ClassState = ClassRow & Counts & {recorded: boolean};

/** The class board for a day: every class, whether its round is finished, and what it recorded. */
export function classBoard(students: readonly StudentLite[], records: readonly RecordLite[], rounds: readonly RoundLite[], day: string): ClassState[] {
  const done = doneRounds(rounds, day);
  const byRound = new Map<string, Counts>();
  for (const r of done.values()) byRound.set(r.id, empty());
  for (const r of records) {
    const counts = r.date === day ? byRound.get(r.roundId) : undefined;
    if (counts) addStatus(counts, r.status);
  }
  return classesOf(students).map((row) => {
    const round = done.get(row.key);
    const counts = round ? byRound.get(round.id)! : empty();
    return {...row, ...counts, recorded: !!round};
  });
}

/**
 * How many school days in a row every class was recorded, counting back from today (or from the last school day while
 * today is not finished: the day is never held against the agent before it ends). A school day nobody recorded at all is taken
 * to be a holiday and skipped, so a public holiday does not end the run; a day with some classes missing does.
 */
export function recordingStreak(students: readonly StudentLite[], rounds: readonly RoundLite[], today: string, lookBack = 90): number {
  const classes = classesOf(students);
  if (!classes.length) return 0;
  const withRounds = new Set(rounds.filter((r) => r.completed).map((r) => r.date));
  let streak = 0;
  let day = today;
  for (let step = 0; step <= lookBack; step++, day = addDays(day, -1)) {
    if (!isSchoolDay(day)) continue;
    const done = doneRounds(rounds, day);
    const complete = classes.every((c) => done.has(c.key));
    if (complete) { streak += 1; continue; }
    if (day === today) continue; // today is still in progress
    if (!withRounds.has(day)) continue; // nobody recorded: a holiday
    break;
  }
  return streak;
}

export type AbsenceRun = {studentId: string; run: number; since: string; last: string};

/**
 * Students absent on every recorded school day up to the latest one, at least `minRun` of them. Weekends and days nobody was
 * recorded are not days; a student marked present or late on a recorded day ends the run; a student not marked on a day
 * where his class was recorded is not counted as absent.
 */
export function currentAbsenceRuns(students: readonly StudentLite[], records: readonly RecordLite[], rounds: readonly RoundLite[], today: string, minRun = 3): AbsenceRun[] {
  const days = [...new Set(rounds.filter((r) => r.completed && r.date <= today && isSchoolDay(r.date)).map((r) => r.date))].sort().reverse().slice(0, 30);
  if (!days.length) return [];
  const finished = new Set(rounds.filter((r) => r.completed).map((r) => r.id));
  const wanted = new Set(days);
  const status = new Map<string, string>();
  for (const r of records) if (wanted.has(r.date) && finished.has(r.roundId) && r.status !== 'unmarked') status.set(`${r.studentId}|${r.date}`, r.status);
  const out: AbsenceRun[] = [];
  for (const s of students) {
    if (!s.active) continue;
    let run = 0;
    let since = '';
    for (const day of days) {
      const state = status.get(`${s.id}|${day}`);
      if (state === 'absent') { run += 1; since = day; } else if (state === undefined) { continue; } else break;
    }
    if (run >= minRun) out.push({studentId: s.id, run, since, last: days[0]});
  }
  return out.sort((a, b) => b.run - a.run || a.studentId.localeCompare(b.studentId));
}

/** A run still needs the agent when nobody has opened a follow-up for the student or the follow-up has made no contact yet. */
export function needsAction(run: AbsenceRun, follows: readonly FollowLite[]): boolean {
  const follow = follows.find((f) => f.studentId === run.studentId);
  return !follow || (follow.status !== 'done' && follow.contactStatus === 'none');
}

/** Open cases whose date is more than `days` days before today. */
export function staleCases(cases: readonly CaseLite[], today: string, days = 3): number {
  const limit = addDays(today, -days);
  return cases.filter((c) => !c.deletedAt && c.followStatus === 'open' && riyadhClock(new Date(c.occurredAt)).day <= limit).length;
}

export type Severity = 'urgent' | 'attention' | 'info' | 'good';
/** The most serious level in a list ("good" when the list is empty). */
export function topSeverity(levels: readonly Severity[]): Severity {
  return levels.reduce<Severity>((top, level) => (SEVERITY_ORDER[level] < SEVERITY_ORDER[top] ? level : top), 'good');
}

export type Alert = {id: string; severity: Severity; count: number; title: Text; detail: Text; page: string; action: Text};
export const SEVERITY_ORDER: Record<Severity, number> = {urgent: 0, attention: 1, info: 2, good: 3};
export const SEVERITY_TEXT: Record<Severity, Text> = {
  urgent: {ar: 'عاجل', en: 'Urgent'},
  attention: {ar: 'يحتاج انتباهك', en: 'Needs attention'},
  info: {ar: 'للعلم', en: 'For your information'},
  good: {ar: 'ممتاز', en: 'All good'},
};

export type AlertInput = {
  day: string; minutes: number; schoolStart: number;
  board: readonly ClassState[]; actionRuns: readonly AbsenceRun[]; staleOpenCases: number;
  leavePending: number; messages: number; visitors: number;
};

const listClasses = (classes: readonly ClassRow[], language: Language): string => {
  const labels = classes.slice(0, 3).map((c) => `${c.grade} / ${c.classroom}`);
  const more = classes.length - labels.length;
  const joiner = language === 'ar' ? '، ' : ', ';
  return labels.join(joiner) + (more > 0 ? (language === 'ar' ? ` و${more} أخرى` : ` and ${more} more`) : '');
};

/** What needs the agent now, most urgent first, then in the order the work is done in. A quiet day gives one positive note instead of an empty list. */
export function buildAlerts(input: AlertInput): Alert[] {
  const alerts: Alert[] = [];
  const schoolDay = isSchoolDay(input.day);
  const missing = schoolDay ? input.board.filter((c) => !c.recorded) : [];
  if (missing.length) {
    const severity: Severity = input.minutes < input.schoolStart ? 'info' : input.minutes < input.schoolStart + 90 ? 'attention' : 'urgent';
    alerts.push({
      id: 'classes-missing', severity, count: missing.length, page: 'attendance',
      title: {ar: `${missing.length} ${missing.length === 1 ? 'فصل' : 'فصول'} بانتظار حصر الغياب`, en: `${missing.length} ${missing.length === 1 ? 'class' : 'classes'} waiting for attendance`},
      detail: {ar: listClasses(missing, 'ar'), en: listClasses(missing, 'en')},
      action: {ar: 'افتح الحصر', en: 'Open attendance'},
    });
  }
  if (input.actionRuns.length) {
    const longest = Math.max(...input.actionRuns.map((r) => r.run));
    alerts.push({
      id: 'absence-runs', severity: longest >= 5 ? 'urgent' : 'attention', count: input.actionRuns.length, page: 'repeated-absence',
      title: {ar: `${input.actionRuns.length} ${input.actionRuns.length === 1 ? 'طالب' : 'طلاب'} غائبون ٣ أيام دراسية متتالية فأكثر`, en: `${input.actionRuns.length} ${input.actionRuns.length === 1 ? 'student' : 'students'} absent 3 school days in a row or more`},
      detail: {ar: `أطولهم ${longest} ${longest === 1 ? 'يوم' : 'أيام'} ولم يبدأ التواصل مع أولياء أمورهم`, en: `The longest is ${longest} days and their guardians have not been contacted yet`},
      action: {ar: 'افتح المتابعة', en: 'Open follow-up'},
    });
  }
  if (input.leavePending > 0) alerts.push({
    id: 'leave', severity: 'attention', count: input.leavePending, page: 'leave-requests',
    title: {ar: `${input.leavePending} ${input.leavePending === 1 ? 'طلب استئذان' : 'طلبات استئذان'} بانتظار ردك`, en: `${input.leavePending} leave ${input.leavePending === 1 ? 'request' : 'requests'} waiting for your answer`},
    detail: {ar: 'ولي الأمر ينتظر الموافقة أو الاعتذار', en: 'The parent is waiting for an approval or a decline'},
    action: {ar: 'افتح الطلبات', en: 'Open requests'},
  });
  if (input.staleOpenCases > 0) alerts.push({
    id: 'stale-cases', severity: 'attention', count: input.staleOpenCases, page: 'follow',
    title: {ar: `${input.staleOpenCases} ${input.staleOpenCases === 1 ? 'حالة مفتوحة' : 'حالات مفتوحة'} منذ أكثر من ٣ أيام`, en: `${input.staleOpenCases} open ${input.staleOpenCases === 1 ? 'case' : 'cases'} for more than 3 days`},
    detail: {ar: 'راجعها وأغلق ما تم أو دوّن الإجراء التالي', en: 'Review them and close what is done, or note the next step'},
    action: {ar: 'افتح المتابعة', en: 'Open follow-up'},
  });
  if (input.messages > 0) alerts.push({
    id: 'messages', severity: 'info', count: input.messages, page: 'messages',
    title: {ar: `${input.messages} ${input.messages === 1 ? 'رسالة' : 'رسائل'} من أولياء الأمور`, en: `${input.messages} ${input.messages === 1 ? 'message' : 'messages'} from parents`},
    detail: {ar: 'لم يتم الرد عليها بعد', en: 'Not answered yet'},
    action: {ar: 'افتح الرسائل', en: 'Open messages'},
  });
  if (input.visitors > 0) alerts.push({
    id: 'visitors', severity: 'info', count: input.visitors, page: 'visitors',
    title: {ar: `${input.visitors} ${input.visitors === 1 ? 'زائر' : 'زوار'} بانتظار الاستقبال`, en: `${input.visitors} ${input.visitors === 1 ? 'visitor' : 'visitors'} waiting`},
    detail: {ar: 'سجّلوا زيارتهم من بوابة الزوار', en: 'They registered through the visitor portal'},
    action: {ar: 'افتح الزوار', en: 'Open visitors'},
  });
  if (!alerts.length) alerts.push({
    id: 'all-good', severity: 'good', count: 0, page: 'attendance',
    title: {ar: schoolDay ? 'كل شيء تحت السيطرة' : 'عطلة نهاية الأسبوع', en: schoolDay ? 'Everything is under control' : 'It is the weekend'},
    detail: {ar: schoolDay ? 'لا توجد تنبيهات الآن، استمر على هذا الإيقاع' : 'لا حصر اليوم. الأعمال المتأخرة تظهر هنا حين تبدأ الدراسة', en: schoolDay ? 'No alerts right now. Keep it up' : 'No attendance today. Anything overdue shows here when school starts'},
    action: {ar: 'افتح الحصر', en: 'Open attendance'},
  });
  // Most urgent first; inside a level the order above stands (attendance, then long absences, requests, cases, messages, visitors).
  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

export type Goal = {id: 'classes' | 'leave' | 'absence' | 'cases'; done: boolean; fraction: number; label: Text; progress: Text};

/** The day's goals and how far along they are. Each goal is worth the same; the first counts the share of classes recorded. */
export function dayGoals(input: {day: string; board: readonly ClassState[]; leavePending: number; actionRuns: number; staleOpenCases: number}): {goals: Goal[]; percent: number} {
  const goals: Goal[] = [];
  const total = input.board.length;
  const recorded = input.board.filter((c) => c.recorded).length;
  if (isSchoolDay(input.day) && total) goals.push({
    id: 'classes', done: recorded === total, fraction: recorded / total,
    label: {ar: 'حصر جميع الفصول', en: 'Record every class'},
    progress: {ar: `${recorded} من ${total}`, en: `${recorded} of ${total}`},
  });
  goals.push({
    id: 'leave', done: input.leavePending === 0, fraction: input.leavePending === 0 ? 1 : 0,
    label: {ar: 'الرد على طلبات الاستئذان', en: 'Answer leave requests'},
    progress: input.leavePending === 0 ? {ar: 'لا شيء ينتظر', en: 'Nothing waiting'} : {ar: `${input.leavePending} بانتظار الرد`, en: `${input.leavePending} waiting`},
  });
  goals.push({
    id: 'absence', done: input.actionRuns === 0, fraction: input.actionRuns === 0 ? 1 : 0,
    label: {ar: 'التواصل مع أسر الغياب المتصل', en: 'Contact families of long absences'},
    progress: input.actionRuns === 0 ? {ar: 'لا شيء ينتظر', en: 'Nothing waiting'} : {ar: `${input.actionRuns} بانتظار التواصل`, en: `${input.actionRuns} waiting`},
  });
  goals.push({
    id: 'cases', done: input.staleOpenCases === 0, fraction: input.staleOpenCases === 0 ? 1 : 0,
    label: {ar: 'مراجعة الحالات المفتوحة', en: 'Review open cases'},
    progress: input.staleOpenCases === 0 ? {ar: 'لا شيء متأخر', en: 'Nothing overdue'} : {ar: `${input.staleOpenCases} متأخرة`, en: `${input.staleOpenCases} overdue`},
  });
  const percent = Math.round((goals.reduce((sum, g) => sum + g.fraction, 0) / goals.length) * 100);
  return {goals, percent};
}

/** The share present (on time or late) of a class as a percent with one decimal; null for an empty class. */
export function presentShare(total: number, absent: number): number | null {
  return total > 0 ? Math.round(((total - absent) / total) * 1000) / 10 : null;
}

/** The change in a rate from the day before, in points. A tenth of a point or less is "steady". Fewer absences is better. */
export type Move = {points: number | null; direction: 'better' | 'worse' | 'steady' | 'unknown'};
export function absenceMove(days: readonly DayTotals[]): Move {
  const last = days.at(-1);
  const before = days.at(-2);
  if (!last || !before || last.absenceRate === null || before.absenceRate === null) return {points: null, direction: 'unknown'};
  const points = Math.round((last.absenceRate - before.absenceRate) * 10) / 10;
  return {points, direction: Math.abs(points) <= 0.1 ? 'steady' : points < 0 ? 'better' : 'worse'};
}

/** "Good morning" until noon, "good evening" after, with the first word of the agent's name. */
export function greeting(minutes: number, name: string, language: Language): string {
  const first = (name || '').trim().split(/\s+/)[0] || '';
  const morning = minutes < 12 * 60;
  const hello = language === 'ar' ? (morning ? 'صباح الخير' : 'مساء الخير') : morning ? 'Good morning' : 'Good evening';
  return first ? `${hello}${language === 'ar' ? '، ' : ', '}${first}` : hello;
}

/** One sentence on how the day stands, for the top of the page. */
export function dayLine(input: {day: string; board: readonly ClassState[]; alerts: readonly Alert[]}, language: Language): string {
  const urgent = input.alerts.filter((a) => a.severity === 'urgent' || a.severity === 'attention').length;
  const total = input.board.length;
  const recorded = input.board.filter((c) => c.recorded).length;
  if (!isSchoolDay(input.day)) return language === 'ar' ? 'عطلة نهاية الأسبوع. استمتع بوقتك.' : 'It is the weekend. Enjoy the time off.';
  if (!total) return language === 'ar' ? 'أضف الطلاب لتبدأ متابعة الحضور.' : 'Add students to start following attendance.';
  if (recorded === total && !urgent) return language === 'ar' ? 'تم حصر جميع الفصول ولا شيء ينتظرك. عمل رائع.' : 'Every class is recorded and nothing is waiting. Great work.';
  if (urgent) return language === 'ar' ? `${urgent} ${urgent === 1 ? 'أمر' : 'أمور'} تحتاج انتباهك، وتم حصر ${recorded} من ${total} فصلًا.` : `${urgent} ${urgent === 1 ? 'thing needs' : 'things need'} your attention, and ${recorded} of ${total} classes are recorded.`;
  return language === 'ar' ? `تم حصر ${recorded} من ${total} فصلًا حتى الآن.` : `${recorded} of ${total} classes recorded so far.`;
}

export type DayViewInput = {
  students: readonly StudentLite[]; attendance: readonly RecordLite[]; rounds: readonly RoundLite[]; follows: readonly FollowLite[]; cases: readonly CaseLite[];
  day: string; minutes: number; schoolStart: number; leave: number; messages: number; visitors: number;
};

/** Everything the home page and the landing strip say about today, worked out once from the same records. */
export function dayView(input: DayViewInput) {
  const board = classBoard(input.students, input.attendance, input.rounds, input.day);
  const days = recentDays(input.attendance, input.rounds, input.day, 7);
  const runs = currentAbsenceRuns(input.students, input.attendance, input.rounds, input.day).filter((r) => needsAction(r, input.follows));
  const stale = staleCases(input.cases, input.day);
  const alerts = buildAlerts({day: input.day, minutes: input.minutes, schoolStart: input.schoolStart, board, actionRuns: runs, staleOpenCases: stale, leavePending: input.leave, messages: input.messages, visitors: input.visitors});
  const goals = dayGoals({day: input.day, board, leavePending: input.leave, actionRuns: runs.length, staleOpenCases: stale});
  return {
    board, days, runs, stale, alerts, goals,
    today: dayTotals(input.attendance, input.rounds, input.day),
    streak: recordingStreak(input.students, input.rounds, input.day),
    move: absenceMove(days),
    recorded: board.filter((c) => c.recorded).length,
    enrolled: input.students.filter((s) => s.active).length,
  };
}
export type DayView = ReturnType<typeof dayView>;
