import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROJECT, seal, unseal, exportFirestore, prune, collect, validateBundle } from '../local-backup.mjs';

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
