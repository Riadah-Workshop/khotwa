// The native app's sign-in (docs/IOS-APP.md): JSON in, JSON out, same checks and cookies as the sign-in page and the gateway.
import assert from 'node:assert/strict';
import {hashPassword} from '../lib/account-security.ts';
import {handleKhotwaAuthentication} from '../lib/standalone-auth.ts';

const origin = 'https://khotwa-test.example.com';
const secret = 'khotwa-secret-for-app-session-testing-1234567890';
const adminPassword = 'admin-strong-password-1245';
const sharedPassword = 'shared-strong-password-1245';
const parentPassword = 'parent-strong-password-1245';
const school = {id: 'a3f9c19bb2ef', active: 1, name: 'School A'};
const deputy = {id: 'deputy-1', email: 'deputy@example.com', full_name: 'وكيل تجربة', school_id: school.id, active: 1, session_version: 1, activated_at: '2026-11-19T00:00:00.000Z', first_login_at: null, role: 'deputy', is_manager: 0, password_hash: await hashPassword(sharedPassword)};
// Same e-mail and password as the deputy: the details open two accounts, so the app is asked to choose.
const cafeteria = {id: 'fa-1', email: 'deputy@example.com', full_name: 'مدير فسحتي', role: 'fushati_admin', active: 1, session_version: 1, activated_at: '2026-11-19T00:00:00.000Z', login_identifier: '', password_hash: deputy.password_hash};
const parent = {phone: '0501234567', session_version: 1, password_hash: await hashPassword(parentPassword)};
const state = {cafeteria: true, failures: 0, stamps: 0, blockedUntil: 0};

const db = {
  prepare(query) {
    return {
      all: async () => ({results: query.includes('khotwa_parent_memberships') ? [{id: school.id, name: school.name}] : []}),
      bind(...args) {
        return {
          all: async () => ({results: query.includes('khotwa_parent_memberships') ? [{id: school.id, name: school.name}] : []}),
          first: async () => {
            if (query.includes('khotwa_login_limits')) return state.blockedUntil ? {blocked_until: state.blockedUntil} : null;
            if (query.includes('khotwa_parent_identities') && query.includes('password_hash')) return args[0] === parent.phone ? parent : null;
            if (query.includes('parent_grants') && query.includes('SELECT enabled')) return args[0] === parent.phone ? {enabled: 1} : null;
            if (query.includes('khotwa_parent_identities') && query.includes('session_version')) return args[0] === parent.phone ? parent : null;
            if (query.includes('FROM fushati_users WHERE email')) return state.cafeteria && args[0] === cafeteria.email ? cafeteria : null;
            if (query.includes('FROM fushati_users WHERE login_identifier')) return null;
            if (query.includes('FROM fushati_users WHERE id')) return state.cafeteria && args[0] === cafeteria.id ? cafeteria : null;
            if (query.includes('khotwa_accounts a JOIN') && query.includes('password_hash')) return args[0] === deputy.email ? deputy : null;
            if (query.includes('khotwa_accounts a JOIN')) return {...deputy, school_active: school.active, school_name: school.name};
            if (query.includes('khotwa_schools WHERE')) return {active: school.active};
            return null;
          },
          run: async () => { if (query.includes('khotwa_login_limits') && query.includes('INSERT')) state.failures++; if (query.includes('login_stamps')) state.stamps++; return {meta: {changes: 1}}; },
        };
      },
    };
  },
};
const env = {DB: db, KHOTWA_ADMIN_EMAIL: 'admin@example.com', KHOTWA_ADMIN_PASSWORD_HASH: await hashPassword(adminPassword), KHOTWA_SESSION_SECRET: secret, KHOTWA_PUBLIC_ORIGINS: origin};

const app = (path, body, extra = {}) => new Request(origin + path, {
  method: 'POST',
  headers: {'content-type': 'application/json', 'x-khotwa-app': 'ios/1.0.0', 'user-agent': 'KhotwaApp/1.0.0 (ios)', ...extra},
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const get = (path, cookie = '', extra = {}) => new Request(origin + path, {headers: {cookie, 'x-khotwa-app': 'ios/1.0.0', ...extra}});
const cookies = (response) => response.headers.getSetCookie().map((line) => line.split(';')[0]).filter((pair) => !/=$/.test(pair));
const jar = (response) => cookies(response).join('; ');
const json = async (result) => { assert.ok(result.response, 'the gateway answers by itself'); return {status: result.response.status, body: await result.response.json(), headers: result.response.headers, response: result.response}; };

// 1. Only the app may use it: no header, a wrong header, a cross-site fetch, a form, a GET.
let r = await json(await handleKhotwaAuthentication(new Request(origin + '/api/app/session', {method: 'POST', headers: {'content-type': 'application/json'}, body: '{}'}), env));
assert.equal(r.status, 403); assert.equal(r.body.code, 'forbidden');
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: deputy.email, password: sharedPassword}, {'x-khotwa-app': 'browser'}), env));
assert.equal(r.status, 403);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: deputy.email, password: sharedPassword}, {'sec-fetch-site': 'cross-site'}), env));
assert.equal(r.status, 403);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', 'identifier=a&password=b', {'content-type': 'application/x-www-form-urlencoded'}), env));
assert.equal(r.status, 400);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', '[1,2]'), env));
assert.equal(r.status, 400);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', '{not json'), env));
assert.equal(r.status, 400);
r = await json(await handleKhotwaAuthentication(get('/api/app/session'), env));
assert.equal(r.status, 405); assert.equal(r.headers.get('allow'), 'POST');
for (const value of ['ios', 'ios/1', 'iOS/1.0.0', 'ios/1.0.0 x', 'web/1.0.0']) {
  r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: parent.phone, password: parentPassword}, {'x-khotwa-app': value}), env));
  assert.equal(r.status, 403, 'header ' + value);
}

