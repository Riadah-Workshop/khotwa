// Absence notices and excuses ("تقديم عذر غياب") from the Parent Portal (lib/absence-notices.ts, app/api/parent/absence, app/api/absence-notices, the absence
// officer's pre-mark, docs/ABSENCE-NOTICES.md).
//   1. The rules: reasons, the 30-school-day limit, the five-school-day window for an absence already gone, the 2 MB PDF/JPG attachment, what a parent
//      may still do with a notice, what each side is shown
//   2. The routes, through the real gateway on a real database: a parent sends the school an excuse (with its attachment in the same request), cancels
//      it; Student Affairs reads the day's list and the excuses for days gone; one school and one parent never see another's; the absence officer's
//      list starts the child absent; deletion
// The clock is a Monday morning in Riyadh so the answers do not depend on when the test runs.
import {setClock} from './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runner} from './support/checks.mjs';
import {
  ABSENCE_FILE_TYPES, ABSENCE_KINDS, ABSENCE_LIMITS, ABSENCE_PROBLEMS, KIND_LABELS, NOTIFIED_NOTE, absenceNote, earliestNoticeDay, hijriDay, isAbsenceKind, lastNoticeDay,
  noticeAbilities, noticeCovers, noticeDaysProblem, noticeFileKey, noticeFileProblem, parentNoticeView, reviewState, schoolDaysIn, staffNoticeView,
} from '../lib/absence-notices.ts';
import {settleClass, startingStatus} from '../lib/absence-officer.ts';
import {MAX_EXCUSE_BYTES, excuseSizeLabel, planExcuseFile} from '../app/parent/excuse-file.ts';
import {addDays, isSchoolDay} from '../lib/school-calendar.ts';
import {saudiDay} from '../lib/notifications.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

const TODAY = '2026-12-07'; // a Monday

await check('the reasons are a closed list with Arabic and English names', () => {
  assert.deepEqual([...ABSENCE_KINDS], ['hospital', 'sick', 'travel', 'family', 'other']);
  for (const kind of ABSENCE_KINDS) { assert.equal(isAbsenceKind(kind), true); assert.ok(KIND_LABELS[kind].ar && KIND_LABELS[kind].en); }
  for (const bad of ['', 'Sick', 'holiday', null, 1, undefined]) assert.equal(isAbsenceKind(bad), false, String(bad));
});

await check('the reason is plain text up to 500 characters and always optional, as in Madrasati', () => {
  assert.deepEqual(absenceNote('  حرارة مرتفعة  '), {ok: true, text: 'حرارة مرتفعة'});
  assert.deepEqual(absenceNote(undefined), {ok: true, text: ''}, 'a reason is optional');
  assert.deepEqual(absenceNote(''), {ok: true, text: ''});
  assert.equal(absenceNote('س'.repeat(500)).ok, true);
  assert.deepEqual(absenceNote('س'.repeat(501)), {ok: false, problem: 'note'});
  assert.equal(absenceNote('سبب\u0000 أول‮\n\n\n\nسبب ثان').text, 'سبب أول\n\nسبب ثان', 'control characters and direction marks go');
  assert.equal(ABSENCE_LIMITS.note.otherMin, undefined, 'no kind of absence has to write its reason');
  assert.equal(ABSENCE_PROBLEMS.note_needed, undefined);
  assert.equal(KIND_LABELS.sick.ar, 'إجازة مرضية', 'the kind of the picture\'s example');
});

await check('an absence already behind may be excused until the fifth school day after it', () => {
  assert.equal(ABSENCE_LIMITS.pastSchoolDays, 5);
  // Monday 7 December: Tuesday 1 to Monday 7 hold five school days after Monday 30 November (Tue, Wed, Thu, Sun, Mon), so that Monday is the last that fits.
  assert.equal(earliestNoticeDay(TODAY), '2026-11-30');
  assert.equal(schoolDaysIn('2026-12-01', TODAY), 5);
  assert.equal(earliestNoticeDay('2026-12-06'), '2026-11-29', 'on a Sunday, the Sunday before');
  assert.equal(earliestNoticeDay('2026-12-10'), '2026-12-03', 'on a Thursday, the Thursday before');
  assert.equal(earliestNoticeDay('2026-12-11'), '2026-12-03', 'a Friday counts the same school days as the Thursday before it');
  assert.equal(earliestNoticeDay('2026-12-12'), '2026-12-03');
  // Sunday 20 December, the day this was asked: Sunday 13 is the last Sunday an excuse can still be sent for.
  assert.equal(earliestNoticeDay('2026-12-20'), '2026-12-13');
  assert.equal(noticeDaysProblem('2026-12-13', '2026-12-13', '2026-12-20'), null);
  assert.equal(noticeDaysProblem('2026-12-10', '2026-12-10', '2026-12-20'), 'past');
  // A holiday does not use up the five days: the walk back skips it.
  const holidays = [{name: 'إجازة', start: '2026-12-01', end: '2026-12-02'}];
  assert.equal(earliestNoticeDay(TODAY, holidays), '2026-11-26', 'two days off in the week push the window back by two school days');
  assert.equal(noticeDaysProblem('2026-11-26', '2026-11-26', TODAY, holidays), null);
  assert.equal(noticeDaysProblem('2026-11-25', '2026-11-25', TODAY, holidays), 'past');
});

await check('an attachment is one PDF or JPG of at most 2 MB', () => {
  assert.deepEqual([...ABSENCE_FILE_TYPES], ['application/pdf', 'image/jpeg']);
  assert.equal(ABSENCE_LIMITS.fileBytes, 2 * 1024 * 1024);
  assert.equal(noticeFileProblem('application/pdf', 1), null);
  assert.equal(noticeFileProblem('image/jpeg', ABSENCE_LIMITS.fileBytes), null, 'exactly 2 MB is allowed');
  assert.equal(noticeFileProblem('image/jpeg', ABSENCE_LIMITS.fileBytes + 1), 'file_big');
  assert.equal(noticeFileProblem('application/pdf', 0), 'no_file');
  for (const other of ['image/png', 'image/webp', 'image/gif', 'text/html', '']) assert.equal(noticeFileProblem(other, 100), 'file_type', other);
});

await check('dates are shown in Hijri the way Madrasati shows them', () => {
  assert.equal(hijriDay('2026-12-15'), '1448/07/06', 'the picture\'s start date');
  assert.equal(hijriDay('2026-12-17'), '1448/07/08', 'the picture\'s end date');
  for (const bad of ['', '2026-02-30', 'x', null, undefined]) assert.equal(hijriDay(bad), '', String(bad));
});

await check('a notice reaches at most the thirtieth school day after today, and days off do not count', () => {
  const last = lastNoticeDay(TODAY);
  assert.equal(isSchoolDay(last), true);
  assert.equal(schoolDaysIn(addDays(TODAY, 1), last), ABSENCE_LIMITS.schoolDaysAhead, 'exactly thirty school days lie between tomorrow and the last day');
  assert.equal(schoolDaysIn(addDays(TODAY, 1), addDays(last, -1)), ABSENCE_LIMITS.schoolDaysAhead - 1);
  // A two-week holiday inside the span pushes the last day out: the 30 are school days.
  const holidays = [{name: 'إجازة', start: '2026-12-14', end: '2026-12-27'}];
  const longer = lastNoticeDay(TODAY, holidays);
  assert.ok(longer > last, 'a holiday moves the last day later');
  assert.equal(schoolDaysIn(addDays(TODAY, 1), longer, holidays), ABSENCE_LIMITS.schoolDaysAhead);
});

