// Notifications and announcements, through the real gateway and route on a real database.
//   - Student Affairs writes to the parent of a student (by category); the parent opens it and sees the full details
//   - the system administrator writes to everyone, or to chosen roles and schools
//   - an account sees only what is addressed to him; schools never see each other's; nothing is read twice or forged
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import fs from 'node:fs';
import {createHarness, SHARED_PARENT_PHONE} from './support/school-harness.mjs';
import {
  ANNOUNCEMENT_CATEGORIES, AUDIENCE_ROLES, CATEGORY_LABELS, LIMITS, ROLE_LABELS, STUDENT_CATEGORIES, audienceMatches, cleanDay, cleanText, draftProblem, isCategory, notExpired, parentKey, parseList, preview, saudiDay,
} from '../lib/notifications.ts';

let checks = 0;
const check = runner(() => { checks += 1; });

// ---- 1. The rules (no database) ------------------------------------------------------------------------------------------------
await check('categories and labels', () => {
  for (const id of [...STUDENT_CATEGORIES, ...ANNOUNCEMENT_CATEGORIES]) assert.ok(CATEGORY_LABELS[id]?.ar && CATEGORY_LABELS[id]?.en, `label for ${id}`);
  for (const id of AUDIENCE_ROLES) assert.ok(ROLE_LABELS[id]?.ar && ROLE_LABELS[id]?.en, `role label for ${id}`);
  assert.ok(isCategory('student', 'health') && !isCategory('student', 'ad'), 'a student notice cannot carry an advertising category');
  assert.ok(isCategory('announcement', 'ad') && !isCategory('announcement', 'health'));
  assert.ok(!isCategory('student', undefined) && !isCategory('student', 5) && !isCategory('student', '__proto__'));
});
await check('text is plain, trimmed and bounded', () => {
  assert.equal(cleanText('  مرحبا  \r\n\r\n\r\n\r\nسطر  ', 100), 'مرحبا\n\nسطر');
  assert.equal(cleanText('a\u0000b\u0007c‮d‏e', 100), 'abcde', 'control and bidi-override characters are removed');
  assert.equal(cleanText('x'.repeat(50), 10), 'x'.repeat(10));
  assert.equal(cleanText(42, 10), '');
  assert.equal(cleanText('<b>bold</b>', 100), '<b>bold</b>', 'markup is kept as text; the screens never render it as HTML');
  assert.equal(draftProblem({title: 'ab', body: 'good body'}), 'title');
  assert.equal(draftProblem({title: 'x'.repeat(121), body: 'good body'}), 'title');
  assert.equal(draftProblem({title: 'Good', body: 'ab'}), 'body');
  assert.equal(draftProblem({title: 'Good', body: 'x'.repeat(4001)}), 'body');
  assert.equal(draftProblem({title: 'Good', body: 'x'.repeat(4000)}), null);
  assert.equal(preview('one\n\n two   three'), 'one two three');
  assert.ok(preview('ا'.repeat(500)).length <= LIMITS.previewChars && preview('ا'.repeat(500)).endsWith('…'));
});
await check('who an announcement reaches', () => {
  const ad = (roles, schools = []) => ({roles, schools});
  assert.ok(audienceMatches(ad(['parent']), {role: 'parent', schools: ['s1']}));
  assert.ok(!audienceMatches(ad(['parent']), {role: 'manager', schools: ['s1']}), 'the role must be listed');
  assert.ok(!audienceMatches(ad([]), {role: 'parent', schools: []}));
  assert.ok(audienceMatches(ad(['parent'], ['s2']), {role: 'parent', schools: ['s1', 's2']}), 'a parent with children in two schools');
  assert.ok(!audienceMatches(ad(['parent'], ['s2']), {role: 'parent', schools: ['s1']}));
  assert.ok(!audienceMatches(ad(['deputy'], ['s2']), {role: 'deputy', schools: ['s1']}));
  assert.ok(audienceMatches(ad(['fushati_admin'], ['s2']), {role: 'fushati_admin', schools: []}), 'cafeteria roles belong to no school, so a school list never excludes them');
  assert.ok(!audienceMatches(ad(['parent'], ['s2']), {role: 'parent', schools: []}), 'a parent with no school is not in a school list');
  assert.deepEqual(parseList('["a","b","a",3,""]'), ['a', 'b']);
  assert.deepEqual(parseList('not json'), []);
  assert.deepEqual(parseList('{"a":1}'), []);
});
await check('days and expiry', () => {
  assert.equal(cleanDay('2026-12-31'), '2026-12-31');
  for (const bad of ['2026-02-30', '2026-13-01', 'tomorrow', '', null, 5, '26-1-1']) assert.equal(cleanDay(bad), '', String(bad));
  assert.ok(notExpired('', '2026-11-30') && notExpired('2026-11-30', '2026-11-30') && !notExpired('2026-11-29', '2026-11-30'), 'shown through its last day');
  assert.equal(saudiDay(new Date('2026-11-29T21:30:00Z')), '2026-11-30', 'a new day starts at 00:00 Saudi time');
  assert.equal(saudiDay(new Date('2026-11-29T20:59:00Z')), '2026-11-29');
  assert.equal(parentKey('0501234567'), 'parent:0501234567');
});

