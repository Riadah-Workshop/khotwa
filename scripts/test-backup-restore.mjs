// Restoring a backup file into one school from the administrator console (docs/BACKUP-RESTORE.md).
//   1. The rules: reading a file strictly, cutting it into requests, matching students, comparing rows
//   2. The schema: the sections cover exactly what the backup download writes, with the foreign keys and unique rules of the real tables
//   3. The route, through the real gateway on a real database: an exact copy, a school that already has students, conflicts, resuming,
//      the refusals, and one school never touching another
// Everything here is invented data. A real backup file may be run through the same steps by hand: KHOTWA_REAL_BACKUP=/path/file.json node scripts/test-backup-restore.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {SCHOOL_TABLES} from '../lib/school-sql.ts';
import {createHarness} from './support/school-harness.mjs';
import {
  BACKUP_FORMAT, RESTORE_LIMITS, SECTIONS, SECTION_BY_KEY, addChecks, camelOf, columnMap, diffRow, emptyCheck, isComplete, isFill, keyOfStudent, mapRow, matchStudents, parseBackup,
  planChunks, requestBody, splitRows, studentColumns, sweep,
} from '../lib/backup-restore.ts';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = (name, fn) => Promise.resolve(fn()).then(() => { checks += 1; }, (error) => { error.message = `${name}: ${error.message}`; throw error; });

// ---- Invented backup ------------------------------------------------------------------------------------------------------------------

const T = '2026-11-20T08:00:00.000Z';
/** A backup in the shape the download writes. `p` keeps the ids of one backup apart from every other. */
function backup(p, {plainSettings = false, distinct = false} = {}) {
  const s = (n, name, grade, classroom, more = {}) => ({id: `${p}-s${n}`, name: distinct ? `${name} ${p}` : name, grade, classroom, guardian: `ولي ${n}`, phone: `05000000${n}`, notes: n === 1 ? 'سطر 1\nسطر "2" — 🙂 \\ \' ; DROP TABLE students; --' : '', active: 1, createdAt: T, updatedAt: T, ...more});
  const students = [s(1, 'أحمد خالد', 'الرابع', 'أ'), s(2, 'ليلى ناصر', 'الخامس', 'ب'), s(3, 'سارة علي', 'الخامس', 'ب'), s(4, 'سارة علي', 'الخامس', 'ب'), s(5, 'عمر يوسف', 'السادس', 'أ', {active: 0})];
  const c = (n, studentN, more = {}) => ({id: `${p}-c${n}`, studentId: `${p}-s${studentN}`, type: 'سلوك', occurredAt: T, details: `تفاصيل ${n} “اقتباس”`, action: 'إجراء', actor: 'الوكيل', actorId: 'u1', followStatus: 'open', outcome: '', createdAt: T, extra: '{"a":1,"b":[1,2]}', revision: 3, updatedAt: T, updatedBy: 'الوكيل', deletedAt: '', deletedBy: '', ...more});
  const data = {
    format: BACKUP_FORMAT, exportedAt: T, students,
    cases: [c(1, 1), c(2, 2, {deletedAt: T, deletedBy: 'المدير'})],
    contacts: [{id: `${p}-ct1`, caseId: `${p}-c1`, studentId: `${p}-s1`, status: 'done', message: 'تم الاتصال', actor: 'الوكيل', actorId: 'u1', createdAt: T}],
    followups: [{id: `${p}-f1`, caseId: `${p}-c1`, status: 'open', outcome: '', actor: 'الوكيل', createdAt: T}],
    attendance: [
      {id: `${p}-a1`, roundId: `${p}-rd1`, studentId: `${p}-s1`, date: '2026-11-18', name: 'أحمد خالد', grade: 'الرابع', classroom: 'أ', status: 'absent', notes: '', actor: 'الوكيل', actorId: 'u1', updatedAt: T},
      {id: `${p}-a2`, roundId: `${p}-rd1`, studentId: `${p}-s2`, date: '2026-11-18', name: 'ليلى ناصر', grade: 'الخامس', classroom: 'ب', status: 'present', notes: 'ملاحظة', actor: 'الوكيل', actorId: 'u1', updatedAt: T},
    ],
    attendanceRounds: [{id: `${p}-rd1`, date: '2026-11-18', grade: 'الرابع', classroom: 'أ', revision: 2, total: 2, actor: 'الوكيل', actorId: 'u1', savedAt: T, commitToken: `${p}-tok`, completed: 1}],
    attendanceAudit: [{id: `${p}-au1`, roundId: `${p}-rd1`, revision: 2, actor: 'الوكيل', actorId: 'u1', savedAt: T, summary: '{"present":1,"absent":1}'}],
    absenceFollowups: [{studentId: `${p}-s2`, status: 'open', totalCount: 4, lastAbsent: '2026-11-18', contactStatus: '', notes: '', actor: 'الوكيل', updatedAt: T}],
    absenceEvents: [{id: `${p}-e1`, studentId: `${p}-s2`, kind: 'call', notes: 'اتصال', actor: 'الوكيل', createdAt: T}],
    caseRevisions: [{id: `${p}-r1`, caseId: `${p}-c1`, revision: 2, operation: 'update', snapshot: JSON.stringify({id: `${p}-c1`, details: 'قبل "التعديل"', n: 1.5}), actor: 'الوكيل', actorId: 'u1', createdAt: T}],
    studentFamilies: [{studentId: `${p}-s3`, familyId: `${p}-fam`, actor: 'الوكيل', updatedAt: T}, {studentId: `${p}-s4`, familyId: `${p}-fam`, actor: 'الوكيل', updatedAt: T}],
    schoolTrips: [{id: `${p}-t1`, title: 'رحلة', destination: 'متحف', eventDate: '2026-12-01', meetingTime: '07:00', returnTime: '12:00', supervisor: 'أ. سامي', details: '', status: 'open', revision: 1, createdAt: T, actor: 'الوكيل', kind: 'trip', goal: '', executionStatus: 'planning', actualDate: '', results: '', teacherNotes: '', completedAt: '', completedBy: '', activityToken: '', departureTime: ''}],
    schoolTripStudents: [{id: `${p}-ts1`, tripId: `${p}-t1`, studentId: `${p}-s2`, name: 'ليلى ناصر', grade: 'الخامس', classroom: 'ب', phone: '', response: 'pending', source: '', notes: '', recordedAt: '', actor: '', revision: 1, participation: 'pending', participationAt: '', participationBy: ''}],
    schoolTasks: [
      {id: `${p}-tk1`, studentId: `${p}-s1`, caseId: `${p}-c1`, title: 'مهمة', dueDate: '2026-12-02', responsible: '', notes: '', status: 'open', outcome: '', revision: 1, createdAt: T, updatedAt: T, actor: 'الوكيل'},
      {id: `${p}-tk2`, studentId: null, caseId: null, title: 'مهمة عامة', dueDate: '2026-12-03', responsible: '', notes: '', status: 'open', outcome: '', revision: 1, createdAt: T, updatedAt: T, actor: 'الوكيل'},
    ],
    schoolEvidence: [
      {id: `${p}-ev1`, studentId: `${p}-s1`, title: 'شاهد', domain: 'سلوك', evidenceDate: '2026-11-10', notes: '', url: '', fileKey: `evidence/${p}-ev1/file1`, fileName: 'a.pdf', mime: 'application/pdf', size: 68262, archived: 0, revision: 1, createdAt: T, actor: 'الوكيل', caseId: `${p}-c1`, tripId: null},
      {id: `${p}-ev2`, studentId: null, title: 'شاهد بلا ملف', domain: 'سلوك', evidenceDate: '2026-11-11', notes: '', url: 'https://example.com/x', fileKey: '', fileName: '', mime: '', size: 0, archived: 0, revision: 1, createdAt: T, actor: 'الوكيل', caseId: null, tripId: null},
      {id: `${p}-ev3`, studentId: null, title: 'شاهد ملفه غير موجود', domain: 'سلوك', evidenceDate: '2026-11-12', notes: '', url: '', fileKey: `evidence/${p}-ev3/gone`, fileName: 'b.pdf', mime: 'application/pdf', size: 10, archived: 0, revision: 1, createdAt: T, actor: 'الوكيل', caseId: null, tripId: null},
    ],
    deskClosures: [{id: `${p}-dc1`, taskId: `${p}-task`, version: '1', kind: 'case', recordId: `${p}-c1`, outcome: 'done', actor: 'الوكيل', createdAt: T}],
    studentMovements: [{id: `${p}-mv1`, payload: '{"x":1}', revision: 1, updatedAt: T, actor: 'الوكيل'}],
    studentCare: [{studentId: `${p}-s1`, healthNotes: 'ملاحظة صحية', familyNotes: '', economicNotes: '', learningNotes: '', generalNotes: '', emergencyName: 'والد', emergencyRelationship: 'أب', emergencyPhone: '0500000000', sourceNotes: '', revision: 1, updatedAt: T, actor: 'الوكيل'}],
    careIntake: [{id: `${p}-ci1`, sourceKey: `${p}-key1`, sourceName: 'أحمد خالد', sourceGrade: 'الرابع', sourceClassroom: 'أ', sourceRef: '1', data: '{"k":"v"}', studentId: `${p}-s1`, status: 'linked', reason: '', revision: 1, linkToken: '', createdAt: T, actor: 'الوكيل'}],
  };
  const name = (key) => (plainSettings ? key : `${p}-${key}`);
  data.settings = {[name('school')]: 'مدرسة اختبار', [name('deputy')]: 'وكيل', [name('student_affairs_evaluation_v1')]: JSON.stringify({indicators: [{id: '1', notes: 'ملاحظة "مهمة"\nسطر ثان'}]})};
  return data;
}
const parseOk = (data) => { const r = parseBackup(JSON.stringify(data)); assert.ok(r.ok, JSON.stringify(r.problems)); return r.file; };
const problemsOf = (data) => { const r = parseBackup(typeof data === 'string' ? data : JSON.stringify(data)); assert.equal(r.ok, false); return r.problems; };
const codes = (problems) => problems.map((p) => p.code);

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('a good file is read as it is: every section, the settings as rows, nothing changed or dropped', () => {
  const data = backup('r1');
  const file = parseOk(data);
  assert.equal(file.exportedAt, T);
  assert.equal(file.sections.students.length, 5);
  assert.deepEqual(file.sections.settings.map((row) => row.id), ['r1-school', 'r1-deputy', 'r1-student_affairs_evaluation_v1']);
  assert.equal(file.total, Object.values(file.sections).reduce((n, rows) => n + rows.length, 0));
  assert.deepEqual(file.sections.cases[1], data.cases[1], 'a row is the very row of the file');
  assert.equal(parseBackup(JSON.stringify({...data, schoolTrips: []})).ok, false, 'rows that point at a section that is empty are refused');
  assert.ok(parseBackup(JSON.stringify({format: BACKUP_FORMAT, exportedAt: T, students: backup('r2').students})).ok, 'a file may leave sections out (the care sections are only in a backup made by someone allowed to see them)');
});

