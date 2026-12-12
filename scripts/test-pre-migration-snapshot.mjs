// The safety copy made before pending migrations run (scripts/pre-migration-snapshot.mjs, docs/RELEASES.md).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {snapshotBeforeMigrations, SNAPSHOT_PREFIX} from './pre-migration-snapshot.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'khotwa-snapshot-'));
try {
  const migrations = path.join(root, 'migrations');
  fs.mkdirSync(migrations);
  for (const name of ['0001_a.sql', '0002_b.sql', '0003_c.sql']) fs.writeFileSync(path.join(migrations, name), 'SELECT 1;');
  fs.writeFileSync(path.join(migrations, 'notes.txt'), 'not a migration');

  const newState = (label, applied) => {
    const state = path.join(root, label);
    const dir = path.join(state, 'v3', 'd1', 'miniflare-D1DatabaseObject');
    fs.mkdirSync(dir, {recursive: true});
    const db = new DatabaseSync(path.join(dir, 'abc123.sqlite'));
    db.exec('CREATE TABLE students(id TEXT PRIMARY KEY, name TEXT)');
    db.exec("INSERT INTO students VALUES('s1','سارة')");
    if (applied) {
      db.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)');
      for (const name of applied) db.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(name);
    }
    db.close();
    return state;
  };
  const when = (n) => new Date(Date.UTC(2026, 11, 13, 6, 0, n));

  // 1. A first start: no database yet, nothing to copy.
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  assert.deepEqual(await snapshotBeforeMigrations({stateDir: empty, migrationsDir: migrations, now: when(0)}), {made: false, pending: [], reason: 'no database yet'});

  // 2. A database that was never migrated has nothing to lose.
  const fresh = newState('fresh', null);
  const freshResult = await snapshotBeforeMigrations({stateDir: fresh, migrationsDir: migrations, now: when(0)});
  assert.equal(freshResult.made, false);
  assert.equal(freshResult.reason, 'database is new');
  assert.ok(!fs.existsSync(path.join(fresh, 'backups')));

  // 3. Everything already applied: no copy, and no new files.
  const current = newState('current', ['0001_a.sql', '0002_b.sql', '0003_c.sql']);
  const currentResult = await snapshotBeforeMigrations({stateDir: current, migrationsDir: migrations, now: when(0)});
  assert.deepEqual([currentResult.made, currentResult.pending, currentResult.reason], [false, [], 'no migration is pending']);
  assert.ok(!fs.existsSync(path.join(current, 'backups')));

  // 4. One migration pending: the database is copied, with a note, and the original is untouched.
  const behind = newState('behind', ['0001_a.sql']);
  const copy = await snapshotBeforeMigrations({stateDir: behind, migrationsDir: migrations, now: when(1)});
  assert.equal(copy.made, true);
  assert.deepEqual(copy.pending, ['0002_b.sql', '0003_c.sql']);
  assert.equal(copy.path, path.join(behind, 'backups', SNAPSHOT_PREFIX + '20261213T060001Z'));
  const copied = new DatabaseSync(path.join(copy.path, 'd1', 'miniflare-D1DatabaseObject', 'abc123.sqlite'), {readOnly: true});
  assert.deepEqual(copied.prepare('SELECT id, name FROM students').all().map((row) => ({...row})), [{id: 's1', name: 'سارة'}], 'the copy holds the rows');
  assert.deepEqual(copied.prepare('SELECT name FROM d1_migrations').all().map((row) => row.name), ['0001_a.sql'], 'and the migration list as it was');
  copied.close();
  const note = fs.readFileSync(path.join(copy.path, 'README.txt'), 'utf8');
  assert.ok(note.includes('0002_b.sql') && note.includes('0003_c.sql') && note.includes('v3/d1'), 'the note names the migrations and where to put the copy back');
  const original = new DatabaseSync(path.join(behind, 'v3', 'd1', 'miniflare-D1DatabaseObject', 'abc123.sqlite'), {readOnly: true});
  assert.equal(original.prepare('SELECT COUNT(*) AS n FROM students').get().n, 1, 'the original database is untouched');
  assert.equal(original.prepare('SELECT COUNT(*) AS n FROM d1_migrations').get().n, 1, 'nothing was migrated by the copy');
  original.close();

  // 5. Only the newest three copies are kept.
  for (let n = 2; n <= 5; n++) assert.equal((await snapshotBeforeMigrations({stateDir: behind, migrationsDir: migrations, now: when(n)})).made, true);
  const kept = fs.readdirSync(path.join(behind, 'backups')).sort();
  assert.deepEqual(kept, [3, 4, 5].map((n) => SNAPSHOT_PREFIX + `20261213T06000${n}Z`), 'the three newest copies remain');
  fs.mkdirSync(path.join(behind, 'backups', 'mine-keep'));
  await snapshotBeforeMigrations({stateDir: behind, migrationsDir: migrations, now: when(6)});
  assert.ok(fs.existsSync(path.join(behind, 'backups', 'mine-keep')), 'a folder the script did not make is never removed');

  // 6. A database that cannot be read is treated as "migrations pending", never as "nothing to do".
  const broken = path.join(root, 'broken', 'v3', 'd1');
  fs.mkdirSync(broken, {recursive: true});
  fs.writeFileSync(path.join(broken, 'bad.sqlite'), 'this is not a database');
  const brokenResult = await snapshotBeforeMigrations({stateDir: path.join(root, 'broken'), migrationsDir: migrations, now: when(0)});
  assert.equal(brokenResult.made, true, 'an unreadable database is copied to be safe');

  // 7. The container actually ships and uses the module.
  assert.ok(fs.readFileSync('Dockerfile', 'utf8').includes('COPY --from=build /app/scripts/pre-migration-snapshot.mjs ./scripts/pre-migration-snapshot.mjs'), 'the image contains the module');
  const launcher = fs.readFileSync('scripts/launch-vps-preview.mjs', 'utf8');
  assert.ok(launcher.indexOf('snapshotBeforeMigrations') > -1 && launcher.indexOf('snapshotBeforeMigrations') < launcher.indexOf("'d1','migrations','apply'"), 'the copy is made before the migrations are applied');
  assert.ok(/catch\(error\)\{console\.error\('\[khotwa-startup\] WARNING/.test(launcher), 'a failed copy is reported, not hidden');
  console.log('pre-migration snapshot: OK');
} finally {
  fs.rmSync(root, {recursive: true, force: true});
}
