// The browser tests (e2e/, docs/BROWSER-TESTS.md) cannot run in the fast test run, so this checks what they stand on: the throwaway administrator
// hash is one the site accepts, the screens are found, the packages are pinned and kept apart from the site's lockfile, and CI wires them as documented.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {verifyPassword} from '../lib/account-security.ts';
import {dashboardScreens} from '../e2e/tests/support.mjs';

// ---- 1. The administrator hash made in CI is a hash the site checks and the launcher accepts ----------------------------------------
const password = 'E2e-throwaway-Pass-9f3a1c';
const hash = execFileSync('node', ['e2e/admin-hash.mjs'], {env: {...process.env, PASSWORD: password}, encoding: 'utf8'}).trim();
assert.equal(await verifyPassword(password, hash), true, 'the site accepts the password for that hash');
assert.equal(await verifyPassword(password + 'x', hash), false);
const parts = hash.split('$');
assert.ok(parts.length === 4 && parts[0] === 'pbkdf2-sha256' && /^\d+$/.test(parts[1]) && /^[A-Za-z0-9_-]{22,}$/.test(parts[2]) && /^[A-Za-z0-9_-]{43}$/.test(parts[3]), 'it has the shape scripts/launch-vps-preview.mjs insists on');
assert.throws(() => execFileSync('node', ['e2e/admin-hash.mjs'], {env: {...process.env, PASSWORD: 'short'}, stdio: 'pipe'}), 'a short password is refused');

// ---- 2. The dashboard's screens are found from its source -------------------------------------------------------------------------------
const screens = dashboardScreens();
assert.ok(screens.length >= 20, `found ${screens.length} screens`);
for (const id of ['home', 'search', 'case', 'visitors', 'messages', 'incidents']) assert.ok(screens.includes(id), `the ${id} screen is in the list`);
assert.equal(new Set(screens).size, screens.length);

// ---- 3. The packages are the tests' own, pinned ------------------------------------------------------------------------------------------
const pkg = JSON.parse(fs.readFileSync('e2e/package.json', 'utf8'));
assert.equal(pkg.private, true);
assert.match(pkg.devDependencies['@playwright/test'], /^\d+\.\d+\.\d+$/, 'Playwright is pinned to one exact version');
assert.ok(!('@playwright/test' in (JSON.parse(fs.readFileSync('package.json', 'utf8')).devDependencies || {})), 'the site\'s own package list does not carry it');
assert.ok(!/^\s+'?@playwright\/test@\d/m.test(fs.readFileSync('pnpm-lock.yaml', 'utf8')), 'and its lockfile holds no installed copy of it');
assert.ok(fs.readFileSync('eslint.config.mjs', 'utf8').includes('"e2e/**"'), 'the site\'s lint skips the browser tests');

// ---- 4. CI runs them against the built image, with a password made for the run --------------------------------------------------------
const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
const job = ci.slice(ci.indexOf('\n  browser:'));
assert.ok(job.includes('name: Browser tests') && job.includes('docker build --pull --tag khotwa:e2e .'), 'a CI job builds the image and runs the browser tests');
assert.ok(job.includes('echo "::add-mask::$password"') && job.includes('randomBytes(18)'), 'the administrator password is random for each run and masked');
assert.ok(!/E2E_ADMIN_PASSWORD:\s*\S/.test(job), 'no password is written in the workflow');
assert.ok(job.includes('KHOTWA_PUBLIC_ORIGINS=http://127.0.0.1:3000') && job.includes('E2E_BASE_URL: http://127.0.0.1:3000'), 'the browser opens the same address the site trusts');
assert.ok(/actions\/checkout@[0-9a-f]{40}/.test(job) && /actions\/setup-node@[0-9a-f]{40}/.test(job), 'the actions are pinned to commits');
assert.ok(!/pull_request_target/.test(ci), 'no job runs with the workflow secrets for a pull request from outside');
console.log('browser test setup: OK');
