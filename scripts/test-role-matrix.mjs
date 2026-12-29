// Cross-school isolation, layer 4: who may reach what.
//
// For every API route and every role, the real gateway either lets the request
// through or refuses it. The table below says which it should be. The test fails
// when
//   - a route exists that is not in the table (a new route must be classified), or
//   - the table names a route that no longer exists, or
//   - any role/route pair behaves differently from the table (GET and POST).
//
// It is deliberately written as data so a reviewer can read the access policy in
// one place: "can a parent reach /api/data?", "can a manager write anything?".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHarness} from './support/school-harness.mjs';

function routesIn(dir, base = '') {
  const found = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    if (entry.isDirectory()) found.push(...routesIn(path.join(dir, entry.name), `${base}/${entry.name}`));
    else if (entry.name === 'route.ts') found.push(`/api${base}`);
  }
  return found.sort();
}
const ROUTES = routesIn('app/api');

// Sessions. "adminInSchool" is the system administrator switched into school a; "deputy" belongs to school a.
const ACTORS = {
  anonymous: () => '',
  admin: (s) => s.admin.default,
  adminInSchool: (s) => s.admin.a,
  deputy: (s) => s.deputy.a,
  deputyDefault: (s) => s.deputy.default,
  manager: (s) => s.manager.a,
  absenceOfficer: (s) => s.officer.a,
  busStaff: (s) => s.bus.operator.a,
  parent: (s) => s.parent.a,
  fushatiAdmin: (s) => s.fushatiAdmin,
  fushatiAgent: (s) => s.fushatiAgent,
};
const EVERYONE = Object.keys(ACTORS);
const STAFF = ['admin', 'adminInSchool', 'deputy', 'deputyDefault'];

