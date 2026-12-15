// What a parent tells the school about a child: emergency contacts and notes (lib/family-info.ts, app/api/parent/child-info, app/api/child-info, the
// cafeteria counter lookup, docs/FAMILY-INFO.md).
//   1. The rules: phone numbers, contacts, notes, what each side is shown
//   2. The routes, through the real gateway on a real database: a parent adds, changes and deletes contacts and notes for one child or several; Student
//      Affairs reads them in the student's file and in the school's list; the cafeteria's agent sees only the notes the parent shared; one school and one
//      parent never see another's; a number that changed hands; deletion with a student and a school
// The clock is a Monday morning in Riyadh so the answers do not depend on when the test runs.
import './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  CATEGORY_LABELS, CONTACT_RELATIONS, FAMILY_LIMITS, FAMILY_PROBLEMS, FOOD_CATEGORIES, NOTE_CATEGORIES, RELATION_LABELS, cafeteriaNoteView, contactInput, contactPhone, isContactRelation,
  isNoteCategory, noteInput, parentContactView, parentNoteView, staffContactView, staffNoteView,
} from '../lib/family-info.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('a contact’s phone is 8 to 15 digits, Arabic-Indic digits are read, and a number from abroad keeps its +', () => {
  assert.equal(contactPhone('0512345678'), '0512345678');
  assert.equal(contactPhone('٠٥١٢٣٤٥٦٧٨'), '0512345678');
  assert.equal(contactPhone('۰۵۱۲۳۴۵۶۷۸'), '0512345678', 'Persian digits');
  assert.equal(contactPhone('+966 51 234 5678'), '+966512345678');
  assert.equal(contactPhone('00966512345678'), '+966512345678', '00 is the same as +');
  assert.equal(contactPhone(' (011) 123-4567 '), '0111234567', 'a landline with brackets and dashes');
  assert.equal(contactPhone('12345678'), '12345678', 'eight digits is the shortest');
  assert.equal(contactPhone('1'.repeat(15)), '1'.repeat(15), 'fifteen is the longest');
  for (const bad of ['', '1234567', '1'.repeat(16), 'abc', '05123 4567x', '+', '++966512345678', '٠٥١٢٣', null, undefined, 5, {}, []]) assert.equal(contactPhone(bad), null, String(bad));
});

await check('the relations and the note kinds are closed lists with Arabic and English names', () => {
  assert.deepEqual([...CONTACT_RELATIONS], ['father', 'mother', 'brother', 'sister', 'grandfather', 'grandmother', 'uncle', 'aunt', 'driver', 'other']);
  for (const relation of CONTACT_RELATIONS) { assert.equal(isContactRelation(relation), true); assert.ok(RELATION_LABELS[relation].ar && RELATION_LABELS[relation].en); }
  assert.deepEqual([...NOTE_CATEGORIES], ['health', 'allergy', 'diet', 'mental', 'learning', 'social', 'family', 'other']);
  for (const category of NOTE_CATEGORIES) { assert.equal(isNoteCategory(category), true); assert.ok(CATEGORY_LABELS[category].ar && CATEGORY_LABELS[category].en); }
  for (const bad of ['', 'Father', 'friend', null, 1, undefined]) { assert.equal(isContactRelation(bad), false, String(bad)); assert.equal(isNoteCategory(bad), false, String(bad)); }
  assert.deepEqual([...FOOD_CATEGORIES], ['allergy', 'diet'], 'only what a food counter needs starts shared');
});

