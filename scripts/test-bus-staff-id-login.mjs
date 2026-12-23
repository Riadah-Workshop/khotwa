// Drivers and escorts without an e-mail (drizzle/0056_bus_staff_id_login.sql, lib/bus-staff.ts, lib/standalone-auth.ts, docs/SCHOOL-BUS.md), through the real gateway, the real routes
// and a real database.
//   1. The number: national ID (1…) or residence number (2…), ten digits, written in either script; nothing else
//   2. Making the account: Student Affairs, the operator and the administrator; typed or made password; no e-mail, no invitation, active at once
//   3. Signing in with the number: the right school, the right role; wrong password, switched off, other kinds of account stay as they were
//   4. A new password: only the maker's side, every session ends, the lock is lifted, the e-mail accounts are left alone
//   5. The number stays hidden: lists show the last four digits, «حسابي» has no e-mail, the log keeps no number
//   6. The administrator's console: list, lock flag, no access link, deleting by the number
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import {PASSWORD, busStaffId, createHarness} from './support/school-harness.mjs';
import {busLoginEmail, busLoginIdentifier, isBusLoginEmail, maskBusLogin, maskBusLoginEmail} from '../lib/bus-rules.ts';
import {staffLockKeys} from '../lib/login-lock.ts';
import {requestPasswordReset} from '../lib/password-reset.ts';

let checks = 0;
const check = runner(() => { checks += 1; }, {named: true});
const quiet = async (fn) => { const log = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = log; } };

const ID_A = '1098765432', ID_B = '2098765431', ID_C = '1098765430', ID_D = '2098765439';
const GOOD = 'Orchard-Tractor-4471-sky';

await check('the number: ten digits, 1 for a national ID and 2 for a residence number, in either script', async () => {
  for (const [typed, stored] of [['1098765432', 'iqama:1098765432'], ['2098765431', 'iqama:2098765431'], [' 1098 765-432 ', 'iqama:1098765432'], ['١٠٩٨٧٦٥٤٣٢', 'iqama:1098765432'], ['۲۰۹۸۷۶۵۴۳۱', 'iqama:2098765431']]) {
    assert.equal(busLoginIdentifier(typed), stored, `${typed} is a sign-in number`);
  }
  for (const typed of ['0598765432', '+966598765432', '3098765432', '109876543', '10987654321', 'a@example.com', '', '1098765432x', 1098765432, null, undefined, {}]) {
    assert.equal(busLoginIdentifier(typed), null, `${String(typed)} is not`);
  }
  assert.equal(busLoginEmail('iqama:1098765432'), 'bus:1098765432');
  assert.ok(isBusLoginEmail('bus:1098765432') && !isBusLoginEmail('bus:109876543') && !isBusLoginEmail('a@bus.example.com') && !isBusLoginEmail(null), 'the stand-in is recognised and a real address is not');
  assert.ok(!'bus:1098765432'.includes('@'), 'the stand-in is not an e-mail address');
  assert.equal(maskBusLogin('iqama:1098765432'), '\u2022\u2022\u2022\u2022\u2022\u20225432');
  assert.equal(maskBusLogin(''), '', 'an account with an e-mail has nothing to mask');
  assert.equal(maskBusLoginEmail('bus:1098765432'), 'bus:\u2022\u2022\u2022\u2022\u2022\u20225432');
  assert.equal(maskBusLoginEmail('someone@example.com'), 'someone@example.com');
  assert.deepEqual(staffLockKeys('bus:1098765432'), ['login:iqama:1098765432'], 'the lock is on what the person types');
  assert.deepEqual(staffLockKeys('Someone@Example.com'), ['login:someone@example.com'], 'an e-mail account keeps its own lock');
});

