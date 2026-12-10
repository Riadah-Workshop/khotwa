// The school's own visitor portal, through the real gateway and routes on a real database.
//   - Student Affairs turns the portal on, prints the QR code, can replace the link or switch it off
//   - a visitor with no account opens the link, registers, and the request appears in that school's Visitors screen
//   - nothing about a school reaches the public, and one school never sees another's visits
//   - abuse: wrong or switched-off links, other sites, floods, robots, repeated requests
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import fs from 'node:fs';
import {createHarness, ORIGIN} from './support/school-harness.mjs';
import {
  LIMITS, PORTAL_TOKEN, TAKE_STUDENT_REASON, VISIT_REASONS, canMove, isDay, isPortalToken, isStatus, line, newPortalToken, paragraph, parseVisit, portalPath, saudiDay, saudiDayEnd, saudiDayStart, visitRef, visitView, visitorPhone,
} from '../lib/visits.ts';

let checks = 0;
const check = runner(() => { checks += 1; });

// ---- 1. The rules (no database) ------------------------------------------------------------------------------------------------
await check('reasons, statuses and the order a visit moves in', () => {
  assert.equal(VISIT_REASONS.length, 8);
  assert.ok(VISIT_REASONS.includes(TAKE_STUDENT_REASON));
  assert.ok(isStatus('waiting') && isStatus('cancelled') && !isStatus('gone') && !isStatus(undefined) && !isStatus('__proto__'));
  assert.ok(canMove('waiting', 'inside') && canMove('waiting', 'cancelled') && canMove('inside', 'met') && canMove('inside', 'left') && canMove('met', 'left'));
  for (const [from, to] of [['waiting', 'met'], ['waiting', 'left'], ['inside', 'waiting'], ['inside', 'cancelled'], ['met', 'inside'], ['left', 'inside'], ['left', 'waiting'], ['cancelled', 'inside'], ['waiting', 'waiting']]) assert.ok(!canMove(from, to), `${from} -> ${to}`);
});
await check('phone numbers', () => {
  assert.equal(visitorPhone('0501234567'), '0501234567');
  assert.equal(visitorPhone('٠٥٠١٢٣٤٥٦٧'), '0501234567', 'Arabic-Indic digits');
  assert.equal(visitorPhone('۰۵۰۱۲۳۴۵۶۷'), '0501234567', 'Persian digits');
  assert.equal(visitorPhone('+966 50 123 4567'), '0501234567');
  assert.equal(visitorPhone('00966501234567'), '0501234567');
  assert.equal(visitorPhone('501234567'), '0501234567');
  assert.equal(visitorPhone('(050) 123-4567'), '0501234567');
  assert.equal(visitorPhone('+20 100 123 4567'), '201001234567', 'another country keeps its digits');
  for (const bad of ['', '123', 'abc', '05012', '0501234567890123456', '0012345', null, 5, undefined]) assert.equal(visitorPhone(bad), '', String(bad));
});
await check('text is plain, bounded, and has no hidden characters', () => {
  assert.equal(line('  أحمد   علي \n  ', 50), 'أحمد علي');
  assert.equal(line('a\u0000b\u0007c‮d‏e​f', 50), 'abcdef', 'control, zero-width and direction-override characters go');
  assert.equal(line('x'.repeat(500), 80).length, 80);
  assert.equal(line(7, 10), '');
  assert.equal(line('<img src=x onerror=alert(1)>', 100), '<img src=x onerror=alert(1)>', 'markup stays text; the screens never render it as HTML');
  assert.equal(paragraph('أول\r\n\r\n\r\n\r\nثان  \n', 100), 'أول\n\nثان');
  assert.equal(paragraph('a\u0000b', 100), 'ab');
});
await check('what a visitor may submit', () => {
  const ok = {name: 'خالد الحربي', phone: '٠٥٠١٢٣٤٥٦٧', reason: 'مقابلة معلم', target: ' أ. سعد ', hasChild: false, childName: 'ignored', childClass: 'ignored', details: 'موعد الأسبوع القادم'};
  const parsed = parseVisit(ok, {publicForm: true});
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, {name: 'خالد الحربي', phone: '0501234567', reason: 'مقابلة معلم', target: 'أ. سعد', hasChild: false, childName: '', childClass: '', details: 'موعد الأسبوع القادم'}, 'the child fields are dropped when there is no child');
  const problem = (data, options = {publicForm: true}) => { const r = parseVisit(data, options); return r.ok ? null : r.problem; };
  assert.equal(problem(null), 'format');
  assert.equal(problem([]), 'format');
  assert.equal(problem('x'), 'format');
  assert.equal(problem({...ok, name: 'ا'}), 'name');
  assert.equal(problem({...ok, name: '   '}), 'name');
  assert.equal(problem({...ok, phone: ''}), 'phone', 'the public form needs a number');
  assert.equal(problem({...ok, phone: '12'}), 'phone');
  assert.equal(problem({...ok, reason: 'سبب غير موجود'}), 'reason');
  assert.equal(problem({...ok, reason: undefined}), 'reason');
  assert.equal(problem({...ok, reason: TAKE_STUDENT_REASON, childName: ''}), 'child', 'to take a student out the student must be named');
  assert.equal(problem({...ok, reason: TAKE_STUDENT_REASON, childName: 'س'}), 'child');
  const take = parseVisit({...ok, reason: TAKE_STUDENT_REASON, childName: 'سلمان خالد', childClass: 'الرابع'}, {publicForm: true});
  assert.ok(take.ok && take.value.hasChild && take.value.childName === 'سلمان خالد' && take.value.childClass === 'الرابع', 'asking to take a student implies a child');
  // The gate (Student Affairs) may register somebody without a number.
  const gate = parseVisit({...ok, phone: ''}, {publicForm: false});
  assert.ok(gate.ok && gate.value.phone === '');
  assert.equal(problem({...ok, phone: 'abc'}, {publicForm: false}), 'phone', 'but a number that is written must be a number');
  assert.equal(problem({...ok, hasChild: true, childName: ''}, {publicForm: false}), 'child');
  assert.ok(parseVisit({...ok, reason: TAKE_STUDENT_REASON, hasChild: false}, {publicForm: false}).ok, 'the gate form keeps its own rules');
  const long = parseVisit({...ok, name: 'ن'.repeat(500), target: 'ه'.repeat(900), details: 'د'.repeat(900)}, {publicForm: true});
  assert.ok(long.ok && long.value.name.length === LIMITS.name.max && long.value.target.length === LIMITS.target && long.value.details.length === LIMITS.details);
});
await check('the secret link', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const token = newPortalToken();
    assert.match(token, PORTAL_TOKEN);
    assert.ok(isPortalToken(token) && !seen.has(token));
    seen.add(token);
  }
  for (const bad of ['', 'short', 'a'.repeat(21), 'a'.repeat(23), `${'a'.repeat(21)}=`, `${'a'.repeat(21)}/`, `${'a'.repeat(21)} `, null, 7, undefined, {}]) assert.ok(!isPortalToken(bad), String(bad));
  assert.equal(portalPath('abc'), '/visit?k=abc');
  assert.equal(visitRef('0b7c9a1e-1234-4abc-9def-0123456789ab'), '6789AB');
  assert.equal(visitRef('ab'), 'AB');
});
await check('Saudi days', () => {
  assert.equal(saudiDay(new Date('2026-11-29T21:30:00Z')), '2026-11-30', 'a new day starts at 00:00 Saudi time');
  assert.equal(saudiDay(new Date('2026-11-29T20:59:00Z')), '2026-11-29');
  assert.equal(saudiDayStart('2026-11-30'), '2026-11-29T21:00:00.000Z');
  assert.equal(saudiDayEnd('2026-11-30'), '2026-11-30T20:59:59.999Z');
  assert.ok(isDay('2026-11-30') && !isDay('2026-02-30') && !isDay('30-11-2026') && !isDay('') && !isDay(null));
});
await check('a stored row reads the way the screen expects', () => {
  const view = visitView({id: 'i', name: 'n', phone: 'p', reason: 'r', target: 't', has_child: 1, child_name: 'c', child_class: 'k', details: 'd', status: 'waiting', created_at: 'c0', entered_at: 'e0', meeting_at: 'm0', left_at: 'l0', notes: 'z', student_id: 's', revision: 3, source: 'qr'});
  assert.deepEqual(Object.keys(view).sort(), ['childClass', 'childName', 'createdAt', 'details', 'enteredAt', 'hasChild', 'id', 'leftAt', 'meetingAt', 'name', 'notes', 'phone', 'reason', 'revision', 'source', 'status', 'studentId', 'target']);
  assert.equal(view.hasChild, 1);
});

