import { observedOnCall } from '../lib/operationalError';
import { createHash } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { identityCallableOptions as callableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { db } from '../lib/firebaseAdmin';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { parseContactCsv, sanitizeText } from '../shared';
import { mailingAddressIndexRef, mailingRecordId, verifiedMailingMatches } from '../lib/mailingContacts';

export const importContactsCsv = observedOnCall('importContactsCsv', 'functions/src/callables/contactImport.ts', callableOptions, async request => {
  const { uid } = requireAdmin(request);
  await enforceRateLimit({ key: `contactImport:${uid}`, max: 30, windowSeconds: 3600 });
  const { target, csv, dryRun, consentConfirmed, consentSource, requestId, action } = request.data || {};
  if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId))) throw new HttpsError('invalid-argument', 'Invalid import request ID.');
  const run = requestId ? db.collection('contactImportRuns').doc(requestId) : null;
  if (action === 'cancel') {
    if (!run) throw new HttpsError('invalid-argument', 'Missing import request ID.');
    return db.runTransaction(async tx => {
      const old = (await tx.get(run)).data();
      if (old && old.ownerUid !== uid) throw new HttpsError('permission-denied', 'Not your import.');
      if (old?.status === 'completed') return { cancelled: false, completed: true, ...old.result };
      tx.set(run, { ownerUid: uid, status: 'cancelled', at: FieldValue.serverTimestamp() });
      return { cancelled: true, completed: false };
    });
  }
  if (!['mailingList', 'volunteers'].includes(target) || typeof csv !== 'string') {
    throw new HttpsError('invalid-argument', 'Choose mailing list or volunteers and supply a CSV.');
  }
  if (dryRun !== undefined && typeof dryRun !== 'boolean') throw new HttpsError('invalid-argument', 'Invalid import preview flag.');
  const source = sanitizeText(consentSource).trim();
  const preferences = request.data?.preferences ?? { newsletters: true, reminders: false };
  if (target === 'mailingList' && (typeof preferences.newsletters !== 'boolean' || typeof preferences.reminders !== 'boolean'
    || (!preferences.newsletters && !preferences.reminders))) throw new HttpsError('invalid-argument', 'Choose at least one explicitly permitted email type.');
  if (target === 'mailingList' && (consentConfirmed !== true || !source || source.length > 200)) {
    throw new HttpsError('invalid-argument', 'Confirm email opt-in permission and describe its source (up to 200 characters).');
  }
  let parsed;
  try { parsed = parseContactCsv(csv, target); }
  catch (error) { throw Object.assign(new HttpsError('invalid-argument', (error as Error).message), { cause: error }); }
  if (parsed.errors.length) throw new HttpsError('invalid-argument', parsed.errors.slice(0, 5).join(' '));
  if (!parsed.contacts.length) throw new HttpsError('invalid-argument', 'No eligible contacts to import.');
  // Preserve legacy request fingerprints for the original newsletter-only flow.
  const fingerprint = createHash('sha256').update(JSON.stringify(preferences.newsletters && !preferences.reminders
    ? [target, csv, source] : [target, csv, source, { newsletters: preferences.newsletters, reminders: preferences.reminders }])).digest('hex');
  const matches = target === 'mailingList' ? await verifiedMailingMatches(parsed.contacts.map(contact => contact.email)) : new Map<string, string>();

  // Read legacy random-ID entries as well as deterministic import IDs. Never
  // modify an existing record, in particular an unsubscribe/suppression record.
  // The deterministic ID makes retries and simultaneous imports idempotent.
  const result = await db.runTransaction(async tx => {
    const prior = run ? (await tx.get(run)).data() : null;
    if (prior && prior.ownerUid !== uid) throw new HttpsError('permission-denied', 'Not your import.');
    if (prior?.status === 'cancelled') throw new HttpsError('cancelled', 'Import cancelled. No contacts were added by this request.');
    if (prior?.status === 'completed') {
      if (prior.fingerprint !== fingerprint) throw new HttpsError('failed-precondition', 'This request ID belongs to a different import.');
      return prior.result;
    }
    // Legacy records may use mixed-case email addresses and random IDs. Check
    // them case-insensitively so a legacy unsubscribe cannot be circumvented.
    const legacy = await tx.get(db.collection(target).limit(10001));
    if (legacy.size > 10000) throw new HttpsError('resource-exhausted', 'This list needs a managed bulk import. No contacts were changed.');
    const existingEmails = new Set(legacy.docs.map(doc => String(doc.data().email || '').trim().toLowerCase()));
    const entries = await Promise.all(parsed.contacts.map(async contact => {
      const id = mailingRecordId(contact.email);
      const ref = db.collection(target).doc(id);
      const byId = await tx.get(ref);
      const suppression = target === 'mailingList' ? await tx.get(db.doc(`mailingSuppressions/${id}`)) : null;
      const indexRef = target === 'mailingList' ? mailingAddressIndexRef(contact.email) : null;
      return { contact, ref, indexRef, exists: existingEmails.has(contact.email) || byId.exists || suppression?.exists };
    }));
    const profiles = matches.size ? await tx.getAll(...[...new Set(matches.values())].map(id => db.collection('users').doc(id))) : [];
    const validUsers = new Set(profiles.filter(doc => doc.exists && doc.data()?.accountStatus !== 'deleting'
      && matches.get(String(doc.data()?.email || '').trim().toLowerCase()) === doc.id).map(doc => doc.id));
    let added = 0, existing = 0;
    for (const entry of entries) {
      if (entry.exists) { existing++; continue; }
      added++;
      if (dryRun === true) continue;
      tx.create(entry.ref, {
        ...entry.contact,
        source: 'admin-csv', importedBy: uid, importedAt: FieldValue.serverTimestamp(),
        ...(run ? { importBatchId: run.id } : {}),
        ...(target === 'mailingList' ? {
          contactId: validUsers.has(matches.get(entry.contact.email) || '') ? matches.get(entry.contact.email)! : entry.ref.id,
          ...(validUsers.has(matches.get(entry.contact.email) || '') ? { userId: matches.get(entry.contact.email)!, linkedAt: FieldValue.serverTimestamp() } : {}),
        } : {}),
        ...(target === 'mailingList'
          ? { status: 'subscribed', preferences: { newsletters: preferences.newsletters, reminders: preferences.reminders }, addedAt: FieldValue.serverTimestamp(), consentSource: source, consentRecordedAt: FieldValue.serverTimestamp() }
          : { joinDate: FieldValue.serverTimestamp() }),
      });
      if (entry.indexRef) {
        tx.set(entry.indexRef, { contactIds: FieldValue.arrayUnion(entry.ref.id), createdAt: FieldValue.serverTimestamp() }, { merge: true });
      }
    }
    const summary = { added, existing, duplicates: parsed.duplicates, excluded: parsed.excluded, total: parsed.total, dryRun: dryRun === true };
    if (run && !dryRun) tx.set(run, { ownerUid: uid, status: 'completed', fingerprint, target, result: summary, at: FieldValue.serverTimestamp() });
    return summary;
  });
  if (!result.dryRun) await recordAdminAction(request, {
    action: 'contacts.import', summary: 'Imported CSV contacts', resourceType: target,
    // Do not put CSV rows, addresses, or consent-source free text in audit logs.
    details: { added: result.added, existing: result.existing, excluded: result.excluded },
  });
  return result;
});
