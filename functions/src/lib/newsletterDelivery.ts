import { fieldNotesEmail } from '../../../shared/src/fieldNotesEmail';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { reportOperationalError } from './operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from './firebaseAdmin';
import { siteUrl } from './environment';
import { mailingAddressIndexRef, mailingRecordId } from './mailingContacts';
import { mailingEligibility } from '../../../shared/src/mailingAudience';
import { mailingSuppressed, newsletterSuppressionScope } from '../../../shared/src/mailingPolicy';
import { sanitizeEmail } from '../shared';
import { brevo, BrevoFailure, newsletterConfigured, newsletterEmulated, newsletterHtml, newsletterReplyTo, newsletterSender, type NewsletterContent } from './brevoCampaigns';

export const deliverySettings = () => db.doc('systemState/newsletterDelivery');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export function validWebhookAuthorization(header: unknown, expectedHash: unknown): boolean {
  if (typeof header !== 'string' || !/^Bearer [a-f0-9]{64}$/.test(header)
    || typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHash)) return false;
  return timingSafeEqual(Buffer.from(tokenHash(header.slice(7)), 'hex'), Buffer.from(expectedHash, 'hex'));
}
export async function reportNewsletterFailure(operation: string, error: unknown, extra: Record<string, unknown> = {}): Promise<void> {
  await reportOperationalError(error, `newsletter.${operation}`, {
    operation, source: 'functions/src/lib/newsletterDelivery.ts', ...extra,
  });
}
export async function newsletterDeliveryReady(): Promise<boolean> {
  if (!newsletterConfigured()) return false;
  const settings = (await deliverySettings().get()).data();
  return deliveryStateReady(settings);
}

function deliveryStateReady(settings: FirebaseFirestore.DocumentData | undefined): boolean {
  const pending = settings?.pendingSuppressionCount ?? 0;
  const generation = settings?.suppressionGeneration ?? 0;
  return settings?.enabled === true && settings.trackingDisabledVerified === true
    && Number.isSafeInteger(pending) && pending === 0
    && Number.isSafeInteger(generation) && generation >= 0
    && Number.isSafeInteger(settings.folderId) && settings.folderId > 0
    && Number.isSafeInteger(settings.listId) && settings.listId > 0
    && typeof settings.webhookTokenHash === 'string' && /^[a-f0-9]{64}$/.test(settings.webhookTokenHash);
}

