import { FieldValue } from 'firebase-admin/firestore';
import { db } from './firebaseAdmin';

const day = 86400000;
const terminal = new Set(['accepted', 'simulated', 'failed']);

// Unknown/pending outcomes require operator reconciliation; never erase the
// evidence needed to decide whether an irreversible provider send happened.
export function newsletterRetentionAction(kind: 'tests' | 'newsletters', data: FirebaseFirestore.DocumentData, now: number) {
  const at = Date.parse(data.at || '');
  if (!terminal.has(data.status) || !Number.isFinite(at)) return 'retain';
  if (kind === 'tests' && now - at >= 90 * day) return 'delete-test';
  if (kind === 'newsletters' && now - at >= 365 * day) return 'redact-identity';
  if (kind === 'newsletters' && now - at >= 90 * day) return 'redact-content';
  return 'retain';
}

/** Bounded, resumable scan, including legacy records with no expiry fields.
 * Minimal subscriber request/campaign outcomes remain as an idempotency ledger. */
export async function pruneNewsletterHistory(now = Date.now()): Promise<void> {
  const stateRef = db.doc('systemState/newsletterRetention');
  const state = (await stateRef.get()).data() || {};
  for (const [kind, name] of [['tests', 'newsletterTestAttempts'], ['newsletters', 'newsletterSendAttempts']] as const) {
    let query = db.collection(name).orderBy('__name__').limit(50);
    if (typeof state[kind] === 'string' && state[kind]) query = query.startAfter(state[kind]);
    const page = await query.get();
    for (const doc of page.docs) await db.runTransaction(async tx => {
      const data = (await tx.get(doc.ref)).data();
      if (!data) return;
      const action = newsletterRetentionAction(kind, data, now);
      if (action === 'delete-test') tx.delete(doc.ref);
      else if (action === 'redact-content' || action === 'redact-identity') {
        const patch: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData> = {};
        for (const field of ['content', 'subject', 'to', ...(action === 'redact-identity' ? ['uid'] : [])]) {
          if (field in data) patch[field] = FieldValue.delete();
        }
        if (Object.keys(patch).length) tx.update(doc.ref, patch);
      }
    });
    await stateRef.set({ [kind]: page.size === 50 ? page.docs.at(-1)!.id : '' }, { merge: true });
  }
  await db.runTransaction(async tx => {
    const ref = db.doc('newsletterDrafts/current');
    const data = (await tx.get(ref)).data();
    if (data?.lastTest && newsletterRetentionAction('tests', data.lastTest, now) === 'delete-test' && data.lastTest.to) {
      tx.update(ref, { 'lastTest.to': '', 'lastTest.subject': FieldValue.delete() });
    }
  });
}
