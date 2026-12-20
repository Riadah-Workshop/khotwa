// .github/workflows/uptime-check.yml: it must stay off until KHOTWA_HEALTH_URL is set, need no permissions, and fail only when the site is down or not
// ready. The check's own shell script is run for real against a stand-in site on this machine (docs/MONITORING.md).
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const text = fs.readFileSync('.github/workflows/uptime-check.yml', 'utf8');
const code = text.replace(/^\s*#.*$/gm, '');

// ---- 1. When it runs and what it may touch ---------------------------------------------------------------------------------------
assert.ok(/^on:\n  schedule:\n    - cron: '\*\/15 \* \* \* \*'\n  workflow_dispatch:\n/m.test(code), 'every 15 minutes, or by hand');
assert.ok(!/pull_request|^\s+push:|workflow_run/m.test(code), 'no pull request or push starts it');
assert.ok(/^permissions: \{\}$/m.test(code), 'the workflow token has no permissions');
assert.ok(!/\buses:/.test(code), 'it uses no outside action and does not check out the repository');
assert.ok(!/secrets\./.test(code), 'it needs no secret');
assert.ok(code.includes("vars.KHOTWA_HEALTH_URL != ''"), 'the job is skipped while the variable is not set');
assert.ok(code.includes("github.repository == 'Riadah-Workshop/khotwa'"), 'a fork never calls the site');
assert.ok(code.includes('HEALTH_URL: ${{ vars.KHOTWA_HEALTH_URL }}') && !/\$\{\{[^}]*\}\}[^\n]*curl|curl[^\n]*\$\{\{/.test(code), 'the address reaches the shell through the environment, never pasted into the script');
assert.ok(/timeout-minutes: 5/.test(code), 'a hung check cannot run for hours');

// ---- 2. The check itself, against a stand-in site ---------------------------------------------------------------------------------
const lines = code.split('\n');
const start = lines.findIndex((line) => line.includes('- name: Check the site'));
const runAt = lines.findIndex((line, index) => index > start && /^\s+run: \|$/.test(line));
const script = lines.slice(runAt + 1).filter((line) => line.trim() !== '').map((line) => line.replace(/^          /, '')).join('\n');

let answer = {status: 200, body: JSON.stringify({service: 'khotwa', status: 'ready'})};
let calls = 0;
const server = http.createServer((request, response) => {
  calls++;
  response.writeHead(answer.status, {'Content-Type': 'application/json'});
  response.end(answer.body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khotwa-uptime-'));

const check = (url) => new Promise((resolve) => {
  const summary = path.join(dir, 'summary');
  fs.writeFileSync(summary, '');
  calls = 0;
  execFile('bash', ['-c', script], {env: {PATH: process.env.PATH, HEALTH_URL: url, RETRY_SECONDS: '0', GITHUB_STEP_SUMMARY: summary}}, (error, stdout) => {
    resolve({ok: !error, stdout, calls, summary: fs.readFileSync(summary, 'utf8')});
  });
});

try {
  const site = `http://127.0.0.1:${port}/readyz`;
  let result = await check(site);
  assert.ok(result.ok, 'a ready site passes');
  assert.equal(result.calls, 1, 'one call is enough when the site is ready');
  assert.equal(result.summary, '', 'nothing is written to the summary when the site is up');

  answer = {status: 503, body: JSON.stringify({service: 'khotwa', status: 'not-ready'})};
  result = await check(site);
  assert.ok(!result.ok, 'the database not answering (503 not-ready) fails the run');
  assert.equal(result.calls, 3, 'it tries three times before failing');
  assert.ok(result.stdout.includes('::error::') && result.summary.includes('HTTP 503'), 'the failure says why');

  answer = {status: 200, body: JSON.stringify({service: 'khotwa', status: 'not-ready'})};
  assert.ok(!(await check(site)).ok, 'a 200 that does not say ready fails');

  answer = {status: 200, body: '<html>Bad gateway page from a proxy</html>'};
  assert.ok(!(await check(site)).ok, 'a page that is not the health answer fails (a proxy error page, a parked domain)');

  answer = {status: 502, body: 'Bad Gateway'};
  assert.ok(!(await check(site)).ok, 'a 502 from the proxy fails');

  server.close();
  result = await check(site);
  assert.ok(!result.ok, 'nobody answering fails');
  assert.ok(result.summary.includes('HTTP 000'), 'a refused connection is reported as no HTTP answer');

  assert.ok(!(await check('ftp://example.invalid/readyz')).ok, 'an address that is not http(s) is refused before anything is called');
} finally {
  server.close();
  fs.rmSync(dir, {recursive: true, force: true});
}

console.log('Uptime workflow passed: off until KHOTWA_HEALTH_URL is set, no permissions or secrets, three tries, and only a ready /readyz passes.');