await check('a contact needs a name, a relation and a phone; «another relative» has to say who', () => {
  assert.deepEqual(contactInput({name: '  فاطمة علي  ', relation: 'mother', phone: '0555555555'}), {ok: true, value: {name: 'فاطمة علي', relation: 'mother', relationText: '', phone: '0555555555'}});
  assert.deepEqual(contactInput({name: 'سعد', relation: 'father', relationText: 'ignored', phone: '+966555555555'}).value.relationText, '', 'the free text is kept only for «another relative»');
  assert.equal(contactInput({name: 'سعد', relation: 'other', phone: '0555555555'}).problem, 'relation_text');
  assert.equal(contactInput({name: 'سعد', relation: 'other', relationText: 'ا', phone: '0555555555'}).problem, 'relation_text');
  assert.equal(contactInput({name: 'سعد', relation: 'other', relationText: 'ج'.repeat(31), phone: '0555555555'}).problem, 'relation_text');
  assert.deepEqual(contactInput({name: 'سعد', relation: 'other', relationText: 'جار العائلة', phone: '0555555555'}).value.relationText, 'جار العائلة');
  assert.equal(contactInput({name: 'ا', relation: 'mother', phone: '0555555555'}).problem, 'contact_name');
  assert.equal(contactInput({name: 'ا'.repeat(61), relation: 'mother', phone: '0555555555'}).problem, 'contact_name');
  assert.equal(contactInput({relation: 'mother', phone: '0555555555'}).problem, 'contact_name');
  assert.equal(contactInput({name: 'سعد', relation: 'friend', phone: '0555555555'}).problem, 'relation');
  assert.equal(contactInput({name: 'سعد', relation: 'mother', phone: '123'}).problem, 'contact_phone');
  assert.equal(contactInput({name: 'سعد\u0000 الأول‮', relation: 'mother', phone: '0555555555'}).value.name, 'سعد الأول', 'control characters and direction marks go');
});

await check('a note has a kind and words; sharing with the cafeteria is the parent’s own yes', () => {
  assert.deepEqual(noteInput({category: 'allergy', text: '  حساسية من الفول السوداني  ', share: true}), {ok: true, value: {category: 'allergy', text: 'حساسية من الفول السوداني', share: true}});
  assert.equal(noteInput({category: 'mental', text: 'يحتاج إلى وقت إضافي'}).value.share, false, 'not shared unless said so');
  assert.equal(noteInput({category: 'diet', text: 'نباتي', share: false}).value.share, false);
  assert.equal(noteInput({category: 'diet', text: 'ab'}).problem, 'note_short');
  assert.equal(noteInput({category: 'diet', text: '   '}).problem, 'note_short');
  assert.equal(noteInput({category: 'diet', text: 'س'.repeat(FAMILY_LIMITS.note.max)}).ok, true);
  assert.equal(noteInput({category: 'diet', text: 'س'.repeat(FAMILY_LIMITS.note.max + 1)}).problem, 'note_long');
  assert.equal(noteInput({category: 'weather', text: 'ملاحظة'}).problem, 'category');
  assert.equal(noteInput({text: 'ملاحظة'}).problem, 'category');
  for (const share of ['yes', 1, 'true', null]) assert.equal(noteInput({category: 'diet', text: 'ملاحظة', share}).problem, 'share', String(share));
  assert.equal(noteInput({category: 'diet', text: 'ملاحظة\u0000 أولى‮\n\n\n\nثانية', share: false}).value.text, 'ملاحظة أولى\n\nثانية');
});

await check('every problem the routes name has a sentence for the parent', () => {
  for (const problem of ['contact_name', 'relation', 'relation_text', 'contact_phone', 'category', 'note_short', 'note_long', 'share', 'children', 'child', 'duplicate', 'contacts_full', 'notes_full', 'limit', 'not_found']) {
    assert.ok(FAMILY_PROBLEMS[problem] && FAMILY_PROBLEMS[problem].length > 5, problem);
  }
});

const CONTACT = {id: 'c1', school_id: 's1', student_id: 'st1', student_name: 'سالم', grade: 'الثالث', classroom: 'أ', parent_phone: '0555550001', name: 'فاطمة', relation: 'mother', relation_text: '', phone: '0555550002', created_at: 'x', updated_at: '2026-12-07T07:00:00.000Z'};
const NOTE = {id: 'n1', school_id: 's1', student_id: 'st1', student_name: 'سالم', grade: 'الثالث', classroom: 'أ', parent_phone: '0555550001', category: 'allergy', note: 'حساسية من الفول السوداني', share_cafeteria: 1, seen_at: '', seen_by_name: '', created_at: 'x', updated_at: '2026-12-07T07:00:00.000Z'};

