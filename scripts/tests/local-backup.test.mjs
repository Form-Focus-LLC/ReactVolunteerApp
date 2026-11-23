import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readdir, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PROJECT, seal, unseal, exportFirestore, prune, collect, collectPrivateDocuments, validateBundle } from '../local-backup.mjs';

test('archive authenticates the contents and rejects corruption or the wrong key', () => {
  const key = randomBytes(32);
  const value = { users: [{ localId: 'private-user' }], integerValue: '9223372036854775807' };
  const archive = seal(value, key);
  assert.deepEqual(unseal(archive, key), value);
  assert.ok(!archive.includes(Buffer.from('private-user')));
  assert.throws(() => unseal(archive, randomBytes(32)));
  for (const index of [8, 20, archive.length - 1]) {
    const tampered = Buffer.from(archive);
    tampered[index] ^= 1;
    assert.throws(() => unseal(tampered, key));
  }
});

test('Firestore export paginates and discovers descendants of missing parents at the same read time', async () => {
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  const readTime = '2026-11-13T12:00:00.000Z';
  const requests = [];
  const google = async (url, method = 'GET', data) => {
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname).replace('/v1/', '');
    requests.push({ path, method, data });
    if (method === 'POST') {
      assert.equal(data.readTime, readTime);
      if (path === `${root}:listCollectionIds`) {
        return data.pageToken ? { collectionIds: ['empty'] } : { collectionIds: ['parents'], nextPageToken: 'collections-page-2' };
      }
      return path === `${root}/parents/missing:listCollectionIds` ? { collectionIds: ['children'] } : {};
    }
    assert.equal(u.searchParams.get('readTime'), readTime);
    assert.equal(u.searchParams.get('showMissing'), 'true');
    if (path === `${root}/parents`) return u.searchParams.has('pageToken')
      ? { documents: [{ name: `${root}/parents/real`, updateTime: readTime, fields: { n: { integerValue: '9223372036854775807' } } }] }
      : { documents: [{ name: `${root}/parents/missing` }], nextPageToken: 'documents-page-2' };
    if (path.endsWith('/children')) return { documents: [{ name: `${root}/parents/missing/children/real`, updateTime: readTime }] };
    return {};
  };
  const result = await exportFirestore(google, readTime);
  assert.deepEqual(result.documents.map(d => d.name), [`${root}/parents/missing/children/real`, `${root}/parents/real`]);
  assert.equal(result.documents[1].fields.n.integerValue, '9223372036854775807');
  assert.ok(requests.some(r => r.path.endsWith('/empty')));
});

