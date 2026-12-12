// A safety copy of the database files, made at start-up only when a migration is about to change a database that already holds data.
//
// The container applies every pending D1 migration each time it starts (scripts/launch-vps-preview.mjs, `wrangler d1 migrations apply`).
// That is what lets a redeploy bring the schema along with the code, but a migration that rebuilds a table (0043 does) cannot be undone
// from inside the database. So before the first pending migration runs, the D1 files are copied to <state>/backups/before-migrate-<time>/
// and only the newest few copies are kept. Restoring one is: stop the container, put the copy's d1 folder back in place of <state>/v3/d1,
// start it again (docs/RELEASES.md). The picture files (R2) are not copied: no migration touches them.
//
// Nothing here changes a database. A failure to copy is reported to the caller, which says so loudly and carries on as it always did.
import {cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export const SNAPSHOT_PREFIX = 'before-migrate-';
const MIGRATION_FILE = /^\d{4}_.+\.sql$/;

function sqliteFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sqliteFiles(full));
    else if (entry.name.endsWith('.sqlite')) found.push(full);
  }
  return found;
}

/** The names of the migrations a database file says it has applied. null = it has none yet (a database that was never migrated). undefined = could not be read. */
export function appliedMigrations(DatabaseSync, file) {
  let db;
  try {
    db = new DatabaseSync(file, {readOnly: true});
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'").get();
    if (!table) return null;
    return new Set(db.prepare('SELECT name FROM d1_migrations').all().map((row) => row.name));
  } catch {
    return undefined;
  } finally {
    try { db?.close(); } catch { /* nothing to close */ }
  }
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

/**
 * Copies <stateDir>/v3/d1 when at least one database there has data and a migration in `migrationsDir` is not applied to it.
 * Returns {made, path?, pending, reason?}. Throws only when the copy itself fails.
 */
export async function snapshotBeforeMigrations({stateDir, migrationsDir, keep = 3, now = new Date()}) {
  const d1Dir = path.join(stateDir, 'v3', 'd1');
  if (!existsSync(d1Dir)) return {made: false, pending: [], reason: 'no database yet'};
  const wanted = readdirSync(migrationsDir).filter((name) => MIGRATION_FILE.test(name)).sort();
  const {DatabaseSync} = await import('node:sqlite');
  const files = sqliteFiles(d1Dir);
  const pending = new Set();
  let hasData = false;
  for (const file of files) {
    const applied = appliedMigrations(DatabaseSync, file);
    if (applied === null) continue; // never migrated: nothing to lose
    hasData = true;
    if (applied === undefined) { wanted.forEach((name) => pending.add(name)); continue; } // cannot tell: assume the worst
    for (const name of wanted) if (!applied.has(name)) pending.add(name);
  }
  const list = [...pending].sort();
  if (!hasData) return {made: false, pending: list, reason: 'database is new'};
  if (!list.length) return {made: false, pending: list, reason: 'no migration is pending'};

  const backups = path.join(stateDir, 'backups');
  mkdirSync(backups, {recursive: true});
  const target = path.join(backups, SNAPSHOT_PREFIX + stamp(now));
  cpSync(d1Dir, path.join(target, 'd1'), {recursive: true});
  writeFileSync(path.join(target, 'README.txt'), [
    'A copy of the D1 database files, made just before these migrations were applied:',
    ...list.map((name) => '  ' + name),
    '',
    'To go back: stop the container, replace <state>/v3/d1 with the d1 folder in this directory, start the container.',
    '(The migrations that were pending will be applied again at the next start, so also start the previous version of the code.)',
    '',
  ].join('\n'));

  const copies = readdirSync(backups, {withFileTypes: true}).filter((entry) => entry.isDirectory() && entry.name.startsWith(SNAPSHOT_PREFIX)).map((entry) => entry.name).sort();
  for (const name of copies.slice(0, Math.max(0, copies.length - keep))) rmSync(path.join(backups, name), {recursive: true, force: true});
  return {made: true, path: target, pending: list};
}

/** Total size in bytes of a directory (for the start-up log line). */
export function directorySize(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? directorySize(full) : statSync(full).size;
  }
  return total;
}
