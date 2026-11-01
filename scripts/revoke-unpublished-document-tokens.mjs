import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const project = 'tillerystreettrail';
const bucketName = 'tillerystreettrail.firebasestorage.app';
const apply = process.argv.includes('--apply');
assert.equal(process.env.FIREBASE_PROJECT_ID, project, 'Set FIREBASE_PROJECT_ID=tillerystreettrail explicitly.');
if (apply) assert.ok(process.argv.includes('--confirm-url-revocation'), 'Applying requires --confirm-url-revocation.');

const app = initializeApp({ credential: applicationDefault(), projectId: project, storageBucket: bucketName });
const db = getFirestore(app);
const bucket = getStorage(app).bucket();
const documents = await db.collection('documents').where('published', '==', false).get();
const affected = [];
let missing = 0;

for (const document of documents.docs) {
  const data = document.data();
  for (const rawPath of [data.storagePath, data.thumbnailPath]) {
    const path = typeof rawPath === 'string' ? rawPath.trim() : '';
    if (!path) continue;
    assert.match(path, /^documents\/[^/]+\/[^/]+$/, 'Refusing an unexpected Storage object path.');
    const file = bucket.file(path);
    try {
      const [metadata] = await file.getMetadata();
      const tokens = typeof metadata.metadata?.firebaseStorageDownloadTokens === 'string'
        ? [...new Set(metadata.metadata.firebaseStorageDownloadTokens.split(',').map(value => value.trim()).filter(Boolean))]
        : [];
      if (tokens.length) affected.push({ file, path, tokens });
    } catch (error) {
      if (error?.code === 404) missing += 1;
      else throw error;
    }
  }
}

console.log(`Unpublished document token repair: ${documents.size} records; ${affected.length} objects with retained tokens; ${missing} missing objects.`);
if (!apply) {
  console.log('Dry run only. Confirm the retraction window, then rerun with --apply --confirm-url-revocation.');
  process.exit(0);
}

for (const { file, tokens } of affected) {
  const rotatedAt = new Date().toISOString();
  await file.setMetadata({ metadata: {
    published: 'false',
    firebaseStorageDownloadTokens: randomUUID(),
    downloadTokenRotatedAt: rotatedAt,
  } });
  const [updated] = await file.getMetadata();
  const current = String(updated.metadata?.firebaseStorageDownloadTokens || '').split(',').map(value => value.trim());
  assert.ok(tokens.every(token => !current.includes(token)), 'A previous download token survived rotation.');
  assert.equal(updated.metadata?.published, 'false');
  assert.equal(updated.metadata?.downloadTokenRotatedAt, rotatedAt);
}
console.log(`Rotated and verified ${affected.length} unpublished document object token sets without downloading object bodies.`);
