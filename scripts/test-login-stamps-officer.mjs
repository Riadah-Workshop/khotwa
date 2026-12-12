// Sign-in stamps for the absence officer (migration 0043): an officer's sign-in leaves a stamp like everybody else's, the log names the officer,
// and the rebuild of the stamp table keeps every row that was already stored. Before 0043 the table refused the role, so the stamp was lost silently.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHarness, officerId} from './support/school-harness.mjs';
import {recentStamps, recordLoginStamp} from '../lib/login-stamps.ts';

const harness = await createHarness({officers: true});
try {
  const {DB, schools} = harness;
  const rows = async (sql, ...params) => (await DB.prepare(sql).bind(...params).all()).results;

  // ---- 1. The sign-ins the harness made as officers left stamps ---------------------------------------------------------
  for (const school of schools.filter((entry) => entry.id !== 'default')) {
    const stamp = (await rows("SELECT * FROM khotwa_login_stamps WHERE role='absence_officer' AND account_key=?", officerId(school)))[0];
    assert.ok(stamp, `the absence officer of school ${school.key} left a stamp`);
    assert.equal(stamp.school_id, school.id, 'and it carries the officer\'s school');
    assert.equal(stamp.channel, 'web');
  }

  // ---- 2. The log lists the officer by name, with the school -------------------------------------------------------------
  const view = await recentStamps(DB, {days: 30, limit: 500});
  const officerView = view.find((entry) => entry.role === 'absence_officer');
  assert.ok(officerView && officerView.name, 'an absence officer is listed by name');
  assert.ok(officerView.school, 'and by school');
  assert.ok((await recentStamps(DB, {days: 30, role: 'absence_officer'})).every((entry) => entry.role === 'absence_officer'), 'the log can be filtered to officers');

  // ---- 3. The writer accepts the role, and still refuses others ---------------------------------------------------------
  assert.equal(await recordLoginStamp(DB, {uid: 'o1', role: 'absence_officer', sid: 'default'}, ''), true);
  assert.equal(await recordLoginStamp(DB, {uid: 'o1', role: 'janitor', sid: 'default'}, ''), false);

  // ---- 4. Upgrading a database that still has the 0033 table keeps its rows ------------------------------------------------
  const original = fs.readFileSync('drizzle/0033_login_stamps_and_arrival_alerts.sql', 'utf8');
  const oldTable = /CREATE TABLE IF NOT EXISTS khotwa_login_stamps \([\s\S]*?\n\);/.exec(original)[0];
  assert.ok(!oldTable.includes('absence_officer'), 'the 0033 table is the one that refused officers');
  await DB.prepare('DROP TABLE khotwa_login_stamps').run();
  await DB.prepare(oldTable).run();
  const insert = "INSERT INTO khotwa_login_stamps(id,role,account_key,school_id,signed_in_at,day_key,channel,app_version) VALUES(?,?,?,?,?,?,?,?)";
  await DB.prepare(insert).bind('k1', 'deputy', 'acc-1', 'school-x', '2026-12-01T05:00:00.000Z', '2026-12-01', 'web', '').run();
  await DB.prepare(insert).bind('k2', 'parent', 'parent:+966500000001', '', '2026-12-02T05:00:00.000Z', '2026-12-02', 'ios', '1.0.0').run();
  await assert.rejects(DB.prepare(insert).bind('k3', 'absence_officer', 'o', '', '2026-12-03T05:00:00.000Z', '2026-12-03', 'web', '').run(), 'the old table refuses an officer');

  const migration = fs.readFileSync('drizzle/0043_login_stamps_absence_officer.sql', 'utf8');
  for (const statement of migration.split('--> statement-breakpoint').filter((part) => part.trim())) await DB.prepare(statement).run();

  const kept = await rows('SELECT * FROM khotwa_login_stamps ORDER BY id');
  assert.deepEqual(kept.map((row) => [row.id, row.role, row.account_key, row.school_id, row.signed_in_at, row.day_key, row.channel, row.app_version]), [
    ['k1', 'deputy', 'acc-1', 'school-x', '2026-12-01T05:00:00.000Z', '2026-12-01', 'web', ''],
    ['k2', 'parent', 'parent:+966500000001', '', '2026-12-02T05:00:00.000Z', '2026-12-02', 'ios', '1.0.0'],
  ], 'every stored stamp survives the rebuild unchanged');
  assert.deepEqual((await rows("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='khotwa_login_stamps' AND name LIKE 'khotwa_login_stamps_%' ORDER BY name")).map((row) => row.name), ['khotwa_login_stamps_account_idx', 'khotwa_login_stamps_time_idx']);
  assert.equal((await rows("SELECT name FROM sqlite_master WHERE name='khotwa_login_stamps_before_0043'")).length, 0, 'no leftover table');
  await DB.prepare(insert).bind('k3', 'absence_officer', 'o', '', '2026-12-03T05:00:00.000Z', '2026-12-03', 'web', '').run();
  await assert.rejects(DB.prepare(insert).bind('k4', 'janitor', 'o', '', '2026-12-03T05:00:00.000Z', '2026-12-03', 'web', '').run(), 'an unknown role is still refused by the table');
  await assert.rejects(DB.prepare(insert).bind('k5', 'deputy', 'o', '', '2026-12-03T05:00:00.000Z', '2026-12-03', 'desktop', '').run(), 'an unknown channel is still refused');
  const columns = (await rows('PRAGMA table_info(khotwa_login_stamps)')).map((column) => column.name).sort();
  assert.deepEqual(columns, ['account_key', 'app_version', 'channel', 'day_key', 'id', 'role', 'school_id', 'signed_in_at'], 'the table still holds no address, position or device');

  console.log('login stamps for the absence officer: OK');
} finally {
  await harness.close();
}
