import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const project = 'tillerystreettrail';
const apply = process.argv.includes('--apply');
assert.equal(process.env.FIREBASE_PROJECT_ID, project, 'Set FIREBASE_PROJECT_ID=tillerystreettrail explicitly.');

const app = initializeApp({ credential: applicationDefault(), projectId: project });
const db = getFirestore(app);
const snapshot = await db.collection('mailingList').select('email').get();
const byAddress = new Map();
let invalid = 0;

for (const doc of snapshot.docs) {
  const email = typeof doc.data().email === 'string' ? doc.data().email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    invalid += 1;
    continue;
  }
  const id = `csv-${createHash('sha256').update(email).digest('hex')}`;
  const ids = byAddress.get(id) || [];
  ids.push(doc.id);
  byAddress.set(id, ids);
}

console.log(`Mailing address index: ${snapshot.size} contacts, ${byAddress.size} normalized addresses, ${invalid} invalid contacts.`);
if (!apply) {
  console.log('Dry run only. Review invalid contacts, then rerun with --apply.');
  process.exit(0);
}
assert.equal(invalid, 0, 'Resolve invalid mailing addresses before marking the index complete.');

const entries = [...byAddress.entries()];
for (let start = 0; start < entries.length; start += 450) {
  const batch = db.batch();
  for (const [id, contactIds] of entries.slice(start, start + 450)) {
    batch.set(db.collection('mailingAddressIndex').doc(id), {
      contactIds: [...new Set(contactIds)].sort(),
      migratedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
  await batch.commit();
}
await db.collection('systemState').doc('mailingAddressIndex').set({
  complete: true,
  contactCount: snapshot.size,
  addressCount: byAddress.size,
  completedAt: FieldValue.serverTimestamp(),
});
console.log('Mailing address index backfill completed; public signup can now use bounded direct reads.');
