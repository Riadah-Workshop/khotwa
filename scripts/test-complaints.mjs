// Complaints a parent raises about his child (lib/complaints.ts, app/api/parent/complaints, app/api/complaints, docs/COMPLAINTS.md).
//   1. The rules: the kinds, what a complaint and a message need, how a reply moves a ticket, what each side is shown
//   2. The routes, through the real gateway on a real database: a parent opens a ticket for his child; Student Affairs sees it as new, investigates and
//      replies on the same ticket; the parent answers back; private notes stay private; either side closes it; one school and one parent never see
//      another's; a number that changed hands; the limits; deletion with a student and a school
// The clock is a Monday morning in Riyadh so the answers do not depend on when the test runs.
import './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  COMPLAINT_KINDS, COMPLAINT_LIMITS, COMPLAINT_PROBLEMS, COMPLAINT_STATUSES, KIND_LABELS, STATUS_LABELS, afterParentReply, afterStaffReply, complaintInput, isComplaintKind,
  isComplaintStatus, messageInput, parentComplaintView, parentMessageView, staffComplaintView, staffMessageView,
} from '../lib/complaints.ts';
import {parentKey} from '../lib/notifications.ts';
import {complaintPush} from '../lib/push.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

const TODAY = '2026-12-07'; // a Monday

await check('the kinds and the statuses are closed lists with Arabic and English names', () => {
  assert.deepEqual([...COMPLAINT_KINDS], ['hit', 'verbal', 'bullying', 'property', 'safety', 'transport', 'other']);
  assert.deepEqual([...COMPLAINT_STATUSES], ['open', 'investigating', 'answered', 'closed']);
  for (const kind of COMPLAINT_KINDS) { assert.equal(isComplaintKind(kind), true); assert.ok(KIND_LABELS[kind].ar && KIND_LABELS[kind].en); }
  for (const status of COMPLAINT_STATUSES) { assert.equal(isComplaintStatus(status), true); assert.ok(STATUS_LABELS[status].ar && STATUS_LABELS[status].en); }
  for (const bad of ['', 'Hit', 'fight', null, 1, undefined]) { assert.equal(isComplaintKind(bad), false, String(bad)); assert.equal(isComplaintStatus(bad), false, String(bad)); }
});

await check('a complaint needs a kind and ten characters of what happened; the day, place and people are optional', () => {
  const ok = complaintInput({kind: 'hit', details: '  ضربه زميله في الفسحة  ', eventDay: '2026-12-06', place: 'الساحة', people: 'أحمد'}, TODAY);
  assert.deepEqual(ok, {ok: true, value: {kind: 'hit', details: 'ضربه زميله في الفسحة', eventDay: '2026-12-06', place: 'الساحة', people: 'أحمد'}});
  assert.deepEqual(complaintInput({kind: 'verbal', details: 'قال له ألفاظًا سيئة'}, TODAY).value, {kind: 'verbal', details: 'قال له ألفاظًا سيئة', eventDay: '', place: '', people: ''});
  assert.equal(complaintInput({kind: 'verbal', details: 'قال له ألفاظًا سيئة', eventDay: TODAY}, TODAY).value.eventDay, TODAY, 'today is allowed');
  assert.equal(complaintInput({kind: 'verbal', details: 'قال له ألفاظًا سيئة', eventDay: ''}, TODAY).ok, true);
  assert.equal(complaintInput({kind: 'verbal', details: 'قال له ألفاظًا سيئة', eventDay: null}, TODAY).ok, true);
  for (const [body, problem] of [
    [{details: 'ما حدث هو كذا وكذا'}, 'kind'], [{kind: 'fight', details: 'ما حدث هو كذا وكذا'}, 'kind'],
    [{kind: 'hit'}, 'details_short'], [{kind: 'hit', details: 'قصير'}, 'details_short'], [{kind: 'hit', details: '         '}, 'details_short'],
    [{kind: 'hit', details: 'س'.repeat(2001)}, 'details_long'],
    [{kind: 'hit', details: 'ما حدث هو كذا وكذا', eventDay: '2026-12-08'}, 'event_day_future'],
    [{kind: 'hit', details: 'ما حدث هو كذا وكذا', eventDay: '2026-02-30'}, 'event_day'], [{kind: 'hit', details: 'ما حدث هو كذا وكذا', eventDay: 'yesterday'}, 'event_day'], [{kind: 'hit', details: 'ما حدث هو كذا وكذا', eventDay: 20261206}, 'event_day'],
    [{kind: 'hit', details: 'ما حدث هو كذا وكذا', place: 'م'.repeat(81)}, 'place'], [{kind: 'hit', details: 'ما حدث هو كذا وكذا', people: 'ن'.repeat(201)}, 'people'],
  ]) assert.equal(complaintInput(body, TODAY).problem, problem, JSON.stringify(body).slice(0, 80));
  assert.equal(complaintInput({kind: 'hit', details: 'س'.repeat(2000)}, TODAY).ok, true, '2000 is the longest');
  const messy = complaintInput({kind: 'hit', details: 'ما حدث\u0000 أولًا‮\n\n\n\nثم ثانيًا', place: 'الساحة\nالشرقية', people: 'أحمد\n\nوخالد'}, TODAY).value;
  assert.equal(messy.details, 'ما حدث أولًا\n\nثم ثانيًا', 'control characters and direction marks go, blank lines are folded');
  assert.equal(messy.place, 'الساحة الشرقية', 'a place is one line');
  assert.equal(messy.people, 'أحمد وخالد', 'so are the people');
});

