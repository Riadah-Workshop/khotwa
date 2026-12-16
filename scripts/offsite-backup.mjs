// Off-site backup: once a day, a consistent copy of the database and of the uploaded files, encrypted on this server and sent to an
// S3-compatible bucket somewhere else (Cloudflare R2, Amazon S3, Backblaze B2, Wasabi, a MinIO you run...). docs/OFFSITE-BACKUP.md.
//
// OFF until every setting below is present. With none of them set it says so once and stops; with only some set it names the missing ones
// (names only, never a value) and stops. Nothing here changes the database: it only reads it.
//
//   KHOTWA_BACKUP_S3_ENDPOINT           https://<account>.r2.cloudflarestorage.com, https://s3.<region>.amazonaws.com, ...
//   KHOTWA_BACKUP_S3_BUCKET             the bucket (create it first, private)
//   KHOTWA_BACKUP_S3_ACCESS_KEY_ID      a key that may write to that bucket only
//   KHOTWA_BACKUP_S3_SECRET_ACCESS_KEY
//   KHOTWA_BACKUP_PASSPHRASE            at least 20 characters; the files are encrypted with it before they leave. Keep it in your password
//                                       manager too: without it a backup cannot be opened, by you or by anyone else.
//   KHOTWA_BACKUP_S3_REGION             optional, default "auto" (right for R2; use the bucket's region for S3)
//   KHOTWA_BACKUP_S3_PREFIX             optional, default "khotwa/"
//   KHOTWA_BACKUP_HOUR                  optional, the hour in Riyadh time to run, default 2 (02:00)
//
// What is copied: everything the container keeps under <state>/v3/d1 (the D1 database) and <state>/v3/r2 (the uploaded files and their index).
// Each SQLite file is copied with VACUUM INTO, which reads one consistent moment of it while the site runs, and the copy is checked with
// PRAGMA integrity_check before it is packed. The rest (the uploaded files themselves, which are never changed once written) is copied as it is.
// The result is one .tar.gz, encrypted with AES-256-GCM under a key made from the passphrase (scrypt), and uploaded with one signed PUT.
//
//   node scripts/offsite-backup.mjs daemon            what the container runs: wait for the hour, back up, repeat daily (retry twice on failure)
//   node scripts/offsite-backup.mjs once              one backup now (docker exec into the container)
//   node scripts/offsite-backup.mjs decrypt IN OUT    turn a downloaded .enc file back into the .tar.gz (asks for nothing: reads KHOTWA_BACKUP_PASSPHRASE)
//   node scripts/offsite-backup.mjs check IN          decrypt, unpack into a temporary folder, check every database in it and print what it holds
import {spawn} from 'node:child_process';
import {createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync} from 'node:crypto';
import {copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, openSync, readSync, closeSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';

const REQUIRED = ['KHOTWA_BACKUP_S3_ENDPOINT', 'KHOTWA_BACKUP_S3_BUCKET', 'KHOTWA_BACKUP_S3_ACCESS_KEY_ID', 'KHOTWA_BACKUP_S3_SECRET_ACCESS_KEY', 'KHOTWA_BACKUP_PASSPHRASE'];
export const MAGIC = Buffer.from('KHOTWABK1\n');
const SALT_BYTES = 16, IV_BYTES = 12, TAG_BYTES = 16;
const SCRYPT = {N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024};
const MAX_PUT_BYTES = 5 * 1024 ** 3; // one S3 PUT takes at most 5 GiB
const RIYADH_OFFSET_HOURS = 3; // Saudi Arabia keeps UTC+3 all year
const RETRY_MINUTES = [30, 90];
const log = (...parts) => console.log('[khotwa-backup]', ...parts);

/** The settings, or why the backup is off. Never returns or logs a value in a message. */
export function backupConfig(env) {
  const present = REQUIRED.filter((name) => (env[name] || '').trim() !== '');
  if (!present.length) return {enabled: false, reason: 'not configured', missing: REQUIRED};
  const missing = REQUIRED.filter((name) => !present.includes(name));
  if (missing.length) return {enabled: false, reason: 'incomplete', missing};
  const endpoint = env.KHOTWA_BACKUP_S3_ENDPOINT.trim().replace(/\/+$/, '');
  let url;
  try { url = new URL(endpoint); } catch { return {enabled: false, reason: 'KHOTWA_BACKUP_S3_ENDPOINT is not an address', missing: []}; }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))) return {enabled: false, reason: 'KHOTWA_BACKUP_S3_ENDPOINT must start with https://', missing: []};
  if (url.pathname !== '/' && url.pathname !== '') return {enabled: false, reason: 'KHOTWA_BACKUP_S3_ENDPOINT must be the service address only, without a bucket or path', missing: []};
  const bucket = env.KHOTWA_BACKUP_S3_BUCKET.trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) return {enabled: false, reason: 'KHOTWA_BACKUP_S3_BUCKET is not a valid bucket name', missing: []};
  if (env.KHOTWA_BACKUP_PASSPHRASE.length < 20) return {enabled: false, reason: 'KHOTWA_BACKUP_PASSPHRASE must have at least 20 characters', missing: []};
  const prefix = (env.KHOTWA_BACKUP_S3_PREFIX ?? 'khotwa/').trim();
  if (!/^([A-Za-z0-9._-]+\/)*$/.test(prefix)) return {enabled: false, reason: 'KHOTWA_BACKUP_S3_PREFIX may hold letters, digits, . _ - and must end with /', missing: []};
  const hourText = (env.KHOTWA_BACKUP_HOUR ?? '').trim();
  const hour = hourText === '' ? 2 : Number(hourText);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return {enabled: false, reason: 'KHOTWA_BACKUP_HOUR must be a whole hour from 0 to 23', missing: []};
  return {
    enabled: true,
    endpoint: url.origin,
    bucket,
    accessKeyId: env.KHOTWA_BACKUP_S3_ACCESS_KEY_ID.trim(),
    secretAccessKey: env.KHOTWA_BACKUP_S3_SECRET_ACCESS_KEY.trim(),
    region: (env.KHOTWA_BACKUP_S3_REGION || 'auto').trim(),
    prefix,
    passphrase: env.KHOTWA_BACKUP_PASSPHRASE,
    hour,
  };
}

