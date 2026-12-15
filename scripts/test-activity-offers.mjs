// Activity approvals ("موافقة الأنشطة والرحلات"): the school sends a trip or activity to the parents of its children with the price and the details,
// each parent accepts or declines with a reason (lib/activity-offers.ts, app/api/activity-offers, app/api/parent/activities, docs/ACTIVITY-APPROVALS.md).
//   1. The rules: price, texts, the reply day, a decline's reason, who may still answer, what each side is shown
//   2. The routes, through the real gateway on a real database: the school sends, reminds and cancels; the parent answers and changes his answer; the
//      answer lands in the school's own trip list; one school and one parent never see another's; deletion with a student and a school
// The clock is a Monday morning in Riyadh so the answers do not depend on when the test runs.
import {setClock} from './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  ACTIVITY_LIMITS, ACTIVITY_PROBLEMS, DECLINE_KINDS, DECLINE_LABELS, answerCounts, answerWindow, declineReason, formatPrice, isDeclineKind, offerInput, offerNotice,
  offerText, offerView, parentOfferView, priceHalalas, staffAnswerView,
} from '../lib/activity-offers.ts';
import {addDays, isSchoolDay} from '../lib/school-calendar.ts';
import {saudiDay} from '../lib/notifications.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

const TODAY = '2026-12-07'; // a Monday

await check('a price is whole riyals or riyals and halalas, free by default, and a slip is refused', () => {
  const halalas = (value) => { const answer = priceHalalas(value); return answer.ok ? answer.halalas : answer.problem; };
  assert.equal(halalas('45'), 4500);
  assert.equal(halalas('45.5'), 4550);
  assert.equal(halalas('45.05'), 4505);
  assert.equal(halalas('٤٥'), 4500, 'Arabic-Indic digits');
  assert.equal(halalas('١٢٫٥'), 1250, 'Arabic decimal mark');
  assert.equal(halalas(12.5), 1250);
  for (const free of ['', undefined, null, 0, '0', '0.00']) assert.equal(halalas(free), 0, String(free));
  assert.equal(halalas('5000'), 500000, 'the limit itself');
  for (const bad of ['5000.01', '5001', '10000', '45.555', '-1', 'abc', '45 ريال', '4,5', 'NaN', {}, [], true, '1e3']) assert.equal(halalas(bad), 'price', String(bad));
});

await check('a price reads «free» or the amount, in both languages', () => {
  assert.equal(formatPrice(0), 'مجاني');
  assert.equal(formatPrice(0, 'en'), 'Free');
  assert.equal(formatPrice(4500), '45 ريال');
  assert.equal(formatPrice(4550), '45.50 ريال');
  assert.equal(formatPrice(4505, 'en'), '45.05 SAR');
  assert.equal(formatPrice(100), '1 ريال');
});

await check('the free texts are plain text with a limit', () => {
  assert.deepEqual(offerText(undefined, 10), {ok: true, text: ''});
  assert.deepEqual(offerText('  ماء وقبعة  ', 20), {ok: true, text: 'ماء وقبعة'});
  assert.equal(offerText('س'.repeat(10), 10).ok, true);
  assert.equal(offerText('س'.repeat(11), 10).ok, false);
  assert.equal(offerText('ماء\u0000 وقبعة‮', 40).text, 'ماء وقبعة', 'control characters and direction marks go');
});

await check('what the school adds to the trip: price, how to pay, what to bring, and an answer day between today and the activity', () => {
  const event = '2026-12-14';
  const ok = offerInput({price: '30', paymentNote: 'نقدًا للمعلم', bring: 'ماء', replyBy: '2026-12-10'}, TODAY, event);
  assert.deepEqual(ok, {ok: true, value: {halalas: 3000, paymentNote: 'نقدًا للمعلم', bring: 'ماء', replyBy: '2026-12-10'}});
  assert.deepEqual(offerInput({}, TODAY, event), {ok: true, value: {halalas: 0, paymentNote: '', bring: '', replyBy: ''}}, 'everything is optional');
  assert.deepEqual(offerInput({replyBy: TODAY}, TODAY, event).ok, true, 'today is allowed');
  assert.deepEqual(offerInput({replyBy: event}, TODAY, event).ok, true, 'the activity day itself is allowed');
  assert.equal(offerInput({replyBy: '2026-12-06'}, TODAY, event).problem, 'reply_by', 'in the past');
  assert.equal(offerInput({replyBy: '2026-12-15'}, TODAY, event).problem, 'reply_by', 'after the activity');
  assert.equal(offerInput({replyBy: '2026-02-30'}, TODAY, event).problem, 'reply_by', 'not a day');
  assert.equal(offerInput({price: '10000'}, TODAY, event).problem, 'price');
  assert.equal(offerInput({paymentNote: 'س'.repeat(ACTIVITY_LIMITS.paymentNote + 1)}, TODAY, event).problem, 'payment_note');
  assert.equal(offerInput({bring: 'س'.repeat(ACTIVITY_LIMITS.bring + 1)}, TODAY, event).problem, 'bring');
});

