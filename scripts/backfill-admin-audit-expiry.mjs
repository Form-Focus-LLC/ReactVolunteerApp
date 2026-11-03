import assert from 'node:assert/strict';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const project = 'tillerystreettrail';
assert.equal(process.env.FIREBASE_PROJECT_ID, project, 'Set the production project explicitly.');
const apply = process.argv.includes('--apply');
if (apply) assert.ok(process.argv.includes('--confirm-expired-deletion'), 'Review the dry run before applying expiry.');
const db = getFirestore(initializeApp({ projectId: project, credential: applicationDefault() }));
let cursor, examined = 0, updated = 0, expired = 0;
do {
  let query = db.collection('adminAuditLogs').orderBy('__name__').limit(200);
  if (cursor) query = query.startAfter(cursor);
  const page = await query.get();
  const batch = db.batch();
  let writes = 0;
  for (const doc of page.docs) {
    examined++;
    const data = doc.data();
    if (data.expireAt?.toMillis) continue;
    const created = data.createdAt?.toMillis?.();
    if (!Number.isFinite(created)) throw new Error('Audit record missing a reliable creation timestamp; review before backfill.');
    const at = created + 365 * 86400000;
    if (at <= Date.now()) expired++;
    updated++; writes++;
    if (apply) batch.update(doc.ref, { expireAt: Timestamp.fromMillis(at) });
  }
  if (apply && writes) await batch.commit();
  cursor = page.size === 200 ? page.docs.at(-1).id : undefined;
} while (cursor);
console.log(JSON.stringify({ project, apply, examined, expiryFields: updated, alreadyExpired: expired }));