/** Topic opt-outs never disable separately requested RSVP reminders. */
export async function suppressNewsletterAddress(email: string, event: string): Promise<void> {
  const scope = newsletterSuppressionScope(event);
  if (!scope) return;
  await db.runTransaction(async tx => {
    const index = await tx.get(mailingAddressIndexRef(email));
    if (!index.exists) return; // This Brevo account may contain other projects.
    const ids = index.data()?.contactIds;
    if (!Array.isArray(ids) || ids.length > 200 || ids.some(id => typeof id !== 'string' || id.includes('/'))) throw new Error('Invalid mailing index');
    const marker = db.doc(`mailingSuppressions/${mailingRecordId(email)}`);
    const old = await tx.get(marker);
    const settings = await tx.get(deliverySettings());
    const docs = ids.length ? await tx.getAll(...ids.map(id => db.doc(`mailingList/${id}`))) : [];
    const effectiveScope = old.exists && old.data()?.scope !== 'newsletters' ? 'all' : scope;
    const incrementable = (value: unknown) => {
      const current = value ?? 0;
      if (!Number.isSafeInteger(current) || Number(current) < 0 || Number(current) >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid newsletter suppression state');
      return Number(current);
    };
    tx.set(marker, { scope: effectiveScope, reason: event, providerSyncPending: true,
      suppressionGeneration: incrementable(old.data()?.suppressionGeneration) + 1,
      updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(deliverySettings(), {
      suppressionGeneration: incrementable(settings.data()?.suppressionGeneration) + 1,
      pendingSuppressionCount: incrementable(settings.data()?.pendingSuppressionCount) + (old.data()?.providerSyncPending === true ? 0 : 1),
    }, { merge: true });
    for (const doc of docs) if (doc.exists && sanitizeEmail(doc.data()?.email) === email) {
      tx.update(doc.ref, { 'preferences.newsletters': false, newsletterUnsubscribedAt: FieldValue.serverTimestamp(),
        ...(effectiveScope === 'all' ? { 'preferences.reminders': false } : {}) });
    }
  });
}

export async function blockBrevoNewsletterAddress(email: string, suppressionId = mailingRecordId(email)): Promise<void> {
  const marker = db.doc(`mailingSuppressions/${suppressionId}`);
  const generation = (await marker.get()).data()?.suppressionGeneration;
  if (!newsletterEmulated()) {
    try {
      await brevo(`contacts/${encodeURIComponent(email)}`, { emailBlacklisted: true }, 'PUT');
      const verified = await brevo<{ id: number; email: string; emailBlacklisted: boolean }>(`contacts/${encodeURIComponent(email)}`);
      if (verified.emailBlacklisted !== true || (/^[0-9]+$/.test(email) ? verified.id !== Number(email) : sanitizeEmail(verified.email) !== email)) {
        throw new BrevoFailure(true, 'Provider suppression is not verified; delivery remains blocked.');
      }
    }
    catch (error) { if (!(error instanceof BrevoFailure) || error.statusCode !== 404) throw error; }
  }
  await db.runTransaction(async tx => {
    const [current, state] = await Promise.all([tx.get(marker), tx.get(deliverySettings())]);
    if (current.data()?.providerSyncPending !== true || current.data()?.suppressionGeneration !== generation) return;
    const pending = state.data()?.pendingSuppressionCount;
    if (!Number.isSafeInteger(pending) || pending < 1) throw new Error('Invalid newsletter suppression synchronization state');
    tx.update(marker, { providerSyncPending: false, providerSyncedAt: FieldValue.serverTimestamp() });
    tx.update(deliverySettings(), { pendingSuppressionCount: pending - 1 });
  });
}

export async function blockDeletedBrevoContact(id: unknown, suppressionId: string): Promise<void> {
  if (!Number.isSafeInteger(id) || Number(id) <= 0) throw new Error('Invalid provider contact ID');
  // The numeric provider ID lets deletion reconciliation avoid retaining the
  // raw email address after its local contact/token records are erased.
  await blockBrevoNewsletterAddress(String(id), suppressionId);
}

export async function newsletterUnsubscribeUrl(email: string): Promise<string> {
  const token = await db.runTransaction(async tx => {
    const ref = db.doc(`newsletterPrivateAddresses/${mailingRecordId(email)}`);
    const existing = (await tx.get(ref)).data();
    if (typeof existing?.token === 'string' && /^[a-f0-9]{64}$/.test(existing.token)) return existing.token;
    const value = randomBytes(32).toString('hex');
    tx.create(db.doc(`newsletterUnsubscribeTokens/${tokenHash(value)}`), { email, createdAt: FieldValue.serverTimestamp() });
    tx.set(ref, { token: value }, { merge: true });
    return value;
  });
  // Fragments are not included in HTTP request URLs or referrer headers.
  return `${siteUrl}/newsletter/unsubscribe#${token}`;
}

export async function unsubscribeWithToken(token: unknown): Promise<void> {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new HttpsError('invalid-argument', 'Use the unsubscribe link in your newsletter.');
  const record = (await db.doc(`newsletterUnsubscribeTokens/${tokenHash(token)}`).get()).data();
  const email = sanitizeEmail(record?.email);
  if (!email) throw new HttpsError('not-found', 'This unsubscribe link is not valid.');
  await suppressNewsletterAddress(email, 'unsubscribed');
  // Persist first. A provider outage cannot undo a local opt-out. The scheduled
  // reconciliation retries the provider update before any later campaign send.
  if (newsletterConfigured()) {
    try { await blockBrevoNewsletterAddress(email); }
    catch (error) { await reportNewsletterFailure('unsubscribe-provider-sync', error); }
  }
}

/** Never unset a provider block, even when local consent says subscribed. */
export async function syncNewsletterContact(email: string, listId: number): Promise<boolean> {
  if (newsletterEmulated()) return true;
  let exists = false;
  try {
    const remote = await brevo<{ email: string; emailBlacklisted: boolean }>(`contacts/${encodeURIComponent(email)}`);
    if (sanitizeEmail(remote.email) !== email || typeof remote.emailBlacklisted !== 'boolean') throw new Error('Invalid provider contact');
    exists = true;
    if (remote.emailBlacklisted) { await suppressNewsletterAddress(email, 'provider-blocked'); return false; }
  } catch (error) { if (!(error instanceof BrevoFailure) || error.statusCode !== 404) throw error; }
  const attributes = { NEWSLETTER_UNSUBSCRIBE_URL: await newsletterUnsubscribeUrl(email), _PIXEL_TRACKING_CONSENT: false };
  if (exists) await brevo(`contacts/${encodeURIComponent(email)}`, { listIds: [listId], attributes }, 'PUT');
  else await brevo('contacts', { email, listIds: [listId], attributes });
  const verified = await brevo<{ id: number; email: string; emailBlacklisted: boolean; attributes?: Record<string, unknown> }>(`contacts/${encodeURIComponent(email)}`);
  if (sanitizeEmail(verified.email) !== email || verified.attributes?._PIXEL_TRACKING_CONSENT !== false
    || verified.attributes?.NEWSLETTER_UNSUBSCRIBE_URL !== attributes.NEWSLETTER_UNSUBSCRIBE_URL) {
    throw new BrevoFailure(true, 'Brevo did not retain the no-tracking preference and unsubscribe link. Delivery remains blocked.');
  }
  if (!Number.isSafeInteger(verified.id) || verified.id <= 0) throw new Error('Invalid provider contact ID');
  await mailingAddressIndexRef(email).set({ brevoContactId: verified.id }, { merge: true });
  if (verified.emailBlacklisted) { await suppressNewsletterAddress(email, 'provider-blocked'); return false; }
  return true;
}

export async function addressEligible(email: string): Promise<boolean> {
  const index = (await mailingAddressIndexRef(email).get()).data();
  const ids: string[] = index?.contactIds || [];
  if (!Array.isArray(ids) || !ids.length || ids.length > 200
    || ids.some(id => typeof id !== 'string' || !id || id.includes('/'))) return false;
  const [marker, ...contacts] = await db.getAll(db.doc(`mailingSuppressions/${mailingRecordId(email)}`), ...ids.map(id => db.doc(`mailingList/${id}`)));
  return !mailingSuppressed(marker.data(), 'newsletters') && contacts.every(doc => doc.exists
    && sanitizeEmail(doc.data()?.email) === email && mailingEligibility(doc.data()!, 'newsletters'));
}

export function subscriberNewsletterHtml(content: NewsletterContent): string {
  if (content.fieldNotes) return fieldNotesEmail(content.fieldNotes, content.subject, content.previewText || '', true);
  return newsletterHtml(content)
    .replace('<p>TEST PREVIEW — not sent to subscribers</p>', '')
    .replace('<p>This preview was requested by the administrator receiving it.</p>',
      '<p><a href="{{ contact.NEWSLETTER_UNSUBSCRIBE_URL }}">Unsubscribe from newsletters</a></p>');
}

export async function createSubscriberCampaign(content: NewsletterContent, id: string, emails: string[], folderId: number): Promise<{ campaignId: number; listId: number; count: number }> {
  if (newsletterEmulated()) return { campaignId: 1, listId: 1, count: emails.length };
  const list = await brevo<{ id: number }>('contacts/lists', { name: `Newsletter ${id}`, folderId });
  if (!Number.isSafeInteger(list.id) || list.id <= 0) throw new Error('Invalid provider list');
  let count = 0;
  for (const email of emails) {
    if (!await addressEligible(email)) continue;
    if (await syncNewsletterContact(email, list.id)) count++;
  }
  // Re-read after preparing contacts. Revoke locally removed recipients from
  // this immutable per-attempt list before creating its campaign.
  for (const email of emails) if (!await addressEligible(email)) {
    await brevo(`contacts/lists/${list.id}/contacts/remove`, { emails: [email] });
  }
  const members = await brevo<{ contacts?: { email: string; emailBlacklisted: boolean }[]; count: number }>(`contacts/lists/${list.id}/contacts?limit=500`);
  const wanted = new Set(emails);
  const actual = members.contacts || [];
  if (actual.length !== members.count || actual.some(contact => !wanted.has(sanitizeEmail(contact.email)))) throw new Error('Provider audience mismatch');
  count = actual.filter(contact => !contact.emailBlacklisted).length;
  if (!count) throw new BrevoFailure(true, 'No eligible newsletter recipients remain.');
  const campaign = await brevo<{ id: number }>('emailCampaigns', {
    name: `Newsletter ${id}`, sender: newsletterSender, subject: content.subject,
    replyTo: newsletterReplyTo,
    htmlContent: subscriberNewsletterHtml(content), recipients: { listIds: [list.id] },
    mirrorActive: false,
  });
  if (!Number.isSafeInteger(campaign.id) || campaign.id <= 0) throw new Error('Invalid provider campaign');
  return { campaignId: campaign.id, listId: list.id, count };
}

/** One dispatch may prepare its final audience at a time. All suppression
 * transactions invalidate its generation, including an unsuccessful provider
 * sync. Never perform provider requests inside a retryable Firestore callback. */
export async function prepareNewsletterDispatch(id: string, listId: number, emails: string[]): Promise<{ generation: number; count: number }> {
  const generation = await db.runTransaction(async tx => {
    const state = (await tx.get(deliverySettings())).data();
    if (!newsletterConfigured() || !deliveryStateReady(state)
      || (state?.dispatchLease && state.dispatchLease.expiresAt > Date.now())) {
      throw new BrevoFailure(true, 'Newsletter delivery is paused or another dispatch is in progress.');
    }
    const version = state?.suppressionGeneration ?? 0;
    if (!Number.isSafeInteger(version) || version < 0) throw new Error('Invalid suppression generation');
    tx.set(deliverySettings(), { dispatchLease: { id, expiresAt: Date.now() + 10 * 60000, stage: 'preparing' } }, { merge: true });
    return version;
  });
  if (newsletterEmulated()) {
    const eligible = await Promise.all(emails.map(addressEligible));
    const count = eligible.filter(Boolean).length;
    if (!count) throw new BrevoFailure(true, 'No eligible newsletter recipients remain.');
    return { generation, count };
  }
  const wanted = new Set(emails);
  const members = async () => {
    const page = await brevo<{ contacts?: { email: string; emailBlacklisted: boolean }[]; count: number }>(`contacts/lists/${listId}/contacts?limit=500`);
    const actual = page.contacts || [];
    const addresses = actual.map(contact => sanitizeEmail(contact.email));
    if (actual.length !== page.count || actual.length > 200 || new Set(addresses).size !== addresses.length
      || actual.some((contact, index) => !addresses[index] || !wanted.has(addresses[index]) || typeof contact.emailBlacklisted !== 'boolean')) {
      throw new BrevoFailure(true, 'Provider audience changed; review the campaign before another send.');
    }
    return actual;
  };
  for (const contact of await members()) {
    const email = sanitizeEmail(contact.email);
    if (contact.emailBlacklisted || !await addressEligible(email)) {
      await brevo(`contacts/lists/${listId}/contacts/remove`, { emails: [email] });
    }
  }
  const final = await members();
  for (const contact of final) if (contact.emailBlacklisted || !await addressEligible(sanitizeEmail(contact.email))) {
    throw new BrevoFailure(true, 'A recipient opted out while preparing delivery. No send was submitted.');
  }
  if (!final.length) throw new BrevoFailure(true, 'No eligible newsletter recipients remain.');
  return { generation, count: final.length };
}

export async function authorizeNewsletterDispatch(id: string, generation: number): Promise<void> {
  await db.runTransaction(async tx => {
    const state = (await tx.get(deliverySettings())).data();
    if (!newsletterConfigured() || !deliveryStateReady(state) || state?.dispatchLease?.id !== id
      || state.dispatchLease.stage !== 'preparing' || state.dispatchLease.expiresAt <= Date.now()
      || (state.suppressionGeneration ?? 0) !== generation) {
      throw new BrevoFailure(true, 'Delivery was paused or consent changed before dispatch. No send was submitted.');
    }
    tx.update(deliverySettings(), { 'dispatchLease.stage': 'dispatching' });
    tx.update(db.doc(`newsletterSendAttempts/${id}`), { dispatchStartedAt: new Date().toISOString() });
  });
}

export async function releaseNewsletterDispatch(id: string): Promise<void> {
  await db.runTransaction(async tx => {
    const state = (await tx.get(deliverySettings())).data();
    if (state?.dispatchLease?.id === id) tx.update(deliverySettings(), { dispatchLease: FieldValue.delete() });
  });
}

export async function sendSubscriberCampaign(campaignId: number): Promise<void> {
  if (newsletterEmulated()) return;
  if (!Number.isSafeInteger(campaignId) || campaignId <= 0) throw new Error('Invalid campaign');
  await brevo(`emailCampaigns/${campaignId}/sendNow`, {});
}