/** Milliseconds from `now` to the next `hour`:00 in Riyadh. */
export function msUntilNextRun(now, hour) {
  const next = new Date(now);
  next.setUTCMinutes(0, 0, 0);
  next.setUTCHours(((hour - RIYADH_OFFSET_HOURS) % 24 + 24) % 24);
  while (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.getTime() - now.getTime();
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
export const objectKey = (prefix, now) => `${prefix}khotwa-${stamp(now)}.tar.gz.enc`;

// ---- AWS Signature Version 4 (S3) ---------------------------------------------------------------------------------------------------
const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
const encodePath = (value) => value.split('/').map((part) => encodeURIComponent(part).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())).join('/');

/**
 * The Authorization header for one S3 request. `headers` must already hold host, x-amz-date and x-amz-content-sha256; every header given is signed.
 * Pure: the same input gives the same signature (tested against Amazon's published example).
 */
export function signS3({method, pathname, query = '', headers, payloadHash, accessKeyId, secretAccessKey, region}) {
  const amzDate = headers['x-amz-date'];
  const day = amzDate.slice(0, 8);
  const names = Object.keys(headers).map((name) => name.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), String(value).trim().replace(/\s+/g, ' ')]));
  const canonical = [method, encodePath(pathname), query, names.map((name) => `${name}:${lower[name]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, day), region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
}

async function fileSha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** One signed PUT of a file. Resolves with the HTTP status; rejects with a short reason (never a key or a signature). */
export async function uploadFile({config, key, file, now = new Date()}) {
  const size = statSync(file).size;
  if (size > MAX_PUT_BYTES) throw new Error(`the backup is ${size} bytes, more than one upload can take (5 GiB): see docs/OFFSITE-BACKUP.md`);
  const url = new URL(config.endpoint);
  const pathname = `/${config.bucket}/${key}`;
  const payloadHash = await fileSha256(file);
  const headers = {
    host: url.host,
    'content-length': String(size),
    'content-type': 'application/octet-stream',
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': stamp(now),
  };
  headers.authorization = signS3({method: 'PUT', pathname, headers: {...headers}, payloadHash, ...config});
  const client = url.protocol === 'https:' ? https : http;
  return await new Promise((resolve, reject) => {
    const request = client.request({method: 'PUT', hostname: url.hostname, port: url.port || undefined, path: encodePath(pathname), headers, timeout: 15 * 60 * 1000}, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { if (body.length < 2000) body += chunk; });
      response.on('end', () => {
        if (response.statusCode >= 200 && response.statusCode < 300) resolve(response.statusCode);
        else {
          const code = body.match(/<Code>([A-Za-z0-9]{1,60})<\/Code>/)?.[1];
          reject(new Error(`the storage answered HTTP ${response.statusCode}${code ? ` (${code})` : ''}`));
        }
      });
    });
    request.on('timeout', () => request.destroy(new Error('the upload timed out')));
    request.on('error', (error) => reject(new Error(`the upload failed: ${error.code || error.message}`)));
    createReadStream(file).on('error', (error) => request.destroy(error)).pipe(request);
  });
}

// ---- encryption ------------------------------------------------------------------------------------------------------------------
const deriveKey = (passphrase, salt) => scryptSync(passphrase, salt, 32, SCRYPT);

/** MAGIC | salt | iv | AES-256-GCM ciphertext | tag. */
export async function encryptFile(source, target, passphrase) {
  const salt = randomBytes(SALT_BYTES), iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  const out = createWriteStream(target, {mode: 0o600});
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(source), cipher, out, {end: false});
  await new Promise((resolve, reject) => out.end(cipher.getAuthTag(), (error) => (error ? reject(error) : resolve())));
}

export async function decryptFile(source, target, passphrase) {
  const size = statSync(source).size;
  const head = Buffer.alloc(MAGIC.length + SALT_BYTES + IV_BYTES), tag = Buffer.alloc(TAG_BYTES);
  if (size < head.length + TAG_BYTES) throw new Error('this is not a Khotwa backup file (too short)');
  const fd = openSync(source, 'r');
  try { readSync(fd, head, 0, head.length, 0); readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES); } finally { closeSync(fd); }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('this is not a Khotwa backup file');
  const salt = head.subarray(MAGIC.length, MAGIC.length + SALT_BYTES), iv = head.subarray(MAGIC.length + SALT_BYTES);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  try {
    await pipeline(createReadStream(source, {start: head.length, end: size - TAG_BYTES - 1}), decipher, createWriteStream(target, {mode: 0o600}));
  } catch (error) {
    rmSync(target, {force: true});
    if (/auth|unable to authenticate/i.test(String(error?.message))) throw new Error('wrong passphrase, or the file is damaged');
    throw error;
  }
}

// ---- the copy --------------------------------------------------------------------------------------------------------------------
/** Copies <stateDir>/v3/{d1,r2} into `target`: each .sqlite through VACUUM INTO (checked), every other file as it is. */
export async function snapshotState({stateDir, target}) {
  const {DatabaseSync} = await import('node:sqlite');
  const summary = {databases: 0, files: 0, bytes: 0};
  const walk = (from, to) => {
    mkdirSync(to, {recursive: true});
    for (const entry of readdirSync(from, {withFileTypes: true})) {
      const source = path.join(from, entry.name), dest = path.join(to, entry.name);
      if (entry.isDirectory()) { walk(source, dest); continue; }
      if (!entry.isFile() || /\.sqlite-(wal|shm|journal)$/.test(entry.name)) continue;
      if (entry.name.endsWith('.sqlite')) {
        let db;
        try {
          db = new DatabaseSync(source, {readOnly: true});
          db.exec('PRAGMA busy_timeout = 15000');
          db.prepare('VACUUM INTO ?').run(dest);
        } finally { try { db?.close(); } catch { /* already closed */ } }
        const copy = new DatabaseSync(dest, {readOnly: true});
        try {
          const result = copy.prepare('PRAGMA integrity_check').get();
          if (result?.integrity_check !== 'ok') throw new Error(`the copy of ${path.relative(stateDir, source)} failed its integrity check`);
        } finally { copy.close(); }
        summary.databases++;
      } else {
        try { copyFileSync(source, dest); } catch (error) { if (error?.code === 'ENOENT') continue; throw error; } // a file deleted while copying
        summary.files++;
      }
      summary.bytes += statSync(dest).size;
    }
  };
  for (const part of ['d1', 'r2']) {
    const from = path.join(stateDir, 'v3', part);
    if (existsSync(from)) walk(from, path.join(target, 'v3', part));
  }
  if (!summary.databases) throw new Error(`no database found under ${path.join(stateDir, 'v3', 'd1')}`);
  return summary;
}

const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, {stdio: ['ignore', 'ignore', 'pipe']});
  let err = '';
  child.stderr.on('data', (chunk) => { if (err.length < 500) err += chunk; });
  child.on('error', reject);
  child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} failed (${code}): ${err.trim().slice(0, 200)}`))));
});