// 2. A wrong password: one generic answer, no cookie, the failure is counted like the page counts it.
const before = state.failures;
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: parent.phone, password: 'wrong-wrong-wrong-1'}), env));
assert.equal(r.status, 401); assert.equal(r.body.code, 'invalid_credentials'); assert.equal(r.headers.getSetCookie().length, 0);
assert.equal(state.failures, before + 1);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: 12, password: null}), env));
assert.equal(r.status, 401);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: parent.phone, password: 'x'.repeat(2000)}), env));
assert.equal(r.status, 401);
state.blockedUntil = Date.now() + 60_000;
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: parent.phone, password: parentPassword}), env));
assert.equal(r.status, 401, 'a blocked name is refused even with the right password');
assert.equal(r.body.code, 'invalid_credentials');
state.blockedUntil = 0;

// 3. A parent: the mobile number in the one box, Arabic digits understood, the session cookie set, the answer says which home to open.
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: '٠٥٠١٢٣٤٥٦٧', password: parentPassword}), env));
assert.equal(r.status, 200); assert.equal(r.body.status, 'ready');
assert.equal(r.body.account.role, 'parent'); assert.equal(r.body.account.phoneTail, '567');
const parentJar = jar(r.response);
assert.match(parentJar, /^__Host-khotwa_session=/);
assert.match(r.headers.getSetCookie()[0], /HttpOnly; Secure; SameSite=Lax/);
assert.equal(r.headers.get('cache-control'), 'no-store');
assert.ok(state.stamps > 0, 'the sign-in is stamped (the app channel shows in the account page)');
let me = await json(await handleKhotwaAuthentication(get('/api/app/me', parentJar), env));
assert.equal(me.status, 200); assert.equal(me.body.account.role, 'parent');
// The parent's wall is unchanged: its own API only.
let wall = await handleKhotwaAuthentication(get('/api/parent/status', parentJar), env);
assert.equal(wall.response, undefined); assert.equal(wall.request.headers.get('oai-authenticated-user-role'), 'parent');
wall = await handleKhotwaAuthentication(get('/api/data', parentJar), env);
assert.equal(wall.response.status, 403);

// 4. The main administrator signs in to the app with the website's twelve-hour session: never the thirty days of «remember me», however the app asks.
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: 'admin@example.com', password: 'wrong-password-12345'}), env));
assert.equal(r.status, 401); assert.equal(r.body.code, 'invalid_credentials'); assert.equal(r.headers.getSetCookie().length, 0);
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: 'admin@example.com', password: adminPassword}), env));
assert.equal(r.status, 200); assert.equal(r.body.status, 'ready'); assert.equal(r.body.account.role, 'main_admin');
assert.ok(!JSON.stringify(r.body).includes('password'));
const adminCookie = r.headers.getSetCookie().find((c) => c.startsWith('__Host-khotwa_session=')) || '';
assert.ok(adminCookie, 'the administrator gets a session cookie');
assert.match(adminCookie, /Max-Age=43200\b/, 'twelve hours');
assert.doesNotMatch(adminCookie, /Max-Age=2592000/, 'never the thirty days of remember-me');
const adminJar = jar(r.response);
let adminWall = await handleKhotwaAuthentication(get('/api/admin', adminJar), env);
assert.equal(adminWall.response, undefined, 'the administrator reaches his own API'); assert.equal(adminWall.request.headers.get('oai-authenticated-user-role'), 'main_admin');
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: 'admin@example.com', password: adminPassword, remember: true}), env));
assert.match(r.headers.getSetCookie().find((c) => c.startsWith('__Host-khotwa_session=')) || '', /Max-Age=43200\b/, 'asking to be remembered changes nothing for the administrator');
// ...and a parent's session still cannot reach the administrator's API.
adminWall = await handleKhotwaAuthentication(get('/api/admin', parentJar), env);
assert.equal(adminWall.response.status, 403);

