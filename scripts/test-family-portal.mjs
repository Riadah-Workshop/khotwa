// What a parent adds to the Parent Portal about the family (lib/family-portal.ts, lib/family-files.ts, lib/family-read.ts, app/api/parent/family, app/api/family,
// app/api/manager/family, docs/FAMILY-PORTAL.md).
//   1. The rules: the custody record, Student Affairs' review, the files (2 MB, PDF or JPG, three to a subject), the ideas box, what each side is shown
//   2. The routes, through the real gateway on a real database: a parent writes the custody record and attaches the deed; Student Affairs checks it and the
//      school manager only reads it; files on a note, on the custody record and on a complaint; the ideas box and the school's reply; the «transport»
//      complaint kind; one school and one parent never see another's; a number that changed hands; deletion with a student and a school
// The clock is a Monday morning in Riyadh so the answers do not depend on when the test runs.
import './support/fixed-clock.mjs';
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {
  AREA_LABELS, CUSTODY_HOLDERS, CUSTODY_LABELS, FAMILY_FILE_TYPES, FAMILY_PORTAL_LIMITS, FAMILY_PORTAL_PROBLEMS, FILE_SUBJECTS, IDEA_AREAS, IDEA_STATUSES, IDEA_STATUS_LABELS,
  PARENTS_LABELS, PARENTS_STATUSES, REVIEW_LABELS, REVIEW_STATUSES, SUBJECT_TABLES, familyFileKey, familyFileProblem, fileView, ideaInput, ideaReplyInput,
  parentIdeaView, parentStatusView, reviewInput, staffIdeaView, staffStatusView, statusInput,
} from '../lib/family-portal.ts';
import {COMPLAINT_KINDS, KIND_LABELS} from '../lib/complaints.ts';
import {createHarness} from './support/school-harness.mjs';

let checks = 0;
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };
const check = runner(() => { checks += 1; }, {named: true});

// ---- 1. The rules ---------------------------------------------------------------------------------------------------------------------

await check('the closed lists have Arabic and English names, and the limits are the ones the screens say', () => {
  assert.deepEqual([...PARENTS_STATUSES], ['together', 'divorced', 'separated', 'widowed', 'other']);
  assert.deepEqual([...CUSTODY_HOLDERS], ['both', 'mother', 'father', 'guardian']);
  assert.deepEqual([...REVIEW_STATUSES], ['submitted', 'verified', 'needs_changes']);
  assert.deepEqual([...IDEA_AREAS], ['school', 'transport', 'cafeteria', 'activities', 'communication', 'other']);
  assert.deepEqual([...IDEA_STATUSES], ['new', 'review', 'adopted', 'declined']);
  assert.deepEqual([...FILE_SUBJECTS], ['note', 'custody', 'complaint']);
  for (const [list, labels] of [[PARENTS_STATUSES, PARENTS_LABELS], [CUSTODY_HOLDERS, CUSTODY_LABELS], [REVIEW_STATUSES, REVIEW_LABELS], [IDEA_AREAS, AREA_LABELS], [IDEA_STATUSES, IDEA_STATUS_LABELS]]) {
    for (const key of list) assert.ok(labels[key].ar && labels[key].en, key);
  }
  assert.deepEqual(SUBJECT_TABLES, {note: 'khotwa_parent_notes', custody: 'khotwa_family_status', complaint: 'khotwa_complaints'});
  assert.equal(FAMILY_PORTAL_LIMITS.fileBytes, 2 * 1024 * 1024, 'the same 2 MB as the absence excuse');
  assert.equal(FAMILY_PORTAL_LIMITS.filesPerSubject, 3);
  assert.deepEqual([...FAMILY_FILE_TYPES], ['application/pdf', 'image/jpeg']);
  assert.ok(COMPLAINT_KINDS.includes('transport') && KIND_LABELS.transport.ar && KIND_LABELS.transport.en, 'a complaint can be about school transport');
});

await check('the custody record: a guardian has to be named, the others drop the name, and the texts are plain and limited', () => {
  const base = {parentsStatus: 'divorced', custody: 'mother', deedNote: ' صك رقم 123 — المحكمة العامة بالرياض ', pickupRule: 'الأم فقط\nوالأب بموافقة كتابية'};
  assert.deepEqual(statusInput(base), {ok: true, value: {parentsStatus: 'divorced', custody: 'mother', guardianName: '', deedNote: 'صك رقم 123 — المحكمة العامة بالرياض', pickupRule: 'الأم فقط\nوالأب بموافقة كتابية'}});
  assert.equal(statusInput({...base, custody: 'father', guardianName: 'اسم يجب أن يسقط'}).value.guardianName, '', 'the name is kept only for a guardian');
  assert.equal(statusInput({...base, custody: 'guardian'}).problem, 'guardian_name');
  assert.equal(statusInput({...base, custody: 'guardian', guardianName: 'ا'}).problem, 'guardian_name');
  assert.equal(statusInput({...base, custody: 'guardian', guardianName: 'ا'.repeat(61)}).problem, 'guardian_name');
  assert.equal(statusInput({...base, custody: 'guardian', guardianName: 'خالد  \n العتيبي'}).value.guardianName, 'خالد العتيبي', 'one line');
  assert.equal(statusInput({parentsStatus: 'together', custody: 'both'}).ok, true, 'the deed and the pick-up rule are optional');
  assert.equal(statusInput({...base, parentsStatus: 'friends'}).problem, 'parents_status');
  assert.equal(statusInput({...base, custody: 'uncle'}).problem, 'custody');
  assert.equal(statusInput({...base, deedNote: 'ا'.repeat(201)}).problem, 'deed_note');
  assert.equal(statusInput({...base, pickupRule: 'ا'.repeat(501)}).problem, 'pickup_rule');
  assert.equal(statusInput({...base, pickupRule: 'ا\u0000ب‮'}).value.pickupRule, 'اب', 'control characters and direction marks go');
  for (const bad of [null, undefined, 5, [], {}]) assert.equal(statusInput(bad ?? {}).ok, false);
});

