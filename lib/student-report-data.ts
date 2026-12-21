// The rows a student report is made of, read from the school's own tables (and the platform's absence notices), for one child or a whole class
// (docs/STUDENT-REPORT.md). The rules are in student-report-card.ts; this file only asks the database and hands over rows.
//
// A parent's copy is asked for without the free-text columns: the details and the action of a case never leave the database for a parent, they are
// not merely left out of the answer.
import {addDays} from './school-calendar.ts';
import {buildStudentReport} from './student-report-card.ts';
import type {Audience, ReportAttendanceRow, ReportCaseRow, ReportNoticeRow, StudentReportCard, Text} from './student-report-card.ts';
import {CARD_LIMITS} from './student-report-query.ts';

export type ReportStudent = {id: string; name: string; grade: string; classroom: string};
export type ReportWindow = {period: {kind: string; from: string; to: string; label: Text}; previous: {from: string; to: string; label: Text} | null};
export type ReportSchoolText = {school: string; deputy: string; principal: string};

/** The school's name and the two people who sign the report, from its own settings (the platform's name for the school when none is set). */
export async function reportSchoolText(tenant: D1Database, platformName: string): Promise<ReportSchoolText> {
  const rows = (await tenant.prepare("SELECT id, value FROM settings WHERE id IN ('school', 'deputy', 'principal')").all<{id: string; value: string}>()).results;
  const by = Object.fromEntries(rows.map((row) => [row.id, String(row.value ?? '').trim()]));
  return {school: by.school || platformName, deputy: by.deputy || '', principal: by.principal || ''};
}

/** The reports of these students for one period. At most `CARD_LIMITS.classStudents` at a time. */
export async function loadStudentCards(input: {
  tenant: D1Database; platform: D1Database; schoolId: string; audience: Audience; students: readonly ReportStudent[];
  window: ReportWindow; text: ReportSchoolText; now: Date;
}): Promise<StudentReportCard[]> {
  const {tenant, platform, schoolId, audience, students, window, text, now} = input;
  if (!students.length) return [];
  const ids = JSON.stringify(students.map((student) => student.id));
  const from = window.previous && window.previous.from < window.period.from ? window.previous.from : window.period.from;
  const to = window.period.to;
  // `occurred_at` is a UTC instant; a Riyadh day is three hours ahead, so the read is a day wider on each side and the report cuts it exactly.
  const lower = addDays(from, -1);
  const upper = addDays(to, 2);
  const free = audience === 'staff';

  const [attendance, cases, notices] = await Promise.all([
    tenant.prepare(
      `SELECT a.student_id AS studentId, a.date AS date, a.status AS status, ${free ? 'a.notes' : "''"} AS notes
         FROM attendance a JOIN attendance_rounds r ON r.id = a.round_id
        WHERE r.completed = 1 AND a.date >= ? AND a.date <= ? AND a.student_id IN (SELECT value FROM json_each(?)) LIMIT ?`,
    ).bind(from, to, ids, CARD_LIMITS.rows * students.length).all<ReportAttendanceRow & {studentId: string}>(),
    tenant.prepare(
      `SELECT id, student_id AS studentId, type, occurred_at AS occurredAt, extra, ${free ? 'details' : "''"} AS details, ${free ? 'action' : "''"} AS action
         FROM cases WHERE deleted_at = '' AND occurred_at >= ? AND occurred_at < ? AND student_id IN (SELECT value FROM json_each(?)) LIMIT ?`,
    ).bind(lower, upper, ids, CARD_LIMITS.rows * students.length).all<ReportCaseRow & {studentId: string}>(),
    platform.prepare(
      `SELECT student_id AS studentId, from_day, to_day, kind, status FROM khotwa_absence_notices
        WHERE school_id = ? AND status = 'active' AND to_day >= ? AND from_day <= ? AND student_id IN (SELECT value FROM json_each(?)) LIMIT ?`,
    ).bind(schoolId, from, to, ids, CARD_LIMITS.rows * students.length).all<ReportNoticeRow & {studentId: string}>(),
  ]);

  const group = <T extends {studentId: string}>(rows: readonly T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) { const list = map.get(row.studentId); if (list) list.push(row); else map.set(row.studentId, [row]); }
    return map;
  };
  const attendanceBy = group(attendance.results), casesBy = group(cases.results), noticesBy = group(notices.results);
  return students.map((student) => buildStudentReport({
    audience, school: text.school, student: {name: student.name, grade: student.grade, classroom: student.classroom},
    period: window.period, previous: window.previous, now,
    attendance: attendanceBy.get(student.id) ?? [], cases: casesBy.get(student.id) ?? [], notices: noticesBy.get(student.id) ?? [],
    signatures: {deputy: text.deputy, principal: text.principal},
  }));
}
