import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from './firebaseAdmin';
import { mailingIds, mailingRecordId } from './mailingContacts';
import { sanitizeText, sanitizeEmail } from '../shared';
import { emptyMailingAudience, mailingEligibility, type MailingAudience, type MailingGroup } from '../../../shared/src/mailingAudience';
import { mailingSuppressed } from '../../../shared/src/mailingPolicy';

const groupsRef = () => db.doc('mailingSettings/groups');
export async function listMailingGroups(): Promise<MailingGroup[]> {
  return (await groupsRef().get()).data()?.groups || [];
}
export async function createMailingGroup(input: unknown, uid: string): Promise<MailingGroup[]> {
  const name = sanitizeText(input).trim();
  if (!name || name.length > 60) throw new HttpsError('invalid-argument', 'Enter a group name of 1–60 characters.');
  // Stable ID makes retries idempotent; names are never used as object paths.
  const id = createHash('sha256').update(name.toLowerCase()).digest('hex');
  return db.runTransaction(async tx => {
    const groups: MailingGroup[] = (await tx.get(groupsRef())).data()?.groups || [];
    if (groups.some(group => group.id === id)) return groups;
    if (groups.length >= 50) throw new HttpsError('resource-exhausted', 'The mailing list supports up to 50 groups.');
    const next = [...groups, { id, name }].sort((a, b) => a.name.localeCompare(b.name));
    tx.set(groupsRef(), { groups: next, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() });
    return next;
  });
}
export function parseMailingAudience(value: unknown): MailingAudience {
  if (value === undefined) return emptyMailingAudience();
  if (!value || typeof value !== 'object') throw new HttpsError('invalid-argument', 'Invalid recipients.');
  const data = value as MailingAudience;
  if (!['newsletters', 'reminders'].includes(data.topic)
    || !Array.isArray(data.contactIds) || !Array.isArray(data.groupIds) || data.groupIds.length > 50) {
    throw new HttpsError('invalid-argument', 'Choose a message type and valid recipients.');
  }
  return { topic: data.topic, contactIds: data.contactIds.length ? mailingIds(data.contactIds) : [],
    groupIds: data.groupIds.length ? mailingIds(data.groupIds) : [] };
}

/** Preview only. A future send must resolve eligibility and provider suppression again. */
export async function previewMailingAudience(audience: MailingAudience) {
  const { emails: _emails, ...report } = await resolveMailingAudience(audience);
  return report;
}

/** Canonical eligibility is re-read immediately before creating each campaign. */
export async function resolveMailingAudience(audience: MailingAudience) {
  if (!audience.contactIds.length && !audience.groupIds.length) return { emails: [] as string[], eligible: 0, excluded: 0, selected: 0, duplicates: 0 };
  const groups = await listMailingGroups();
  const validGroups = new Set(groups.map(group => group.id));
  if (audience.groupIds.some(id => !validGroups.has(id))) throw new HttpsError('failed-precondition', 'A selected group no longer exists. Reload the mailing list.');
  const docs = await db.collection('mailingList').limit(10001).get();
  if (docs.size > 10000) throw new HttpsError('resource-exhausted', 'This list needs a managed audience review.');
  const selected = docs.docs.filter(doc => audience.contactIds.includes(doc.id)
    || (Array.isArray(doc.data().groupIds) && doc.data().groupIds.some((id: string) => audience.groupIds.includes(id))));
  const missing = audience.contactIds.filter(id => !docs.docs.some(doc => doc.id === id)).length;
  const emails = [...new Set(selected.map(doc => sanitizeEmail(doc.data().email)).filter(Boolean))];
  const suppressed = new Set<string>();
  for (let start = 0; start < emails.length; start += 300) {
    const suppressions = await db.getAll(...emails.slice(start, start + 300).map(email => db.doc(`mailingSuppressions/${mailingRecordId(email)}`)));
    for (const doc of suppressions) if (mailingSuppressed(doc.data(), audience.topic)) suppressed.add(doc.id);
  }
  // A legacy duplicate unsubscribe must suppress that address, even if another
  // selected record says subscribed. Group overlap never yields duplicate mail.
  const blocked = new Set(docs.docs.filter(doc => (doc.data().status && doc.data().status !== 'subscribed')
    || doc.data().archivedAt || doc.data().unsubscribedAt || doc.data().deletedAt
    || doc.data().preferences?.[audience.topic] === false).map(doc => sanitizeEmail(doc.data().email)));
  const eligible = new Set<string>();
  let excluded = missing;
  for (const doc of selected) {
    const data = doc.data(), email = sanitizeEmail(data.email);
    if (!email || blocked.has(email) || suppressed.has(mailingRecordId(email)) || !mailingEligibility(data, audience.topic)) { excluded++; continue; }
    eligible.add(email);
  }
  return { emails: [...eligible].sort(), eligible: eligible.size, excluded, selected: selected.length + missing,
    duplicates: selected.length + missing - excluded - eligible.size };
}

export async function updateMailingMembership(ids: string[], data: any, uid: string): Promise<number> {
  const preferences = data.action === 'preferences' ? data.preferences : null;
  const source = sanitizeText(data.consentSource).trim();
  if (preferences && (typeof preferences.newsletters !== 'boolean' || typeof preferences.reminders !== 'boolean')) {
    throw new HttpsError('invalid-argument', 'Choose newsletter and reminder permissions separately.');
  }
  if (data.action === 'preferences' && !preferences) throw new HttpsError('invalid-argument', 'Missing permissions.');
  if (preferences && (preferences.newsletters || preferences.reminders) && (!source || source.length > 200 || data.consentConfirmed !== true)) {
    throw new HttpsError('invalid-argument', 'Confirm permission and record its source before enabling a message type.');
  }
  if (!preferences && !['add', 'remove'].includes(data.operation)) throw new HttpsError('invalid-argument', 'Choose add or remove group membership.');
  return db.runTransaction(async tx => {
    const groups: MailingGroup[] = (await tx.get(groupsRef())).data()?.groups || [];
    if (!preferences && !groups.some(group => group.id === data.groupId)) throw new HttpsError('not-found', 'Group not found.');
    const docs = await tx.getAll(...ids.map(id => db.doc(`mailingList/${id}`)));
    if (docs.some(doc => !doc.exists || doc.data()?.status === 'deleting')) throw new HttpsError('failed-precondition', 'A selected contact was removed. Refresh the list.');
    for (const doc of docs) {
      if (preferences) tx.update(doc.ref, { preferences: { newsletters: preferences.newsletters, reminders: preferences.reminders },
        preferenceSource: source, preferenceUpdatedBy: uid, preferenceUpdatedAt: FieldValue.serverTimestamp() });
      else tx.update(doc.ref, { groupIds: data.operation === 'add' ? FieldValue.arrayUnion(data.groupId) : FieldValue.arrayRemove(data.groupId) });
    }
    tx.set(db.doc('systemState/newsletterDelivery'), { suppressionGeneration: FieldValue.increment(1) }, { merge: true });
    return docs.length;
  });
}
