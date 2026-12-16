// The off-site backup (scripts/offsite-backup.mjs, docs/OFFSITE-BACKUP.md): off unless fully configured, a consistent and checked copy of the database
// and the uploaded files, encrypted so only the passphrase opens it, and one correctly signed upload. Runs with no network and no installed packages.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {backupConfig, backupOnce, decryptFile, encryptFile, makeBackupFile, MAGIC, msUntilNextRun, objectKey, signS3} from './offsite-backup.mjs';

const full = {
  KHOTWA_BACKUP_S3_ENDPOINT: 'https://example-account.r2.cloudflarestorage.com',
  KHOTWA_BACKUP_S3_BUCKET: 'khotwa-backups',
  KHOTWA_BACKUP_S3_ACCESS_KEY_ID: 'AKIDEXAMPLE',
  KHOTWA_BACKUP_S3_SECRET_ACCESS_KEY: 'not-a-real-secret',
  KHOTWA_BACKUP_PASSPHRASE: 'correct horse battery staple 2026',
};

// ---- 1. Off unless every setting is there, and never a value in a message ------------------------------------------------------
assert.deepEqual(backupConfig({}), {enabled: false, reason: 'not configured', missing: Object.keys(full)});
const partial = backupConfig({KHOTWA_BACKUP_S3_BUCKET: 'khotwa-backups', KHOTWA_BACKUP_PASSPHRASE: full.KHOTWA_BACKUP_PASSPHRASE});
assert.equal(partial.enabled, false);
assert.deepEqual(partial.missing, ['KHOTWA_BACKUP_S3_ENDPOINT', 'KHOTWA_BACKUP_S3_ACCESS_KEY_ID', 'KHOTWA_BACKUP_S3_SECRET_ACCESS_KEY'], 'a half-set configuration names what is missing');
assert.ok(!JSON.stringify(partial).includes('battery'), 'the passphrase never appears in the answer');
const on = backupConfig(full);
assert.equal(on.enabled, true);
assert.equal(on.region, 'auto');
assert.equal(on.prefix, 'khotwa/');
assert.equal(on.hour, 2);
assert.equal(backupConfig({...full, KHOTWA_BACKUP_S3_ENDPOINT: 'http://storage.example.com'}).enabled, false, 'plain http to another machine is refused');
assert.equal(backupConfig({...full, KHOTWA_BACKUP_S3_ENDPOINT: 'https://s3.example.com/khotwa-backups'}).enabled, false, 'the endpoint is the service only, not the bucket');
assert.equal(backupConfig({...full, KHOTWA_BACKUP_PASSPHRASE: 'short'}).enabled, false, 'a short passphrase is refused');
assert.equal(backupConfig({...full, KHOTWA_BACKUP_S3_BUCKET: 'Bad_Bucket'}).enabled, false);
assert.equal(backupConfig({...full, KHOTWA_BACKUP_S3_PREFIX: '../x'}).enabled, false);
assert.equal(backupConfig({...full, KHOTWA_BACKUP_HOUR: '24'}).enabled, false);
assert.equal(backupConfig({...full, KHOTWA_BACKUP_HOUR: '23'}).hour, 23);

// ---- 2. The schedule is Riyadh time ---------------------------------------------------------------------------------------------
const at = (iso) => new Date(iso);
assert.equal(msUntilNextRun(at('2026-12-16T20:00:00Z'), 2), 3 * 3600e3, '23:00 Riyadh -> 02:00 Riyadh is 3 hours (23:00 UTC)');
assert.equal(msUntilNextRun(at('2026-12-16T23:00:00Z'), 2), 24 * 3600e3, 'exactly at the hour: the next day');
assert.equal(msUntilNextRun(at('2026-12-16T23:30:00Z'), 2), 23.5 * 3600e3);
assert.equal(msUntilNextRun(at('2026-12-16T21:00:00Z'), 1), 3600e3, '01:00 Riyadh is 22:00 UTC');
assert.equal(objectKey('khotwa/', at('2026-12-16T23:00:05.123Z')), 'khotwa/khotwa-20261216T230005Z.tar.gz.enc');