test('retention keeps the latest backup on each of 30 successful Chicago dates and ignores partial files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillery-retention-'));
  try {
    const names = [];
    for (let day = 1; day <= 31; day++) {
      const name = `2026-10-${String(day).padStart(2, '0')}T12-00-00-000Z.tsvb`;
      names.push(name);
      await writeFile(join(dir, name), 'archive');
      await writeFile(join(dir, `${name}.sha256`), 'checksum');
    }
    const newerSameDay = '2026-10-31T13-00-00-000Z.tsvb';
    await writeFile(join(dir, newerSameDay), 'newer archive');
    await writeFile(join(dir, 'unfinished.partial'), 'partial');
    await prune(dir, 30);
    const kept = await readdir(dir);
    assert.equal(kept.filter(n => n.endsWith('.tsvb')).length, 30);
    assert.ok(kept.includes(newerSameDay));
    assert.ok(!kept.includes(names[0]));
    assert.ok(!kept.includes(names[30]));
    assert.ok(!kept.includes(`${names[0]}.sha256`));
    assert.ok(kept.includes('unfinished.partial'));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('full collection requests supported index parameters and requires exportable password hashes', async () => {
  let omitHash = false;
  const google = async (url, method = 'GET') => {
    const u = new URL(url);
    if (u.pathname.endsWith('/databases/(default)')) return { databaseEdition: 'STANDARD' };
    if (u.pathname.endsWith('/config')) return { signIn: { hashConfig: { algorithm: 'SCRYPT' } } };
    if (method === 'POST') return {};
    if (u.pathname.endsWith('/accounts:batchGet')) return { users: [{ localId: 'test',
      providerUserInfo: [{ providerId: 'password' }], ...(omitHash ? {} : { passwordHash: 'test-hash' }) }] };
    if (u.hostname === 'storage.googleapis.com') return {};
    if (u.hostname === 'secretmanager.googleapis.com') return { payload: { data: Buffer.from('test-key').toString('base64') } };
    if (u.pathname.endsWith('/indexes')) {
      assert.equal(u.searchParams.has('pageSize'), false);
      return {};
    }
    if (u.pathname.endsWith('/fields')) {
      assert.equal(u.searchParams.get('filter'), 'indexConfig.usesAncestorConfig=false OR ttlConfig:*');
      return {};
    }
    throw new Error('Unexpected request');
  };
  const brevo = async route => route.startsWith('contacts/attributes') ? {} : {
    count: 0, contacts: [], lists: [], folders: [],
  };
  const repoRoot = new URL('../../', import.meta.url).pathname;
  const bundle = await collect(google, brevo, repoRoot);
  assert.equal(validateBundle(bundle).users, 1);
  omitHash = true;
  await assert.rejects(collect(google, brevo, repoRoot), /no exportable hash/);
});

const minimalGoogle = async (url, method = 'GET') => {
  const u = new URL(url);
  if (u.pathname.endsWith('/databases/(default)')) return { databaseEdition: 'STANDARD' };
  if (u.pathname.endsWith('/config')) return { signIn: { hashConfig: { algorithm: 'SCRYPT' } } };
  if (method === 'POST') return {};
  if (u.hostname === 'secretmanager.googleapis.com') return { payload: { data: Buffer.from('test-key').toString('base64') } };
  return {};
};
const minimalBrevo = async route => route.startsWith('contacts/attributes') ? {} : { count: 0, contacts: [], lists: [], folders: [] };

test('private documents are read recursively in stable order, skipping symlinks, and an empty folder fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillery-private-docs-'));
  const outside = await mkdtemp(join(tmpdir(), 'tillery-outside-'));
  try {
    await assert.rejects(collectPrivateDocuments(dir), /folder is empty/);
    await mkdir(join(dir, 'docs/security'), { recursive: true });
    await writeFile(join(dir, 'TODO.md'), '# TODO\n');
    await writeFile(join(dir, 'docs/security/audit.md'), 'finding');
    await writeFile(join(outside, 'secret.txt'), 'must not be followed');
    await symlink(join(outside, 'secret.txt'), join(dir, 'link.txt'));
    const docs = await collectPrivateDocuments(dir);
    assert.deepEqual(docs.map(d => d.path), ['TODO.md', 'docs/security/audit.md']);
    assert.equal(Buffer.from(docs[1].dataBase64, 'base64').toString(), 'finding');
    assert.equal(docs[1].size, 7);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('archives carry private documents through seal, verification and extraction, and reject tampering or unsafe paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tillery-private-docs-'));
  const restore = join(await mkdtemp(join(tmpdir(), 'tillery-restore-')), 'new');
  try {
    await mkdir(join(dir, 'docs/security'), { recursive: true });
    await writeFile(join(dir, 'TODO.md'), 'next steps');
    await writeFile(join(dir, 'docs/security/audit.md'), 'audit body');
    const repoRoot = new URL('../../', import.meta.url).pathname;
    const bundle = await collect(minimalGoogle, minimalBrevo, repoRoot, dir);
    const key = randomBytes(32);
    const opened = unseal(seal(bundle, key), key);
    assert.equal(validateBundle(opened).privateDocuments, 2);

    const withoutDocs = await collect(minimalGoogle, minimalBrevo, repoRoot);
    delete withoutDocs.privateDocuments; // archives made before this feature
    assert.equal(validateBundle(withoutDocs).privateDocuments, 0);

    const tampered = structuredClone(opened);
    tampered.privateDocuments[0].dataBase64 = Buffer.from('changed!!!').toString('base64');
    assert.throws(() => validateBundle(tampered), /checksum mismatch/);
    for (const path of ['../escape.md', '/etc/passwd', 'docs//x.md', 'docs/./x.md']) {
      const unsafe = structuredClone(opened);
      unsafe.privateDocuments[0].path = path;
      assert.throws(() => validateBundle(unsafe), /Unsafe private document path/, path);
    }

    const configDir = await mkdtemp(join(tmpdir(), 'tillery-config-'));
    const archiveDir = await mkdtemp(join(tmpdir(), 'tillery-archives-'));
    const keyFile = join(configDir, 'encryption.key');
    await writeFile(keyFile, key, { mode: 0o600 });
    const configFile = join(configDir, 'config.json');
    await writeFile(configFile, JSON.stringify({ project: PROJECT, repoRoot, keyFile, backupDirectory: archiveDir, retainDays: 30 }));
    const archive = join(archiveDir, 'test.tsvb');
    await writeFile(archive, seal(bundle, key));
    const { main } = await import('../local-backup.mjs');
    const previous = process.env.TILLERY_BACKUP_CONFIG;
    process.env.TILLERY_BACKUP_CONFIG = configFile;
    try { await main(['extract', archive, restore]); }
    finally { if (previous === undefined) delete process.env.TILLERY_BACKUP_CONFIG; else process.env.TILLERY_BACKUP_CONFIG = previous; }
    assert.equal(await readFile(join(restore, 'private-docs/docs/security/audit.md'), 'utf8'), 'audit body');
    assert.equal(await readFile(join(restore, 'private-docs/TODO.md'), 'utf8'), 'next steps');
    await rm(configDir, { recursive: true, force: true });
    await rm(archiveDir, { recursive: true, force: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(dirname(restore), { recursive: true, force: true });
  }
});
