// The student report on a real database: /api/parent/report (a parent, her own children) and /api/student-report (Student Affairs, one student or a class)
// through the real gateway (docs/STUDENT-REPORT.md). The rules themselves are in test-student-report-card.mjs.
//   * who may call each route, and which child a parent may read
//   * only the roll of a finished round, only cases that were not deleted, and an excuse a parent sent counts as an excuse
//   * a parent's copy is built without the free-text columns being read; Student Affairs' copy has them
//   * the period, the school's own calendar and the names that sign
//   * one school never sees another's
// The clock is a Monday morning in Riyadh so the answers do not depend on when the test runs.
import {setClock} from './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});

const harness = await createHarness({officers: true});
try {
  const {sessions, serve, gate, DB, schoolByKey, seeded, sharedChildren} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const childA = seeded[A.id].students;
  const sharedA = sharedChildren[A.id];
  const table = (school, name) => `tenant_${school.id}_${name}`;
  const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
    const response = await serve(cookie, pathname, {method, body});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text};
  };
  const parentReport = (who, query) => call(sessions.parent[who], `/api/parent/report?${query}`);
  const staffReport = (cookie, query) => call(cookie, `/api/student-report?${query}`);
  const mine = `schoolId=${A.id}&studentId=${childA.id}&kind=month`;

  // ---- the school's records ---------------------------------------------------------------------------------------------------------------
  const at = (day, time = '07:15') => new Date(`${day}T${time}:00+03:00`).toISOString();
  const exec = (sql, ...params) => DB.prepare(sql).bind(...params).run();
  const round = (id, completed) => exec(`INSERT INTO ${table(A, 'attendance_rounds')}(id,date,grade,classroom,revision,completed,total,actor,actor_id,saved_at,commit_token) VALUES(?,?,?,?,1,?,1,'seed','seed',?,?)`, id, '2026-12-01', childA.grade, childA.classroom, completed, at('2026-12-01'), `tok-${id}`);
  const roll = (id, roundId, day, status, notes = '') => exec(`INSERT INTO ${table(A, 'attendance')}(id,round_id,student_id,date,name,grade,classroom,status,notes,actor,actor_id,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'seed','seed',?)`, id, roundId, childA.id, day, childA.name, childA.grade, childA.classroom, status, notes, at(day));
  let caseNo = 0;
  const kase = (type, day, {extra = {}, details = 'DETAILS-SECRET', action = 'ACTION-SECRET', deleted = ''} = {}) =>
    exec(`INSERT INTO ${table(A, 'cases')}(id,student_id,type,occurred_at,details,action,actor,actor_id,created_at,extra,deleted_at) VALUES(?,?,?,?,?,?,'seed','seed',?,?,?)`, `rep-case-${++caseNo}`, childA.id, type, at(day), details, action, at(day), JSON.stringify(extra), deleted);

  await round('rep-ok', 1);
  await round('rep-open', 0);
  await roll('rep-a1', 'rep-ok', '2026-12-01', 'present');
  await roll('rep-a2', 'rep-ok', '2026-12-02', 'present');
  await roll('rep-a3', 'rep-ok', '2026-12-03', 'absent', 'ROLL-NOTE-SECRET');
  await roll('rep-a4', 'rep-open', '2026-12-04', 'absent'); // a round nobody finished: not on the report
  await roll('rep-a5', 'rep-ok', '2026-12-06', 'late');
  await roll('rep-a6', 'rep-ok', '2026-12-07', 'present');
  await kase('السلوك الإيجابي', '2026-12-02', {details: 'DETAILS-POSITIVE-SECRET'});
  await kase('المخالفات السلوكية', '2026-12-03', {extra: {violation: 'عدم الالتزام بتعليمات المعلم', actionChoice: 'تنبيه شفهي'}, details: 'DETAILS-VIOLATION-SECRET'});
  await kase('المخالفات السلوكية', '2026-12-06', {extra: {violation: 'أخرى', customViolation: 'CUSTOM-VIOLATION-SECRET'}});
  await kase('التأخر الصباحي', '2026-12-06', {extra: {reason: 'ازدحام الطريق', arrivalTime: '08:12'}});
  await kase('السلوك الإيجابي', '2026-12-04', {deleted: '2026-12-05T00:00:00.000Z'}); // deleted: not on the report
  await kase('التواصل مع ولي الأمر', '2026-12-05'); // a contact with the parent is not about conduct
  const excuse = await call(sessions.parent.a, '/api/parent/absence', {method: 'POST', body: {op: 'create', kind: 'sick', schoolId: A.id, studentId: childA.id, from: '2026-12-03', to: '2026-12-03'}});
  assert.equal(excuse.status, 200, excuse.text);
  await exec(`INSERT OR REPLACE INTO ${table(A, 'settings')}(id,value) VALUES('school','مدرسة الاختبار'),('deputy','وكيل الاختبار'),('principal','مدير الاختبار')`);

  await check('only a signed-in parent reaches the parent route, and only Student Affairs and the administrator reach the school route', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, officer: sessions.officer.a, parent: sessions.parent.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent};
    for (const [who, cookie] of Object.entries(cookies)) {
      assert.equal((await gate(cookie, '/api/parent/report')).allowed, who === 'parent', `${who} → /api/parent/report`);
      assert.equal((await gate(cookie, '/api/student-report')).allowed, ['admin', 'adminInSchool', 'deputy'].includes(who), `${who} → /api/student-report`);
    }
  });

  let parentCard;
  await check('a parent reads her child\'s report: the numbers of the school\'s finished rolls and of the cases that were not deleted', async () => {
    const answer = await parentReport('a', mine);
    assert.equal(answer.status, 200, answer.text);
    parentCard = answer.json.card;
    assert.equal(parentCard.audience, 'parent');
    assert.equal(parentCard.student.name, childA.name);
    assert.equal(parentCard.period.label.ar, 'ديسمبر 2026');
    assert.deepEqual(parentCard.period.from + '..' + parentCard.period.to, '2026-12-01..2026-12-07', 'the month so far: it never reaches past today');
    assert.deepEqual(parentCard.stats, {records: 4, positive: 1, negative: 2, warnings: 1, daysWithRecords: 3, leaves: 0, notes: 0});
    const a = parentCard.attendance;
    assert.deepEqual([a.recorded, a.present, a.late, a.absent, a.excused], [5, 3, 1, 0, 1], 'the unfinished round\'s day is not counted; the excused day is "excused"');
    assert.equal(parentCard.indicators.attendancePct, 80);
    assert.equal(parentCard.summary.level, 'support');
    assert.deepEqual(parentCard.attendance.groups.find((g) => g.status === 'excused').days.map((d) => d.day), ['2026-12-03'], 'the excuse the parent sent');
    assert.equal(parentCard.previous.label.ar, 'نوفمبر 2026');
  });

  await check('the school\'s name and the two who sign come from its settings', async () => {
    assert.equal(parentCard.school, 'مدرسة الاختبار');
    assert.deepEqual(parentCard.signatures, {deputy: 'وكيل الاختبار', principal: 'مدير الاختبار'});
    const other = await call(sessions.parent.b, `/api/parent/report?schoolId=${B.id}&studentId=${seeded[B.id].students.id}&kind=month`);
    assert.equal(other.status, 200, other.text);
    assert.ok(other.json.card.school.length > 0, 'a school with no settings falls back to its name on the platform');
    assert.deepEqual(other.json.card.signatures, {deputy: '', principal: ''});
  });

  await check('a parent\'s copy has no free text, and the database was not asked for it', async () => {
    // The routes read the binding from `env` each time they run, so a stand-in that notes every statement and passes it on sees what the route asks for.
    const sql = [];
    const {env} = harness;
    const real = env.DB;
    env.DB = new Proxy(real, {
      get(target, name) {
        if (name === 'prepare') return (text) => { sql.push(text); return target.prepare(text); };
        const value = target[name];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    let answer;
    try { answer = await parentReport('a', mine); } finally { env.DB = real; }
    assert.ok(sql.length > 3, 'the statements of the route were seen');
    assert.equal(answer.status, 200);
    assert.equal(/SECRET/.test(answer.text), false, 'no staff text in the answer');
    const cases = sql.find((text) => /FROM tenant_\w+_cases/.test(text));
    const roll = sql.find((text) => /FROM tenant_\w+_attendance /.test(text));
    assert.ok(cases && /'' AS details/.test(cases) && /'' AS action/.test(cases), `the cases are read without the details and the action: ${cases}`);
    assert.ok(roll && /'' AS notes/.test(roll), `the roll is read without its notes: ${roll}`);
  });

  await check('Student Affairs reads the same numbers with what staff wrote', async () => {
    const answer = await staffReport(sessions.deputy.a, `studentId=${childA.id}&kind=month`);
    assert.equal(answer.status, 200, answer.text);
    const [card] = answer.json.cards;
    assert.equal(card.audience, 'staff');
    for (const secret of ['DETAILS-VIOLATION-SECRET', 'CUSTOM-VIOLATION-SECRET', 'ACTION-SECRET', 'ROLL-NOTE-SECRET', 'DETAILS-POSITIVE-SECRET']) assert.ok(answer.text.includes(secret), secret);
    for (const key of ['stats', 'summary', 'indicators', 'log']) assert.deepEqual(card[key], parentCard[key], key);
    assert.deepEqual(card.attendance.groups, parentCard.attendance.groups);
    const admin = await staffReport(sessions.admin.a, `studentId=${childA.id}&kind=month`);
    assert.equal(admin.status, 200, 'the administrator inside the school reads it too');
  });

  await check('a parent can read only her own child of a school she is linked to', async () => {
    const turnedAway = [
      ['another parent', await parentReport('b', mine)],
      ['no child', await parentReport('a', `schoolId=${A.id}&kind=month`)],
      ['no school', await parentReport('a', `studentId=${childA.id}&kind=month`)],
      ['an unknown child', await parentReport('a', `schoolId=${A.id}&studentId=nobody`)],
      ['an unknown school', await parentReport('a', `schoolId=ffffffffffff&studentId=${childA.id}`)],
      ['a school she is not linked to', await parentReport('a', `schoolId=${B.id}&studentId=${seeded[B.id].students.id}`)],
      ['a child of the same school who is not hers', await parentReport('a', `schoolId=${A.id}&studentId=${sharedA.id}`)],
      ['an over-long id', await parentReport('a', `schoolId=${A.id}&studentId=${'x'.repeat(200)}`)],
    ];
    for (const [label, answer] of turnedAway) { assert.equal(answer.status, 404, `${label}: ${answer.text}`); assert.equal(answer.json.problem, 'not_found', label); }
    const shared = await call(sessions.parent.ab, `/api/parent/report?schoolId=${A.id}&studentId=${sharedA.id}&kind=month`);
    assert.equal(shared.status, 200, 'a parent with children in two schools reads each in its own school');
    assert.equal(shared.json.card.student.name, sharedA.name);
    assert.equal((await call(sessions.parent.ab, `/api/parent/report?schoolId=${B.id}&studentId=${sharedA.id}&kind=month`)).status, 404, 'a child is read only in his own school');
  });

  await check('a child who is no longer active, or whose record carries another number, is not shown to the parent', async () => {
    await exec(`UPDATE ${table(A, 'students')} SET active=0 WHERE id=?`, childA.id);
    assert.equal((await parentReport('a', mine)).status, 404);
    const archived = await staffReport(sessions.deputy.a, `studentId=${childA.id}&kind=month`);
    assert.equal(archived.status, 200, 'Student Affairs can still open an archived student');
    await exec(`UPDATE ${table(A, 'students')} SET active=1, phone='0500000000' WHERE id=?`, childA.id);
    assert.equal((await parentReport('a', mine)).status, 404);
    await exec(`UPDATE ${table(A, 'students')} SET phone=? WHERE id=?`, childA.phone, childA.id);
    assert.equal((await parentReport('a', mine)).status, 200);
  });

  await check('the period: the school year by default, a month, a term, two dates; anything else is refused', async () => {
    const year = await parentReport('a', `schoolId=${A.id}&studentId=${childA.id}`);
    assert.equal(year.json.card.period.label.ar, 'العام الدراسي');
    assert.equal(year.json.card.period.from, '2026-08-01');
    assert.equal(year.json.card.previous, null, 'the year has no period before it to compare with');
    assert.deepEqual(Object.keys(year.json.calendar), ['year', 'terms']);
    const custom = await parentReport('a', `${mine.replace('kind=month', 'kind=custom')}&from=2026-12-02&to=2026-12-03`);
    assert.equal(custom.json.card.stats.records, 2);
    assert.equal(custom.json.card.previous.label.ar !== '', true, 'a custom range is compared with the same length before it');
    assert.equal(custom.json.card.previous.attendancePct, 100, 'the two days before 2 December: one present day, on the first');
    const term = await parentReport('a', `${mine.replace('kind=month', 'kind=term')}&term=2`);
    assert.equal(term.status, 200);
    assert.equal(term.json.card.period.label.ar, 'الفصل الدراسي 2');
    for (const bad of ['kind=bogus', 'kind=term&term=9', 'kind=term&term=x', 'kind=custom', 'kind=custom&from=2026-12-08&to=2026-12-09', 'kind=custom&from=2026-12-05&to=2026-12-01', 'kind=custom&from=2020-01-01&to=2026-12-01', 'kind=month&offset=1', 'kind=month&offset=-9999']) {
      const answer = await parentReport('a', `schoolId=${A.id}&studentId=${childA.id}&${bad}`);
      assert.equal(answer.status, 400, `${bad}: ${answer.text}`);
      assert.equal(answer.json.problem, 'period', bad);
    }
  });

  await check('the school\'s own calendar sets the year and the terms', async () => {
    const calendar = {year: {from: '2026-12-01', to: '2027-06-30'}, terms: [{from: '2026-12-01', to: '2027-02-28'}, {from: '2027-03-01', to: '2027-06-30'}]};
    await exec(`INSERT OR REPLACE INTO ${table(A, 'settings')}(id,value) VALUES('academicCalendar',?)`, JSON.stringify(calendar));
    const year = await parentReport('a', `schoolId=${A.id}&studentId=${childA.id}&kind=year`);
    assert.equal(year.json.card.period.from, '2026-12-01');
    assert.equal(year.json.custom, true);
    assert.equal(year.json.card.stats.records, 4);
    assert.equal((await parentReport('a', `schoolId=${A.id}&studentId=${childA.id}&kind=term&term=3`)).status, 400, 'this school has two terms');
    await exec(`DELETE FROM ${table(A, 'settings')} WHERE id='academicCalendar'`);
  });

  await check('Student Affairs prints a class: every active student, in order, with the same period', async () => {
    const answer = await staffReport(sessions.deputy.a, `grade=${encodeURIComponent(childA.grade)}&classroom=${encodeURIComponent(childA.classroom)}&kind=month`);
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual(answer.json.cards.map((card) => card.student.name).sort(), [childA.name, sharedA.name].sort());
    const own = answer.json.cards.find((card) => card.student.name === childA.name);
    assert.equal(own.stats.records, 4);
    const quiet = answer.json.cards.find((card) => card.student.name === sharedA.name);
    assert.deepEqual([quiet.stats.records, quiet.attendance.recorded, quiet.summary.level], [0, 0, 'none'], 'a student with nothing recorded has an empty report, not a missing one');
    await exec(`UPDATE ${table(A, 'students')} SET active=0 WHERE id=?`, sharedA.id);
    const fewer = await staffReport(sessions.deputy.a, `grade=${encodeURIComponent(childA.grade)}&classroom=${encodeURIComponent(childA.classroom)}&kind=month`);
    assert.equal(fewer.json.cards.length, 1, 'an archived student is not in the class print');
    await exec(`UPDATE ${table(A, 'students')} SET active=1 WHERE id=?`, sharedA.id);
    for (const [query, status, problem] of [['kind=month', 400, 'class'], [`grade=${encodeURIComponent(childA.grade)}&kind=month`, 400, 'class'], ['grade=ghost&classroom=ghost&kind=month', 404, 'not_found'], ['studentId=nobody&kind=month', 404, 'not_found'], [`studentId=${childA.id}&kind=bogus`, 400, 'period']]) {
      const refused = await staffReport(sessions.deputy.a, query);
      assert.equal(refused.status, status, query);
      assert.equal(refused.json.problem, problem, query);
    }
  });

  await check('one school never sees another\'s student or class', async () => {
    assert.equal((await staffReport(sessions.deputy.b, `studentId=${childA.id}&kind=month`)).status, 404);
    assert.equal((await staffReport(sessions.deputy.b, `grade=${encodeURIComponent(childA.grade)}&classroom=${encodeURIComponent(childA.classroom)}&kind=month`)).status, 404);
    const mineB = await staffReport(sessions.deputy.b, `studentId=${seeded[B.id].students.id}&kind=month`);
    assert.equal(mineB.status, 200);
    assert.equal(/MARKAAAA|SECRET/.test(mineB.text), false, 'no mark of school A in school B\'s report');
  });
} finally {
  await harness.close();
}

console.log(`Student report routes test passed: ${checks} checks (who may call, a parent's own children, finished rolls and undeleted cases, the excuse a parent sent, a copy without free text and the SQL that proves it, periods and the school's calendar, a class print, one school apart from another).`);