await check('the days of a notice: real school days at both ends, in order, from today, not past the last day', () => {
  const last = lastNoticeDay(TODAY);
  assert.equal(noticeDaysProblem(TODAY, TODAY, TODAY), null, 'today is allowed: a parent may tell the school the same morning');
  assert.equal(noticeDaysProblem('2026-12-09', '2026-12-10', TODAY), null);
  assert.equal(noticeDaysProblem('2026-12-10', '2026-12-13', TODAY), null, 'a Thursday to a Sunday: the weekend is inside, both ends are school days');
  assert.equal(noticeDaysProblem(last, last, TODAY), null, 'the last school day itself');
  assert.equal(noticeDaysProblem(TODAY, addDays(last, 1), TODAY), 'far');
  assert.equal(noticeDaysProblem('2026-12-06', '2026-12-08', TODAY), null, 'yesterday is inside the five school days: an excuse for it is accepted');
  assert.equal(noticeDaysProblem('2026-11-29', '2026-12-08', TODAY), 'past', 'the Sunday before the window');
  assert.equal(noticeDaysProblem('2026-12-09', '2026-12-08', TODAY), 'order');
  assert.equal(noticeDaysProblem('2026-12-11', '2026-12-11', TODAY), 'school_day', 'Friday');
  assert.equal(noticeDaysProblem('2026-12-09', '2026-12-12', TODAY), 'school_day', 'it ends on a Saturday');
  const holidays = [{name: 'إجازة', start: '2026-12-14', end: '2026-12-16'}];
  assert.equal(noticeDaysProblem('2026-12-14', '2026-12-17', TODAY, holidays), 'school_day', 'it starts in a holiday');
  assert.equal(noticeDaysProblem('2026-12-17', '2026-12-17', TODAY, holidays), null);
  for (const bad of ['2026-02-30', '26-12-09', '', null, undefined, 20261209, {}]) {
    assert.equal(noticeDaysProblem(bad, '2026-12-09', TODAY), 'format', String(bad));
    assert.equal(noticeDaysProblem('2026-12-09', bad, TODAY), 'format', String(bad));
  }
  for (const problem of ['format', 'order', 'past', 'far', 'school_day', 'kind', 'note', 'child', 'overlap', 'limit', 'not_found', 'locked', 'finished', 'no_file', 'file_type', 'file_big', 'files_off']) assert.ok(ABSENCE_PROBLEMS[problem], problem);
});

await check('a parent may change a notice before its first day and cancel it until its last; a started one is only ended', () => {
  const coming = {from_day: '2026-12-09', to_day: '2026-12-10', status: 'active'};
  assert.deepEqual(noticeAbilities(coming, TODAY), {change: true, cancel: true, end: 'cancel', attach: true});
  const sameDay = {from_day: TODAY, to_day: TODAY, status: 'active'};
  assert.deepEqual(noticeAbilities(sameDay, TODAY), {change: false, cancel: true, end: 'cancel', attach: true}, 'a notice for today cannot be moved, but it can be taken back');
  const started = {from_day: '2026-12-06', to_day: '2026-12-09', status: 'active'};
  assert.deepEqual(noticeAbilities(started, TODAY), {change: false, cancel: true, end: 'shorten', attach: true}, 'the days gone stay on record');
  const finished = {from_day: '2026-12-02', to_day: '2026-12-03', status: 'active'};
  assert.deepEqual(noticeAbilities(finished, TODAY), {change: false, cancel: false, end: null, attach: false});
  assert.deepEqual(noticeAbilities({...coming, status: 'cancelled'}, TODAY), {change: false, cancel: false, end: null, attach: false});
  assert.equal(noticeCovers(coming, '2026-12-09'), true);
  assert.equal(noticeCovers(coming, '2026-12-10'), true);
  assert.equal(noticeCovers(coming, '2026-12-08'), false);
  assert.equal(noticeCovers(coming, '2026-12-11'), false);
  assert.equal(noticeCovers({...coming, status: 'cancelled'}, '2026-12-09'), false, 'a cancelled notice covers nothing');
});

await check('the parent and the school are each shown only what they need, and never the storage key', () => {
  const row = {id: 'n1', school_id: 's', student_id: 'st', student_name: 'اسم', grade: 'الرابع', classroom: 'أ', parent_phone: '0501234567', from_day: '2026-12-09', to_day: '2026-12-10', kind: 'hospital', note: 'موعد',
    file_key: 'absence-notices/s/n1/secret-random', file_name: 'report.pdf', file_mime: 'application/pdf', file_size: 1234, status: 'active', seen_at: '2026-12-08T05:00:00Z', seen_by_name: 'الوكيل',
    created_at: '2026-12-07T05:00:00Z', updated_at: '2026-12-07T05:00:00Z', cancelled_at: ''};
  const parent = parentNoticeView({...row, school_name: 'مدرسة'}, TODAY);
  assert.deepEqual(parent.file, {name: 'report.pdf', mime: 'application/pdf', size: 1234});
  assert.equal(parent.seen, true);
  assert.deepEqual(parent.can, {change: true, cancel: true, end: 'cancel', attach: true});
  for (const secret of ['0501234567', 'secret-random', 'file_key', 'parent_phone', 'الوكيل']) assert.ok(!JSON.stringify(parent).includes(secret), `the parent is not shown ${secret}`);
  const staff = staffNoticeView(row);
  assert.equal(staff.seenBy, 'الوكيل');
  for (const secret of ['0501234567', 'secret-random', 'file_key', 'parent_phone']) assert.ok(!JSON.stringify(staff).includes(secret), `the school is not shown ${secret}`);
  assert.equal(parentNoticeView({...row, file_key: ''}, TODAY).file, null);
  assert.equal(parent.review, 'reviewed', 'the school has read it');
  assert.equal(parentNoticeView({...row, seen_at: ''}, TODAY).review, 'under_review', 'saved and not yet read: «under review»');
  assert.equal(parentNoticeView({...row, status: 'cancelled'}, TODAY).review, 'cancelled');
  assert.deepEqual([reviewState({status: 'active', seen_at: ''}), reviewState({status: 'active', seen_at: 'x'}), reviewState({status: 'cancelled', seen_at: 'x'})], ['under_review', 'reviewed', 'cancelled']);
  assert.equal(noticeFileKey('s', 'n1', 'r'), 'absence-notices/s/n1/r');
});

await check('a notified child starts the day absent, and closing the class keeps him absent', () => {
  assert.equal(startingStatus(undefined, true), 'absent');
  assert.equal(startingStatus('unmarked', true), 'absent');
  assert.equal(startingStatus(undefined, false), 'unmarked');
  assert.equal(startingStatus('present', true), 'present', 'what the officer recorded wins: the child came after all');
  assert.equal(startingStatus('late', true), 'late');
  const class4 = [{id: 'a', name: 'أ', status: 'unmarked', notified: true}, {id: 'b', name: 'ب', status: 'unmarked'}, {id: 'c', name: 'ج', status: 'present', notified: true}];
  assert.deepEqual(settleClass(class4).map((s) => s.status), ['absent', 'present', 'present']);
  assert.ok(NOTIFIED_NOTE.includes('أبلغ'));
});

await check('the absentee list calls a notified absence «informed», unless a message was confirmed', () => {
  const source = readFileSync(new URL('../lib/attendance-notifications.ts', import.meta.url), 'utf8');
  assert.ok(source.includes(`record.notes==='${NOTIFIED_NOTE}'?'informed'`), 'a record with the notified note reads «informed» (the literal is the shared note)');
  assert.ok(source.includes("sent?'sent':record.notes"), 'a confirmed message still comes first');
  assert.ok(source.includes("status==='informed'"), 'the label says nobody needs to be contacted');
});

await check('the form shrinks a big JPG, keeps a small file as it is and refuses what cannot be sent', () => {
  assert.equal(MAX_EXCUSE_BYTES, ABSENCE_LIMITS.fileBytes, 'the form and the server agree on 2 MB');
  assert.deepEqual(planExcuseFile({type: 'application/pdf', size: 900_000}), {action: 'keep'});
  assert.deepEqual(planExcuseFile({type: 'image/jpeg', size: MAX_EXCUSE_BYTES}), {action: 'keep'});
  assert.deepEqual(planExcuseFile({type: 'application/pdf', size: MAX_EXCUSE_BYTES + 1}), {action: 'refuse', reason: 'size'}, 'a PDF cannot be made smaller here');
  assert.deepEqual(planExcuseFile({type: 'image/jpeg', size: 5_000_000}, {width: 4000, height: 3000}), {action: 'shrink', scale: 0.45});
  assert.deepEqual(planExcuseFile({type: 'image/jpeg', size: 5_000_000}), {action: 'refuse', reason: 'size'}, 'unreadable dimensions: nothing to shrink');
  for (const type of ['image/png', 'image/webp', 'image/heic', 'text/plain']) assert.deepEqual(planExcuseFile({type, size: 100}), {action: 'refuse', reason: 'type'}, type);
  assert.deepEqual(planExcuseFile({type: '', size: 100}), {action: 'keep'}, 'a picker that names no type: the server reads the bytes');
  assert.equal(excuseSizeLabel(1_400_000), '1.4 MB');
  assert.equal(excuseSizeLabel(820_000), '820 KB');
});

