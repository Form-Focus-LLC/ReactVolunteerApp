import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';

// Operator tooling only. Remote operations are reads, including Firestore's
// read-only listCollectionIds POST. Never import accounts or write app data here.
export const PROJECT = 'tillerystreettrail';
const MAGIC = Buffer.from('TSVBK001');
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_PRIVATE_DOCUMENT_BYTES = 16 * 1024 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const googlePath = name => name.split('/').map(encodeURIComponent).join('/');
const dailyDate = date => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

export function seal(value, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(MAGIC);
  const json = Buffer.from(JSON.stringify(value));
  assert.ok(json.length <= MAX_BYTES, 'Backup exceeds the 128 MiB bundle limit; review storage growth.');
  const encrypted = Buffer.concat([cipher.update(gzipSync(json)), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted]);
}

export function unseal(bytes, key) {
  assert.ok(bytes.subarray(0, 8).equals(MAGIC), 'Unknown backup format.');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(8, 20));
  cipher.setAAD(MAGIC);
  cipher.setAuthTag(bytes.subarray(20, 36));
  const compressed = Buffer.concat([cipher.update(bytes.subarray(36)), cipher.final()]);
  return JSON.parse(gunzipSync(compressed, { maxOutputLength: MAX_BYTES }).toString('utf8'));
}

export function validateBundle(bundle) {
  assert.equal(bundle.format, 'tillery-local-backup-v1');
  assert.equal(bundle.project, PROJECT);
  assert.ok(bundle.authConfig.signIn.hashConfig, 'Password hash configuration missing.');
  assert.ok(Array.isArray(bundle.auth.users));
  assert.equal(new Set(bundle.auth.users.map(u => u.localId)).size, bundle.auth.users.length);
  assert.ok(Array.isArray(bundle.firestore.documents));
  const prefix = `projects/${PROJECT}/databases/(default)/documents/`;
  assert.equal(new Set(bundle.firestore.documents.map(d => d.name)).size, bundle.firestore.documents.length);
  for (const doc of bundle.firestore.documents) assert.ok(doc.name.startsWith(prefix) && doc.updateTime);
  for (const object of bundle.storage.objects) {
    const data = Buffer.from(object.dataBase64, 'base64');
    assert.equal(data.length, Number(object.metadata.size));
    assert.equal(sha(data), object.sha256, 'Storage object checksum mismatch.');
  }
  assert.equal(new Set(bundle.brevo.contacts.map(c => c.id)).size, bundle.brevo.contacts.length);
  // Archives made before private documents were added have none.
  const privateDocuments = bundle.privateDocuments ?? [];
  assert.ok(Array.isArray(privateDocuments));
  assert.equal(new Set(privateDocuments.map(d => d.path)).size, privateDocuments.length);
  for (const doc of privateDocuments) {
    assert.ok(typeof doc.path === 'string' && doc.path && !doc.path.startsWith('/') &&
      !doc.path.split('/').some(part => !part || part === '.' || part === '..'), 'Unsafe private document path.');
    const data = Buffer.from(doc.dataBase64, 'base64');
    assert.equal(data.length, doc.size);
    assert.equal(sha(data), doc.sha256, 'Private document checksum mismatch.');
  }
  return {
    users: bundle.auth.users.length, documents: bundle.firestore.documents.length,
    objects: bundle.storage.objects.length,
    objectBytes: bundle.storage.objects.reduce((n, o) => n + Number(o.metadata.size), 0),
    brevoContacts: bundle.brevo.contacts.length, privateDocuments: privateDocuments.length,
  };
}

// Regular files only, in a stable order. Symlinks are skipped so the backup
// cannot be redirected outside the configured directory.
export async function collectPrivateDocuments(directory) {
  const documents = [];
  let total = 0;
  async function walk(relative) {
    const entries = await readdir(join(directory, relative), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const data = await readFile(join(directory, path));
        total += data.length;
        assert.ok(total <= MAX_PRIVATE_DOCUMENT_BYTES, 'Private documents exceed 16 MiB; keep large files outside the backed-up folder.');
        documents.push({ path, size: data.length, sha256: sha(data), dataBase64: data.toString('base64') });
      }
    }
  }
  await walk('');
  assert.ok(documents.length, 'The configured private documents folder is empty; check privateDocsDirectory.');
  return documents;
}

