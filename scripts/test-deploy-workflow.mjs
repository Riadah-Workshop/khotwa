// .github/workflows/deploy-coolify.yml: it must stay OFF until the owner turns it on, deploy only a green main, hold back during school hours, and never print the token.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const text = fs.readFileSync('.github/workflows/deploy-coolify.yml', 'utf8');
const code = text.replace(/^\s*#.*$/gm, '');

// ---- 1. Who may start it -------------------------------------------------------------------------------------------------------
assert.ok(/^on:\n  workflow_run:\n    workflows: \[CI\]\n    types: \[completed\]\n    branches: \[main\]\n  workflow_dispatch:\n/m.test(code), 'it starts after CI on main, or by hand');
assert.ok(!/pull_request|pull_request_target|^\s+push:|schedule:/m.test(code), 'no pull request, push or timer can start it');
assert.ok(code.includes("vars.COOLIFY_AUTO_DEPLOY == 'true'"), 'the automatic run is off until the variable is "true"');
assert.ok(code.includes("github.event.workflow_run.conclusion == 'success'") && code.includes("github.event.workflow_run.event == 'push'") && code.includes("github.event.workflow_run.head_branch == 'main'"), 'only a green CI run of a push to main');
assert.ok(code.includes("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'"), 'a manual run is main only');
assert.ok(code.includes("github.repository == 'Riadah-Workshop/khotwa'"), 'a fork never runs it');

// ---- 2. What it may touch ------------------------------------------------------------------------------------------------------
assert.ok(/^permissions: \{\}$/m.test(code), 'the workflow token has no permissions');
assert.ok(!/\buses:/.test(code), 'it uses no outside action, so nothing can be moved under it');
assert.ok(!/actions\/checkout/.test(code), 'it does not check out the repository');
const secrets = [...code.matchAll(/secrets\.([A-Z_]+)/g)].map((match) => match[1]);
assert.deepEqual([...new Set(secrets)], ['COOLIFY_API_TOKEN'], 'the one secret is the Coolify token');
assert.ok(!/echo[^\n]*\$\{?COOLIFY_API_TOKEN|set -x|--verbose|\s-v\s/.test(code.split('\n').filter((line) => !line.includes('::add-mask::')).join('\n')), 'the token is never echoed and the shell never traces');
assert.ok(code.includes('::add-mask::$COOLIFY_API_TOKEN'), 'the token is masked in the log');
assert.ok(code.includes('https://*) ;; *) echo "::error::The variable COOLIFY_URL must start with https://"'), 'only an https address is called');
assert.ok(/\^\[A-Za-z0-9\]\{8,40\}\$/.test(code), 'the resource id is checked before it goes into an address');
assert.ok(/concurrency:\n  group: deploy-coolify\n  cancel-in-progress: false/.test(code), 'a second request waits, it is not dropped');

// ---- 3. The school-hours hold, run for real with a stand-in clock ----------------------------------------------------------------
const lines = code.split('\n');
const start = lines.findIndex((line) => line.includes('- name: Hold an automatic deployment back during school hours'));
const runAt = lines.findIndex((line, index) => index > start && /^\s+run: \|$/.test(line));
const stop = lines.findIndex((line, index) => index > runAt && /^      - name:/.test(line));
const script = lines.slice(runAt + 1, stop).map((line) => line.replace(/^          /, '')).join('\n');
assert.ok(script.includes('TZ=Asia/Riyadh'), 'the clock is the Saudi clock');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khotwa-deploy-'));
try {
  fs.writeFileSync(path.join(dir, 'date'), '#!/bin/sh\ncase "$1" in +%u) echo "$FAKE_DAY";; +%H%M) echo "$FAKE_TIME";; *) exit 1;; esac\n', {mode: 0o755});
  const hold = (event, day, time, anytime = '') => {
    const out = path.join(dir, 'out');
    fs.writeFileSync(out, '');
    fs.writeFileSync(path.join(dir, 'summary'), '');
    execFileSync('bash', ['-c', script], {env: {PATH: `${dir}:${process.env.PATH}`, EVENT: event, ANYTIME: anytime, FAKE_DAY: String(day), FAKE_TIME: time, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: path.join(dir, 'summary')}, stdio: 'pipe'});
    return fs.readFileSync(out, 'utf8').trim();
  };
  assert.equal(hold('workflow_run', 7, '0930'), 'hold=true', 'Sunday morning, automatic: held back');
  assert.equal(hold('workflow_run', 4, '1459'), 'hold=true', 'Thursday 14:59, automatic: held back');
  assert.equal(hold('workflow_run', 4, '1500'), 'hold=false', 'Thursday 15:00, automatic: allowed');
  assert.equal(hold('workflow_run', 1, '0559'), 'hold=false', 'before 06:00: allowed');
  assert.equal(hold('workflow_run', 1, '0600'), 'hold=true', 'at 06:00: held back');
  assert.equal(hold('workflow_run', 5, '0930'), 'hold=false', 'Friday: allowed');
  assert.equal(hold('workflow_run', 6, '0930'), 'hold=false', 'Saturday: allowed');
  assert.equal(hold('workflow_run', 3, '1000', 'true'), 'hold=false', 'with COOLIFY_DEPLOY_ANYTIME the hold is off');
  assert.equal(hold('workflow_dispatch', 3, '1000'), 'hold=false', 'a run by hand is never held back');
  assert.ok(fs.readFileSync(path.join(dir, 'summary'), 'utf8') === '', 'nothing is written to the summary when nothing is held');
} finally {
  fs.rmSync(dir, {recursive: true, force: true});
}
console.log('deploy workflow: OK');
