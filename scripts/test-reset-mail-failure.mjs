// «Forgot password» when the mail cannot leave (lib/password-reset.ts, docs/ACCOUNT-SECURITY.md «When the mail does not arrive»), through the real gateway on a real database.
//
//   - the page says the same thing whether the mail left or not (no account enumeration, nothing to see for the person)
//   - the reason is kept for the system administrator: one counted line in the Diagnostics tab with the safe code and what to check
//   - the line never holds an address, a link, a token or a server reply
//   - only real, active accounts leave a line; an unknown address, a bad address and a used-up allowance leave nothing
//   - a mail that could not leave does not use up the person's three tries in the hour, and the withdrawn link is gone
//   - when the setting is fixed the next try sends the mail
import assert from 'node:assert/strict';
import {assertions} from './support/checks.mjs';
import {createHarness, ORIGIN} from './support/school-harness.mjs';
import {RESET_PER_EMAIL, mailSettingsProblem} from '../lib/password-reset.ts';
import {diagnosticsSnapshot} from '../lib/app-diagnostics.ts';

let checks = 0;
const {ok, eq} = assertions(() => { checks++; });
const same = (actual, expected, message) => { assert.deepStrictEqual(actual, expected, message); checks++; };

const harness = await createHarness();
const {gateway, env, DB} = harness;
const SETTINGS = {
  KHOTWA_APP_URL: ORIGIN, KHOTWA_FROM_EMAIL: 'noreply@example.com', KHOTWA_SMTP_USER: 'noreply@example.com', KHOTWA_SMTP_PASSWORD: 'smtp-secret-for-test',
  KHOTWA_SMTP_RELAY_URL: 'http://127.0.0.1/internal/mail', KHOTWA_SMTP_RELAY_TOKEN: 'r'.repeat(40)
};
const reset = () => { for (const key of Object.keys(SETTINGS)) delete env[key]; delete env.RESEND_API_KEY; Object.assign(env, SETTINGS); };
reset();

// The private relay: what it answers is decided by the test.
const outbox = [];
let relay = {status: 200, body: {}, throws: false};
let attempts = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url) === 'http://127.0.0.1/internal/mail') {
    attempts += 1;
    if (relay.throws) throw new TypeError('fetch failed');
    if (relay.status === 200) outbox.push(JSON.parse(init.body));
    return new Response(JSON.stringify(relay.body), {status: relay.status});
  }
  return realFetch(url, init);
};
let source = 0;
const post = (email, ip = `203.0.113.${++source}`) => gateway.handleKhotwaAuthentication(new Request(ORIGIN + '/forgot-password', {
  method: 'POST', headers: {origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip}, body: new URLSearchParams({email, ui_lang: 'ar'}).toString()
}), env).then(async (r) => ({status: r.response.status, html: await r.response.text()}));
const issues = async () => (await DB.prepare("SELECT message, detail, route, kind, role, channel, occurrences FROM khotwa_app_issues WHERE route = '/forgot-password' ORDER BY message").all()).results;
const clean = async () => { await DB.prepare("DELETE FROM khotwa_app_issues WHERE route = '/forgot-password'").run(); await DB.prepare('DELETE FROM khotwa_reset_limits').run(); outbox.length = 0; attempts = 0; };
const links = async () => (await DB.prepare("SELECT COUNT(*) AS n FROM khotwa_password_resets WHERE account_id = 'deputy-a' AND used_at IS NULL").first()).n;