await check('a file is refused, with the reason, for anything that is not exactly a backup of this system', () => {
  assert.deepEqual(codes(problemsOf('not json')), ['not_json']);
  for (const text of ['[]', '5', 'null', '"x"']) assert.deepEqual(codes(problemsOf(text)), ['not_object'], text);
  assert.deepEqual(codes(problemsOf({students: []})), ['format']);
  assert.deepEqual(codes(problemsOf({format: 'other-v9', students: []})), ['format']);
  assert.deepEqual(codes(problemsOf({format: BACKUP_FORMAT, exportedAt: T})), ['empty']);
  const base = backup('r3');
  assert.ok(codes(problemsOf({...base, mystery: []})).includes('unknown_section'), 'a section this tool does not know is never dropped silently');
  assert.ok(codes(problemsOf({...base, students: {}})).includes('section_shape'));
  assert.ok(codes(problemsOf({...base, settings: []})).includes('section_shape'));
  assert.ok(codes(problemsOf({...base, students: [...base.students, {...base.students[0], id: 'x', notes: {deep: 1}}]})).includes('row_shape'), 'a value that is not text or a number');
  assert.ok(codes(problemsOf({...base, students: [...base.students, {...base.students[0], id: 'x', active: true}]})).includes('row_shape'), 'a boolean is not a database value');
  assert.ok(codes(problemsOf({...base, students: [...base.students, 5]})).includes('row_shape'));
  for (const bad of ['a\u0000b', 'half \ud800 pair', 'half \udc00 pair']) assert.ok(codes(problemsOf({...base, students: [...base.students, {...base.students[0], id: 'x', notes: bad}]})).includes('row_shape'), 'text the database would change: ' + JSON.stringify(bad));
  assert.ok(parseBackup(JSON.stringify({...base, students: [{...base.students[0], notes: 'pair \ud83d\ude42 ok'}], cases: [], contacts: [], followups: [], attendance: [], attendanceRounds: [], attendanceAudit: [], absenceFollowups: [], absenceEvents: [], caseRevisions: [], studentFamilies: [], schoolTrips: [], schoolTripStudents: [], schoolTasks: [], schoolEvidence: [], deskClosures: [], studentMovements: [], studentCare: [], careIntake: []})).ok, 'a whole pair is fine');
  assert.ok(parseBackup('\ufeff' + JSON.stringify(base)).ok, 'a byte-order mark at the start (added by some editors) is ignored');
  assert.ok(codes(problemsOf({...base, students: [...base.students, {...base.students[0], id: ''}]})).includes('no_id'));
  assert.ok(codes(problemsOf({...base, students: [...base.students, {...base.students[0], id: 7}]})).includes('no_id'));
  assert.ok(codes(problemsOf({...base, students: [...base.students, {...base.students[0]}]})).includes('duplicate'));
  assert.ok(codes(problemsOf({...base, students: [...base.students, {id: 'r3-new', name: 'x', grade: 'g', classroom: 'c'}]})).includes('columns'), 'rows of one section have the same columns');
  assert.ok(codes(problemsOf({...base, cases: [...base.cases, {...base.cases[0], id: 'r3-c9', studentId: 'nobody'}]})).includes('reference'), 'a case of a student that is not in the file');
  assert.ok(codes(problemsOf({...base, contacts: [{...base.contacts[0], caseId: null}]})).includes('reference'), 'a required link may not be empty');
  assert.ok(codes(problemsOf({...base, attendance: [...base.attendance, {...base.attendance[0], id: 'r3-a9'}]})).includes('unique'), 'the same student on the same day twice');
  assert.ok(codes(problemsOf({...base, careIntake: [...base.careIntake, {...base.careIntake[0], id: 'r3-ci9'}]})).includes('unique'));
  const twice = {...base, cases: [...base.cases, ...Array.from({length: 200}, () => ({...base.cases[0]}))]};
  assert.ok(problemsOf(twice).length <= RESTORE_LIMITS.listed, 'the list is capped');
  assert.equal(parseBackup(JSON.stringify(twice)).problemCount, 200, 'but the count is whole');
  const crowd = Array.from({length: RESTORE_LIMITS.group + 1}, (_, i) => ({...base.students[0], id: `r3-crowd${i}`}));
  assert.ok(codes(problemsOf({...base, students: [...base.students, ...crowd]})).includes('same_student'), 'more students with one key than a request may carry together');
  const optional = parseOk({...base, schoolTasks: [{...base.schoolTasks[1]}]});
  assert.equal(optional.sections.schoolTasks[0].caseId, null, 'an optional link may be empty');
});