// ---- 3. The signature matches Amazon's published example (S3 GET Object, Signature Version 4) ----------------------------------
const emptyHash = createHash('sha256').update('').digest('hex');
assert.equal(
  signS3({
    method: 'GET', pathname: '/test.txt', payloadHash: emptyHash, region: 'us-east-1',
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    headers: {host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-content-sha256': emptyHash, 'x-amz-date': '20130524T000000Z'},
  }),
  'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'khotwa-offsite-test-'));
try {
  // ---- 4. Encryption: only the passphrase opens it, and a changed byte is refused ----------------------------------------------
  const plain = path.join(root, 'plain.bin');
  fs.writeFileSync(plain, Buffer.concat([Buffer.from('سجل الطالب '), fs.readFileSync(new URL(import.meta.url))]));
  const sealed = path.join(root, 'plain.bin.enc');
  await encryptFile(plain, sealed, full.KHOTWA_BACKUP_PASSPHRASE);
  const sealedBytes = fs.readFileSync(sealed);
  assert.ok(sealedBytes.subarray(0, MAGIC.length).equals(MAGIC));
  assert.ok(!sealedBytes.includes(Buffer.from('سجل الطالب')), 'the text is not readable in the encrypted file');
  const opened = path.join(root, 'opened.bin');
  await decryptFile(sealed, opened, full.KHOTWA_BACKUP_PASSPHRASE);
  assert.ok(fs.readFileSync(opened).equals(fs.readFileSync(plain)), 'decrypting gives back the same bytes');
  await assert.rejects(decryptFile(sealed, path.join(root, 'x'), 'another passphrase of enough length'), /wrong passphrase/);
  assert.ok(!fs.existsSync(path.join(root, 'x')), 'nothing is left behind after a wrong passphrase');
  const tampered = Buffer.from(sealedBytes);
  tampered[MAGIC.length + 40] ^= 1;
  fs.writeFileSync(path.join(root, 'tampered.enc'), tampered);
  await assert.rejects(decryptFile(path.join(root, 'tampered.enc'), path.join(root, 'y'), full.KHOTWA_BACKUP_PASSPHRASE), /wrong passphrase, or the file is damaged/);

  // ---- 5. A state folder like the container's: the database (WAL, still open for writing) and the uploaded files ---------------
  const state = path.join(root, 'state');
  const d1 = path.join(state, 'v3', 'd1', 'miniflare-D1DatabaseObject');
  const r2meta = path.join(state, 'v3', 'r2', 'miniflare-R2BucketObject');
  const blobs = path.join(state, 'v3', 'r2', 'khotwa-files', 'blobs');
  for (const dir of [d1, r2meta, blobs]) fs.mkdirSync(dir, {recursive: true});
  const live = new DatabaseSync(path.join(d1, 'db.sqlite'));
  live.exec("PRAGMA journal_mode=WAL; CREATE TABLE students(id TEXT PRIMARY KEY, name TEXT); CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT); INSERT INTO d1_migrations(name) VALUES('0052_complaints.sql')");
  const insert = live.prepare('INSERT INTO students VALUES (?, ?)');
  for (let i = 0; i < 500; i++) insert.run('s' + i, 'طالب ' + i);
  const index = new DatabaseSync(path.join(r2meta, 'index.sqlite'));
  index.exec("CREATE TABLE _mf_objects(key TEXT PRIMARY KEY, blob_id TEXT); INSERT INTO _mf_objects VALUES('evidence/1.pdf','blob1')");
  index.close();
  fs.writeFileSync(path.join(blobs, 'blob1'), '%PDF-1.4 evidence');
  fs.mkdirSync(path.join(state, 'backups'));
  fs.writeFileSync(path.join(state, 'backups', 'old-copy.txt'), 'not part of the off-site copy');
  assert.ok(fs.existsSync(path.join(d1, 'db.sqlite-wal')), 'the stand-in database is in WAL mode with unwritten pages, like a live one');

  // ---- 6. One backup to a stand-in S3: signed, the right object name, and the body opens to the same data ---------------------
  let received = null;
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      received = {method: request.method, url: request.url, headers: request.headers, body: Buffer.concat(chunks)};
      if (request.headers['x-fail']) { response.writeHead(403); response.end('<Error><Code>AccessDenied</Code></Error>'); return; }
      response.writeHead(200);
      response.end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const config = backupConfig({...full, KHOTWA_BACKUP_S3_ENDPOINT: `http://127.0.0.1:${server.address().port}`, KHOTWA_BACKUP_S3_PREFIX: 'school-a/'});
    assert.equal(config.enabled, true, 'plain http is allowed to this machine only (for this test and a local MinIO)');
    const now = at('2026-12-16T23:00:00Z');
    const result = await backupOnce({config, stateDir: state, now});
    insert.run('s-after', 'written after the copy');
    live.close();

    assert.equal(received.method, 'PUT');
    assert.equal(received.url, '/khotwa-backups/school-a/khotwa-20261216T230000Z.tar.gz.enc');
    assert.equal(received.headers['x-amz-content-sha256'], createHash('sha256').update(received.body).digest('hex'), 'the signed hash is the hash of what was sent');
    assert.equal(Number(received.headers['content-length']), received.body.length);
    assert.match(received.headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261216\/auto\/s3\/aws4_request, SignedHeaders=content-length;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    assert.ok(!received.body.includes(Buffer.from('طالب')), 'what leaves the server is encrypted');
    assert.equal(result.databases, 2, 'the database and the file index');
    assert.equal(result.files, 1, 'the uploaded file');
    const last = JSON.parse(fs.readFileSync(path.join(state, 'backups', 'offsite-last.json'), 'utf8'));
    assert.equal(last.ok, true);
    assert.equal(last.key, 'school-a/khotwa-20261216T230000Z.tar.gz.enc');

    // Restore drill, as docs/OFFSITE-BACKUP.md describes it: decrypt, unpack, open.
    const downloaded = path.join(root, 'downloaded.enc');
    fs.writeFileSync(downloaded, received.body);
    const tarball = path.join(root, 'restored.tar.gz');
    await decryptFile(downloaded, tarball, full.KHOTWA_BACKUP_PASSPHRASE);
    const restored = path.join(root, 'restored');
    fs.mkdirSync(restored);
    execFileSync('tar', ['-xzf', tarball, '-C', restored]);
    const copy = new DatabaseSync(path.join(restored, 'v3', 'd1', 'miniflare-D1DatabaseObject', 'db.sqlite'), {readOnly: true});
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM students').get().n, 500, 'every row committed before the copy is in it, including those still in the WAL');
    assert.equal(copy.prepare("SELECT name FROM students WHERE id='s42'").get().name, 'طالب 42');
    assert.equal(copy.prepare('PRAGMA journal_mode').get().journal_mode, 'delete', 'the copy is one self-contained file');
    copy.close();
    assert.equal(fs.readFileSync(path.join(restored, 'v3', 'r2', 'khotwa-files', 'blobs', 'blob1'), 'utf8'), '%PDF-1.4 evidence', 'the uploaded files come back');
    assert.ok(fs.existsSync(path.join(restored, 'v3', 'r2', 'miniflare-R2BucketObject', 'index.sqlite')));
    assert.ok(!fs.existsSync(path.join(restored, 'backups')), 'the local safety copies are not sent again');
    assert.ok(!fs.readdirSync(path.join(restored, 'v3', 'd1', 'miniflare-D1DatabaseObject')).some((name) => /-wal$|-shm$/.test(name)), 'no WAL or shared-memory file is packed');
    const manifest = JSON.parse(fs.readFileSync(path.join(restored, 'KHOTWA-BACKUP.json'), 'utf8'));
    assert.equal(manifest.format, 'khotwa-offsite-v1');
    assert.equal(manifest.created_at, '2026-12-16T23:00:00.000Z');

    // The check command used in the drill.
    const out = execFileSync(process.execPath, ['scripts/offsite-backup.mjs', 'check', downloaded], {env: {...process.env, KHOTWA_BACKUP_PASSPHRASE: full.KHOTWA_BACKUP_PASSPHRASE}, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
    assert.match(out, /integrity ok, 2 tables, 500 students, last migration 0052_complaints\.sql/);
    assert.match(out, /every database in it is sound/);

    // A refused upload is reported with the storage's reason and recorded as failed.
    const failing = {...config};
    const original = http.request;
    http.request = (options, callback) => original({...options, headers: {...options.headers, 'x-fail': '1'}}, callback);
    try {
      await assert.rejects(backupOnce({config: failing, stateDir: state, now}), /HTTP 403 \(AccessDenied\)/);
    } finally { http.request = original; }
    const failed = JSON.parse(fs.readFileSync(path.join(state, 'backups', 'offsite-last.json'), 'utf8'));
    assert.equal(failed.ok, false);
    assert.ok(!JSON.stringify(failed).includes('not-a-real-secret'), 'the record holds no secret');
  } finally {
    server.close();
  }

  // ---- 7. No database: refused, not an empty backup -----------------------------------------------------------------------------
  const empty = path.join(root, 'empty-state');
  fs.mkdirSync(empty);
  await assert.rejects(makeBackupFile({stateDir: empty, workDir: fs.mkdtempSync(path.join(root, 'w-')), passphrase: full.KHOTWA_BACKUP_PASSPHRASE}), /no database found/);

  // ---- 8. Wiring: the container starts it, the runtime image has it, Compose passes its settings, the Worker never gets them ---
  const launcher = fs.readFileSync('scripts/launch-vps-preview.mjs', 'utf8');
  assert.ok(launcher.includes("'scripts/offsite-backup.mjs','daemon'"), 'the launcher starts the daily backup');
  const workerVars = launcher.match(/const vars=\[([^\]]+)\]/)[1];
  assert.ok(!/KHOTWA_BACKUP_/.test(workerVars), 'the backup settings are not handed to the Worker');
  assert.ok(fs.readFileSync('Dockerfile', 'utf8').includes('COPY --from=build /app/scripts/offsite-backup.mjs ./scripts/offsite-backup.mjs'));
  const compose = fs.readFileSync('docker-compose.yml', 'utf8');
  for (const name of [...Object.keys(full), 'KHOTWA_BACKUP_S3_REGION', 'KHOTWA_BACKUP_S3_PREFIX', 'KHOTWA_BACKUP_HOUR']) assert.ok(compose.includes(`${name}: \${${name}:-}`), `${name} is passed through, empty by default`);
} finally {
  fs.rmSync(root, {recursive: true, force: true});
}

console.log('Off-site backup passed: off unless fully set, Riyadh schedule, AWS example signature, encryption only the passphrase opens, a live WAL database copied whole with the uploaded files, signed upload, restore drill, wiring.');