const harness = await createHarness({bus: true});
try {
  const {sessions, serve, DB, schoolByKey, gateway, env} = harness;
  const A = schoolByKey.a, B = schoolByKey.b;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const one = async (sql, ...params) => (await rows(sql, ...params))[0];
  const call = async (cookie, pathname, {method = 'GET', body} = {}) => {
    const response = await serve(cookie, pathname, {method, body});
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return {status: response.status, json, text, location: response.headers.get('location')};
  };
  const staff = (cookie, body) => quiet(() => call(cookie, '/api/bus-staff', {method: 'POST', body}));
  const bus = (cookie, body) => quiet(() => call(cookie, '/api/bus', {method: 'POST', body}));
  const admin = (op, data, cookie = sessions.admin.default) => quiet(() => call(cookie, '/api/admin', {method: 'POST', body: {op, data}}));
  const profile = (cookie, body) => quiet(() => call(cookie, '/api/account/profile', body ? {method: 'POST', body} : {}));
  const form = (payload) => new Request('https://khotwa-test.example.com/login', {method: 'POST', headers: {origin: 'https://khotwa-test.example.com', 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(payload).toString()});
  /** Sign in at the one page; the session cookie, or null with the refusal's status. */
  const signIn = async (identifier, password) => {
    const result = await quiet(() => gateway.handleKhotwaAuthentication(form({identifier, password}), env));
    const cookie = result.response?.headers.get('set-cookie');
    const ok = result.response?.status === 303 && cookie && !cookie.startsWith('__Host-khotwa_session=;');
    return {cookie: ok ? cookie.split(';')[0] : null, status: result.response?.status, location: result.response?.headers.get('location')};
  };
  const accountOf = (id) => one('SELECT a.email, a.active, a.activated_at, a.password_set_at, a.password_hash, a.invitation_status, a.session_version, b.kind, b.school_id, b.login_identifier, b.granted_by FROM khotwa_accounts a JOIN khotwa_bus_accounts b ON b.account_id = a.id WHERE a.id = ?', id);
  const mails = async (id) => (await one('SELECT COUNT(*) AS n FROM khotwa_deputy_invites WHERE account_id = ?', id)).n;
  const operatorA = busStaffId(A, 'operator'), driverA = busStaffId(A, 'driver'), operatorB = busStaffId(B, 'operator');
  let driverId = '', escortId = '', residentId = '';

  await check('Student Affairs makes a driver with a number and a typed password: no e-mail, no invitation, active at once', async () => {
    const made = await staff(sessions.deputy.a, {op: 'create', kind: 'driver', fullName: 'سائق بالهوية', identifier: ID_A, password: GOOD});
    assert.equal(made.status, 200, made.text);
    driverId = made.json.id;
    assert.equal(made.json.generatedPassword, undefined, 'a password the maker typed is not sent back');
    assert.ok(!made.text.includes(GOOD) && !made.text.includes(ID_A), 'the answer holds neither the password nor the number');
    const row = await accountOf(driverId);
    assert.equal(row.email, 'bus:' + ID_A, 'the e-mail column holds the stand-in');
    assert.equal(row.login_identifier, 'iqama:' + ID_A);
    assert.deepEqual([row.kind, row.school_id, row.active, row.granted_by, row.invitation_status], ['driver', A.id, 1, 'school', 'legacy']);
    assert.ok(row.activated_at && row.password_set_at, 'it is active from the start: there is no link to follow');
    assert.match(row.password_hash, /^pbkdf2-sha256\$/, 'the password is kept hashed');
    assert.ok(!row.password_hash.includes(GOOD));
    assert.equal(await mails(driverId), 0, 'no invitation was made');
  });

  await check('the person signs in with the number, in any way it is written, and opens the bus page as a driver of the right school', async () => {
    for (const typed of [ID_A, ` ${ID_A.slice(0, 4)} ${ID_A.slice(4)} `, '١٠٩٨٧٦٥٤٣٢']) {
      const result = await signIn(typed, GOOD);
      assert.ok(result.cookie, `${typed} signs in (${result.status})`);
      assert.equal(result.location, '/bus');
    }
    const session = (await signIn(ID_A, GOOD)).cookie;
    const home = await call(session, '/api/bus');
    assert.equal(home.status, 200, home.text);
    assert.equal(home.json.me.kind, 'driver');
    assert.equal(home.json.me.name, 'سائق بالهوية');
    assert.ok(!home.text.includes(ID_A) && !home.text.includes(GOOD), 'the page data holds no number and no password');
    assert.equal((await one('SELECT first_login_at FROM khotwa_accounts WHERE id = ?', driverId)).first_login_at !== null, true, 'the first sign-in is stamped');
    assert.equal(await mails(driverId), 0, 'signing in sends nothing');
    assert.equal((await call(session, '/api/data')).status, 403, 'a driver reaches the bus and nothing else');
  });

  await check('a wrong password, a wrong number, a number of another kind, a phone number: refused, and the e-mail accounts are as they were', async () => {
    assert.equal((await signIn(ID_A, GOOD + 'x')).cookie, null);
    assert.equal((await signIn(ID_A, PASSWORD)).cookie, null, 'the school password of other accounts is not this one');
    assert.equal((await signIn(ID_C, GOOD)).cookie, null, 'a number nobody has');
    assert.equal((await signIn('0598765432', GOOD)).cookie, null, 'a mobile number is not a bus number');
    assert.equal((await signIn('bus:' + ID_A, GOOD)).cookie, null, 'the stand-in is not typed');
    assert.ok((await signIn('bus-driver-a@example.com', PASSWORD)).cookie, 'a driver with an e-mail still signs in with it');
    assert.ok((await signIn('deputy-a@example.com', PASSWORD)).cookie, 'Student Affairs too');
  });

  await check('the operator makes an escort with a password made by the system, shown once', async () => {
    const made = await bus(sessions.bus.operator.a, {op: 'create-staff', kind: 'escort', fullName: 'مرافق بالإقامة', identifier: ID_B});
    assert.equal(made.status, 200, made.text);
    escortId = made.json.id;
    const password = made.json.generatedPassword;
    assert.equal(typeof password, 'string');
    assert.ok(password.length >= 12 && /^[\x20-\x7e]+$/.test(password), 'a password that the password rules accept');
    assert.deepEqual((await accountOf(escortId)).granted_by, 'operator');
    const result = await signIn(ID_B, password);
    assert.ok(result.cookie, 'the escort signs in with it');
    assert.equal((await call(result.cookie, '/api/bus')).json.me.kind, 'escort');
    const home = await call(sessions.bus.operator.a, '/api/bus');
    assert.ok(!home.text.includes(password) && !home.text.includes(ID_B), 'nothing in the operator\'s page data keeps either');
    const listed = home.json.staff.find((member) => member.accountId === escortId);
    assert.equal(listed.loginId, '\u2022\u2022\u2022\u2022\u2022\u20225431', 'only the last four digits are listed');
    assert.equal(home.json.staff.find((member) => member.accountId === driverA).loginId, '', 'an e-mail account has none');
  });

  await check('the rules: the operator is made with an e-mail, a bad number or password is refused with the reason, one number is one account', async () => {
    const make = (body, cookie = sessions.deputy.a) => staff(cookie, {op: 'create', fullName: 'اسم صحيح طويل', ...body});
    assert.equal((await make({kind: 'operator', identifier: ID_C, password: GOOD})).json.problem, 'bad_input', 'the manager keeps the e-mail and the invitation');
    assert.equal((await bus(sessions.bus.operator.a, {op: 'create-staff', kind: 'operator', fullName: 'مشغل آخر تماما', identifier: ID_C})).status, 403, 'and the operator makes no operator');
    for (const bad of ['0598765430', '3098765430', '12345', 'abc', '10987654301']) assert.equal((await make({kind: 'driver', identifier: bad, password: GOOD})).json.problem, 'bad_id', bad);
    assert.equal((await make({kind: 'driver', identifier: ID_A, password: GOOD})).json.problem, 'id_taken', 'the same number twice');
    assert.equal((await make({kind: 'escort', identifier: '١٠٩٨٧٦٥٤٣٢', password: GOOD})).status, 409, 'written in the other script it is the same number');
    assert.equal((await make({kind: 'escort', identifier: ID_A, password: GOOD}, sessions.deputy.b)).json.problem, 'id_taken', 'and in another school');
    for (const [password, why] of [['short1!', 'too short'], ['aaaaaaaaaaaaaaaa', 'one letter'], ['abcdefghijklmnop', 'a run'], [`xx${ID_C}-Gate-Piano`, 'holds the number'], ['كلمة-سر-عربية-طويلة', 'not English characters']]) {
      const refused = await make({kind: 'driver', identifier: ID_C, password});
      assert.equal(refused.status, 400, why);
      assert.equal(refused.json.problem, 'password', why);
      assert.ok(refused.json.error && refused.json.error !== 'كلمة السر لا تحقق الشروط', `${why}: the answer says which rule`);
    }
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_accounts WHERE login_identifier = ?', 'iqama:' + ID_C), undefined, 'nothing was made by the refusals');
    assert.equal((await make({kind: 'driver', fullName: 'س', identifier: ID_C, password: GOOD})).json.problem, 'name');
    assert.equal((await make({kind: 'pilot', identifier: ID_C, password: GOOD})).status, 400);
    assert.equal((await make({kind: 'driver', identifier: ID_C, password: GOOD}, sessions.bus.driver.a)).status, 403, 'a driver makes nobody');
    // The school's other side is not touched.
    const other = await make({kind: 'driver', identifier: ID_D, password: GOOD}, sessions.deputy.b);
    assert.equal(other.status, 200, other.text);
    assert.equal((await accountOf(other.json.id)).school_id, B.id);
    residentId = other.json.id;
  });

  await check('the e-mail way still works for the operator and for an older driver', async () => {
    const made = await staff(sessions.deputy.a, {op: 'create', kind: 'driver', fullName: 'سائق بالبريد القديم', email: 'old.way.driver@example.com'});
    assert.equal(made.status, 200, made.text);
    assert.equal(made.json.generatedPassword, undefined);
    const row = await accountOf(made.json.id);
    assert.deepEqual([row.email, row.login_identifier, row.password_hash], ['old.way.driver@example.com', '', '!pending-invitation!']);
    assert.equal((await staff(sessions.deputy.a, {op: 'set-password', id: made.json.id})).status, 404, 'an account with an e-mail gets its password from the invitation link');
    assert.equal((await staff(sessions.deputy.a, {op: 'resend', id: made.json.id})).status, 200);
    await admin('delete-account', {id: made.json.id, confirmEmail: 'old.way.driver@example.com'});
  });

  await check('a new password: typed or made, every session ends, the old password stops, the e-mail accounts and other schools are left alone', async () => {
    const before = (await signIn(ID_A, GOOD)).cookie;
    assert.equal((await call(before, '/api/bus')).status, 200);
    const NEW = 'Marble-Canyon-9082-ember';
    const set = await staff(sessions.deputy.a, {op: 'set-password', id: driverId, password: NEW});
    assert.equal(set.status, 200, set.text);
    assert.deepEqual(set.json, {ok: true}, 'a typed password is not sent back');
    assert.notEqual((await call(before, '/api/bus')).status, 200, 'the session of the old password ends at once');
    assert.equal((await signIn(ID_A, GOOD)).cookie, null, 'the old password stops');
    const fresh = (await signIn(ID_A, NEW)).cookie;
    assert.ok(fresh, 'the new one works');
    // Made by the system when none is typed.
    const made = await staff(sessions.deputy.a, {op: 'set-password', id: driverId});
    assert.equal(made.status, 200, made.text);
    assert.equal(typeof made.json.generatedPassword, 'string');
    assert.equal((await signIn(ID_A, NEW)).cookie, null);
    assert.ok((await signIn(ID_A, made.json.generatedPassword)).cookie);
    // The same rules as for a new account.
    assert.equal((await staff(sessions.deputy.a, {op: 'set-password', id: driverId, password: 'short'})).json.problem, 'password');
    assert.equal((await staff(sessions.deputy.a, {op: 'set-password', id: driverId, password: `${ID_A}-Gate-Piano`})).json.problem, 'password');
    // Who may: the school's Student Affairs and the operator, for their own school's drivers and escorts only.
    assert.equal((await staff(sessions.deputy.b, {op: 'set-password', id: driverId, password: GOOD})).status, 404, 'another school\'s Student Affairs');
    assert.equal((await staff(sessions.deputy.a, {op: 'set-password', id: residentId, password: GOOD})).status, 404, 'an account of another school');
    assert.equal((await staff(sessions.deputy.a, {op: 'set-password', id: driverA, password: GOOD})).status, 404, 'an account with an e-mail');
    assert.equal((await staff(sessions.deputy.a, {op: 'set-password', id: operatorA, password: GOOD})).status, 404);
    assert.equal((await bus(sessions.bus.operator.a, {op: 'set-staff-password', id: driverId, password: GOOD})).status, 200, 'the operator, for his driver');
    assert.equal((await bus(sessions.bus.operator.a, {op: 'set-staff-password', id: operatorA, password: GOOD})).status, 404, 'and for nobody above');
    assert.equal((await bus(sessions.bus.operator.b, {op: 'set-staff-password', id: driverId, password: GOOD})).status, 404, 'the other school\'s operator');
    assert.equal((await bus(sessions.bus.driver.a, {op: 'set-staff-password', id: escortId, password: GOOD})).status, 400, 'a driver sets nobody\'s (a setting-up step is not his)');
    assert.equal((await bus(sessions.bus.escort.a, {op: 'set-staff-password', id: driverId, password: GOOD})).status, 400);
    assert.equal((await signIn(ID_A, GOOD)).cookie !== null, true, 'the last one stands');
    assert.equal((await signIn('deputy-a@example.com', PASSWORD)).cookie !== null, true);
  });

  await check('five wrong passwords lock the number; a new password from the school lifts the lock', async () => {
    for (let n = 0; n < 6; n++) await signIn(ID_B, 'wrong-password-' + n);
    assert.ok((await one('SELECT blocked_until FROM khotwa_login_limits WHERE id = ?', 'login:iqama:' + ID_B))?.blocked_until > Date.now(), 'the number is locked');
    const password = (await bus(sessions.bus.operator.a, {op: 'set-staff-password', id: escortId})).json.generatedPassword;
    assert.equal(await one('SELECT 1 AS x FROM khotwa_login_limits WHERE id = ?', 'login:iqama:' + ID_B), undefined, 'the lock is gone');
    assert.ok((await signIn(ID_B, password)).cookie, 'and the escort signs in');
    for (let n = 0; n < 6; n++) await signIn(ID_B, 'wrong-password-' + n);
    assert.equal((await signIn(ID_B, password)).cookie, null, 'locked again');
    assert.equal((await admin('unlock-signin', {id: escortId})).json.lifted, true, 'the administrator lifts it by the account');
    assert.ok((await signIn(ID_B, password)).cookie);
    for (let n = 0; n < 6; n++) await signIn(ID_B, 'wrong-password-' + n);
    assert.equal((await admin('unlock-signin', {identifier: ID_B})).json.lifted, true, 'or by what the person types');
    assert.ok((await signIn(ID_B, password)).cookie);
  });

  await check('switched off, the account cannot sign in or keep a session; switched on, it can again', async () => {
    const password = (await staff(sessions.deputy.a, {op: 'set-password', id: escortId})).json.generatedPassword;
    const session = (await signIn(ID_B, password)).cookie;
    assert.equal((await staff(sessions.deputy.a, {op: 'set-active', id: escortId, active: false})).status, 200);
    assert.equal((await signIn(ID_B, password)).cookie, null);
    assert.notEqual((await call(session, '/api/bus')).status, 200, 'the session ended');
    assert.equal((await staff(sessions.deputy.a, {op: 'set-active', id: escortId, active: true})).status, 200);
    assert.ok((await signIn(ID_B, password)).cookie, 'the password is the same');
  });

  await check('«حسابي»: the number masked, no e-mail, no e-mail change, the password changed with the current one and nothing is mailed', async () => {
    const password = 'Violet-Harbor-3358-pine';
    await staff(sessions.deputy.a, {op: 'set-password', id: driverId, password});
    const session = (await signIn(ID_A, password)).cookie;
    const mine = await profile(session);
    assert.equal(mine.status, 200, mine.text);
    assert.deepEqual([mine.json.email, mine.json.loginId, mine.json.fullName], ['', '\u2022\u2022\u2022\u2022\u2022\u20225432', 'سائق بالهوية']);
    assert.ok(!mine.text.includes(ID_A) && !mine.text.includes('bus:'), 'the number is not in it');
    assert.equal((await profile(session, {op: 'email', currentPassword: password, newEmail: 'mine@example.com'})).status, 400, 'there is no e-mail to change');
    assert.equal(await one('SELECT COUNT(*) AS n FROM khotwa_account_email_changes WHERE account_id = ?', driverId).then((r) => r.n), 0);
    assert.equal((await profile(session, {op: 'password', currentPassword: 'wrong-wrong-wrong', newPassword: 'Another-Fresh-6620-oak'})).status, 403);
    const changed = await profile(session, {op: 'password', currentPassword: password, newPassword: 'Another-Fresh-6620-oak', confirmPassword: 'Another-Fresh-6620-oak'});
    assert.equal(changed.status, 200, changed.text);
    assert.equal((await signIn(ID_A, password)).cookie, null);
    assert.ok((await signIn(ID_A, 'Another-Fresh-6620-oak')).cookie, 'he signs in with his own new password');
    assert.equal((await profile(session, {op: 'password', currentPassword: 'x', newPassword: 'y'})).status === 200, false);
    // An account with an e-mail is shown as before.
    const other = await profile(sessions.bus.driver.a);
    assert.deepEqual([other.json.email, other.json.loginId], ['bus-driver-a@example.com', '']);
    assert.equal(await mails(driverId), 0, 'not one message was made for the account');
  });

  await check('a sign-in number is no address: a reset is not made for it, and no message is sent when someone signs in', async () => {
    const sent = [];
    for (const typed of ['bus:' + ID_A, ID_A, 'iqama:' + ID_A]) {
      assert.equal(await requestPasswordReset(DB, env, typed, 'test', async (_env, mail) => { sent.push(mail); }), 'ignored', typed);
    }
    assert.deepEqual(sent, [], 'nothing is mailed');
    assert.equal(await one('SELECT COUNT(*) AS n FROM khotwa_password_resets WHERE account_id = ?', driverId).then((r) => r.n), 0, 'no reset was made for the number');
    assert.equal((await staff(sessions.deputy.a, {op: 'resend', id: driverId})).status, 400, 'there is no invitation to send again');
    assert.equal(await mails(driverId), 0);
  });

  await check('the administrator: lists them, sees the lock, makes and resets them, sends no access link, deletes by the number', async () => {
    const made = await admin('create-bus-account', {schoolId: A.id, kind: 'escort', fullName: 'مرافق من المدير', identifier: ID_C});
    assert.equal(made.status, 200, made.text);
    const id = made.json.id;
    assert.equal(typeof made.json.generatedPassword, 'string', 'made by the system, shown once');
    assert.equal(made.json.invitationStatus, 'not_needed');
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'driver', fullName: 'سائق بنفس الرقم', identifier: ID_C, password: GOOD})).json.problem, 'id_taken');
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'operator', fullName: 'مدير بالهوية', identifier: '1098765499', password: GOOD})).json.problem, 'bad_input');
    assert.equal((await admin('create-bus-account', {schoolId: A.id, kind: 'driver', fullName: 'كلمة ضعيفة', identifier: '1098765498', password: 'weak'})).json.problem, 'password');
    assert.equal((await admin('create-bus-account', {schoolId: 'default', kind: 'driver', fullName: 'قسم قديم', identifier: '1098765497'})).status, 400);
    const listed = await call(sessions.admin.default, '/api/admin');
    const row = listed.json.accounts.find((a) => a.id === id);
    assert.deepEqual([row.role, row.busKind, row.email, row.signInLocked], ['bus_staff', 'escort', 'bus:' + ID_C, false]);
    for (let n = 0; n < 6; n++) await signIn(ID_C, 'wrong-password-' + n);
    assert.equal((await call(sessions.admin.default, '/api/admin')).json.accounts.find((a) => a.id === id).signInLocked, true, 'the console knows the number is locked');
    const reset = await admin('set-bus-account-password', {id, schoolId: A.id});
    assert.equal(reset.status, 200, reset.text);
    assert.ok((await signIn(ID_C, reset.json.generatedPassword)).cookie, 'a new password lifts the lock and opens the door');
    assert.equal((await admin('set-bus-account-password', {id, schoolId: B.id})).status, 404, 'in the school it is in');
    assert.equal((await admin('set-bus-account-password', {id: operatorB, schoolId: B.id})).status, 404, 'an e-mail account has none to set');
    assert.equal((await admin('resend-account', {id})).status, 400, 'there is no address to send a link to');
    assert.equal((await admin('delete-account', {id, confirmEmail: 'wrong@example.com'})).status, 400);
    assert.equal((await admin('delete-account', {id, confirmEmail: ID_D})).status, 400, 'another number does not confirm');
    assert.equal((await admin('delete-account', {id, confirmEmail: ID_C})).status, 200, 'the number confirms');
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_accounts WHERE account_id = ?', id), undefined);
    assert.equal((await signIn(ID_C, reset.json.generatedPassword)).cookie, null, 'and the number is free and signs nobody in');
    const again = await admin('create-bus-account', {schoolId: B.id, kind: 'driver', fullName: 'نفس الرقم في مدرسة أخرى', identifier: ID_C, password: GOOD});
    assert.equal(again.status, 200, 'a freed number can be given again, in any school');
    await admin('delete-account', {id: again.json.id, confirmEmail: ID_C});
  });

  await check('nobody else makes or resets them: the read-only manager, the absence officer, a parent, signed-out visitors', async () => {
    for (const cookie of [sessions.manager.a, sessions.officer?.a, sessions.parent?.a, sessions.bus.driver.a, sessions.bus.escort.a].filter(Boolean)) {
      for (const [path, body] of [['/api/bus-staff', {op: 'create', kind: 'driver', fullName: 'اسم صحيح طويل', identifier: '1098765401', password: GOOD}], ['/api/bus-staff', {op: 'set-password', id: driverId, password: GOOD}], ['/api/admin', {op: 'set-bus-account-password', data: {id: driverId, schoolId: A.id}}], ['/api/admin', {op: 'create-bus-account', data: {schoolId: A.id, kind: 'driver', fullName: 'اسم صحيح طويل', identifier: '1098765401'}}]]) {
        const answer = await quiet(() => call(cookie, path, {method: 'POST', body}));
        assert.ok([401, 403].includes(answer.status) || answer.location, `${path} ${body.op}: ${answer.status}`);
      }
    }
    for (const [path, body] of [['/api/bus-staff', {op: 'set-password', id: driverId}], ['/api/bus', {op: 'set-staff-password', id: driverId}]]) {
      const answer = await quiet(() => call('', path, {method: 'POST', body}));
      assert.ok([401, 403].includes(answer.status) || answer.location, `signed out ${path}`);
    }
    assert.equal(await one('SELECT 1 AS x FROM khotwa_bus_accounts WHERE login_identifier = ?', 'iqama:1098765401'), undefined, 'nothing was made');
  });

  console.log(`School bus sign-in by ID or residence number checks passed (${checks}).`);
} finally {
  await harness.close();
}
