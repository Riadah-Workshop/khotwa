// Online top-up of the cafeteria wallet (docs/ONLINE-TOPUP.md).
//
// Part 1 pins the pure rules (amounts, keys, the signed webhook address, the provider's answers).
// Part 2 runs the real routes through the real gateway against a fake payment provider that records every request, and pins the one thing that matters:
//   the wallet is credited only when the provider itself says "paid, in riyals, for exactly the amount we asked", and exactly once,
//   however many times, in what order, or from how many places (webhook, the parent's screen) we are asked.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertions} from './support/checks.mjs';
import {createHarness, ORIGIN} from './support/school-harness.mjs';
import {seedCafeterias} from './support/cafeteria-seed.mjs';
import {API_BASE, TOPUP, appOrigin, basicAuth, invoiceBody, moyasarKeyMode, providerState, readInvoice, safeEqual, topupMinor, webhookToken, UUID} from '../lib/fushati/payment-rules.ts';

let checks = 0;
const {ok, eq, deep} = assertions(() => checks++);

// ---- part 1: the rules ---------------------------------------------------------------------------------------------------------------
for (const [input, minor] of [['50', 5000], ['50.5', 5050], ['75.50', 7550], ['10', 1000], ['1000', 100000], [' 20 ', 2000], ['٥٠', 5000], ['50,5', 5050], [50, 5000], [12.5, 1250], ['0010', 1000]]) {
  deep(topupMinor(input), {ok: true, minor}, `${JSON.stringify(input)} is ${minor} halalas`);
}
for (const [input, problem] of [['9.99', 'min'], ['0', 'min'], ['1000.01', 'max'], ['5000', 'max'], ['', 'format'], ['abc', 'format'], ['1e3', 'format'], ['-50', 'format'], ['50.555', 'format'], [null, 'format'], [undefined, 'format'], [{}, 'format'], [NaN, 'format'], [Infinity, 'format'], ['1234567', 'format']]) {
  deep(topupMinor(input), {ok: false, problem}, `${JSON.stringify(input)} is refused as ${problem}`);
}
ok(0.1 + 0.2 !== 0.3 && topupMinor('0.30').ok === false && topupMinor('10.30').minor === 1030, 'money is never a float on the way');

eq(moyasarKeyMode('sk_test_abcdefghij1234567890'), 'test', 'a test secret key');
eq(moyasarKeyMode('sk_live_abcdefghij1234567890'), 'live', 'a live secret key');
for (const bad of ['pk_test_abcdefghij1234567890', 'pk_live_abcdefghij1234567890', 'sk_test_short', 'sk_prod_abcdefghij1234567890', '', undefined, null, 5, 'sk_test_abcdefghij1234567890\n; x']) eq(moyasarKeyMode(bad), null, `${JSON.stringify(bad)} is not accepted as the secret key (a publishable key cannot read invoices)`);
eq(basicAuth('sk_test_abcdefghij1234567890'), `Basic ${btoa('sk_test_abcdefghij1234567890:')}`, 'HTTP Basic: the key is the user name, the password is empty');

eq(appOrigin({KHOTWA_APP_URL: 'https://khotwa-ksa.com'}), 'https://khotwa-ksa.com', 'the exact public origin');
eq(appOrigin({KHOTWA_PUBLIC_ORIGINS: 'https://a.example.com,https://b.example.com'}), 'https://a.example.com', 'the first public origin when there is no app address');
for (const bad of ['http://khotwa-ksa.com', 'https://khotwa-ksa.com/app', 'https://khotwa-ksa.com/?x=1', 'https://u:p@khotwa-ksa.com', 'khotwa-ksa.com', '']) eq(appOrigin({KHOTWA_APP_URL: bad}), null, `${bad || '(empty)'} is not a usable return address`);

