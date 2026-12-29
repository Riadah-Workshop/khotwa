// «مستنداتي الرقمية»: the papers a driver keeps himself (drizzle/0066_bus_papers_rescan.sql, lib/bus-documents.ts, app/api/bus/my-documents, app/api/bus/documents, docs/SCHOOL-BUS.md «The driver's digital papers»),
// through the real gateway, the real routes and a real database.
//   1. Who: only a driver; an escort, the office, Student Affairs, a parent and another school are refused
//   2. What he sees: his own papers and those of the buses he crews now, nothing of another bus or another driver
//   3. One scan, then fixed: a paper that is there cannot be replaced by him; two scans at the same moment keep one
//   4. After the paper ended he scans again (with a later day); the office's request opens a paper that has not ended, and a new scan closes it again
//   5. Taken off a bus and moved to another: the old bus leaves his page, the new one shows its own papers, the missing ones he scans
//   6. The office is never locked out; files: type from the first bytes, 2 MB, nothing is left in the bucket by a refused scan
import assert from 'node:assert/strict';
import {setClock} from './support/fixed-clock.mjs';
import {runner} from './support/checks.mjs';
import {busStaffId, createHarness} from './support/school-harness.mjs';
import {papersOf, scanState} from '../lib/bus-documents.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; const warn = console.warn; console.error = () => {}; console.warn = () => {}; try { return await fn(); } finally { console.error = log; console.warn = warn; } };

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, env, schoolByKey} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
    const response = await serve(cookie, pathname, {method, body});
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, bytes, headers: response.headers};
  };
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
  const office = (cookie, body) => quiet(() => call(cookie, '/api/bus/documents', {method: 'POST', body}));

  // Thursday 24 December 2026, 07:30 in Riyadh.
  setClock('2026-12-24T04:30:00Z');
  await harness.renewSessions();
  const TODAY = '2026-12-24';
  const op = sessions.bus.operator.a;
  const driver = sessions.bus.driver.a;
  const driverId = busStaffId(A, 'driver');

  const files = new Map();
  env.BUCKET = {
    put: async (key, value) => { files.set(key, new Uint8Array(value)); },
    get: async (key) => (files.has(key) ? {body: new Response(files.get(key)).body} : null),
    delete: async (key) => { files.delete(key); },
  };
  const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const form = (fields, bytes, name) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    if (bytes) data.set('file', new File([bytes], name ?? 'paper.pdf'));
    return data;
  };
  const scan = (cookie, fields, bytes = PDF, name) => quiet(() => call(cookie, '/api/bus/my-documents', {method: 'POST', body: form(fields, bytes, name)}));
  const mine = (cookie = driver) => quiet(() => call(cookie, '/api/bus/my-documents'));
  const officeUpload = (cookie, fields, bytes = PDF) => quiet(() => call(cookie, '/api/bus/documents', {method: 'POST', body: form(fields, bytes)}));
  const paper = (json, subjectKind, subjectId, kind) => json.subjects.find((entry) => entry.subjectKind === subjectKind && entry.subjectId === subjectId).docs.find((doc) => doc.kind === kind);

  // Two buses and a crew: the seeded driver crews the first.
  const ids = {};
  await check('the office makes two buses and puts the driver on the first', async () => {
    const first = await bus(op, {op: 'save-bus', name: 'الكوستر الأول', make: 'toyota', type: 'coaster', capacity: 26, plate: 'أ ب ج 1234'});
    assert.equal(first.status, 200, first.text);
    ids.one = first.json.id;
    const second = await bus(op, {op: 'save-bus', name: 'الهايس', make: 'hyundai', type: 'hiace', capacity: 14, plate: 'هـ و ز 5678'});
    assert.equal(second.status, 200, second.text);
    ids.two = second.json.id;
    const crewed = await bus(op, {op: 'set-crew', busId: ids.one, accountIds: [driverId]});
    assert.equal(crewed.status, 200, crewed.text);
    const other = await bus(sessions.bus.operator.b, {op: 'save-bus', name: 'حافلة المدرسة الأخرى', make: 'toyota', type: 'coaster', capacity: 26, plate: 'ك ل م 1111'});
    ids.otherSchool = other.json.id;
  });

  // ---- 1. Who ---------------------------------------------------------------------------------------------------------------------------------

  await check('only a driver reaches the page: an escort, the office, Student Affairs, the school manager, a parent and the system administrator are refused; nobody signed in is not let in', async () => {
    for (const [who, cookie] of [['escort', sessions.bus.escort.a], ['operations manager', op], ['administrator inside the school', sessions.admin.a], ['deputy', sessions.deputy.a], ['manager', sessions.manager.a], ['parent', sessions.parent.a]]) {
      const read = await mine(cookie);
      assert.ok([401, 403].includes(read.status), `${who} reads: ${read.status}`);
      const write = await scan(cookie, {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2028-01-01'});
      assert.ok([401, 403].includes(write.status), `${who} scans: ${write.status}`);
    }
    assert.equal((await mine('')).status === 200, false, 'nobody signed in');
    assert.equal((await mine(driver)).status, 200);
    assert.equal(files.size, 0, 'a refused person left nothing in the bucket');
  });

  await check('a scan comes from the same site only', async () => {
    const response = await serve(driver, '/api/bus/my-documents', {method: 'POST', body: form({subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2028-01-01'}, PDF), headers: {Origin: 'https://evil.example'}});
    assert.ok([400, 403].includes(response.status), String(response.status));
    assert.equal(files.size, 0);
  });

  // ---- 2. What he sees ----------------------------------------------------------------------------------------------------------------------

  await check('he sees his own two papers and the two of the bus he crews, all missing, and can scan each; nothing of the other bus, another driver or another school', async () => {
    const answer = await mine();
    assert.equal(answer.json.today, TODAY);
    assert.deepEqual(answer.json.subjects.map((entry) => [entry.subjectKind, entry.mine]), [['bus', false], ['driver', true]]);
    assert.equal(answer.json.subjects[0].subjectId, ids.one);
    assert.deepEqual(answer.json.subjects[0].docs.map((doc) => doc.kind), ['bus_license', 'inspection']);
    assert.deepEqual(answer.json.subjects[1].docs.map((doc) => doc.kind), ['driver_license', 'iqama']);
    for (const entry of answer.json.subjects) for (const doc of entry.docs) assert.deepEqual([doc.status, doc.scan, doc.canScan], ['missing', 'missing', true], doc.kind);
    assert.equal(answer.json.todo, 4);
    assert.ok(!answer.text.includes(ids.two) && !answer.text.includes(ids.otherSchool), 'no other bus');
    assert.equal(answer.json.subjects[0].docs[0].label.ar, 'استمارة السيارة (رخصة السير)', 'the vehicle registration is worded as the driver knows it');
  });

  // ---- 3. One scan, then fixed -------------------------------------------------------------------------------------------------------------

  await check('he scans each paper once; it is saved with his name and the day, and shows as valid', async () => {
    const mineFields = (docKind, expiresOn) => ({subjectKind: 'driver', subjectId: driverId, docKind, expiresOn});
    const busFields = (docKind, expiresOn) => ({subjectKind: 'bus', subjectId: ids.one, docKind, expiresOn});
    for (const [fields, bytes, name] of [[mineFields('iqama', '2028-03-01'), PDF, 'iqama.pdf'], [mineFields('driver_license', '2029-05-20'), JPG, 'licence.jpg'], [busFields('bus_license', '2027-09-01'), PDF, 'form.pdf'], [busFields('inspection', '2027-02-10'), JPG, 'inspection.jpg']]) {
      const saved = await scan(driver, fields, bytes, name);
      assert.equal(saved.status, 200, saved.text);
    }
    assert.equal(files.size, 4);
    const after = await mine();
    assert.equal(after.json.todo, 0);
    for (const entry of after.json.subjects) for (const doc of entry.docs) assert.deepEqual([doc.status, doc.scan, doc.canScan], ['valid', 'locked', false], doc.kind);
    const iqama = paper(after.json, 'driver', driverId, 'iqama');
    assert.equal(iqama.expiresOn, '2028-03-01');
    assert.equal(iqama.uploadedByName, (await one('SELECT full_name FROM khotwa_accounts WHERE id = ?', driverId)).full_name);
    const row = await one('SELECT uploaded_by, file_mime, rescan_requested_at FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'iqama');
    assert.deepEqual({...row}, {uploaded_by: driverId, file_mime: 'application/pdf', rescan_requested_at: ''});
  });

  await check('a paper that is there is fixed: he cannot replace it, not even with a later day; the file and the day stay as they were', async () => {
    const before = await one('SELECT file_key, expires_on, uploaded_at FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'iqama');
    const again = await scan(driver, {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2030-01-01'}, JPG, 'other.jpg');
    assert.equal(again.status, 409, again.text);
    assert.equal(again.json.problem, 'doc_locked');
    assert.deepEqual({...(await one('SELECT file_key, expires_on, uploaded_at FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'iqama'))}, {...before});
    assert.equal(files.size, 4, 'the refused scan left no file behind');
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE school_id = ?', A.id)).n, 4);
  });

  await check('a paper that ends today is still valid, so it is still fixed; one that ends within 30 days is "ends soon" and still fixed', async () => {
    await DB.prepare("UPDATE khotwa_bus_documents SET expires_on = ? WHERE subject_id = ? AND doc_kind = 'iqama'").bind(TODAY, driverId).run();
    await DB.prepare("UPDATE khotwa_bus_documents SET expires_on = '2027-01-05' WHERE subject_id = ? AND doc_kind = 'inspection'").bind(ids.one).run();
    const answer = await mine();
    assert.deepEqual([paper(answer.json, 'driver', driverId, 'iqama').status, paper(answer.json, 'driver', driverId, 'iqama').canScan], ['soon', false]);
    assert.deepEqual([paper(answer.json, 'bus', ids.one, 'inspection').status, paper(answer.json, 'bus', ids.one, 'inspection').canScan], ['soon', false]);
    assert.equal((await scan(driver, {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2030-01-01'})).json.problem, 'doc_locked');
  });

  await check('two scans at the same moment of a missing paper keep one; two of a paper that has ended keep one', async () => {
    files.delete((await one("SELECT file_key FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'driver_license'", driverId)).file_key);
    await DB.prepare("DELETE FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'driver_license'").bind(driverId).run();
    const fields = {subjectKind: 'driver', subjectId: driverId, docKind: 'driver_license', expiresOn: '2029-01-01'};
    const both = await Promise.all([scan(driver, fields, PDF, 'a.pdf'), scan(driver, fields, JPG, 'b.jpg')]);
    assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'driver_license')).n, 1);
    assert.equal(files.size, 4, 'the file of the scan that lost was taken back out');
    await DB.prepare("UPDATE khotwa_bus_documents SET expires_on = '2026-12-01' WHERE subject_id = ? AND doc_kind = 'driver_license'").bind(driverId).run();
    const second = await Promise.all([scan(driver, {...fields, expiresOn: '2031-01-01'}, PDF, 'c.pdf'), scan(driver, {...fields, expiresOn: '2032-01-01'}, JPG, 'd.jpg')]);
    assert.deepEqual(second.map((answer) => answer.status).sort(), [200, 409]);
    assert.equal(files.size, 4);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'driver_license')).n, 1);
  });

  // ---- 4. After it ended, and when the office asks ----------------------------------------------------------------------------------------

  await check('after the paper ended he scans the new one and the day is updated; the new day must be later than the old one', async () => {
    await DB.prepare("UPDATE khotwa_bus_documents SET expires_on = '2026-12-23' WHERE subject_id = ? AND doc_kind = 'iqama'").bind(driverId).run();
    const answer = await mine();
    const ended = paper(answer.json, 'driver', driverId, 'iqama');
    assert.deepEqual([ended.status, ended.scan, ended.canScan], ['expired', 'expired', true]);
    assert.equal(answer.json.todo, 1);
    const fields = {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama'};
    for (const expiresOn of ['2026-12-23', '2026-01-01']) assert.equal((await scan(driver, {...fields, expiresOn})).json.problem, 'expiry_old', `the same or an earlier day: ${expiresOn}`);
    const oldKey = (await one('SELECT file_key FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'iqama')).file_key;
    const renewed = await scan(driver, {...fields, expiresOn: '2031-12-23'}, JPG, 'new.jpg');
    assert.equal(renewed.status, 200, renewed.text);
    const row = await one('SELECT expires_on, file_mime, file_key FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'iqama');
    assert.deepEqual([row.expires_on, row.file_mime], ['2031-12-23', 'image/jpeg']);
    assert.ok(!files.has(oldKey), 'the old file is gone from the bucket');
    assert.ok(files.has(row.file_key));
    assert.equal((await mine()).json.todo, 0);
    assert.equal((await scan(driver, {...fields, expiresOn: '2032-12-23'})).json.problem, 'doc_locked', 'fixed again');
  });

  await check('the office asks for a new scan of a paper that has not ended: only then he can replace it, with any day; the new scan closes it again', async () => {
    const id = (await one('SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', ids.one, 'bus_license')).id;
    // Who may ask: the office only.
    for (const cookie of [driver, sessions.bus.escort.a, sessions.deputy.a, sessions.parent.a]) assert.ok([400, 401, 403].includes((await office(cookie, {op: 'request-rescan', id})).status));
    assert.equal((await office(sessions.bus.operator.b, {op: 'request-rescan', id})).status, 404, 'another school');
    assert.equal((await one('SELECT rescan_requested_at FROM khotwa_bus_documents WHERE id = ?', id)).rescan_requested_at, '', 'nobody that was refused changed it');
    assert.equal((await office(op, {op: 'request-rescan', id: 'nobody'})).status, 404);
    assert.equal((await office(op, {op: 'request-rescan', id})).status, 200);
    const asked = await one('SELECT rescan_requested_at, rescan_requested_by_name FROM khotwa_bus_documents WHERE id = ?', id);
    assert.ok(asked.rescan_requested_at.startsWith('2026-12-24'), asked.rescan_requested_at);
    assert.ok(asked.rescan_requested_by_name.length > 0);
    const seen = paper((await mine()).json, 'bus', ids.one, 'bus_license');
    assert.deepEqual([seen.status, seen.scan, seen.canScan, seen.rescanRequestedByName.length > 0], ['valid', 'requested', true, true]);
    assert.equal((await mine()).json.todo, 1);
    assert.equal(paper((await quiet(() => call(op, '/api/bus/documents'))).json, 'bus', ids.one, 'bus_license').rescanRequestedAt, asked.rescan_requested_at, 'the office sees that it asked');
    // The office takes it back: fixed again.
    assert.equal((await office(op, {op: 'cancel-rescan', id})).status, 200);
    assert.equal((await scan(driver, {subjectKind: 'bus', subjectId: ids.one, docKind: 'bus_license', expiresOn: '2027-09-01'})).json.problem, 'doc_locked');
    // Asked again: he replaces it with the same day (a blurred photo), and the request is cleared.
    assert.equal((await office(op, {op: 'request-rescan', id})).status, 200);
    const oldKey = (await one('SELECT file_key FROM khotwa_bus_documents WHERE id = ?', id)).file_key;
    const sent = await scan(driver, {subjectKind: 'bus', subjectId: ids.one, docKind: 'bus_license', expiresOn: '2027-09-01'}, JPG, 'clear.jpg');
    assert.equal(sent.status, 200, sent.text);
    const row = await one('SELECT rescan_requested_at, rescan_requested_by_name, file_key, uploaded_by FROM khotwa_bus_documents WHERE id = ?', id);
    assert.deepEqual([row.rescan_requested_at, row.rescan_requested_by_name, row.uploaded_by], ['', '', driverId]);
    assert.ok(!files.has(oldKey) && files.has(row.file_key));
    assert.equal((await scan(driver, {subjectKind: 'bus', subjectId: ids.one, docKind: 'bus_license', expiresOn: '2028-09-01'})).json.problem, 'doc_locked', 'a new scan closes it again');
    // A paper that was never uploaded cannot be asked for.
    assert.equal((await office(op, {op: 'request-rescan', id: (await one("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'iqama'", driverId)).id})).status, 200);
    await office(op, {op: 'cancel-rescan', id: (await one("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'iqama'", driverId)).id});
  });

  await check('scanState words the four cases', () => {
    assert.equal(scanState({status: 'missing', rescanRequestedAt: ''}), 'missing');
    assert.equal(scanState({status: 'expired', rescanRequestedAt: ''}), 'expired');
    assert.equal(scanState({status: 'valid', rescanRequestedAt: '2026-12-24T00:00:00Z'}), 'requested');
    assert.equal(scanState({status: 'expired', rescanRequestedAt: '2026-12-24T00:00:00Z'}), 'requested');
    assert.equal(scanState({status: 'soon', rescanRequestedAt: ''}), 'locked');
    assert.equal(scanState({status: 'valid', rescanRequestedAt: ''}), 'locked');
  });

  // ---- 5. Taken off a bus and moved to another -----------------------------------------------------------------------------------------------

  await check('taken off the bus he no longer sees or scans its papers; moved to another bus he scans the missing ones, and the ones that are there are not his to change', async () => {
    const oldPapers = await rows("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'inspection'", ids.one);
    assert.equal((await bus(op, {op: 'set-crew', busId: ids.one, accountIds: []})).status, 200);
    assert.equal((await bus(op, {op: 'set-crew', busId: ids.two, accountIds: [driverId]})).status, 200);
    const answer = await mine();
    assert.deepEqual(answer.json.subjects.map((entry) => entry.subjectId), [ids.two, driverId]);
    assert.ok(!answer.text.includes(ids.one), 'the first bus is gone from his page');
    assert.equal(answer.json.todo, 2, 'the new bus has both papers missing; his own are saved');
    const old = await scan(driver, {subjectKind: 'bus', subjectId: ids.one, docKind: 'inspection', expiresOn: '2028-01-01'});
    assert.equal(old.status, 403, 'not the bus he crews now');
    assert.equal(old.json.problem, 'not_crew');
    assert.equal((await quiet(() => call(driver, `/api/bus/my-documents?file=${oldPapers[0].id}`))).status, 404, 'nor its files');
    assert.equal((await scan(driver, {subjectKind: 'bus', subjectId: ids.two, docKind: 'inspection', expiresOn: '2027-04-01'})).status, 200);
    assert.equal((await scan(driver, {subjectKind: 'bus', subjectId: ids.two, docKind: 'bus_license', expiresOn: '2028-04-01'})).status, 200);
    assert.equal((await mine()).json.todo, 0);
    // A bus whose papers the office or another driver already kept: they show, and they are fixed for him.
    assert.equal((await bus(op, {op: 'set-crew', busId: ids.one, accountIds: [driverId]})).status, 200);
    const back = await mine();
    assert.deepEqual([paper(back.json, 'bus', ids.one, 'inspection').canScan, paper(back.json, 'bus', ids.one, 'bus_license').canScan], [false, false]);
    assert.equal((await scan(driver, {subjectKind: 'bus', subjectId: ids.one, docKind: 'inspection', expiresOn: '2029-01-01'})).json.problem, 'doc_locked');
  });

  await check('he never scans a paper of another driver, of a bus of another school, or a kind a subject does not have', async () => {
    const other = (await rows("SELECT account_id FROM khotwa_bus_accounts WHERE school_id = ? AND kind <> 'driver'", A.id))[0].account_id;
    const before = files.size;
    for (const bad of [
      {subjectKind: 'driver', subjectId: other, docKind: 'iqama'}, {subjectKind: 'driver', subjectId: busStaffId(B, 'driver'), docKind: 'iqama'}, {subjectKind: 'bus', subjectId: ids.otherSchool, docKind: 'inspection'},
      {subjectKind: 'bus', subjectId: ids.two, docKind: 'iqama'}, {subjectKind: 'driver', subjectId: driverId, docKind: 'inspection'}, {subjectKind: 'car', subjectId: ids.one, docKind: 'inspection'}, {subjectKind: 'bus', subjectId: '', docKind: 'inspection'},
    ]) {
      const refused = await scan(driver, {expiresOn: '2028-01-01', ...bad});
      assert.ok([400, 403, 404].includes(refused.status), `${JSON.stringify(bad)}: ${refused.status} ${refused.text}`);
    }
    assert.equal(files.size, before);
    assert.equal((await one('SELECT COUNT(*) AS n FROM khotwa_bus_documents WHERE subject_id IN (?, ?, ?)', other, busStaffId(B, 'driver'), ids.otherSchool)).n, 0);
  });

  await check('he reads the file of his own papers and of his bus; not another bus, another driver or another school; the answer is private and never cached', async () => {
    const own = (await one("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'driver_license'", driverId)).id;
    const got = await quiet(() => call(driver, `/api/bus/my-documents?file=${own}&view=1`));
    assert.equal(got.status, 200);
    assert.match(got.headers.get('content-disposition') ?? '', /^attachment;/, 'a PDF is a download even with view=1');
    assert.match(got.headers.get('cache-control') ?? '', /no-store|private/);
    const photo = (await one("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'bus_license'", ids.one)).id;
    assert.match((await quiet(() => call(driver, `/api/bus/my-documents?file=${photo}&view=1`))).headers.get('content-disposition') ?? '', /^inline;/, 'a photo opens in place');
    const bus2 = (await one("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'inspection'", ids.two)).id;
    assert.equal((await quiet(() => call(driver, `/api/bus/my-documents?file=${bus2}`))).status, 200);
    // Another driver's paper in the same school.
    const stranger = crypto.randomUUID();
    await DB.prepare("INSERT INTO khotwa_bus_documents(id, school_id, subject_kind, subject_id, doc_kind, expires_on, file_key, file_name, file_mime, file_size, uploaded_at, uploaded_by, uploaded_by_name) VALUES(?, ?, 'driver', 'someone-else', 'iqama', '2028-01-01', 'k', 'x.pdf', 'application/pdf', 10, ?, 'x', 'x')").bind(stranger, A.id, new Date().toISOString()).run();
    assert.equal((await quiet(() => call(driver, `/api/bus/my-documents?file=${stranger}`))).status, 404);
    assert.equal((await quiet(() => call(driver, '/api/bus/my-documents?file=nope'))).status, 404);
    assert.equal((await quiet(() => call(sessions.bus.driver.b, `/api/bus/my-documents?file=${own}`))).status, 404, 'a driver of another school');
    assert.ok([401, 403].includes((await quiet(() => call(sessions.bus.escort.a, `/api/bus/my-documents?file=${own}`))).status));
    await DB.prepare('DELETE FROM khotwa_bus_documents WHERE id = ?').bind(stranger).run();
  });

  // ---- 6. The office, and the files ------------------------------------------------------------------------------------------------------

  await check('the office is never locked out: it replaces, changes the day of and deletes any paper, and its replacement clears the request', async () => {
    const id = (await one('SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = ?', driverId, 'iqama')).id;
    assert.equal((await office(op, {op: 'request-rescan', id})).status, 200);
    const replaced = await officeUpload(op, {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2033-01-01'}, JPG);
    assert.equal(replaced.status, 200, replaced.text);
    const row = await one('SELECT expires_on, rescan_requested_at, uploaded_by FROM khotwa_bus_documents WHERE id = ?', id);
    assert.deepEqual([row.expires_on, row.rescan_requested_at], ['2033-01-01', '']);
    assert.notEqual(row.uploaded_by, driverId, 'the office\'s name is on its own scan');
    assert.equal((await office(op, {op: 'set-expiry', id, expiresOn: '2034-02-02'})).status, 200);
    assert.equal((await office(op, {op: 'delete', id})).status, 200);
    const gone = paper((await mine()).json, 'driver', driverId, 'iqama');
    assert.deepEqual([gone.status, gone.canScan], ['missing', true], 'a deleted paper can be scanned again');
  });

  await check('the file is read from its own first bytes and is at most 2 MB; a refused scan leaves nothing in the bucket and no row', async () => {
    const before = files.size;
    const fields = {subjectKind: 'driver', subjectId: driverId, docKind: 'iqama', expiresOn: '2029-01-01'};
    assert.equal((await scan(driver, fields, PNG, 'paper.png')).json.problem, 'file_type');
    assert.equal((await scan(driver, fields, new TextEncoder().encode('MZ not a pdf, only named so'), 'virus.pdf')).json.problem, 'file_type');
    const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set(PDF);
    assert.equal((await scan(driver, fields, big)).status, 413);
    assert.equal((await scan(driver, fields, null)).json.problem, 'no_file');
    for (const day of ['', '2029-13-01', 'tomorrow', '1999-12-31', '2050-01-01', '2029-02-30']) assert.equal((await scan(driver, {...fields, expiresOn: day})).json.problem, 'bad_expiry', day);
    assert.equal((await quiet(() => call(driver, '/api/bus/my-documents', {method: 'POST', body: {op: 'delete', id: 'x'}}))).status, 400, 'only a scan, no JSON step');
    assert.equal(files.size, before);
    assert.equal(await one("SELECT id FROM khotwa_bus_documents WHERE subject_id = ? AND doc_kind = 'iqama'", driverId), undefined);
    assert.equal((await scan(driver, fields, PDF, 'ok.pdf')).status, 200);
  });

  await check('the office list sees the driver\'s scans as papers on record', async () => {
    const list = await papersOf(DB, A.id, TODAY);
    const ours = list.subjects.find((entry) => entry.subjectKind === 'driver' && entry.subjectId === driverId);
    assert.deepEqual(ours.docs.map((doc) => doc.status), ['valid', 'valid']);
    assert.deepEqual(ours.docs.map((doc) => doc.rescanRequestedAt), ['', '']);
  });

  console.log(`bus my documents: ${checks} checks passed`);
} finally {
  await harness.close();
}