await check('what each side is shown: nobody gets the parent’s own phone; the school gets the number to call; the cafeteria gets the words and nothing else', () => {
  for (const view of [parentContactView(CONTACT), parentNoteView(NOTE), staffContactView(CONTACT), staffNoteView(NOTE), cafeteriaNoteView(NOTE)]) {
    const text = JSON.stringify(view);
    for (const secret of ['0555550001', 'parent_phone', 'seen_by_name']) assert.ok(!text.includes(secret), secret);
  }
  assert.equal(staffContactView(CONTACT).phone, '0555550002', 'the school needs the number it would call');
  assert.equal(parentNoteView(NOTE).share, true);
  assert.deepEqual(cafeteriaNoteView(NOTE), {category: 'allergy', label: 'حساسية', text: 'حساسية من الفول السوداني'});
  assert.deepEqual(Object.keys(cafeteriaNoteView(NOTE)).sort(), ['category', 'label', 'text'], 'no student, no school, no contact');
  assert.equal(staffNoteView(NOTE).seen, false);
  assert.equal(staffNoteView({...NOTE, seen_at: 'y', seen_by_name: 'الوكيل'}).seen, true);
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
  const ofA = (child = childA) => ({schoolId: A.id, studentId: child.id});
  const parentGet = (who) => call(sessions.parent[who], '/api/parent/child-info');
  const parentPost = (who, body, init) => call(sessions.parent[who], '/api/parent/child-info', {method: 'POST', body, ...init});
  const addContact = (who, extra = {}) => parentPost(who, {op: 'contact_add', children: [ofA()], name: 'فاطمة علي', relation: 'mother', phone: '0555000001', ...extra});
  const addNote = (who, extra = {}) => parentPost(who, {op: 'note_add', children: [ofA()], category: 'health', text: 'يعاني من الربو الخفيف', share: false, ...extra});
  const staffGet = (cookie, query = '') => call(cookie, `/api/child-info${query}`);
  const staffSeen = (cookie, ids, init) => call(cookie, '/api/child-info', {method: 'POST', body: {op: 'seen', ids}, ...init});

  await check('only a signed-in parent reaches the parent route, and only the school’s agent and the administrator reach the school route', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, officer: sessions.officer.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent, parent: sessions.parent.a};
    for (const [who, cookie] of Object.entries(cookies)) {
      for (const method of ['GET', 'POST']) {
        assert.equal((await gate(cookie, '/api/parent/child-info', {method})).allowed, who === 'parent', `${who} ${method} /api/parent/child-info`);
        assert.equal((await gate(cookie, '/api/child-info', {method})).allowed, ['admin', 'adminInSchool', 'deputy'].includes(who), `${who} ${method} /api/child-info`);
      }
    }
  });

  let contactId;
  await check('a parent adds an emergency contact for his child, and it is stored whole', async () => {
    const answer = await addContact('a');
    assert.equal(answer.status, 200, answer.text);
    assert.deepEqual([answer.json.added, answer.json.skipped], [1, 0]);
    const row = await one('SELECT * FROM khotwa_emergency_contacts WHERE school_id=? AND student_id=?', A.id, childA.id);
    contactId = row.id;
    assert.deepEqual(
      {school: row.school_id, student: row.student_id, name: row.student_name, grade: row.grade, classroom: row.classroom, parent: row.parent_phone, contact: row.name, relation: row.relation, text: row.relation_text, phone: row.phone},
      {school: A.id, student: childA.id, name: childA.name, grade: childA.grade, classroom: childA.classroom, parent: phones.a, contact: 'فاطمة علي', relation: 'mother', text: '', phone: '0555000001'},
    );
    const listed = await parentGet('a');
    assert.equal(listed.status, 200, listed.text);
    assert.deepEqual(listed.json.contacts.map((c) => [c.name, c.relation, c.phone]), [['فاطمة علي', 'mother', '0555000001']]);
    assert.deepEqual(listed.json.limits, {contacts: 6, notes: 20});
    for (const secret of [phones.a, 'parent_phone']) assert.ok(!listed.text.includes(secret), `the list holds ${secret}`);
  });

  await check('the same number is not added twice for a child, a bad one is refused, and a child has at most six contacts', async () => {
    assert.equal((await addContact('a')).json.problem, 'duplicate');
    assert.equal((await addContact('a', {phone: '+٩٦٦ ٥٥ ٥٠٠٠٠٠١'})).status, 200, 'a different number');
    for (const [extra, problem] of [[{phone: '123'}, 'contact_phone'], [{name: ''}, 'contact_name'], [{relation: 'friend'}, 'relation'], [{relation: 'other'}, 'relation_text'], [{children: []}, 'children'], [{children: undefined}, 'children']]) {
      const answer = await addContact('a', extra);
      assert.equal(answer.status, 400, `${JSON.stringify(extra)}: ${answer.text}`);
      assert.equal(answer.json.problem, problem);
    }
    for (let n = 2; n <= 5; n++) assert.equal((await addContact('a', {phone: `055500010${n}`, name: `قريب ${n}`, relation: 'other', relationText: 'قريب العائلة'})).status, 200);
    const full = await addContact('a', {phone: '0555000199', name: 'زائد'});
    assert.equal(full.status, 409, full.text);
    assert.equal(full.json.problem, 'contacts_full');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE student_id=?', childA.id)).n, 6);
  });

  await check('a parent changes and deletes his own contact; a number cannot change into one the child already has', async () => {
    assert.equal((await parentPost('a', {op: 'contact_update', id: contactId, name: 'فاطمة محمد', relation: 'grandmother', phone: '0555000777'})).status, 200);
    const row = await one('SELECT * FROM khotwa_emergency_contacts WHERE id=?', contactId);
    assert.deepEqual([row.name, row.relation, row.phone], ['فاطمة محمد', 'grandmother', '0555000777']);
    const clash = await parentPost('a', {op: 'contact_update', id: contactId, name: 'فاطمة', relation: 'mother', phone: '0555000102'});
    assert.equal(clash.status, 409, clash.text);
    assert.equal(clash.json.problem, 'duplicate');
    assert.equal((await parentPost('a', {op: 'contact_update', id: contactId, name: '', relation: 'mother', phone: '0555000777'})).json.problem, 'contact_name');
    const spare = (await rows('SELECT id FROM khotwa_emergency_contacts WHERE student_id=? AND id<>? ORDER BY created_at', childA.id, contactId))[0].id;
    assert.equal((await parentPost('a', {op: 'contact_remove', id: spare})).status, 200);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE id=?', spare)).n, 0);
    assert.equal((await parentPost('a', {op: 'contact_remove', id: spare})).status, 404, 'gone is gone');
  });

  await check('another parent cannot see, change or delete them, and cannot add for a child that is not his', async () => {
    for (const who of ['b', 'ab']) {
      assert.ok(!(await parentGet(who)).text.includes('0555000777'), `${who} sees nothing of a's`);
      assert.equal((await parentPost(who, {op: 'contact_update', id: contactId, name: 'اختراق', relation: 'mother', phone: '0555000888'})).status, 404);
      assert.equal((await parentPost(who, {op: 'contact_remove', id: contactId})).status, 404);
      const add = await addContact(who);
      assert.equal(add.status, 400, `${who}: ${add.text}`);
      assert.equal(add.json.problem, 'child');
      assert.equal((await addNote(who)).json.problem, 'child');
    }
    assert.equal((await one('SELECT name FROM khotwa_emergency_contacts WHERE id=?', contactId)).name, 'فاطمة محمد');
    assert.equal((await parentPost('a', {op: 'contact_add', children: [{schoolId: B.id, studentId: childA.id}], name: 'س س', relation: 'mother', phone: '0555000001'})).json.problem, 'child', 'a school the parent is not linked to');
    assert.equal((await parentPost('a', {op: 'contact_add', children: [{schoolId: A.id, studentId: 'no-such'}], name: 'س س', relation: 'mother', phone: '0555000001'})).json.problem, 'child');
    assert.equal((await parentPost('a', {op: 'contact_add', children: [{schoolId: A.id}], name: 'س س', relation: 'mother', phone: '0555000001'})).json.problem, 'child');
    assert.equal((await parentPost('a', {op: 'other'})).status, 400);
    assert.equal((await parentPost('a', {op: 'contact_add', children: [ofA()], name: 'فاطمة علي', relation: 'mother', phone: '0555000009'}, {headers: {Origin: 'https://evil.example'}})).status, 403);
  });

  await check('one contact can be added for several of the parent’s children, in several schools, and a repeat skips what is already there', async () => {
    const both = [ofA(childAB_A), {schoolId: B.id, studentId: childAB_B.id}];
    const made = await parentPost('ab', {op: 'contact_add', children: both, name: 'عبدالله الجد', relation: 'grandfather', phone: '0555000444'});
    assert.equal(made.status, 200, made.text);
    assert.deepEqual([made.json.added, made.json.skipped], [2, 0]);
    assert.deepEqual((await rows('SELECT school_id, student_id FROM khotwa_emergency_contacts WHERE phone=? ORDER BY school_id', '0555000444')).map((row) => row.school_id).sort(), [A.id, B.id].sort());
    const again = await parentPost('ab', {op: 'contact_add', children: [...both, ...both], name: 'عبدالله الجد', relation: 'grandfather', phone: '0555000444'});
    assert.equal(again.status, 200, again.text);
    assert.deepEqual([again.json.added, again.json.skipped], [0, 2], 'the same child named twice counts once, and both already have him');
    const eleven = await parentPost('ab', {op: 'contact_add', children: [...both, ...Array.from({length: 9}, (_, n) => ({schoolId: A.id, studentId: `x${n}`}))], name: 'عبدالله الجد', relation: 'grandfather', phone: '0555000445'});
    assert.equal(eleven.status, 400, 'more than ten children at once');
    const mixed = await parentPost('ab', {op: 'contact_add', children: [ofA(childAB_A), {schoolId: A.id, studentId: childA.id}], name: 'س س', relation: 'mother', phone: '0555000446'});
    assert.equal(mixed.json.problem, 'child', 'every child in the list has to be his own, or nothing is added');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE phone=?', '0555000446')).n, 0);
  });

  let noteId, sharedNoteId;
  await check('a parent writes a note about his child; Student Affairs gets it as new', async () => {
    const made = await addNote('a');
    assert.equal(made.status, 200, made.text);
    const row = await one('SELECT * FROM khotwa_parent_notes WHERE student_id=? AND category=?', childA.id, 'health');
    noteId = row.id;
    assert.deepEqual({school: row.school_id, name: row.student_name, parent: row.parent_phone, category: row.category, note: row.note, share: row.share_cafeteria, seen: row.seen_at}, {school: A.id, name: childA.name, parent: phones.a, category: 'health', note: 'يعاني من الربو الخفيف', share: 0, seen: ''});
    const shared = await addNote('a', {category: 'allergy', text: 'حساسية من الفول السوداني', share: true});
    assert.equal(shared.status, 200, shared.text);
    sharedNoteId = (await one('SELECT id FROM khotwa_parent_notes WHERE student_id=? AND category=?', childA.id, 'allergy')).id;
    assert.equal((await addNote('a', {category: 'mental', text: 'يخجل من التحدث أمام الصف', share: false})).status, 200);
    const listed = (await parentGet('a')).json.notes;
    assert.equal(listed.length, 3);
    assert.deepEqual(listed.find((n) => n.id === sharedNoteId), {id: sharedNoteId, schoolId: A.id, studentId: childA.id, category: 'allergy', text: 'حساسية من الفول السوداني', share: true, seen: false, updatedAt: listed.find((n) => n.id === sharedNoteId).updatedAt});
  });

  await check('a note needs a kind and words; a child has at most twenty', async () => {
    for (const [extra, problem] of [[{category: 'weather'}, 'category'], [{text: 'ab'}, 'note_short'], [{text: 'س'.repeat(1001)}, 'note_long'], [{share: 'yes'}, 'share'], [{children: []}, 'children']]) {
      const answer = await addNote('a', extra);
      assert.equal(answer.status, 400, `${JSON.stringify(extra)}: ${answer.text}`);
      assert.equal(answer.json.problem, problem);
    }
    for (let n = 0; n < 17; n++) await DB.prepare("INSERT INTO khotwa_parent_notes(id,school_id,student_id,student_name,parent_phone,category,note,created_at,updated_at) VALUES(?,?,?,?,?,'other','ملاحظة',?,?)").bind(`fill-${n}`, A.id, childA.id, 'x', phones.a, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z').run();
    const full = await addNote('a');
    assert.equal(full.status, 409, full.text);
    assert.equal(full.json.problem, 'notes_full');
    await DB.prepare("DELETE FROM khotwa_parent_notes WHERE id LIKE 'fill-%'").run();
  });

  await check('Student Affairs reads the contacts and notes in the student’s file: the number to call, the words, and no parent account phone', async () => {
    const file = await staffGet(sessions.deputy.a, `?student=${childA.id}`);
    assert.equal(file.status, 200, file.text);
    assert.deepEqual(file.json.contacts.map((c) => c.phone).sort(), ['0555000102', '0555000103', '0555000104', '0555000105', '0555000777'].sort());
    assert.equal(file.json.notes.length, 3);
    assert.ok(file.json.notes.every((n) => n.seen === false));
    for (const secret of [phones.a, 'parent_phone']) assert.ok(!file.text.includes(secret), `the file holds ${secret}`);
    assert.deepEqual((await staffGet(sessions.admin.a, `?student=${childA.id}`)).json.notes.length, 3, 'the administrator inside the school reads the same');
    assert.equal((await staffGet(sessions.deputy.a, '?student=nobody')).json.notes.length, 0);
    assert.equal((await staffGet(sessions.deputy.b, `?student=${childA.id}`)).json.notes.length, 0, 'another school sees none of it');
    assert.equal((await staffGet(sessions.deputy.b, `?student=${childA.id}`)).json.contacts.length, 0);
  });

  await check('the school’s list puts new notes first, counts them for the menu, and «read it» keeps the first reader', async () => {
    assert.equal((await staffGet(sessions.deputy.a, '?count=1')).json.unseen, 3, 'three notes of school a so far (the parent of two schools wrote none)');
    const list = await staffGet(sessions.deputy.a);
    assert.equal(list.json.scope, 'new');
    assert.equal(list.json.counts.unseen, 3);
    assert.ok(list.json.notes.every((n) => n.studentName === childA.name && !n.seen));
    assert.ok(!list.text.includes(phones.a));
    const seen = await staffSeen(sessions.deputy.a, [noteId, sharedNoteId]);
    assert.equal(seen.status, 200, seen.text);
    assert.equal((await staffGet(sessions.deputy.a, '?count=1')).json.unseen, 1);
    assert.equal((await staffGet(sessions.deputy.a)).json.notes.length, 1, 'only the new one is left on the «new» list');
    const all = await staffGet(sessions.deputy.a, '?scope=all');
    assert.equal(all.json.notes.length, 3);
    assert.equal(all.json.notes.find((n) => n.id === noteId).seen, true);
    const first = (await one('SELECT seen_by_name AS by FROM khotwa_parent_notes WHERE id=?', noteId)).by;
    await staffSeen(sessions.admin.a, [noteId]);
    assert.equal((await one('SELECT seen_by_name AS by FROM khotwa_parent_notes WHERE id=?', noteId)).by, first, 'the first reader stays');
    assert.equal((await staffSeen(sessions.deputy.b, [noteId])).status, 200, 'another school’s call changes nothing');
    assert.equal((await staffSeen(sessions.deputy.a, [])).status, 400);
    assert.equal((await staffSeen(sessions.deputy.a, [noteId], {headers: {Origin: 'https://evil.example'}})).status, 403);
  });

  await check('a changed note is new to Student Affairs again; deleting one removes it', async () => {
    const changed = await parentPost('a', {op: 'note_update', id: noteId, category: 'health', text: 'يعاني من الربو، ويستخدم بخاخًا', share: false});
    assert.equal(changed.status, 200, changed.text);
    assert.equal((await one('SELECT seen_at AS s, note FROM khotwa_parent_notes WHERE id=?', noteId)).s, '');
    assert.equal((await staffGet(sessions.deputy.a, '?count=1')).json.unseen, 2);
    assert.equal((await parentPost('a', {op: 'note_update', id: noteId, category: 'health', text: 'ab'})).json.problem, 'note_short');
    assert.equal((await parentPost('b', {op: 'note_update', id: noteId, category: 'health', text: 'اختراق الملاحظة'})).status, 404);
    assert.equal((await parentPost('b', {op: 'note_remove', id: noteId})).status, 404);
    await addNote('a', {text: 'ملاحظة مؤقتة للحذف'});
    const temporary = (await one("SELECT id FROM khotwa_parent_notes WHERE note='ملاحظة مؤقتة للحذف'")).id;
    assert.equal((await parentPost('a', {op: 'note_remove', id: temporary})).status, 200);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE id=?', temporary)).n, 0);
  });

  await check('when the number on the child’s record is no longer the parent’s, the parent no longer sees or changes his rows', async () => {
    const table = `tenant_${A.id}_students`;
    await DB.prepare(`UPDATE ${table} SET phone='0599999999' WHERE id=?`).bind(childA.id).run();
    try {
      const listed = await parentGet('a');
      assert.deepEqual([listed.json.contacts.length, listed.json.notes.length], [0, 0]);
      assert.equal((await parentPost('a', {op: 'contact_remove', id: contactId})).status, 404);
      assert.equal((await parentPost('a', {op: 'note_update', id: noteId, category: 'health', text: 'تعديل غير مسموح'})).status, 404);
      assert.equal((await addNote('a')).json.problem, 'child');
    } finally {
      await DB.prepare(`UPDATE ${table} SET phone=? WHERE id=?`).bind(phones.a, childA.id).run();
    }
    assert.ok((await parentGet('a')).json.contacts.length > 0);
  });

  await check('a parent may add only so much in a day', async () => {
    const stamp = new Date().toISOString();
    for (let n = 0; n < 60; n++) await DB.prepare("INSERT INTO khotwa_parent_notes(id,school_id,student_id,student_name,parent_phone,category,note,created_at,updated_at) VALUES(?,?,?,?,?,'other','ملاحظة',?,?)").bind(`day-${n}`, B.id, 'day-student', 'x', phones.b, stamp, stamp).run();
    const refused = await parentPost('b', {op: 'note_add', children: [{schoolId: B.id, studentId: seeded[B.id].students.id}], category: 'other', text: 'ملاحظة جديدة'});
    assert.equal(refused.status, 429, refused.text);
    assert.equal(refused.json.problem, 'limit');
    await DB.prepare("DELETE FROM khotwa_parent_notes WHERE id LIKE 'day-%'").run();
  });

  // -- what goes with a student and with a school -------------------------------------------------------------------------------------------

  await check('deleting a student in the administrator tool takes his contacts and notes with him, and no one else’s', async () => {
    const id = 'family-test-student';
    await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id, 'طالب للحذف', 'الرابع', 'أ', '', '0500000001', '', '2026-12-01', '2026-12-01').run();
    const now = new Date().toISOString();
    await DB.prepare("INSERT INTO khotwa_emergency_contacts(id,school_id,student_id,student_name,parent_phone,name,relation,phone,created_at,updated_at) VALUES('fd-1',?,?,'طالب للحذف','0500000001','قريب','mother','0555111222',?,?)").bind(A.id, id, now, now).run();
    await DB.prepare("INSERT INTO khotwa_parent_notes(id,school_id,student_id,student_name,parent_phone,category,note,created_at,updated_at) VALUES('fd-2',?,?,'طالب للحذف','0500000001','health','ملاحظة',?,?)").bind(A.id, id, now, now).run();
    const others = [(await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE student_id<>?', id)).n];
    const removed = await call(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'delete', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only', expect: 1, confirmCode: 'CODE-a'}});
    assert.equal(removed.status, 200, removed.text);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE student_id=?', id)).n, 0);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE student_id=?', id)).n, 0);
    assert.deepEqual([(await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE student_id<>?', id)).n], others);
  });

  await check('deleting a school deletes its contacts and notes, and leaves the other school’s alone', async () => {
    assert.equal((await parentPost('ab', {op: 'note_add', children: [{schoolId: B.id, studentId: childAB_B.id}], category: 'family', text: 'ملاحظة مدرسة ب'})).status, 200);
    const mineA = [(await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE school_id=?', A.id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE school_id=?', A.id)).n];
    assert.ok(mineA[0] > 0 && mineA[1] > 0);
    assert.ok((await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE school_id=?', B.id)).n > 0);
    assert.ok((await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE school_id=?', B.id)).n > 0);
    await DB.prepare(`UPDATE "tenant_${B.id}_school_evidence" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run();
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    for (const table of ['khotwa_emergency_contacts', 'khotwa_parent_notes']) assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id=?`, B.id)).n, 0, table);
    assert.deepEqual([(await one('SELECT COUNT(*) AS n FROM khotwa_emergency_contacts WHERE school_id=?', A.id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_parent_notes WHERE school_id=?', A.id)).n], mineA);
  });
  // Last: a school with a cafeteria cannot be deleted (it holds money records), so the cafeteria is set up after the deletions.
  await check('the cafeteria’s agent sees at the counter only the notes the parent shared, and nothing else of what he wrote', async () => {
    // One cafeteria in school a, with its agent and its administrator (the cafeteria route only accepts UUIDs).
    const cafe = {a: 'f1111111-1111-4111-8111-111111111111'};
    await DB.prepare("INSERT INTO fushati_cafeterias(id,school_id,name,active,created_at) VALUES(?,?,'مقصف الاختبار',1,'2026-11-02T08:00:00.000Z')").bind(cafe.a, A.id).run();
    const assign = (userId, permissions) => DB.prepare('INSERT INTO fushati_assignments(user_id,cafeteria_id,permissions) VALUES(?,?,?)').bind(userId, cafe.a, JSON.stringify(permissions)).run();
    await assign(harness.fushatiIds.agent1, ['pos']);
    await assign(harness.fushatiIds.admin1, ['*']);
    const qr = await call(sessions.parent.a, `/api/fushati?op=qr&cafeteriaId=${cafe.a}&studentId=${childA.id}`);
    assert.equal(qr.status, 200, qr.text);
    const lookup = (cookie) => call(cookie, `/api/fushati?op=lookup&token=${encodeURIComponent(qr.json.token)}`);
    for (const cookie of [sessions.fushatiAgent, sessions.fushatiAdmin]) {
      const seen = await lookup(cookie);
      assert.equal(seen.status, 200, seen.text);
      assert.deepEqual(seen.json.parentNotes, [{category: 'allergy', label: 'حساسية', text: 'حساسية من الفول السوداني'}]);
      for (const hidden of ['الربو', 'يخجل', '0555000', 'فاطمة', phones.a, 'parent_phone']) assert.ok(!seen.text.includes(hidden), `the counter shows ${hidden}`);
    }
    // The parent unticks «share» and it goes; ticks another note and it comes.
    assert.equal((await parentPost('a', {op: 'note_update', id: sharedNoteId, category: 'allergy', text: 'حساسية من الفول السوداني', share: false})).status, 200);
    assert.deepEqual((await lookup(sessions.fushatiAgent)).json.parentNotes, []);
    assert.equal((await parentPost('a', {op: 'note_update', id: noteId, category: 'health', text: 'يعاني من الربو، ويستخدم بخاخًا', share: true})).status, 200);
    assert.deepEqual((await lookup(sessions.fushatiAgent)).json.parentNotes.map((n) => n.category), ['health']);
    // A note of the same name in another school is not this child’s.
    await DB.prepare("INSERT INTO khotwa_parent_notes(id,school_id,student_id,student_name,parent_phone,category,note,share_cafeteria,created_at,updated_at) VALUES('other-school',?,?,'x','0500000000','diet','ملاحظة مدرسة أخرى',1,'2026-12-01','2026-12-01')").bind(B.id, childA.id).run();
    assert.ok(!(await lookup(sessions.fushatiAgent)).text.includes('ملاحظة مدرسة أخرى'));
    await DB.prepare("DELETE FROM khotwa_parent_notes WHERE id='other-school'").run();
    // The cafeteria's people cannot read the school's route or the parent's.
    assert.equal((await call(sessions.fushatiAgent, `/api/child-info?student=${childA.id}`)).status === 200, false);
    assert.equal((await call(sessions.fushatiAdmin, '/api/parent/child-info')).status === 200, false);
  });
} finally {
  await harness.close();
}

console.log(`Family info test passed: ${checks} checks (phone and note rules, contacts for one child or several, notes and their sharing, what Student Affairs reads, what the cafeteria's agent sees, privacy between schools and parents, a number that changed hands, the daily limit, deletion with a student and a school).`);
