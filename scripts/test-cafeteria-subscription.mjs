// The cafeteria administrator's subscription, through the real gateway and routes on a real database.
//   - the rules: grace and warning states, calendar months, early payment loses nothing
//   - off by default: nobody sees or is charged anything until the system administrator turns it on
//   - only the cafeteria administrator pays and is warned; every other role is refused and free
//   - payment by bank transfer with a screenshot, approved or rejected by the system administrator only
//   - manual control: free days, extension, exact end date, exemption
//   - nothing is ever blocked: an expired subscription changes no existing feature
import assert from 'node:assert/strict';
import {runner} from './support/checks.mjs';
import fs from 'node:fs';
import {createHarness} from './support/school-harness.mjs';
import {PLANS, MAX_QUANTITY, addDays, addMonths, daysBetween, extension, freePeriod, isDay, nextStart, periodEnd, priceFor, subscriptionStatus} from '../lib/fushati/subscription.ts';
import {sniffReceiptType} from '../lib/fushati/receipt-type.ts';
import {daysText, formatDay, lengthText, money, statusLine} from '../app/fushati/subscription-ui.ts';

let checks = 0;
const check = runner(() => { checks += 1; });

// ---- 1. The rules (no database) ------------------------------------------------------------------------------------------------
await check('dates', () => {
  assert.ok(isDay('2026-02-28') && isDay('2024-02-29'));
  for (const bad of ['2026-02-29', '2026-13-01', '2026-00-10', '2026-1-1', '', null, 5, '2019-12-31', '2101-01-01', '2026-04-31']) assert.ok(!isDay(bad), String(bad));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-11-28', '2026-12-05'), 7);
  assert.equal(daysBetween('2026-12-05', '2026-11-28'), -7);
  assert.equal(daysBetween('2026-03-01', '2027-03-01'), 365);
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28', 'a short month ends on its last day');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29', 'leap year');
  assert.equal(addMonths('2026-11-15', 3), '2027-02-15');
  assert.equal(addMonths('2026-12-01', 12), '2027-12-01');
  assert.equal(addMonths('2026-12-31', -1), '2026-11-30');
});
await check('a period starts today, or after the current one when paying early', () => {
  assert.equal(nextStart('', '2026-11-28'), '2026-11-28', 'never subscribed');
  assert.equal(nextStart('2026-11-20', '2026-11-28'), '2026-11-28', 'lapsed: starts today');
  assert.equal(nextStart('2026-11-28', '2026-11-28'), '2026-11-29', 'ends today: the next day continues');
  assert.equal(nextStart('2026-12-20', '2026-11-28'), '2026-12-21', 'paying early loses nothing');
  assert.equal(nextStart('garbage', '2026-11-28'), '2026-11-28', 'an unreadable end date counts as none');
  assert.equal(periodEnd('2026-12-01', 'monthly', 1), '2026-12-31');
  assert.equal(periodEnd('2026-12-01', 'monthly', 3), '2027-02-28');
  assert.equal(periodEnd('2026-12-01', 'yearly', 1), '2027-11-30');
  assert.equal(periodEnd('2026-02-01', 'yearly', 2), '2028-01-31');
  assert.deepEqual(extension('', '2026-11-28', 'monthly', 1), {start: '2026-11-28', end: '2026-12-27'});
  assert.deepEqual(extension('2026-12-27', '2026-11-28', 'yearly', 1), {start: '2026-12-28', end: '2027-12-27'});
  assert.deepEqual(freePeriod('', '2026-11-28', 10), {start: '2026-11-28', end: '2026-12-07'});
  assert.deepEqual(freePeriod('2026-12-01', '2026-11-28', 7), {start: '2026-12-02', end: '2026-12-08'});
  assert.deepEqual(freePeriod('', '2026-11-28', 1), {start: '2026-11-28', end: '2026-11-28'}, 'one free day covers today');
});
await check('prices', () => {
  assert.equal(priceFor({monthlyMinor: 5000, yearlyMinor: 50000}, 'monthly', 3), 15000);
  assert.equal(priceFor({monthlyMinor: 5000, yearlyMinor: 50000}, 'yearly', 2), 100000);
  assert.deepEqual([...PLANS], ['monthly', 'yearly']);
  assert.deepEqual(MAX_QUANTITY, {monthly: 12, yearly: 5});
});
await check('status: off, exempt, none, active, ending, grace, expired', () => {
  const base = {enabled: true, exempt: false, today: '2026-11-28', graceDays: 7, reminderDays: 14, paidUntil: ''};
  const at = (paidUntil, more = {}) => subscriptionStatus({...base, paidUntil, ...more});
  assert.equal(at('2026-12-31', {enabled: false}).state, 'off');
  assert.equal(at('', {enabled: false}).notice, false, 'off shows nothing, even with no subscription');
  assert.equal(at('', {exempt: true}).state, 'exempt');
  assert.equal(at('2020-01-01', {exempt: true}).notice, false, 'exempt is never warned');
  assert.deepEqual([at('').state, at('').notice], ['none', true]);
  assert.deepEqual([at('garbage').state, at('2026-13-45').state], ['none', 'none']);
  const far = at('2027-03-01');
  assert.deepEqual([far.state, far.notice, far.tone, far.daysLeft], ['active', false, 'green', daysBetween('2026-11-28', '2027-03-01')]);
  assert.deepEqual([at('2026-12-12').state, at('2026-12-12').daysLeft], ['ending', 14], 'exactly the reminder window');
  assert.equal(at('2026-12-13').state, 'active', 'one day outside the window');
  assert.deepEqual([at('2026-11-28').state, at('2026-11-28').daysLeft, at('2026-11-28').notice], ['ending', 0, true], 'the last covered day is still covered');
  const grace = at('2026-11-27');
  assert.deepEqual([grace.state, grace.daysOver, grace.graceLeft, grace.notice, grace.tone], ['grace', 1, 6, true, 'amber']);
  assert.deepEqual([at('2026-11-21').state, at('2026-11-21').graceLeft], ['grace', 0], 'the last grace day');
  const expired = at('2026-11-20');
  assert.deepEqual([expired.state, expired.daysOver, expired.graceLeft, expired.notice, expired.tone], ['expired', 8, null, true, 'red']);
  assert.equal(at('2026-11-27', {graceDays: 0}).state, 'expired', 'no grace period: the warning starts at once');
  assert.equal(at('2026-11-28', {reminderDays: 0}).state, 'ending', 'a window of zero still warns on the last day');
  assert.equal(at('2026-11-29', {reminderDays: 0}).state, 'active');
});
await check('receipt files are recognised by their bytes', () => {
  assert.equal(sniffReceiptType(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0])), 'image/png');
  assert.equal(sniffReceiptType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0])), 'image/jpeg');
  assert.equal(sniffReceiptType(new TextEncoder().encode('%PDF-1.4 ...')), 'application/pdf');
  assert.equal(sniffReceiptType(new TextEncoder().encode('<script>alert(1)</script>')), null);
  assert.equal(sniffReceiptType(new Uint8Array([])), null);
});