await check('a message is plain text of 2 to 2000 characters', () => {
  assert.deepEqual(messageInput('  شكرًا لكم  '), {ok: true, text: 'شكرًا لكم'});
  assert.equal(messageInput('س').problem, 'message_short');
  assert.equal(messageInput('   ').problem, 'message_short');
  assert.equal(messageInput(null).problem, 'message_short');
  assert.equal(messageInput({}).problem, 'message_short');
  assert.equal(messageInput('س'.repeat(2000)).ok, true);
  assert.equal(messageInput('س'.repeat(2001)).problem, 'message_long');
});

await check('a reply moves the ticket: the school answers (or keeps investigating, or closes); the parent writing on an answered ticket reopens it; a closed one takes nothing', () => {
  assert.equal(afterStaffReply('open', undefined), 'answered');
  assert.equal(afterStaffReply('open', ''), 'answered');
  assert.equal(afterStaffReply('investigating', 'answered'), 'answered');
  assert.equal(afterStaffReply('open', 'investigating'), 'investigating');
  assert.equal(afterStaffReply('answered', 'closed'), 'closed');
  for (const bad of ['open', 'done', 7, {}]) assert.equal(afterStaffReply('open', bad), null, String(bad));
  for (const wanted of [undefined, 'answered', 'investigating', 'closed']) assert.equal(afterStaffReply('closed', wanted), null, `closed + ${wanted}`);
  assert.equal(afterParentReply('open'), 'open');
  assert.equal(afterParentReply('investigating'), 'investigating');
  assert.equal(afterParentReply('answered'), 'open');
  assert.equal(afterParentReply('closed'), null);
});

await check('every problem the routes name has a sentence for the person', () => {
  for (const problem of ['kind', 'details_short', 'details_long', 'event_day', 'event_day_future', 'place', 'people', 'message_short', 'message_long', 'child', 'status', 'closed', 'open_full', 'ticket_full', 'limit', 'not_found']) {
    assert.ok(COMPLAINT_PROBLEMS[problem] && COMPLAINT_PROBLEMS[problem].length > 5, problem);
  }
});

await check('the push for a reply names no child and says nothing of what happened', () => {
  const push = complaintPush('n1');
  assert.equal(push.kind, 'notice');
  assert.equal(push.notificationId, 'n1');
  assert.equal(complaintPush().notificationId, undefined);
  assert.ok(!/ضرب|ألفاظ|تنمر|طالب|ابن/.test(`${push.title} ${push.body}`), `${push.title} / ${push.body}`);
  assert.ok(complaintPush.length <= 1, 'it takes at most an id, never a name');
});

const TICKET = {
  id: 't1', school_id: 's1', student_id: 'st1', student_name: 'سالم', grade: 'الثالث', classroom: 'أ', parent_phone: '0555550001', kind: 'hit', details: 'ضربه زميله',
  event_day: '2026-12-06', place: 'الساحة', people: 'أحمد', status: 'open', staff_unread: 1, parent_unread: 0, message_count: 2, last_by: 'parent', closed_by: '',
  created_at: 'a', updated_at: 'b', closed_at: '',
};
const MESSAGE = (author) => ({id: 'm1', complaint_id: 't1', school_id: 's1', student_id: 'st1', parent_phone: '0555550001', author, author_name: 'الوكيل أحمد', body: 'نص', created_at: 'c'});

