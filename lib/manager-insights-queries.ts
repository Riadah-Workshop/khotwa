// The questions behind lib/manager-insights.ts: the monthly counts of the school, and what Student Affairs did in a period. Read only.
// Every task is asked on its own and a failure leaves that task out, so a school whose database lacks a table still gets the rest.
import {buildMonthly, buildTasks, monthsEnding, previousPeriod} from './manager-insights';
import type {MonthRow, TaskCount, TaskKey, TaskRow} from './manager-insights';

export const MONTHS_SHOWN = 6;

type Counted = {n: number | null; d: number | null};

/** The calendar months of the school, each against the month before it (`today` is the Riyadh day). */
export async function loadMonthly(db: D1Database, to: string, today: string): Promise<MonthRow[]> {
  const months = monthsEnding(to, MONTHS_SHOWN + 1);
  if (months.length < 2) return [];
  const [first, last] = [months[0], months[months.length - 1]];
  const [caseRows, attendanceRows] = await Promise.all([
    db.prepare("SELECT substr(occurred_at,1,7) AS month, COUNT(*) AS value FROM cases WHERE deleted_at='' AND substr(occurred_at,1,7) BETWEEN ? AND ? GROUP BY substr(occurred_at,1,7)")
      .bind(first, last).all<{month: string; value: number}>(),
    db.prepare('SELECT substr(date,1,7) AS month, status, COUNT(*) AS value FROM attendance WHERE substr(date,1,7) BETWEEN ? AND ? GROUP BY substr(date,1,7), status')
      .bind(first, last).all<{month: string; status: string; value: number}>(),
  ]);
  const cases: Record<string, number> = {};
  for (const row of caseRows.results) cases[row.month] = row.value;
  const attendance: Record<string, {present: number; late: number; absent: number}> = {};
  for (const row of attendanceRows.results) {
    const entry = (attendance[row.month] ??= {present: 0, late: 0, absent: 0});
    if (row.status === 'present' || row.status === 'late' || row.status === 'absent') entry[row.status] += row.value;
  }
  // The running month is compared with the same days of the month before it.
  let previousToDate: number | null = null;
  if (last === today.slice(0, 7) && months.length >= 2) {
    const day = Number(today.slice(8, 10));
    const row = await db.prepare("SELECT COUNT(*) AS n FROM cases WHERE deleted_at='' AND substr(occurred_at,1,7) = ? AND CAST(substr(occurred_at,9,2) AS INTEGER) <= ?")
      .bind(months[months.length - 2], day).first<{n: number}>().catch(() => null);
    previousToDate = row ? row.n : null;
  }
  return buildMonthly(months, cases, attendance, today, previousToDate);
}

type Ask = (from: string, to: string) => Promise<Counted | null>;

/** The whole of `table` rows in the period and how many of them were dealt with (a SQL condition), asked of one database. */
function counted(db: D1Database, table: string, dateExpr: string, doneExpr: string | null, where = '', binds: unknown[] = []): Ask {
  const done = doneExpr ? `COALESCE(SUM(CASE WHEN ${doneExpr} THEN 1 ELSE 0 END), 0)` : 'NULL';
  const sql = `SELECT COUNT(*) AS n, ${done} AS d FROM ${table} WHERE ${where ? where + ' AND ' : ''}${dateExpr} BETWEEN ? AND ?`;
  return (from, to) => db.prepare(sql).bind(...binds, from, to).first<Counted>().catch(() => null);
}

/** What Student Affairs did in the period, and in the period of the same length before it, task by task. */
export async function loadStudentAffairs(db: D1Database, global: D1Database, schoolId: string, from: string, to: string): Promise<{period: {from: string; to: string}; previous: {from: string; to: string}; tasks: TaskRow[]}> {
  const previous = previousPeriod(from, to);
  const day = (column: string) => `substr(${column},1,10)`;
  const asks: Array<[TaskKey, Ask]> = [
    ['cases', counted(db, 'cases', day('occurred_at'), null, "deleted_at=''")],
    ['followups', counted(db, 'cases', day('occurred_at'), "follow_status='done'", "deleted_at='' AND follow_status IN ('open','done')")],
    ['parentNotices', counted(db, 'cases c', day('c.occurred_at'), "EXISTS(SELECT 1 FROM contacts k WHERE k.case_id=c.id AND k.status='sent')", "c.deleted_at=''")],
    ['rounds', counted(db, 'attendance_rounds', 'date', 'completed=1')],
    ['absenceFollowups', counted(db, 'absence_followups', day('updated_at'), "status='done'")],
    ['tasks', counted(db, 'school_tasks', 'due_date', "status='done'")],
    ['activities', counted(db, 'school_trips', 'event_date', "execution_status='completed'")],
    ['consents', counted(db, 'school_trip_students s', "(SELECT t.event_date FROM school_trips t WHERE t.id=s.trip_id)", "s.response<>'pending'")],
    ['papers', counted(db, 'platform_papers', day('delivered_at'), 'returned=1')],
    ['leave', counted(global, 'khotwa_leave_requests', day('created_at'), "status<>'pending'", 'school_id = ?', [schoolId])],
    ['absenceNotices', counted(global, 'khotwa_absence_notices', day('created_at'), "seen_at<>''", 'school_id = ?', [schoolId])],
    ['complaints', counted(global, 'khotwa_complaints', day('created_at'), "status IN ('answered','closed')", 'school_id = ?', [schoolId])],
    ['familyNotes', counted(global, 'khotwa_parent_notes', day('updated_at'), "seen_at<>''", 'school_id = ?', [schoolId])],
  ];
  const [now, before] = await Promise.all(
    [[from, to], [previous.from, previous.to]].map(async ([start, end]) => {
      const found = await Promise.all(asks.map(async ([key, ask]) => ({key, row: await ask(start, end)})));
      // A task that failed (no such table) is left out, not shown as zero.
      return found.flatMap(({key, row}): TaskCount[] => (row === null ? [] : [{key, total: row.n ?? 0, done: row.d === null ? null : row.d ?? 0}]));
    }),
  );
  return {period: {from, to}, previous, tasks: buildTasks(now, before)};
}