await check('the file is cut into parts that each fit a request, parents before children, each row once, a matching key never split', () => {
  const file = parseOk(backup('r4'));
  const chunks = planChunks(file);
  const order = SECTIONS.map((section) => section.key);
  const seen = chunks.map((chunk) => order.indexOf(chunk.section));
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b), 'sections in the order they are written');
  assert.equal(chunks[0].section, 'students');
  assert.ok(order.indexOf('students') < order.indexOf('cases') && order.indexOf('cases') < order.indexOf('contacts') && order.indexOf('attendanceRounds') < order.indexOf('attendance'));
  assert.equal(order.at(-1), 'settings');
  assert.equal(chunks.reduce((n, chunk) => n + chunk.rows.length, 0), file.total);
  const big = Array.from({length: 2600}, (_, i) => ({id: `b${i}`, name: `طالب ${i}`, grade: 'الرابع', classroom: 'أ', notes: 'x'.repeat(i % 7 === 0 ? 400 : 5)}));
  const parts = splitRows(big);
  assert.equal(parts.flat().length, 2600);
  for (const part of parts) assert.ok(part.length <= RESTORE_LIMITS.chunkRows && JSON.stringify(part).length <= RESTORE_LIMITS.chunkBytes + 600, 'a part fits');
  const grouped = Array.from({length: 2500}, (_, i) => ({id: `g${i}`, key: `k${Math.floor(i / 3)}`}));
  const groupedParts = splitRows(grouped, (row) => row.key);
  assert.ok(groupedParts.length >= 3);
  for (const part of groupedParts) { assert.equal(part.length % 3 === 0 || part === groupedParts.at(-1), true, 'rows with one key stay together'); assert.ok(part.length <= RESTORE_LIMITS.chunkRows + RESTORE_LIMITS.group); }
  assert.ok(groupedParts[0].length > RESTORE_LIMITS.chunkRows, 'the first part runs on to the end of a group');
  assert.deepEqual(splitRows([{id: 'one', pad: 'y'.repeat(RESTORE_LIMITS.chunkBytes * 2)}]).map((p) => p.length), [1], 'a single big row travels alone');
  const students = Array.from({length: 1500}, (_, i) => ({id: `q${i}`, name: i % 500 === 0 ? 'نفس الاسم' : `طالب ${i}`, grade: 'ا', classroom: 'ب', notes: ''}));
  const twin = planChunks({exportedAt: T, total: 1500, sections: {students}}).filter((chunk) => chunk.section === 'students');
  for (const chunk of twin) assert.ok([0, 3].includes(chunk.rows.filter((r) => r.name === 'نفس الاسم').length), 'the three students with one key are in one part');
});

await check('students are matched only when exactly one school student has the same name, grade and class; anything unclear is added and listed', () => {
  const row = (id, name, grade = 'الرابع', classroom = 'أ') => ({id, name, grade, classroom});
  const target = (id, name, grade = 'الرابع', classroom = 'أ') => ({id, name, grade, classroom});
  const none = new Set();
  const all = (rows) => new Set(rows.map((r) => r.id));
  // spelling does not matter: alef forms, teh marbuta, diacritics, digits
  let rows = [row('f1', 'أحمد  خالد'), row('f2', 'فاطمة'), row('f3', 'محمد', 'الرابع', 'ا')];
  let decisions = matchStudents(rows, none, [target('t1', 'احمد خالد'), target('t2', 'فاطمه'), target('t3', 'محمّد', 'الرابع', 'أ')], all(rows));
  assert.deepEqual(decisions, [{kind: 'mapped', to: 't1'}, {kind: 'mapped', to: 't2'}, {kind: 'mapped', to: 't3'}]);
  // a student with the same id is the same student, whatever the name says
  rows = [row('t9', 'اسم جديد')];
  assert.deepEqual(matchStudents(rows, new Set(['t9']), [target('t9', 'اسم قديم')], all(rows)), [{kind: 'id'}]);
  // two students of the file with one key and one in the school: nobody is matched
  rows = [row('f1', 'سارة'), row('f2', 'سارة')];
  assert.deepEqual(matchStudents(rows, none, [target('t1', 'سارة')], all(rows)), [{kind: 'ambiguous', why: 'several_in_file'}, {kind: 'ambiguous', why: 'several_in_file'}]);
  // one student of the file and two in the school
  rows = [row('f1', 'عمر')];
  assert.deepEqual(matchStudents(rows, none, [target('t1', 'عمر'), target('t2', 'عمر')], all(rows)), [{kind: 'ambiguous', why: 'several_here'}]);
  // no match: added; with the same name in another class it is flagged
  rows = [row('f1', 'ليلى', 'الخامس', 'ب'), row('f2', 'نورة')];
  assert.deepEqual(matchStudents(rows, none, [target('t1', 'ليلى', 'الخامس', 'أ')], all(rows)), [{kind: 'fresh', sameName: {grade: 'الخامس', classroom: 'أ'}}, {kind: 'fresh'}]);
  // a school student that is itself one of the file's (added by an earlier part) is never a match
  rows = [row('f2', 'سارة')];
  assert.deepEqual(matchStudents(rows, none, [target('f1', 'سارة')], new Set(['f1', 'f2'])), [{kind: 'fresh'}]);
  // a row with no name never matches
  rows = [row('f1', '  ')];
  assert.deepEqual(matchStudents(rows, none, [target('t1', '')], all(rows)), [{kind: 'fresh'}]);
  assert.equal(keyOfStudent(row('x', 'أحمد', 'الرابع', 'أ')), keyOfStudent(row('y', 'احمد', 'الرابع', 'ا')));
});

