// Cross-school isolation, layer 2: the source code.
//
// The per-school SQL rewriting only protects statements that go through
// getTenantDb()/getDb(). This scan fails when code could step around it, so that
// a new route cannot quietly read another school's data. It is a guard, not a
// proof: each exception below is a place where a person decided it was safe, and
// the reason is written next to it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const exports = {};
new Function('exports', ts.transpileModule(fs.readFileSync('lib/school-sql.ts', 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS}}).outputText)(exports);
const SCHOOL_TABLES = [...exports.SCHOOL_TABLES];
assert.equal(SCHOOL_TABLES.length, 23);

// ---- reviewed exceptions (file -> why it is safe) -------------------------------------------------
// Statements that name a school table on the raw database (no school rewriting).
const RAW_SCHOOL_TABLE_SQL = {
  'build/sites-worker.ts': '/readyz only checks that the base schema exists; it reads no rows',
};
// Code allowed to establish which school a request belongs to.
const RUN_WITH_SCHOOL = {
  'build/sites-worker.ts': 'sets the school from the signed session decided by the gateway',
  'app/api/parent/status/route.ts': "loops over the schools the parent is linked to, read from the platform's own membership records",
  'app/api/parent/leave/route.ts': "checks, in the school the parent is linked to (read from the platform's own membership records, never taken from the request), that the child is the parent's own",
  'app/api/parent/report/route.ts': "reads the report of one child in the school the parent is linked to (read from the platform's own membership records, never taken from the request: the school id in the query must match one of those links, and the child must be on the parent's own grant and carry her number); the parent's copy never selects staff free text",
  'app/api/bus-device/route.ts': "a reader fixed in a bus has no session: the school is the one on the device's own row (khotwa_bus_devices.school_id), found by the device key's id and checked against its secret's hash, never taken from the request body",
  'lib/parent-child.ts': "checks, in the school the caller has already shown the parent is linked to (the platform's own membership records, never the request), that the child is the parent's own; shared by the parent routes",
};
// Code that builds a table name for an explicit school id (bypasses the request's school).
const TABLE_NAME_FOR_SCHOOL = {
  'app/api/admin/route.ts': 'main_admin only (gateway and route check the role)',
  'app/api/admin/records/route.ts': 'main_admin only (route checks the role, school id validated)',
  'app/api/admin/students/route.ts': 'main_admin only (route checks the role, school id validated and looked up in khotwa_schools)',
  'app/api/admin/restore/route.ts': 'main_admin only (route checks the role, school id validated and looked up in khotwa_schools)',
  'app/api/admin/fushati/route.ts': "main_admin only (route checks the role); the school id comes from the cafeteria row the request names, never from the request",
  'app/api/fushati/route.ts': "school id comes from the cafeteria row the signed-in user is assigned to, or from the parent's own links",
  'lib/fushati/core.ts': 'school id comes from a cafeteria row or from the parent\'s own verified links',
  'lib/parent-identities.ts': "schools come from the parent's own memberships",
  'app/api/account/profile/route.ts': "the school id is read from the signed-in account's own row (khotwa_accounts.school_id), never from the request; it only renames that account's own signature name (Student Affairs or principal) when the person changes their name",
};
// Routes whose request body or URL may carry a school id.
const SCHOOL_ID_FROM_REQUEST = {
  'app/api/admin/route.ts': 'main_admin only',
  'app/api/admin/records/route.ts': 'main_admin only',
  'app/api/admin/students/route.ts': 'main_admin only',
  'app/api/admin/restore/route.ts': 'main_admin only',
  'app/api/admin/bus-tracking/route.ts': "main_admin only (route checks the role); read only: the ?school= is looked up in khotwa_schools (a malformed id, 'default' or an unknown id is a 404) and only names which school's bus tracking the administrator reads",
  'app/api/parent/report/route.ts': "a parent only: the ?schoolId= must be one of the schools the platform's own membership records link to her phone (parentLinkedSchools), and the child must be on her own grant there; a school she is not linked to answers 404 as if it did not exist",
  'app/api/inbox/route.ts': "main_admin only, in one place: the ?schools= list of the audience preview names the schools an ANNOUNCEMENT is aimed at; it never chooses the school a request runs in (that stays the session's), and the route refuses it for every other role",
};
// ---------------------------------------------------------------------------------------------------

function sourceFiles(dir, found = []) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', '.next', 'dist', '.git'].includes(entry.name)) sourceFiles(full, found);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) found.push(full.split(path.sep).join('/'));
  }
  return found;
}
const files = ['app', 'lib', 'db', 'build'].flatMap((dir) => (fs.existsSync(dir) ? sourceFiles(dir) : []));
const text = new Map(files.map((file) => [file, fs.readFileSync(file, 'utf8')]));
const tableAlternatives = [...SCHOOL_TABLES].sort((a, b) => b.length - a.length).join('|');