await check('what each side is shown: nobody gets the parent’s phone; the parent never gets the school’s private notes’ author or its count', () => {
  for (const view of [parentComplaintView(TICKET), staffComplaintView(TICKET), parentMessageView(MESSAGE('staff')), staffMessageView(MESSAGE('note'))]) {
    const text = JSON.stringify(view);
    for (const secret of ['0555550001', 'parent_phone']) assert.ok(!text.includes(secret), secret);
  }
  assert.equal(parentComplaintView(TICKET).unread, false);
  assert.equal(staffComplaintView(TICKET).unread, true);
  assert.equal(staffComplaintView(TICKET).studentName, 'سالم');
  assert.ok(!('studentName' in parentComplaintView(TICKET)), 'the parent knows which child it is');
  assert.deepEqual(parentMessageView(MESSAGE('parent')), {id: 'm1', by: 'parent', name: '', text: 'نص', at: 'c'}, 'his own words carry no name');
  assert.deepEqual(parentMessageView(MESSAGE('staff')), {id: 'm1', by: 'school', name: 'الوكيل أحمد', text: 'نص', at: 'c'});
  assert.equal(staffMessageView(MESSAGE('note')).by, 'note');
});

// ---- 2. The routes --------------------------------------------------------------------------------------------------------------------

const harness = await createHarness({officers: true});
try {
  const {sessions, serve, gate, DB, seeded, sharedChildren, phones, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body, headers} = {}) => {
    const response = await serve(cookie, pathname, {method, body, headers});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, response};
  };
  const childA = seeded[A.id].students;
  const childAB_A = sharedChildren[A.id], childAB_B = sharedChildren[B.id];
  const parentGet = (who, query = '') => call(sessions.parent[who], `/api/parent/complaints${query}`);
  const parentPost = (who, body, init) => call(sessions.parent[who], '/api/parent/complaints', {method: 'POST', body, ...init});
  const create = (who, extra = {}, child = childA, school = A) => parentPost(who, {op: 'create', schoolId: school.id, studentId: child.id, kind: 'hit', details: 'ضربه زميل في الفسحة وقال له كلامًا سيئًا', ...extra});
  const staffGet = (cookie, query = '') => call(cookie, `/api/complaints${query}`);
  const staffPost = (cookie, body, init) => call(cookie, '/api/complaints', {method: 'POST', body, ...init});
  const deputy = sessions.deputy.a;

  await check('only a signed-in parent reaches the parent route, and only the school’s agent and the administrator reach the school route', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy, manager: sessions.manager.a, officer: sessions.officer.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent, parent: sessions.parent.a};
    for (const [who, cookie] of Object.entries(cookies)) {
      for (const method of ['GET', 'POST']) {
        assert.equal((await gate(cookie, '/api/parent/complaints', {method})).allowed, who === 'parent', `${who} ${method} /api/parent/complaints`);
        assert.equal((await gate(cookie, '/api/complaints', {method})).allowed, ['admin', 'adminInSchool', 'deputy'].includes(who), `${who} ${method} /api/complaints`);
      }
    }
  });

  let ticketId;
  await check('a parent opens a ticket for his child, and it is stored whole and waits for the school', async () => {
    const made = await create('a', {eventDay: '2026-12-06', place: 'الساحة', people: 'أحمد من الصف الرابع'});
    assert.equal(made.status, 200, made.text);
    ticketId = made.json.id;
    const row = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.deepEqual(
      {school: row.school_id, student: row.student_id, name: row.student_name, grade: row.grade, classroom: row.classroom, parent: row.parent_phone, kind: row.kind, day: row.event_day, place: row.place, people: row.people, status: row.status, staff: row.staff_unread, parentUnread: row.parent_unread, count: row.message_count, by: row.last_by},
      {school: A.id, student: childA.id, name: childA.name, grade: childA.grade, classroom: childA.classroom, parent: phones.a, kind: 'hit', day: '2026-12-06', place: 'الساحة', people: 'أحمد من الصف الرابع', status: 'open', staff: 1, parentUnread: 0, count: 0, by: 'parent'},
    );
    const listed = await parentGet('a');
    assert.equal(listed.status, 200, listed.text);
    assert.deepEqual(listed.json.complaints.map((c) => [c.id, c.kind, c.status, c.unread, c.schoolId, c.studentId]), [[ticketId, 'hit', 'open', false, A.id, childA.id]]);
    assert.equal(listed.json.unread, 0);
    for (const secret of [phones.a, 'parent_phone']) assert.ok(!listed.text.includes(secret), `the list holds ${secret}`);
    const detail = await parentGet('a', `?id=${ticketId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.deepEqual([detail.json.complaint.details, detail.json.messages.length], ['ضربه زميل في الفسحة وقال له كلامًا سيئًا', 0]);
  });

  await check('a complaint needs its parts, a child who is his own, and no other school’s child', async () => {
    for (const [extra, problem] of [[{kind: 'fight'}, 'kind'], [{details: 'قصير'}, 'details_short'], [{details: 'س'.repeat(2001)}, 'details_long'], [{eventDay: '2026-12-08'}, 'event_day_future'], [{eventDay: 'x'}, 'event_day'], [{place: 'م'.repeat(81)}, 'place']]) {
      const answer = await create('a', extra);
      assert.equal(answer.status, 400, `${JSON.stringify(extra)}: ${answer.text}`);
      assert.equal(answer.json.problem, problem);
    }
    for (const who of ['b', 'ab']) {
      const answer = await create(who);
      assert.equal(answer.status, 400, `${who}: ${answer.text}`);
      assert.equal(answer.json.problem, 'child');
    }
    assert.equal((await create('a', {}, childA, B)).json.problem, 'child', 'a school the parent is not linked to');
    assert.equal((await create('a', {studentId: 'no-such'})).json.problem, 'child');
    assert.equal((await create('a', {studentId: 7})).json.problem, 'child');
    assert.equal((await create('a', {schoolId: undefined})).json.problem, 'child');
    assert.equal((await parentPost('a', {op: 'other'})).status, 400);
    assert.equal((await parentPost('a', {op: 'create', schoolId: A.id, studentId: childA.id, kind: 'hit', details: 'ضربه زميل في الفسحة وقال له كلامًا سيئًا'}, {headers: {Origin: 'https://evil.example'}})).status, 403);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE school_id=?', A.id)).n, 1, 'nothing was made by all of the above');
  });

  await check('Student Affairs sees it as new, with the count for the menu, and opening it reads it', async () => {
    const waiting = (await staffGet(deputy, '?count=1')).json;
    assert.deepEqual(waiting, {waiting: 1, open: 1});
    const list = await staffGet(deputy);
    assert.equal(list.status, 200, list.text);
    assert.equal(list.json.scope, 'open');
    assert.ok(list.json.complaints.every((c) => c.studentName === childA.name && c.unread && c.status === 'open'));
    assert.ok(!list.text.includes(phones.a));
    const detail = await staffGet(deputy, `?id=${ticketId}`);
    assert.equal(detail.status, 200, detail.text);
    assert.deepEqual([detail.json.complaint.kind, detail.json.complaint.place, detail.json.complaint.people, detail.json.messages.length], ['hit', 'الساحة', 'أحمد من الصف الرابع', 0]);
    assert.equal((await staffGet(sessions.admin.a, `?id=${ticketId}`)).status, 200, 'the administrator inside the school reads the same');
    assert.equal((await staffPost(deputy, {op: 'seen', id: ticketId})).status, 200);
    assert.deepEqual((await staffGet(deputy, '?count=1')).json, {waiting: 0, open: 1});
    assert.equal((await staffGet(sessions.deputy.b, `?id=${ticketId}`)).status, 404, 'another school does not see it');
    assert.equal((await staffGet(sessions.deputy.b)).json.complaints.length, 0);
    assert.equal((await staffPost(sessions.deputy.b, {op: 'seen', id: ticketId})).status, 404);
    assert.equal((await staffPost(sessions.deputy.b, {op: 'reply', id: ticketId, text: 'اختراق'})).status, 404);
    assert.equal((await one('SELECT staff_unread AS n FROM khotwa_complaints WHERE id=?', ticketId)).n, 0);
  });

  await check('the agent starts the investigation: the parent is told, and the ticket says so', async () => {
    const before = (await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE school_id=? AND category='general'", A.id)).n;
    const started = await staffPost(deputy, {op: 'status', id: ticketId, status: 'investigating'});
    assert.equal(started.status, 200, started.text);
    assert.equal(started.json.status, 'investigating');
    const row = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.deepEqual([row.status, row.parent_unread, row.last_by], ['investigating', 1, 'staff']);
    const notice = await rows("SELECT n.title, n.body, n.student_id, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id=n.id WHERE n.school_id=? AND n.category='general' ORDER BY n.created_at DESC, n.rowid DESC LIMIT 1", A.id);
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE school_id=? AND category='general'", A.id)).n - before, 1);
    assert.deepEqual([notice[0].recipient, notice[0].student_id], [parentKey(phones.a), childA.id]);
    assert.match(notice[0].title, /التحقيق/);
    assert.ok(!notice[0].body.includes('ضربه'), 'the notice says nothing of what happened');
    assert.equal((await parentGet('a', '?count=1')).json.unread, 1);
    assert.equal((await staffPost(deputy, {op: 'status', id: ticketId, status: 'investigating'})).status, 200, 'saying it again changes nothing');
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE school_id=? AND category='general'", A.id)).n - before, 1, 'and tells nobody twice');
    assert.equal((await staffPost(deputy, {op: 'status', id: ticketId, status: 'answered'})).json.problem, 'status', 'only «investigating» and «closed» are set by hand');
    assert.equal((await staffPost(deputy, {op: 'status', id: ticketId, status: 'bogus'})).status, 400);
  });

  await check('the agent keeps a private note: the parent sees nothing of it, and nothing changes for him', async () => {
    const before = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.equal((await staffPost(deputy, {op: 'note', id: ticketId, text: 'تحدثت مع مشرف الفسحة وطلبت كاميرا الساحة'})).status, 200);
    assert.equal((await staffPost(deputy, {op: 'note', id: ticketId, text: 'ا'})).json.problem, 'message_short');
    const after = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.deepEqual([after.status, after.message_count, after.parent_unread, after.staff_unread, after.updated_at], [before.status, before.message_count, before.parent_unread, before.staff_unread, before.updated_at]);
    const staffSide = (await staffGet(deputy, `?id=${ticketId}`)).json.messages;
    assert.deepEqual(staffSide.map((m) => [m.by, m.text]), [['note', 'تحدثت مع مشرف الفسحة وطلبت كاميرا الساحة']]);
    const parentSide = await parentGet('a', `?id=${ticketId}`);
    assert.equal(parentSide.json.messages.length, 0);
    assert.ok(!parentSide.text.includes('كاميرا'), 'the parent never sees the note');
    assert.ok(!(await parentGet('a')).text.includes('كاميرا'));
  });

  await check('the agent replies on the same ticket: it is answered, the parent is told, reads the reply, and the unread mark goes', async () => {
    const reply = await staffPost(deputy, {op: 'reply', id: ticketId, text: 'تم التحقيق مع الطالب المعني واتخذنا الإجراء المناسب، وسنتابع ابنكم.'});
    assert.equal(reply.status, 200, reply.text);
    assert.equal(reply.json.status, 'answered');
    const row = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.deepEqual([row.status, row.parent_unread, row.staff_unread, row.message_count, row.last_by], ['answered', 1, 0, 1, 'staff']);
    const noticeCount = (await one("SELECT COUNT(*) AS n FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id=n.id WHERE n.school_id=? AND n.category='general' AND r.recipient=? AND n.title LIKE '%رد المدرسة%'", A.id, parentKey(phones.a))).n;
    assert.equal(noticeCount, 1);
    assert.equal((await parentGet('a', '?count=1')).json.unread, 1);
    const listed = (await parentGet('a')).json;
    assert.deepEqual([listed.unread, listed.complaints.find((c) => c.id === ticketId).unread, listed.complaints.find((c) => c.id === ticketId).status], [1, true, 'answered']);
    const detail = await parentGet('a', `?id=${ticketId}`);
    assert.deepEqual(detail.json.messages.map((m) => [m.by, m.name !== '']), [['school', true]]);
    assert.match(detail.json.messages[0].text, /تم التحقيق/);
    assert.equal((await parentPost('a', {op: 'read', id: ticketId})).status, 200);
    assert.equal((await parentGet('a', '?count=1')).json.unread, 0);
    assert.equal((await parentPost('b', {op: 'read', id: ticketId})).status, 404);
    assert.equal((await staffPost(deputy, {op: 'reply', id: ticketId, text: 'ا'})).json.problem, 'message_short');
    assert.equal((await staffPost(deputy, {op: 'reply', id: ticketId, text: 'رد صحيح كامل', status: 'open'})).json.problem, 'status');
  });

  await check('the parent answers back: the ticket is open again and new to the school', async () => {
    const back = await parentPost('a', {op: 'reply', id: ticketId, text: 'شكرًا لكم، لكن ابني ما زال خائفًا من الذهاب إلى الفسحة'});
    assert.equal(back.status, 200, back.text);
    assert.equal(back.json.status, 'open');
    const row = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.deepEqual([row.status, row.staff_unread, row.parent_unread, row.message_count, row.last_by], ['open', 1, 0, 2, 'parent']);
    assert.deepEqual((await staffGet(deputy, '?count=1')).json, {waiting: 1, open: 1});
    const thread = (await staffGet(deputy, `?id=${ticketId}`)).json.messages.map((m) => m.by);
    assert.deepEqual(thread, ['note', 'staff', 'parent'], 'the whole conversation, in order, notes included');
    assert.deepEqual((await parentGet('a', `?id=${ticketId}`)).json.messages.map((m) => m.by), ['school', 'parent']);
    assert.equal((await parentPost('a', {op: 'reply', id: ticketId, text: 'ا'})).json.problem, 'message_short');
    assert.equal((await parentPost('b', {op: 'reply', id: ticketId, text: 'رسالة من غير صاحب الشكوى'})).status, 404);
    assert.equal((await parentPost('ab', {op: 'reply', id: ticketId, text: 'رسالة من غير صاحب الشكوى'})).status, 404);
    // While the school is investigating, the parent writing does not change the state.
    await staffPost(deputy, {op: 'status', id: ticketId, status: 'investigating'});
    assert.equal((await parentPost('a', {op: 'reply', id: ticketId, text: 'معلومة إضافية عن الحادثة'})).json.status, 'investigating');
  });

  await check('one parent and one school never see another’s tickets', async () => {
    for (const who of ['b', 'ab']) {
      const listed = await parentGet(who);
      assert.equal(listed.status, 200, listed.text);
      assert.ok(!listed.text.includes(ticketId), `${who} sees nothing of a's`);
      assert.equal((await parentGet(who, `?id=${ticketId}`)).status, 404);
      assert.equal((await parentPost(who, {op: 'close', id: ticketId})).status, 404);
    }
    assert.equal((await one('SELECT status FROM khotwa_complaints WHERE id=?', ticketId)).status, 'investigating');
    assert.equal((await parentGet('a', '?id=')).status, 404);
    assert.equal((await parentGet('a', `?id=${'x'.repeat(81)}`)).status, 404);
  });

  await check('the school closes with a reply: the parent is told, and neither side can add to a closed ticket', async () => {
    const closing = await staffPost(deputy, {op: 'reply', id: ticketId, text: 'أُغلقت الشكوى بعد معالجة الأمر مع الطرفين.', status: 'closed'});
    assert.equal(closing.status, 200, closing.text);
    assert.equal(closing.json.status, 'closed');
    const row = await one('SELECT * FROM khotwa_complaints WHERE id=?', ticketId);
    assert.deepEqual([row.status, row.closed_by, row.closed_at !== '', row.parent_unread], ['closed', 'staff', true, 1]);
    const parentReply = await parentPost('a', {op: 'reply', id: ticketId, text: 'رد بعد الإغلاق'});
    assert.equal(parentReply.status, 409, parentReply.text);
    assert.equal(parentReply.json.problem, 'closed');
    const staffReply = await staffPost(deputy, {op: 'reply', id: ticketId, text: 'رد بعد الإغلاق'});
    assert.equal(staffReply.status, 409, staffReply.text);
    assert.equal((await staffPost(deputy, {op: 'status', id: ticketId, status: 'investigating'})).status, 409);
    assert.equal((await one('SELECT message_count AS n FROM khotwa_complaints WHERE id=?', ticketId)).n, 4);
    assert.equal((await staffGet(deputy, '')).json.complaints.some((c) => c.id === ticketId), false, 'the open list no longer has it');
    assert.equal((await staffGet(deputy, '?scope=all')).json.complaints.some((c) => c.id === ticketId), true, 'the full list does');
    assert.deepEqual((await staffGet(deputy, '?count=1')).json, {waiting: 0, open: 0});
  });

  await check('the parent closes his own ticket when the problem is over; the school keeps it in the full list', async () => {
    const made = await create('a', {kind: 'verbal', details: 'قال له زميله ألفاظًا سيئة أمام الطلاب'});
    assert.equal(made.status, 200, made.text);
    const id = made.json.id;
    assert.equal((await parentPost('a', {op: 'close', id})).status, 200);
    const row = await one('SELECT * FROM khotwa_complaints WHERE id=?', id);
    assert.deepEqual([row.status, row.closed_by, row.closed_at !== ''], ['closed', 'parent', true]);
    assert.equal((await parentPost('a', {op: 'close', id})).status, 200, 'closing twice is harmless');
    assert.equal((await parentPost('a', {op: 'reply', id, text: 'بعد الإغلاق'})).json.problem, 'closed');
    const all = (await staffGet(deputy, '?scope=all')).json;
    assert.equal(all.complaints.find((c) => c.id === id).status, 'closed');
    assert.equal(all.complaints.find((c) => c.id === id).closedBy, 'parent');
  });

  await check('a child has at most five tickets open at once, and a parent opens at most five a day', async () => {
    const insert = (id, schoolId, studentId, phone, status, created) => DB.prepare("INSERT INTO khotwa_complaints(id,school_id,student_id,student_name,parent_phone,kind,details,status,created_at,updated_at) VALUES(?,?,?,'x',?,'other','ما حدث هو كذا وكذا',?,?,?)").bind(id, schoolId, studentId, phone, status, created, created).run();
    // Five open ones of the school-a child, made on an earlier day (so it is the child's room, not the day's limit, that refuses).
    for (let n = 0; n < 5; n++) await insert(`fill-${n}`, A.id, childAB_A.id, phones.ab, 'open', '2026-12-01T00:00:00.000Z');
    const full = await create('ab', {}, childAB_A);
    assert.equal(full.status, 409, full.text);
    assert.equal(full.json.problem, 'open_full');
    await DB.prepare("UPDATE khotwa_complaints SET status='closed' WHERE id='fill-0'").run();
    assert.equal((await create('ab', {}, childAB_A)).status, 200, 'a closed ticket gives the room back');
    assert.equal((await create('ab', {}, childAB_A)).json.problem, 'open_full', 'and it is full again');
    assert.equal((await create('ab', {}, {id: childAB_B.id}, B)).status, 200, 'the other school’s child is counted on his own');
    // Three more made today make five.
    for (let n = 0; n < 3; n++) await insert(`cday-${n}`, A.id, childAB_A.id, phones.ab, 'closed', new Date().toISOString());
    const limit = await create('ab', {}, {id: childAB_B.id}, B);
    assert.equal(limit.status, 429, limit.text);
    assert.equal(limit.json.problem, 'limit');
    await DB.prepare("DELETE FROM khotwa_complaints WHERE id LIKE 'fill-%' OR id LIKE 'cday-%'").run();
  });

  await check('a ticket holds at most 200 messages and a parent writes at most 40 a day', async () => {
    const fresh = (await create('a', {kind: 'safety', details: 'الباب الخلفي للمدرسة يبقى مفتوحًا وقت الانصراف'}));
    assert.equal(fresh.status, 200, fresh.text);
    const id = fresh.json.id;
    const stamp = new Date().toISOString();
    for (let n = 0; n < 40; n++) await DB.prepare("INSERT INTO khotwa_complaint_messages(id,complaint_id,school_id,student_id,parent_phone,author,body,created_at) VALUES(?,?,?,?,?,'parent','رسالة',?)").bind(`day-${n}`, id, A.id, childA.id, phones.a, stamp).run();
    const daily = await parentPost('a', {op: 'reply', id, text: 'رسالة جديدة'});
    assert.equal(daily.status, 429, daily.text);
    assert.equal(daily.json.problem, 'limit');
    await DB.prepare("UPDATE khotwa_complaint_messages SET author='staff', parent_phone=? WHERE id LIKE 'day-%'").bind(phones.a).run();
    for (let n = 40; n < 200; n++) await DB.prepare("INSERT INTO khotwa_complaint_messages(id,complaint_id,school_id,student_id,parent_phone,author,body,created_at) VALUES(?,?,?,?,?,'staff','رسالة','2026-01-01T00:00:00.000Z')").bind(`day-${n}`, id, A.id, childA.id, phones.a).run();
    const full = await parentPost('a', {op: 'reply', id, text: 'رسالة جديدة'});
    assert.equal(full.status, 409, full.text);
    assert.equal(full.json.problem, 'ticket_full');
    assert.equal((await staffPost(deputy, {op: 'reply', id, text: 'رد جديد'})).json.problem, 'ticket_full');
    assert.equal((await staffPost(deputy, {op: 'note', id, text: 'ملاحظة داخلية جديدة'})).status, 200, 'private notes have their own room');
    await DB.prepare("DELETE FROM khotwa_complaint_messages WHERE id LIKE 'day-%'").run();
    await DB.prepare('DELETE FROM khotwa_complaints WHERE id=?').bind(id).run();
    await DB.prepare("DELETE FROM khotwa_complaint_messages WHERE complaint_id=?").bind(id).run();
  });

  await check('when the number on the child’s record is no longer the parent’s, he no longer sees or changes his tickets', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`UPDATE ${table} SET phone='0599999999' WHERE id=?`).bind(childA.id).run();
    try {
      const listed = await parentGet('a');
      assert.deepEqual(listed.json.complaints.filter((c) => c.studentId === childA.id), []);
      assert.equal(listed.json.unread, 0);
      assert.equal((await parentGet('a', '?count=1')).json.unread, 0);
      assert.equal((await parentGet('a', `?id=${ticketId}`)).status, 404);
      assert.equal((await parentPost('a', {op: 'close', id: ticketId})).status, 404);
      assert.equal((await create('a')).json.problem, 'child');
    } finally {
      await DB.prepare(`UPDATE ${table} SET phone=? WHERE id=?`).bind(phones.a, childA.id).run();
    }
    assert.ok((await parentGet('a')).json.complaints.some((c) => c.id === ticketId));
  });

  await check('a student who is no longer active drops out of the school’s list', async () => {
    const table = `tenant_${A.id}_students`;
    const before = (await staffGet(deputy, '?scope=all')).json.complaints.length;
    await DB.prepare(`UPDATE ${table} SET active=0 WHERE id=?`).bind(childA.id).run();
    try {
      assert.equal((await staffGet(deputy, '?scope=all')).json.complaints.filter((c) => c.studentId === childA.id).length, 0);
    } finally {
      await DB.prepare(`UPDATE ${table} SET active=1 WHERE id=?`).bind(childA.id).run();
    }
    assert.equal((await staffGet(deputy, '?scope=all')).json.complaints.length, before);
  });

  // -- what goes with a student and with a school -------------------------------------------------------------------------------------------

  await check('deleting a student in the administrator tool takes his tickets and their messages with him, and no one else’s', async () => {
    const id = 'complaint-test-student';
    await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id, 'طالب للحذف', 'الرابع', 'أ', '', '0500000001', '', '2026-12-01', '2026-12-01').run();
    const now = new Date().toISOString();
    await DB.prepare("INSERT INTO khotwa_complaints(id,school_id,student_id,student_name,parent_phone,kind,details,created_at,updated_at) VALUES('cd-1',?,?,'طالب للحذف','0500000001','other','ما حدث هو كذا وكذا',?,?)").bind(A.id, id, now, now).run();
    await DB.prepare("INSERT INTO khotwa_complaint_messages(id,complaint_id,school_id,student_id,parent_phone,author,body,created_at) VALUES('cd-2','cd-1',?,?,'0500000001','staff','رد',?)").bind(A.id, id, now).run();
    const others = [(await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE student_id<>?', id)).n];
    const removed = await call(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'delete', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only', expect: 1, confirmCode: 'CODE-a'}});
    assert.equal(removed.status, 200, removed.text);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE student_id=?', id)).n, 0);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE student_id=?', id)).n, 0);
    assert.deepEqual([(await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE student_id<>?', id)).n], others);
  });

  await check('deleting a school deletes its tickets and messages, and leaves the other school’s alone', async () => {
    const mineA = [(await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE school_id=?', A.id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE school_id=?', A.id)).n];
    assert.ok(mineA[0] > 0 && mineA[1] > 0);
    assert.ok((await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE school_id=?', B.id)).n > 0);
    await DB.prepare('INSERT INTO khotwa_complaint_messages(id,complaint_id,school_id,student_id,parent_phone,author,body,created_at) SELECT ?,id,school_id,student_id,parent_phone,?,?,? FROM khotwa_complaints WHERE school_id=? LIMIT 1').bind('b-msg', 'staff', 'رد مدرسة ب', new Date().toISOString(), B.id).run();
    assert.ok((await one('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE school_id=?', B.id)).n > 0);
    await DB.prepare(`UPDATE "tenant_${B.id}_school_evidence" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run();
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    for (const table of ['khotwa_complaints', 'khotwa_complaint_messages']) assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id=?`, B.id)).n, 0, table);
    assert.deepEqual([(await one('SELECT COUNT(*) AS n FROM khotwa_complaints WHERE school_id=?', A.id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_complaint_messages WHERE school_id=?', A.id)).n], mineA);
  });
} finally {
  await harness.close();
}

console.log(`Complaints test passed: ${checks} checks (the rules, a ticket from the parent to Student Affairs and back, private notes, closing from either side, privacy between schools and parents, a number that changed hands, the limits, deletion with a student and a school).`);