const SECRET = 'a-session-secret-of-at-least-thirty-two-characters';
const PID = '11111111-2222-4333-8444-555555555555';
const token = await webhookToken(SECRET, PID);
ok(/^[0-9a-f]{64}$/.test(token), 'the webhook signature is 64 hex characters');
eq(await webhookToken(SECRET, PID), token, 'the same payment always gets the same signature');
ok(token !== await webhookToken(SECRET, '11111111-2222-4333-8444-555555555556'), 'another payment gets another signature');
ok(token !== await webhookToken(SECRET + 'x', PID), 'another secret gives another signature');
ok(safeEqual(token, token) && !safeEqual(token, token.slice(0, 63) + (token.endsWith('0') ? '1' : '0')) && !safeEqual(token, '') && !safeEqual('', '') && !safeEqual(token, undefined) && !safeEqual(5, 5), 'the comparison is exact and refuses empty or foreign values');
ok(UUID.test(PID) && !UUID.test('not-an-id') && !UUID.test(PID + 'x') && !UUID.test(`${PID}'; DROP TABLE x;--`), 'payment ids are UUIDs');

const at = new Date('2026-12-13T10:00:00.000Z');
const body = invoiceBody({id: PID, amountMinor: 5000, origin: 'https://khotwa-ksa.com', token, now: at});
deep(Object.keys(body).sort(), ['amount', 'back_url', 'callback_url', 'currency', 'description', 'expired_at', 'success_url'], 'the invoice request carries these fields and nothing else');
eq(body.amount, 5000, 'in halalas');
eq(body.currency, 'SAR', 'in riyals');
ok(body.callback_url === `https://khotwa-ksa.com/api/webhooks/moyasar?pid=${PID}&t=${token}`, 'the call-back address carries the payment id and its signature');
eq(body.success_url, `https://khotwa-ksa.com/parent?topup=${PID}`, 'the parent comes back to the parent page, with the payment id');
eq(body.expired_at, '2026-12-13T11:00:00.000Z', 'an hour to pay');
ok(!/05\d{8}|student|طالب/.test(JSON.stringify(body)), 'no phone number and no child is in what the provider is told');

for (const [status, state] of [['paid', 'paid'], ['refunded', 'refunded'], ['failed', 'failed'], ['canceled', 'failed'], ['expired', 'failed'], ['voided', 'failed'], ['initiated', 'pending'], ['on_hold', 'pending'], ['something_new', 'pending'], [undefined, 'pending'], [null, 'pending'], [{}, 'pending'], ['PAID', 'pending']]) {
  eq(providerState(status), state, `${JSON.stringify(status)} -> ${state}: only an exact "paid" can ever credit`);
}
deep(readInvoice({id: 'inv_abcdefgh12', status: 'paid', amount: 5000, currency: 'sar', url: 'http://checkout.moyasar.com/invoices/inv_abcdefgh12'}), {ref: 'inv_abcdefgh12', url: 'https://checkout.moyasar.com/invoices/inv_abcdefgh12', state: 'paid', amountMinor: 5000, currency: 'SAR'}, 'an invoice is read, the page address forced to https');
for (const bad of [null, 'x', 5, {}, {id: 'x', amount: 5000}, {id: 'inv_abcdefgh12', amount: 50.5}, {id: 'inv_abcdefgh12', amount: -1}, {id: 'inv_abcdefgh12', amount: '5000'}, {id: 'inv_abcdefgh12/../x', amount: 5000}, {id: 'inv_abcdefgh12', amount: 5000, url: 'https://evil.example.com/pay'}, {id: 'inv_abcdefgh12', amount: 5000, url: 'https://moyasar.com.evil.example/pay'}, {id: 'inv_abcdefgh12', amount: 5000, url: 'https://u:p@checkout.moyasar.com/x'}, {id: 'inv_abcdefgh12', amount: 5000, url: 'javascript:alert(1)'}]) {
  eq(readInvoice(bad), null, `${JSON.stringify(bad)?.slice(0, 80)} is not an invoice`);
}