await check('a decline names its reason: price, the kind of activity, or another reason that has to be written', () => {
  assert.deepEqual([...DECLINE_KINDS], ['price', 'type', 'other']);
  for (const kind of DECLINE_KINDS) { assert.equal(isDeclineKind(kind), true); assert.ok(DECLINE_LABELS[kind].ar && DECLINE_LABELS[kind].en); }
  for (const bad of ['', 'Price', 'cost', null, 1, undefined]) assert.equal(isDeclineKind(bad), false, String(bad));
  assert.deepEqual(declineReason('price', undefined), {ok: true, kind: 'price', note: ''}, 'a note is optional for the price');
  assert.deepEqual(declineReason('type', '  لا يناسب عمره  '), {ok: true, kind: 'type', note: 'لا يناسب عمره'});
  assert.equal(declineReason('other', '').problem, 'decline_note_needed');
  assert.equal(declineReason('other', 'ab').problem, 'decline_note_needed');
  assert.equal(declineReason('other', 'ظرف خاص').ok, true);
  assert.equal(declineReason('', 'x').problem, 'decline_kind');
  assert.equal(declineReason('weather', 'x').problem, 'decline_kind');
  assert.equal(declineReason('price', 'س'.repeat(ACTIVITY_LIMITS.declineNote)).ok, true);
  assert.equal(declineReason('price', 'س'.repeat(ACTIVITY_LIMITS.declineNote + 1)).problem, 'decline_note');
});

await check('a parent may answer, and change the answer, until the day before the activity, and never after the school took the offer back', () => {
  assert.equal(answerWindow({status: 'open', event_date: '2026-12-14'}, TODAY), 'open');
  assert.equal(answerWindow({status: 'open', event_date: '2026-12-14'}, '2026-12-13'), 'open', 'the day before');
  assert.equal(answerWindow({status: 'open', event_date: '2026-12-14'}, '2026-12-14'), 'past', 'on the day itself the school already knows who goes');
  assert.equal(answerWindow({status: 'open', event_date: '2026-12-14'}, '2026-12-20'), 'past');
  assert.equal(answerWindow({status: 'cancelled', event_date: '2026-12-14'}, TODAY), 'cancelled');
});

await check('every problem the routes name has a sentence for the parent or the school', () => {
  for (const problem of ['format', 'price', 'payment_note', 'bring', 'reply_by', 'trip', 'trip_closed', 'event_past', 'no_students', 'already_sent', 'not_found', 'cancelled', 'past', 'answer', 'decline_kind', 'decline_note', 'decline_note_needed', 'child', 'remind_soon', 'nobody_waiting', 'school_closed']) {
    assert.ok(ACTIVITY_PROBLEMS[problem] && ACTIVITY_PROBLEMS[problem].length > 5, problem);
  }
});

await check('the counts say how many answered what, and why the declines were made', () => {
  assert.deepEqual(answerCounts([]), {total: 0, pending: 0, approved: 0, declined: 0, price: 0, type: 0, other: 0});
  const counts = answerCounts([
    {answer: 'pending', decline_kind: ''}, {answer: 'approved', decline_kind: ''}, {answer: 'declined', decline_kind: 'price'}, {answer: 'declined', decline_kind: 'price'},
    {answer: 'declined', decline_kind: 'type'}, {answer: 'declined', decline_kind: 'other'},
  ]);
  assert.deepEqual(counts, {total: 6, pending: 1, approved: 1, declined: 4, price: 2, type: 1, other: 1});
});

const OFFER = {
  id: 'o1', school_id: 's1', trip_id: 't1', kind: 'trip', title: 'رحلة المتحف', destination: 'المتحف الوطني', event_date: '2026-12-14', meeting_time: '07:30', departure_time: '08:00',
  return_time: '12:00', supervisor: 'المعلم خالد', details: 'ملابس رياضية', bring: 'ماء', price_halalas: 4500, payment_note: 'نقدًا', reply_by: '2026-12-10', status: 'open',
  sent_by_name: 'الوكيل', created_at: '2026-12-07T07:00:00.000Z', updated_at: '2026-12-07T07:00:00.000Z', cancelled_at: '', reminded_at: '',
};
const ANSWER = {
  id: 'a1', offer_id: 'o1', school_id: 's1', trip_id: 't1', student_id: 'st1', student_name: 'سالم', grade: 'الثالث', classroom: 'أ', parent_phone: '0555550001', answer: 'declined',
  decline_kind: 'price', decline_note: 'غالية', answered_at: '2026-12-08T07:00:00.000Z', created_at: '2026-12-07T07:00:00.000Z', updated_at: '2026-12-08T07:00:00.000Z',
};

await check('what each side is shown: no phone and no storage detail, and the parent sees his own answer and whether he can still change it', () => {
  const parent = parentOfferView({...OFFER, school_name: 'مدرسة'}, ANSWER, TODAY);
  assert.equal(parent.window, 'open');
  assert.equal(parent.answer, 'declined');
  assert.equal(parent.offer.priceHalalas, 4500);
  assert.equal(parent.offer.title, 'رحلة المتحف');
  assert.equal(parent.schoolName, 'مدرسة');
  const staff = staffAnswerView(ANSWER);
  assert.deepEqual(Object.keys(staff).sort(), ['answer', 'answeredAt', 'classroom', 'declineKind', 'declineNote', 'grade', 'id', 'studentId', 'studentName']);
  for (const view of [parent, staff, offerView(OFFER)]) {
    const text = JSON.stringify(view);
    for (const secret of ['0555550001', 'parent_phone', 'sent_by_name', 'الوكيل']) assert.ok(!text.includes(secret), secret);
  }
});