/** Every file that uses the pattern, minus the reviewed exceptions, must be empty; exceptions must still be needed. */
function check(label, uses, allowed, advice) {
  const unexpected = uses.filter((file) => !(file in allowed));
  assert.deepEqual(unexpected, [], `${label}: ${unexpected.join(', ')}. ${advice}`);
  const stale = Object.keys(allowed).filter((file) => !uses.includes(file));
  assert.deepEqual(stale, [], `${label}: reviewed exception(s) no longer needed, remove them from this test: ${stale.join(', ')}`);
}

// 1. Raw database statements must not name school tables.
const SQL_LITERAL = String.raw`(['"\`])((?:\\.|(?!\1)[\s\S])*?)\1`;
const SCHOOL_TABLE_IN_SQL = new RegExp(String.raw`\b(?:FROM|JOIN|INTO|UPDATE|TABLE|ON)\s+[\`"\[]?(${tableAlternatives})\b`, 'i');
const rawUsers = [];
for (const [file, source] of text) {
  const rawAliases = new Set([...source.matchAll(/(?:const|let|var|,)\s*(\w+)\s*=\s*env\.DB\b/g)].map((m) => m[1]));
  const tenantAliases = new Set([...source.matchAll(/(?:const|let|var|,)\s*(\w+)\s*=\s*(?:getTenantDb|getDb)\(/g)].map((m) => m[1]));
  const aliases = [...rawAliases].filter((name) => !tenantAliases.has(name));
  const patterns = [String.raw`env\.DB!?\??\.(?:prepare|exec)\(\s*`, ...aliases.map((name) => String.raw`\b${name}\??\.(?:prepare|exec)\(\s*`)];
  for (const pattern of patterns) {
    for (const match of source.matchAll(new RegExp(pattern + SQL_LITERAL, 'g'))) {
      if (SCHOOL_TABLE_IN_SQL.test(match[2])) rawUsers.push(file);
    }
  }
}
check('raw database statement names a school table (it would read the default school for everyone)', [...new Set(rawUsers)], RAW_SCHOOL_TABLE_SQL, 'Use getTenantDb() or getDb() so the statement is rewritten to the signed-in school.');

// 2. Only the gateway-adjacent code may decide which school a request belongs to.
check('runWithSchool() sets the active school', [...text].filter(([file, s]) => !file.endsWith('lib/school-tenancy.ts') && /\brunWithSchool\(/.test(s)).map(([file]) => file), RUN_WITH_SCHOOL, 'A school must only come from the signed session, never from request input.');

// 3. Table names for an explicit school.
check('tableName() addresses a specific school directly', [...text].filter(([file, s]) => !/lib\/school-(?:sql|tenancy)\.ts$/.test(file) && /\btableName\(/.test(s)).map(([file]) => file), TABLE_NAME_FOR_SCHOOL, 'Confirm the school id cannot be chosen by the caller, then list the file here with the reason.');

// 4. A school id must not be accepted from a request except by admin-only routes.
const fromRequest = [...text].filter(([file, s]) => file.startsWith('app/api/') && (/\.get\(['"][A-Za-z_]*[sS]chool[A-Za-z_]*['"]\)/.test(s) || /\bschool_?[iI]d\s*:\s*z\./.test(s))).map(([file]) => file);
check('a school id is read from the request', fromRequest, SCHOOL_ID_FROM_REQUEST, 'The school must come from the signed session.');

// 5. No SQL alias may be named like a school table: the rewriter would rename it in every non-default school
//    and the code reading that column would break only there.
const aliasPattern = new RegExp(String.raw`\bAS\s+[\`"\[]?(${tableAlternatives})\b[\`"\]]?(?!\s*\()`, 'gi');
const aliases = [];
for (const [file, source] of text) {
  for (const match of source.matchAll(aliasPattern)) {
    const before = source.slice(Math.max(0, match.index - 40), match.index + 4);
    if (!/(?:import|export)\s+\*\s+$/.test(before.replace(/\s*as\s*$/i, ''))) aliases.push(`${file}: ${match[0]}`);
  }
}
assert.deepEqual(aliases, [], `SQL alias named like a school table: ${aliases.join('; ')}`);

console.log(`Tenancy source scan passed: ${files.length} source files; no raw statement on a school table, school chosen only by the signed session (${Object.keys(RUN_WITH_SCHOOL).length} reviewed callers), ${Object.keys(TABLE_NAME_FOR_SCHOOL).length} reviewed explicit-school users, school id from a request only in ${Object.keys(SCHOOL_ID_FROM_REQUEST).length} admin routes, no table-named SQL aliases.`);