await check('rows are compared exactly (type and value), and a student of the file is replaced by the school’s own only where it was matched', () => {
  assert.deepEqual(diffRow({a: 1, b: 'x', c: null}, {a: 1, b: 'x', c: null, extra: 5}), []);
  assert.deepEqual(diffRow({a: 1, b: 'x', c: null}, {a: 1, b: 'x'}), [], 'a missing value is empty');
  assert.deepEqual(diffRow({a: 1, b: 'x'}, {a: '1', b: 'x '}), ['a', 'b'], 'a text is not a number and a space is a difference');
  assert.deepEqual(diffRow({a: 0, b: ''}, {a: null, b: null}), ['a', 'b'], 'empty text and zero are not null');
  assert.deepEqual(diffRow({a: 1, b: 2}, undefined), ['a', 'b']);
  const cases = SECTION_BY_KEY.get('cases'), care = SECTION_BY_KEY.get('studentCare'), trips = SECTION_BY_KEY.get('schoolTrips');
  assert.deepEqual(studentColumns(cases), ['studentId']);
  assert.deepEqual(studentColumns(care), ['studentId', 'studentId'], 'the link and the key of a row per student');
  assert.deepEqual(studentColumns(trips), []);
  assert.deepEqual(mapRow(cases, {id: 'c', studentId: 's1', details: 's1'}, {s1: 't1'}), {id: 'c', studentId: 't1', details: 's1'}, 'only the student column');
  assert.deepEqual(mapRow(cases, {id: 'c', studentId: 's2'}, {s1: 't1'}), {id: 'c', studentId: 's2'});
  assert.deepEqual(mapRow(care, {studentId: 's1', revision: 1}, {s1: 't1'}), {studentId: 't1', revision: 1}, 'a student’s own row follows the student');
  assert.deepEqual(mapRow(trips, {id: 's1'}, {s1: 't1'}), {id: 's1'});
  assert.deepEqual(mapRow(cases, {id: 'c', studentId: 'toString'}, {}), {id: 'c', studentId: 'toString'}, 'a name from Object is not a student');
  assert.equal(camelOf('student_id'), 'studentId'); assert.equal(camelOf('id'), 'id'); assert.equal(camelOf('actual_date'), 'actualDate');
  assert.equal(columnMap(['id', 'student_id']).get('studentId'), 'student_id');
  assert.equal(isFill(SECTION_BY_KEY.get('settings')), true); assert.equal(isFill(cases), false);
  const total = addChecks(addChecks(emptyCheck('cases', 0), {...emptyCheck('cases', 3), same: 2, missing: 1}), {...emptyCheck('cases', 2), same: 2, issues: [{id: 'x', why: 'differs'}], issueCount: 1});
  assert.deepEqual([total.received, total.same, total.missing, total.issueCount, isComplete(total)], [5, 4, 1, 1, false]);
  assert.equal(isComplete({...emptyCheck('cases', 2), same: 2}), true);
});

// ---- 2. The schema --------------------------------------------------------------------------------------------------------------------

const MIGRATIONS = fs.readdirSync('drizzle').filter((name) => name.endsWith('.sql')).sort();
const reference = new DatabaseSync(':memory:');
for (const file of MIGRATIONS) for (const statement of fs.readFileSync(path.join('drizzle', file), 'utf8').split('--> statement-breakpoint')) if (statement.trim()) reference.exec(statement);
const snake = (name) => name.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