try {
  // ---- the settings, named ---------------------------------------------------------------------------------------------------------------
  eq(mailSettingsProblem(SETTINGS), null, 'complete settings: nothing missing');
  eq(mailSettingsProblem({...SETTINGS, KHOTWA_FROM_EMAIL: ''}), 'EMAIL_SENDER_MISSING', 'no sender address');
  eq(mailSettingsProblem({...SETTINGS, KHOTWA_SMTP_PASSWORD: ''}), 'SMTP_CREDENTIALS_INCOMPLETE', 'a user name with no password');
  eq(mailSettingsProblem({...SETTINGS, KHOTWA_SMTP_USER: ''}), 'SMTP_CREDENTIALS_INCOMPLETE', 'a password with no user name');
  eq(mailSettingsProblem({KHOTWA_FROM_EMAIL: 'a@example.com'}), 'EMAIL_PROVIDER_NOT_CONFIGURED', 'no SMTP and no Resend key');
  eq(mailSettingsProblem({KHOTWA_FROM_EMAIL: 'a@example.com', RESEND_API_KEY: 're_x'}), null, 'Resend alone is complete');

  // ---- the same page, the reason kept ---------------------------------------------------------------------------------------------------
  const sent = await post('deputy-a@example.com');
  eq(outbox.length, 1, 'with a working relay the mail goes out');
  eq((await issues()).length, 0, 'and nothing is recorded');
  await clean();

  relay = {status: 502, body: {code: 'SMTP_AUTH_FAILED'}, throws: false};
  const refused = await post('deputy-a@example.com');
  eq(refused.html, sent.html, 'the mailbox refused the password: the person sees the very same page');
  eq(refused.status, 200, 'with a normal status');
  eq(outbox.length, 0, 'no mail left');
  eq(await links(), 0, 'the link that could not be delivered was withdrawn');
  const lines = await issues();
  eq(lines.length, 1, 'one line for the system administrator');
  eq(lines[0].message, 'Password reset e-mail was not sent: SMTP AUTH FAILED', 'the line names the safe code');
  ok(/كلمة المرور/.test(lines[0].detail), 'and says in words what to check');
  same([lines[0].kind, lines[0].channel, lines[0].occurrences], ['api', 'web', 1], 'as a failed request on the website, counted');
  ok(!/example\.com|reset-password|token|noreply|smtp-secret/i.test(JSON.stringify(lines)), 'the line holds no address, link, token or secret');

  // ---- the person is not punished for it -----------------------------------------------------------------------------------------------
  for (let i = 0; i < RESET_PER_EMAIL + 3; i++) await post('deputy-a@example.com');
  eq(attempts, 1 + RESET_PER_EMAIL + 3, `${RESET_PER_EMAIL + 3} more tries all reach the mailbox: failed mails do not use up the allowance`);
  eq((await issues())[0].occurrences, 1 + RESET_PER_EMAIL + 3, 'the same problem is one line counted again, not a new line each time');
  relay = {status: 200, body: {}, throws: false};
  await post('deputy-a@example.com');
  eq(outbox.length, 1, 'the moment the setting is right, the next try sends the mail');
  eq(await links(), 1, 'with one live link');
  await clean();

  // ---- the other reasons ----------------------------------------------------------------------------------------------------------------
  relay = {status: 200, body: {}, throws: true};
  await post('deputy-a@example.com');
  same((await issues()).map((line) => line.message), ['Password reset e-mail was not sent: SMTP STAGE CONNECT'], 'a relay that cannot be reached');
  await clean();

  relay = {status: 502, body: {code: 'SMTP_SENDER_MISMATCH'}, throws: false};
  await post('deputy-a@example.com');
  same((await issues()).map((line) => line.message), ['Password reset e-mail was not sent: SMTP SENDER MISMATCH'], 'a sender that is not the mailbox');
  await clean();
  relay = {status: 200, body: {}, throws: false};

  delete env.KHOTWA_FROM_EMAIL;
  await post('deputy-a@example.com');
  same((await issues()).map((line) => line.message), ['Password reset e-mail was not sent: EMAIL SENDER MISSING'], 'no sender address in the settings');
  eq(attempts, 0, 'nothing was sent to the relay, and no link was made');
  eq(await links(), 0, 'no link was left behind');
  reset(); await clean();

  delete env.KHOTWA_SMTP_PASSWORD;
  await post('deputy-a@example.com');
  same((await issues()).map((line) => line.message), ['Password reset e-mail was not sent: SMTP CREDENTIALS INCOMPLETE'], 'a mailbox with no password');
  reset(); await clean();

  delete env.KHOTWA_SMTP_USER; delete env.KHOTWA_SMTP_PASSWORD;
  await post('deputy-a@example.com');
  same((await issues()).map((line) => line.message), ['Password reset e-mail was not sent: EMAIL PROVIDER NOT CONFIGURED'], 'no mail provider at all');
  reset(); await clean();

  env.KHOTWA_APP_URL = 'http://khotwa.example/some/path';
  await post('deputy-a@example.com');
  same((await issues()).map((line) => line.message), ['Password reset e-mail was not sent: APP URL INVALID'], 'a public address that is not an https origin');
  reset(); await clean();

  // ---- who leaves a line ----------------------------------------------------------------------------------------------------------------
  relay = {status: 502, body: {code: 'SMTP_AUTH_FAILED'}, throws: false};
  await post('nobody-here@example.com');
  await post('not an email');
  await post('');
  eq((await issues()).length, 0, 'an unknown, a malformed and an empty address leave nothing (no noise, and no way to tell a real address)');
  eq(attempts, 0, 'and reach no mailbox');
  await DB.prepare("UPDATE khotwa_accounts SET active = 0 WHERE id = 'deputy-a'").run();
  await post('deputy-a@example.com');
  eq((await issues()).length, 0, 'an account that is switched off leaves nothing');
  await DB.prepare("UPDATE khotwa_accounts SET active = 1 WHERE id = 'deputy-a'").run();
  await clean();

  const sameIp = '203.0.113.200';
  for (let i = 0; i < RESET_PER_EMAIL + 2; i++) await post('manager-a@example.com', sameIp);
  const manager = (await issues())[0];
  eq(manager.occurrences, RESET_PER_EMAIL + 2, 'a failing mailbox is counted for every real try');
  await clean();

  // ---- the Diagnostics tab shows it ------------------------------------------------------------------------------------------------------
  await post('deputy-a@example.com');
  const snapshot = await diagnosticsSnapshot(DB, {mail: true, origins: true, storage: true});
  const shown = snapshot.issues.find((issue) => issue.route === '/forgot-password');
  ok(shown && shown.message === 'Password reset e-mail was not sent: SMTP AUTH FAILED', 'the system administrator\'s Diagnostics list carries the line');
  eq(shown.occurrences, 1, 'with how many times');
  eq(shown.role, 'system', 'from the server itself, not from a person');

  console.log(`reset mail failure: ${checks} checks passed`);
} finally {
  globalThis.fetch = realFetch;
  await harness.close();
}
