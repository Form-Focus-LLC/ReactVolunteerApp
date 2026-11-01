import assert from 'node:assert/strict';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const project = 'tillerystreettrail';
const retentionMs = 90 * 24 * 60 * 60 * 1000;
const apply = process.argv.includes('--apply');
assert.equal(process.env.FIREBASE_PROJECT_ID, project, 'Set FIREBASE_PROJECT_ID=tillerystreettrail explicitly.');
if (apply) {
  assert.ok(process.argv.includes('--confirm-expired-deletion'), 'Applying requires --confirm-expired-deletion.');
}

const app = initializeApp({ credential: applicationDefault(), projectId: project });
const db = getFirestore(app);
const snapshot = await db.collection('errorLogs').get();
const updates = [];
let alreadyManaged = 0;
let expiresImmediately = 0;

for (const doc of snapshot.docs) {
  if (doc.data().expireAt?.toMillis) {
    alreadyManaged += 1;
    continue;
  }
  const source = doc.data().createdAt ?? doc.data().at;
  const sourceMillis = source?.toMillis?.() ?? Date.parse(String(source || ''));
  const expireMillis = Number.isFinite(sourceMillis) ? sourceMillis + retentionMs : Date.now() + retentionMs;
  if (expireMillis <= Date.now()) expiresImmediately += 1;
  updates.push([doc.ref, Timestamp.fromMillis(expireMillis)]);
}

console.log(`Error-log retention: ${snapshot.size} records; ${alreadyManaged} already managed; ${updates.length} to backfill; ${expiresImmediately} already beyond 90 days.`);
if (!apply) {
  console.log('Dry run only. Approve the retention change, then rerun with --apply --confirm-expired-deletion.');
  process.exit(0);
}

for (let start = 0; start < updates.length; start += 450) {
  const batch = db.batch();
  for (const [ref, expireAt] of updates.slice(start, start + 450)) batch.update(ref, { expireAt });
  await batch.commit();
}
console.log('Legacy error-log expiration timestamps were backfilled. Firestore TTL deletion is asynchronous.');