// ---- 2. Through the gateway and the route -------------------------------------------------------------------------------------
const harness = await createHarness();
try {
  const {sessions, serve, DB, env, fushatiIds: ids} = harness;
  const objects = new Map();
  env.BUCKET = {
    async put(key, bytes) { objects.set(key, bytes); },
    async get(key) { return objects.has(key) ? {body: objects.get(key)} : null; },
    async delete(key) { objects.delete(key); },
  };
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;
  const riyadhToday = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

  const main = sessions.admin.default;
  const admin1 = sessions.fushatiAdmin, admin2 = sessions.fushatiAdmin2, admin3 = sessions.fushatiAdmin3;
  const others = {agent: sessions.fushatiAgent, 'a school agent': sessions.deputy.a, manager: sessions.manager.a, 'a parent': sessions.parent.a};
  const run = async (cookie, path, init) => {
    const response = await serve(cookie, path, init);
    const text = await response.text();
    return {status: response.status, json: text.startsWith('{') ? JSON.parse(text) : null, text, response};
  };
  const get = (cookie, query = '') => run(cookie, `/api/fushati/subscription${query}`);
  const act = (cookie, op, data) => run(cookie, '/api/fushati/subscription', {method: 'POST', body: {op, data}});
  const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5, 6]);
  const upload = (cookie, fields = {}, file = {bytes: PNG, name: 'transfer.png', type: 'image/png'}) => {
    const form = new FormData();
    const values = {plan: 'monthly', quantity: '1', amount: '100', reference: 'REF-0000001', ...fields};
    for (const [key, value] of Object.entries(values)) if (value !== undefined) form.set(key, value);
    if (file) form.set('file', new File([file.bytes], file.name, {type: file.type}));
    return run(cookie, '/api/fushati/subscription', {method: 'POST', body: form});
  };
  const goodSettings = {enabled: true, monthlyPrice: '100', yearlyPrice: '1000', graceDays: 7, reminderDays: 14, bankName: 'Al Rajhi', iban: 'SA0380000000608010167519', beneficiary: 'Khotwa Co'};
  const sub = async (userId) => (await rows('SELECT * FROM fushati_subscriptions WHERE user_id=?', userId))[0];
  const state = async (cookie) => (await get(cookie)).json?.status;

  // ---- 2a. Off by default: nothing visible, nothing to pay --------------------------------------------------------------------
  await check('off by default', async () => {
    const settings = (await rows('SELECT * FROM fushati_subscription_settings'))[0];
    assert.equal(settings.enabled, 0, 'a fresh database has subscriptions off');
    const view = await get(admin1);
    assert.equal(view.status, 200, view.text);
    assert.deepEqual(view.json, {role: 'fushati_admin', enabled: false}, 'the administrator learns nothing: no prices, no bank account, no warning');
    const attempt = await upload(admin1);
    assert.equal(attempt.status, 409, 'cannot pay while it is off');
    assert.equal((await rows('SELECT COUNT(*) n FROM fushati_subscription_payments'))[0].n, 0);
    const overview = await get(main);
    assert.equal(overview.json.role, 'main_admin');
    assert.equal(overview.json.enabled, false);
    assert.ok(overview.json.admins.length >= 3, 'the system administrator sees every cafeteria administrator');
    assert.ok(overview.json.admins.every((admin) => admin.status.state === 'off' && !admin.status.notice), 'nobody is warned while it is off');
  });

  // ---- 2b. Who may touch it ---------------------------------------------------------------------------------------------------
  await check('everyone but the cafeteria administrator and the system administrator is refused (and free)', async () => {
    for (const [who, cookie] of Object.entries(others)) {
      const read = await get(cookie);
      assert.ok([401, 403].includes(read.status), `${who} read -> ${read.status}`);
      assert.ok(!read.text.includes('monthlyMinor') && !read.text.includes('iban'), `${who} saw subscription data`);
      const write = await act(cookie, 'save-settings', goodSettings);
      assert.ok([401, 403].includes(write.status), `${who} write -> ${write.status}`);
      const paid = await upload(cookie);
      assert.ok([401, 403].includes(paid.status), `${who} pay -> ${paid.status}`);
    }
    assert.equal((await get('')).status, 401, 'signed out');
    for (const op of ['save-settings', 'review-payment', 'grant-days', 'extend', 'set-end', 'set-exempt']) {
      assert.equal((await act(admin1, op, {})).status, 403, `a cafeteria administrator cannot ${op}`);
    }
  });

  // ---- 2c. The system administrator sets it up -------------------------------------------------------------------------------
  await check('settings are validated, and subscriptions cannot be turned on with nothing to pay or nowhere to pay', async () => {
    const bad = [
      {...goodSettings, monthlyPrice: '0', yearlyPrice: '0'},
      {...goodSettings, bankName: ''},
      {...goodSettings, iban: ''},
      {...goodSettings, beneficiary: ''},
      {...goodSettings, iban: 'SA12'},
      {...goodSettings, iban: 'GB29NWBK60161331926819'},
      {...goodSettings, monthlyPrice: '-1'},
      {...goodSettings, monthlyPrice: 'abc'},
      {...goodSettings, yearlyPrice: '10000000'},
      {...goodSettings, graceDays: 366},
      {...goodSettings, graceDays: -1},
      {...goodSettings, graceDays: 1.5},
      {...goodSettings, reminderDays: 400},
      {...goodSettings, enabled: 'yes'},
    ];
    for (const settings of bad) assert.equal((await act(main, 'save-settings', settings)).status, 400, JSON.stringify(settings));
    assert.equal((await rows('SELECT enabled FROM fushati_subscription_settings'))[0].enabled, 0, 'every refusal changed nothing');
    // Prices may be saved while it is still off, and zero is allowed for a plan that is not offered.
    assert.equal((await act(main, 'save-settings', {...goodSettings, enabled: false, yearlyPrice: '0', iban: '', bankName: '', beneficiary: ''})).status, 200);
    assert.equal((await get(admin1)).json.enabled, false, 'still off');
    const saved = await act(main, 'save-settings', goodSettings);
    assert.equal(saved.status, 200, saved.text);
    const stored = (await rows('SELECT * FROM fushati_subscription_settings'))[0];
    assert.deepEqual([stored.enabled, stored.monthly_price_minor, stored.yearly_price_minor, stored.grace_days, stored.reminder_days, stored.iban], [1, 10000, 100000, 7, 14, 'SA0380000000608010167519']);
    assert.ok((await rows("SELECT 1 FROM fushati_audit WHERE operation='subscription-settings'")).length >= 2, 'audited');
    // It can be edited at any time.
    assert.equal((await act(main, 'save-settings', {...goodSettings, monthlyPrice: '120.50', graceDays: 30, reminderDays: 21})).status, 200);
    assert.deepEqual((await rows('SELECT monthly_price_minor m, grace_days g, reminder_days r FROM fushati_subscription_settings'))[0], {m: 12050, g: 30, r: 21});
    await act(main, 'save-settings', goodSettings);
  });

  // ---- 2d. The cafeteria administrator's own view ---------------------------------------------------------------------------
  await check('the administrator sees his plan, the prices, where to pay, and a warning because he was never covered', async () => {
    const view = (await get(admin1)).json;
    assert.deepEqual([view.role, view.enabled], ['fushati_admin', true]);
    assert.equal(view.status.state, 'none');
    assert.equal(view.status.notice, true);
    assert.deepEqual([view.settings.monthlyMinor, view.settings.yearlyMinor, view.settings.graceDays, view.settings.iban], [10000, 100000, 7, 'SA0380000000608010167519']);
    assert.equal(view.payBlocked, '');
    assert.deepEqual(view.payments, []);
    assert.ok(!('admins' in view) && !('receiptKey' in view), 'no other administrator, no storage key');
  });

  // ---- 2e. Paying: bank transfer with a screenshot ---------------------------------------------------------------------------
  let firstPayment = '';
  await check('payment validation: every refusal stores nothing', async () => {
    const stored = () => rows('SELECT COUNT(*) n FROM fushati_subscription_payments').then((r) => r[0].n);
    const refused = [
      [{plan: 'weekly'}, 400], [{plan: undefined}, 400], [{quantity: '0'}, 400], [{quantity: '13'}, 400], [{quantity: '1.5'}, 400], [{quantity: 'x'}, 400],
      [{plan: 'yearly', quantity: '6'}, 400], [{amount: '0'}, 400], [{amount: '-5'}, 400], [{amount: 'abc'}, 400], [{amount: undefined}, 400],
      [{reference: 'abc'}, 400], [{reference: 'x'.repeat(81)}, 400], [{reference: undefined}, 400],
    ];
    for (const [fields, status] of refused) assert.equal((await upload(admin1, fields)).status, status, JSON.stringify(fields));
    assert.equal((await upload(admin1, {}, null)).status, 400, 'no file');
    assert.equal((await upload(admin1, {}, {bytes: new TextEncoder().encode('<html>not a receipt</html>'), name: 'a.png', type: 'image/png'})).status, 400, 'a web page renamed .png is not accepted');
    assert.equal((await upload(admin1, {}, {bytes: new Uint8Array(0), name: 'a.png', type: 'image/png'})).status, 400, 'empty file');
    assert.equal(await stored(), 0);
    assert.equal(objects.size, 0, 'nothing reached file storage either');
    // Prices not set for a plan: a yearly price of zero means it cannot be bought.
    await act(main, 'save-settings', {...goodSettings, yearlyPrice: '0'});
    assert.equal((await upload(admin1, {plan: 'yearly'})).status, 409);
    await act(main, 'save-settings', goodSettings);
  });
  await check('a valid payment waits for the system administrator, with its screenshot kept privately', async () => {
    const sent = await upload(admin1, {plan: 'monthly', quantity: '3', amount: '300', reference: 'REF-1111111'});
    assert.equal(sent.status, 200, sent.text);
    assert.equal(sent.json.status, 'pending');
    firstPayment = sent.json.id;
    const row = (await rows('SELECT * FROM fushati_subscription_payments WHERE id=?', firstPayment))[0];
    assert.deepEqual([row.user_id, row.plan, row.quantity, row.price_minor, row.amount_minor, row.status, row.destination_iban], [ids.admin1, 'monthly', 3, 30000, 30000, 'pending', 'SA0380000000608010167519']);
    assert.ok(row.receipt_key.startsWith(`fushati-subscription-receipts/${ids.admin1}/`) && objects.has(row.receipt_key), 'the file is under his own prefix');
    assert.equal(row.period_end, '', 'nothing is extended until approved');
    assert.equal((await sub(ids.admin1))?.paid_until || '', '', 'still not covered');
    const view = (await get(admin1)).json;
    assert.equal(view.payBlocked, 'pending');
    assert.equal(view.payments[0].status, 'pending');
    assert.ok(!view.payments[0].receiptKey && !JSON.stringify(view).includes('fushati-subscription-receipts'), 'the storage key is never shown');
    assert.equal((await upload(admin1, {reference: 'REF-2222222'})).status, 409, 'one payment at a time');
    assert.equal(objects.size, 1);
    assert.equal((await upload(admin2, {reference: 'REF-1111111'})).status, 409, 'the same bank reference is not accepted twice, whoever sends it');
    assert.equal((await rows('SELECT COUNT(*) n FROM fushati_subscription_payments'))[0].n, 1);
  });
  await check('receipts: only the sender and the system administrator can open one', async () => {
    const mine = await run(admin1, `/api/fushati/subscription?receipt=${firstPayment}`);
    assert.equal(mine.status, 200);
    assert.equal(mine.response.headers.get('content-type'), 'image/png');
    assert.match(mine.response.headers.get('content-security-policy') || '', /sandbox/);
    assert.equal((await get(main, `?receipt=${firstPayment}`)).status, 200);
    assert.equal((await get(admin2, `?receipt=${firstPayment}`)).status, 404, "another administrator cannot open it");
    for (const [who, cookie] of Object.entries(others)) assert.ok([401, 403, 404].includes((await get(cookie, `?receipt=${firstPayment}`)).status), `${who} opened a receipt`);
    assert.equal((await get(admin1, '?receipt=not-a-uuid')).status, 404);
  });

  // ---- 2f. Review: approve or reject, system administrator only ---------------------------------------------------------------
  await check('approval extends the subscription from today; a second approval does nothing', async () => {
    assert.equal((await act(admin1, 'review-payment', {id: firstPayment, decision: 'approve'})).status, 403, 'he cannot approve his own payment');
    assert.equal((await sub(ids.admin1))?.paid_until || '', '');
    const both = await Promise.all([act(main, 'review-payment', {id: firstPayment, decision: 'approve'}), act(main, 'review-payment', {id: firstPayment, decision: 'approve'})]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], 'two approvals at once: exactly one counts');
    const expected = extension('', riyadhToday, 'monthly', 3);
    assert.equal((await sub(ids.admin1)).paid_until, expected.end, 'three months from today');
    const row = (await rows('SELECT * FROM fushati_subscription_payments WHERE id=?', firstPayment))[0];
    assert.deepEqual([row.status, row.period_start, row.period_end], ['approved', expected.start, expected.end]);
    assert.ok(row.reviewed_by && row.reviewed_at);
    assert.equal((await act(main, 'review-payment', {id: firstPayment, decision: 'reject'})).status, 409, 'a decision is final');
    assert.equal((await sub(ids.admin1)).paid_until, expected.end, 'and the end date moved only once');
    const status = await state(admin1);
    assert.deepEqual([status.state, status.notice], ['active', false], 'covered for three months: no warning');
    assert.ok((await rows("SELECT 1 FROM fushati_audit WHERE operation='subscription-approve' AND target_id=?", ids.admin1)).length === 1);
  });
  await check('paying early adds to the end of the current period; a rejection changes nothing and lets him try again', async () => {
    const before = (await sub(ids.admin1)).paid_until;
    const second = await upload(admin1, {plan: 'yearly', quantity: '1', amount: '1000', reference: 'REF-3333333'});
    assert.equal(second.status, 200, second.text);
    const rejected = await act(main, 'review-payment', {id: second.json.id, decision: 'reject', note: 'amount not found in the bank'});
    assert.equal(rejected.status, 200);
    const row = (await rows('SELECT status,review_note FROM fushati_subscription_payments WHERE id=?', second.json.id))[0];
    assert.deepEqual([row.status, row.review_note], ['rejected', 'amount not found in the bank']);
    assert.equal((await sub(ids.admin1)).paid_until, before, 'rejected: not extended');
    const shown = (await get(admin1)).json.payments.find((p) => p.id === second.json.id);
    assert.equal(shown.reviewNote, 'amount not found in the bank', 'he is told why');
    assert.equal((await get(admin1)).json.payBlocked, '', 'he can send another');
    const third = await upload(admin1, {plan: 'yearly', quantity: '1', amount: '1000', reference: 'REF-4444444'});
    assert.equal((await act(main, 'review-payment', {id: third.json.id, decision: 'approve'})).status, 200);
    assert.equal((await sub(ids.admin1)).paid_until, periodEnd(addDays(before, 1), 'yearly', 1), 'a year added after the end of the current period');
  });
  await check('review refuses unknown payments and malformed input', async () => {
    assert.equal((await act(main, 'review-payment', {id: '11111111-1111-4111-8111-111111111111', decision: 'approve'})).status, 404);
    assert.equal((await act(main, 'review-payment', {id: firstPayment, decision: 'maybe'})).status, 400);
    assert.equal((await act(main, 'review-payment', {})).status, 400);
    assert.equal((await act(main, 'nonsense', {})).status, 400);
    assert.equal((await run(main, '/api/fushati/subscription', {method: 'POST', body: undefined})).status, 403, 'no body, no content type');
  });

  // ---- 2g. Manual control ----------------------------------------------------------------------------------------------------
  await check('free days, extension, exact end date and exemption (system administrator only, any administrator, nothing else touched)', async () => {
    const before2 = await sub(ids.admin2);
    assert.equal(before2?.paid_until || '', '', 'the other administrators were not touched by any of the above');
    const grant = await act(main, 'grant-days', {userId: ids.admin2, days: 10});
    assert.equal(grant.status, 200, grant.text);
    assert.equal(grant.json.paidUntil, freePeriod('', riyadhToday, 10).end);
    assert.equal((await sub(ids.admin2)).paid_until, addDays(riyadhToday, 9));
    // Two grants at once both count.
    const [one, two] = await Promise.all([act(main, 'grant-days', {userId: ids.admin3, days: 5}), act(main, 'grant-days', {userId: ids.admin3, days: 7})]);
    assert.deepEqual([one.status, two.status], [200, 200]);
    assert.equal((await sub(ids.admin3)).paid_until, addDays(riyadhToday, 5 + 7 - 1), 'both free periods are added, none is lost');
    assert.equal((await act(main, 'extend', {userId: ids.admin2, plan: 'monthly', quantity: 2})).status, 200);
    assert.equal((await sub(ids.admin2)).paid_until, periodEnd(addDays(addDays(riyadhToday, 9), 1), 'monthly', 2));
    const past = addDays(riyadhToday, -3);
    assert.equal((await act(main, 'set-end', {userId: ids.admin2, date: past})).status, 200);
    assert.equal((await state(admin2)).state, 'grace', 'three days past the end, inside the 7 grace days');
    assert.equal((await state(admin2)).graceLeft, 4);
    assert.equal((await act(main, 'set-end', {userId: ids.admin2, date: addDays(riyadhToday, -30)})).status, 200);
    assert.deepEqual([(await state(admin2)).state, (await state(admin2)).notice], ['expired', true]);
    // Refusals
    for (const bad of [{userId: ids.admin2, days: 0}, {userId: ids.admin2, days: 367}, {userId: ids.admin2, days: 1.5}, {userId: 'x', days: 5}]) assert.equal((await act(main, 'grant-days', bad)).status, 400, JSON.stringify(bad));
    for (const bad of [{userId: ids.admin2, date: '2026-02-30'}, {userId: ids.admin2, date: 'tomorrow'}, {userId: ids.admin2, date: '2101-01-01'}]) assert.equal((await act(main, 'set-end', bad)).status, 400, JSON.stringify(bad));
    assert.equal((await act(main, 'extend', {userId: ids.admin2, plan: 'yearly', quantity: 6})).status, 400);
    for (const op of [['grant-days', {days: 5}], ['extend', {plan: 'monthly', quantity: 1}], ['set-end', {date: riyadhToday}], ['set-exempt', {exempt: true}]]) {
      assert.equal((await act(main, op[0], {userId: '22222222-2222-4222-8222-222222222222', ...op[1]})).status, 404, `${op[0]} on someone who does not exist`);
      assert.equal((await act(main, op[0], {userId: ids.agent1, ...op[1]})).status, 404, `${op[0]} on an agent: agents are never charged`);
    }
    assert.equal((await sub(ids.agent1)), undefined, 'no subscription row was made for an agent');
    assert.ok((await rows("SELECT 1 FROM fushati_audit WHERE operation LIKE 'subscription-%'")).length >= 8, 'every change is audited');
  });
  await check('exempt administrators are never charged or warned', async () => {
    assert.equal((await act(main, 'set-end', {userId: ids.admin2, date: addDays(riyadhToday, -400)})).status, 200);
    assert.equal((await act(main, 'set-exempt', {userId: ids.admin2, exempt: true, note: 'owner'})).status, 200);
    const status = await state(admin2);
    assert.deepEqual([status.state, status.notice], ['exempt', false]);
    assert.equal((await upload(admin2, {reference: 'REF-5555555'})).status, 409, 'nothing to pay');
    assert.equal((await act(main, 'set-exempt', {userId: ids.admin2, exempt: false})).status, 200);
    assert.equal((await state(admin2)).state, 'expired', 'and back to normal when the exemption is removed');
  });

  // ---- 2h. Nothing is blocked ------------------------------------------------------------------------------------------------
  await check('an expired subscription changes no existing feature, and other roles never notice subscriptions', async () => {
    assert.equal((await state(admin2)).state, 'expired');
    for (const [who, cookie] of [['an expired administrator', admin2], ['a covered administrator', admin1], ['the cafeteria agent', sessions.fushatiAgent], ['a parent', sessions.parent.a], ['the system administrator', main]]) {
      const boot = await run(cookie, '/api/fushati?op=bootstrap');
      assert.equal(boot.status, 200, `${who}: bootstrap ${boot.status}`);
      assert.ok(!/subscription/i.test(boot.text), `${who}: the main cafeteria data carries nothing about subscriptions`);
    }
    for (const op of ['presence', 'inventory', 'reports']) {
      const status = (await run(admin2, `/api/fushati/${op}`)).status;
      assert.notEqual(status, 402, `${op} is not payment-gated`);
      assert.notEqual(status, 403, `${op} still opens for an expired administrator (${status})`);
    }
  });

  // ---- 2i. Deleting an administrator still works ------------------------------------------------------------------------------
  await check('an administrator with a subscription can still be deleted, and his payment records stay', async () => {
    const paymentsBefore = (await rows('SELECT COUNT(*) n FROM fushati_subscription_payments'))[0].n;
    const deleted = await run(main, '/api/fushati', {method: 'POST', body: {op: 'delete-user', data: {id: ids.admin3}}});
    assert.equal(deleted.status, 200, deleted.text);
    assert.equal((await rows('SELECT COUNT(*) n FROM fushati_users WHERE id=?', ids.admin3))[0].n, 0);
    assert.equal((await rows('SELECT COUNT(*) n FROM fushati_subscription_payments'))[0].n, paymentsBefore);
    const overview = (await get(main)).json;
    assert.ok(!overview.admins.some((admin) => admin.userId === ids.admin3), 'a deleted administrator is no longer listed');
  });

  // ---- 2j. The overview ------------------------------------------------------------------------------------------------------
  await check('the system administrator sees every administrator with his state, and pending payments first', async () => {
    await act(main, 'set-end', {userId: ids.admin1, date: addDays(riyadhToday, 5)});
    const pending = await upload(admin1, {reference: 'REF-6666666'});
    assert.equal(pending.status, 200, pending.text);
    const overview = (await get(main)).json;
    const names = Object.fromEntries(overview.admins.map((admin) => [admin.userId, admin.status.state]));
    assert.equal(names[ids.admin1], 'ending');
    assert.equal(names[ids.admin2], 'expired');
    assert.equal(overview.payments[0].status, 'pending', 'pending payments come first');
    assert.equal(overview.payments[0].adminName.length > 0, true);
    assert.ok(overview.payments.every((payment) => !('receiptKey' in payment) && !('destinationIban' in payment)), 'no storage key in the list');
  });
} finally {
  await harness.close();
}