// ---- the access policy: route -> roles the gateway lets through -------------------------------------
const POLICY = {};
for (const route of ['backup', 'compatibility', 'data', 'evidence-file', 'initial-import', 'parents', 'parents/service', 'platform-papers', 'recovery-export', 'reply-templates', 'school-work', 'siblings', 'student-care', 'student-care/import', 'student-import', 'student-file-cards', 'student-movements']) {
  POLICY[`/api/${route}`] = STAFF; // school data: the Student Affairs Agent and the administrator only
}
// Legacy external services are wired to the default school only.
for (const route of ['visitors', 'messages']) POLICY[`/api/${route}`] = ['admin', 'deputyDefault'];
POLICY['/api/admin'] = ['admin', 'adminInSchool'];
POLICY['/api/admin/records'] = ['admin', 'adminInSchool'];
POLICY['/api/admin/change-log'] = ['admin', 'adminInSchool'];
POLICY['/api/admin/students'] = ['admin', 'adminInSchool'];
POLICY['/api/admin/restore'] = ['admin', 'adminInSchool'];
POLICY['/api/admin/fushati'] = ['admin', 'adminInSchool'];
POLICY['/api/admin/holidays'] = ['admin', 'adminInSchool']; // the school holidays (the platform administrator only; checked in test-leave-requests.mjs)
POLICY['/api/admin/diagnostics'] = ['admin', 'adminInSchool'];
POLICY['/api/trip-cleanup'] = ['admin', 'adminInSchool'];
POLICY['/api/account/profile'] = ['deputy', 'deputyDefault', 'manager', 'absenceOfficer', 'busStaff']; // «حسابي»: the school's staff manage their own account (the manager too: it is his own account, not school records)
POLICY['/api/manager/overview'] = ['admin', 'adminInSchool', 'manager']; // managers: GET only (checked below)
POLICY['/api/manager/bus'] = ['admin', 'adminInSchool', 'manager']; // the school manager's read-only view of the school's buses, tracking and safe driving (checked in test-bus-tracking.mjs)
POLICY['/api/admin/bus-tracking'] = ['admin', 'adminInSchool']; // the system administrator's view of every school's buses (checked in test-bus-tracking.mjs)
POLICY['/api/admin/bus-school-place'] = ['admin', 'adminInSchool']; // where each school is, for its transport: the system administrator only (checked in test-admin-school-place.mjs)
POLICY['/api/parent/status'] = ['parent'];
POLICY['/api/parent/password'] = ['parent'];
POLICY['/api/parent/email'] = ['parent']; // a parent's optional e-mail for recovering the password (checked in test-parent-email.mjs)
POLICY['/api/parent/push'] = ['parent']; // a parent's phone registers for push notifications (checked in test-push-routes.mjs)
POLICY['/api/parent/leave'] = ['parent']; // a parent's leave requests (checked in test-leave-requests.mjs)
POLICY['/api/parent/absence'] = ['parent']; // a parent's absence notices (checked in test-absence-notices.mjs)
POLICY['/api/parent/report'] = ['parent']; // a parent's student report of her own child (checked in test-student-report-routes.mjs)
POLICY['/api/parent/absence/file'] = ['parent']; // the attachment of a parent's own notice (checked in test-absence-notices.mjs)
POLICY['/api/parent/activities'] = ['parent']; // a parent's answers to the school's trips and activities (checked in test-activity-offers.mjs)
POLICY['/api/parent/child-info'] = ['parent']; // a parent's emergency contacts and notes about his children (checked in test-family-info.mjs)
POLICY['/api/child-info'] = STAFF; // what parents told the school: the Student Affairs Agent and the administrator (checked in test-family-info.mjs)
POLICY['/api/parent/complaints'] = ['parent']; // a parent's complaints about his children and the replies on them (checked in test-complaints.mjs)
POLICY['/api/parent/family'] = ['parent']; // a parent's custody record and ideas box (checked in test-family-portal.mjs)
POLICY['/api/parent/family/file'] = ['parent']; // the files a parent attaches to a note, the custody record and a complaint (checked in test-family-portal.mjs)
POLICY['/api/family'] = STAFF; // the school's side of the custody records and the ideas box: the Student Affairs Agent and the administrator (checked in test-family-portal.mjs)
POLICY['/api/family/file'] = STAFF; // the files parents attached, for Student Affairs and the administrator (checked in test-family-portal.mjs)
POLICY['/api/manager/family'] = ['admin', 'adminInSchool', 'manager']; // the school manager's read-only view of custody records, parents' notes and ideas (checked in test-family-portal.mjs)
POLICY['/api/manager/family/file'] = ['admin', 'adminInSchool', 'manager']; // the school manager's read-only view of the files parents attached (checked in test-family-portal.mjs)
POLICY['/api/complaints'] = STAFF; // the school's side of the complaints: the Student Affairs Agent and the administrator (checked in test-complaints.mjs)
POLICY['/api/activity-offers'] = STAFF; // the school's activity approvals: the Student Affairs Agent and the administrator (checked in test-activity-offers.mjs)
POLICY['/api/absence-notices'] = STAFF; // the school's absence notices: the Student Affairs Agent and the administrator (checked in test-absence-notices.mjs)
POLICY['/api/leave'] = STAFF; // the school's leave requests: the Student Affairs Agent and the administrator (checked in test-leave-requests.mjs)
POLICY['/api/student-report'] = STAFF; // the student report of one student or a class: the Student Affairs Agent and the administrator (checked in test-student-report-routes.mjs)
POLICY['/api/attendance-report'] = STAFF; // attendance and absence reports, and the school calendar: the Student Affairs Agent and the administrator (checked in test-attendance-reports.mjs)
POLICY['/api/fushati'] = ['admin', 'adminInSchool', 'manager', 'parent', 'fushatiAdmin', 'fushatiAgent']; // managers: GET only
POLICY['/api/fushati/receipts'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent'];
POLICY['/api/fushati/topup'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent']; // only a parent is served; the route refuses everyone else (checked in test-online-topup.mjs)
POLICY['/api/fushati/presence'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent']; // parents pass the gateway and are refused by the route (checked in test-cafeteria-presence.mjs)
POLICY['/api/fushati/inventory'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent']; // parents pass the gateway and are refused by the route (checked in test-cafeteria-inventory.mjs)
POLICY['/api/fushati/reports'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent']; // parents pass the gateway and are refused by the route (checked in test-cafeteria-reports.mjs)
POLICY['/api/fushati/backup'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent']; // only the system administrator is served; the route refuses everyone else (checked in test-cafeteria-reports.mjs)
POLICY['/api/fushati/subscription'] = ['admin', 'adminInSchool', 'parent', 'fushatiAdmin', 'fushatiAgent']; // cafeteria agents and parents pass the gateway and are refused by the route; only the cafeteria administrator and the system administrator are served (checked in test-cafeteria-subscription.mjs)
POLICY['/api/inbox'] = EVERYONE.filter((actor) => actor !== 'anonymous' && actor !== 'absenceOfficer' && actor !== 'busStaff'); // every signed-in role has an inbox, never anonymous; the route decides who may send, withdraw or see what was sent (checked in test-notifications.mjs)
POLICY['/api/app/version'] = EVERYONE; // public GET: the app asks which version is current before anybody signs in (nothing private in the answer)
POLICY['/api/app/report'] = STAFF; // GET follows the usual rules; the POST that matters is below
POLICY['/api/webhooks/moyasar'] = STAFF; // only the POST is public (below); a GET is an ordinary request, so the usual role rules apply
POLICY['/api/webhooks/resend'] = EVERYONE; // public: the gateway skips the session check, the route verifies the sender's signature
POLICY['/api/visits'] = STAFF; // the school's own Visitors screen: the Student Affairs Agent and the administrator
POLICY['/api/absence-officer'] = ['absenceOfficer']; // the absence officer's own API, and nobody else's (checked in test-absence-officer.mjs)
POLICY['/api/absence-officers'] = STAFF; // Student Affairs gives and takes away the permission; the administrator does it from /api/admin (checked in test-absence-officer.mjs)
POLICY['/api/bus'] = ['busStaff', 'adminInSchool']; // the bus staff's own API (operator, driver, escort) and the administrator inside a school he opened, who runs its transport as the operator (checked in test-admin-bus.mjs)
POLICY['/api/bus/documents'] = ['busStaff', 'adminInSchool']; // the papers of buses and drivers: the transport's office only; a driver or an escort is refused by the route (checked in test-bus-operations.mjs)
POLICY['/api/bus/my-documents'] = ['busStaff', 'adminInSchool']; // the driver's own digital papers: the gateway lets the bus accounts and the administrator inside a school through, and the route itself serves a DRIVER only (an escort, the office and the administrator are refused inside; checked in test-bus-my-documents.mjs)
POLICY['/api/bus/company'] = ['busStaff', 'adminInSchool']; // the owner's page for his transport company: the gateway lets the bus accounts and the administrator inside a school through, and the route itself serves the COMPANY'S OWNER only (the operations manager, a driver, an escort, the office and the administrator are refused inside; checked in test-bus-companies.mjs)
POLICY['/api/admin/bus-companies'] = ['admin', 'adminInSchool']; // the transport companies, their schools and their people: the system administrator only (checked in test-bus-companies.mjs)
POLICY['/api/bus-staff'] = STAFF; // Student Affairs and the administrator make the operator, drivers and escorts (checked in test-bus-routes.mjs)
POLICY['/api/bus-school'] = STAFF; // what the school sees of its buses: trips, alerts, a child's history (checked in test-bus-routes.mjs)
POLICY['/api/bus-device'] = STAFF; // only the POST is public (below): a reader fixed in a bus sends with its own key, the route checks the key (checked in test-bus-routes.mjs)
POLICY['/api/parent/bus'] = ['parent']; // a parent's view of his children's bus (checked in test-bus-routes.mjs)
POLICY['/api/visit'] = EVERYONE; // public: the form a visitor reaches from the school's QR code; the route checks the secret link, the browser origin and rate limits (scripts/test-visitor-portal.mjs)
// Routes whose POST differs from their GET.
//   /api/app/report   every signed-in role, the read-only manager included, may send a problem report (never anonymous)
//   /api/inbox        every signed-in role, the read-only manager included, reads his inbox and marks it read
//   /api/app/version  only GET is public; a POST is an ordinary request, so the usual role rules apply
//   /api/webhooks/moyasar  only POST is public (the payment provider's call); a GET is an ordinary request
const WRITE_POLICY = {
  '/api/app/report': EVERYONE.filter((actor) => actor !== 'anonymous'),
  '/api/app/version': STAFF,
  '/api/bus-device': EVERYONE, // the reader's call: no session, the route checks the device key (checked in test-bus-routes.mjs)
  '/api/webhooks/moyasar': EVERYONE, // the payment provider's call: no session, the route verifies the signature in its address and then asks the provider itself (checked in test-online-topup.mjs)
  '/api/inbox': EVERYONE.filter((actor) => actor !== 'anonymous' && actor !== 'absenceOfficer' && actor !== 'busStaff'), // the read-only manager reads his inbox and marks notices read; sending is checked inside the route
  '/api/account/profile': ['deputy', 'deputyDefault', 'manager', 'absenceOfficer', 'busStaff'], // a person's own password, e-mail and name, the read-only manager included
};
const PUBLIC_ROUTES = new Set(['/api/webhooks/resend', '/api/visit']); // no session, so no role rule (not even the manager's read-only rule) applies
// -----------------------------------------------------------------------------------------------------

const PAGES = {
  '/admin': ['admin', 'adminInSchool'],
  '/manager': ['admin', 'adminInSchool', 'manager'],
  '/parent': ['parent'],
  '/parent/password': ['parent'], // the parent's password change (lib/parent-password.ts); the only page while a temporary password is in use
  '/absence': ['absenceOfficer'],
  '/account': ['deputy', 'deputyDefault', 'manager', 'absenceOfficer', 'busStaff'],
  '/bus': ['busStaff', 'adminInSchool'],
  '/fushati/admin': ['admin', 'adminInSchool', 'fushatiAdmin'],
  '/fushati/agent': ['admin', 'adminInSchool', 'fushatiAgent'],
};

const unclassified = ROUTES.filter((route) => !(route in POLICY));
assert.deepEqual(unclassified, [], `API route(s) ${unclassified.join(', ')} are not in the access policy of scripts/test-role-matrix.mjs. Decide which roles may reach them (and make sure the gateway enforces it), then add them.`);
const gone = Object.keys(POLICY).filter((route) => !ROUTES.includes(route));
assert.deepEqual(gone, [], `access policy names route(s) that no longer exist: ${gone.join(', ')}`);

const harness = await createHarness({officers: true, bus: true});
try {
  const {sessions, gate} = harness;
  let checks = 0;
  const failures = [];
  const expect = async (actor, pathname, method, shouldPass) => {
    const result = await gate(ACTORS[actor](sessions), pathname, {method});
    checks++;
    if (result.allowed !== shouldPass) failures.push(`${actor} ${method} ${pathname}: expected ${shouldPass ? 'through' : 'refused'}, got ${result.allowed ? 'through' : `refused (${result.status}${result.location ? ` -> ${result.location}` : ''})`}`);
  };

  for (const route of ROUTES) {
    for (const actor of EVERYONE) {
      const allowedRoles = POLICY[route];
      await expect(actor, route, 'GET', allowedRoles.includes(actor));
      // Writes: same as reads, except the read-only school manager can never write (public routes have no session rules at all).
      await expect(actor, route, 'POST', WRITE_POLICY[route] ? WRITE_POLICY[route].includes(actor) : allowedRoles.includes(actor) && (actor !== 'manager' || PUBLIC_ROUTES.has(route)));
    }
  }
  for (const [page, allowedRoles] of Object.entries(PAGES)) {
    for (const actor of EVERYONE) await expect(actor, page, 'GET', allowedRoles.includes(actor));
  }
  // The visitor form is a public page: anybody who scans the QR code reaches it, signed in or not.
  for (const actor of EVERYONE) await expect(actor, '/visit', 'GET', true);
  assert.deepEqual(failures, [], `${failures.length} role/route pair(s) differ from the access policy:\n  ${failures.join('\n  ')}`);

  // A refusal must not be a server error, and an anonymous caller must be sent to sign in, not given data.
  const anonymousApi = await gate('', '/api/data');
  assert.ok(!anonymousApi.allowed && [401, 403].includes(anonymousApi.status), `anonymous API call refused with ${anonymousApi.status}`);
  const anonymousPage = await gate('', '/');
  assert.ok(!anonymousPage.allowed && anonymousPage.status === 303 && /login/.test(anonymousPage.location), 'an anonymous page request is redirected to sign in');

  console.log(`Role matrix passed: ${ROUTES.length} API routes x ${EVERYONE.length} roles (GET and POST) and ${Object.keys(PAGES).length} pages match the access policy; every route is classified (${checks} gateway decisions).`);
} finally {
  await harness.close();
}