// ---- 2. Through the gateway and the routes -------------------------------------------------------------------------------------
const harness = await createHarness();
try {
  const {sessions, serve, DB, env, schoolByKey, seeded, tenancy} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const studentA = seeded[A.id].students, studentB = seeded[B.id].students;
  const deputyA = sessions.deputy.a, deputyB = sessions.deputy.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const run = async (cookie, path, init) => {
    const response = await serve(cookie, path, init);
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, headers: response.headers};
  };
  let ipCounter = 0;
  const freshIp = () => `198.51.100.${(ipCounter++ % 250) + 1}-${Math.floor(ipCounter / 250)}`;
  const form = (token, overrides = {}) => ({k: token, name: 'خالد الحربي', phone: '0501112233', reason: 'مقابلة معلم', target: '', hasChild: false, childName: '', childClass: '', details: '', website: '', ...overrides});
  const submit = (body, {ip = freshIp(), headers = {}} = {}) => run('', '/api/visit', {method: 'POST', body, headers: {'cf-connecting-ip': ip, ...headers}});
  const read = (token, ip = freshIp()) => run('', `/api/visit?k=${token}`, {headers: {'cf-connecting-ip': ip}});
  const staff = (cookie, query = '') => run(cookie, `/api/visits${query}`);
  const act = (cookie, body) => run(cookie, '/api/visits', {method: 'POST', body});
  const portal = (cookie, op) => act(cookie, {op});
  const clearLimits = () => DB.prepare('DELETE FROM khotwa_visit_limits').run();
  const visitsOf = (school) => rows('SELECT * FROM khotwa_visits WHERE school_id=? ORDER BY created_at, id', school.id);

  await check('before the portal is turned on there is nothing to open', async () => {
    const list = await staff(deputyA);
    assert.equal(list.status, 200, list.text);
    assert.deepEqual([list.json.portal.enabled, list.json.portalUrl, list.json.portalPath, list.json.visits], [false, '', '', []]);
    const guess = await read(newPortalToken());
    assert.equal(guess.status, 404);
    assert.equal(guess.json.code, 'not_found');
    assert.equal((await read('not-a-token')).status, 404);
    assert.equal((await read('')).status, 404);
    assert.equal((await run('', '/api/visit', {headers: {'cf-connecting-ip': freshIp()}})).status, 404);
    assert.equal(guess.text, (await read('not-a-token')).text, 'a made-up link and a malformed one are answered identically');
  });

  await check('only Student Affairs and the system administrator reach the screen; nobody else, signed in or not', async () => {
    for (const [who, cookie] of Object.entries({anonymous: '', 'parent A': sessions.parent.a, 'manager A': sessions.manager.a, 'cafeteria admin': sessions.fushatiAdmin, 'cafeteria agent': sessions.fushatiAgent})) {
      for (const query of ['', '?count=1', '?backup=1', '?report=1']) {
        const result = await staff(cookie, query);
        assert.ok([401, 403].includes(result.status), `${who} ${query}: ${result.status}`);
        assert.ok(!result.text.includes(A.marker), `${who} saw data`);
      }
      assert.ok([401, 403].includes((await portal(cookie, 'portal-enable')).status), `${who} could change the portal`);
    }
    assert.equal((await staff(sessions.admin.a)).status, 200, 'the system administrator inside a school');
    assert.equal((await staff(sessions.admin.default)).status, 200);
    assert.equal((await one('SELECT COUNT(*) n FROM khotwa_visitor_portals')).n, 0, 'nothing was created');
  });

  let tokenA = '', pathA = '';
  await check('Student Affairs turns the portal on, and gets the link for the QR code', async () => {
    env.KHOTWA_APP_URL = 'https://khotwa.example.com/';
    const result = await portal(deputyA, 'portal-enable');
    assert.equal(result.status, 200, result.text);
    assert.equal(result.json.portal.enabled, true);
    pathA = result.json.portalPath;
    assert.match(pathA, /^\/visit\?k=[A-Za-z0-9_-]{22}$/);
    tokenA = pathA.slice('/visit?k='.length);
    assert.equal(result.json.portalUrl, `https://khotwa.example.com${pathA}`, 'the address is built from the site address, without a double slash');
    assert.ok(!JSON.stringify(result.json).includes(A.id), "the school's internal id is not in the link");
    const again = await portal(deputyA, 'portal-enable');
    assert.equal(again.json.portalPath, pathA, 'turning it on again keeps the same link');
    const stored = await one('SELECT * FROM khotwa_visitor_portals WHERE school_id=?', A.id);
    assert.deepEqual([stored.token, stored.enabled], [tokenA, 1]);
    assert.ok(stored.updated_by.length > 0, 'who turned it on is recorded');
    assert.equal((await staff(deputyA)).json.portalUrl, `https://khotwa.example.com${pathA}`);
    delete env.KHOTWA_APP_URL;
    assert.equal((await staff(deputyA)).json.portalUrl, `${ORIGIN}${pathA}`, 'without a site address the first public origin is used');
    const publicOrigins = env.KHOTWA_PUBLIC_ORIGINS;
    env.KHOTWA_PUBLIC_ORIGINS = '';
    assert.equal((await staff(deputyA)).json.portalUrl, '', 'with neither, the screen builds the address from where it is open');
    assert.equal((await staff(deputyA)).json.portalPath, pathA);
    env.KHOTWA_PUBLIC_ORIGINS = publicOrigins;
    assert.equal((await staff(deputyB)).json.portal.enabled, false, "another school's portal is its own");
  });

  await check('the public form tells the visitor only the school name and the reasons', async () => {
    const result = await read(tokenA);
    assert.equal(result.status, 200, result.text);
    assert.equal(result.json.school, `School ${A.marker}`);
    assert.deepEqual(result.json.reasons, [...VISIT_REASONS]);
    assert.deepEqual(Object.keys(result.json).sort(), ['reasons', 'school']);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    for (const other of [B, schoolByKey.default]) assert.ok(!result.text.includes(other.marker) && !result.text.includes(other.id));
    assert.ok(!result.text.includes(A.id) && !result.text.includes(tokenA), 'not even the id or the link comes back');
  });

  let firstRef = '', firstId = '';
  await check('a visitor registers; the request waits for Student Affairs', async () => {
    const result = await submit(form(tokenA, {name: '  خالد   الحربي ', phone: '٠٥٠١١١٢٢٣٣', target: 'أ. سعد', details: 'أريد معرفة موعد الاختبار\u0000'}));
    assert.equal(result.status, 200, result.text);
    assert.equal(result.json.ok, true);
    assert.match(result.json.ref, /^[A-Z0-9]{6}$/);
    firstRef = result.json.ref;
    const stored = await visitsOf(A);
    assert.equal(stored.length, 1);
    const v = stored[0];
    firstId = v.id;
    assert.deepEqual([v.name, v.phone, v.reason, v.target, v.details, v.status, v.source, v.revision, v.has_child], ['خالد الحربي', '0501112233', 'مقابلة معلم', 'أ. سعد', 'أريد معرفة موعد الاختبار', 'waiting', 'qr', 1, 0]);
    assert.equal(visitRef(v.id), firstRef, 'the reference shown to the visitor identifies the request');
    assert.equal((await rows('SELECT * FROM khotwa_visit_events WHERE visit_id=?', v.id)).map((e) => e.actor).join(), 'الزائر');
    assert.deepEqual(Object.keys(result.json).sort(), ['ok', 'ref'], 'the visitor learns nothing else');
    assert.equal((await visitsOf(B)).length, 0);
  });
  await check('the same visitor asking again for the same thing is the same request', async () => {
    const again = await submit(form(tokenA, {name: 'خالد', phone: '0501112233'}));
    assert.equal(again.status, 200);
    assert.deepEqual([again.json.ref, again.json.duplicate], [firstRef, true]);
    assert.equal((await visitsOf(A)).length, 1);
    const other = await submit(form(tokenA, {phone: '0501112233', reason: 'سؤال عن طالب'}));
    assert.equal(other.status, 200);
    assert.notEqual(other.json.ref, firstRef, 'a different reason is a different request');
    assert.equal((await visitsOf(A)).length, 2);
    await DB.prepare("UPDATE khotwa_visits SET status='cancelled' WHERE id=?").bind(firstId).run();
    assert.equal((await submit(form(tokenA))).json.duplicate, undefined, 'once the first request is handled, a new one is a new request');
    await DB.prepare("UPDATE khotwa_visits SET status='waiting' WHERE id=?").bind(firstId).run();
    await DB.prepare("DELETE FROM khotwa_visits WHERE id != ?").bind(firstId).run();
    assert.equal((await visitsOf(A)).length, 1);
    await DB.prepare("UPDATE khotwa_visits SET created_at=? WHERE id=?").bind(new Date(Date.now() - 45 * 60_000).toISOString(), firstId).run();
    assert.equal((await submit(form(tokenA))).json.duplicate, undefined, 'after half an hour the same words are a new request');
    await DB.prepare("DELETE FROM khotwa_visits WHERE id != ?").bind(firstId).run();
    await DB.prepare("UPDATE khotwa_visits SET created_at=? WHERE id=?").bind(new Date().toISOString(), firstId).run();
  });

  await check('what a visitor writes is checked', async () => {
    const before = (await visitsOf(A)).length;
    const code = async (overrides, expected, status = 400) => {
      const result = await submit(form(tokenA, overrides));
      assert.equal(result.status, status, `${JSON.stringify(overrides)} -> ${result.status} ${result.text}`);
      assert.equal(result.json.code, expected);
      assert.ok(result.json.error.length > 0);
    };
    await code({name: 'ا'}, 'name');
    await code({name: ''}, 'name');
    await code({phone: ''}, 'phone');
    await code({phone: '123'}, 'phone');
    await code({reason: ''}, 'reason');
    await code({reason: 'أي شيء'}, 'reason');
    await code({reason: TAKE_STUDENT_REASON}, 'child');
    assert.equal((await visitsOf(A)).length, before, 'nothing invalid was stored');
    const take = await submit(form(tokenA, {phone: '0509998877', reason: TAKE_STUDENT_REASON, childName: 'سلمان خالد', childClass: 'الرابع'}));
    assert.equal(take.status, 200, take.text);
    const stored = await one('SELECT * FROM khotwa_visits WHERE phone=?', '0509998877');
    assert.deepEqual([stored.has_child, stored.child_name, stored.child_class, stored.student_id], [1, 'سلمان خالد', 'الرابع', ''], 'the student is named by the visitor; matching them is Student Affairs\' job');
    const script = await submit(form(tokenA, {phone: '0507776655', name: '<script>alert(1)</script>', details: '<img src=x onerror=alert(1)>'}));
    assert.equal(script.status, 200);
    const text = await one('SELECT name,details FROM khotwa_visits WHERE phone=?', '0507776655');
    assert.deepEqual([text.name, text.details], ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>'], 'stored as plain text');
    const huge = await submit(form(tokenA, {phone: '0506665544', name: 'ن'.repeat(500), target: 'ه'.repeat(500), details: 'د'.repeat(500), childName: 'ط'.repeat(500), hasChild: true, childClass: 'ص'.repeat(500)}));
    assert.equal(huge.status, 200);
    const cut = await one('SELECT * FROM khotwa_visits WHERE phone=?', '0506665544');
    assert.deepEqual([cut.name.length, cut.target.length, cut.details.length, cut.child_name.length, cut.child_class.length], [LIMITS.name.max, LIMITS.target, LIMITS.details, LIMITS.childName, LIMITS.childClass]);
    await DB.prepare('DELETE FROM khotwa_visits WHERE id != ?').bind(firstId).run();
  });

  await check('only the school\'s own form can send a request, as JSON, and not too much of it', async () => {
    const before = (await visitsOf(A)).length;
    const body = JSON.stringify(form(tokenA, {phone: '0508887766'}));
    // Another website's page cannot send requests for a visitor; neither can a request that names no origin.
    const viaFetch = async (headers, bodyText) => {
      const response = await serve('', '/api/visit', {method: 'POST', body: JSON.parse(bodyText), headers: {'cf-connecting-ip': freshIp(), ...headers}});
      return {status: response.status, json: await response.json().catch(() => null)};
    };
    assert.equal((await viaFetch({origin: 'https://evil.example'}, body)).status, 403, 'another site');
    assert.equal((await viaFetch({origin: 'null'}, body)).status, 403, 'an opaque origin');
    assert.equal((await viaFetch({origin: ''}, body)).status, 403, 'no origin');
    assert.equal((await viaFetch({'sec-fetch-site': 'cross-site'}, body)).status, 403, 'a cross-site request');
    assert.equal((await visitsOf(A)).length, before);
    assert.equal((await viaFetch({'sec-fetch-site': 'same-origin'}, body)).status, 200, 'the school\'s own page');
    await DB.prepare('DELETE FROM khotwa_visits WHERE id != ?').bind(firstId).run();

    // Only JSON, and only small.
    const plain = await serve('', '/api/visit', {method: 'POST', headers: {'cf-connecting-ip': freshIp(), 'content-type': 'text/plain'}, body: undefined});
    assert.equal(plain.status, 400);
    const big = await submit(form(tokenA, {details: 'x'.repeat(7000)}));
    assert.equal(big.status, 413);
    for (const bad of [[], 'text', 5, null]) assert.equal((await submit(bad)).status, 400, JSON.stringify(bad));
    assert.equal((await visitsOf(A)).length, 1);
  });

  await check('a robot that fills in the hidden field is thanked and ignored', async () => {
    const before = (await visitsOf(A)).length;
    const result = await submit(form(tokenA, {phone: '0505554433', website: 'http://spam.example'}));
    assert.equal(result.status, 200);
    assert.equal(result.json.ok, true);
    assert.equal((await visitsOf(A)).length, before, 'nothing was stored');
    assert.equal((await submit(form(tokenA, {phone: '0505554433', website: '   '}))).status, 200, 'blank is blank');
    await DB.prepare('DELETE FROM khotwa_visits WHERE id != ?').bind(firstId).run();
  });

  // ---- Student Affairs handles the request ------------------------------------------------------------------------------------
  await check('the request is in the Visitors screen of that school, and no other', async () => {
    const list = (await staff(deputyA)).json;
    assert.equal(list.visits.length, 1);
    const v = list.visits[0];
    assert.deepEqual([v.id, v.name, v.phone, v.reason, v.status, v.source, v.revision, v.hasChild, v.details], [firstId, 'خالد الحربي', '0501112233', 'مقابلة معلم', 'waiting', 'qr', 1, 0, 'أريد معرفة موعد الاختبار']);
    assert.deepEqual(Object.keys(v).sort(), ['childClass', 'childName', 'createdAt', 'details', 'enteredAt', 'hasChild', 'id', 'leftAt', 'meetingAt', 'name', 'notes', 'phone', 'reason', 'revision', 'source', 'status', 'studentId', 'target'], 'the shape the screen reads');
    assert.equal((await staff(deputyA, '?count=1')).json.waiting, 1);
    const b = await staff(deputyB);
    assert.deepEqual(b.json.visits, [], "school B sees nothing of school A's visitors");
    assert.ok(!b.text.includes(firstId) && !b.text.includes('خالد'));
    assert.equal((await staff(deputyB, '?count=1')).json.waiting, 0);
    assert.equal((await staff(deputyB, `?events=${firstId}`)).json.events.length, 0, "and cannot read the history of A's visit");
    const backupB = (await staff(deputyB, '?backup=1')).json;
    assert.deepEqual([backupB.visits, backupB.events], [[], []]);
    assert.equal((await staff(sessions.admin.a)).json.visits.length, 1, 'the system administrator inside school A sees school A');
  });
  await check('dates: a day in Saudi time, and bad dates are refused', async () => {
    const today = saudiDay();
    assert.equal((await staff(deputyA, `?from=${today}&to=${today}`)).json.visits.length, 1);
    assert.equal((await staff(deputyA, '?from=2020-01-01&to=2020-01-02')).json.visits.length, 0);
    assert.equal((await staff(deputyA, '?from=')).json.visits.length, 1, 'no bounds = everything');
    for (const query of ['?from=tomorrow', '?to=2026-13-01', '?from=2026-02-30', "?from=2026-01-01'--"]) assert.equal((await staff(deputyA, query)).status, 400, query);
  });
  await check('the badge counts requests that wait, and forgets ones nobody handled for a day', async () => {
    await DB.prepare('UPDATE khotwa_visits SET created_at=? WHERE id=?').bind(new Date(Date.now() - 30 * 3600_000).toISOString(), firstId).run();
    assert.equal((await staff(deputyA, '?count=1')).json.waiting, 0);
    await DB.prepare('UPDATE khotwa_visits SET created_at=? WHERE id=?').bind(new Date().toISOString(), firstId).run();
    assert.equal((await staff(deputyA, '?count=1')).json.waiting, 1);
  });

  await check('confirm entry, meet, leave: each step in order, with its time and its history', async () => {
    const step = (cookie, id, revision, status) => act(cookie, {op: 'update', id, revision, status});
    const inside = await step(deputyA, firstId, 1, 'inside');
    assert.equal(inside.status, 200, inside.text);
    assert.deepEqual([inside.json.visit.status, inside.json.visit.revision], ['inside', 2]);
    assert.ok(inside.json.visit.enteredAt && !inside.json.visit.meetingAt && !inside.json.visit.leftAt);
    assert.equal((await staff(deputyA, '?count=1')).json.waiting, 0);
    assert.equal((await step(deputyA, firstId, 1, 'met')).status, 409, 'a screen that was open before the change is told so, not overwritten');
    assert.equal((await step(deputyA, firstId, 2, 'waiting')).status, 400, 'a visit never goes back');
    assert.equal((await step(deputyA, firstId, 2, 'cancelled')).status, 400, 'once inside it cannot be cancelled');
    assert.equal((await step(deputyA, firstId, 2, 'nonsense')).status, 400);
    const met = await step(deputyA, firstId, 2, 'met');
    assert.equal(met.status, 200);
    assert.ok(met.json.visit.meetingAt);
    const left = await step(deputyA, firstId, 3, 'left');
    assert.equal(left.status, 200);
    assert.deepEqual([left.json.visit.status, left.json.visit.revision], ['left', 4]);
    assert.ok(left.json.visit.leftAt);
    assert.equal((await step(deputyA, firstId, 4, 'inside')).status, 400, 'finished is finished');
    const events = (await staff(deputyA, `?events=${firstId}`)).json.events;
    assert.equal(events.length, 4, 'one line for the request and one for each step');
    assert.ok(events.some((e) => e.actor === 'الزائر') && events.some((e) => e.summary.includes('داخل المدرسة')) && events.some((e) => e.summary.includes('تمت المقابلة')) && events.some((e) => e.summary.includes('غادر')));
    const staffNames = events.filter((e) => e.actor !== 'الزائر').map((e) => e.actor);
    assert.ok(staffNames.length === 3 && staffNames.every((name) => name.length > 0), 'who did each step is recorded');
  });
  await check('cancel a request that waits; a missing or foreign visit is not found', async () => {
    const made = await submit(form(tokenA, {phone: '0504443322', reason: 'أخرى'}));
    const id = (await one('SELECT id FROM khotwa_visits WHERE phone=?', '0504443322')).id;
    assert.equal(made.status, 200);
    assert.equal((await act(deputyB, {op: 'update', id, revision: 1, status: 'inside'})).status, 404, "school B cannot touch school A's visit");
    assert.equal((await act(deputyB, {op: 'update', id, revision: 1, notes: 'x'})).status, 404);
    assert.equal((await act(deputyA, {op: 'update', id: 'does-not-exist', revision: 1, status: 'inside'})).status, 404);
    assert.equal((await one('SELECT status,revision FROM khotwa_visits WHERE id=?', id)).status, 'waiting', 'nothing changed');
    const cancelled = await act(deputyA, {op: 'update', id, revision: 1, status: 'cancelled'});
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.visit.status, 'cancelled');
    assert.equal((await act(deputyA, {op: 'update', id, revision: 2, status: 'inside'})).status, 400);
    for (const bad of [{op: 'update', id, status: 'inside'}, {op: 'update', revision: 1, status: 'inside'}, {op: 'update', id, revision: 'x', status: 'inside'}, {op: 'delete', id}, {}]) assert.equal((await act(deputyA, bad)).status, 400, JSON.stringify(bad));
  });
  await check('notes, and matching the visitor\'s child with a student of this school only', async () => {
    await submit(form(tokenA, {phone: '0509990000', reason: TAKE_STUDENT_REASON, childName: studentA.name}));
    const v = await one("SELECT id,revision FROM khotwa_visits WHERE phone='0509990000'");
    const notes = await act(deputyA, {op: 'update', id: v.id, revision: v.revision, notes: '  تمت مقابلة الأب\n\n\n\nوتسليم الطلب '});
    assert.equal(notes.status, 200, notes.text);
    assert.equal(notes.json.visit.notes, 'تمت مقابلة الأب\n\nوتسليم الطلب');
    const matched = await act(deputyA, {op: 'update', id: v.id, revision: 2, studentId: studentA.id});
    assert.equal(matched.status, 200, matched.text);
    assert.equal(matched.json.visit.studentId, studentA.id);
    const foreign = await act(deputyA, {op: 'update', id: v.id, revision: 3, studentId: studentB.id});
    assert.equal(foreign.status, 400, "a student of another school cannot be matched: the school's own list decides");
    assert.equal((await act(deputyA, {op: 'update', id: v.id, revision: 3, studentId: 'nobody'})).status, 400);
    assert.equal((await one('SELECT student_id FROM khotwa_visits WHERE id=?', v.id)).student_id, studentA.id);
    const unmatched = await act(deputyA, {op: 'update', id: v.id, revision: 3, studentId: ''});
    assert.equal(unmatched.status, 200);
    assert.equal(unmatched.json.visit.studentId, '');
    const same = await act(deputyA, {op: 'update', id: v.id, revision: 4, notes: unmatched.json.visit.notes, studentId: ''});
    assert.deepEqual([same.status, same.json.unchanged, same.json.visit.revision], [200, true, 4], 'saving without a change changes nothing');
    const huge = await act(deputyA, {op: 'update', id: v.id, revision: 4, notes: 'ن'.repeat(5000)});
    assert.equal(huge.json.visit.notes.length, LIMITS.notes);
  });
  await check('two people saving the same screen: the second is told, nothing is lost', async () => {
    const v = await one("SELECT id,revision FROM khotwa_visits WHERE phone='0509990000'");
    const results = await Promise.all([
      act(deputyA, {op: 'update', id: v.id, revision: v.revision, status: 'inside'}),
      act(sessions.admin.a, {op: 'update', id: v.id, revision: v.revision, notes: 'ملاحظة من المدير'}),
    ]);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409], 'exactly one of them wins');
    const stored = await one('SELECT revision FROM khotwa_visits WHERE id=?', v.id);
    assert.equal(stored.revision, v.revision + 1);
    const events = (await staff(deputyA, `?events=${v.id}`)).json.events;
    assert.equal(events.length, (await rows('SELECT COUNT(*) n FROM khotwa_visit_events WHERE visit_id=?', v.id))[0].n);
  });

  await check('a visitor at the gate: registered by Student Affairs, once, in this school only', async () => {
    const id = crypto.randomUUID();
    const gate = {op: 'create', id, name: 'سالم العتيبي', phone: '', reason: 'سؤال عن طالب', target: 'الوكيل', hasChild: false};
    const made = await act(deputyA, gate);
    assert.equal(made.status, 200, made.text);
    const v = await one('SELECT * FROM khotwa_visits WHERE id=?', id);
    assert.deepEqual([v.source, v.status, v.school_id, v.phone, v.name], ['gate', 'waiting', A.id, '', 'سالم العتيبي'], 'a number is not required at the gate');
    const again = await act(deputyA, gate);
    assert.deepEqual([again.status, again.json.duplicate], [200, true], 'a double tap is one visit');
    assert.equal((await rows('SELECT id FROM khotwa_visits WHERE id=?', id)).length, 1);
    assert.equal((await act(deputyB, gate)).status, 409, "another school cannot take over a visit id (and learns nothing about it)");
    assert.equal((await one('SELECT school_id FROM khotwa_visits WHERE id=?', id)).school_id, A.id);
    assert.equal((await act(deputyA, {...gate, id: crypto.randomUUID(), hasChild: true, childName: ''})).status, 400);
    assert.equal((await act(deputyA, {...gate, id: crypto.randomUUID(), name: ''})).status, 400);
    assert.equal((await act(deputyA, {...gate, id: crypto.randomUUID(), phone: 'abc'})).status, 400);
    assert.equal((await act(deputyA, {...gate, id: crypto.randomUUID(), reason: 'x'})).status, 400);
    const noId = await act(deputyA, {...gate, id: undefined, name: 'بدون رقم'});
    assert.equal(noId.status, 200, 'the server makes an id when the screen sends none');
    assert.equal((await staff(deputyA)).json.visits.filter((x) => x.source === 'gate').length, 2);
    const events = (await staff(deputyA, `?events=${id}`)).json.events;
    assert.equal(events.length, 1);
    assert.notEqual(events[0].actor, 'الزائر');
    await DB.prepare("DELETE FROM khotwa_visits WHERE source='gate'").run();
  });
  await check('the gate form can send "something else" with a long explanation, as the screen allows', async () => {
    const id = crypto.randomUUID();
    const made = await act(deputyA, {op: 'create', id, name: 'ن'.repeat(120), phone: '0501234500', reason: 'أخرى', target: 'ش'.repeat(200), hasChild: true, childName: 'ط'.repeat(120), childClass: 'ص'.repeat(50)});
    assert.equal(made.status, 200);
    const v = await one('SELECT * FROM khotwa_visits WHERE id=?', id);
    assert.deepEqual([v.name.length, v.target.length, v.child_name.length, v.child_class.length], [120, 200, 120, 50], 'nothing the screen accepts is cut short');
    await DB.prepare("DELETE FROM khotwa_visits WHERE source='gate'").run();
  });

  // ---- The link: replace it, switch it off, school deactivated -----------------------------------------------------------------
  let tokenB = '';
  await check('school B has its own link, and each link opens only its own school', async () => {
    const enabled = await portal(deputyB, 'portal-enable');
    assert.equal(enabled.status, 200);
    tokenB = enabled.json.portalPath.slice('/visit?k='.length);
    assert.notEqual(tokenB, tokenA);
    assert.equal((await read(tokenB)).json.school, `School ${B.marker}`);
    assert.equal((await read(tokenA)).json.school, `School ${A.marker}`);
    const sent = await submit(form(tokenB, {phone: '0503332211', name: 'زائر المدرسة ب'}));
    assert.equal(sent.status, 200);
    assert.equal((await visitsOf(B)).length, 1);
    assert.ok((await visitsOf(B))[0].school_id === B.id);
    const listA = (await staff(deputyA)).text, listB = (await staff(deputyB)).text;
    assert.ok(!listA.includes('زائر المدرسة ب') && listB.includes('زائر المدرسة ب'));
    assert.ok(!listB.includes('خالد الحربي'), "school B's screen has no visitor of school A");
  });
  await check('replacing the link: the printed code stops working, the new one works', async () => {
    const rotated = await portal(deputyA, 'portal-rotate');
    assert.equal(rotated.status, 200);
    const newToken = rotated.json.portalPath.slice('/visit?k='.length);
    assert.notEqual(newToken, tokenA);
    assert.ok(rotated.json.portal.rotatedAt);
    assert.equal((await read(tokenA)).status, 404, 'the old code is dead');
    assert.equal((await submit(form(tokenA, {phone: '0501010101'}))).status, 404);
    assert.equal((await read(newToken)).status, 200);
    assert.equal((await submit(form(newToken, {phone: '0501010102'}))).status, 200);
    assert.equal((await read(tokenB)).status, 200, "school B's code is untouched");
    tokenA = newToken;
    await DB.prepare("DELETE FROM khotwa_visits WHERE phone IN ('0501010102')").run();
  });
  await check('switching the portal off: the form closes at once, the data stays', async () => {
    const before = (await visitsOf(A)).length;
    const off = await portal(deputyA, 'portal-disable');
    assert.equal(off.status, 200);
    assert.deepEqual([off.json.portal.enabled, off.json.portalUrl, off.json.portalPath], [false, '', '']);
    assert.equal((await read(tokenA)).status, 404);
    assert.equal((await submit(form(tokenA, {phone: '0501010103'}))).status, 404);
    assert.equal((await visitsOf(A)).length, before);
    assert.equal((await staff(deputyA)).json.visits.length, before, 'visits already registered are still there');
    assert.equal((await portal(deputyA, 'portal-disable')).status, 200, 'switching off twice is fine');
    assert.equal((await portal(deputyB, 'portal-disable')).status, 200);
    assert.equal((await read(tokenB)).status, 404);
    assert.equal((await portal(deputyB, 'portal-enable')).json.portalPath.slice('/visit?k='.length), tokenB, 'turning it on again brings the same link back');
    const on = await portal(deputyA, 'portal-enable');
    assert.equal(on.json.portalPath.slice('/visit?k='.length), tokenA, 'and the same here');
    assert.equal((await read(tokenA)).status, 200);
    assert.equal((await portal(sessions.fushatiAdmin, 'portal-disable')).status >= 400, true);
  });
  await check('a school that is switched off in the system has no public form', async () => {
    await DB.prepare('UPDATE khotwa_schools SET active=0 WHERE id=?').bind(B.id).run();
    assert.equal((await read(tokenB)).status, 404);
    assert.equal((await submit(form(tokenB, {phone: '0501010104'}))).status, 404);
    await DB.prepare('UPDATE khotwa_schools SET active=1 WHERE id=?').bind(B.id).run();
    assert.equal((await read(tokenB)).status, 200);
  });

  // ---- Floods ---------------------------------------------------------------------------------------------------------------------
  await check('too many requests from one address are slowed down, others are not', async () => {
    await clearLimits();
    const before = (await visitsOf(A)).length;
    const ip = '203.0.113.50';
    for (let i = 0; i < LIMITS.createsPerIp; i++) assert.equal((await submit(form(tokenA, {phone: `05088800${10 + i}`}), {ip})).status, 200, `request ${i + 1}`);
    const blocked = await submit(form(tokenA, {phone: '0508880099'}), {ip});
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.code, 'slow_down');
    assert.equal((await visitsOf(A)).length, before + LIMITS.createsPerIp, 'the blocked one was not stored');
    assert.equal((await submit(form(tokenA, {phone: '0508880098'}), {ip: '203.0.113.51'})).status, 200, 'a different visitor is not affected');
    assert.equal((await submit(form('x'.repeat(22)), {ip})).status, 429, 'a blocked address gets the same answer for any link, so it cannot probe');
    assert.equal(Object.keys(await one('SELECT * FROM khotwa_visit_limits LIMIT 1')).length, 3);
    assert.ok(!(await rows('SELECT id FROM khotwa_visit_limits')).some((r) => r.id.includes(ip)), 'the address itself is not stored');
    // Ten minutes later the counter starts again.
    await DB.prepare('UPDATE khotwa_visit_limits SET window_start=window_start-?').bind(LIMITS.windowMs + 1000).run();
    assert.equal((await submit(form(tokenA, {phone: '0508880097'}), {ip})).status, 200);
    await DB.prepare("DELETE FROM khotwa_visits WHERE phone LIKE '0508880%'").run();
  });
  await check('reading the form is limited too', async () => {
    await clearLimits();
    const ip = '203.0.113.60';
    for (let i = 0; i < LIMITS.readsPerIp; i++) assert.equal((await read(tokenA, ip)).status, 200);
    assert.equal((await read(tokenA, ip)).status, 429);
    assert.equal((await read(tokenA, '203.0.113.61')).status, 200);
  });
  await check('a school flooded from many addresses stops taking requests for a while', async () => {
    await clearLimits();
    await DB.prepare("DELETE FROM khotwa_visits WHERE school_id=? AND source='qr' AND id != ?").bind(A.id, firstId).run();
    let accepted = 0, refused = null;
    for (let i = 0; i < LIMITS.createsPerSchool + 5; i++) {
      const result = await submit(form(tokenA, {phone: `0506${String(100000 + i)}`}));
      if (result.status === 200) accepted++; else refused ??= result;
    }
    assert.equal(accepted, LIMITS.createsPerSchool);
    assert.equal(refused.status, 429);
    assert.equal(refused.json.code, 'busy');
    assert.equal((await submit(form(tokenB, {phone: '0506999999'}))).status, 200, "school B is not affected by school A's flood");
    await DB.prepare("DELETE FROM khotwa_visits WHERE phone LIKE '0506%'").run();
  });
  await check('too many requests waiting, or too many in a day, and the form sends the visitor to the gate', async () => {
    const bulk = (n, status, createdAt) => DB.prepare(
      "WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<?) INSERT INTO khotwa_visits(id,school_id,name,phone,reason,status,created_at,source) SELECT 'bulk-'||?||'-'||n, ?, 'زائر '||n, '0555000000', 'أخرى', ?, ?, 'qr' FROM c",
    ).bind(n, status, A.id, status, createdAt).run();
    await clearLimits();
    await bulk(LIMITS.waitingPerSchool, 'waiting', new Date().toISOString());
    const busy = await submit(form(tokenA, {phone: '0504040404'}));
    assert.deepEqual([busy.status, busy.json.code], [429, 'busy']);
    assert.equal((await submit(form(tokenB, {phone: '0504040405'}))).status, 200, 'only the school with the pile is closed');
    await DB.prepare("DELETE FROM khotwa_visits WHERE id LIKE 'bulk-%'").run();
    await clearLimits();
    await bulk(LIMITS.perDayPerSchool, 'left', new Date().toISOString());
    const day = await submit(form(tokenA, {phone: '0504040406'}));
    assert.deepEqual([day.status, day.json.code], [429, 'busy']);
    await DB.prepare("DELETE FROM khotwa_visits WHERE id LIKE 'bulk-%'").run();
    await clearLimits();
    assert.equal((await submit(form(tokenA, {phone: '0504040407'}))).status, 200, 'and it opens again when the pile is cleared');
    await DB.prepare("DELETE FROM khotwa_visits WHERE phone IN ('0504040407','0504040405')").run();
  });

  // ---- Reports and the backup --------------------------------------------------------------------------------------------------
  await check('the visitors report reads every visit in pages that belong to one moment', async () => {
    await DB.prepare("DELETE FROM khotwa_visits WHERE school_id=? AND id != ?").bind(A.id, firstId).run();
    const day = saudiDay(), since = saudiDay(new Date(Date.now() - 86400_000));
    const stamp = (i) => new Date(Date.now() - i * 1000).toISOString();
    for (let start = 0; start < 1200; start += 300) {
      await DB.batch(Array.from({length: 300}, (_, k) => {
        const i = start + k;
        return DB.prepare("INSERT INTO khotwa_visits(id,school_id,name,phone,reason,status,created_at,entered_at,source) VALUES(?,?,?,?,?,?,?,?,?)")
          .bind(`rep-${String(i).padStart(5, '0')}`, A.id, `زائر ${i}`, '0555000000', i % 2 ? 'مقابلة معلم' : 'أخرى', i % 3 ? 'cancelled' : 'left', stamp(i + 10), i % 3 ? '' : stamp(i + 5), i % 4 ? 'qr' : 'gate');
      }));
    }
    const collect = async (query) => {
      const all = [], pages = [];
      let cursor = '', snapshot = '', total = -1;
      do {
        const result = await staff(deputyA, `?report=1${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}${snapshot ? `&snapshot=${encodeURIComponent(snapshot)}` : ''}`);
        assert.equal(result.status, 200, result.text);
        assert.deepEqual(Object.keys(result.json).sort(), ['nextCursor', 'rows', 'snapshot', 'total']);
        snapshot = result.json.snapshot; total = result.json.total; cursor = result.json.nextCursor || '';
        pages.push(result.json.rows.length);
        all.push(...result.json.rows);
        assert.ok(pages.length < 20, 'the pages end');
      } while (cursor);
      return {all, total, pages, snapshot};
    };
    const everything = await collect(`&from=${since}&to=${day}`);
    assert.equal(everything.total, 1201, 'the visit the test started with plus the 1200');
    assert.equal(everything.all.length, 1201);
    assert.equal(new Set(everything.all.map((r) => r.id)).size, 1201, 'no visit twice, none missing');
    assert.ok(everything.pages.length >= 3 && everything.pages[0] <= 500, `pages ${everything.pages}`);
    for (let i = 1; i < everything.all.length; i++) assert.ok(everything.all[i - 1].createdAt >= everything.all[i].createdAt, 'newest first');
    const qrOnly = await collect('&source=qr');
    assert.ok(qrOnly.all.length > 0 && qrOnly.all.every((r) => r.source === 'qr') && qrOnly.total === qrOnly.all.length);
    const gateOnly = await collect('&source=gate');
    assert.equal(qrOnly.all.length + gateOnly.all.length, 1201);
    const entered = await collect('&basis=entered');
    assert.ok(entered.all.length > 0 && entered.all.every((r) => r.enteredAt) && entered.total === entered.all.length, 'by entry time only visits that entered');
    for (let i = 1; i < entered.all.length; i++) assert.ok(entered.all[i - 1].enteredAt >= entered.all[i].enteredAt);
    assert.equal((await collect('&from=2020-01-01&to=2020-01-31')).total, 0);
    // A visit that arrives while a report is being read does not move its pages.
    const first = (await staff(deputyA, `?report=1&from=${since}&to=${day}`)).json;
    assert.equal((await submit(form(tokenA, {phone: '0501212121'}))).status, 200);
    const rest = (await staff(deputyA, `?report=1&from=${since}&to=${day}&snapshot=${encodeURIComponent(first.snapshot)}&cursor=${encodeURIComponent(first.nextCursor)}`)).json;
    assert.equal(rest.total, first.total, 'the late visitor is outside this report');
    assert.ok(!rest.rows.some((r) => r.phone === '0501212121'));
    // Other schools, and nonsense.
    const b = (await staff(deputyB, `?report=1&from=${since}&to=${day}`)).json;
    assert.ok(b.rows.every((r) => !r.id.startsWith('rep-')), "school B's report has none of school A's visits");
    for (const query of ['&from=x', '&source=other', '&basis=other', '&snapshot=now', '&cursor=abc', "&cursor=2026-01-01T00:00:00.000Z|x'--", '&to=2026-02-30']) assert.equal((await staff(deputyA, `?report=1${query}`)).status, 400, query);
    await DB.prepare("DELETE FROM khotwa_visits WHERE id LIKE 'rep-%' OR phone='0501212121'").run();
  });
  await check('the Visitors screen lists up to 1000 and says when there are more', async () => {
    await DB.prepare("DELETE FROM khotwa_visits WHERE id LIKE 'many-%'").run();
    for (let start = 0; start < 1010; start += 300) {
      await DB.batch(Array.from({length: Math.min(300, 1010 - start)}, (_, k) => DB.prepare("INSERT INTO khotwa_visits(id,school_id,name,reason,created_at,source) VALUES(?,?,?,?,?,'qr')").bind(`many-${start + k}`, A.id, 'زائر', 'أخرى', new Date(Date.now() - (start + k)).toISOString())));
    }
    const list = (await staff(deputyA)).json;
    assert.equal(list.visits.length, 1000);
    assert.equal(list.truncated, true);
    await DB.prepare("DELETE FROM khotwa_visits WHERE id LIKE 'many-%'").run();
    assert.equal((await staff(deputyA)).json.truncated, false);
  });
  await check('the backup holds this school\'s visits and their history, and no other', async () => {
    const backup = (await staff(deputyA, '?backup=1')).json;
    assert.ok(backup.exportedAt && backup.visits.length >= 1 && backup.events.length >= 1);
    assert.ok(backup.visits.every((v) => 'id' in v && !('school_id' in v)));
    assert.ok(backup.events.every((e) => backup.visits.some((v) => v.id === e.visit_id)), 'every history line belongs to a visit in the file');
    assert.ok(!JSON.stringify(backup).includes('زائر المدرسة ب'));
  });

  // ---- Deleting a school ---------------------------------------------------------------------------------------------------------
  await check("deleting a school deletes its visitors (names and numbers are personal data), its link, and only those", async () => {
    const countFor = async (table, school) => (await one(`SELECT COUNT(*) n FROM ${table} WHERE school_id=?`, school.id)).n;
    await submit(form(tokenB, {phone: '0502020202'}));
    assert.ok((await countFor('khotwa_visits', B)) > 0 && (await countFor('khotwa_visit_events', B)) > 0 && (await countFor('khotwa_visitor_portals', B)) === 1);
    assert.ok((await countFor('khotwa_visits', A)) > 0);
    const code = 'SCH-B-TEST'; // the route compares an upper-case code
    await DB.prepare('UPDATE khotwa_schools SET code=? WHERE id=?').bind(code, B.id).run();
    await tenancy.runWithSchool({schoolId: B.id, role: 'main_admin', identity: 'test'}, () => tenancy.getTenantDb().prepare("UPDATE school_evidence SET file_key=''").run()); // no attachment storage in the test
    const deleted = await run(sessions.admin.default, '/api/admin', {method: 'POST', body: {op: 'delete-school', data: {schoolId: B.id, confirmCode: code}}});
    assert.equal(deleted.status, 200, deleted.text);
    for (const table of ['khotwa_visits', 'khotwa_visit_events', 'khotwa_visitor_portals']) assert.equal(await countFor(table, B), 0, `${table} of the deleted school`);
    assert.equal((await read(tokenB)).status, 404, 'its QR code no longer opens anything');
    assert.ok((await countFor('khotwa_visits', A)) > 0 && (await countFor('khotwa_visitor_portals', A)) === 1, "another school's visitors and link stay");
    assert.equal((await read(tokenA)).status, 200);
  });
  await check('no existing route changed behaviour', async () => {
    assert.equal((await harness.gate(sessions.parent.a, '/api/visitors')).allowed, false, 'the parent is still kept out of the old visitors route');
    assert.equal((await harness.gate(sessions.manager.a, '/api/visits')).allowed, false);
    assert.equal((await harness.gate('', '/api/data')).allowed, false, 'everything else still needs a session');
    assert.equal((await harness.gate('', '/api/visit/other')).allowed, false, 'only the exact public paths are open');
    assert.equal((await harness.gate('', '/api/visits')).allowed, false);
    assert.equal((await harness.gate('', '/visit/x')).allowed, false);
    assert.equal((await harness.gate('', '/visit', {method: 'POST'})).allowed, false, 'the page is for reading');
    assert.equal((await harness.gate('', '/api/visit', {method: 'DELETE'})).allowed, false);
    assert.equal((await harness.gate('', '/api/visit', {method: 'PUT'})).allowed, false);
    assert.equal((await harness.gate('', '/visit')).allowed, true);
  });
} finally {
  await harness.close();
}