// ---- 2. Through the gateway and the route -------------------------------------------------------------------------------------
const harness = await createHarness();
try {
  const {sessions, serve, DB, schoolByKey, seeded, tenancy, fushatiIds} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const studentA = seeded[A.id].students, studentB = seeded[B.id].students;
  assert.equal(studentA.phone, harness.phones.a, 'the seeded student of school A has the phone of parent A');
  const run = async (cookie, path, init) => {
    const response = await serve(cookie, path, init);
    const text = await response.text();
    return {status: response.status, json: text.startsWith('{') ? JSON.parse(text) : null, text};
  };
  const inbox = (cookie, query = '') => run(cookie, `/api/inbox${query}`);
  const act = (cookie, op, data) => run(cookie, '/api/inbox', {method: 'POST', body: {op, data}});
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const inSchool = (school, fn) => tenancy.runWithSchool({schoolId: school.id, role: 'main_admin', identity: 'test'}, fn);
  const setStudent = (school, id, fields) => inSchool(school, async () => {
    for (const [column, value] of Object.entries(fields)) await tenancy.getTenantDb().prepare(`UPDATE students SET ${column}=? WHERE id=?`).bind(value, id).run();
  });
  const deputyA = sessions.deputy.a, deputyB = sessions.deputy.b, managerA = sessions.manager.a;
  const parentA = sessions.parent.a, parentB = sessions.parent.b, parentAB = sessions.parent.ab;
  const system = sessions.admin.default;
  const everyone = {'parent A': parentA, 'parent B': parentB, 'shared parent': parentAB, 'manager A': managerA, 'deputy A': deputyA, 'deputy B': deputyB, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent, 'system administrator': system};
  const notice = {studentIds: [studentA.id], category: 'late', title: 'تأخر صباحي', body: 'تأخر ابنكم اليوم عن الطابور الصباحي 15 دقيقة.\nنأمل مراجعة سبب التأخر.', priority: 'normal'};

  await check('signed out, nothing', async () => {
    assert.equal((await inbox('')).status, 401);
    assert.equal((await act('', 'read-all', {})).status, 401);
    assert.equal((await run('', '/api/inbox', {method: 'POST', body: {op: 'send-student', data: notice}})).status, 401);
  });
  await check('every role has an inbox, and it starts empty', async () => {
    for (const [who, cookie] of Object.entries(everyone)) {
      const result = await inbox(cookie);
      assert.equal(result.status, 200, `${who}: ${result.status} ${result.text}`);
      assert.deepEqual(result.json.items, [], who);
      assert.equal(result.json.unread, 0, who);
      assert.deepEqual((await inbox(cookie, '?count=1')).json, {unread: 0}, who);
    }
  });

  // ---- Student Affairs writes to a parent ------------------------------------------------------------------------------------
  let first = '';
  await check('only Student Affairs (and the system administrator inside a school) can write to parents', async () => {
    for (const [who, cookie] of Object.entries({'parent A': parentA, 'manager A': managerA, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent})) {
      assert.equal((await act(cookie, 'send-student', notice)).status, 403, who);
    }
    assert.equal((await rows('SELECT COUNT(*) n FROM khotwa_notifications'))[0].n, 0, 'nothing was stored');
  });
  await check('Student Affairs sends; the parent gets it and opens the full details', async () => {
    const sent = await act(deputyA, 'send-student', notice);
    assert.equal(sent.status, 200, sent.text);
    assert.deepEqual([sent.json.sent, sent.json.withoutAccount, sent.json.skipped], [1, 0, []]);
    const list = (await inbox(parentA)).json;
    assert.equal(list.unread, 1);
    const item = list.items[0];
    first = item.id;
    assert.deepEqual([item.kind, item.category, item.priority, item.title, item.studentName, item.read], ['student', 'late', 'normal', 'تأخر صباحي', studentA.name, false]);
    assert.ok(item.schoolName.length > 0, 'the parent is told which school it came from');
    assert.ok(item.preview.includes('تأخر ابنكم') && !('body' in item), 'the list shows a preview only');
    assert.ok(!JSON.stringify(list).includes(deputyA.slice(0, 20)) && !('senderName' in item) && !('senderUid' in item), "the agent's name and id are not shown to the parent");
    const detail = await inbox(parentA, `?id=${first}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.json.item.body, notice.body, 'the full text, with its line break');
    assert.equal((await inbox(parentA, '?count=1')).json.unread, 1, 'opening is not reading: the parent marks it read');
    assert.equal((await act(parentA, 'read', {ids: [first]})).json.marked, 1);
    assert.equal((await inbox(parentA, '?count=1')).json.unread, 0);
    assert.equal((await inbox(parentA)).json.items[0].read, true);
    assert.equal((await act(parentA, 'read', {ids: [first]})).json.marked, 0, 'reading twice changes nothing');
  });
  await check('nobody else can see it or open it, not even by its id', async () => {
    for (const [who, cookie] of Object.entries({'parent B': parentB, 'shared parent': parentAB, 'manager A': managerA, 'deputy B': deputyB, 'cafeteria admin': sessions.fushatiAdmin, 'agent': sessions.fushatiAgent})) {
      assert.deepEqual((await inbox(cookie)).json.items, [], who);
      assert.equal((await inbox(cookie, `?id=${first}`)).status, 404, `${who} opened another parent's notice`);
      assert.equal((await act(cookie, 'read', {ids: [first]})).json.marked, 0, `${who} marked it read`);
    }
    assert.equal((await inbox(parentA, `?id=${first}`)).status, 200);
    assert.equal((await inbox(deputyA, `?id=${first}`)).status, 200, 'the school that wrote it can open it');
    assert.equal((await inbox(system, `?id=${first}`)).status, 404, 'the system administrator outside that school cannot');
    assert.equal((await inbox(sessions.admin.a, `?id=${first}`)).status, 200, 'but inside the school he can');
    assert.equal((await inbox(parentA, '?id=does-not-exist')).status, 404);
    assert.equal((await inbox(parentA, `?id=${'x'.repeat(500)}`)).status, 404);
  });
  await check("the school's own sent list shows who read it; another school's list never shows it", async () => {
    const sentA = (await inbox(deputyA, '?sent=student')).json.items;
    assert.equal(sentA.length, 1);
    assert.deepEqual([sentA[0].id, sentA[0].read, sentA[0].parentHasAccount, sentA[0].studentName], [first, true, true, studentA.name]);
    assert.deepEqual((await inbox(deputyB, '?sent=student')).json.items, []);
    for (const [who, cookie] of Object.entries({'parent A': parentA, 'manager A': managerA, 'cafeteria admin': sessions.fushatiAdmin})) assert.equal((await inbox(cookie, '?sent=student')).status, 403, who);
  });
  await check("a school can only write about its own students", async () => {
    const wrong = await act(deputyA, 'send-student', {...notice, studentIds: [studentB.id]});
    assert.equal(wrong.status, 200);
    assert.deepEqual([wrong.json.sent, wrong.json.skipped.map((s) => s.reason)], [0, ['not_found']]);
    assert.deepEqual((await inbox(parentB)).json.items, []);
    assert.equal((await rows('SELECT COUNT(*) n FROM khotwa_notifications'))[0].n, 1);
  });
  await check('what cannot be delivered is reported, not silently dropped', async () => {
    await setStudent(A, studentA.id, {phone: ''});
    const none = await act(deputyA, 'send-student', {...notice, body: 'نص جديد للتجربة الأولى'});
    assert.deepEqual([none.json.sent, none.json.skipped[0]?.reason], [0, 'no_phone']);
    await setStudent(A, studentA.id, {phone: '12345'});
    assert.equal((await act(deputyA, 'send-student', {...notice, body: 'نص جديد للتجربة الثانية'})).json.skipped[0].reason, 'no_phone');
    await setStudent(A, studentA.id, {phone: harness.phones.a, active: 0});
    assert.equal((await act(deputyA, 'send-student', {...notice, body: 'نص جديد للتجربة الثالثة'})).json.skipped[0].reason, 'inactive');
    await setStudent(A, studentA.id, {active: 1});
    // A parent without an app account: stored, and the agent is told so he can use WhatsApp too.
    await setStudent(A, studentA.id, {phone: '0561111111'});
    const waiting = await act(deputyA, 'send-student', {...notice, body: 'نص لولي أمر بلا حساب'});
    assert.deepEqual([waiting.json.sent, waiting.json.withoutAccount], [1, 1]);
    assert.deepEqual((await inbox(parentA)).json.items.map((i) => i.id), [first], 'it did not go to anybody else');
    assert.equal((await inbox(deputyA, '?sent=student')).json.items.find((i) => i.preview.includes('بلا حساب')).parentHasAccount, false);
    await setStudent(A, studentA.id, {phone: harness.phones.a});
    assert.equal((await rows('SELECT COUNT(*) n FROM khotwa_notifications'))[0].n, 2);
  });
  await check('the same notice twice in a row is sent once (a double tap)', async () => {
    const again = await act(deputyA, 'send-student', notice);
    assert.deepEqual([again.json.sent, again.json.skipped[0]?.reason], [0, 'duplicate']);
    const different = await act(deputyA, 'send-student', {...notice, body: 'رسالة مختلفة تماماً'});
    assert.equal(different.json.sent, 1);
    assert.equal((await inbox(parentA)).json.items.length, 2);
  });
  await check('validation: every refusal stores nothing', async () => {
    const before = (await rows('SELECT COUNT(*) n FROM khotwa_notifications'))[0].n;
    const refused = [
      {...notice, title: 'ab'}, {...notice, title: 'x'.repeat(121)}, {...notice, body: ''}, {...notice, body: 'x'.repeat(4001)}, {...notice, category: 'ad'}, {...notice, category: undefined},
      {...notice, category: '__proto__'}, {...notice, priority: 'urgent'}, {...notice, studentIds: []}, {...notice, studentIds: 'abc'}, {...notice, studentIds: Array.from({length: 151}, (_, i) => `s${i}`)},
    ];
    for (const data of refused) assert.equal((await act(deputyA, 'send-student', data)).status, 400, JSON.stringify(data).slice(0, 80));
    assert.equal((await run(deputyA, '/api/inbox', {method: 'POST', body: {op: 'nonsense', data: {}}})).status, 400);
    const bigBody = await serve(deputyA, '/api/inbox', {method: 'POST', body: {op: 'send-student', data: {...notice, body: 'x'.repeat(250_000)}}});
    assert.equal(bigBody.status, 413);
    assert.equal((await serve(deputyA, '/api/inbox', {method: 'POST', headers: {'content-type': 'text/plain'}, body: undefined})).status, 400);
    assert.equal((await rows('SELECT COUNT(*) n FROM khotwa_notifications'))[0].n, before);
  });
  await check("the system administrator inside a school can write too, and a shared parent receives from both of her schools", async () => {
    const shared = harness.sharedChildren;
    const fromA = await act(deputyA, 'send-student', {...notice, studentIds: [shared[A.id].id], category: 'commend', title: 'شكر وتقدير', body: 'نشكر ابنكم على مشاركته المتميزة.', priority: 'important'});
    const fromB = await act(sessions.admin.b, 'send-student', {...notice, studentIds: [shared[B.id].id], category: 'meeting', title: 'دعوة لمراجعة المدرسة', body: 'نرجو مراجعة المدرسة الأحد القادم.'});
    assert.deepEqual([fromA.json.sent, fromB.json.sent], [1, 1], `${fromA.text} ${fromB.text}`);
    const list = (await inbox(parentAB)).json;
    assert.equal(list.items.length, 2);
    assert.deepEqual(new Set(list.items.map((i) => i.schoolName)).size, 2, 'the two schools are told apart');
    assert.equal(list.items.find((i) => i.category === 'commend').priority, 'important');
    assert.equal((await inbox(deputyB, '?sent=student')).json.items.length, 1, 'school B sees only its own');
    assert.equal((await inbox(parentA)).json.items.length, 2, 'parent A (a different phone) did not get the shared child');
  });
  await check('withdrawing takes it out of the parent\'s inbox; only its own school can do it', async () => {
    const id = (await inbox(parentAB)).json.items.find((i) => i.category === 'meeting').id;
    for (const [who, cookie] of Object.entries({'deputy A': deputyA, parent: parentAB, manager: managerA, cafeteria: sessions.fushatiAdmin})) assert.equal((await act(cookie, 'withdraw', {id})).status, 403, who);
    assert.equal((await act(deputyB, 'withdraw', {id})).status, 200);
    assert.deepEqual((await inbox(parentAB)).json.items.map((i) => i.category), ['commend']);
    assert.equal((await inbox(parentAB, `?id=${id}`)).status, 404);
    assert.equal((await inbox(deputyB, '?sent=student')).json.items[0].withdrawn, true, 'the school still sees what it withdrew');
    assert.equal((await act(deputyB, 'withdraw', {id: 'nope'})).status, 404);
  });
  await check('there is a daily limit per sender', async () => {
    const insert = DB.prepare("INSERT INTO khotwa_notifications(id,kind,category,title,body,sender_uid,sender_role,created_at) VALUES(?, 'student','general','t','b','deputy-b','deputy',?)");
    await DB.batch(Array.from({length: LIMITS.perDay}, (_, i) => insert.bind(`bulk-${i}`, new Date().toISOString())));
    assert.equal((await act(deputyB, 'send-student', {...notice, studentIds: [studentB.id], body: 'بعد الحد اليومي'})).status, 429);
    await DB.prepare("DELETE FROM khotwa_notifications WHERE id LIKE 'bulk-%'").run();
  });

  // ---- The system administrator's announcements ------------------------------------------------------------------------------
  const ad = {category: 'announcement', title: 'إعلان لجميع الحسابات', body: 'سيتم تحديث النظام مساء الخميس.', priority: 'normal', roles: [...AUDIENCE_ROLES], schoolIds: []};
  let allId = '';
  await check('only the system administrator can send announcements or see their reach', async () => {
    for (const [who, cookie] of Object.entries({'deputy A': deputyA, 'manager A': managerA, parent: parentA, cafeteria: sessions.fushatiAdmin, agent: sessions.fushatiAgent})) {
      assert.equal((await act(cookie, 'send-announcement', ad)).status, 403, who);
      assert.equal((await inbox(cookie, '?sent=announcement')).status, 403, who);
      assert.equal((await inbox(cookie, '?audience=1&roles=parent')).status, 403, who);
    }
    assert.equal((await rows("SELECT COUNT(*) n FROM khotwa_notifications WHERE kind='announcement'"))[0].n, 0);
  });
  await check('announcement validation', async () => {
    const refused = [
      {...ad, roles: []}, {...ad, roles: ['main_admin']}, {...ad, roles: ['parent', 'hacker']}, {...ad, roles: 'parent'}, {...ad, category: 'health'}, {...ad, title: ''}, {...ad, expiresAt: '2020-01-01'},
      {...ad, expiresAt: 'tomorrow'}, {...ad, schoolIds: ['no-such-school']}, {...ad, schoolIds: [5]},
    ];
    for (const data of refused) assert.equal((await act(system, 'send-announcement', data)).status, 400, JSON.stringify(data).slice(0, 90));
    assert.equal((await rows("SELECT COUNT(*) n FROM khotwa_notifications WHERE kind='announcement'"))[0].n, 0);
  });
  await check('an announcement to all accounts reaches every role, the same text, and each reads it on his own', async () => {
    const sent = await act(system, 'send-announcement', ad);
    assert.equal(sent.status, 200, sent.text);
    allId = sent.json.id;
    assert.ok(sent.json.total >= 8 && sent.json.counts.parent >= 3 && sent.json.counts.deputy >= 3 && sent.json.counts.manager >= 2 && sent.json.counts.fushati_admin >= 1 && sent.json.counts.fushati_agent >= 1, JSON.stringify(sent.json));
    for (const [who, cookie] of Object.entries({'parent A': parentA, 'parent B': parentB, 'shared parent': parentAB, 'manager A': managerA, 'deputy A': deputyA, 'deputy B': deputyB, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent})) {
      const items = (await inbox(cookie)).json.items.filter((i) => i.kind === 'announcement');
      assert.equal(items.length, 1, who);
      assert.equal(items[0].id, allId, who);
      assert.equal((await inbox(cookie, `?id=${allId}`)).json.item.body, ad.body, who);
    }
    assert.deepEqual((await inbox(system)).json.items, [], 'the sender does not receive his own announcement in an inbox');
    assert.equal((await act(parentA, 'read', {ids: [allId]})).json.marked, 1);
    assert.equal((await inbox(parentA)).json.items.find((i) => i.id === allId).read, true);
    assert.equal((await inbox(parentB)).json.items.find((i) => i.id === allId).read, false, "another parent's copy is still unread");
    const sentList = (await inbox(system, '?sent=announcement')).json.items;
    assert.deepEqual([sentList[0].id, sentList[0].reads, sentList[0].roles.length], [allId, 1, AUDIENCE_ROLES.length]);
    assert.equal((await act(system, 'send-announcement', ad)).status, 409, 'the same announcement twice in a row is refused');
  });
  await check('roles and schools narrow who is reached', async () => {
    const parentsOfA = await act(system, 'send-announcement', {...ad, title: 'لأولياء أمور المدرسة الأولى', roles: ['parent'], schoolIds: [A.id], category: 'event'});
    assert.equal(parentsOfA.status, 200, parentsOfA.text);
    const titles = async (cookie) => (await inbox(cookie)).json.items.filter((i) => i.kind === 'announcement').map((i) => i.title);
    assert.ok((await titles(parentA)).includes('لأولياء أمور المدرسة الأولى'));
    assert.ok((await titles(parentAB)).includes('لأولياء أمور المدرسة الأولى'), 'a parent with a child in that school');
    for (const [who, cookie] of Object.entries({'parent B': parentB, 'manager A': managerA, 'deputy A': deputyA, cafeteria: sessions.fushatiAdmin})) assert.ok(!(await titles(cookie)).includes('لأولياء أمور المدرسة الأولى'), who);
    const cafeteria = await act(system, 'send-announcement', {...ad, title: 'لمديري المقاصف فقط', roles: ['fushati_admin'], schoolIds: [A.id], category: 'ad'});
    assert.equal(cafeteria.status, 200);
    assert.ok((await titles(sessions.fushatiAdmin)).includes('لمديري المقاصف فقط'), 'a school list never excludes the cafeteria roles');
    assert.ok(!(await titles(sessions.fushatiAgent)).includes('لمديري المقاصف فقط'));
    const reachPreview = (await inbox(system, `?audience=1&roles=parent,manager&schools=${A.id}`)).json;
    assert.ok(reachPreview.counts.parent >= 1 && reachPreview.counts.manager >= 1 && reachPreview.total === reachPreview.counts.parent + reachPreview.counts.manager);
    assert.equal((await inbox(system, '?audience=1&roles=')).status, 400);
  });
  await check('an expired announcement disappears, and an announcement can be withdrawn', async () => {
    const soon = await act(system, 'send-announcement', {...ad, title: 'ينتهي قريباً', body: 'هذا إعلان له تاريخ انتهاء.', roles: ['parent'], expiresAt: saudiDay(new Date(Date.now() + 2 * 86400_000))});
    assert.equal(soon.status, 200, soon.text);
    assert.ok((await inbox(parentA)).json.items.some((i) => i.id === soon.json.id));
    await DB.prepare('UPDATE khotwa_notifications SET expires_at = ? WHERE id = ?').bind(saudiDay(new Date(Date.now() - 2 * 86400_000)), soon.json.id).run();
    assert.ok(!(await inbox(parentA)).json.items.some((i) => i.id === soon.json.id), 'gone after its last day');
    assert.equal((await inbox(parentA, `?id=${soon.json.id}`)).status, 404);
    for (const [who, cookie] of Object.entries({'deputy A': deputyA, parent: parentA})) assert.equal((await act(cookie, 'withdraw', {id: allId})).status, 403, who);
    assert.equal((await act(system, 'withdraw', {id: allId})).status, 200);
    for (const cookie of [parentA, parentB, managerA, deputyA, sessions.fushatiAdmin]) assert.ok(!(await inbox(cookie)).json.items.some((i) => i.id === allId));
    assert.equal((await inbox(system, '?sent=announcement')).json.items.find((i) => i.id === allId).withdrawn, true);
  });
  await check('"read all" marks only what the account can see, and only for him', async () => {
    const before = (await inbox(parentB)).json.unread;
    assert.ok(before >= 0);
    const done = await act(parentAB, 'read-all', {});
    assert.equal(done.status, 200);
    assert.equal((await inbox(parentAB)).json.unread, 0);
    assert.equal((await inbox(parentB)).json.unread, before, 'another account is untouched');
    assert.equal((await act(system, 'read', {ids: [first, allId]})).json.marked, 0, 'the system administrator has no inbox to mark');
  });
  await check('the cafeteria roles and the read-only manager can read and mark read (the gateway lets them through)', async () => {
    for (const cookie of [sessions.fushatiAdmin, sessions.fushatiAgent, managerA]) {
      assert.equal((await inbox(cookie)).status, 200);
      assert.equal((await act(cookie, 'read-all', {})).status, 200);
      assert.equal((await inbox(cookie, '?count=1')).json.unread, 0);
    }
    assert.equal(fushatiIds.admin1.length > 0, true);
  });
  await check("deleting a school deletes the notices written about its students (names are personal data), and only those", async () => {
    const countFor = async (school) => (await rows("SELECT COUNT(*) n FROM khotwa_notifications WHERE kind='student' AND school_id=?", school.id))[0].n;
    assert.ok((await countFor(B)) > 0 && (await countFor(A)) > 0, 'both schools have notices to begin with');
    const announcements = (await rows("SELECT COUNT(*) n FROM khotwa_notifications WHERE kind='announcement'"))[0].n;
    const recipientsOfB = (await rows('SELECT COUNT(*) n FROM khotwa_notification_recipients WHERE notification_id IN (SELECT id FROM khotwa_notifications WHERE school_id=?)', B.id))[0].n;
    assert.ok(recipientsOfB > 0);
    const code = 'SCH-B-TEST'; // the route compares an upper-case code
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind(code, B.id).run();
    await inSchool(B, () => tenancy.getTenantDb().prepare("UPDATE school_evidence SET file_key=''").run()); // no attachment storage in the test, so no files may be listed
    const deleted = await run(system, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: code}}});
    assert.equal(deleted.status, 200, deleted.text);
    assert.equal(await countFor(B), 0, "the deleted school's notices are gone");
    assert.equal((await rows('SELECT COUNT(*) n FROM khotwa_notification_recipients WHERE notification_id NOT IN (SELECT id FROM khotwa_notifications)'))[0].n, 0, 'and so are their recipient rows');
    assert.ok((await countFor(A)) > 0, "another school's notices stay");
    assert.equal((await rows("SELECT COUNT(*) n FROM khotwa_notifications WHERE kind='announcement'"))[0].n, announcements, 'announcements belong to no school and stay');
  });
  await check('no existing route changed behaviour: a parent still reaches only her own pages', async () => {
    assert.notEqual((await harness.gate(parentA, '/api/visitors')).allowed, true, 'the parent is still kept out of school-only routes');
    assert.equal((await harness.gate(parentA, '/api/inbox')).allowed, true);
    assert.equal((await harness.gate(managerA, '/api/messages')).allowed, false, 'the manager is still kept out of everything else');
  });
} finally {
  await harness.close();
}