export async function exportFirestore(google, readTime) {
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  const base = 'https://firestore.googleapis.com/v1/';
  const documents = [];
  async function walk(parent) {
    let token;
    do {
      const page = await google(`${base}${googlePath(parent)}:listCollectionIds`, 'POST', {
        pageSize: 1000, readTime, ...(token ? { pageToken: token } : {}),
      });
      for (const id of page.collectionIds || []) {
        let next;
        do {
          const url = new URL(`${base}${googlePath(parent)}/${encodeURIComponent(id)}`);
          url.search = new URLSearchParams({ pageSize: '1000', showMissing: 'true', readTime,
            ...(next ? { pageToken: next } : {}) });
          const result = await google(url.href);
          for (const doc of result.documents || []) {
            // Missing parents have no updateTime but can contain real descendants.
            assert.ok(doc.name.startsWith(`${root}/`), 'Unexpected Firestore document path.');
            if (doc.updateTime) documents.push(doc);
            await walk(doc.name);
          }
          next = result.nextPageToken;
        } while (next);
      }
      token = page.nextPageToken;
    } while (token);
  }
  await walk(root);
  return { readTime, documents };
}

export async function collect(google, brevoFetch, repoRoot, privateDocsDirectory) {
  let privateDocuments = [];
  if (privateDocsDirectory) {
    console.log('Reading private documents.');
    privateDocuments = await collectPrivateDocuments(privateDocsDirectory);
  }
  console.log('Reading database and Authentication configuration.');
  const database = await google(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)`);
  assert.equal(database.databaseEdition, 'STANDARD');
  const authConfig = await google(`https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT}/config`);
  assert.ok(!authConfig.multiTenant?.allowTenants, 'Tenant backup support must be added before enabling multi-tenancy.');
  assert.ok(authConfig.signIn?.hashConfig?.algorithm, 'Password hash settings not readable.');
  // Minute-aligned and slightly in the past, avoiding clock skew and allowing
  // consistent reads throughout the PITR window. Without PITR the job has 1 hour.
  const readTime = new Date(Math.floor((Date.now() - 120000) / 60000) * 60000).toISOString();
  console.log('Exporting Firestore documents and subcollections.');
  const firestore = await exportFirestore(google, readTime);
  console.log('Exporting Authentication accounts.');
  const users = [];
  let token;
  do {
    const url = new URL(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchGet`);
    url.search = new URLSearchParams({ maxResults: '1000', ...(token ? { nextPageToken: token } : {}) });
    const page = await google(url.href);
    users.push(...(page.users || []));
    token = page.nextPageToken;
  } while (token);
  // Silent omission of hashes would yield a misleading password backup.
  for (const user of users) {
    if (user.providerUserInfo?.some(p => p.providerId === 'password')) {
      assert.ok(user.passwordHash, 'A password account has no exportable hash; review account migration.');
    }
  }
  const bucketName = `${PROJECT}.firebasestorage.app`;
  console.log('Downloading current Storage objects.');
  const storageBase = `https://storage.googleapis.com/storage/v1/b/${bucketName}`;
  const bucket = await google(storageBase);
  const objects = [];
  let totalBytes = 0;
  token = undefined;
  do {
    const url = new URL(`${storageBase}/o`);
    url.search = new URLSearchParams({ maxResults: '1000', ...(token ? { pageToken: token } : {}) });
    const page = await google(url.href);
    for (const metadata of page.items || []) {
      totalBytes += Number(metadata.size);
      assert.ok(totalBytes <= MAX_BYTES / 2, 'Storage exceeds 64 MiB; migrate to streaming backups.');
      const download = new URL(`${storageBase}/o/${encodeURIComponent(metadata.name)}`);
      download.search = new URLSearchParams({ alt: 'media', generation: metadata.generation });
      const data = Buffer.from(await google(download.href, 'GET', undefined, true));
      assert.equal(data.length, Number(metadata.size), 'Incomplete Storage download.');
      if (metadata.md5Hash) assert.equal(createHash('md5').update(data).digest('base64'), metadata.md5Hash);
      objects.push({ metadata, sha256: sha(data), dataBase64: data.toString('base64') });
    }
    token = page.nextPageToken;
  } while (token);
  const secret = await google(`https://secretmanager.googleapis.com/v1/projects/${PROJECT}/secrets/BREVO_API_KEY/versions/latest:access`);
  console.log('Exporting Brevo contacts and list configuration.');
  const apiKey = Buffer.from(secret.payload.data, 'base64').toString('utf8').trim();
  const brevo = {};
  for (const [route, field] of [['contacts', 'contacts'], ['contacts/lists', 'lists'], ['contacts/folders', 'folders']]) {
    const items = [];
    let count;
    do {
      const page = await brevoFetch(`${route}?limit=50&offset=${items.length}&sort=asc`, apiKey);
      assert.ok(Array.isArray(page[field]) && Number.isInteger(page.count), 'Invalid Brevo page.');
      count ??= page.count;
      assert.equal(page.count, count, 'Brevo data changed during pagination; retry the backup.');
      assert.ok(page[field].length || items.length === count, 'Incomplete Brevo pagination.');
      items.push(...page[field]);
    } while (items.length < count);
    assert.equal(items.length, count);
    brevo[field] = items;
  }
  brevo.attributes = await brevoFetch('contacts/attributes', apiKey);
  const configuration = {};
  console.log('Capturing local rules and live index configuration.');
  for (const file of ['firebase.json', '.firebaserc', 'firestore.indexes.json',
    'firebase_rules/firestore.rules', 'firebase_rules/storage.rules']) {
    configuration[file] = (await readFile(join(repoRoot, file))).toString('base64');
  }
  // Live indexes/TTL policies can differ from files in the working checkout.
  for (const [key, endpoint, field] of [['indexes', 'indexes', 'indexes'], ['fields', 'fields', 'fields']]) {
    const items = [];
    token = undefined;
    do {
      const url = new URL(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/-/${endpoint}`);
      // The index API currently accepts only its default page size. Listing
      // field policies requires explicitly selecting overrides and TTLs.
      url.search = new URLSearchParams({ ...(endpoint === 'fields'
        ? { filter: 'indexConfig.usesAncestorConfig=false OR ttlConfig:*' } : {}),
      ...(token ? { pageToken: token } : {}) });
      const page = await google(url.href);
      items.push(...(page[field] || []));
      token = page.nextPageToken;
    } while (token);
    configuration[key] = items;
  }
  return { format: 'tillery-local-backup-v1', project: PROJECT, createdAt: new Date().toISOString(),
    database, firestore, auth: { users }, authConfig, storage: { bucket, objects }, brevo, configuration, privateDocuments,
    limitations: [
      'Firestore is consistent at readTime; Auth, Storage and Brevo are read sequentially, not in one transaction.',
      'Auth preserves the raw exported MFA fields; TOTP shared secrets are not guaranteed recoverable. Plan MFA re-enrollment.',
      'Storage includes current listed generations only, not deleted or historical generations.',
      'Brevo includes account-wide contacts, lists, folders, attributes and returned suppression flags, not campaign assets/history or every delivery suppression.',
      'Cloud secrets, OAuth provider secrets, IAM policies, deployed code and Cloud Scheduler configuration are not a full project backup.',
      'Private documents are regular files from the configured folder at backup time; symlinks are skipped.',
    ] };
}

async function privateDirectory(path) {
  await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await stat(path);
  assert.equal(info.mode & 0o077, 0, `Backup directory must be owner-only: ${path}`);
}

async function atomicJson(path, value) {
  await writeFile(`${path}.tmp`, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  await rename(`${path}.tmp`, path);
}

export async function prune(root, retainDays = 30) {
  assert.ok(Number.isInteger(retainDays) && retainDays >= 1, 'Retention must be a positive number of days.');
  const files = (await readdir(root)).filter(n => /^\d{4}-\d{2}-\d{2}T[\d-]+Z\.tsvb$/.test(n)).sort().reverse();
  const days = new Set();
  for (const file of files) {
    const day = dailyDate(new Date(file.slice(0, -5).replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z')));
    if (days.has(day) || days.size >= retainDays) {
      await rm(join(root, file));
      await rm(join(root, `${file}.sha256`), { force: true });
    } else days.add(day);
  }
}

async function clients(repoRoot) {
  const require = createRequire(join(repoRoot, 'package.json'));
  const { OAuth2Client } = require('google-auth-library');
  const auth = require('firebase-tools/lib/auth.js');
  const api = require('firebase-tools/lib/api.js');
  const account = auth.getGlobalDefaultAccount();
  assert.ok(account?.tokens?.refresh_token, 'Firebase login missing. Run npx -y firebase-tools@latest login.');
  const client = new OAuth2Client(api.clientId(), api.clientSecret());
  client.setCredentials({ refresh_token: account.tokens.refresh_token });
  const google = async (url, method = 'GET', data, binary = false) => {
    try {
      return (await client.request({ url, method, data, timeout: 60000,
        retry: true, retryConfig: { retry: 2 }, ...(binary ? { responseType: 'arraybuffer' } : {}) })).data;
    } catch (error) {
      // OAuth/Gaxios errors can contain request credentials and user data.
      throw new Error(`Google ${method} ${new URL(url).hostname}: ${error.response?.status || error.code || 'failed'}`);
    }
  };
  const brevo = async (route, key) => {
    try {
      const response = await fetch(`https://api.brevo.com/v3/${route}`, { headers: { 'api-key': key },
        redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch { throw new Error('Brevo contact export failed; check provider availability and API access.'); }
  };
  return { google, brevo };
}

export async function main(args = process.argv.slice(2)) {
  process.umask(0o077);
  const configPath = process.env.TILLERY_BACKUP_CONFIG || join(homedir(), '.config/tillery-backup/config.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  assert.equal(config.project, PROJECT);
  assert.equal(config.retainDays, 30, 'Review retention policy before changing it.');
  const key = await readFile(config.keyFile);
  assert.equal(key.length, 32, 'Backup encryption key must have exactly 32 bytes.');
  assert.equal((await stat(config.keyFile)).mode & 0o077, 0, 'Encryption key must be owner-only.');
  const root = config.backupDirectory;
  await privateDirectory(root);
  const command = args[0] || 'backup';
  if (command === 'verify' || command === 'extract') {
    assert.ok(args[1], 'Specify an archive path.');
    const bundle = unseal(await readFile(resolve(args[1])), key);
    const counts = validateBundle(bundle);
    if (command === 'extract') {
      assert.ok(args[2], 'Specify a NEW private extraction directory.');
      const target = resolve(args[2]);
      await mkdir(target, { mode: 0o700 }); // Refuse an existing destination.
      await writeFile(join(target, 'backup.json'), JSON.stringify(bundle, null, 2), { mode: 0o600 });
      await mkdir(join(target, 'objects'), { mode: 0o700 });
      for (const [i, object] of bundle.storage.objects.entries()) {
        await writeFile(join(target, 'objects', String(i)), Buffer.from(object.dataBase64, 'base64'), { mode: 0o600 });
      }
      await writeFile(join(target, 'objects', 'index.json'), JSON.stringify(bundle.storage.objects.map((o, i) => ({
        file: String(i), metadata: o.metadata, sha256: o.sha256,
      })), null, 2), { mode: 0o600 });
      for (const doc of bundle.privateDocuments ?? []) {
        const file = join(target, 'private-docs', doc.path);
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        await writeFile(file, Buffer.from(doc.dataBase64, 'base64'), { mode: 0o600, flag: 'wx' });
      }
    }
    console.log(JSON.stringify({ verified: true, ...counts }));
    return;
  }
  if (command === 'status') {
    const status = JSON.parse(await readFile(join(root, 'status.json'), 'utf8'));
    console.log(JSON.stringify(status, null, 2));
    assert.ok(status.lastSuccess && Date.now() - Date.parse(status.lastSuccess) < 36 * 3600000, 'Backup is missing or older than 36 hours.');
    assert.equal(status.state, 'success', 'Most recent backup attempt failed.');
    validateBundle(unseal(await readFile(join(root, status.archive)), key));
    return;
  }
  assert.equal(command, 'backup', 'Commands: backup, status, verify ARCHIVE, extract ARCHIVE NEW_DIRECTORY');
  let previous = {};
  try { previous = JSON.parse(await readFile(join(root, 'status.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (!args.includes('--force') && previous.state === 'success' && previous.lastSuccess &&
      dailyDate(new Date(previous.lastSuccess)) === dailyDate(new Date())) {
    validateBundle(unseal(await readFile(join(root, previous.archive)), key));
    console.log('Today\'s backup is already verified.');
    return;
  }
  // The OS flock in the service releases on crashes; this command can also be
  // run manually under flock, as documented. No cloud operation mutates data.
  let partial;
  try {
    const { google, brevo } = await clients(config.repoRoot);
    const bundle = await collect(google, brevo, config.repoRoot, config.privateDocsDirectory);
    const counts = validateBundle(bundle);
    const bytes = seal(bundle, key);
    const name = `${new Date().toISOString().replaceAll(':', '-').replace('.', '-')}.tsvb`;
    partial = join(root, `${name}.partial`);
    await writeFile(partial, bytes, { mode: 0o600, flag: 'wx' });
    const diskBytes = await readFile(partial);
    assert.equal(sha(diskBytes), sha(bytes));
    assert.deepEqual(validateBundle(unseal(diskBytes, key)), counts);
    await rename(partial, join(root, name));
    partial = undefined;
    await writeFile(join(root, `${name}.sha256`), `${sha(bytes)}  ${name}\n`, { mode: 0o600 });
    await atomicJson(join(root, 'status.json'), { state: 'success', project: PROJECT,
      lastSuccess: bundle.createdAt, lastAttempt: new Date().toISOString(), archive: name,
      firestoreReadTime: bundle.firestore.readTime, ...counts });
    await prune(root, config.retainDays);
    console.log(JSON.stringify({ state: 'success', archive: name, ...counts }));
  } catch (error) {
    if (partial) await rm(partial, { force: true });
    // Use only messages we produce, never external response bodies/stacks.
    await atomicJson(join(root, 'status.json'), { ...previous, state: 'failed', lastAttempt: new Date().toISOString() });
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`Local backup failed (${error.code || error.name || 'error'}). Check access, disk space and configuration; no backup was claimed successful.`);
    if (/^(Google (GET|POST) [a-z.]+: [\w-]+|Brevo contact export failed)/.test(error.message)) console.error(error.message);
    spawnSync('/usr/bin/notify-send', ['--urgency=critical', 'Tillery backup failed',
      'The local backup did not complete. Check systemctl --user status tillery-backup.service.'], { timeout: 5000 });
    process.exitCode = 1;
  });
}