// ---- 3. The screens and the page are wired in (static checks; the behaviour above is what they call) ----------------------------
const source = (file) => fs.readFileSync(file, 'utf8');
await check('the public side never reads school records', () => {
  const publicRoute = source('app/api/visit/route.ts').replace(/\/\/.*$/gm, '');
  assert.ok(!/getTenantDb|school-tenancy|chatgpt-auth|students|khotwa_accounts|khotwa_parent/.test(publicRoute), 'the public route touches no school or account data');
  assert.ok(/trustedBrowserOrigin\(req, E\.KHOTWA_PUBLIC_ORIGINS\)/.test(publicRoute), 'and a missing origin is not accepted');
  assert.ok(/website/.test(publicRoute) && /allowed\(/.test(publicRoute));
  const page = source('app/visit/page.tsx'), formSource = source('app/visit/visit-form.tsx');
  assert.match(page, /robots:\s*\{index: false, follow: false\}/, 'not for search engines');
  assert.match(page, /referrer: 'no-referrer'/, 'the secret link is not passed on to other sites');
  assert.ok(!/chatgpt-auth|requireChatGPTUser|getKhotwaAccess/.test(page + formSource), 'the page needs no account');
  assert.ok(!/\b(confirm|alert|prompt)\(/.test(formSource.replace(/window\.scrollTo/g, '')), 'no native pop-ups');
  assert.match(formSource, /name.*vp-website|vp-website/s, 'the hidden field is there');
  assert.match(formSource, /aria-hidden="true"/);
  assert.match(formSource, /VISIT_REASONS_EN/, 'English for visitors who read English');
  assert.match(formSource, /dir=\{en \? 'ltr' : 'rtl'\}/);
});
await check('the gateway opens exactly the form and its route', () => {
  const gateway = source('lib/standalone-auth.ts');
  assert.match(gateway, /path==='\/visit'&&request\.method==='GET'\|\|path==='\/api\/visit'&&\(request\.method==='GET'\|\|request\.method==='POST'\)/);
});
await check('the Visitors screen and the report use the school\'s own routes', () => {
  const panel = source('app/visitors-panel.tsx'), counts = source('app/notification-counts.ts'), report = source('app/period-report-panel.tsx');
  assert.ok(!/api\/visitors/.test(panel) && /api\/visits/.test(panel));
  assert.match(counts, /api\/visits\?count=1/);
  assert.match(report, /visits\?'visits':'messages'/);
  assert.match(panel, /portal-enable/);
  assert.match(panel, /portal-rotate/);
  assert.match(panel, /portal-disable/);
  assert.ok(!/window\.confirm|\bconfirm\(/.test(panel), 'replacing or switching off the link asks inside the page, not with a pop-up');
});
await check('the old visitors route is still there, untouched', () => {
  assert.ok(fs.existsSync('app/api/visitors/route.ts'));
  assert.match(source('app/api/visitors/route.ts'), /VISITOR_PORTAL_URL/);
});

console.log(`Visitor portal passed: rules, public form (links, origin, robots, floods, duplicates), Student Affairs flow (steps, notes, matching, history, revisions), school isolation, report pages, backup, school deletion, wiring (${checks} checks).`);