await check('Student Affairs verifies a record, or sends it back with what is missing (the note is then required)', () => {
  assert.deepEqual(reviewInput({status: 'verified'}), {ok: true, status: 'verified', note: ''});
  assert.deepEqual(reviewInput({status: 'verified', note: ' تمت المطابقة '}), {ok: true, status: 'verified', note: 'تمت المطابقة'});
  assert.equal(reviewInput({status: 'needs_changes'}).problem, 'review_note');
  assert.equal(reviewInput({status: 'needs_changes', note: 'ا'}).problem, 'review_note');
  assert.deepEqual(reviewInput({status: 'needs_changes', note: 'الصك غير واضح'}), {ok: true, status: 'needs_changes', note: 'الصك غير واضح'});
  assert.equal(reviewInput({status: 'needs_changes', note: 'ا'.repeat(301)}).problem, 'review_note_long');
  for (const status of ['submitted', 'done', '', null, undefined]) assert.equal(reviewInput({status, note: 'ملاحظة'}).problem, 'review_status', String(status));
});

await check('a file is a PDF or a JPG of at most 2 MB, and its storage key is under its school and subject with a part nobody can guess', () => {
  const MAX = 2 * 1024 * 1024;
  assert.equal(familyFileProblem('application/pdf', 1000), null);
  assert.equal(familyFileProblem('image/jpeg', MAX), null, '2 MB exactly');
  assert.equal(familyFileProblem('image/jpeg', MAX + 1), 'file_big');
  assert.equal(familyFileProblem('application/pdf', 0), 'no_file');
  for (const mime of ['image/png', 'image/webp', 'image/gif', 'text/html', 'application/octet-stream', '']) assert.equal(familyFileProblem(mime, 100), 'file_type', mime);
  assert.equal(familyFileKey('s1', 'custody', 'r9', 'abc'), 'family-files/s1/custody/r9/abc');
  for (const problem of ['no_file', 'file_big', 'file_type', 'files_full', 'files_off']) assert.ok(FAMILY_PORTAL_PROBLEMS[problem], problem);
});

await check('an idea has an area, a short title and words; the school answers with words and says what became of it', () => {
  assert.deepEqual(ideaInput({area: 'transport', title: '  حافلة إضافية  ', details: '  نقترح إضافة حافلة صباحية لحي النرجس  '}), {ok: true, value: {area: 'transport', title: 'حافلة إضافية', details: 'نقترح إضافة حافلة صباحية لحي النرجس'}});
  assert.equal(ideaInput({area: 'sport', title: 'عنوان', details: 'ا'.repeat(20)}).problem, 'area');
  assert.equal(ideaInput({area: 'school', title: 'ع', details: 'ا'.repeat(20)}).problem, 'title_short');
  assert.equal(ideaInput({area: 'school', title: 'ع'.repeat(81), details: 'ا'.repeat(20)}).problem, 'title_long');
  assert.equal(ideaInput({area: 'school', title: 'عنوان', details: 'قصير'}).problem, 'idea_short');
  assert.equal(ideaInput({area: 'school', title: 'عنوان', details: 'ا'.repeat(1501)}).problem, 'idea_long');
  assert.equal(ideaInput({area: 'school', title: 'سطر\nثان', details: 'ا'.repeat(20)}).value.title, 'سطر ثان', 'a title is one line');
  assert.deepEqual(ideaReplyInput({reply: 'شكرًا، سندرسها'}), {ok: true, reply: 'شكرًا، سندرسها', status: 'review'});
  assert.equal(ideaReplyInput({reply: 'تم اعتمادها', status: 'adopted'}).status, 'adopted');
  assert.equal(ideaReplyInput({reply: 'لا يمكن حاليًا', status: 'declined'}).status, 'declined');
  assert.equal(ideaReplyInput({reply: 'تم', status: 'new'}).problem, 'idea_status', 'it cannot go back to «new»');
  assert.equal(ideaReplyInput({reply: 'تم', status: 'done'}).problem, 'idea_status');
  assert.equal(ideaReplyInput({reply: 'ا'}).problem, 'reply_short');
  assert.equal(ideaReplyInput({reply: 'ا'.repeat(1001)}).problem, 'reply_long');
});

await check('what each side is shown: never the parent’s account phone, never a storage key', () => {
  const status = {
    id: 'r1', school_id: 's1', student_id: 'st1', student_name: 'طالب', grade: 'الرابع', classroom: 'أ', parent_phone: '0500000001', parents_status: 'divorced', custody: 'guardian',
    guardian_name: 'خالد', deed_note: 'صك 1', pickup_rule: 'الأم فقط', review_status: 'verified', review_note: 'ممتاز', reviewed_by_name: 'الوكيل', reviewed_at: '2026-12-21T08:00:00Z',
    seen_at: '2026-12-21T08:00:00Z', created_at: 'x', updated_at: 'y',
  };
  const idea = {
    id: 'i1', school_id: 's1', student_id: 'st1', student_name: 'طالب', grade: 'الرابع', classroom: 'أ', parent_phone: '0500000001', area: 'transport', title: 'عنوان', details: 'تفاصيل الفكرة',
    status: 'adopted', reply: 'تم', replied_by_name: 'الوكيل', replied_at: 'z', staff_unread: 0, parent_unread: 1, created_at: 'x', updated_at: 'y',
  };
  const file = {id: 'f1', school_id: 's1', student_id: 'st1', parent_phone: '0500000001', subject_kind: 'custody', subject_id: 'r1', file_key: 'family-files/s1/custody/r1/secret', file_name: 'صك.pdf', file_mime: 'application/pdf', file_size: 1234, created_at: 'x'};
  for (const view of [parentStatusView(status), staffStatusView(status), parentIdeaView(idea), staffIdeaView(idea), fileView(file)]) {
    const text = JSON.stringify(view);
    for (const secret of ['0500000001', 'parent_phone', 'secret', 'file_key']) assert.ok(!text.includes(secret), `${secret} in ${text}`);
  }
  assert.equal(parentStatusView(status).review, 'verified');
  assert.equal(staffStatusView(status).seen, true);
  assert.equal(staffStatusView({...status, seen_at: ''}).seen, false);
  assert.equal(parentIdeaView(idea).unread, true);
  assert.equal(staffIdeaView(idea).unread, false);
  assert.deepEqual(fileView(file), {id: 'f1', kind: 'custody', subjectId: 'r1', name: 'صك.pdf', mime: 'application/pdf', size: 1234, at: 'x'});
});

// ---- 2. The routes --------------------------------------------------------------------------------------------------------------------

