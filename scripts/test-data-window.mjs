// GET /api/data?days=N (lib/data-window.ts, docs/DATA-WINDOW.md): the phone app asks for a window of the day-by-day tables instead of the whole school.
//   - without «days» the answer is what it always was (every row, no «window» key);
//   - with it: marks of the last N days, plus EVERY older «absent» mark (the repeated-absence rule looks at all days) and those marks' rounds;
//   - each student's totals over every mark ever saved come with it, and a wrong «days» is refused;
//   - the same holds for a school that is not the first one (its tables are copies with a prefix).
import assert from 'node:assert/strict';
import {DATA_WINDOW_MAX_DAYS, parseWindowDays, saudiDay, windowSince} from '../lib/data-window.ts';
import {createHarness} from './support/school-harness.mjs';

// ---- 1. The pure rules ---------------------------------------------------------------------------------------------------------
assert.equal(parseWindowDays(null), null);
assert.equal(parseWindowDays(undefined), null);
assert.equal(parseWindowDays(''), null);
assert.equal(parseWindowDays('21'), 21);
assert.equal(parseWindowDays('1'), 1);
assert.equal(parseWindowDays(String(DATA_WINDOW_MAX_DAYS)), DATA_WINDOW_MAX_DAYS);
for (const bad of ['0', '-1', '367', '1.5', 'abc', '1e2', '١٢', ' 7', '00000007x', '99999']) assert.equal(parseWindowDays(bad), 'invalid', `«${bad}» is not a window`);
assert.equal(saudiDay(new Date('2026-12-12T21:30:00.000Z')), '2026-12-13', 'the day is the Saudi day (UTC+3)');
assert.equal(windowSince(1, new Date('2026-12-13T05:00:00.000Z')), '2026-12-13', 'one day is today only');
assert.equal(windowSince(7, new Date('2026-12-13T05:00:00.000Z')), '2026-12-07');
assert.equal(windowSince(14, new Date('2026-01-05T05:00:00.000Z')), '2025-12-23', 'a window crosses the year');
assert.equal(windowSince(2, new Date('2026-03-01T05:00:00.000Z')), '2026-02-28');