// ---- 3. The screens are wired in (static checks; the behaviour above is what a screen calls) -----------------------------------
const source = (file) => fs.readFileSync(file, 'utf8');
await check('every portal has the inbox, and only the right ones have the composers', () => {
  for (const file of ['app/parent/parent-portal.tsx', 'app/manager/school-manager-dashboard.tsx', 'app/fushati/fushati-dashboard.tsx']) {
    assert.match(source(file), /inbox\/inbox-panel/, `${file} shows the inbox`);
    assert.match(source(file), /useInboxCount/, `${file} shows the unread number`);
  }
  assert.match(source('app/admin/admin-console.tsx'), /announcement-composer/, 'the system administrator writes announcements');
  assert.doesNotMatch(source('app/admin/admin-console.tsx'), /inbox-panel/, 'the system administrator has no inbox: announcements are not sent to him');
  assert.match(source('app/dashboard.tsx'), /inbox\/notifications-tab/, 'Student Affairs has the notifications page');
  for (const file of ['app/parent/parent-portal.tsx', 'app/manager/school-manager-dashboard.tsx']) assert.doesNotMatch(source(file), /student-composer|announcement-composer/, `${file} cannot write notifications`);
});
await check('Student Affairs reaches it from the navigation and the service search', async () => {
  const {WORKSPACE_GROUPS} = await import('../lib/navigation.ts');
  assert.ok(WORKSPACE_GROUPS.find((group) => group.id === 'communication').pages.includes('notifications'));
  assert.match(source('lib/service-catalog.ts'), /id:'notifications'/);
  assert.match(source('app/dashboard.tsx'), /\['notifications','إشعارات أولياء الأمور'/);
  const {UI_EN} = await import('../lib/ui-translations.ts');
  assert.equal(UI_EN['إشعارات أولياء الأمور'], 'Parent notifications');
});
await check('the screens never render a message as HTML and never use a native popup', () => {
  for (const name of fs.readdirSync('app/inbox').filter((file) => /\.tsx?$/.test(file))) {
    const code = source(`app/inbox/${name}`);
    assert.doesNotMatch(code, /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML/, `${name} writes HTML`);
    assert.doesNotMatch(code, /\b(?:window\.)?(?:confirm|alert|prompt)\(/, `${name} uses a native popup`);
  }
});
await check('every category has a colour and a suggested title on screen', () => {
  const ui = source('app/inbox/inbox-ui.ts');
  for (const id of [...STUDENT_CATEGORIES, ...ANNOUNCEMENT_CATEGORIES]) assert.match(ui, new RegExp(`\\b${id}:\\s*'(?:green|teal|blue|violet|amber|red|slate)'`), `a colour for ${id}`);
  for (const id of STUDENT_CATEGORIES) assert.match(ui, new RegExp(`\\b${id}:\\s*\\{ar: '[^']+', en: '[^']+'\\}`), `a suggested title in both languages for ${id}`);
});

console.log(`${checks} checks passed`);
void SHARED_PARENT_PHONE;