/** Makes the encrypted archive in `workDir` and returns its path and what is in it. */
export async function makeBackupFile({stateDir, workDir, passphrase, now = new Date()}) {
  const tree = path.join(workDir, 'tree');
  const summary = await snapshotState({stateDir, target: tree});
  writeFileSync(path.join(tree, 'KHOTWA-BACKUP.json'), JSON.stringify({format: 'khotwa-offsite-v1', created_at: now.toISOString(), ...summary}, null, 2) + '\n');
  const archive = path.join(workDir, 'backup.tar.gz');
  await run('tar', ['-czf', archive, '-C', tree, '.']);
  rmSync(tree, {recursive: true, force: true});
  const encrypted = archive + '.enc';
  await encryptFile(archive, encrypted, passphrase);
  rmSync(archive, {force: true});
  return {file: encrypted, summary};
}

/** One whole backup. Writes <state>/backups/offsite-last.json either way. */
export async function backupOnce({config, stateDir, now = new Date()}) {
  const workDir = mkdtempSync(path.join(os.tmpdir(), 'khotwa-offsite-'));
  const record = (data) => { try { mkdirSync(path.join(stateDir, 'backups'), {recursive: true}); writeFileSync(path.join(stateDir, 'backups', 'offsite-last.json'), JSON.stringify(data, null, 2) + '\n'); } catch { /* the log line says it anyway */ } };
  try {
    const {file, summary} = await makeBackupFile({stateDir, workDir, passphrase: config.passphrase, now});
    const key = objectKey(config.prefix, now);
    const bytes = statSync(file).size;
    await uploadFile({config, key, file, now});
    record({ok: true, at: now.toISOString(), key, bytes, ...summary});
    log(`Off-site backup sent: ${key} (${Math.round(bytes / 1024)} KB, ${summary.databases} database file(s), ${summary.files} other file(s)).`);
    return {key, bytes, ...summary};
  } catch (error) {
    record({ok: false, at: now.toISOString(), error: String(error?.message || error).slice(0, 300)});
    throw error;
  } finally {
    rmSync(workDir, {recursive: true, force: true});
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function daemon(config, stateDir) {
  log(`Off-site backup is on: every day at ${String(config.hour).padStart(2, '0')}:00 Riyadh time to bucket "${config.bucket}".`);
  for (;;) {
    await sleep(msUntilNextRun(new Date(), config.hour));
    for (let attempt = 0; ; attempt++) {
      try { await backupOnce({config, stateDir}); break; } catch (error) {
        const wait = RETRY_MINUTES[attempt];
        console.error('[khotwa-backup] WARNING: the off-site backup failed:', String(error?.message || error).slice(0, 300), wait ? `(trying again in ${wait} minutes)` : '(next try tomorrow)');
        if (!wait) break;
        await sleep(wait * 60 * 1000);
      }
    }
  }
}

async function check(file, passphrase) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'khotwa-check-'));
  try {
    const archive = path.join(dir, 'backup.tar.gz');
    await decryptFile(file, archive, passphrase);
    const tree = path.join(dir, 'tree');
    mkdirSync(tree);
    await run('tar', ['-xzf', archive, '-C', tree]);
    const {DatabaseSync} = await import('node:sqlite');
    const found = [];
    const walk = (folder) => { for (const entry of readdirSync(folder, {withFileTypes: true})) { const full = path.join(folder, entry.name); if (entry.isDirectory()) walk(full); else found.push(full); } };
    walk(tree);
    let ok = true;
    for (const full of found.filter((name) => name.endsWith('.sqlite'))) {
      const db = new DatabaseSync(full, {readOnly: true});
      try {
        const integrity = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
        const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((row) => row.name);
        const students = tables.includes('students') ? db.prepare('SELECT COUNT(*) AS n FROM students').get().n : null;
        const migrations = tables.includes('d1_migrations') ? db.prepare('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1').get()?.name : null;
        if (integrity !== 'ok') ok = false;
        console.log(`${path.relative(tree, full)}: integrity ${integrity}, ${tables.length} tables${students === null ? '' : `, ${students} students`}${migrations ? `, last migration ${migrations}` : ''}`);
      } finally { db.close(); }
    }
    console.log(`${found.filter((name) => !name.endsWith('.sqlite')).length} other file(s) (uploaded files and the manifest).`);
    if (!ok) throw new Error('a database in this backup is damaged');
    console.log('The backup opens and every database in it is sound.');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

// ---- command line ----------------------------------------------------------------------------------------------------------------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const stateDir = process.env.KHOTWA_STATE_DIR || '/data/state';
  try {
    if (command === 'decrypt' || command === 'check') {
      const passphrase = process.env.KHOTWA_BACKUP_PASSPHRASE || '';
      if (!passphrase) throw new Error('set KHOTWA_BACKUP_PASSPHRASE to the passphrase the backup was made with');
      if (command === 'decrypt') {
        if (args.length !== 2) throw new Error('usage: node scripts/offsite-backup.mjs decrypt <file.tar.gz.enc> <out.tar.gz>');
        await decryptFile(args[0], args[1], passphrase);
        console.log('Decrypted to', args[1]);
      } else {
        if (args.length !== 1) throw new Error('usage: node scripts/offsite-backup.mjs check <file.tar.gz.enc>');
        await check(args[0], passphrase);
      }
    } else if (command === 'daemon' || command === 'once') {
      const config = backupConfig(process.env);
      if (!config.enabled) {
        if (config.reason === 'not configured') log('Off-site backup is off (KHOTWA_BACKUP_S3_* not set; docs/OFFSITE-BACKUP.md).');
        else console.error('[khotwa-backup] WARNING: off-site backup is OFF:', config.reason === 'incomplete' ? 'missing ' + config.missing.join(', ') : config.reason);
        process.exit(command === 'once' ? 1 : 0);
      }
      if (command === 'once') await backupOnce({config, stateDir});
      else await daemon(config, stateDir);
    } else {
      throw new Error('usage: node scripts/offsite-backup.mjs daemon | once | decrypt <in> <out> | check <in>');
    }
  } catch (error) {
    console.error('[khotwa-backup]', String(error?.message || error).slice(0, 300));
    process.exit(1);
  }
}