// 5. The same details open two accounts: nothing is opened, the app is shown the list; choosing starts that session.
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: deputy.email, password: sharedPassword}), env));
assert.equal(r.status, 200); assert.equal(r.body.status, 'choose'); assert.equal(r.body.accounts.length, 2);
assert.deepEqual(r.body.accounts.map((a) => a.role), ['deputy', 'fushati_admin']);
assert.equal(r.body.accounts[0].school, school.name); assert.equal(r.body.accounts[0].name, deputy.full_name);
assert.ok(r.body.accounts.every((a) => a.label && a.labelEn));
assert.ok(!JSON.stringify(r.body).includes('password'));
const names = cookies(r.response).map((c) => c.split('=')[0]);
assert.ok(names.includes('__Host-khotwa_portals')); assert.ok(!names.includes('__Host-khotwa_session'));
const portalJar = jar(r.response);
// A choice needs that list: without it, or with a made-up number, nothing starts.
r = await json(await handleKhotwaAuthentication(app('/api/app/session/choose', {index: 1}), env));
assert.equal(r.status, 401); assert.equal(r.body.code, 'expired');
for (const index of [7, -1, '1', null, 1.5]) {
  r = await json(await handleKhotwaAuthentication(app('/api/app/session/choose', {index}, {cookie: portalJar}), env));
  assert.equal(r.status, 400, 'index ' + JSON.stringify(index)); assert.equal(r.body.accounts.length, 2);
  assert.ok(!cookies(r.response).some((c) => c.startsWith('__Host-khotwa_session=')));
}
r = await json(await handleKhotwaAuthentication(app('/api/app/session/choose', {index: 1}, {cookie: portalJar}), env));
assert.equal(r.status, 200); assert.equal(r.body.account.role, 'fushati_admin');
const cafeteriaJar = jar(r.response);
me = await json(await handleKhotwaAuthentication(get('/api/app/me', cafeteriaJar), env));
assert.equal(me.body.account.role, 'fushati_admin'); assert.equal(me.body.account.name, cafeteria.full_name);
// A chosen account that stopped being valid is not started.
state.cafeteria = false;
r = await json(await handleKhotwaAuthentication(app('/api/app/session/choose', {index: 1}, {cookie: portalJar}), env));
assert.equal(r.status, 400);
r = await json(await handleKhotwaAuthentication(app('/api/app/session/choose', {index: 0}, {cookie: portalJar}), env));
assert.equal(r.status, 200); assert.equal(r.body.account.role, 'deputy');
state.cafeteria = true;
// A session cookie is not a portals cookie, and the other way round.
r = await json(await handleKhotwaAuthentication(app('/api/app/session/choose', {index: 0}, {cookie: parentJar}), env));
assert.equal(r.status, 401);
me = await handleKhotwaAuthentication(get('/api/app/me', portalJar.replace('__Host-khotwa_portals', '__Host-khotwa_session')), env);
assert.equal(me.response.status, 401);

// 6. One account (the deputy alone): ready at once, name and school come from the database.
state.cafeteria = false;
r = await json(await handleKhotwaAuthentication(app('/api/app/session', {identifier: deputy.email, password: sharedPassword}), env));
assert.equal(r.body.status, 'ready'); assert.equal(r.body.account.role, 'deputy'); assert.equal(r.body.account.school, school.name); assert.equal(r.body.account.name, deputy.full_name);
const deputyJar = jar(r.response);
wall = await handleKhotwaAuthentication(get('/api/data', deputyJar), env);
assert.equal(wall.response, undefined); assert.equal(wall.request.headers.get('oai-authenticated-user-role'), 'deputy');
// Switching the account off ends the session, for the app as for the page.
deputy.active = 0;
me = await json(await handleKhotwaAuthentication(get('/api/app/me', deputyJar), env));
assert.equal(me.status, 401);
deputy.active = 1;

// 7. Nobody signed in: "who am I" is a 401, a POST to it is not a way in.
me = await json(await handleKhotwaAuthentication(get('/api/app/me'), env));
assert.equal(me.status, 401); assert.equal(me.body.error, 'Authentication required');
const post = await handleKhotwaAuthentication(app('/api/app/me', {}, {cookie: parentJar}), env);
assert.notEqual(post.response?.status, 200);

// 8. The sign-in page itself is unchanged: it still wants a browser origin, and a form.
const page = await handleKhotwaAuthentication(new Request(origin + '/login', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded', 'x-khotwa-app': 'ios/1.0.0'}, body: 'identifier=' + parent.phone + '&password=' + parentPassword}), env);
assert.equal(page.response.status, 403, 'the page still refuses a request with no browser origin');

console.log('App session tests passed: app-only header, generic failures and throttle, parent, administrator twelve-hour session, gateway choice with expiry, revoked accounts, role walls, who-am-I');