// ---- 3. The screens: additive only -------------------------------------------------------------------------------------------
const dashboard = fs.readFileSync('app/fushati/fushati-dashboard.tsx', 'utf8');
const panel = fs.readFileSync('app/fushati/subscription-panel.tsx', 'utf8');
await check('the dashboard gets one new tab and one reminder row, only in the administrator screen, and nothing else is rewritten', () => {
  assert.match(dashboard, /subscription:\{icon:CreditCard/, 'a tab description exists');
  assert.match(dashboard, /'sales','reports',\.\.\.\(data\?\.role==='main_admin'\|\|billing\?\['subscription'\]:\[\]\),'security'\]:\['checkout'/, 'the tab is added to the administrator list only, in a fixed place, and only when it applies');
  const agentList = dashboard.match(/:\['checkout','menu'[^\n]*?'security'\];/)?.[0] || '';
  assert.ok(agentList && !agentList.includes('subscription'), 'cafeteria agents never get the tab');
  assert.match(dashboard, /\{mode==='admin'&&<SubscriptionNotice /, 'the reminder is rendered only in the administrator screen');
  assert.match(dashboard, /mode==='admin'&&tab==='subscription'&&tabIds\.includes\('subscription'\)&&<SubscriptionPanel/, 'the panel opens only when the tab exists');
  // The ten existing tabs keep their names and their order.
  const existing = ['overview', 'cafeterias', 'map', 'menu', 'inventory', 'users', 'transfers', 'sales', 'reports'];
  const list = dashboard.match(/mode==='admin'\?\[([^\]]*?)'reports'/)?.[1] || '';
  assert.equal(`${list}'reports'`.replace(/'/g, '').split(',').map((x) => x.trim()).join(','), existing.join(','));
});
await check('the panel never uses a popup and never disables anything because a subscription ended', () => {
  assert.ok(!/\b(?:window\.)?(confirm|alert|prompt)\(/.test(panel), 'no native popups');
  assert.match(panel, /fushati\/subscription/);
  assert.ok(!/disabled=\{[^}]*(expired|grace|state)/.test(panel), 'nothing is disabled because of the subscription state');
});
await check('the words for each state', () => {
  const status = (state, extra = {}) => ({state, paidUntil: '2026-12-31', daysLeft: null, daysOver: null, graceLeft: null, ...extra});
  for (const language of ['ar', 'en']) {
    for (const [state, extra] of [['none', {paidUntil: ''}], ['active', {daysLeft: 40}], ['ending', {daysLeft: 5}], ['ending', {daysLeft: 0}], ['grace', {daysOver: 2, graceLeft: 5}], ['grace', {daysOver: 7, graceLeft: 0}], ['expired', {daysOver: 20}], ['exempt', {}]]) {
      const line = statusLine(status(state, extra), language);
      assert.ok(line.title && line.detail, `${language}/${state}`);
      assert.ok(!/undefined|NaN|null/.test(line.title + line.detail), `${language}/${state}: ${line.title} ${line.detail}`);
    }
    assert.deepEqual(statusLine(status('off'), language), {title: '', detail: ''}, 'nothing to say while it is off');
  }
  assert.equal(daysText(1, 'ar'), 'يوم واحد');
  assert.equal(daysText(2, 'ar'), 'يومان');
  assert.equal(daysText(7, 'ar'), '7 أيام');
  assert.equal(daysText(15, 'ar'), '15 يوماً');
  assert.equal(daysText(1, 'en'), '1 day');
  assert.equal(daysText(9, 'en'), '9 days');
  assert.equal(formatDay('2026-02-30', 'en'), '');
  assert.equal(formatDay('', 'ar'), '');
  assert.match(formatDay('2026-11-28', 'en'), /28 November 2026/);
  assert.equal(money(12050), '120.50');
  assert.equal(lengthText('yearly', 1, 'en'), '1 year');
  assert.equal(lengthText('monthly', 3, 'ar'), '3 أشهر');
});

console.log(`${checks} checks passed`);
