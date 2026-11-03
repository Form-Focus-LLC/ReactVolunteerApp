import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { adminAuth, db } from './firebaseAdmin';
import { sanitizeEmail } from '../shared';

export const mailingRecordId = (email: string) => `csv-${createHash('sha256').update(email).digest('hex')}`;
export const mailingAddressIndexRef = (email: string) => db.collection('mailingAddressIndex').doc(mailingRecordId(email));
export const mailingAddressIndexStateRef = () => db.collection('systemState').doc('mailingAddressIndex');
export function mailingIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 200 || value.some(id => typeof id !== 'string' || !id || id.length > 150 || id.includes('/'))) {
    throw new HttpsError('invalid-argument', 'Select between 1 and 200 valid mailing records.');
  }
  return [...new Set(value)];
}

/** Use Auth ownership, not names or client-editable profile metadata. */
export async function verifiedMailingMatches(emails: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(emails.map(sanitizeEmail).filter(Boolean))];
  const matches = new Map<string, string>();
  for (let start = 0; start < unique.length; start += 100) {
    const result = await adminAuth.getUsers(unique.slice(start, start + 100).map(email => ({ email })));
    for (const user of result.users) {
      if (user.emailVerified && !user.disabled && user.email) matches.set(sanitizeEmail(user.email), user.uid);
    }
  }
  return matches;
}

export async function archiveMailingContacts(ids: string[], actor: string): Promise<number> {
  return db.runTransaction(async tx => {
    const docs = await tx.getAll(...ids.map(id => db.collection('mailingList').doc(id)));
    let changed = 0;
    for (const doc of docs) {
      const data = doc.data();
      if (!data || data.archivedAt || ['archived', 'deleting'].includes(data.status)) continue;
      tx.update(doc.ref, { archivedAt: FieldValue.serverTimestamp(), archivedBy: actor,
        previousStatus: data.status || (data.unsubscribedAt ? 'unsubscribed' : 'subscribed'), status: 'archived',
        contactId: data.contactId || doc.id });
      changed++;
    }
    if (changed) tx.set(db.doc('systemState/newsletterDelivery'), { suppressionGeneration: FieldValue.increment(1) }, { merge: true });
    return changed;
  });
}

/** Mailing-only removal. Never touches Firebase Auth, profiles, or RSVPs.
 * Each record is resumable; a batch can partly finish before a later failure.
 */
export async function deleteMailingContacts(ids: string[]): Promise<number> {
  let deleted = 0;
  for (const id of ids) {
    const ref = db.doc(`mailingList/${id}`);
    const existed = await db.runTransaction(async tx => {
      const doc = await tx.get(ref), data = doc.data();
      if (!data) return false;
      const email = sanitizeEmail(data.email);
      if (!email) {
        tx.update(ref, { status: 'deleting', deletedAt: FieldValue.serverTimestamp() });
        return true;
      }
      const [tests, schedules, draft, privateAddress] = await Promise.all([
        tx.get(db.collection('newsletterTestAttempts').where('to', '==', email).limit(201)),
        tx.get(db.collection('emailSchedules').where('to', '==', email).limit(201)),
        tx.get(db.doc('newsletterDrafts/current')),
        tx.get(db.doc(`newsletterPrivateAddresses/${mailingRecordId(email)}`)),
      ]);
      if (tests.size > 200 || schedules.size > 200) throw new HttpsError('resource-exhausted', 'This address needs managed history cleanup. Other selected deletions may have completed; refresh the list.');
      if (['pending', 'unknown'].includes(draft.data()?.lastSend?.status)
        || [...tests.docs, ...schedules.docs].some(item => ['pending', 'dispatching', 'unknown'].includes(item.data().status))) {
        throw new HttpsError('failed-precondition', 'An email for this address is in progress or unconfirmed. Reconcile it before deletion. Other selected deletions may have completed; refresh the list.');
      }
      // All send claims/imports read this marker. It contains no name, raw
      // address, UID, or history, but its digest is still pseudonymous data.
      if (email) tx.set(db.doc(`mailingSuppressions/${mailingRecordId(email)}`), { reason: 'admin-deletion', scope: 'all' }, { merge: true });
      const token = privateAddress.data()?.token;
      if (typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)) tx.delete(db.doc(`newsletterUnsubscribeTokens/${createHash('sha256').update(token).digest('hex')}`));
      tx.delete(privateAddress.ref);
      tx.update(ref, { status: 'deleting', deletedAt: FieldValue.serverTimestamp() });
      for (const history of [...tests.docs, ...schedules.docs]) tx.delete(history.ref);
      if (sanitizeEmail(draft.data()?.lastTest?.to) === email && email) tx.update(draft.ref, { lastTest: FieldValue.delete() });
      return true;
    });
    // Also finish child cleanup on a retry if a prior recursive deletion removed
    // the parent before an interruption. History refresh refuses deleting rows.
    await db.recursiveDelete(ref);
    if (existed) deleted++;
  }
  return deleted;
}

export async function linkMailingContacts(ids: string[]): Promise<{ linked: number; unmatched: number; conflicts: number }> {
  const initial = await db.getAll(...ids.map(id => db.collection('mailingList').doc(id)));
  const matches = await verifiedMailingMatches(initial.map(doc => sanitizeEmail(doc.data()?.email)));
  return db.runTransaction(async tx => {
    const docs = await tx.getAll(...initial.map(doc => doc.ref));
    const userIds = [...new Set(matches.values())];
    const profiles = userIds.length ? await tx.getAll(...userIds.map(id => db.collection('users').doc(id))) : [];
    const valid = new Set(profiles.filter(doc => doc.exists && doc.data()?.accountStatus !== 'deleting'
      && matches.get(sanitizeEmail(doc.data()?.email)) === doc.id).map(doc => doc.id));
    let linked = 0, unmatched = 0, conflicts = 0;
    for (const doc of docs) {
      const data = doc.data();
      if (!data) { unmatched++; continue; }
      const uid = matches.get(sanitizeEmail(data.email));
      // Never transfer an already linked identity to another account automatically.
      if (data.userId && data.userId !== uid) { conflicts++; continue; }
      if (!uid || !valid.has(uid)) {
        unmatched++;
        if (!data.contactId) tx.update(doc.ref, { contactId: doc.id });
        continue;
      }
      tx.update(doc.ref, { contactId: uid, userId: uid, linkedAt: data.linkedAt || FieldValue.serverTimestamp() });
      linked++;
    }
    return { linked, unmatched, conflicts };
  });
}

export async function linkVerifiedAccountMailing(uid: string, email: string): Promise<void> {
  const user = await adminAuth.getUser(uid);
  if (!user.emailVerified || user.disabled || sanitizeEmail(user.email) !== email) return;
  const docs = await db.collection('mailingList').where('email', '==', email).limit(201).get();
  if (docs.size > 200) return; // Legacy duplicates require explicit admin reconciliation.
  if (docs.size) await linkMailingContacts(docs.docs.map(doc => doc.id));
}