const harness = await createHarness({officers: true});
try {
  const {sessions, serve, gate, DB, env, seeded, sharedChildren, phones, schoolByKey} = harness;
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

  // A stand-in for R2 so the files can be stored and read back.
  const objects = new Map();
  env.BUCKET = {
    async put(key, value) { objects.set(key, new Uint8Array(value)); },
    async get(key) { const value = objects.get(key); return value ? {body: new Blob([value]).stream()} : null; },
    async delete(key) { objects.delete(key); },
  };
  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 1, 2, 3, 4]);
  const JPG = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1]);
  const PDF = new TextEncoder().encode('%PDF-1.4 deed');
  const pdfOf = (size) => { const bytes = new Uint8Array(size).fill(32); bytes.set(new TextEncoder().encode('%PDF-1.4'), 0); return bytes; };

  const parentGet = (who) => call(sessions.parent[who], '/api/parent/family');
  const parentPost = (who, body, init) => call(sessions.parent[who], '/api/parent/family', {method: 'POST', body, ...init});
  const save = (who, extra = {}, init) => parentPost(who, {op: 'status_save', ...ofA(), parentsStatus: 'divorced', custody: 'mother', deedNote: 'صك رقم 123', pickupRule: 'الأم فقط', ...extra}, init);
  const idea = (who, extra = {}) => parentPost(who, {op: 'idea_add', ...ofA(), area: 'transport', title: 'حافلة إضافية', details: 'نقترح إضافة حافلة صباحية لحي النرجس', ...extra});
  const upload = (who, kind, id, bytes, name = 'deed.pdf', init = {}) => {
    const form = new FormData();
    if (kind !== undefined) form.append('kind', kind);
    if (id !== undefined) form.append('id', id);
    if (bytes) form.append('file', new File([bytes], name));
    return call(sessions.parent[who], '/api/parent/family/file', {method: 'POST', body: form, ...init});
  };
  const removeFile = (who, id) => call(sessions.parent[who], '/api/parent/family/file', {method: 'POST', body: {op: 'remove', id}});
  const staffGet = (cookie, query = '') => call(cookie, `/api/family${query}`);
  const staffPost = (cookie, body, init) => call(cookie, '/api/family', {method: 'POST', body, ...init});
  const managerGet = (cookie, query = '') => call(cookie, `/api/manager/family${query}`);
  const noteAdd = (who, extra = {}) => call(sessions.parent[who], '/api/parent/child-info', {method: 'POST', body: {op: 'note_add', children: [ofA()], category: 'health', text: 'يعاني من الربو الخفيف', share: false, ...extra}});
  const fileOf = (kind, id) => rows('SELECT * FROM khotwa_family_files WHERE subject_kind=? AND subject_id=? ORDER BY created_at, rowid', kind, id);

  await check('the routes are for the roles they say: parents write, Student Affairs and the administrator check, the school manager only reads', async () => {
    const cookies = {anonymous: '', admin: sessions.admin.default, adminInSchool: sessions.admin.a, deputy: sessions.deputy.a, manager: sessions.manager.a, officer: sessions.officer.a, fushatiAdmin: sessions.fushatiAdmin, fushatiAgent: sessions.fushatiAgent, parent: sessions.parent.a};
    const who = {
      '/api/parent/family': ['parent'], '/api/parent/family/file': ['parent'],
      '/api/family': ['admin', 'adminInSchool', 'deputy'], '/api/family/file': ['admin', 'adminInSchool', 'deputy'],
    };
    for (const [path, allowed] of Object.entries(who)) {
      for (const [name, cookie] of Object.entries(cookies)) {
        for (const method of ['GET', 'POST']) assert.equal((await gate(cookie, path, {method})).allowed, allowed.includes(name), `${name} ${method} ${path}`);
      }
    }
    for (const path of ['/api/manager/family', '/api/manager/family/file']) {
      for (const [name, cookie] of Object.entries(cookies)) {
        assert.equal((await gate(cookie, path)).allowed, ['admin', 'adminInSchool', 'manager'].includes(name), `${name} GET ${path}`);
        if (name === 'manager') assert.equal((await gate(cookie, path, {method: 'POST'})).allowed, false, `${name} POST ${path}: the manager reads only`);
        else if (!['admin', 'adminInSchool'].includes(name)) assert.equal((await gate(cookie, path, {method: 'POST'})).allowed, false, `${name} POST ${path}`);
      }
    }
  });

  // -- the custody record -----------------------------------------------------------------------------------------------------------------

  let recordId;
  await check('a parent writes the custody record of his child, and it is stored with the child’s own data', async () => {
    const answer = await save('a');
    assert.equal(answer.status, 200, answer.text);
    const row = await one('SELECT * FROM khotwa_family_status WHERE school_id=? AND student_id=?', A.id, childA.id);
    recordId = row.id;
    assert.deepEqual(
      {name: row.student_name, grade: row.grade, classroom: row.classroom, parent: row.parent_phone, status: row.parents_status, custody: row.custody, guardian: row.guardian_name, deed: row.deed_note, pickup: row.pickup_rule, review: row.review_status, seen: row.seen_at},
      {name: childA.name, grade: childA.grade, classroom: childA.classroom, parent: phones.a, status: 'divorced', custody: 'mother', guardian: '', deed: 'صك رقم 123', pickup: 'الأم فقط', review: 'submitted', seen: ''},
    );
    const listed = await parentGet('a');
    assert.equal(listed.status, 200, listed.text);
    assert.deepEqual(listed.json.statuses.map((s) => [s.studentId, s.parentsStatus, s.custody, s.review]), [[childA.id, 'divorced', 'mother', 'submitted']]);
    assert.deepEqual(listed.json.limits, {filesPerSubject: 3, fileBytes: 2 * 1024 * 1024});
    for (const secret of [phones.a, 'parent_phone', 'file_key']) assert.ok(!listed.text.includes(secret), `the list holds ${secret}`);
  });

  await check('a bad record, a child who is not his, a school he is not linked to: all refused, and nothing is stored', async () => {
    for (const [extra, problem] of [[{parentsStatus: 'friends'}, 'parents_status'], [{custody: 'uncle'}, 'custody'], [{custody: 'guardian'}, 'guardian_name'], [{deedNote: 'ا'.repeat(201)}, 'deed_note'], [{pickupRule: 'ا'.repeat(501)}, 'pickup_rule']]) {
      const answer = await save('a', extra);
      assert.equal(answer.status, 400, `${JSON.stringify(extra)}: ${answer.text}`);
      assert.equal(answer.json.problem, problem);
    }
    assert.equal((await save('b')).json.problem, 'child', 'another parent’s child');
    assert.equal((await save('a', {schoolId: B.id})).json.problem, 'child', 'a school he is not linked to');
    assert.equal((await save('a', {studentId: 'no-such'})).json.problem, 'child');
    assert.equal((await save('a', {studentId: undefined})).json.problem, 'child');
    assert.equal((await parentPost('a', {op: 'nothing'})).status, 400);
    assert.equal((await save('a', {}, {headers: {Origin: 'https://evil.example'}})).status, 403);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE school_id=?', A.id)).n, 1);
  });

  await check('saving the same thing again changes nothing; a change makes the record new for Student Affairs again, and a guardian is named', async () => {
    const stamp = (await one('SELECT updated_at FROM khotwa_family_status WHERE id=?', recordId)).updated_at;
    const again = await save('a');
    assert.equal(again.status, 200);
    assert.equal(again.json.unchanged, true);
    assert.equal((await one('SELECT updated_at FROM khotwa_family_status WHERE id=?', recordId)).updated_at, stamp);
    await DB.prepare("UPDATE khotwa_family_status SET review_status='verified', review_note='تمت المطابقة', reviewed_by_name='الوكيل', reviewed_at=?, seen_at=? WHERE id=?").bind(stamp, stamp, recordId).run();
    assert.equal((await save('a')).json.unchanged, true, 'saving the same record does not undo a verification');
    assert.equal((await one('SELECT review_status FROM khotwa_family_status WHERE id=?', recordId)).review_status, 'verified');
    const changed = await save('a', {custody: 'guardian', guardianName: 'خالد العتيبي'});
    assert.equal(changed.status, 200, changed.text);
    const row = await one('SELECT * FROM khotwa_family_status WHERE id=?', recordId);
    assert.deepEqual([row.custody, row.guardian_name, row.review_status, row.review_note, row.reviewed_by_name, row.reviewed_at, row.seen_at], ['guardian', 'خالد العتيبي', 'submitted', '', '', '', '']);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE school_id=? AND student_id=?', A.id, childA.id)).n, 1, 'one record a child');
  });

  await check('another parent cannot see, change or delete the record', async () => {
    for (const who of ['b', 'ab']) {
      assert.ok(!(await parentGet(who)).text.includes(recordId), `${who} sees nothing of a's`);
      assert.equal((await parentPost(who, {op: 'status_remove', id: recordId})).status, 404);
    }
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE id=?', recordId)).n, 1);
  });

  // -- the files --------------------------------------------------------------------------------------------------------------------------

  let deedId;
  await check('a parent attaches the deed: the type is read from the file’s own bytes, the size is limited, and three files fill the record', async () => {
    const first = await upload('a', 'custody', recordId, PDF, 'صك-الحضانة.pdf');
    assert.equal(first.status, 200, first.text);
    const [file] = await fileOf('custody', recordId);
    deedId = file.id;
    assert.deepEqual([file.school_id, file.student_id, file.parent_phone, file.file_name, file.file_mime, file.file_size], [A.id, childA.id, phones.a, 'صك-الحضانة.pdf', 'application/pdf', PDF.length]);
    assert.ok(file.file_key.startsWith(`family-files/${A.id}/custody/${recordId}/`) && objects.has(file.file_key), 'the key is under the school and the record');
    assert.deepEqual([...objects.get(file.file_key)], [...PDF]);
    assert.equal((await upload('a', 'custody', recordId, PNG, 'x.png')).json.problem, 'file_type');
    assert.equal((await upload('a', 'custody', recordId, PNG, 'looks-like.pdf')).json.problem, 'file_type', 'the name does not decide');
    assert.equal((await upload('a', 'custody', recordId, new Uint8Array([60, 104, 116, 109, 108, 62]), 'x.pdf')).json.problem, 'file_type', 'HTML is not a PDF');
    const big = await upload('a', 'custody', recordId, pdfOf(2 * 1024 * 1024 + 1));
    assert.equal(big.status, 413, big.text);
    assert.equal(big.json.problem, 'file_big');
    assert.equal((await upload('a', 'custody', recordId, pdfOf(2 * 1024 * 1024), 'exactly.pdf')).status, 200, '2 MB exactly is allowed');
    assert.equal((await upload('a', 'custody', recordId, JPG, 'photo.jpg')).status, 200);
    const fourth = await upload('a', 'custody', recordId, JPG, 'fourth.jpg');
    assert.equal(fourth.status, 409, fourth.text);
    assert.equal(fourth.json.problem, 'files_full');
    assert.equal((await fileOf('custody', recordId)).length, 3);
    assert.equal(objects.size, 3, 'the refused files were never kept');
    assert.equal((await upload('a', 'custody', recordId, undefined)).json.problem, 'no_file');
    assert.equal((await upload('a', 'nonsense', recordId, PDF)).json.problem, 'subject');
    assert.equal((await upload('a', undefined, recordId, PDF)).json.problem, 'subject');
    assert.equal((await upload('a', 'custody', 'no-such', PDF)).status, 404);
  });

  await check('the parent sees his files (the name, the size, never the storage key) and downloads them; no other parent can', async () => {
    const listed = await parentGet('a');
    const files = listed.json.files.filter((file) => file.subjectId === recordId);
    assert.equal(files.length, 3);
    assert.deepEqual(Object.keys(files[0]).sort(), ['at', 'id', 'kind', 'mime', 'name', 'size', 'subjectId']);
    assert.ok(!listed.text.includes('family-files/'), 'no storage key in the list');
    const own = await serve(sessions.parent.a, `/api/parent/family/file?id=${deedId}`);
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('content-type'), 'application/pdf');
    assert.match(own.headers.get('content-disposition') ?? '', /^attachment;/);
    assert.equal(own.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual([...new Uint8Array(await own.arrayBuffer())], [...PDF]);
    for (const who of ['b', 'ab']) {
      assert.equal((await call(sessions.parent[who], `/api/parent/family/file?id=${deedId}`)).status, 404, `${who} download`);
      assert.equal((await upload(who, 'custody', recordId, PDF)).status, 404, `${who} upload`);
      assert.equal((await removeFile(who, deedId)).status, 404, `${who} remove`);
    }
    assert.equal((await call(sessions.parent.a, '/api/parent/family/file?id=nothing')).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/family/file')).status, 404);
    assert.equal((await upload('a', 'custody', recordId, PDF, 'x.pdf', {headers: {Origin: 'https://evil.example'}})).status, 403);
  });

  await check('a new file makes a verified record new for Student Affairs again, and taking a file off does too', async () => {
    await removeFile('a', (await fileOf('custody', recordId))[2].id);
    const stamp = new Date().toISOString();
    await DB.prepare("UPDATE khotwa_family_status SET review_status='verified', review_note='ok', reviewed_by_name='الوكيل', reviewed_at=?, seen_at=? WHERE id=?").bind(stamp, stamp, recordId).run();
    assert.equal((await upload('a', 'custody', recordId, JPG, 'new.jpg')).status, 200);
    let row = await one('SELECT review_status, review_note, reviewed_by_name, seen_at FROM khotwa_family_status WHERE id=?', recordId);
    assert.deepEqual([row.review_status, row.review_note, row.reviewed_by_name, row.seen_at], ['submitted', '', '', '']);
    await DB.prepare("UPDATE khotwa_family_status SET review_status='verified', seen_at=? WHERE id=?").bind(stamp, recordId).run();
    assert.equal((await removeFile('a', (await fileOf('custody', recordId))[2].id)).status, 200);
    row = await one('SELECT review_status, seen_at FROM khotwa_family_status WHERE id=?', recordId);
    assert.deepEqual([row.review_status, row.seen_at], ['submitted', '']);
    assert.equal((await fileOf('custody', recordId)).length, 2);
    assert.equal(objects.size, 2, 'the removed file is gone from storage');
    assert.equal((await removeFile('a', 'nothing')).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/family/file', {method: 'POST', body: {op: 'other', id: deedId}})).status, 400);
  });

  // -- Student Affairs and the school manager -----------------------------------------------------------------------------------------------

  await check('Student Affairs reads the record with its files, and nothing of another school; the parent’s account phone is not in it', async () => {
    const list = await staffGet(sessions.deputy.a);
    assert.equal(list.status, 200, list.text);
    assert.equal(list.json.scope, 'custody');
    assert.deepEqual(list.json.counts, {total: 1, waiting: 1, needsChanges: 0, verified: 0});
    const [record] = list.json.records;
    assert.deepEqual([record.studentId, record.studentName, record.parentsStatus, record.custody, record.guardianName, record.review, record.seen], [childA.id, childA.name, 'divorced', 'guardian', 'خالد العتيبي', 'submitted', false]);
    assert.equal(record.files.length, 2);
    for (const secret of [phones.a, 'parent_phone', 'file_key', 'family-files/']) assert.ok(!list.text.includes(secret), `Student Affairs is shown ${secret}`);
    assert.equal((await staffGet(sessions.deputy.b)).json.records.length, 0, 'school b’s agent sees none of school a’s');
    const student = await staffGet(sessions.deputy.a, `?student=${childA.id}`);
    assert.equal(student.json.status.id, recordId);
    assert.equal(student.json.files.length, 2);
    assert.equal((await staffGet(sessions.deputy.b, `?student=${childA.id}`)).json.status, null);
    assert.deepEqual((await staffGet(sessions.deputy.a, '?count=1')).json, {custody: 1, ideas: 0});
    const file = await serve(sessions.deputy.a, `/api/family/file?id=${student.json.files[0].id}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await call(sessions.deputy.b, `/api/family/file?id=${student.json.files[0].id}`)).status, 404, 'a file of another school is not there');
    assert.equal((await call(sessions.deputy.a, '/api/family/file?id=nothing')).status, 404);
  });

  await check('the school manager reads the same things, read only, and only his own school’s', async () => {
    const counts = await managerGet(sessions.manager.a);
    assert.deepEqual(counts.json, {custody: 1, ideas: 0});
    const custody = await managerGet(sessions.manager.a, '?scope=custody');
    assert.equal(custody.status, 200, custody.text);
    assert.equal(custody.json.records.length, 1);
    assert.equal(custody.json.records[0].files.length, 2);
    for (const secret of [phones.a, 'parent_phone', 'file_key', 'family-files/']) assert.ok(!custody.text.includes(secret), `the manager is shown ${secret}`);
    assert.equal((await managerGet(sessions.manager.b, '?scope=custody')).json.records.length, 0, 'school b’s manager sees none of school a’s');
    assert.equal((await managerGet(sessions.manager.a, '?scope=other')).status, 400);
    const file = await serve(sessions.manager.a, `/api/manager/family/file?id=${custody.json.records[0].files[0].id}`);
    assert.equal(file.status, 200);
    assert.equal((await call(sessions.manager.b, `/api/manager/family/file?id=${custody.json.records[0].files[0].id}`)).status, 404);
    for (const body of [{op: 'custody_review', id: recordId, status: 'verified'}, {op: 'idea_reply', id: 'x', reply: 'رد'}]) {
      const blocked = await staffPost(sessions.manager.a, body);
      assert.notEqual(blocked.status, 200, 'the manager cannot write through the school’s route');
      assert.equal((await call(sessions.manager.a, '/api/manager/family', {method: 'POST', body})).status === 200, false);
    }
    assert.equal((await one('SELECT review_status FROM khotwa_family_status WHERE id=?', recordId)).review_status, 'submitted');
  });

  await check('Student Affairs verifies the record or sends it back, and the parent sees what was decided and why', async () => {
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_review', id: recordId, status: 'needs_changes'})).json.problem, 'review_note');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_review', id: recordId, status: 'done'})).json.problem, 'review_status');
    assert.equal((await staffPost(sessions.deputy.b, {op: 'custody_review', id: recordId, status: 'verified'})).status, 404, 'another school’s agent cannot decide it');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_review', id: 'no-such', status: 'verified'})).status, 404);
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_review', id: recordId, status: 'needs_changes', note: 'صورة الصك غير واضحة'})).status, 200);
    let mine = (await parentGet('a')).json;
    assert.deepEqual([mine.statuses[0].review, mine.statuses[0].reviewNote], ['needs_changes', 'صورة الصك غير واضحة']);
    assert.equal(mine.unread, 1, 'the tab says something needs his attention');
    assert.equal((await call(sessions.parent.a, '/api/parent/family?count=1')).json.unread, 1);
    const row = await one('SELECT reviewed_by_name, reviewed_at, seen_at FROM khotwa_family_status WHERE id=?', recordId);
    assert.ok(row.reviewed_by_name && row.reviewed_at && row.seen_at, 'who decided, when, and that it was read');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_review', id: recordId, status: 'verified'})).status, 200);
    mine = (await parentGet('a')).json;
    assert.deepEqual([mine.statuses[0].review, mine.statuses[0].reviewNote, mine.unread], ['verified', '', 0]);
    assert.deepEqual((await staffGet(sessions.deputy.a, '?count=1')).json, {custody: 0, ideas: 0});
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_review', id: recordId, status: 'verified'}, {headers: {Origin: 'https://evil.example'}})).status, 403);
  });

  await check('marking records read is for this school only, and the first reader stays the reader', async () => {
    await DB.prepare("UPDATE khotwa_family_status SET seen_at='' WHERE id=?").bind(recordId).run();
    assert.equal((await staffPost(sessions.deputy.b, {op: 'custody_seen', ids: [recordId]})).status, 200);
    assert.equal((await one('SELECT seen_at FROM khotwa_family_status WHERE id=?', recordId)).seen_at, '', 'school b’s agent cannot mark it');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_seen', ids: [recordId]})).status, 200);
    const first = (await one('SELECT seen_at FROM khotwa_family_status WHERE id=?', recordId)).seen_at;
    assert.ok(first);
    await staffPost(sessions.deputy.a, {op: 'custody_seen', ids: [recordId]});
    assert.equal((await one('SELECT seen_at FROM khotwa_family_status WHERE id=?', recordId)).seen_at, first);
    assert.equal((await staffPost(sessions.deputy.a, {op: 'custody_seen', ids: []})).status, 400);
  });

  // -- files on a note and on a complaint -------------------------------------------------------------------------------------------------

  let noteId;
  await check('a medical report on a note: the note is new for Student Affairs again, and the report goes when the note does', async () => {
    assert.equal((await noteAdd('a')).status, 200);
    noteId = (await one('SELECT id FROM khotwa_parent_notes WHERE school_id=? AND student_id=?', A.id, childA.id)).id;
    await DB.prepare("UPDATE khotwa_parent_notes SET seen_at='x', seen_by_name='الوكيل' WHERE id=?").bind(noteId).run();
    assert.equal((await upload('a', 'note', noteId, PDF, 'تقرير-طبي.pdf')).status, 200);
    assert.deepEqual(Object.values(await one('SELECT seen_at, seen_by_name FROM khotwa_parent_notes WHERE id=?', noteId)), ['', ''], 'a note with a new file is unread again');
    assert.equal((await fileOf('note', noteId)).length, 1);
    const notes = await call(sessions.deputy.a, '/api/child-info?scope=all');
    assert.equal(notes.json.notes.length, 1, 'the existing notes list is unchanged');
    const manager = await managerGet(sessions.manager.a, '?scope=notes');
    assert.equal(manager.status, 200, manager.text);
    assert.deepEqual(manager.json.notes.map((n) => [n.category, n.text, n.files.length]), [['health', 'يعاني من الربو الخفيف', 1]]);
    assert.ok(!manager.text.includes(phones.a), 'no phone');
    assert.equal((await managerGet(sessions.manager.b, '?scope=notes')).json.notes.length, 0);
    assert.equal((await upload('b', 'note', noteId, PDF)).status, 404, 'another parent’s note');
    const before = objects.size;
    assert.equal((await call(sessions.parent.a, '/api/parent/child-info', {method: 'POST', body: {op: 'note_remove', id: noteId}})).status, 200);
    assert.equal((await fileOf('note', noteId)).length, 0);
    assert.equal(objects.size, before - 1, 'the report is gone from storage');
  });

  let complaintId;
  await check('a complaint can be about school transport, a photo can be attached to it, and a closed complaint takes nothing more', async () => {
    const made = await call(sessions.parent.a, '/api/parent/complaints', {method: 'POST', body: {op: 'create', ...ofA(), kind: 'transport', details: 'السائق يتأخر عن موعد الصعود كل يوم تقريبًا'}});
    assert.equal(made.status, 200, made.text);
    complaintId = made.json.id;
    assert.equal((await one('SELECT kind FROM khotwa_complaints WHERE id=?', complaintId)).kind, 'transport');
    await DB.prepare('UPDATE khotwa_complaints SET staff_unread=0 WHERE id=?').bind(complaintId).run();
    assert.equal((await upload('a', 'complaint', complaintId, JPG, 'photo.jpg')).status, 200);
    assert.equal((await one('SELECT staff_unread FROM khotwa_complaints WHERE id=?', complaintId)).staff_unread, 1, 'the complaint is unread for Student Affairs again');
    const student = await staffGet(sessions.deputy.a, `?student=${childA.id}`);
    assert.deepEqual(student.json.files.filter((file) => file.kind === 'complaint').map((file) => [file.subjectId, file.mime]), [[complaintId, 'image/jpeg']]);
    assert.equal((await upload('b', 'complaint', complaintId, JPG)).status, 404);
    assert.equal((await call(sessions.parent.a, '/api/parent/complaints', {method: 'POST', body: {op: 'close', id: complaintId}})).status, 200);
    const closed = await upload('a', 'complaint', complaintId, JPG, 'late.jpg');
    assert.equal(closed.status, 409, closed.text);
    assert.equal(closed.json.problem, 'finished');
    assert.equal((await fileOf('complaint', complaintId)).length, 1);
  });

  // -- the ideas box ----------------------------------------------------------------------------------------------------------------------

  let ideaId;
  await check('a parent sends an idea about transport, and it reaches Student Affairs as new', async () => {
    const sent = await idea('a');
    assert.equal(sent.status, 200, sent.text);
    ideaId = sent.json.id;
    const row = await one('SELECT * FROM khotwa_ideas WHERE id=?', ideaId);
    assert.deepEqual([row.school_id, row.student_id, row.student_name, row.parent_phone, row.area, row.title, row.status, row.staff_unread, row.parent_unread], [A.id, childA.id, childA.name, phones.a, 'transport', 'حافلة إضافية', 'new', 1, 0]);
    assert.deepEqual((await staffGet(sessions.deputy.a, '?count=1')).json, {custody: 0, ideas: 1});
    assert.deepEqual((await managerGet(sessions.manager.a)).json, {custody: 0, ideas: 1});
    const list = await staffGet(sessions.deputy.a, '?scope=ideas');
    assert.deepEqual(list.json.counts, {total: 1, unread: 1, open: 1});
    assert.deepEqual(list.json.ideas.map((i) => [i.studentName, i.area, i.title, i.status, i.unread]), [[childA.name, 'transport', 'حافلة إضافية', 'new', true]]);
    assert.ok(!list.text.includes(phones.a), 'no phone');
    assert.equal((await staffGet(sessions.deputy.b, '?scope=ideas')).json.ideas.length, 0);
    assert.equal((await staffGet(sessions.deputy.a, `?student=${childA.id}`)).json.ideas.length, 1);
  });

  await check('a bad idea, an idea for a child who is not his, too many in a day, and too many the school has not looked at: all refused', async () => {
    for (const [extra, problem] of [[{area: 'sport'}, 'area'], [{title: 'ع'}, 'title_short'], [{details: 'قصير'}, 'idea_short']]) {
      assert.equal((await idea('a', extra)).json.problem, problem);
    }
    assert.equal((await idea('b')).json.problem, 'child');
    assert.equal((await idea('a', {schoolId: B.id})).json.problem, 'child');
    for (let n = 0; n < 4; n++) assert.equal((await idea('a', {title: `فكرة رقم ${n}`})).status, 200);
    const sixth = await idea('a');
    assert.equal(sixth.status, 429, sixth.text);
    assert.equal(sixth.json.problem, 'limit');
    // Ten waiting from earlier days: the child is full until the school looks at some.
    await DB.prepare('DELETE FROM khotwa_ideas WHERE id<>?').bind(ideaId).run();
    for (let n = 0; n < 9; n++) await DB.prepare("INSERT INTO khotwa_ideas(id,school_id,student_id,student_name,parent_phone,area,title,details,created_at,updated_at) VALUES(?,?,?,?,?,'school','قديمة','تفاصيل فكرة قديمة','2026-12-01T08:00:00Z','2026-12-01T08:00:00Z')").bind(`old-${n}`, A.id, childA.id, childA.name, phones.a).run();
    const full = await idea('a', {title: 'فكرة زائدة'});
    assert.equal(full.status, 409, full.text);
    assert.equal(full.json.problem, 'idea_new_full');
    await DB.prepare("DELETE FROM khotwa_ideas WHERE id LIKE 'old-%'").run();
  });

  await check('the school answers an idea; the parent sees the reply and the status, opens it, and cannot take it back once it was looked at', async () => {
    assert.equal((await staffPost(sessions.deputy.a, {op: 'idea_reply', id: ideaId, reply: 'ا'})).json.problem, 'reply_short');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'idea_reply', id: ideaId, reply: 'شكرًا', status: 'new'})).json.problem, 'idea_status');
    assert.equal((await staffPost(sessions.deputy.b, {op: 'idea_reply', id: ideaId, reply: 'رد من مدرسة أخرى'})).status, 404, 'another school’s agent cannot answer it');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'idea_reply', id: ideaId, reply: 'شكرًا لك، سندرس الاقتراح مع شركة النقل'})).status, 200);
    const row = await one('SELECT * FROM khotwa_ideas WHERE id=?', ideaId);
    assert.deepEqual([row.status, row.reply, row.staff_unread, row.parent_unread], ['review', 'شكرًا لك، سندرس الاقتراح مع شركة النقل', 0, 1]);
    assert.ok(row.replied_by_name && row.replied_at);
    let mine = (await parentGet('a')).json;
    assert.deepEqual([mine.ideas[0].status, mine.ideas[0].reply, mine.ideas[0].unread, mine.unread], ['review', 'شكرًا لك، سندرس الاقتراح مع شركة النقل', true, 1]);
    assert.equal((await parentPost('b', {op: 'idea_read', id: ideaId})).status, 404);
    assert.equal((await parentPost('a', {op: 'idea_read', id: ideaId})).status, 200);
    mine = (await parentGet('a')).json;
    assert.deepEqual([mine.ideas[0].unread, mine.unread], [false, 0]);
    const kept = await parentPost('a', {op: 'idea_remove', id: ideaId});
    assert.equal(kept.status, 409, kept.text);
    assert.equal(kept.json.problem, 'idea_answered');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'idea_reply', id: ideaId, reply: 'تم اعتماد الفكرة', status: 'adopted'})).status, 200);
    assert.equal((await one('SELECT status FROM khotwa_ideas WHERE id=?', ideaId)).status, 'adopted');
    assert.deepEqual((await managerGet(sessions.manager.a, '?scope=ideas')).json.counts, {total: 1, unread: 0, open: 0});
  });

  await check('a parent takes back an idea the school has not looked at, and only his own', async () => {
    const sent = await idea('a', {title: 'فكرة للسحب'});
    assert.equal((await parentPost('b', {op: 'idea_remove', id: sent.json.id})).status, 404);
    assert.equal((await parentPost('a', {op: 'idea_remove', id: sent.json.id})).status, 200);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_ideas WHERE id=?', sent.json.id)).n, 0);
    assert.equal((await parentPost('a', {op: 'idea_remove', id: sent.json.id})).status, 404, 'gone is gone');
    assert.equal((await staffPost(sessions.deputy.a, {op: 'idea_seen', ids: [ideaId]})).status, 200);
  });

  // -- a number that changed hands, what goes with a student and with a school -----------------------------------------------------------------

  await check('when the number on a child’s record changes hands, the old parent’s rows leave his lists and he cannot touch them', async () => {
    const before = (await parentGet('a')).json;
    assert.equal(before.statuses.length, 1);
    await DB.prepare(`UPDATE tenant_${A.id}_students SET phone=? WHERE id=?`).bind('0599999999', childA.id).run();
    const after = (await parentGet('a')).json;
    assert.deepEqual([after.statuses.length, after.ideas.length, after.files.length], [0, 0, 0], 'the old parent sees nothing of the child any more');
    assert.equal((await staffGet(sessions.deputy.a)).json.records.length, 1, 'the school still has the record');
    assert.equal((await upload('a', 'custody', recordId, PDF)).status, 404, 'the old parent cannot attach to it');
    assert.equal((await removeFile('a', deedId)).status, 404);
    await DB.prepare(`UPDATE tenant_${A.id}_students SET phone=? WHERE id=?`).bind(phones.a.replace(/^05/, '05'), childA.id).run();
    assert.equal((await parentGet('a')).json.statuses.length, 1, 'and it is his again when the number is back');
  });

  await check('the new parent’s record replaces the old parent’s, and the old parent’s files go with it (from storage too)', async () => {
    await DB.prepare("UPDATE khotwa_family_status SET parent_phone='0500000042', review_status='verified' WHERE id=?").bind(recordId).run();
    await DB.prepare("UPDATE khotwa_family_files SET parent_phone='0500000042' WHERE subject_kind='custody' AND subject_id=?").bind(recordId).run();
    const oldKeys = (await fileOf('custody', recordId)).map((file) => file.file_key);
    assert.ok(oldKeys.length > 0 && oldKeys.every((key) => objects.has(key)));
    assert.equal((await parentGet('a')).json.statuses.length, 0, 'the record is not his yet');
    const taken = await save('a', {pickupRule: 'الأم والجدة'});
    assert.equal(taken.status, 200, taken.text);
    const row = await one('SELECT parent_phone, pickup_rule, review_status FROM khotwa_family_status WHERE id=?', recordId);
    assert.deepEqual([row.parent_phone, row.pickup_rule, row.review_status], [phones.a, 'الأم والجدة', 'submitted']);
    assert.equal((await fileOf('custody', recordId)).length, 0, 'the old parent’s files are gone');
    assert.ok(oldKeys.every((key) => !objects.has(key)), 'and gone from storage');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE school_id=? AND student_id=?', A.id, childA.id)).n, 1);
  });

  await check('deleting a student takes his custody record, files and ideas with him (files from storage too), and no one else’s', async () => {
    const id = 'family-portal-student';
    await DB.prepare(`INSERT INTO tenant_${A.id}_students(id,name,grade,classroom,guardian,phone,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`).bind(id, 'طالب للحذف', 'الرابع', 'أ', '', '0500000001', '', '2026-12-01', '2026-12-01').run();
    const now = new Date().toISOString();
    await DB.prepare("INSERT INTO khotwa_family_status(id,school_id,student_id,student_name,parent_phone,parents_status,custody,created_at,updated_at) VALUES('fp-1',?,?,'طالب للحذف','0500000001','together','both',?,?)").bind(A.id, id, now, now).run();
    await DB.prepare("INSERT INTO khotwa_ideas(id,school_id,student_id,student_name,parent_phone,area,title,details,created_at,updated_at) VALUES('fp-2',?,?,'طالب للحذف','0500000001','school','عنوان','تفاصيل الفكرة هنا',?,?)").bind(A.id, id, now, now).run();
    objects.set(`family-files/${A.id}/custody/fp-1/k`, PDF);
    await DB.prepare("INSERT INTO khotwa_family_files(id,school_id,student_id,parent_phone,subject_kind,subject_id,file_key,file_name,file_mime,file_size,created_at) VALUES('fp-3',?,?,'0500000001','custody','fp-1',?,'a.pdf','application/pdf',13,?)").bind(A.id, id, `family-files/${A.id}/custody/fp-1/k`, now).run();
    const others = [(await one('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_ideas WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_family_files WHERE student_id<>?', id)).n];
    const otherObjects = objects.size - 1;
    const removed = await call(sessions.admin.default, '/api/admin/students', {method: 'POST', body: {op: 'delete', schoolId: A.id, selection: {ids: [id]}, mode: 'empty-only', expect: 1, confirmCode: 'CODE-a'}});
    assert.equal(removed.status, 200, removed.text);
    for (const table of ['khotwa_family_status', 'khotwa_ideas', 'khotwa_family_files']) assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE student_id=?`, id)).n, 0, table);
    assert.deepEqual([(await one('SELECT COUNT(*) AS n FROM khotwa_family_status WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_ideas WHERE student_id<>?', id)).n, (await one('SELECT COUNT(*) AS n FROM khotwa_family_files WHERE student_id<>?', id)).n], others);
    assert.equal(objects.has(`family-files/${A.id}/custody/fp-1/k`), false, 'his file is gone from storage');
    assert.equal(objects.size, otherObjects, 'the other files stay');
  });

  await check('deleting a school deletes its custody records, ideas and files (storage too), and leaves the other school’s alone', async () => {
    assert.equal((await parentPost('ab', {op: 'status_save', schoolId: B.id, studentId: childAB_B.id, parentsStatus: 'widowed', custody: 'father'})).status, 200);
    assert.equal((await parentPost('ab', {op: 'idea_add', schoolId: B.id, studentId: childAB_B.id, area: 'cafeteria', title: 'قائمة صحية', details: 'نقترح إضافة وجبات صحية للمقصف'})).status, 200);
    const recordB = (await one('SELECT id FROM khotwa_family_status WHERE school_id=?', B.id)).id;
    assert.equal((await upload('ab', 'custody', recordB, PDF, 'b.pdf')).status, 200);
    const fileB = (await one('SELECT file_key FROM khotwa_family_files WHERE school_id=?', B.id)).file_key;
    assert.ok(objects.has(fileB));
    const mineA = ['khotwa_family_status', 'khotwa_ideas', 'khotwa_family_files'].map((table) => table);
    const countsA = [];
    for (const table of mineA) countsA.push((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id=?`, A.id)).n);
    assert.ok(countsA[0] > 0 && countsA[1] > 0 && countsA[2] > 0);
    await DB.prepare(`UPDATE "tenant_${B.id}_school_evidence" SET file_key=''`).run();
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind('CODE-B', B.id).run();
    const response = await quiet(() => serve(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: 'CODE-B'}}}));
    assert.equal(response.status, 200, await response.clone().text());
    for (const table of mineA) assert.equal((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id=?`, B.id)).n, 0, table);
    assert.equal(objects.has(fileB), false, 'the school’s file is gone from storage');
    const after = [];
    for (const table of mineA) after.push((await one(`SELECT COUNT(*) AS n FROM ${table} WHERE school_id=?`, A.id)).n);
    assert.deepEqual(after, countsA);
    void childAB_A;
  });
} finally {
  await harness.close();
}

console.log(`Family portal test passed: ${checks} checks (the custody record and its review, the 2 MB PDF/JPG files on a note, the record and a complaint, the ideas box and its replies, the transport complaint kind, Student Affairs' and the school manager's read-only views, privacy between schools and parents, a number that changed hands, deletion with a student and a school).`);
