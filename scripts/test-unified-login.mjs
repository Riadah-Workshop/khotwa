// One sign-in page for everybody, and the gateway page behind it.
//
// The page asks for a username (e-mail) or a mobile number and a password, and names no role: the details typed decide which account opens.
// When the same details open more than one account, nothing opens yet: the gateway page (/gateway) lists them, and a small "Switch page" link
// moves between them later without the password. Everything here goes through the real gateway on a real database (the shared school harness).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHarness, ORIGIN, PASSWORD} from './support/school-harness.mjs';
import {hasPortalMarker, PORTAL_MARKER_COOKIE} from '../lib/portal-switch.ts';

const SESSION = '__Host-khotwa_session';
const PORTALS = '__Host-khotwa_portals';
const ROLE_WORDS = /System Admin|Administrator|Student Affairs|School Manager|Parent Portal|Cafeteria|Fushati|مدير النظام|وكيل شؤون|بوابة ولي الأمر|فسحتي|مدير المدرسة|موظف المقصف|الوكلاء/i;

const harness = await createHarness();
try {
  const {DB, env, gateway, phones, addFushati} = harness;
  const run = (request) => gateway.handleKhotwaAuthentication(request, env);
  const get = (path, cookie) => run(new Request(ORIGIN + path, {headers: cookie ? {cookie} : {}}));
  const send = (path, fields, {cookie, headers = {}} = {}) => run(new Request(ORIGIN + path, {method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? {cookie} : {}), ...headers}, body: new URLSearchParams(fields).toString()}));
  const setCookies = (result) => result.response.headers.getSetCookie();
  const cookieOf = (result, name) => { const pair = setCookies(result).find((value) => value.startsWith(name + '='))?.split(';')[0]; return pair && !pair.endsWith('=') ? pair : null; };
  const cleared = (result, name) => setCookies(result).some((value) => value.startsWith(name + '=;') && /Max-Age=0/.test(value));
  const jar = (...cookies) => cookies.filter(Boolean).join('; ');
  const roleOf = async (cookie) => (await get('/api/inbox', cookie)).request?.headers.get('oai-authenticated-user-role') || null;
  const location = (result) => result.response.headers.get('location');
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;

  // ---- 1. One page, no role names, no links to other pages ------------------------------------------------------------
  const pageOf = async (path) => {
    const result = await get(path);
    assert.equal(result.response.status, 200, path);
    return result.response.text();
  };
  const main = await pageOf('/login');
  assert.match(main, /name="identifier"/);
  assert.match(main, /name="password"/);
  assert.match(main, /action="\/login"/);
  assert.equal((main.match(/<form\b/g) || []).length, 1, 'one form');
  assert.equal((main.match(/<input\b(?![^>]*type="(?:hidden|checkbox)")/g) || []).length, 2, 'two boxes a person fills: the username or mobile, and the password');
  assert.equal((main.match(/<input\b[^>]*type="checkbox"/g) || []).length, 1, 'one optional tick box: keep me signed in');
  // The language switch, «forgot your password» and the two public pages (privacy policy, terms of use). None names a role or leads to
  // another sign-in page.
  const hrefs = [...main.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.deepEqual(hrefs.sort(), ['/forgot-password', '/login?lang=en', '/privacy', '/terms'], 'no link to any other sign-in page; only the language switch, the forgot-password page and the privacy policy and terms');
  assert.doesNotMatch(main.replace(/<style>[\s\S]*?<\/style>/, ''), ROLE_WORDS, 'no role is named');
  for (const old of ['/admin-login', '/manager-login', '/parent-login', '/fushati-admin-login', '/fushati-agent-login', '/signin-with-chatgpt']) {
    assert.equal(await pageOf(old), main, `${old} shows the very same page`);
  }
  const english = await pageOf('/login?lang=en');
  assert.match(english, /Username or mobile number/);
  assert.match(english, /Sign in/);
  assert.doesNotMatch(english.replace(/<style>[\s\S]*?<\/style>/, ''), ROLE_WORDS);
  assert.equal(await pageOf('/admin-login?lang=en'), english, 'the English page is the same on the old addresses');
  assert.match(await pageOf('/login?return_to=%2Fstudents'), /name="return_to" value="\/students"/, 'the page asked for is kept');

  // ---- 2. The details decide the account, whichever way they are written ----------------------------------------------
  const signIn = async (identifier, extra = {}) => send('/login', {identifier, password: PASSWORD, ...extra});
  const expectIn = async (identifier, role, where, extra) => {
    const result = await signIn(identifier, extra);
    assert.equal(result.response.status, 303, `${identifier} signs in`);
    assert.equal(location(result), where, `${identifier} opens ${where}`);
    const session = cookieOf(result, SESSION);
    assert.ok(session, `${identifier} gets a session`);
    assert.equal(await roleOf(session), role, `${identifier} is a ${role}`);
    assert.equal(cookieOf(result, PORTALS), null, 'one account: no gateway list');
    return session;
  };
  await expectIn('deputy-a@example.com', 'deputy', '/');
  await expectIn('  Deputy-A@Example.com ', 'deputy', '/', {});
  await expectIn('manager-a@example.com', 'manager', '/manager');
  await expectIn('admin@example.com', 'main_admin', '/admin');
  await expectIn('fushati-admin@example.com', 'fushati_admin', '/fushati/admin');
  const parentIntl = '+966' + phones.a.slice(1);
  const arabicDigits = phones.a.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  for (const written of [phones.a, parentIntl, '966' + phones.a.slice(1), arabicDigits, phones.a.slice(0, 4) + ' ' + phones.a.slice(4)]) await expectIn(written, 'parent', '/parent');
  for (const written of ['0512345678', '+966512345678', '966512345678', '٠٥١٢٣٤٥٦٧٨', '0512 345 678']) await expectIn(written, 'fushati_agent', '/fushati/agent');
  // The old pages' field names are still understood (older forms and scripts).
  assert.equal(location(await send('/admin-login', {email: 'admin@example.com', password: PASSWORD})), '/admin');
  assert.equal(location(await send('/parent-login', {phone: phones.a, password: PASSWORD})), '/parent');
  assert.equal(location(await send('/fushati-agent-login', {identifier: '0512345678', password: PASSWORD})), '/fushati/agent');
  // An old address does not decide the account: the details do.
  assert.equal(location(await send('/parent-login', {email: 'manager-a@example.com', password: PASSWORD})), '/manager');

  // ---- 3. Where a person lands -----------------------------------------------------------------------------------------
  for (const [who, returnTo, where] of [
    ['deputy-a@example.com', '/students?x=1', '/students?x=1'],
    ['deputy-a@example.com', '/admin', '/'],
    ['deputy-a@example.com', '/manager', '/'],
    ['manager-a@example.com', '/', '/manager'],
    ['manager-a@example.com', '/admin', '/manager'],
    ['admin@example.com', '/', '/admin'],
    ['admin@example.com', '/admin/schools', '/admin/schools'],
    ['admin@example.com', '/students', '/admin'],
    [phones.a, '/students', '/parent'],
    ['0512345678', '/admin', '/fushati/agent'],
    ['deputy-a@example.com', '//evil.example', '/'],
    ['deputy-a@example.com', 'https://evil.example/', '/'],
    ['deputy-a@example.com', '/login', '/'],
    ['deputy-a@example.com', '/gateway', '/']
  ]) {
    const result = await signIn(who, {return_to: returnTo});
    assert.equal(location(result), where, `${who} asked for ${returnTo}`);
  }
  assert.match(location(await get('/admin')), /^\/login\?return_to=%2Fadmin$/, 'a signed-out visitor of any page goes to the one sign-in page');
  assert.match(location(await get('/parent')), /^\/login\?/);
  assert.match(location(await get('/fushati/agent')), /^\/login\?/);

  // ---- 4. Wrong details all look the same, and nothing is opened ---------------------------------------------------------
  const seen = new Set();
  for (const [identifier, password] of [['deputy-a@example.com', 'nope'], ['nobody@example.com', PASSWORD], ['', PASSWORD], ['0500000000', PASSWORD], ['admin@example.com', 'nope'], [phones.b, 'nope'], ['0512345678', 'nope']]) {
    const result = await send('/login', {identifier, password});
    assert.equal(result.response.status, 401, `${identifier || '(empty)'} refused`);
    assert.equal(cookieOf(result, SESSION), null);
    seen.add(await result.response.text());
  }
  assert.equal(seen.size, 1, 'a wrong password, an unknown name and an empty box answer with the same page');
  await DB.prepare('UPDATE khotwa_accounts SET active=0 WHERE id=?').bind('deputy-b').run();
  assert.equal((await send('/login', {identifier: 'deputy-b@example.com', password: PASSWORD})).response.status, 401, 'a switched-off account cannot sign in');
  await DB.prepare('UPDATE khotwa_accounts SET active=1 WHERE id=?').bind('deputy-b').run();
  assert.equal((await send('/login', {identifier: 'deputy-b@example.com', password: PASSWORD})).response.status, 303);
  assert.equal((await send('/login', {identifier: 'x@example.com', password: PASSWORD}, {headers: {origin: 'https://attack.example'}})).response.status, 403, 'a form from another site is refused');
  assert.equal((await send('/login', {identifier: 'deputy-a@example.com', password: PASSWORD}, {headers: {'content-type': 'application/json'}})).response.status, 400);
  assert.equal((await get('/login', null)).response.status, 200);
  assert.equal((await run(new Request(ORIGIN + '/login', {method: 'PUT'}))).response.status, 405);

  // ---- 5. One counter for one person, whatever the address or the way the number is written ------------------------------
  await DB.prepare('DELETE FROM khotwa_login_limits').run();
  for (let i = 0; i < 6; i++) await send(['/parent-login', '/login', '/login'][i % 3], {identifier: i % 2 ? phones.b : '+966' + phones.b.slice(1), password: 'wrong-' + i});
  assert.equal((await send('/login', {identifier: phones.b, password: PASSWORD})).response.status, 401, 'after repeated failures the right password is refused for a while, on every address');
  assert.equal((await send('/admin-login', {phone: '966' + phones.b.slice(1), password: PASSWORD})).response.status, 401, 'also through an old address and another way of writing the number');
  assert.deepEqual((await rows('SELECT id FROM khotwa_login_limits')).map((r) => r.id), ['login:' + phones.b], 'a single counter');
  assert.equal((await send('/login', {identifier: phones.a, password: PASSWORD})).response.status, 303, 'somebody else is not affected');
  await DB.prepare('DELETE FROM khotwa_login_limits').run();
  assert.equal((await send('/login', {identifier: phones.b, password: PASSWORD})).response.status, 303);

  // ---- 6. Details that open two accounts: the gateway page asks -----------------------------------------------------------
  // A parent who is also a cafeteria agent, with the same mobile number and the same password.
  const agentId = 'f0000000-0000-4000-8000-0000000000aa';
  await addFushati(agentId, 'both-agent@example.com', 'fushati_agent', 'phone:+966' + phones.a.slice(1));
  const both = await signIn(phones.a, {return_to: '/'});
  assert.equal(both.response.status, 303);
  assert.equal(location(both), '/gateway', 'nothing opens yet: the person is asked');
  const portalsCookie = cookieOf(both, PORTALS);
  assert.ok(portalsCookie);
  assert.ok(setCookies(both).find((value) => value.startsWith(PORTALS + '=')).includes('HttpOnly'), 'the list cannot be read by the page');
  const markerRaw = setCookies(both).find((value) => value.startsWith(PORTAL_MARKER_COOKIE + '='));
  assert.ok(markerRaw && !/HttpOnly/i.test(markerRaw) && /Secure/.test(markerRaw), 'the marker is readable by the Switch link, and holds no secret');
  assert.equal(markerRaw.split(';')[0], PORTAL_MARKER_COOKIE + '=1');
  assert.equal(cookieOf(both, SESSION), null, 'no session is started before a page is chosen');
  assert.ok(cleared(both, SESSION), 'an older session is ended');
  assert.equal(await roleOf(portalsCookie), null, 'the list is not a session');
  assert.match(location(await get('/', jar(portalsCookie))), /^\/login/, 'without a chosen page nothing opens');
  const marker = markerRaw.split(';')[0];

  const chooser = await get('/gateway', jar(portalsCookie, marker));
  assert.equal(chooser.response.status, 200);
  const chooserHtml = await chooser.response.text();
  assert.equal((chooserHtml.match(/<button\b/g) || []).length, 2, 'one button per account');
  assert.match(chooserHtml, /ولي الأمر/);
  assert.match(chooserHtml, /موظف المقصف/);
  assert.match(chooserHtml, /•••\d{3}/, 'the number is masked');
  assert.doesNotMatch(chooserHtml, new RegExp(phones.a), 'the full number is not shown');
  assert.doesNotMatch(chooserHtml, /password|hash/i);
  const englishChooser = await (await get('/gateway?lang=en', portalsCookie)).response.text();
  assert.match(englishChooser, /Parent/);
  assert.match(englishChooser, /Cafeteria agent/);
  const indexOf = (html, label) => Number(new RegExp(`value="(\\d+)" class="portal"><b>${label}`).exec(html)?.[1]);
  const parentIndex = indexOf(chooserHtml, 'ولي الأمر'), agentIndex = indexOf(chooserHtml, 'موظف المقصف');
  assert.ok(Number.isInteger(parentIndex) && Number.isInteger(agentIndex) && parentIndex !== agentIndex);

  // A wrong choice opens nothing.
  const wrongPick = await send('/gateway', {pick: '9'}, {cookie: portalsCookie});
  assert.equal(wrongPick.response.status, 400);
  assert.equal(cookieOf(wrongPick, SESSION), null);
  assert.equal((await send('/gateway', {}, {cookie: portalsCookie})).response.status, 400);
  assert.equal((await send('/gateway', {pick: '0'}, {cookie: portalsCookie, headers: {origin: 'https://attack.example'}})).response.status, 403, 'a form from another site cannot choose');
  assert.equal((await send('/gateway', {pick: '0'}, {cookie: portalsCookie, headers: {'content-type': 'application/json'}})).response.status, 400);
  assert.equal((await send('/gateway', {pick: '0'})).response.status, 303, 'nothing to choose from without the list');
  assert.match(location(await send('/gateway', {pick: '0'})), /^\/login/);

  // Choosing starts that account's session.
  const asAgent = await send('/gateway', {pick: String(agentIndex), return_to: '/admin'}, {cookie: portalsCookie});
  assert.equal(asAgent.response.status, 303);
  assert.equal(location(asAgent), '/fushati/agent', 'the page asked for is used only when this account may open it');
  const agentSession = cookieOf(asAgent, SESSION);
  assert.equal(await roleOf(agentSession), 'fushati_agent');
  const listAfter = cookieOf(asAgent, PORTALS);
  assert.ok(listAfter && cookieOf(asAgent, PORTAL_MARKER_COOKIE) === marker, 'the list stays, so the person can switch');
  // ...and the Switch link goes back, to the other account, without the password.
  const asParent = await send('/gateway', {pick: String(parentIndex)}, {cookie: jar(agentSession, listAfter)});
  assert.equal(location(asParent), '/parent');
  assert.equal(await roleOf(cookieOf(asParent, SESSION)), 'parent');
  assert.equal(await roleOf(agentSession), 'fushati_agent', 'the other session is still valid until it ends');
  const stampRoles = (await rows("SELECT role FROM khotwa_login_stamps WHERE account_key IN (?,?)", agentId, 'parent:' + phones.a)).map((r) => r.role);
  assert.ok(stampRoles.includes('fushati_agent') && stampRoles.includes('parent'), 'each account that is started leaves its sign-in stamp');

  // The list and the session cannot stand in for each other, and a changed list is worthless.
  assert.match(location(await get('/gateway', agentSession)), /^\/login/, 'a session is not a list');
  assert.equal(await roleOf(SESSION + '=' + portalsCookie.split('=')[1]), null, 'a list in the session cookie is not a session');
  const tampered = portalsCookie.slice(0, -3) + (portalsCookie.endsWith('AAA') ? 'BBB' : 'AAA');
  assert.match(location(await get('/gateway', tampered)), /^\/login/, 'a changed list is refused');
  assert.match(location(await get('/gateway')), /^\/login/);

  // Each entry is checked again when it is used: a changed password or a switched-off account is not offered.
  await DB.prepare('UPDATE khotwa_parent_identities SET session_version=session_version+1 WHERE phone=?').bind(phones.a).run();
  const afterChange = await (await get('/gateway', jar(portalsCookie, marker))).response.text();
  assert.equal((afterChange.match(/<button\b/g) || []).length, 1, 'the account whose password changed is no longer offered');
  assert.match(afterChange, /موظف المقصف/);
  const refused = await send('/gateway', {pick: String(parentIndex)}, {cookie: portalsCookie});
  assert.equal(refused.response.status, 400, 'and cannot be chosen');
  assert.equal(cookieOf(refused, SESSION), null);
  const last = await send('/gateway', {pick: String(agentIndex)}, {cookie: portalsCookie});
  assert.equal(location(last), '/fushati/agent');
  assert.ok(cleared(last, PORTALS) && cleared(last, PORTAL_MARKER_COOKIE), 'with nothing left to choose, the list and the Switch link go');
  // A switched-off account is not offered either, and with a single account left the sign-in opens it at once.
  await DB.prepare('UPDATE khotwa_parent_identities SET session_version=session_version-1 WHERE phone=?').bind(phones.a).run();
  await DB.prepare('UPDATE fushati_users SET active=0 WHERE id=?').bind(agentId).run();
  assert.equal(location(await send('/login', {identifier: phones.a, password: PASSWORD})), '/parent', 'with one account left the page opens at once');
  const onlyParent = await (await get('/gateway', portalsCookie)).response.text();
  assert.equal((onlyParent.match(/<button\b/g) || []).length, 1, 'the switched-off account is not offered');
  assert.match(onlyParent, /ولي الأمر/);
  await DB.prepare('UPDATE khotwa_parent_identities SET session_version=session_version+1 WHERE phone=?').bind(phones.a).run();
  const empty = await get('/gateway', portalsCookie);
  assert.equal(empty.response.status, 303, 'nothing valid left: back to the sign-in page');
  assert.ok(cleared(empty, PORTALS));
  await DB.prepare('UPDATE khotwa_parent_identities SET session_version=session_version-1 WHERE phone=?').bind(phones.a).run();
  await DB.prepare('UPDATE fushati_users SET active=1 WHERE id=?').bind(agentId).run();

  // A later sign-in with a single account removes an old list; signing out removes everything.
  const again = await send('/login', {identifier: 'deputy-a@example.com', password: PASSWORD}, {cookie: jar(portalsCookie, marker)});
  assert.equal(location(again), '/');
  assert.ok(cleared(again, PORTALS) && cleared(again, PORTAL_MARKER_COOKIE), 'an old list does not outlive a plain sign-in');
  const out = await get('/logout', jar(agentSession, portalsCookie, marker));
  assert.equal(out.response.status, 303);
  assert.ok(cleared(out, PORTALS) && cleared(out, PORTAL_MARKER_COOKIE), 'signing out removes the list and the Switch link');
  assert.match(setCookies(out).join('\n'), /__Host-khotwa_session=; .*Max-Age=0/);

  // The administrator's own e-mail used for a school account too: the same details open two accounts, so the gateway page asks.
  const [{password_hash: deputyHash}] = await rows("SELECT password_hash FROM khotwa_accounts WHERE id='deputy-a'");
  await DB.prepare("INSERT INTO khotwa_accounts(id,school_id,email,full_name,role,password_hash,active,session_version,created_at,activated_at) VALUES('admin-twin','default','admin@example.com','Twin','deputy',?,1,1,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')").bind(deputyHash).run();
  const twin = await signIn('admin@example.com');
  assert.equal(location(twin), '/gateway');
  const twinHtml = await (await get('/gateway', cookieOf(twin, PORTALS))).response.text();
  assert.match(twinHtml, /مدير النظام/);
  assert.match(twinHtml, /وكيل شؤون الطلاب/);
  await DB.prepare("DELETE FROM khotwa_accounts WHERE id='admin-twin'").run();

  // ---- 7. The Switch link ----------------------------------------------------------------------------------------------------
  assert.equal(PORTAL_MARKER_COOKIE, 'khotwa_portals');
  assert.equal(hasPortalMarker('khotwa_portals=1'), true);
  assert.equal(hasPortalMarker('a=1; khotwa_portals=1; b=2'), true);
  assert.equal(hasPortalMarker('khotwa_portals=0'), false);
  assert.equal(hasPortalMarker('x_khotwa_portals=1'), false, 'only the exact cookie');
  assert.equal(hasPortalMarker(''), false);
  const link = fs.readFileSync('app/portal-switch.tsx', 'utf8');
  assert.match(link, /href="\/gateway"/);
  assert.match(link, /useSyncExternalStore/, 'read in the browser without a state change inside an effect');
  assert.match(fs.readFileSync('app/layout.tsx', 'utf8'), /<PortalSwitch\/>/, 'the link is in the page layout, so every page has it');
  assert.match(fs.readFileSync('app/portal-switch.css', 'utf8'), /@media print[\s\S]*display: none/, 'never printed');

  console.log('Unified login passed: one page with no role names, the details decide the account, landing pages, one failure counter, the gateway page for details that open several accounts, re-checking on choice, and the Switch link.');
} finally {
  await harness.close();
}