// ---- part 2: the routes, against a fake provider --------------------------------------------------------------------------------------
const KEY = 'sk_test_abcdefghij1234567890';
const real = globalThis.fetch;
const provider = {invoices: new Map(), calls: [], down: false, createStatus: 201, nextCreate: null};
let counter = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith(API_BASE)) return real(input, init);
  const method = init.method || 'GET';
  provider.calls.push({url, method, authorization: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null});
  if (provider.down) throw new TypeError('network down');
  const invoicePath = url.slice(API_BASE.length);
  if (method === 'POST' && invoicePath === '/invoices') {
    if (provider.createStatus !== 201) return new Response('{}', {status: provider.createStatus});
    const request = JSON.parse(init.body);
    const id = `inv_${String(++counter).padStart(10, '0')}`;
    const invoice = {id, status: 'initiated', amount: request.amount, currency: request.currency, url: `https://checkout.moyasar.com/invoices/${id}`, ...(provider.nextCreate || {})};
    provider.nextCreate = null;
    provider.invoices.set(id, invoice);
    return Response.json(invoice, {status: 201});
  }
  const match = /^\/invoices\/([A-Za-z0-9_-]+)$/.exec(invoicePath);
  if (method === 'GET' && match && provider.invoices.has(match[1])) return Response.json(provider.invoices.get(match[1]));
  return new Response('{}', {status: 404});
};