await check('the sections are exactly what the backup download writes, with the real tables’ keys, links and unique rules, in an order the links allow', () => {
  const source = fs.readFileSync('app/api/backup/route.ts', 'utf8');
  const keys = [...source.match(/const KEYS=\[([^\]]*)\]/)[1].matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
  const tables = [...source.match(/const TABLES=\[([^\]]*)\]/)[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.equal(keys.length, tables.length);
  const exported = new Map(keys.map((key, i) => [key, tables[i]]));
  for (const key of ['studentCare', 'careIntake']) assert.ok(source.includes(`'${key}'`), `${key} is written for those allowed to see it`);
  for (const [key, table] of exported) {
    const section = SECTION_BY_KEY.get(key);
    assert.ok(section, `the backup writes ${key}; the restore must know it`);
    assert.equal(section.table, table, key);
  }
  for (const section of SECTIONS.filter((s) => !s.care)) assert.ok(exported.has(section.key), `${section.key} is restored but the backup does not write it`);
  assert.deepEqual(SECTIONS.filter((s) => s.care).map((s) => s.key), ['studentCare', 'careIntake']);
  const order = SECTIONS.map((s) => s.table);
  for (const section of SECTIONS) {
    assert.ok(SCHOOL_TABLES.includes(section.table), `${section.table} is a school table`);
    const info = reference.prepare(`PRAGMA table_info(${section.table})`).all();
    assert.deepEqual(info.filter((c) => c.pk > 0).map((c) => camelOf(c.name)), [section.pk], `${section.key}: the key`);
    const links = reference.prepare(`PRAGMA foreign_key_list(${section.table})`).all().map((fk) => `${camelOf(fk.from)}>${fk.table}`).sort();
    const declared = section.refs.map((ref) => `${ref.column}>${SECTION_BY_KEY.get(ref.to).table}`).sort();
    assert.deepEqual(declared, links, `${section.key}: every link of the table (and no other) is declared`);
    for (const ref of section.refs) {
      assert.ok(order.indexOf(SECTION_BY_KEY.get(ref.to).table) < order.indexOf(section.table), `${section.key} is written after ${ref.to}`);
      const column = info.find((c) => camelOf(c.name) === ref.column);
      assert.equal(!column.notnull, !!ref.optional, `${section.key}.${ref.column}: optional exactly when the column may be empty`);
    }
    const unique = reference.prepare(`PRAGMA index_list(${section.table})`).all().filter((i) => i.unique && i.origin !== 'pk').map((i) => reference.prepare(`PRAGMA index_info(${i.name})`).all().map((c) => camelOf(c.name)).join('+')).sort();
    assert.deepEqual((section.unique ?? []).map((g) => g.join('+')).sort(), unique, `${section.key}: unique rules`);
    assert.equal(!!section.studentPk, section.refs.some((r) => r.to === 'students' && r.column === section.pk), `${section.key}: a row per student`);
  }
  const backupTables = new Set(SECTIONS.map((s) => s.table));
  for (const table of SCHOOL_TABLES) for (const fk of reference.prepare(`PRAGMA foreign_key_list(${table})`).all()) {
    if (backupTables.has(fk.table) && !backupTables.has(table)) assert.equal(table, 'platform_papers', `${table} points at a restored table but is not in the backup (only platform_papers is left out on purpose)`);
  }
  assert.equal(snake('studentId'), 'student_id');
});

// ---- 3. The route -------------------------------------------------------------------------------------------------------------------------

const harness = await createHarness();
try {
  const {sessions, serve, schoolByKey, gate, DB, env} = harness;
  const A = schoolByKey.a, B = schoolByKey.b, MAIN = schoolByKey.default;
  const tbl = (school, name) => (school.id === 'default' ? name : `tenant_${school.id}_${name}`);
  const codeOf = (school) => (school.id === 'default' ? 'MAIN' : `CODE-${school.key}`);
  const global = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const all = async (school, table) => (await global(`SELECT * FROM "${tbl(school, table)}" ORDER BY rowid`)).map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [camelOf(k), v])));
  const countOf = async (school, table) => (await global(`SELECT COUNT(*) AS n FROM "${tbl(school, table)}"`))[0].n;
  /** Everything a school holds, as text: two of these are equal exactly when nothing changed. `without` leaves out the rows one restore added (`table|key`). */
  const everything = async (school, without = new Set()) => JSON.stringify(await Promise.all(SECTIONS.map(async (s) => (await all(school, s.table)).filter((row) => !without.has(`${s.table}|${row[s.pk]}`)))));
  /** The rows a restore of this file adds: all of them, but the students matched with the school's own and the settings the school kept. */
  const addedBy = (file, {map = {}, matched = [], kept = []} = {}) => {
    const added = new Set();
    for (const section of SECTIONS) for (const row of file.sections[section.key] ?? []) {
      if ((section.key === 'students' && matched.includes(row.id)) || (section.key === 'settings' && kept.includes(row.id))) continue;
      added.add(`${section.table}|${mapRow(section, row, map)[section.pk]}`);
    }
    return added;
  };

  const api = (school, cookie = sessions.admin.default) => async (body) => {
    const response = await serve(cookie, '/api/admin/restore', {method: 'POST', body: {schoolId: school.id, ...body}});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (response.status !== 200) throw Object.assign(new Error(json?.error ?? text), {status: response.status, body: json});
    return json;
  };
  const raw = async (school, body, cookie = sessions.admin.default, init = {}) => {
    const response = await serve(cookie, '/api/admin/restore', {method: 'POST', body: {schoolId: school.id, ...body}, ...init});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const fileOf = (file) => ({name: 'نسخة-اختبار.json', exportedAt: file.exportedAt, total: file.total});
  const idsOf = (file) => file.sections.students.map((row) => String(row.id));
  /** The same steps the screen takes: check, begin, write every part, finish, compare again. */
  async function restoreAll(school, file, {code = codeOf(school), map} = {}) {
    const post = api(school), chunks = planChunks(file), fileIds = idsOf(file);
    const checked = await sweep({op: 'check', chunks, fileIds, post});
    const begun = await post({op: 'begin', confirmCode: code, file: fileOf(file)});
    const applied = await sweep({op: 'apply', chunks, fileIds, post, extra: {runId: begun.runId}, map: map ?? checked.map});
    await post({op: 'finish', runId: begun.runId});
    const verified = await sweep({op: 'check', chunks, fileIds, post});
    return {checked, begun, applied, verified, chunks};
  }
  /** Every row of the file is in the school with every column exactly as the file says (the student ids replaced by the school's own where matched). */
  async function assertHeld(school, file, {map = {}, matched = [], kept = {}} = {}) {
    for (const section of SECTIONS) {
      const held = new Map((await all(school, section.table)).map((row) => [String(row[section.pk]), row]));
      for (const row of file.sections[section.key] ?? []) {
        const id = String(row[section.pk]);
        if (section.key === 'students' && matched.includes(id)) { assert.equal(held.has(id), false, `${id} is matched with a student of the school, not added`); continue; }
        if (section.key === 'settings' && id in kept) { assert.equal(held.get(id).value, kept[id], `${id} keeps the school’s own value`); continue; }
        const expected = mapRow(section, row, map), got = held.get(String(expected[section.pk]));
        assert.ok(got, `${section.key} ${expected[section.pk]} is in the school`);
        for (const [column, value] of Object.entries(expected)) assert.strictEqual(got[column] ?? null, value, `${section.key} ${expected[section.pk]} ${column}`);
      }
    }
  }
  const noBucket = () => { delete env.BUCKET; };
  noBucket();

  await check('only the system administrator reaches it; everyone else is stopped before anything is read', async () => {
    const cookies = {anonymous: '', 'deputy A': sessions.deputy.a, 'manager A': sessions.manager.a, 'parent A': sessions.parent.a, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/admin/restore', {method: 'POST'})).allowed, false, who);
      const r = await raw(A, {op: 'overview'}, cookie);
      assert.ok([401, 403, 302, 307].includes(r.status), `${who} -> ${r.status}`);
      assert.ok(!r.text.includes(A.marker), `${who}: nothing about the school`);
    }
    for (const cookie of [sessions.admin.default, sessions.admin.a]) assert.equal((await gate(cookie, '/api/admin/restore', {method: 'POST'})).allowed, true);
    assert.equal((await raw(A, {op: 'overview'}, sessions.admin.default, {headers: {origin: 'https://evil.example'}})).status, 403);
  });

  await check('malformed requests are refused and change nothing', async () => {
    const before = await everything(A);
    const good = {section: 'cases', rows: [backup('m1').cases[0]]};
    for (const bad of [{}, {op: 'nuke'}, {op: 'overview', schoolId: 'nope'}, {op: 'check'}, {op: 'check', section: 'nope', rows: [{id: 'a'}]}, {op: 'check', section: 'cases', rows: []}, {op: 'check', section: 'cases', rows: 'x'},
      {op: 'check', section: 'cases', rows: [{id: 'a', n: {deep: 1}}]}, {op: 'check', section: 'cases', rows: [{id: 'a'}, {id: 'b', extra: 1}]}, {op: 'check', section: 'cases', rows: [{name: 'no id'}]},
      {op: 'check', section: 'cases', rows: [{id: 5}]}, {op: 'check', section: 'cases', rows: Array.from({length: RESTORE_LIMITS.chunkRows + RESTORE_LIMITS.group + 1}, (_, i) => ({id: `i${i}`}))},
      {op: 'check', section: 'students', rows: [backup('m2').students[0]]}, {op: 'check', section: 'students', rows: [backup('m2').students[0]], fileIds: ['other']},
      {op: 'check', ...good, map: {a: 5}}, {op: 'begin'}, {op: 'begin', confirmCode: 'CODE-a', file: {name: 'x', exportedAt: T, total: -1}}, {op: 'apply', ...good}, {op: 'apply', ...good, runId: 'nope'}, {op: 'finish'}, {op: 'finish', runId: '../x'}]) {
      const r = await raw(bad.schoolId ? {id: bad.schoolId} : A, bad);
      assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 120));
      assert.ok(r.json?.error);
    }
    assert.equal((await raw({id: '0000000000aa'}, {op: 'overview'})).status, 404, 'an unknown school');
    assert.equal((await raw(A, {op: 'overview', pad: 'x'.repeat(RESTORE_LIMITS.body)})).status, 413);
    assert.equal(await everything(A), before);
  });

  await check('the overview names the school and what it holds now', async () => {
    const r = await api(A)({op: 'overview'});
    assert.equal(r.school.code, 'CODE-a');
    assert.deepEqual(Object.keys(r.counts), SECTIONS.map((s) => s.key));
    assert.equal(r.counts.students, await countOf(A, 'students'));
    assert.equal(r.storage, false);
  });

  // -- An exact copy ------------------------------------------------------------------------------------------------------------------
  const copy = parseOk(backup('x1'));
  const startA = await everything(A), startB = await everything(B), startMain = await everything(MAIN);
  await check('checking a file reads and writes nothing', async () => {
    const chunks = planChunks(copy), checked = await sweep({op: 'check', chunks, fileIds: idsOf(copy), post: api(A)});
    for (const section of SECTIONS.filter((s) => copy.sections[s.key]?.length)) {
      const r = checked.sections[section.key];
      assert.deepEqual([r.received, r.same, r.missing, r.issueCount], [copy.sections[section.key].length, 0, copy.sections[section.key].length, 0], section.key);
    }
    assert.equal(checked.sections.students.students.fresh, 5);
    assert.deepEqual(checked.map, {});
    assert.equal(await everything(A), startA);
    assert.equal((await global("SELECT COUNT(*) AS n FROM khotwa_admin_delete_audit WHERE operation='restore-backup'"))[0].n, 0, 'a check is not audited, it changes nothing');
  });

  await check('nothing is written without the school’s code or outside a started restore', async () => {
    const post = api(A), chunk = planChunks(copy)[0];
    for (const code of ['', 'nope', 'CODE-b', 'MAIN']) await assert.rejects(post({op: 'begin', confirmCode: code, file: fileOf(copy)}), (e) => e.status === 400, code);
    for (const runId of [crypto.randomUUID(), '00000000-0000-4000-8000-000000000000']) {
      await assert.rejects(post(requestBody('apply', chunk, {}, idsOf(copy), {runId})), (e) => e.status === 403);
      await assert.rejects(post({op: 'finish', runId}), (e) => e.status === 403);
    }
    // a restore started for one school cannot write into another
    const other = await api(B)({op: 'begin', confirmCode: 'CODE-b', file: fileOf(copy)});
    await assert.rejects(post(requestBody('apply', chunk, {}, idsOf(copy), {runId: other.runId})), (e) => e.status === 403);
    await DB.prepare("UPDATE khotwa_admin_delete_audit SET stage='completed' WHERE id=?").bind(other.runId).run();
    await assert.rejects(api(B)(requestBody('apply', chunk, {}, idsOf(copy), {runId: other.runId})), (e) => e.status === 403, 'a finished restore is closed');
    const old = await api(A)({op: 'begin', confirmCode: 'code-a', file: fileOf(copy)});
    await DB.prepare('UPDATE khotwa_admin_delete_audit SET created_at=? WHERE id=?').bind(new Date(Date.now() - (RESTORE_LIMITS.runHours + 1) * 3_600_000).toISOString(), old.runId).run();
    await assert.rejects(post(requestBody('apply', chunk, {}, idsOf(copy), {runId: old.runId})), (e) => e.status === 403, 'an old restore is closed');
    assert.equal(await everything(A), startA);
    assert.equal(await everything(B), startB);
  });

  let first;
  await check('a file is copied exactly: every record, every column, the same ids and times, and what the school had is untouched', async () => {
    first = await restoreAll(A, copy, {code: ' code-a '});
    await assertHeld(A, copy);
    for (const section of SECTIONS) assert.equal(await countOf(A, section.table), JSON.parse(startA)[SECTIONS.indexOf(section)].length + (copy.sections[section.key]?.length ?? 0), section.key);
    assert.equal(await everything(A, addedBy(copy)), startA, 'the rows the school had are exactly as they were');
    for (const section of SECTIONS.filter((s) => copy.sections[s.key]?.length)) {
      const r = first.verified.sections[section.key];
      assert.ok(isComplete(r), section.key);
      assert.equal(r.same + (section.key === 'students' ? r.students.mapped.length : 0), copy.sections[section.key].length, section.key);
    }
    const written = Object.values(first.applied.sections).reduce((n, r) => n + r.missing, 0);
    assert.equal(written, copy.total, 'each record written once');
    assert.equal((await all(A, 'students')).find((r) => r.id === 'x1-s1').notes, copy.sections.students[0].notes, 'quotes, new lines, emoji and SQL text come back as they were');
    assert.equal((await all(A, 'settings')).find((r) => r.id === 'x1-student_affairs_evaluation_v1').value, copy.sections.settings[2].value);
  });

  await check('the restore is recorded: who, which school, which file, started and completed', async () => {
    const audit = await global("SELECT * FROM khotwa_admin_delete_audit WHERE operation='restore-backup' AND school_id=? AND id=?", A.id, first.begun.runId);
    assert.equal(audit.length, 1);
    assert.equal(audit[0].stage, 'completed');
    assert.ok(audit[0].completed_at);
    assert.ok(audit[0].actor_email && audit[0].actor_email !== 'unknown');
    assert.ok(audit[0].record_key.includes('نسخة-اختبار.json') && audit[0].record_key.includes(T));
  });

  await check('running the same file again writes nothing and changes nothing', async () => {
    const before = await everything(A);
    const again = await restoreAll(A, copy);
    assert.equal(Object.values(again.checked.sections).reduce((n, r) => n + r.missing, 0), 0);
    assert.equal(Object.values(again.applied.sections).reduce((n, r) => n + r.missing, 0), 0);
    assert.equal(await everything(A), before);
    assert.ok(Object.values(again.verified.sections).every(isComplete));
  });

  await check('other schools are never touched by a restore into this one', async () => {
    assert.equal(await everything(B), startB);
    assert.equal(await everything(MAIN), startMain);
  });

  await check('a different value at the school, a record changed since, or a part with a problem stops that part and writes none of it', async () => {
    const post = api(A), chunks = planChunks(copy), fileIds = idsOf(copy);
    await DB.prepare(`UPDATE "${tbl(A, 'cases')}" SET details='changed' WHERE id='x1-c1'`).run();
    const checked = await sweep({op: 'check', chunks, fileIds, post});
    assert.deepEqual(checked.sections.cases.issues, [{id: 'x1-c1', why: 'differs', fields: ['details']}]);
    assert.equal(isComplete(checked.sections.cases), false);
    const run = await post({op: 'begin', confirmCode: 'CODE-a', file: fileOf(copy)});
    const caseChunk = chunks.find((chunk) => chunk.section === 'cases');
    const refused = await post(requestBody('apply', caseChunk, {}, fileIds, {runId: run.runId})).catch((e) => e);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.result.issues[0].why, 'differs');
    assert.equal((await all(A, 'cases')).find((r) => r.id === 'x1-c1').details, 'changed', 'never replaced');
    await DB.prepare(`UPDATE "${tbl(A, 'cases')}" SET details=? WHERE id='x1-c1'`).bind(copy.sections.cases[0].details).run();
    // the same, for a part that is half there: nothing of it is written while one row of it cannot be
    const half = {...caseChunk, rows: [copy.sections.cases[0], {...copy.sections.cases[1], id: 'x1-c9'}]};
    await DB.prepare(`UPDATE "${tbl(A, 'cases')}" SET details='other' WHERE id='x1-c1'`).run();
    assert.equal((await post(requestBody('apply', half, {}, fileIds, {runId: run.runId})).catch((e) => e)).status, 409);
    assert.equal((await global(`SELECT COUNT(*) AS n FROM "${tbl(A, 'cases')}" WHERE id='x1-c9'`))[0].n, 0, 'the new row was not written either');
    await DB.prepare(`UPDATE "${tbl(A, 'cases')}" SET details=? WHERE id='x1-c1'`).bind(copy.sections.cases[0].details).run();
    await assertHeld(A, copy);
  });

  await check('a part with an empty required value, a column the tables do not have or hostile column names is refused, and nothing runs', async () => {
    const post = api(A), row = backup('h1').cases[0];
    const ask = (rows) => post({op: 'check', section: 'cases', rows});
    assert.deepEqual((await ask([{...row, details: null}])).result.issues, [{id: 'h1-c1', why: 'required', fields: ['details']}]);
    const {details, ...without} = row;
    assert.deepEqual((await ask([without])).result.issues, [{id: 'h1-c1', why: 'required', fields: ['details']}]);
    assert.deepEqual((await ask([{...row, nothing: 'x'}])).result.issues, [{id: 'h1-c1', why: 'column', fields: ['nothing']}]);
    const hostile = (await ask([{...row, 'x"; DROP TABLE students; --': 'x'}])).result;
    assert.equal(hostile.issues[0].why, 'column');
    assert.ok((await global(`SELECT COUNT(*) AS n FROM "${tbl(A, 'students')}"`))[0].n > 0, 'the table is still there');
    const run = await post({op: 'begin', confirmCode: 'CODE-a', file: fileOf(copy)});
    const refused = await post({op: 'apply', section: 'cases', rows: [{...row, nothing: 'x'}], runId: run.runId, map: {}}).catch((e) => e);
    assert.equal(refused.status, 409);
    assert.equal(await countOf(A, 'cases'), JSON.parse(startA)[SECTIONS.findIndex((s) => s.key === 'cases')].length + 2);
  });

  // -- Parts that cannot be written: all or nothing ----------------------------------------------------------------------------------
  await check('a part whose rows point at something the school does not have is refused by the database as a whole, and nothing of it is written', async () => {
    const lonely = parseOk(backup('x6', {distinct: true})), post = api(A), run = await post({op: 'begin', confirmCode: 'CODE-a', file: fileOf(lonely)});
    const caseChunk = planChunks(lonely).find((chunk) => chunk.section === 'cases');
    const before = await everything(A);
    const refused = await quiet(() => post(requestBody('apply', caseChunk, {}, idsOf(lonely), {runId: run.runId})).catch((e) => e));
    assert.equal(refused.status, 503, 'the students these cases belong to are not there yet');
    assert.equal(await everything(A), before);
  });

  // -- Resuming ---------------------------------------------------------------------------------------------------------------------
  await check('a restore that stops half way is continued from where it stopped, and nothing is written twice', async () => {
    const part = parseOk(backup('x5', {distinct: true})), post = api(A), chunks = planChunks(part), fileIds = idsOf(part);
    const run = await post({op: 'begin', confirmCode: 'CODE-a', file: fileOf(part)});
    let next = 0;
    const stopped = await sweep({op: 'apply', chunks, fileIds, post, extra: {runId: run.runId}, done: (n) => { next = n; }, stop: () => next >= 6});
    assert.equal(stopped.stopped, true);
    assert.equal(next, 6);
    const middle = await sweep({op: 'check', chunks, fileIds, post});
    assert.equal(middle.sections.students.same, 5, 'the first parts are there');
    assert.ok(middle.sections.settings.missing > 0 || middle.sections.deskClosures.missing > 0, 'the last parts are not');
    assert.equal(Object.values(middle.sections).every(isComplete), false);
    const again = await post({op: 'begin', confirmCode: 'CODE-a', file: fileOf(part)});
    const rest = await sweep({op: 'apply', chunks, fileIds, post, extra: {runId: again.runId}, map: middle.map});
    assert.equal(Object.values(rest.sections).reduce((n, r) => n + r.missing, 0), part.total - Object.values(middle.sections).reduce((n, r) => n + r.same, 0), 'only what was missing is written');
    await post({op: 'finish', runId: again.runId});
    assert.ok(Object.values((await sweep({op: 'check', chunks, fileIds, post})).sections).every(isComplete));
    await assertHeld(A, part);
    assert.equal((await global("SELECT stage FROM khotwa_admin_delete_audit WHERE id=?", run.runId))[0].stage, 'requested', 'the one that stopped stays open in the record');
  });

  // -- A school that already has students ------------------------------------------------------------------------------------------
  const noor = parseOk(backup('x2', {plainSettings: true}));
  let existing;
  await check('students the school already has are matched by name, grade and class; unclear ones are added and listed; no school student changes', async () => {
    const add = (id, name, grade, classroom) => DB.prepare(`INSERT INTO "${tbl(B, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,'ولي نور','0511111111','',1,?,?)`).bind(id, name, grade, classroom, T, T).run();
    await add('noor-1', 'احمد خالد', 'الرابع', 'ا');
    await add('noor-2', 'سارة علي', 'الخامس', 'ب');
    await add('noor-3', 'ليلى ناصر', 'الخامس', 'أ');
    await add('noor-4', 'عمر يوسف', 'السادس', 'أ');
    await add('noor-5', 'عمر يوسف', 'السادس', 'أ');
    await DB.prepare(`INSERT INTO "${tbl(B, 'settings')}"(id,value) VALUES('school','مدرسة نور')`).run();
    await DB.prepare(`INSERT INTO "${tbl(B, 'attendance_rounds')}"(id,date,grade,classroom,revision,total,actor,actor_id,saved_at,commit_token) VALUES('noor-rd','2026-11-18','الرابع','أ',1,1,'x','x',?,'noor-tok')`).bind(T).run();
    await DB.prepare(`INSERT INTO "${tbl(B, 'attendance')}"(id,round_id,student_id,date,name,grade,classroom,status,actor,actor_id,updated_at) VALUES('noor-a','noor-rd','noor-3','2026-11-19','ليلى ناصر','الخامس','أ','present','x','x',?)`).bind(T).run();
    existing = await everything(B);
    const post = api(B), chunks = planChunks(noor), fileIds = idsOf(noor);
    const checked = await sweep({op: 'check', chunks, fileIds, post});
    const report = checked.sections.students.students;
    assert.deepEqual(report.mapped, [{id: 'x2-s1', to: 'noor-1', name: 'أحمد خالد'}]);
    assert.equal(report.fresh, 4);
    assert.deepEqual(report.ambiguous.map((a) => [a.id, a.why]).sort(), [['x2-s3', 'several_in_file'], ['x2-s4', 'several_in_file'], ['x2-s5', 'several_here']]);
    assert.deepEqual(report.sameName.map((s) => [s.id, s.otherGrade, s.otherClassroom]), [['x2-s2', 'الخامس', 'أ']], 'the same name in another class is pointed out');
    assert.equal(checked.sections.students.missing, 4);
    assert.equal(checked.sections.settings.kept, 1, 'the school’s own setting is kept');
    assert.equal(checked.sections.settings.missing, 2);
    assert.deepEqual(checked.map, {'x2-s1': 'noor-1'});
    assert.equal(Object.values(checked.sections).reduce((n, r) => n + r.issueCount, 0), 0);
    assert.equal(await everything(B), existing, 'checking changed nothing');
  });

  await check('the records of a matched student land on the school’s own student, the others come with their own ids, and nothing the school had is changed', async () => {
    const done = await restoreAll(B, noor);
    const map = {'x2-s1': 'noor-1'};
    await assertHeld(B, noor, {map, matched: ['x2-s1'], kept: {school: 'مدرسة نور'}});
    const cases = await all(B, 'cases');
    assert.equal(cases.find((r) => r.id === 'x2-c1').studentId, 'noor-1');
    assert.equal((await all(B, 'student_care')).find((r) => r.studentId === 'noor-1').healthNotes, 'ملاحظة صحية', 'a student’s own row follows the student');
    assert.equal((await all(B, 'school_tasks')).find((r) => r.id === 'x2-tk1').studentId, 'noor-1');
    assert.equal((await all(B, 'school_evidence')).find((r) => r.id === 'x2-ev1').studentId, 'noor-1');
    assert.equal((await all(B, 'students')).filter((r) => r.id.startsWith('x2-')).length, 4, 'four are added, one is matched');
    assert.equal(await everything(B, addedBy(noor, {map, matched: ['x2-s1'], kept: ['school']})), existing, 'what the school had (students, setting, attendance) is exactly as it was');
    assert.equal((await all(B, 'settings')).find((r) => r.id === 'school').value, 'مدرسة نور', 'a setting is never replaced');
    assert.ok((await all(B, 'settings')).some((r) => r.id === 'deputy'), 'a missing setting is added');
    for (const [key, r] of Object.entries(done.verified.sections)) assert.ok(isComplete(r), key);
    assert.equal(done.verified.sections.settings.kept, 1);
    assert.equal(done.verified.sections.students.students.mapped.length, 1);
  });

  await check('a student of the school who is not the file’s is never a target, and a target of another school is refused', async () => {
    const post = api(A), row = backup('z1').cases[0];
    const hostileMap = await post({op: 'check', section: 'cases', rows: [{...row, studentId: 'x1-s1'}], map: {'x1-s1': 'noor-1'}}).catch((e) => e);
    assert.equal(hostileMap.status, 409, 'noor-1 is a student of school B');
    const clash = await post({op: 'check', section: 'cases', rows: [{...row, studentId: 'x1-s1'}], map: {'x1-s1': 'x1-s2'}}).catch((e) => e);
    assert.equal(clash.status, 409, 'x1-s1 is a student of the school already, it cannot also be matched with another');
  });

  // -- Conflicts that make a restore refuse to start -----------------------------------------------------------------------------------
  await check('a record that would break a unique rule of the school (the same student on the same day) is reported and never written', async () => {
    await DB.prepare(`INSERT INTO "${tbl(MAIN, 'students')}"(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('main-1','أحمد خالد','الرابع','أ','','','',1,?,?)`).bind(T, T).run();
    await DB.prepare(`INSERT INTO "${tbl(MAIN, 'attendance_rounds')}"(id,date,grade,classroom,revision,total,actor,actor_id,saved_at,commit_token) VALUES('main-rd','2026-11-18','الرابع','أ',1,1,'x','x',?,'main-tok')`).bind(T).run();
    await DB.prepare(`INSERT INTO "${tbl(MAIN, 'attendance')}"(id,round_id,student_id,date,name,grade,classroom,status,actor,actor_id,updated_at) VALUES('main-a','main-rd','main-1','2026-11-18','أحمد خالد','الرابع','أ','present','x','x',?)`).bind(T).run();
    const file = parseOk(backup('x4')), post = api(MAIN), chunks = planChunks(file), fileIds = idsOf(file);
    const checked = await sweep({op: 'check', chunks, fileIds, post});
    assert.deepEqual(checked.map, {'x4-s1': 'main-1'});
    assert.deepEqual(checked.sections.attendance.issues, [{id: 'x4-a1', why: 'unique', fields: ['studentId', 'date']}]);
    assert.equal(checked.sections.attendance.missing, 1, 'the other attendance record is fine');
    const run = await post({op: 'begin', confirmCode: 'MAIN', file: fileOf(file)});
    const upTo = chunks.findIndex((chunk) => chunk.section === 'attendance');
    await sweep({op: 'apply', chunks: chunks.slice(0, upTo), fileIds, post, extra: {runId: run.runId}, map: checked.map});
    const refused = await post(requestBody('apply', chunks[upTo], checked.map, fileIds, {runId: run.runId})).catch((e) => e);
    assert.equal(refused.status, 409);
    assert.equal(refused.body.result.issues[0].why, 'unique');
    assert.deepEqual((await all(MAIN, 'attendance')).filter((r) => r.id.startsWith('x4-')), [], 'neither attendance record of the part was written');
    assert.ok((await all(MAIN, 'attendance')).some((r) => r.id === 'main-a'));
  });

  // -- Files kept outside the database -----------------------------------------------------------------------------------------------
  await check('evidence that points at a file says whether the file is in storage; with no storage it says so', async () => {
    const post = api(A), rows = backup('x7').schoolEvidence;
    const ask = () => post({op: 'check', section: 'schoolEvidence', rows: rows.map((row) => ({...row, studentId: null, caseId: null})), map: {}});
    assert.equal((await ask()).result.files, null, 'no storage connected');
    env.BUCKET = {head: async (key) => (key === 'evidence/x7-ev1/file1' ? {size: 1} : null)};
    assert.deepEqual((await ask()).result.files, {found: 1, absent: 1, unchecked: 0});
    env.BUCKET = {head: async () => { throw new Error('storage down'); }};
    assert.deepEqual((await ask()).result.files, {found: 0, absent: 0, unchecked: 2}, 'a failure is not taken for a missing file');
    noBucket();
    const overview = await api(A)({op: 'overview'});
    assert.equal(overview.storage, false);
  });

  // -- A real backup file (by hand only) --------------------------------------------------------------------------------------------
  if (process.env.KHOTWA_REAL_BACKUP) {
    await check('the real backup file is copied exactly (run by hand, never in CI)', async () => {
      const parsed = parseBackup(fs.readFileSync(process.env.KHOTWA_REAL_BACKUP, 'utf8'));
      assert.ok(parsed.ok, JSON.stringify(parsed.problems));
      const done = await restoreAll(A, parsed.file);
      assert.ok(Object.values(done.verified.sections).every(isComplete));
      await assertHeld(A, parsed.file);
      console.log(`real file: ${parsed.file.total} records restored and compared field by field`);
    });
  }

  console.log(`Backup restore: ${checks} checks passed`);
} finally {
  await harness.close();
}