// ---- 2. Through the real route, on a real database ----------------------------------------------------------------------------
const harness = await createHarness();
try {
  const {DB, serve, sessions, schools} = harness;
  const day = (offset) => windowSince(offset + 1); // offset 0 = today, 3 = three days ago
  const stamp = (offset) => `${day(offset)}T06:00:00.000Z`;
  const seedSchool = async (school, prefix, tag) => {
    const table = (name) => (prefix ? `tenant_${school.id}_${name}` : name);
    const run = (sql, ...params) => DB.prepare(sql).bind(...params).run();
    const ids = {s1: `${tag}-s1`, s2: `${tag}-s2`, s3: `${tag}-s3`};
    for (const [key, id] of Object.entries(ids)) await run(`INSERT INTO ${table('students')}(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`, id, `${tag} ${key}`, '3', 'a', '', '', '', 1, stamp(40), stamp(40));
    const round = (id, offset) => run(`INSERT INTO ${table('attendance_rounds')}(id,date,grade,classroom,revision,completed,total,actor,actor_id,saved_at,commit_token) VALUES(?,?,?,?,?,?,?,?,?,?,?)`, id, day(offset), '3', 'a', 1, 1, 3, 'x', 'x', stamp(offset), `${id}-c`);
    for (const [id, offset] of [[`${tag}-r-today`, 0], [`${tag}-r-3`, 3], [`${tag}-r-30`, 30], [`${tag}-r-31`, 31], [`${tag}-r-40`, 40]]) await round(id, offset);
    const mark = (id, roundId, student, offset, status) => run(`INSERT INTO ${table('attendance')}(id,round_id,student_id,date,name,grade,classroom,status,notes,actor,actor_id,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, id, roundId, student, day(offset), 'n', '3', 'a', status, '', 'x', 'x', stamp(offset));
    await mark(`${tag}-m1`, `${tag}-r-today`, ids.s1, 0, 'present');   // inside the window
    await mark(`${tag}-m2`, `${tag}-r-3`, ids.s1, 3, 'late');          // inside the window
    await mark(`${tag}-m3`, `${tag}-r-30`, ids.s1, 30, 'present');     // old, not absent: left out
    await mark(`${tag}-m4`, `${tag}-r-30`, ids.s2, 30, 'absent');      // old, absent: kept, with its round
    await mark(`${tag}-m5`, `${tag}-r-31`, ids.s2, 31, 'present');     // old, not absent: left out (its round too)
    await mark(`${tag}-m6`, `${tag}-r-40`, ids.s3, 40, 'present');     // old, not absent: left out
    await mark(`${tag}-m7`, `${tag}-r-today`, ids.s2, 0, 'absent');    // inside the window, absent
    const audit = (id, roundId, offset) => run(`INSERT INTO ${table('attendance_audit')}(id,round_id,revision,actor,actor_id,saved_at,summary) VALUES(?,?,?,?,?,?,?)`, id, roundId, 1, 'x', 'x', stamp(offset), '{}');
    await audit(`${tag}-a-today`, `${tag}-r-today`, 0);
    await audit(`${tag}-a-30`, `${tag}-r-30`, 30);
    return ids;
  };
  const targets = [
    {school: schools.find((entry) => entry.id === 'default'), prefix: false, tag: 'win-default', cookie: sessions.admin.default},
    ...schools.filter((entry) => entry.id !== 'default').slice(0, 1).map((school) => ({school, prefix: true, tag: `win-${school.key}`, cookie: sessions.admin[school.key]})),
  ];
  for (const target of targets) {
    const {school, prefix, tag, cookie} = target;
    const ids = await seedSchool(school, prefix, tag);
    const mine = (rows) => rows.filter((row) => String(row.id).startsWith(tag)).map((row) => row.id).sort();
    const get = async (query) => {
      const response = await serve(cookie, `/api/data${query}`);
      return {status: response.status, body: await response.json()};
    };

    // Without a window: everything, as before.
    const whole = await get('');
    assert.equal(whole.status, 200, `${tag}: no window`);
    assert.deepEqual(mine(whole.body.attendance), [1, 2, 3, 4, 5, 6, 7].map((n) => `${tag}-m${n}`), `${tag}: every mark is sent when no window is asked for`);
    assert.ok(!('window' in whole.body) && !('attendanceCounts' in whole.body), `${tag}: the answer has no new keys without a window`);
    assert.deepEqual(mine(whole.body.attendanceRounds), [0, 3, 30, 31, 40].map((n) => `${tag}-r-${n === 0 ? 'today' : n}`).sort());

    // With a window of 7 days.
    const cut = await get('?days=7');
    assert.equal(cut.status, 200, `${tag}: window of 7 days`);
    assert.deepEqual(mine(cut.body.attendance), [`${tag}-m1`, `${tag}-m2`, `${tag}-m4`, `${tag}-m7`], `${tag}: the last 7 days and every older absent mark`);
    assert.deepEqual(mine(cut.body.attendanceRounds), [`${tag}-r-3`, `${tag}-r-30`, `${tag}-r-today`].sort(), `${tag}: the rounds of those marks, and no other old round`);
    assert.deepEqual(mine(cut.body.attendanceAudit), [`${tag}-a-today`], `${tag}: audit rows of the window only`);
    assert.deepEqual(cut.body.window.days, 7);
    assert.equal(cut.body.window.since, windowSince(7));
    const totals = Object.fromEntries(cut.body.attendanceCounts.filter((row) => Object.values(ids).includes(row.studentId)).map((row) => [`${row.studentId.slice(-2)}:${row.status}`, row.count]));
    assert.deepEqual(totals, {'s1:present': 2, 's1:late': 1, 's2:absent': 2, 's2:present': 1, 's3:present': 1}, `${tag}: totals count every mark ever saved, not just the window`);
    // What is small stays whole.
    assert.equal(cut.body.students.length, whole.body.students.length, `${tag}: all students`);
    assert.equal(cut.body.cases.length, whole.body.cases.length, `${tag}: all cases`);
    assert.deepEqual(Object.keys(cut.body.settings).sort(), Object.keys(whole.body.settings).sort(), `${tag}: all settings`);
    assert.equal(cut.body.absenceEvents.length, whole.body.absenceEvents.length);

    // A window of one day is today only (plus the old absences).
    const today = await get('?days=1');
    assert.deepEqual(mine(today.body.attendance), [`${tag}-m1`, `${tag}-m4`, `${tag}-m7`]);

    // A window wider than the history is the history.
    const wide = await get('?days=366');
    assert.deepEqual(mine(wide.body.attendance), mine(whole.body.attendance));

    // A wrong window is refused, not guessed.
    for (const bad of ['?days=0', '?days=367', '?days=abc', '?days=7.5']) {
      const refused = await get(bad);
      assert.equal(refused.status, 400, `${tag}: ${bad} is refused`);
    }
  }

  // ---- 3. The window never reaches across schools ---------------------------------------------------------------------------
  const other = targets[1];
  if (other) {
    const response = await serve(targets[0].cookie, '/api/data?days=366');
    const text = await response.text();
    assert.ok(!text.includes(other.tag), 'the first school\'s window holds nothing of the other school');
  }
  console.log('GET /api/data window: OK');
} finally {
  await harness.close();
}
