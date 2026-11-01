import { createHash } from 'node:crypto';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { db } from '../lib/firebaseAdmin';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { parseContactCsv, sanitizeText } from '../shared';

export const importContactsCsv = onCall(callableOptions, async request => {
  const { uid } = requireAdmin(request);
  await enforceRateLimit({ key: `contactImport:${uid}`, max: 30, windowSeconds: 3600 });
  const { target, csv, dryRun, consentConfirmed, consentSource } = request.data || {};
  if (!['mailingList', 'volunteers'].includes(target) || typeof csv !== 'string') {
    throw new HttpsError('invalid-argument', 'Choose mailing list or volunteers and supply a CSV.');
  }
  const source = sanitizeText(consentSource).trim();
  if (target === 'mailingList' && (consentConfirmed !== true || !source || source.length > 200)) {
    throw new HttpsError('invalid-argument', 'Confirm newsletter opt-in permission and describe its source (up to 200 characters).');
  }
  let parsed;
  try { parsed = parseContactCsv(csv, target); }
  catch (error) { throw new HttpsError('invalid-argument', (error as Error).message); }
  if (parsed.errors.length) throw new HttpsError('invalid-argument', parsed.errors.slice(0, 5).join(' '));
  if (!parsed.contacts.length) throw new HttpsError('invalid-argument', 'No eligible contacts to import.');

  // Read legacy random-ID entries as well as deterministic import IDs. Never
  // modify an existing record, in particular an unsubscribe/suppression record.
  // The deterministic ID makes retries and simultaneous imports idempotent.
  const result = await db.runTransaction(async tx => {
    // Legacy records may use mixed-case email addresses and random IDs. Check
    // them case-insensitively so a legacy unsubscribe cannot be circumvented.
    const legacy = await tx.get(db.collection(target).limit(10001));
    if (legacy.size > 10000) throw new HttpsError('resource-exhausted', 'This list needs a managed bulk import. No contacts were changed.');
    const existingEmails = new Set(legacy.docs.map(doc => String(doc.data().email || '').trim().toLowerCase()));
    const entries = await Promise.all(parsed.contacts.map(async contact => {
      const id = `csv-${createHash('sha256').update(contact.email).digest('hex')}`;
      const ref = db.collection(target).doc(id);
      const byId = await tx.get(ref);
      return { contact, ref, exists: existingEmails.has(contact.email) || byId.exists };
    }));
    let added = 0, existing = 0;
    for (const entry of entries) {
      if (entry.exists) { existing++; continue; }
      added++;
      if (dryRun === true) continue;
      tx.create(entry.ref, {
        ...entry.contact,
        source: 'admin-csv', importedBy: uid, importedAt: FieldValue.serverTimestamp(),
        ...(target === 'mailingList'
          ? { status: 'subscribed', addedAt: FieldValue.serverTimestamp(), consentSource: source, consentRecordedAt: FieldValue.serverTimestamp() }
          : { joinDate: FieldValue.serverTimestamp() }),
      });
    }
    return { added, existing, duplicates: parsed.duplicates, excluded: parsed.excluded, total: parsed.total, dryRun: dryRun === true };
  });
  if (!result.dryRun) await recordAdminAction(request, {
    action: 'contacts.import', summary: 'Imported CSV contacts', resourceType: target,
    // Do not put CSV rows, addresses, or consent-source free text in audit logs.
    details: { added: result.added, existing: result.existing, excluded: result.excluded },
  });
  return result;
});