// ---- 2. The routes --------------------------------------------------------------------------------------------------------------------

const harness = await createHarness({officers: true});
try {
  const {sessions, serve, gate, DB, env, tenancy, seeded, sharedChildren, phones, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const today = saudiDay();
  assert.equal(today, TODAY, 'the clock is fixed on a Monday');
  const schoolDay = (n) => { let found = today; for (let left = n; left > 0;) { found = addDays(found, 1); if (isSchoolDay(found)) left -= 1; } return found; };
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, response};
  };
  const parentGet = (who) => call(sessions.parent[who], '/api/parent/absence');
  const tell = (who, data, init) => call(sessions.parent[who], '/api/parent/absence', {method: 'POST', body: {op: 'create', kind: 'sick', ...data}, ...init});
  const edit = (who, body, init) => call(sessions.parent[who], '/api/parent/absence', {method: 'POST', body, ...init});
  const staffList = (cookie, query = '') => call(cookie, `/api/absence-notices${query}`);
  const childA = seeded[A.id].students;
  const childAB_A = sharedChildren[A.id], childAB_B = sharedChildren[B.id];

  // A stand-in for R2 so the attachments can be stored and read back.
  const objects = new Map();
  env.BUCKET = {
    async put(key, value) { objects.set(key, new Uint8Array(value)); },
    async get(key) { const value = objects.get(key); return value ? {body: new Blob([value]).stream()} : null; },
    async delete(key) { objects.delete(key); },
  };
  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 1, 2, 3, 4]);
  const JPG = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1]);
  const PDF = new TextEncoder().encode('%PDF-1.4 test');
  /** A PDF of exactly this many bytes (a header and padding). */
  const pdfOf = (size) => { const bytes = new Uint8Array(size).fill(32); bytes.set(new TextEncoder().encode('%PDF-1.4'), 0); return bytes; };
  /** The excuse form of the picture: the fields and, when there is one, the report, in one multipart request. */
  const send = (who, data, file, init = {}) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({op: 'create', kind: 'sick', ...data})) if (value !== undefined) form.append(name, value);
    if (file) form.append('file', new File([file.bytes], file.name));
    return call(sessions.parent[who], '/api/parent/absence', {method: 'POST', body: form, ...init});
  };
  const upload = (who, id, bytes, name = 'report.jpg') => {
    const form = new FormData();
    form.append('id', id);
    form.append('file', new File([bytes], name));
    return call(sessions.parent[who], '/api/parent/absence/file', {method: 'POST', body: form});
  };

  await check('only a signed-in parent reaches the parent’s routes; every other role and a stranger are turned away', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, officer: sessions.officer.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent};
    for (const path of ['/api/parent/absence', '/api/parent/absence/file']) {
      for (const [who, cookie] of Object.entries(cookies)) {
        assert.equal((await gate(cookie, path)).allowed, false, `${who} GET ${path}`);
        assert.equal((await gate(cookie, path, {method: 'POST'})).allowed, false, `${who} POST ${path}`);
      }
      assert.equal((await gate(sessions.parent.a, path)).allowed, true);
      assert.equal((await gate(sessions.parent.a, path, {method: 'POST'})).allowed, true);
    }
  });

  let first, todayNotice;
  await check('a parent tells the school a child will be away, and the notice is stored whole', async () => {
    const answer = await tell('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(2), to: schoolDay(3), kind: 'hospital', note: '  موعد في المستشفى  '});
    assert.equal(answer.status, 200, answer.text);
    first = answer.json.id;
    const row = await one('SELECT * FROM khotwa_absence_notices WHERE id=?', first);
    assert.deepEqual(
      {school: row.school_id, student: row.student_id, name: row.student_name, grade: row.grade, classroom: row.classroom, phone: row.parent_phone, from: row.from_day, to: row.to_day, kind: row.kind, note: row.note, status: row.status, seen: row.seen_at, file: row.file_key},
      {school: A.id, student: childA.id, name: childA.name, grade: childA.grade, classroom: childA.classroom, phone: phones.a, from: schoolDay(2), to: schoolDay(3), kind: 'hospital', note: 'موعد في المستشفى', status: 'active', seen: '', file: ''},
    );
    assert.ok(Math.abs(Date.parse(row.created_at) - Date.now()) < 60_000);
  });

  await check('the same child cannot have two notices for the same days, but the days next to them are fine', async () => {
    for (const [from, to] of [[schoolDay(2), schoolDay(2)], [schoolDay(3), schoolDay(4)], [schoolDay(1), schoolDay(5)], [schoolDay(2), schoolDay(3)]]) {
      const again = await tell('a', {schoolId: A.id, studentId: childA.id, from, to});
      assert.equal(again.status, 409, `${from}..${to}: ${again.text}`);
      assert.equal(again.json.problem, 'overlap');
    }
    assert.equal((await tell('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(4), to: schoolDay(4), kind: 'travel'})).status, 200);
    assert.equal((await tell('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(1), to: schoolDay(1), kind: 'family'})).status, 200);
  });

  await check('a notice is refused when the days, the reason, the note or the child are wrong, and nothing is stored', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices'))[0].n;
    const base = {schoolId: A.id, studentId: childA.id, from: schoolDay(8), to: schoolDay(8), kind: 'sick'};
    const wrong = [
      ['before the five school days', {from: '2026-11-29', to: today}, 'past'], ['too far', {to: addDays(lastNoticeDay(today), 60)}, 'far'], ['to before from', {from: schoolDay(9), to: schoolDay(8)}, 'order'],
      ['a Friday', {from: '2026-12-11', to: '2026-12-11'}, 'school_day'], ['a Saturday', {from: '2026-12-10', to: '2026-12-12'}, 'school_day'], ['no from', {from: undefined}, 'format'], ['no to', {to: undefined}, 'format'],
      ['bad kind', {kind: 'holiday'}, 'kind'], ['no kind', {kind: undefined}, 'kind'], ['long note', {note: 'س'.repeat(501)}, 'note'],
      ['no child', {studentId: undefined}, 'child'], ['empty child', {studentId: ''}, 'child'], ['unknown child', {studentId: 'nobody'}, 'child'], ['no school', {schoolId: undefined}, 'child'],
      ['unknown school', {schoolId: 'ffffffffffff'}, 'child'], ['another school', {schoolId: B.id}, 'child'], ['someone else’s child', {studentId: childAB_A.id}, 'child'],
    ];
    for (const [label, change, problem] of wrong) {
      const answer = await call(sessions.parent.a, '/api/parent/absence', {method: 'POST', body: {op: 'create', ...base, ...change}});
      assert.equal(answer.status, 400, `${label}: ${answer.text}`);
      assert.equal(answer.json.problem, problem, label);
    }
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices'))[0].n, before);
  });

  await check('a child who is no longer an active student cannot be reported, and nor can one whose record carries another number', async () => {
    const table = `tenant_${A.id}_students`;
    const body = {schoolId: A.id, studentId: childA.id, from: schoolDay(10), to: schoolDay(10)};
    await DB.prepare(`UPDATE ${table} SET active=0 WHERE id=?`).bind(childA.id).run();
    assert.equal((await tell('a', body)).status, 400);
    await DB.prepare(`UPDATE ${table} SET active=1, phone='0500000000' WHERE id=?`).bind(childA.id).run();
    assert.equal((await tell('a', body)).status, 400);
    await DB.prepare(`UPDATE ${table} SET phone=? WHERE id=?`).bind(childA.phone, childA.id).run();
    assert.equal((await tell('a', body)).status, 200);
  });

  await check('a parent with children in two schools reports in each, and every notice lands in the right school', async () => {
    const one1 = await tell('ab', {schoolId: A.id, studentId: childAB_A.id, from: schoolDay(1), to: schoolDay(1)});
    const one2 = await tell('ab', {schoolId: B.id, studentId: childAB_B.id, from: schoolDay(1), to: schoolDay(1)});
    assert.equal(one1.status, 200, one1.text);
    assert.equal(one2.status, 200, one2.text);
    assert.equal((await one('SELECT school_id FROM khotwa_absence_notices WHERE id=?', one1.json.id)).school_id, A.id);
    assert.equal((await one('SELECT school_id FROM khotwa_absence_notices WHERE id=?', one2.json.id)).school_id, B.id);
    assert.equal((await tell('ab', {schoolId: B.id, studentId: childAB_A.id, from: schoolDay(2), to: schoolDay(2)})).status, 400, 'her child of school a is not a child of school b');
  });

  await check('a parent sees her own notices only, with what each button may do, and none of anyone else’s details', async () => {
    const mine = await parentGet('a');
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.json.today, today);
    assert.equal(mine.json.lastDay, lastNoticeDay(today, mine.json.holidays), 'the last day counts the school days, holidays left out');
    assert.equal(mine.json.schoolDaysAhead, ABSENCE_LIMITS.schoolDaysAhead);
    assert.equal(mine.json.earliestDay, earliestNoticeDay(today, mine.json.holidays), 'the form is told how far back an excuse may go');
    assert.equal(mine.json.pastSchoolDays, 5);
    assert.equal(mine.json.fileBytes, 2 * 1024 * 1024);
    assert.deepEqual(mine.json.fileTypes, ['application/pdf', 'image/jpeg']);
    assert.ok(Array.isArray(mine.json.holidays));
    assert.ok(mine.json.notices.length >= 3 && mine.json.notices.every((n) => n.studentId === childA.id), 'only her child');
    assert.ok(mine.json.notices.every((n) => n.can && n.status === 'active' && typeof n.seen === 'boolean' && n.review === 'under_review'), 'every saved request is «under review» until the school reads it');
    const ordered = mine.json.notices.map((n) => n.from);
    assert.deepEqual(ordered, [...ordered].sort(), 'the soonest first');
    for (const secret of [phones.ab, phones.a, 'parent_phone', 'file_key', childAB_A.id, childAB_B.id]) assert.ok(!mine.text.includes(secret), `the answer holds ${secret}`);
    assert.deepEqual((await parentGet('ab')).json.notices.map((n) => n.studentId).sort(), [childAB_A.id, childAB_B.id].sort());
    assert.deepEqual((await parentGet('b')).json.notices, [], 'a parent who told the school nothing sees nothing');
  });

  await check('the cross-site and wrong-format requests are refused, and nothing is stored', async () => {
    const before = (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices'))[0].n;
    const data = {schoolId: A.id, studentId: childA.id, from: schoolDay(11), to: schoolDay(11)};
    assert.equal((await tell('a', data, {headers: {origin: 'https://evil.example'}})).status, 403);
    assert.equal((await tell('a', data, {headers: {'sec-fetch-site': 'cross-site'}})).status, 403);
    assert.equal((await call(sessions.parent.a, '/api/parent/absence', {method: 'POST', headers: {'content-type': 'text/plain'}, body: undefined})).status, 403);
    assert.equal((await edit('a', {op: 'explode'})).status, 400);
    assert.equal((await call(sessions.parent.a, '/api/parent/absence', {method: 'POST', body: [1, 2]})).status, 400);
    assert.equal((await edit('a', {op: 'create', note: 'س'.repeat(5000)})).status, 413);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices'))[0].n, before);
  });

  await check('a notice can be moved to other days before its first day, and Student Affairs sees it as new again', async () => {
    await DB.prepare("UPDATE khotwa_absence_notices SET seen_at='2026-12-07T05:00:00Z', seen_by_name='الوكيل' WHERE id=?").bind(first).run();
    const moved = await edit('a', {op: 'update', id: first, from: schoolDay(2), to: schoolDay(3), kind: 'sick', note: 'تغيّر السبب'});
    assert.equal(moved.status, 200, moved.text);
    const row = await one('SELECT * FROM khotwa_absence_notices WHERE id=?', first);
    assert.deepEqual({kind: row.kind, note: row.note, seen: row.seen_at, by: row.seen_by_name}, {kind: 'sick', note: 'تغيّر السبب', seen: '', by: ''});
    // the same days are fine for the notice itself (it is not its own overlap), other days of the same child are not
    assert.equal((await edit('a', {op: 'update', id: first, from: schoolDay(2), to: schoolDay(4), kind: 'sick', note: ''})).status, 409, 'it would cover the notice of the fourth school day');
    assert.equal((await edit('a', {op: 'update', id: first, from: schoolDay(2), to: schoolDay(3), kind: 'sick', note: ''})).status, 200);
    assert.equal((await edit('a', {op: 'update', id: first, from: '2026-11-29', to: schoolDay(3), kind: 'sick'})).json.problem, 'past');
    assert.equal((await edit('ab', {op: 'update', id: first, from: schoolDay(2), to: schoolDay(3), kind: 'sick'})).status, 404, 'not hers');
    assert.equal((await edit('a', {op: 'update', id: 'nothing', from: schoolDay(2), to: schoolDay(3), kind: 'sick'})).status, 404);
    assert.equal((await edit('a', {op: 'update', from: schoolDay(2), to: schoolDay(3), kind: 'sick'})).status, 404);
  });

  await check('a notice for today cannot be moved, but it can be taken back; a started one is ended, not erased', async () => {
    const now = new Date().toISOString();
    const insert = (id, student, from, to) => DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,grade,classroom,parent_phone,from_day,to_day,kind,note,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'sick','','active',?,?)")
      .bind(id, A.id, student.id, student.name, student.grade, student.classroom, phones.ab, from, to, now, now).run();
    // today's notice
    const sameDay = await tell('ab', {schoolId: A.id, studentId: childAB_A.id, from: today, to: today});
    assert.equal(sameDay.status, 200, sameDay.text);
    const locked = await edit('ab', {op: 'update', id: sameDay.json.id, from: schoolDay(2), to: schoolDay(2), kind: 'sick'});
    assert.equal(locked.status, 409);
    assert.equal(locked.json.problem, 'locked');
    const taken = await edit('ab', {op: 'cancel', id: sameDay.json.id});
    assert.equal(taken.status, 200, taken.text);
    assert.equal(taken.json.result, 'cancelled');
    assert.equal((await one('SELECT status, cancelled_at FROM khotwa_absence_notices WHERE id=?', sameDay.json.id)).status, 'cancelled');
    // a run that began on Sunday and ends on Wednesday, cancelled on Monday: Sunday stays on record, Monday to Wednesday are taken back
    await insert('started-1', childAB_A, '2026-12-06', '2026-12-09');
    const ended = await edit('ab', {op: 'cancel', id: 'started-1'});
    assert.equal(ended.status, 200, ended.text);
    assert.equal(ended.json.result, 'ended');
    assert.deepEqual(await one("SELECT status, from_day, to_day FROM khotwa_absence_notices WHERE id='started-1'"), {status: 'active', from_day: '2026-12-06', to_day: '2026-12-06'});
    // a finished notice has nothing left to cancel; a cancelled one nothing to move
    assert.equal((await edit('ab', {op: 'cancel', id: 'started-1'})).status, 409);
    assert.equal((await edit('ab', {op: 'cancel', id: sameDay.json.id})).status, 409);
    assert.equal((await edit('ab', {op: 'update', id: sameDay.json.id, from: schoolDay(2), to: schoolDay(2), kind: 'sick'})).status, 409);
    assert.equal((await edit('a', {op: 'cancel', id: sameDay.json.id})).status, 404, 'not hers');
    // the day is free again once it is cancelled
    const again = await tell('ab', {schoolId: A.id, studentId: childAB_A.id, from: today, to: today, kind: 'travel', note: 'سفر قصير'});
    assert.equal(again.status, 200, again.text);
    todayNotice = again.json.id;
  });

  await check('an attachment is a PDF or a JPG, read from its own bytes, kept in storage, and replaced by the next one', async () => {
    const notice = await tell('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(14), to: schoolDay(14), kind: 'hospital'});
    const id = notice.json.id;
    assert.equal((await upload('a', id, new TextEncoder().encode('not a file'), 'evil.jpg')).json.problem, 'file_type', 'the name says jpg, the bytes say otherwise');
    assert.equal((await upload('a', id, PNG, 'photo.png')).json.problem, 'file_type', 'a PNG is not one of the two kinds');
    assert.equal((await upload('a', id, new Uint8Array(0), 'empty.png')).json.problem, 'no_file');
    assert.equal((await upload('a', id, new Uint8Array(ABSENCE_LIMITS.fileBytes + 1).fill(1), 'big.pdf')).status, 413);
    assert.equal(objects.size, 0, 'nothing was stored for the refused files');
    const stored = await upload('a', id, JPG, 'report.jpg');
    assert.equal(stored.status, 200, stored.text);
    const row = await one('SELECT * FROM khotwa_absence_notices WHERE id=?', id);
    assert.deepEqual({name: row.file_name, mime: row.file_mime, size: row.file_size, inStore: objects.has(row.file_key)}, {name: 'report.jpg', mime: 'image/jpeg', size: JPG.length, inStore: true});
    assert.ok(row.file_key.startsWith(`absence-notices/${A.id}/${id}/`));
    const firstKey = row.file_key;
    assert.equal((await upload('a', id, PDF, 'second.pdf')).status, 200, 'a second file replaces the first');
    const after = await one('SELECT * FROM khotwa_absence_notices WHERE id=?', id);
    assert.deepEqual({name: after.file_name, mime: after.file_mime, old: objects.has(firstKey), now: objects.has(after.file_key)}, {name: 'second.pdf', mime: 'application/pdf', old: false, now: true});
    assert.equal(objects.size, 1);
    assert.equal((await upload('ab', id, JPG)).status, 404, 'not hers');
    assert.equal((await upload('a', 'nothing', JPG)).status, 404);
    // a parent downloads her own file, as a download, and nobody else's
    const mine = await call(sessions.parent.a, `/api/parent/absence/file?id=${id}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.response.headers.get('content-type'), 'application/pdf');
    assert.match(mine.response.headers.get('content-disposition'), /^attachment/);
    assert.equal(mine.response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(mine.text, '%PDF-1.4 test');
    assert.equal((await call(sessions.parent.ab, `/api/parent/absence/file?id=${id}`)).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/absence/file?id=nothing')).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/absence/file')).status, 404);
    // the list says there is a file, not where it is
    const listed = (await parentGet('a')).json.notices.find((n) => n.id === id);
    assert.deepEqual(listed.file, {name: 'second.pdf', mime: 'application/pdf', size: PDF.length});
    // a cross-site upload is refused
    const form = new FormData(); form.append('id', id); form.append('file', new File([JPG], 'x.jpg'));
    assert.equal((await call(sessions.parent.a, '/api/parent/absence/file', {method: 'POST', body: form, headers: {origin: 'https://evil.example'}})).status, 403);
    // removing it deletes it from storage
    assert.equal((await edit('a', {op: 'remove_file', id})).status, 200);
    assert.equal(objects.size, 0);
    assert.equal((await one('SELECT file_key FROM khotwa_absence_notices WHERE id=?', id)).file_key, '');
    assert.equal((await call(sessions.parent.a, `/api/parent/absence/file?id=${id}`)).status, 404);
    // and cancelling a notice takes its file with it
    assert.equal((await upload('a', id, JPG)).status, 200);
    assert.equal(objects.size, 1);
    assert.equal((await edit('a', {op: 'cancel', id})).status, 200);
    assert.equal(objects.size, 0, 'the attachment of a cancelled notice is deleted');
  });

  await check('a parent may make twenty notices a day and no more', async () => {
    const now = new Date().toISOString();
    for (let n = 0; n < ABSENCE_LIMITS.perParentPerDay; n++) {
      await DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,parent_phone,from_day,to_day,kind,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'sick','cancelled',?,?)").bind(`limit-${n}`, B.id, `limit-student-${n}`, 'x', phones.b, schoolDay(1), schoolDay(1), now, now).run();
    }
    const answer = await tell('b', {schoolId: B.id, studentId: seeded[B.id].students.id, from: schoolDay(1), to: schoolDay(1)});
    assert.equal(answer.status, 429, answer.text);
    assert.equal(answer.json.problem, 'limit');
    await DB.prepare("DELETE FROM khotwa_absence_notices WHERE id LIKE 'limit-%'").run();
    assert.equal((await tell('b', {schoolId: B.id, studentId: seeded[B.id].students.id, from: schoolDay(1), to: schoolDay(1)})).status, 200);
  });

  // -- the school's side --------------------------------------------------------------------------------------------------------------

  await check('the school’s route is for Student Affairs and the administrator only', async () => {
    const cookies = {anonymous: '', manager: sessions.manager.a, parent: sessions.parent.a, officer: sessions.officer.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/absence-notices')).allowed, false, `${who} GET`);
      assert.equal((await gate(cookie, '/api/absence-notices', {method: 'POST'})).allowed, false, `${who} POST`);
    }
    for (const [who, cookie] of Object.entries({deputy: sessions.deputy.a, deputyDefault: sessions.deputy.default, admin: sessions.admin.default, adminInSchool: sessions.admin.a})) assert.equal((await gate(cookie, '/api/absence-notices')).allowed, true, who);
  });

  await check('the morning list holds the notices that cover the day, by class and name, with its counts, and nothing of another school', async () => {
    const list = await staffList(sessions.deputy.a);
    assert.equal(list.status, 200, list.text);
    assert.equal(list.json.day, today);
    assert.ok(list.json.notices.length >= 1 && list.json.notices.every((n) => n.from <= today && n.to >= today), 'every notice covers today');
    assert.ok(list.json.notices.some((n) => n.id === todayNotice && n.studentName === childAB_A.name && n.kind === 'travel' && n.note === 'سفر قصير'));
    assert.deepEqual(list.json.counts, {total: list.json.notices.length, unseen: list.json.notices.filter((n) => !n.seen).length});
    for (const secret of [phones.ab, phones.a, 'parent_phone', 'file_key', childAB_B.id, seeded[B.id].students.id]) assert.ok(!list.text.includes(secret), `the list holds ${secret}`);
    const b = await staffList(sessions.deputy.b);
    assert.ok(b.json.notices.every((n) => n.studentId === childAB_B.id || n.studentId === seeded[B.id].students.id), 'school b sees school b only');
    const count = await staffList(sessions.deputy.a, '?count=1');
    // The notice a parent ended earlier in this run (its days still to come were taken back) now lies in the past, inside the five school days.
    const pastUnread = (await staffList(sessions.deputy.a, '?scope=past')).json.counts.unseen;
    assert.ok(pastUnread >= 1);
    assert.deepEqual(count.json, {today: list.json.notices.length, unseen: list.json.counts.unseen + pastUnread, past: pastUnread});
    assert.equal((await staffList(sessions.deputy.a, '?day=2026-02-30')).status, 400);
    const next = await staffList(sessions.deputy.a, `?day=${schoolDay(1)}`);
    assert.ok(next.json.notices.some((n) => n.studentId === childAB_A.id) && !next.json.notices.some((n) => n.id === todayNotice), 'another day lists the notices that cover it');
  });

  await check('the coming notices are those that start after today', async () => {
    const upcoming = await staffList(sessions.deputy.a, '?scope=upcoming');
    assert.equal(upcoming.status, 200, upcoming.text);
    assert.equal(upcoming.json.upcoming, true);
    assert.ok(upcoming.json.notices.length >= 3 && upcoming.json.notices.every((n) => n.from > today));
    assert.ok(!upcoming.json.notices.some((n) => n.id === todayNotice), 'a notice that began today is not «coming»');
    const froms = upcoming.json.notices.map((n) => n.from);
    assert.deepEqual(froms, [...froms].sort(), 'the soonest first');
  });

  await check('a child who is no longer an active student drops out of the list', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`UPDATE ${table} SET active=0 WHERE id=?`).bind(childAB_A.id).run();
    assert.ok(!(await staffList(sessions.deputy.a)).json.notices.some((n) => n.studentId === childAB_A.id));
    await DB.prepare(`UPDATE ${table} SET active=1 WHERE id=?`).bind(childAB_A.id).run();
    assert.ok((await staffList(sessions.deputy.a)).json.notices.some((n) => n.studentId === childAB_A.id));
  });

  await check('Student Affairs marks notices as read, only its own school’s, and the parent sees that the school read it', async () => {
    const before = (await staffList(sessions.deputy.a)).json.counts.unseen;
    assert.ok(before >= 1);
    const other = (await one('SELECT id FROM khotwa_absence_notices WHERE school_id=? AND status=\'active\' LIMIT 1', B.id)).id;
    const read = await call(sessions.deputy.a, '/api/absence-notices', {method: 'POST', body: {op: 'seen', ids: [todayNotice, other, 'nothing']}});
    assert.equal(read.status, 200, read.text);
    const row = await one('SELECT seen_at, seen_by_name FROM khotwa_absence_notices WHERE id=?', todayNotice);
    assert.ok(row.seen_at && row.seen_by_name, 'read, with the name of who read it');
    assert.equal((await one('SELECT seen_at FROM khotwa_absence_notices WHERE id=?', other)).seen_at, '', 'another school’s notice is untouched');
    const after = (await staffList(sessions.deputy.a, '?count=1')).json;
    assert.equal(after.unseen - after.past, before - 1, 'today\'s unread number fell by one');
    assert.equal((await parentGet('ab')).json.notices.find((n) => n.id === todayNotice).seen, true);
    const firstReader = row.seen_by_name;
    await call(sessions.admin.a, '/api/absence-notices', {method: 'POST', body: {op: 'seen', ids: [todayNotice]}});
    assert.equal((await one('SELECT seen_by_name FROM khotwa_absence_notices WHERE id=?', todayNotice)).seen_by_name, firstReader, 'the first reader stays');
  });

  await check('the school’s write refuses a wrong request, a foreign origin and a view-only role', async () => {
    const post = (cookie, body, init = {}) => call(cookie, '/api/absence-notices', {method: 'POST', body, ...init});
    assert.equal((await post(sessions.deputy.a, {op: 'delete', ids: [todayNotice]})).status, 400);
    assert.equal((await post(sessions.deputy.a, {op: 'seen'})).status, 400);
    assert.equal((await post(sessions.deputy.a, {op: 'seen', ids: []})).status, 400);
    assert.equal((await post(sessions.deputy.a, {op: 'seen', ids: [1, 2]})).status, 400);
    assert.equal((await post(sessions.deputy.a, [1])).status, 400);
    assert.equal((await post(sessions.deputy.a, {op: 'seen', ids: [todayNotice]}, {headers: {origin: 'https://evil.example'}})).status, 403);
    assert.equal((await post(sessions.deputy.a, {op: 'seen', ids: ['x'.repeat(9000)]})).status, 413);
  });

  await check('Student Affairs downloads the attachment of its own school’s notice and no other school’s', async () => {
    const withFile = (await tell('ab', {schoolId: A.id, studentId: childAB_A.id, from: schoolDay(20), to: schoolDay(20), kind: 'hospital'})).json.id;
    assert.equal((await upload('ab', withFile, JPG, 'xray.jpg')).status, 200);
    const got = await call(sessions.deputy.a, `/api/absence-notices?file=${withFile}`);
    assert.equal(got.status, 200);
    assert.equal(got.response.headers.get('content-type'), 'image/jpeg');
    assert.match(got.response.headers.get('content-disposition'), /^attachment/);
    assert.equal((await call(sessions.deputy.a, `/api/absence-notices?file=${withFile}&view=1`)).response.headers.get('content-disposition').startsWith('inline'), true, 'a photo can be shown inline');
    assert.equal((await call(sessions.deputy.b, `/api/absence-notices?file=${withFile}`)).status, 404, 'another school cannot');
    assert.equal((await call(sessions.deputy.a, '/api/absence-notices?file=nothing')).status, 404);
    assert.equal((await call(sessions.deputy.a, '/api/absence-notices?file=')).status, 404);
    const listed = (await staffList(sessions.deputy.a, '?scope=upcoming')).json.notices.find((n) => n.id === withFile);
    assert.deepEqual(listed.file, {name: 'xray.jpg', mime: 'image/jpeg', size: JPG.length});
  });

  // -- the excuse of the picture: one request, the report with it, and the five school days -----------------------------------------------

  await check('the excuse form is saved in one request with its report, «under review», and the report is stored with it', async () => {
    const before = objects.size;
    const answer = await send('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(16), to: schoolDay(17), kind: 'sick', note: '  مراجعة طبية.  '}, {bytes: pdfOf(1000), name: 'تقرير طبي.pdf'});
    assert.equal(answer.status, 200, answer.text);
    const row = await one('SELECT * FROM khotwa_absence_notices WHERE id=?', answer.json.id);
    assert.deepEqual({kind: row.kind, note: row.note, name: row.file_name, mime: row.file_mime, size: row.file_size, status: row.status, seen: row.seen_at, stored: objects.has(row.file_key)},
      {kind: 'sick', note: 'مراجعة طبية.', name: 'تقرير طبي.pdf', mime: 'application/pdf', size: 1000, status: 'active', seen: '', stored: true});
    assert.ok(row.file_key.startsWith(`absence-notices/${A.id}/${row.id}/`));
    assert.equal(objects.size, before + 1);
    const listed = (await parentGet('a')).json.notices.find((n) => n.id === row.id);
    assert.equal(listed.review, 'under_review');
    assert.deepEqual(listed.file, {name: 'تقرير طبي.pdf', mime: 'application/pdf', size: 1000});
    assert.equal(listed.studentName, childA.name, 'the list says which child each request is for');
    assert.ok(!JSON.stringify(listed).includes(row.file_key), 'the storage key is never shown');
    const mine = await call(sessions.parent.a, `/api/parent/absence/file?id=${row.id}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.response.headers.get('content-type'), 'application/pdf');
    const school = await call(sessions.deputy.a, `/api/absence-notices?file=${row.id}`);
    assert.equal(school.status, 200, 'Student Affairs opens the same report');
  });

  await check('the same form without a report, and a reason is optional for every kind of absence', async () => {
    const before = objects.size;
    const none = await send('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(18), to: schoolDay(18), kind: 'other'}, null);
    assert.equal(none.status, 200, none.text);
    const row = await one('SELECT * FROM khotwa_absence_notices WHERE id=?', none.json.id);
    assert.deepEqual({kind: row.kind, note: row.note, file: row.file_key, name: row.file_name}, {kind: 'other', note: '', file: '', name: ''});
    assert.equal(objects.size, before);
    for (const [kind, offset] of [['hospital', 5], ['sick', 6], ['travel', 7], ['family', 9]]) {
      const answer = await tell('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(offset), to: schoolDay(offset), kind});
      assert.equal(answer.status, 200, `${kind}: ${answer.text}`);
    }
  });

  await check('a refused request stores no report: the wrong kind of file, a file over 2 MB, wrong days, another origin', async () => {
    const count = async () => (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices'))[0].n;
    const notices = await count();
    const stored = objects.size;
    const base = {schoolId: A.id, studentId: childA.id, from: schoolDay(11), to: schoolDay(11)};
    const wrong = [
      ['a PNG', {bytes: PNG, name: 'photo.png'}, 400, 'file_type'],
      ['a page that says jpg', {bytes: new TextEncoder().encode('<html>'), name: 'x.jpg'}, 400, 'file_type'],
      ['a PDF one byte over 2 MB', {bytes: pdfOf(ABSENCE_LIMITS.fileBytes + 1), name: 'big.pdf'}, 413, 'file_big'],
    ];
    for (const [label, file, status, problem] of wrong) {
      const answer = await send('a', base, file);
      assert.equal(answer.status, status, `${label}: ${answer.text}`);
      assert.equal(answer.json.problem, problem, label);
    }
    const friday = await send('a', {...base, from: '2026-12-11', to: '2026-12-11'}, {bytes: JPG, name: 'x.jpg'});
    assert.equal(friday.json.problem, 'school_day', 'wrong days are refused with the report in hand');
    const another = await send('a', base, {bytes: JPG, name: 'x.jpg'}, {headers: {origin: 'https://evil.example'}});
    assert.equal(another.status, 403);
    const crossSite = await send('a', base, {bytes: JPG, name: 'x.jpg'}, {headers: {'sec-fetch-site': 'cross-site'}});
    assert.equal(crossSite.status, 403);
    const notCreate = await send('a', {...base, op: 'cancel', id: first}, {bytes: JPG, name: 'x.jpg'});
    assert.equal(notCreate.status, 400, 'a report goes only with a new request');
    assert.equal(await count(), notices, 'no request was saved');
    assert.equal(objects.size, stored, 'no file was left in storage');
  });

  await check('exactly 2 MB is accepted, a JPG is read from its own bytes, and a file field with nothing in it is no report', async () => {
    const exact = await send('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(11), to: schoolDay(11)}, {bytes: pdfOf(ABSENCE_LIMITS.fileBytes), name: 'exact.pdf'});
    assert.equal(exact.status, 200, exact.text);
    assert.equal((await one('SELECT file_size, file_mime FROM khotwa_absence_notices WHERE id=?', exact.json.id)).file_size, ABSENCE_LIMITS.fileBytes);
    const jpg = await send('a', {schoolId: A.id, studentId: childA.id, from: schoolDay(12), to: schoolDay(12)}, {bytes: JPG, name: 'whatever.pdf'});
    assert.equal(jpg.status, 200, jpg.text);
    assert.equal((await one('SELECT file_mime, file_name FROM khotwa_absence_notices WHERE id=?', jpg.json.id)).file_mime, 'image/jpeg', 'the name says pdf, the bytes say jpeg');
    const form = new FormData();
    for (const [name, value] of Object.entries({op: 'create', kind: 'family', schoolId: A.id, studentId: childA.id, from: schoolDay(13), to: schoolDay(13)})) form.append(name, value);
    form.append('file', new File([], ''));
    const empty = await call(sessions.parent.a, '/api/parent/absence', {method: 'POST', body: form});
    assert.equal(empty.status, 200, empty.text);
    assert.equal((await one('SELECT file_key FROM khotwa_absence_notices WHERE id=?', empty.json.id)).file_key, '');
  });

  let pastExcuse, pastRange;
  await check('an absence already behind is excused until the fifth school day after it, with its report', async () => {
    const earliest = earliestNoticeDay(today);
    assert.equal(earliest, '2026-11-30');
    const first = await send('a', {schoolId: A.id, studentId: childA.id, from: earliest, to: earliest, kind: 'hospital', note: 'موعد سابق'}, {bytes: JPG, name: 'visit.jpg'});
    assert.equal(first.status, 200, first.text);
    pastExcuse = first.json.id;
    const range = await tell('a', {schoolId: A.id, studentId: childA.id, from: '2026-12-02', to: '2026-12-03'});
    assert.equal(range.status, 200, range.text);
    pastRange = range.json.id;
    const sunday = await tell('a', {schoolId: A.id, studentId: childA.id, from: '2026-12-06', to: '2026-12-06'});
    assert.equal(sunday.status, 200, `yesterday: ${sunday.text}`);
    const tooOld = await tell('a', {schoolId: A.id, studentId: childA.id, from: '2026-11-26', to: '2026-11-26'});
    assert.equal(tooOld.status, 400);
    assert.equal(tooOld.json.problem, 'past');
    assert.match(tooOld.json.error, /5 أيام دراسية/);
    assert.equal((await tell('a', {schoolId: A.id, studentId: childA.id, from: '2026-12-04', to: '2026-12-04'})).json.problem, 'school_day', 'a day gone that was a Friday is still no school day');
    const again = await tell('a', {schoolId: A.id, studentId: childA.id, from: '2026-12-03', to: '2026-12-03'});
    assert.equal(again.status, 409, 'the same child cannot excuse a day twice');
    assert.equal(again.json.problem, 'overlap');
    // A request that starts inside the window and runs up to today is one request for both: it also covers today.
    const across = await tell('ab', {schoolId: B.id, studentId: childAB_B.id, from: '2026-12-03', to: today, kind: 'family'});
    assert.equal(across.status, 200, across.text);
  });

  await check('the parent sees an excuse for a day gone «under review», and has nothing left to cancel or attach on it', async () => {
    const mine = (await parentGet('a')).json;
    const listed = mine.notices.find((n) => n.id === pastExcuse);
    assert.ok(listed, 'the list reaches back to the earliest day that can still be excused');
    assert.equal(listed.review, 'under_review');
    assert.deepEqual(listed.can, {change: false, cancel: false, end: null, attach: false});
    assert.equal((await edit('a', {op: 'cancel', id: pastExcuse})).status, 409, 'a finished request cannot be cancelled');
    assert.equal((await upload('a', pastExcuse, JPG)).status, 409, 'and has no report to add');
    const ordered = mine.notices.map((n) => n.from);
    assert.deepEqual(ordered, [...ordered].sort());
  });

  await check('Student Affairs reads the excuses for days gone in their own list, with a number on the menu', async () => {
    const earliest = earliestNoticeDay(today);
    // an old one, outside the five school days, is not in the list
    const now = new Date().toISOString();
    await DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,parent_phone,from_day,to_day,kind,status,created_at,updated_at) VALUES('too-old',?,?,'قديم',?,'2026-11-15','2026-11-16','sick','active',?,?)").bind(A.id, childA.id, phones.a, now, now).run();
    const past = await staffList(sessions.deputy.a, '?scope=past');
    assert.equal(past.status, 200, past.text);
    assert.equal(past.json.past, true);
    assert.equal(past.json.upcoming, false);
    assert.equal(past.json.day, null);
    const ids = past.json.notices.map((n) => n.id);
    assert.ok(ids.includes(pastExcuse) && ids.includes(pastRange), 'the excuses are listed');
    assert.ok(!ids.includes('too-old'), 'one older than the window is not');
    assert.ok(past.json.notices.every((n) => n.to < today && n.to >= earliest), 'every one ended before today and inside the window');
    assert.ok(past.json.notices.find((n) => n.id === pastExcuse).file, 'its report is there to open');
    assert.ok(past.json.notices.every((n) => !('studentPhone' in n) && !JSON.stringify(n).includes(phones.a)), 'no phone');
    assert.deepEqual(past.json.counts, {total: past.json.notices.length, unseen: past.json.notices.filter((n) => !n.seen).length});
    const todayIds = (await staffList(sessions.deputy.a)).json.notices.map((n) => n.id);
    assert.ok(!todayIds.includes(pastExcuse), 'a past excuse is not on today\'s list');
    const count = (await staffList(sessions.deputy.a, '?count=1')).json;
    const todayUnseen = (await staffList(sessions.deputy.a)).json.counts.unseen;
    assert.equal(count.past, past.json.counts.unseen, 'the menu says how many are past excuses');
    assert.equal(count.unseen, todayUnseen + past.json.counts.unseen, 'and counts them with today\'s');
    assert.ok(count.past >= 2);
    assert.deepEqual((await staffList(sessions.deputy.b, '?scope=past')).json.notices.filter((n) => n.studentId === childA.id), [], 'another school sees none of them');
    // reading them is the review: the parent sees it, and the menu number falls
    const read = await call(sessions.deputy.a, '/api/absence-notices', {method: 'POST', body: {op: 'seen', ids: [pastExcuse, pastRange]}});
    assert.equal(read.status, 200, read.text);
    assert.equal((await parentGet('a')).json.notices.find((n) => n.id === pastExcuse).review, 'reviewed');
    assert.equal((await staffList(sessions.deputy.a, '?count=1')).json.past, count.past - 2);
    await DB.prepare("DELETE FROM khotwa_absence_notices WHERE id='too-old'").run();
  });

  // -- the absence officer ------------------------------------------------------------------------------------------------------------

  await check('the absence officer’s list starts a notified child absent, saves it with the officer’s first write, and closing the class keeps it', async () => {
    setClock('2026-12-07T04:30:00Z'); // 07:30 in Riyadh: before the officer's 10:00 lock
    await harness.renewSessions();
    const table = `tenant_${A.id}_students`;
    const kid = (id, name) => DB.prepare(`INSERT INTO ${table}(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)`).bind(id, name, 'الثالث', 'ز', 'ولي', '0555550001', '', '2026-12-01', '2026-12-01').run();
    await kid('pm-1', 'أول المبلَّغين'); await kid('pm-2', 'ثان لم يبلَّغ'); await kid('pm-3', 'ثالث لم يبلَّغ'); await kid('pm-4', 'رابع المبلَّغين');
    const now = new Date().toISOString();
    for (const [id, student, name] of [['pm-n1', 'pm-1', 'أول المبلَّغين'], ['pm-n4', 'pm-4', 'رابع المبلَّغين']]) {
      await DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,grade,classroom,parent_phone,from_day,to_day,kind,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'sick','active',?,?)").bind(id, A.id, student, name, 'الثالث', 'ز', '0555550001', today, today, now, now).run();
    }
    const officer = sessions.officer.a;
    const list = await call(officer, '/api/absence-officer');
    assert.equal(list.status, 200, list.text);
    const klass = list.json.classes.find((c) => c.grade === 'الثالث' && c.classroom === 'ز');
    assert.deepEqual(klass.students.map((s) => [s.id, s.status, Boolean(s.notified)]).sort(), [['pm-1', 'absent', true], ['pm-2', 'unmarked', false], ['pm-3', 'unmarked', false], ['pm-4', 'absent', true]]);
    // The officer is shown a flag and nothing about why: no kind, no note, no phone.
    for (const secret of ['0555550001', 'sick', 'hospital']) assert.ok(!JSON.stringify(klass).includes(secret), `the officer is not shown ${secret}`);
    assert.equal(await one(`SELECT status FROM tenant_${A.id}_attendance WHERE student_id='pm-1'`), undefined, 'nothing is saved by reading');
    // the officer marks one student present: the same write saves the notified children as absent, with the note
    const marked = await call(officer, '/api/absence-officer', {method: 'POST', body: {op: 'set', studentId: 'pm-2', status: 'present'}});
    assert.equal(marked.status, 200, marked.text);
    const saved = Object.fromEntries((await rows(`SELECT student_id, status, notes FROM tenant_${A.id}_attendance WHERE student_id LIKE 'pm-%'`)).map((r) => [r.student_id, [r.status, r.notes]]));
    assert.deepEqual(saved['pm-1'], ['absent', NOTIFIED_NOTE]);
    assert.deepEqual(saved['pm-4'], ['absent', NOTIFIED_NOTE]);
    assert.deepEqual(saved['pm-2'], ['present', '']);
    assert.equal(saved['pm-3'][0], 'unmarked');
    // the child came after all: the officer's own word wins over the notice, and the next write does not undo it
    assert.equal((await call(officer, '/api/absence-officer', {method: 'POST', body: {op: 'set', studentId: 'pm-4', status: 'present'}})).status, 200);
    const settled = await call(officer, '/api/absence-officer', {method: 'POST', body: {op: 'settle', grade: 'الثالث', classroom: 'ز'}});
    assert.equal(settled.status, 200, settled.text);
    const final = Object.fromEntries((await rows(`SELECT student_id, status FROM tenant_${A.id}_attendance WHERE student_id LIKE 'pm-%'`)).map((r) => [r.student_id, r.status]));
    assert.deepEqual(final, {'pm-1': 'absent', 'pm-2': 'present', 'pm-3': 'present', 'pm-4': 'present'});
    assert.ok((await one(`SELECT completed FROM tenant_${A.id}_attendance_rounds WHERE grade='الثالث' AND classroom='ز'`)).completed, 'the round is complete');
  });

  await check('closing a class with a notified child and no other write marks him absent, not present', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`INSERT INTO ${table}(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('pm-5','خامس مبلَّغ','الثالث','ح','ولي','0555550002','',1,'2026-12-01','2026-12-01')`).run();
    await DB.prepare(`INSERT INTO ${table}(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('pm-6','سادس حاضر','الثالث','ح','ولي','0555550002','',1,'2026-12-01','2026-12-01')`).run();
    const now = new Date().toISOString();
    await DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,grade,classroom,parent_phone,from_day,to_day,kind,status,created_at,updated_at) VALUES('pm-n5',?,'pm-5','خامس مبلَّغ','الثالث','ح','0555550002',?,?,'family','active',?,?)").bind(A.id, today, today, now, now).run();
    const settled = await call(sessions.officer.a, '/api/absence-officer', {method: 'POST', body: {op: 'settle', grade: 'الثالث', classroom: 'ح'}});
    assert.equal(settled.status, 200, settled.text);
    const final = Object.fromEntries((await rows(`SELECT student_id, status, notes FROM tenant_${A.id}_attendance WHERE student_id IN ('pm-5','pm-6')`)).map((r) => [r.student_id, [r.status, r.notes]]));
    assert.deepEqual(final, {'pm-5': ['absent', NOTIFIED_NOTE], 'pm-6': ['present', '']});
  });

  await check('a notice of another school, a cancelled one and one for another day do not mark anybody', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`INSERT INTO ${table}(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('pm-7','سابع','الثالث','ط','ولي','0555550003','',1,'2026-12-01','2026-12-01')`).run();
    const now = new Date().toISOString();
    const put = (id, school, from, to, status) => DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,grade,classroom,parent_phone,from_day,to_day,kind,status,created_at,updated_at) VALUES(?,?,'pm-7','سابع','الثالث','ط','0555550003',?,?,'sick',?,?,?)").bind(id, school, from, to, status, now, now).run();
    await put('pm-n7a', B.id, today, today, 'active');
    await put('pm-n7b', A.id, today, today, 'cancelled');
    await put('pm-n7c', A.id, schoolDay(1), schoolDay(2), 'active');
    const klass = (await call(sessions.officer.a, '/api/absence-officer')).json.classes.find((c) => c.grade === 'الثالث' && c.classroom === 'ط');
    assert.deepEqual(klass.students.map((s) => [s.status, Boolean(s.notified)]), [['unmarked', false]]);
  });

  // -- what goes with a student and with a school -------------------------------------------------------------------------------------------

  await check('deleting a student in the administrator tool takes his notices and their files with him, and no one else’s', async () => {
    const id = 'absence-test-student';
    await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id, 'طالب للحذف', 'الرابع', 'أ', '', '0500000001', '', '2026-12-01', '2026-12-01').run();
    const now = new Date().toISOString();
    objects.set(`absence-notices/${A.id}/at-1/k`, PNG);
    await DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,parent_phone,from_day,to_day,kind,file_key,file_name,file_mime,file_size,status,created_at,updated_at) VALUES('at-1',?,?,'طالب للحذف','0500000001',?,?,'sick',?,'a.png','image/png',20,'active',?,?)").bind(A.id, id, schoolDay(1), schoolDay(1), `absence-notices/${A.id}/at-1/k`, now, now).run();
    const others = (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE student_id<>?', id))[0].n;
    const otherFiles = objects.size - 1;
    const admin = (body) => call(sessions.admin.default, '/api/admin/students', {method: 'POST', body});
    const preview = await admin({op: 'preview', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only'});
    assert.equal(preview.json.willDelete, 1, preview.text);
    const removed = await admin({op: 'delete', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only', expect: 1, confirmCode: 'CODE-a'});
    assert.equal(removed.status, 200, removed.text);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE student_id=?', id))[0].n, 0);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE student_id<>?', id))[0].n, others);
    assert.equal(objects.has(`absence-notices/${A.id}/at-1/k`), false, 'his attachment is gone from storage');
    assert.equal(objects.size, otherFiles, 'the other attachments stay');
  });

  await check('deleting a school deletes its notices and their files, and leaves the other school’s alone', async () => {
    const mineA = (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE school_id=?', A.id))[0].n;
    assert.ok(mineA > 0 && (await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE school_id=?', B.id))[0].n > 0);
    const now = new Date().toISOString();
    objects.set(`absence-notices/${B.id}/bt-1/k`, PNG);
    await DB.prepare("INSERT INTO khotwa_absence_notices(id,school_id,student_id,student_name,parent_phone,from_day,to_day,kind,file_key,file_name,file_mime,file_size,status,created_at,updated_at) VALUES('bt-1',?,'x','x','0500000009',?,?,'sick',?,'a.png','image/png',20,'active',?,?)").bind(B.id, schoolDay(1), schoolDay(1), `absence-notices/${B.id}/bt-1/k`, now, now).run();
    await DB.prepare(`UPDATE "tenant_${B.id}_school_evidence" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run();
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE school_id=?', B.id))[0].n, 0);
    assert.equal((await rows('SELECT COUNT(*) AS n FROM khotwa_absence_notices WHERE school_id=?', A.id))[0].n, mineA);
    assert.equal(objects.has(`absence-notices/${B.id}/bt-1/k`), false, 'the school’s attachment is gone from storage');
  });
} finally {
  await harness.close();
}

console.log(`Absence notices test passed: ${checks} checks (rules, the 30-school-day limit, the five-school-day window, the 2 MB PDF/JPG report saved with the request, change and cancel, attachments, parent route, school route, the absence officer's pre-mark, privacy between schools and parents, refusals, deletion with a student and a school).`);