const harness = await createHarness();
try {
  const {sessions, schoolByKey, seeded, serve, DB, env} = harness;
  const a = schoolByKey.a, b = schoolByKey.b;
  const {cafe, student} = await seedCafeterias({DB, seeded, schoolByKey});
  const parentA = sessions.parent.a, parentB = sessions.parent.b;
  const phoneA = `05${a.digits}`;
  const one = async (sql, ...params) => DB.prepare(sql).bind(...params).first();
  const balance = async () => (await one('SELECT balance_minor AS n FROM fushati_accounts WHERE id=?', 'acct-a')).n;
  const credits = async () => (await one("SELECT COUNT(*) AS n FROM fushati_ledger WHERE account_id='acct-a' AND entry_type='transfer'")).n;
  const json = async (response) => { const text = await response.text(); return {status: response.status, text, json: text.startsWith('{') ? JSON.parse(text) : null}; };
  const start = async (cookie, data) => json(await serve(cookie, '/api/fushati/topup', {method: 'POST', body: {cafeteriaId: cafe.a, studentId: student.a, ...data}}));
  const read = async (cookie, query) => json(await serve(cookie, `/api/fushati/topup?${query}`));
  const hook = async (id, tokenValue) => {
    const signed = tokenValue ?? await webhookToken(env.KHOTWA_SESSION_SECRET, id);
    return json(await serve('', `/api/webhooks/moyasar?pid=${id}&t=${signed}`, {method: 'POST', body: {type: 'payment_paid', data: {note: 'whatever the body says is never read'}}}));
  };
  const bootstrap = async (cookie) => json(await serve(cookie, '/api/fushati?op=bootstrap'));
  const setStatus = (ref, patch) => provider.invoices.set(ref, {...provider.invoices.get(ref), ...patch});
  const payment = (id) => one('SELECT * FROM fushati_online_payments WHERE id=?', id);

  // -- switched off until the owner adds the key -------------------------------------------------------------------------------------
  delete env.MOYASAR_SECRET_KEY; delete env.KHOTWA_APP_URL;
  const off = await bootstrap(parentA);
  eq(off.status, 200, 'parent bootstrap works'); eq(off.json.onlineTopup.enabled, false, 'without the key the online option is off');
  eq((await start(parentA, {amount: '50'})).status, 503, 'and starting a payment is refused');
  eq((await hook(PID)).status, 503, 'and the webhook is not served');
  eq(provider.calls.length, 0, 'the provider was not contacted');
  env.MOYASAR_SECRET_KEY = 'pk_test_abcdefghij1234567890'; env.KHOTWA_APP_URL = 'https://khotwa-test.example.com';
  eq((await bootstrap(parentA)).json.onlineTopup.enabled, false, 'a publishable key does not switch it on');
  env.MOYASAR_SECRET_KEY = KEY; env.KHOTWA_APP_URL = 'http://khotwa-test.example.com';
  eq((await bootstrap(parentA)).json.onlineTopup.enabled, false, 'a return address that is not https does not switch it on');
  env.KHOTWA_APP_URL = 'https://khotwa-test.example.com';
  const on = (await bootstrap(parentA)).json.onlineTopup;
  deep(on, {enabled: true, mode: 'test', minMinor: TOPUP.minMinor, maxMinor: TOPUP.maxMinor}, 'with a good key and address it is on, and says it is the test mode');
  ok(!JSON.stringify(on).includes(KEY), 'the key is never sent to the browser');

  // -- who may start one, and what --------------------------------------------------------------------------------------------------------
  for (const [who, cookie] of [['the system administrator', sessions.admin.default], ['a cafeteria administrator', sessions.fushatiAdmin], ['a cafeteria agent', sessions.fushatiAgent]]) {
    const refused = await start(cookie, {amount: '50'});
    ok([401, 403].includes(refused.status), `${who} cannot start an online top-up (HTTP ${refused.status})`);
  }
  eq((await start('', {amount: '50'})).status === 200, false, 'nobody signed out can');
  eq((await start(parentB, {amount: '50'})).status, 403, 'a parent cannot fund a child who is not theirs');
  for (const [amount, status] of [['9.99', 400], ['1000.01', 400], ['abc', 400], ['', 400], [undefined, 400], ['-50', 400], ['1e3', 400]]) eq((await start(parentA, {amount})).status, status, `amount ${JSON.stringify(amount)} is refused`);
  eq((await json(await serve(parentA, '/api/fushati/topup', {method: 'POST', body: {cafeteriaId: 'x', studentId: student.a, amount: '50'}}))).status, 400, 'a bad cafeteria id is refused');
  eq((await json(await serve(parentA, '/api/fushati/topup', {method: 'POST', body: {cafeteriaId: cafe.a, studentId: student.a, amount: '50'}, headers: {origin: 'https://evil.example.com'}}))).status, 403, 'a request from another site is refused');
  eq((await json(await serve(parentA, '/api/fushati/topup', {method: 'POST', body: {cafeteriaId: cafe.b, studentId: student.a, amount: '50'}}))).status, 403, "a child cannot be funded in another school's cafeteria");
  eq(provider.calls.length, 0, 'none of that reached the provider');
  eq((await one('SELECT COUNT(*) AS n FROM fushati_online_payments')).n, 0, 'and nothing was recorded');

  // -- start one -----------------------------------------------------------------------------------------------------------------------------
  const first = await start(parentA, {amount: '50'});
  eq(first.status, 200, `a payment starts: HTTP ${first.status} ${first.text.slice(0, 200)}`);
  const id1 = first.json.id;
  ok(UUID.test(id1) && /^https:\/\/checkout\.moyasar\.com\/invoices\/inv_/.test(first.json.url), 'the parent gets the provider\'s page');
  const call = provider.calls.at(-1);
  eq(call.authorization, basicAuth(KEY), 'the provider is called with the secret key');
  eq(call.body.amount, 5000, 'for 50 riyals in halalas'); eq(call.body.currency, 'SAR', 'in riyals');
  ok(call.body.callback_url.includes(`pid=${id1}`) && call.body.callback_url.includes(`t=${await webhookToken(env.KHOTWA_SESSION_SECRET, id1)}`), 'the call-back address is signed');
  ok(!JSON.stringify(call.body).includes(phoneA) && !JSON.stringify(call.body).includes(a.marker), 'the provider is told neither the phone nor the school');
  const row1 = await payment(id1);
  deep([row1.status, row1.amount_minor, row1.parent_phone, row1.account_id, row1.cafeteria_id, row1.provider, row1.note], ['created', 5000, phoneA, 'acct-a', cafe.a, 'moyasar', ''], 'the attempt is recorded before the parent is sent away');
  ok(row1.provider_ref.startsWith('inv_') && row1.checkout_url === first.json.url, 'with the provider\'s invoice');
  eq(await balance(), 5000, 'nothing is credited by starting');

  // -- forged calls ------------------------------------------------------------------------------------------------------------------------
  const calls = provider.calls.length;
  const goodToken = await webhookToken(env.KHOTWA_SESSION_SECRET, id1);
  for (const [label, id, tokenValue] of [['no signature', id1, ''], ['a wrong signature', id1, 'a'.repeat(64)], ['a short signature', id1, goodToken.slice(0, 63)], ['a long signature', id1, goodToken + '0'], ['another payment\'s signature', id1, await webhookToken(env.KHOTWA_SESSION_SECRET, PID)], ['a bad payment id', 'not-an-id', goodToken], ['an unknown payment', PID, await webhookToken(env.KHOTWA_SESSION_SECRET, PID)]]) {
    const refused = await json(await serve('', `/api/webhooks/moyasar?pid=${id}&t=${tokenValue}`, {method: 'POST', body: {}}));
    if (label === 'an unknown payment') { eq(refused.status, 200, 'a signed call for a payment that no longer exists is answered quietly so the provider stops retrying'); } else eq(refused.status, 403, `${label}: refused`);
  }
  eq(provider.calls.length, calls, 'a forged call makes no request to the provider');
  eq((await serve('', `/api/webhooks/moyasar?pid=${id1}&t=${goodToken}`, {method: 'GET'}).catch((error) => ({status: 'threw', error}))).status === 200, false, 'a GET does not credit anything');
  // Even a perfectly signed call credits nothing while the provider says the invoice is not paid.
  const unpaid = await hook(id1);
  eq(unpaid.status, 200, 'a signed call is answered');
  eq(provider.calls.at(-1).method, 'GET', 'by asking the provider about the invoice');
  eq((await payment(id1)).status, 'created', 'it is still waiting');
  eq(await balance(), 5000, 'and nothing was credited');

  // -- the amount must match --------------------------------------------------------------------------------------------------------
  const wrong = (await start(parentA, {amount: '20'})).json.id;
  setStatus((await payment(wrong)).provider_ref, {status: 'paid', amount: 100});
  await hook(wrong);
  deep([(await payment(wrong)).status, (await payment(wrong)).note, await balance()], ['review', 'amount_mismatch', 5000], 'paid for a different amount: nothing credited, a person must look');
  const dollars = (await start(parentA, {amount: '20'})).json.id;
  setStatus((await payment(dollars)).provider_ref, {status: 'paid', currency: 'USD'});
  await hook(dollars);
  deep([(await payment(dollars)).status, (await payment(dollars)).note, await balance()], ['review', 'amount_mismatch', 5000], 'paid in another currency: nothing credited');
  setStatus((await payment(dollars)).provider_ref, {status: 'paid', currency: 'SAR'});
  await hook(dollars);
  eq(await balance(), 5000, 'and a payment put on review is not credited by asking again');

  // -- the provider lies about the invoice id -------------------------------------------------------------------------------
  const other = (await start(parentA, {amount: '20'})).json.id;
  const otherRef = (await payment(other)).provider_ref;
  provider.invoices.set(otherRef, {id: 'inv_someone_else1', status: 'paid', amount: 2000, currency: 'SAR', url: 'https://checkout.moyasar.com/invoices/x'});
  await hook(other);
  deep([(await payment(other)).status, await balance()], ['created', 5000], 'an answer about a different invoice is ignored');
  provider.invoices.set(otherRef, {id: otherRef, status: 'failed', amount: 2000, currency: 'SAR'});
  await hook(other);
  eq((await payment(other)).status, 'failed', 'a failed invoice closes the attempt');
  setStatus(otherRef, {status: 'paid'});
  await hook(other);
  deep([(await payment(other)).status, await balance()], ['failed', 5000], 'a closed attempt never credits, whatever the provider says later');

  // -- paid: credited exactly once, from every direction -------------------------------------------------------------------
  setStatus(row1.provider_ref, {status: 'paid'});
  const results = await Promise.all([hook(id1), hook(id1), hook(id1), read(parentA, `id=${id1}`), read(parentA, `id=${id1}`), read(parentA, `cafeteriaId=${cafe.a}&studentId=${student.a}`)]);
  ok(results.every((r) => r.status === 200), `six overlapping asks are all answered: ${results.map((r) => r.status)}`);
  eq(await balance(), 10000, 'the wallet got 50 riyals');
  eq(await credits(), 1, 'in one ledger row');
  const ledger = await one("SELECT * FROM fushati_ledger WHERE account_id='acct-a' AND entry_type='transfer' AND reference_id=?", id1);
  deep([ledger.amount_minor, ledger.description], [5000, 'شحن رصيد إلكتروني'], 'whose reference is our own payment id');
  const paid = await payment(id1);
  deep([paid.status, paid.note], ['paid', ''], 'the payment is marked paid');
  ok(paid.paid_at && paid.paid_at >= paid.created_at, 'with the time');
  for (let again = 0; again < 3; again++) { await hook(id1); await read(parentA, `id=${id1}`); }
  deep([await balance(), await credits()], [10000, 1], 'asking again, later, changes nothing');
  eq((await json(await serve(parentA, `/api/fushati?op=history&cafeteriaId=${cafe.a}&studentId=${student.a}`))).json.ledger.filter((entry) => entry.description === 'شحن رصيد إلكتروني').length, 1, 'the parent sees it in the child\'s history, once');

  // -- what the parent sees --------------------------------------------------------------------------------------------------------------
  const listed = await read(parentA, `cafeteriaId=${cafe.a}&studentId=${student.a}`);
  eq(listed.status, 200, 'the parent can list the child\'s online top-ups');
  const mine = listed.json.payments.find((p) => p.id === id1);
  deep([mine.status, mine.amountMinor, mine.checkoutUrl, mine.text.ar], ['paid', 5000, '', 'تم الدفع وأُضيف الرصيد'], 'the paid one has no page to go back to');
  ok(!listed.text.includes(phoneA) && !/provider_ref|parent_phone|inv_0/.test(listed.text), 'and no phone number, provider reference or invoice id');
  const openOne = (await start(parentA, {amount: '15'})).json;
  const openListed = (await read(parentA, `cafeteriaId=${cafe.a}&studentId=${student.a}`)).json.payments.find((p) => p.id === openOne.id);
  deep([openListed.status, openListed.checkoutUrl], ['created', openOne.url], 'an open one carries its page address so the parent can go back to it');
  await DB.prepare("UPDATE fushati_online_payments SET status='failed' WHERE id=?").bind(openOne.id).run();
  eq((await read(parentB, `id=${id1}`)).status, 404, 'another parent cannot read or settle this payment');
  eq((await read(parentB, `cafeteriaId=${cafe.a}&studentId=${student.a}`)).status, 403, 'nor list this child\'s');
  eq((await read(sessions.fushatiAgent, `id=${id1}`)).status === 200, false, 'an agent cannot read it');
  eq((await read(parentA, 'id=not-an-id')).status, 404, 'a bad id is not found');

  // -- the provider is down / slow ------------------------------------------------------------------------------------------------------
  const third = (await start(parentA, {amount: '30'})).json.id;
  setStatus((await payment(third)).provider_ref, {status: 'paid', amount: 3000});
  provider.down = true;
  const down = await hook(third);
  eq(down.status, 503, 'the provider cannot be asked: the webhook says "try again" so the provider retries');
  deep([(await payment(third)).status, await balance()], ['created', 10000], 'and nothing changed');
  const waiting = await read(parentA, `id=${third}`);
  deep([waiting.status, waiting.json.payment.status, waiting.json.payment.verified], [200, 'created', false], 'the parent is told it is not confirmed yet');
  provider.down = false;
  eq((await read(parentA, `cafeteriaId=${cafe.a}&studentId=${student.a}`)).status, 200, 'listing settles what is open');
  deep([(await payment(third)).status, await balance()], ['paid', 13000], 'the next look credits it, even though the provider\'s call never arrived');

  // -- an account switched off when the money arrives ------------------------------------------------------------------------------
  const fourth = (await start(parentA, {amount: '40'})).json.id;
  setStatus((await payment(fourth)).provider_ref, {status: 'paid', amount: 4000});
  await DB.prepare("UPDATE fushati_accounts SET active=0 WHERE id='acct-a'").run();
  eq((await hook(fourth)).status, 200, 'answered');
  deep([(await payment(fourth)).status, (await payment(fourth)).note, await balance()], ['review', 'account_inactive', 13000], 'the money is not lost and not credited to a switched-off account: it waits for a person');
  eq((await start(parentA, {amount: '20'})).status, 409, 'and no new payment starts for a switched-off account');
  await DB.prepare("UPDATE fushati_accounts SET active=1 WHERE id='acct-a'").run();
  await read(parentA, `id=${fourth}`);
  deep([(await payment(fourth)).status, await balance(), await credits()], ['paid', 17000, 3], 'once the account is switched on again, the next look credits it');

  // -- refunded --------------------------------------------------------------------------------------------------------------------------------
  setStatus(row1.provider_ref, {status: 'refunded'});
  await hook(id1);
  deep([(await payment(id1)).status, (await payment(id1)).note, await balance()], ['review', 'refunded_after_credit', 17000], 'a refund after the credit is flagged for a person, nothing is taken back by itself');
  const fifth = (await start(parentA, {amount: '25'})).json.id;
  setStatus((await payment(fifth)).provider_ref, {status: 'refunded', amount: 2500});
  await hook(fifth);
  deep([(await payment(fifth)).status, await balance()], ['refunded', 17000], 'refunded before it was ever credited: closed, nothing credited');

  // -- limits ---------------------------------------------------------------------------------------------------------------------------------------
  await DB.prepare("UPDATE fushati_online_payments SET status='failed' WHERE status='created'").run();
  for (let n = 0; n < TOPUP.openPerAccount; n++) eq((await start(parentA, {amount: '10'})).status, 200, `open payment ${n + 1} of ${TOPUP.openPerAccount}`);
  const blocked = await start(parentA, {amount: '10'});
  eq(blocked.status, 429, 'one more is refused until the open ones are finished');
  ok(blocked.json.error && !/payments/.test(blocked.json.error), 'with a message the parent can read');
  await DB.prepare("UPDATE fushati_online_payments SET status='failed' WHERE status='created'").run();
  const total = (await one('SELECT COUNT(*) AS n FROM fushati_online_payments WHERE parent_phone=?', phoneA)).n;
  await DB.prepare('UPDATE fushati_online_payments SET created_at=? WHERE parent_phone=?').bind(new Date().toISOString(), phoneA).run();
  const room = TOPUP.perParentPerDay - total;
  for (let n = 0; n < room; n++) await DB.prepare("INSERT INTO fushati_online_payments(id,account_id,cafeteria_id,school_id,parent_phone,amount_minor,status,created_at) VALUES(?,?,?,?,?,1000,'failed',?)").bind(crypto.randomUUID(), 'acct-a', cafe.a, a.id, phoneA, new Date().toISOString()).run();
  eq((await start(parentA, {amount: '10'})).status, 429, `after ${TOPUP.perParentPerDay} attempts in a day nothing more starts`);
  await DB.prepare('UPDATE fushati_online_payments SET created_at=? WHERE parent_phone=?').bind(new Date(Date.now() - 2 * 86_400_000).toISOString(), phoneA).run();
  eq((await start(parentA, {amount: '10'})).status, 200, 'the next day it works again');
  await DB.prepare("UPDATE fushati_online_payments SET status='failed' WHERE status='created'").run();

  // -- the provider refuses or answers nonsense when the invoice is made ---------------------------------------------------------------
  const before = (await one('SELECT COUNT(*) AS n FROM fushati_online_payments')).n;
  provider.createStatus = 500;
  const broken = await start(parentA, {amount: '10'});
  eq(broken.status, 502, 'the provider refuses: the parent is told to try again');
  provider.createStatus = 201;
  deep([(await one("SELECT status,note FROM fushati_online_payments WHERE status='failed' AND note='invoice_not_created'"))?.status, (await one('SELECT COUNT(*) AS n FROM fushati_online_payments')).n], ['failed', before + 1], 'the attempt is closed as failed, not left open');
  provider.nextCreate = {amount: 99999};
  eq((await start(parentA, {amount: '10'})).status, 502, 'an invoice for another amount is not accepted');
  provider.nextCreate = {url: 'https://evil.example.com/pay'};
  eq((await start(parentA, {amount: '10'})).status, 502, 'nor a payment page on another site');
  provider.down = true;
  eq((await start(parentA, {amount: '10'})).status, 502, 'nor is a provider that cannot be reached a crash');
  provider.down = false;
  eq((await one("SELECT COUNT(*) AS n FROM fushati_online_payments WHERE status='created'")).n, 0, 'no failed start is left open');
  eq(await balance(), 17000, 'and through all of this the wallet only ever moved by the three real payments');

  // -- the ledger can only be credited once per payment, by the database itself ------------------------------------------------------------
  await assert.rejects(() => DB.prepare("INSERT INTO fushati_ledger(id,account_id,amount_minor,entry_type,reference_id,description,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(), 'acct-a', 5000, 'transfer', id1, 'again', new Date().toISOString()).run(), /UNIQUE/, 'a second credit for the same payment is impossible');
  checks++;

  // -- the source, read ------------------------------------------------------------------------------------------------------------------------------
  const source = (file) => readFileSync(file, 'utf8');
  const rules = source('lib/fushati/payment-rules.ts'), topup = source('lib/fushati/online-topup.ts'), webhook = source('app/api/webhooks/moyasar/route.ts'), route = source('app/api/fushati/topup/route.ts');
  ok(!/\.json\(\)|\.text\(\)|formData|req\.body/.test(webhook), 'the webhook never reads the body of the call');
  ok(/safeEqual\(token/.test(webhook) && /webhookToken/.test(webhook), 'the webhook checks the signature in constant time');
  ok(!/MOYASAR_SECRET_KEY/.test(route + webhook + rules.replace(/\/\/.*$/gm, '')), 'the key is read in one place (the library), not in the routes');
  ok(!/console\.(log|error|warn)\([^)]*(KEY|Authorization|secret)/i.test(topup + route + webhook), 'nothing logs the key or the Authorization header');
  ok(/ON CONFLICT\(entry_type,reference_id\) DO NOTHING/.test(topup) && /status='created'/.test(topup), 'the credit is idempotent and guarded by the status');
  ok(!/UPDATE fushati_accounts/.test(topup + route + webhook), 'the balance is moved only by the ledger trigger, never by hand');
  ok(source('lib/standalone-auth.ts').includes("path==='/api/webhooks/moyasar'&&request.method==='POST'"), 'the gateway lets only a POST through to the webhook');
  ok(source('cloudflare-env.d.ts').includes('MOYASAR_SECRET_KEY') && source('scripts/launch-vps-preview.mjs').includes("'MOYASAR_SECRET_KEY'"), 'the key is a declared setting that reaches the app');
  ok(!/MOYASAR_SECRET_KEY|sk_(test|live)_[A-Za-z0-9]{10}/.test(source('Dockerfile') + source('.github/workflows/ci.yml')), 'no key in the image or the pipeline');

  console.log(`Online top-up: ${checks} checks passed: only an exact "paid", in riyals, for the exact amount, from the provider's own answer credits the wallet, once, from any number of calls; forged, replayed, late, partial, refunded and failed cases never do.`);
} finally {
  globalThis.fetch = real;
  await harness.close();
}