await check('the notification names the activity, the day and the price, and the reply day when there is one', () => {
  const notice = offerNotice(OFFER, 'سالم');
  assert.ok(notice.title.includes('رحلة المتحف'));
  for (const part of ['سالم', 'رحلة المتحف', '2026-12-14', '45 ريال', '2026-12-10']) assert.ok(notice.body.includes(part), part);
  const free = offerNotice({...OFFER, price_halalas: 0, reply_by: ''}, 'سالم');
  assert.ok(free.body.includes('مجاني'));
  assert.ok(!free.body.includes('نرجو الرد قبل'));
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
  const childA = seeded[A.id].students;
  const childAB_A = sharedChildren[A.id];
  const childB = seeded[B.id].students;
  const tripRows = (schoolId) => rows(`SELECT * FROM tenant_${schoolId}_school_trip_students`);

  // The school's own list: a trip with three children (one has no phone number the app can use), made the way the screen makes it.
  await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,active,created_at,updated_at) VALUES('act-nophone','بلا رقم','الثالث','أ','','','',1,'2026-12-01','2026-12-01')`).run();
  const makeTrip = async (cookie, studentIds, extra = {}) => {
    const id = crypto.randomUUID();
    const answer = await call(cookie, '/api/school-work', {method: 'POST', body: {op: 'trip-create', data: {id, kind: 'trip', goal: '', title: 'رحلة المتحف', destination: 'المتحف الوطني', eventDate: schoolDay(5), meetingTime: '07:30', departureTime: '08:00', returnTime: '12:00', supervisor: 'المعلم خالد', details: 'ملابس رياضية', studentIds, ...extra}}});
    assert.equal(answer.status, 200, answer.text);
    return id;
  };
  const staffSend = (cookie, body, init) => call(cookie, '/api/activity-offers', {method: 'POST', body: {op: 'send', ...body}, ...init});
  const staffGet = (cookie, query = '') => call(cookie, `/api/activity-offers${query}`);
  const parentGet = (who) => call(sessions.parent[who], '/api/parent/activities');
  const answerAs = (who, body, init) => call(sessions.parent[who], '/api/parent/activities', {method: 'POST', body: {op: 'answer', ...body}, ...init});

  await check('only a signed-in parent reaches the parent route, and only the school’s agent and the administrator reach the school route', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, officer: sessions.officer.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent, parent: sessions.parent.a};
    for (const [who, cookie] of Object.entries(cookies)) {
      for (const method of ['GET', 'POST']) {
        assert.equal((await gate(cookie, '/api/parent/activities', {method})).allowed, who === 'parent', `${who} ${method} /api/parent/activities`);
        const staffAllowed = ['adminInSchool', 'deputy', 'admin'].includes(who);
        assert.equal((await gate(cookie, '/api/activity-offers', {method})).allowed, staffAllowed, `${who} ${method} /api/activity-offers`);
      }
    }
  });

  const tripId = await makeTrip(sessions.deputy.a, [childA.id, childAB_A.id, 'act-nophone']);
  let offerId;
  let answerOfA, answerOfAB;

  await check('the school sends a trip with its price: parents of reachable children get an offer and an inbox message, and the school is told who was left out', async () => {
    const sent = await staffSend(sessions.deputy.a, {tripId, price: '45', paymentNote: 'نقدًا للمعلم', bring: 'ماء وقبعة', replyBy: schoolDay(3)});
    assert.equal(sent.status, 200, sent.text);
    assert.equal(sent.json.sent, 2);
    assert.equal(sent.json.noPhone, 1, 'the child with no usable parent number stays on the paper form');
    assert.equal(sent.json.notified, true);
    offerId = sent.json.id;
    const offer = await one('SELECT * FROM khotwa_activity_offers WHERE id=?', offerId);
    assert.deepEqual(
      {school: offer.school_id, trip: offer.trip_id, title: offer.title, place: offer.destination, date: offer.event_date, meet: offer.meeting_time, leave: offer.departure_time, back: offer.return_time, boss: offer.supervisor, price: offer.price_halalas, pay: offer.payment_note, bring: offer.bring, by: offer.reply_by, status: offer.status},
      {school: A.id, trip: tripId, title: 'رحلة المتحف', place: 'المتحف الوطني', date: schoolDay(5), meet: '07:30', leave: '08:00', back: '12:00', boss: 'المعلم خالد', price: 4500, pay: 'نقدًا للمعلم', bring: 'ماء وقبعة', by: schoolDay(3), status: 'open'},
    );
    const answers = await rows('SELECT * FROM khotwa_activity_answers WHERE offer_id=? ORDER BY student_name', offerId);
    assert.equal(answers.length, 2);
    assert.deepEqual(answers.map((row) => row.answer), ['pending', 'pending']);
    answerOfA = answers.find((row) => row.student_id === childA.id);
    answerOfAB = answers.find((row) => row.student_id === childAB_A.id);
    assert.equal(answerOfA.parent_phone, phones.a);
    assert.equal(answerOfAB.parent_phone, phones.ab);
    const notices = await rows("SELECT n.*, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id=n.id WHERE n.category='activity' AND n.school_id=?", A.id);
    assert.equal(notices.length, 2);
    assert.deepEqual(notices.map((row) => row.recipient).sort(), [`parent:${phones.a}`, `parent:${phones.ab}`].sort());
    for (const notice of notices) { assert.equal(notice.kind, 'student'); assert.ok(notice.title.includes('رحلة المتحف')); assert.ok(notice.body.includes('45 ريال')); }
  });

  await check('a trip cannot be sent twice at the same time, nor one that is closed, past, missing or for nobody', async () => {
    assert.equal((await staffSend(sessions.deputy.a, {tripId})).status, 409, 'already sent');
    assert.equal((await staffSend(sessions.deputy.a, {tripId: 'no-such-trip'})).status, 404);
    assert.equal((await staffSend(sessions.deputy.a, {tripId: ''})).status, 400);
    assert.equal((await staffSend(sessions.deputy.a, {tripId: 5})).status, 400);
    const today1 = await makeTrip(sessions.deputy.a, [childA.id], {eventDate: today});
    assert.equal((await staffSend(sessions.deputy.a, {tripId: today1})).status, 409, 'the activity is today');
    const nobody = await makeTrip(sessions.deputy.a, ['act-nophone']);
    const none = await staffSend(sessions.deputy.a, {tripId: nobody});
    assert.equal(none.status, 409, none.text);
    assert.equal(none.json.problem, 'no_students');
    const closed = await makeTrip(sessions.deputy.a, [childA.id]);
    assert.equal((await call(sessions.deputy.a, '/api/school-work', {method: 'POST', body: {op: 'trip-close', data: {id: closed, revision: 1, status: 'closed'}}})).status, 200);
    const refused = await staffSend(sessions.deputy.a, {tripId: closed});
    assert.equal(refused.status, 409);
    assert.equal(refused.json.problem, 'trip_closed');
  });

  await check('a price slip, a long note or a bad answer day is refused before anything is sent', async () => {
    const trip = await makeTrip(sessions.deputy.a, [childA.id]);
    const before = (await one('SELECT COUNT(*) AS n FROM khotwa_activity_offers')).n;
    for (const [body, problem] of [[{price: '10000'}, 'price'], [{price: 'free'}, 'price'], [{price: '-5'}, 'price'], [{paymentNote: 'س'.repeat(301)}, 'payment_note'], [{bring: 'س'.repeat(501)}, 'bring'], [{replyBy: today === '' ? 'x' : addDays(schoolDay(5), 1)}, 'reply_by'], [{replyBy: addDays(today, -1)}, 'reply_by']]) {
      const answer = await staffSend(sessions.deputy.a, {tripId: trip, ...body});
      assert.equal(answer.status, 400, `${JSON.stringify(body)}: ${answer.text}`);
      assert.equal(answer.json.problem, problem);
    }
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_activity_offers')).n, before, 'nothing was stored');
    const free = await staffSend(sessions.deputy.a, {tripId: trip});
    assert.equal(free.status, 200, free.text);
    assert.equal((await one('SELECT price_halalas AS p FROM khotwa_activity_offers WHERE id=?', free.json.id)).p, 0, 'no price means free');
    assert.equal((await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'cancel', offerId: free.json.id}})).status, 200);
  });

  await check('the school sees who answered what, and no phone number', async () => {
    const answer = await staffGet(sessions.deputy.a, `?trip=${tripId}`);
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.json.offer.priceHalalas, 4500);
    assert.deepEqual(answer.json.counts, {total: 2, pending: 2, approved: 0, declined: 0, price: 0, type: 0, other: 0});
    assert.equal(answer.json.answers.length, 2);
    for (const secret of [phones.a, phones.ab, 'parent_phone', 'sent_by_name']) assert.ok(!answer.text.includes(secret), `the answer holds ${secret}`);
    const list = await staffGet(sessions.deputy.a);
    assert.equal(list.status, 200);
    assert.ok(list.json.offers.some((offer) => offer.id === offerId && offer.counts.pending === 2));
    assert.equal((await staffGet(sessions.deputy.a, '?trip=none')).json.offer, null);
  });

  await check('another school sees none of it and can neither remind nor cancel it', async () => {
    const b = await staffGet(sessions.deputy.b, `?trip=${tripId}`);
    assert.equal(b.json.offer, null);
    assert.ok(!(await staffGet(sessions.deputy.b)).text.includes(offerId));
    for (const op of ['remind', 'cancel']) {
      const answer = await call(sessions.deputy.b, '/api/activity-offers', {method: 'POST', body: {op, offerId}});
      assert.equal(answer.status, 404, `${op}: ${answer.text}`);
    }
    assert.equal((await one('SELECT status FROM khotwa_activity_offers WHERE id=?', offerId)).status, 'open');
  });

  await check('a parent sees the offer for his own child only, with the details and his own answer, and no other family’s data', async () => {
    const mine = await parentGet('a');
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.json.waiting, 1);
    // The offer the school took back a moment ago (the price slip test) stays on the list, marked as cancelled.
    assert.deepEqual(mine.json.items.map((entry) => entry.window).sort(), ['cancelled', 'open']);
    const item = mine.json.items.find((entry) => entry.window === 'open');
    assert.equal(item.studentId, childA.id);
    assert.equal(item.schoolId, A.id);
    assert.equal(item.answer, 'pending');
    assert.equal(item.window, 'open');
    assert.deepEqual({title: item.offer.title, place: item.offer.destination, date: item.offer.date, price: item.offer.priceHalalas, bring: item.offer.bring, pay: item.offer.paymentNote, boss: item.offer.supervisor, meet: item.offer.meetingTime}, {title: 'رحلة المتحف', place: 'المتحف الوطني', date: schoolDay(5), price: 4500, bring: 'ماء وقبعة', pay: 'نقدًا للمعلم', boss: 'المعلم خالد', meet: '07:30'});
    for (const secret of [phones.a, phones.ab, 'parent_phone', childAB_A.id]) assert.ok(!mine.text.includes(secret), `the answer holds ${secret}`);
    const shared = await parentGet('ab');
    assert.deepEqual(shared.json.items.map((entry) => entry.studentId), [childAB_A.id], 'the parent of two schools sees the offer of school a only');
    assert.equal((await parentGet('b')).json.items.length, 0, 'a parent of another school sees nothing');
  });

  await check('a parent approves: the answer is kept, and the school’s own trip list shows it as received through the app', async () => {
    const answer = await answerAs('a', {answerId: answerOfA.id, answer: 'approved'});
    assert.equal(answer.status, 200, answer.text);
    const row = await one('SELECT * FROM khotwa_activity_answers WHERE id=?', answerOfA.id);
    assert.deepEqual({answer: row.answer, kind: row.decline_kind, note: row.decline_note}, {answer: 'approved', kind: '', note: ''});
    assert.ok(Math.abs(Date.parse(row.answered_at) - Date.now()) < 60_000);
    const school = (await tripRows(A.id)).find((entry) => entry.trip_id === tripId && entry.student_id === childA.id);
    assert.deepEqual({response: school.response, source: school.source, notes: school.notes, actor: school.actor}, {response: 'approved', source: 'app', notes: '', actor: 'ولي الأمر (التطبيق)'});
    assert.ok(school.revision > 1, 'the school’s revision moved, so a screen open elsewhere notices');
    const listed = await call(sessions.deputy.a, '/api/school-work');
    assert.equal(listed.json.participants.find((entry) => entry.tripId === tripId && entry.studentId === childA.id).response, 'approved');
    const counts = (await staffGet(sessions.deputy.a, `?trip=${tripId}`)).json.counts;
    assert.deepEqual([counts.approved, counts.pending], [1, 1]);
    assert.equal((await parentGet('a')).json.waiting, 0);
  });

  await check('a decline needs a reason; «another reason» has to be written, and the reason reaches the school', async () => {
    const decline = (body) => answerAs('ab', {answerId: answerOfAB.id, answer: 'declined', ...body});
    assert.equal((await decline({})).json.problem, 'decline_kind');
    assert.equal((await decline({declineKind: 'weather'})).json.problem, 'decline_kind');
    assert.equal((await decline({declineKind: 'other'})).json.problem, 'decline_note_needed');
    assert.equal((await decline({declineKind: 'other', note: 'ab'})).json.problem, 'decline_note_needed');
    assert.equal((await decline({declineKind: 'price', note: 'س'.repeat(301)})).json.problem, 'decline_note');
    assert.equal((await one('SELECT answer FROM khotwa_activity_answers WHERE id=?', answerOfAB.id)).answer, 'pending', 'none of the refused ones changed anything');
    const done = await decline({declineKind: 'price', note: 'التكلفة أعلى من المتوقع'});
    assert.equal(done.status, 200, done.text);
    const row = await one('SELECT * FROM khotwa_activity_answers WHERE id=?', answerOfAB.id);
    assert.deepEqual({answer: row.answer, kind: row.decline_kind, note: row.decline_note}, {answer: 'declined', kind: 'price', note: 'التكلفة أعلى من المتوقع'});
    const school = (await tripRows(A.id)).find((entry) => entry.trip_id === tripId && entry.student_id === childAB_A.id);
    assert.equal(school.response, 'declined');
    assert.equal(school.source, 'app');
    assert.ok(school.notes.includes('السعر غير مناسب') && school.notes.includes('التكلفة أعلى من المتوقع'), school.notes);
    const staff = (await staffGet(sessions.deputy.a, `?trip=${tripId}`)).json;
    assert.deepEqual([staff.counts.approved, staff.counts.declined, staff.counts.price, staff.counts.pending], [1, 1, 1, 0]);
    const seen = staff.answers.find((entry) => entry.studentId === childAB_A.id);
    assert.deepEqual({answer: seen.answer, kind: seen.declineKind, note: seen.declineNote}, {answer: 'declined', kind: 'price', note: 'التكلفة أعلى من المتوقع'});
  });

  await check('a parent can change his mind before the day, and the old reason goes away', async () => {
    const approved = await answerAs('ab', {answerId: answerOfAB.id, answer: 'approved', declineKind: 'price', note: 'ignored'});
    assert.equal(approved.status, 200, approved.text);
    const row = await one('SELECT * FROM khotwa_activity_answers WHERE id=?', answerOfAB.id);
    assert.deepEqual({answer: row.answer, kind: row.decline_kind, note: row.decline_note}, {answer: 'approved', kind: '', note: ''});
    const school = (await tripRows(A.id)).find((entry) => entry.trip_id === tripId && entry.student_id === childAB_A.id);
    assert.deepEqual({response: school.response, notes: school.notes}, {response: 'approved', notes: ''});
    assert.equal((await answerAs('ab', {answerId: answerOfAB.id, answer: 'declined', declineKind: 'type'})).status, 200, 'and back again, with a different reason');
    assert.equal((await one('SELECT decline_kind AS k FROM khotwa_activity_answers WHERE id=?', answerOfAB.id)).k, 'type');
  });

  await check('a parent cannot answer for a child that is not his, in a school that is not his, or with a made-up answer', async () => {
    for (const who of ['b', 'ab']) {
      const stranger = await answerAs(who, {answerId: answerOfA.id, answer: 'declined', declineKind: 'price'});
      assert.equal(stranger.status, 404, `${who}: ${stranger.text}`);
    }
    assert.equal((await answerAs('a', {answerId: answerOfAB.id, answer: 'approved'})).status, 404, 'parent a, the other family’s child');
    assert.equal((await answerAs('a', {answerId: 'nope', answer: 'approved'})).status, 404);
    assert.equal((await answerAs('a', {answerId: answerOfA.id, answer: 'pending'})).json.problem, 'answer');
    assert.equal((await answerAs('a', {answerId: answerOfA.id, answer: 'maybe'})).json.problem, 'answer');
    assert.equal((await answerAs('a', {answerId: 5, answer: 'approved'})).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/activities', {method: 'POST', body: {op: 'other', answerId: answerOfA.id}})).status, 400);
    assert.equal((await answerAs('a', {answerId: answerOfA.id, answer: 'approved'}, {headers: {Origin: 'https://evil.example'}})).status, 403, 'a foreign origin');
    assert.equal((await one('SELECT answer FROM khotwa_activity_answers WHERE id=?', answerOfA.id)).answer, 'approved', 'none of them changed it');
  });

  await check('when the number on the child’s record is no longer the parent’s, the parent no longer sees or answers the offer', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`UPDATE ${table} SET phone='0599999999' WHERE id=?`).bind(childA.id).run();
    try {
      assert.equal((await parentGet('a')).json.items.length, 0);
      const answer = await answerAs('a', {answerId: answerOfA.id, answer: 'declined', declineKind: 'price'});
      assert.equal(answer.status, 403, answer.text);
      assert.equal(answer.json.problem, 'child');
    } finally {
      await DB.prepare(`UPDATE ${table} SET phone=? WHERE id=?`).bind(phones.a, childA.id).run();
    }
    assert.equal((await parentGet('a')).json.items.filter((entry) => entry.window === 'open').length, 1);
  });

  await check('a reminder goes to the parents who have not answered, once a day', async () => {
    const trip = await makeTrip(sessions.deputy.a, [childA.id, childAB_A.id]);
    const sent = await staffSend(sessions.deputy.a, {tripId: trip, price: '10'});
    assert.equal(sent.status, 200, sent.text);
    const second = (await rows('SELECT * FROM khotwa_activity_answers WHERE offer_id=?', sent.json.id)).find((row) => row.student_id === childAB_A.id);
    assert.equal((await answerAs('ab', {answerId: second.id, answer: 'approved'})).status, 200);
    const before = (await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category='activity'")).n;
    const remind = await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'remind', offerId: sent.json.id}});
    assert.equal(remind.status, 200, remind.text);
    assert.equal(remind.json.reminded, 1, 'only the parent who has not answered');
    const added = await rows("SELECT n.title, r.recipient FROM khotwa_notifications n JOIN khotwa_notification_recipients r ON r.notification_id=n.id WHERE n.category='activity' ORDER BY n.created_at DESC, n.rowid DESC LIMIT ?", (await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category='activity'")).n - before);
    assert.deepEqual(added.map((row) => row.recipient), [`parent:${phones.a}`]);
    assert.ok(added[0].title.startsWith('تذكير'));
    const again = await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'remind', offerId: sent.json.id}});
    assert.equal(again.status, 429);
    assert.equal(again.json.problem, 'remind_soon');
    assert.equal((await staffGet(sessions.deputy.a, `?trip=${trip}`)).json.remindedToday, true);
    // Tomorrow it may be sent again, and when everybody has answered there is nobody to remind.
    await DB.prepare("UPDATE khotwa_activity_offers SET reminded_at='2026-12-05T07:00:00.000Z' WHERE id=?").bind(sent.json.id).run();
    const mine = (await rows('SELECT * FROM khotwa_activity_answers WHERE offer_id=?', sent.json.id)).find((row) => row.student_id === childA.id);
    assert.equal((await answerAs('a', {answerId: mine.id, answer: 'approved'})).status, 200);
    const none = await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'remind', offerId: sent.json.id}});
    assert.equal(none.status, 409);
    assert.equal(none.json.problem, 'nobody_waiting');
    assert.equal((await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'cancel', offerId: sent.json.id}})).status, 200);
  });

  await check('the day of the activity closes the answers', async () => {
    try {
      setClock(`${schoolDay(5)}T07:00:00Z`);
      await harness.renewSessions(); // a session lives 12 hours
      const late = await answerAs('a', {answerId: answerOfA.id, answer: 'declined', declineKind: 'price'});
      assert.equal(late.status, 409, late.text);
      assert.equal(late.json.problem, 'past');
      const listed = await parentGet('a');
      assert.equal(listed.json.items.find((entry) => entry.offer.id === offerId).window, 'past');
      assert.equal(listed.json.waiting, 0);
      const remind = await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'remind', offerId}});
      assert.equal(remind.status, 409, 'there is no point reminding on the day');
    } finally {
      setClock('2026-12-07T07:00:00Z');
      await harness.renewSessions();
    }
    assert.equal((await one('SELECT answer FROM khotwa_activity_answers WHERE id=?', answerOfA.id)).answer, 'approved');
  });

  await check('when the school closes the trip, answers stop; nothing is saved on either side', async () => {
    const trip = await makeTrip(sessions.deputy.a, [childA.id]);
    const sent = await staffSend(sessions.deputy.a, {tripId: trip});
    const mine = (await rows('SELECT * FROM khotwa_activity_answers WHERE offer_id=?', sent.json.id))[0];
    assert.equal((await call(sessions.deputy.a, '/api/school-work', {method: 'POST', body: {op: 'trip-close', data: {id: trip, revision: 1, status: 'closed'}}})).status, 200);
    const refused = await answerAs('a', {answerId: mine.id, answer: 'approved'});
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.json.problem, 'school_closed');
    assert.equal((await one('SELECT answer FROM khotwa_activity_answers WHERE id=?', mine.id)).answer, 'pending');
    assert.equal((await tripRows(A.id)).find((entry) => entry.trip_id === trip).response, 'pending');
  });

  await check('the school takes the offer back: parents are told, the app’s answers are cleared and a paper answer is not, and the trip can be sent again', async () => {
    // A paper answer recorded by hand for the same trip's other child is not the app's to take back.
    const paperTrip = await makeTrip(sessions.deputy.a, [childA.id, childAB_A.id]);
    const sent = await staffSend(sessions.deputy.a, {tripId: paperTrip, price: '20'});
    assert.equal(sent.status, 200, sent.text);
    const paper = (await tripRows(A.id)).find((entry) => entry.trip_id === paperTrip && entry.student_id === childAB_A.id);
    assert.equal((await call(sessions.deputy.a, '/api/school-work', {method: 'POST', body: {op: 'trip-response', data: {id: paper.id, revision: paper.revision, response: 'approved', source: 'paper', notes: ''}}})).status, 200);
    const mine = (await rows('SELECT * FROM khotwa_activity_answers WHERE offer_id=?', sent.json.id)).find((row) => row.student_id === childA.id);
    assert.equal((await answerAs('a', {answerId: mine.id, answer: 'declined', declineKind: 'type'})).status, 200);
    const before = (await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category='activity'")).n;

    const cancelled = await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'cancel', offerId: sent.json.id}});
    assert.equal(cancelled.status, 200, cancelled.text);
    assert.equal((await one('SELECT status FROM khotwa_activity_offers WHERE id=?', sent.json.id)).status, 'cancelled');
    const after = await tripRows(A.id);
    const appRow = after.find((entry) => entry.trip_id === paperTrip && entry.student_id === childA.id);
    assert.deepEqual({response: appRow.response, source: appRow.source, notes: appRow.notes}, {response: 'pending', source: '', notes: ''}, 'what came through the app is cleared');
    const paperRow = after.find((entry) => entry.trip_id === paperTrip && entry.student_id === childAB_A.id);
    assert.deepEqual({response: paperRow.response, source: paperRow.source}, {response: 'approved', source: 'paper'}, 'the paper answer stays');
    assert.equal((await one("SELECT COUNT(*) AS n FROM khotwa_notifications WHERE category='activity'")).n - before, 2, 'both parents are told');

    const seen = (await parentGet('a')).json.items.find((entry) => entry.offer.id === sent.json.id);
    assert.equal(seen.window, 'cancelled');
    const late = await answerAs('a', {answerId: mine.id, answer: 'approved'});
    assert.equal(late.status, 409);
    assert.equal(late.json.problem, 'cancelled');
    assert.equal((await call(sessions.deputy.a, '/api/activity-offers', {method: 'POST', body: {op: 'cancel', offerId: sent.json.id}})).status, 404, 'an offer is taken back once');
    assert.equal((await staffGet(sessions.deputy.a, `?trip=${paperTrip}`)).json.offer, null, 'the trip has no open offer now');

    const again = await staffSend(sessions.deputy.a, {tripId: paperTrip, price: '25'});
    assert.equal(again.status, 200, again.text);
    assert.notEqual(again.json.id, sent.json.id);
    const fresh = (await parentGet('a')).json.items.filter((entry) => entry.offer.tripId === paperTrip);
    assert.deepEqual(fresh.map((entry) => [entry.offer.status, entry.offer.priceHalalas, entry.answer]).sort(), [['cancelled', 2000, 'declined'], ['open', 2500, 'pending']].sort());
  });

  await check('the school can still record or correct an answer by hand, over one that came through the app; «app» is never a source it can type', async () => {
    const row = (await tripRows(A.id)).find((entry) => entry.trip_id === tripId && entry.student_id === childA.id);
    assert.equal(row.source, 'app');
    const typed = await call(sessions.deputy.a, '/api/school-work', {method: 'POST', body: {op: 'trip-response', data: {id: row.id, revision: row.revision, response: 'declined', source: 'app', notes: 'x'}}});
    assert.equal(typed.status, 400, 'the three hand sources are unchanged: paper, whatsapp, other');
    const edit = await call(sessions.deputy.a, '/api/school-work', {method: 'POST', body: {op: 'trip-response', data: {id: row.id, revision: row.revision, response: 'declined', source: 'paper', notes: 'سلّم الورقة'}}});
    assert.equal(edit.status, 200, edit.text);
    const after = (await tripRows(A.id)).find((entry) => entry.id === row.id);
    assert.deepEqual({response: after.response, source: after.source}, {response: 'declined', source: 'paper'});
    // The platform's copy is the parent's own answer and does not change; the school's list is the one the school edits.
    assert.equal((await one('SELECT answer FROM khotwa_activity_answers WHERE id=?', answerOfA.id)).answer, 'approved');
    assert.equal((await call(sessions.deputy.a, '/api/school-work', {method: 'POST', body: {op: 'trip-response', data: {id: row.id, revision: after.revision, response: 'approved', source: 'paper', notes: ''}}})).status, 200);
  });

  // -- what goes with a student and with a school -------------------------------------------------------------------------------------------

  await check('deleting a student in the administrator tool takes his answers with him, and no one else’s', async () => {
    const id = 'activity-test-student';
    await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id, 'طالب للحذف', 'الرابع', 'أ', '', '0500000001', '', '2026-12-01', '2026-12-01').run();
    const now = new Date().toISOString();
    await DB.prepare("INSERT INTO khotwa_activity_answers(id,offer_id,school_id,trip_id,student_id,student_name,parent_phone,created_at,updated_at) VALUES('act-del-1',?,?,?,?,'طالب للحذف','0500000001',?,?)").bind(offerId, A.id, tripId, id, now, now).run();
    const others = (await one('SELECT COUNT(*) AS n FROM khotwa_activity_answers WHERE student_id<>?', id)).n;
    const offers = (await one('SELECT COUNT(*) AS n FROM khotwa_activity_offers')).n;
    const admin = (body) => call(sessions.admin.default, '/api/admin/students', {method: 'POST', body});
    const removed = await admin({op: 'delete', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only', expect: 1, confirmCode: 'CODE-a'});
    assert.equal(removed.status, 200, removed.text);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_activity_answers WHERE student_id=?', id)).n, 0);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_activity_answers WHERE student_id<>?', id)).n, others);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_activity_offers')).n, offers, 'the school’s offers stay');
  });

  await check('deleting a school deletes its offers and answers, and leaves the other school’s alone', async () => {
    const tripB = await makeTrip(sessions.deputy.b, [childB.id]);
    const sent = await staffSend(sessions.deputy.b, {tripId: tripB, price: '15'});
    assert.equal(sent.status, 200, sent.text);
    const mineA = (await one('SELECT COUNT(*) AS n FROM khotwa_activity_offers WHERE school_id=?', A.id)).n;
    const answersA = (await one('SELECT COUNT(*) AS n FROM khotwa_activity_answers WHERE school_id=?', A.id)).n;
    assert.ok(mineA > 0 && answersA > 0);
    assert.ok((await one('SELECT COUNT(*) AS n FROM khotwa_activity_answers WHERE school_id=?', B.id)).n > 0);
    await DB.prepare(`UPDATE "tenant_${B.id}_school_evidence" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run();
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    for (const table of ['khotwa_activity_offers', 'khotwa_activity_answers']) {
      assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id=?`, B.id)).n, 0, table);
    }
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_activity_offers WHERE school_id=?', A.id)).n, mineA);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_activity_answers WHERE school_id=?', A.id)).n, answersA);
  });
} finally {
  await harness.close();
}

console.log(`Activity approvals test passed: ${checks} checks (price and reason rules, send, remind and cancel, the parent's answer and decline reasons, write-back to the school's trip list, privacy between schools and parents, the activity day, closed trips, deletion with a student and a school).`);
