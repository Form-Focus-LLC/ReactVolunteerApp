import { observedTask } from '../lib/operationalError';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { runtimeConfig } from '../generatedConfig';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { callableOptions } from '../lib/options';
import { db } from '../lib/firebaseAdmin';
import { sanitizeEmail } from '../shared';
import { newsletterConfigured, newsletterSecrets } from '../lib/brevoCampaigns';
import { enforceRateLimit } from '../lib/rateLimiter';
import { addressEligible, blockBrevoNewsletterAddress, blockDeletedBrevoContact, deliverySettings, reportNewsletterFailure, suppressNewsletterAddress, syncNewsletterContact, unsubscribeWithToken, validWebhookAuthorization } from '../lib/newsletterDelivery';
import { newsletterSuppressionScope } from '../../../shared/src/mailingPolicy';
import { pruneNewsletterHistory } from '../lib/newsletterRetention';

const options = { region: runtimeConfig.region, serviceAccount: runtimeIdentity.notify, maxInstances: 2, timeoutSeconds: 60, invoker: 'public' as const };

export const unsubscribeNewsletter = onRequest({ ...options, cors: callableOptions.cors, secrets: newsletterSecrets }, observedTask('unsubscribeNewsletter', 'functions/src/callables/newsletterLifecycle.ts', async (req, res) => {
  res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
  if (req.method !== 'POST') { res.set('Allow', 'POST').status(405).end(); return; }
  try {
    await enforceRateLimit({ key: `newsletterUnsubscribe:${req.ip || 'unknown'}`, max: 30, windowSeconds: 3600 });
    await unsubscribeWithToken(req.body?.token);
    res.status(200).json({ ok: true });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'invalid-argument' || code === 'not-found') res.status(400).json({ error: 'Use the unsubscribe link in your newsletter.' });
    else if (code === 'resource-exhausted') res.status(429).json({ error: 'Please try again later.' });
    else { await reportNewsletterFailure('unsubscribe', error); res.status(503).json({ error: 'Unable to save your preference. Please try again.' }); }
  }
}));

export const brevoNewsletterWebhook = onRequest({ ...options, cors: false }, observedTask('brevoNewsletterWebhook', 'functions/src/callables/newsletterLifecycle.ts', async (req, res) => {
  if (req.method !== 'POST') { res.status(405).end(); return; }
  try {
    const settings = (await deliverySettings().get()).data();
    if (!validWebhookAuthorization(req.get('authorization'), settings?.webhookTokenHash)) { res.status(401).end(); return; }
    if (!req.is('application/json') || req.rawBody.length > 16384 || Array.isArray(req.body)) { res.status(400).end(); return; }
    const email = sanitizeEmail(req.body?.email), event = req.body?.event;
    if (!email || typeof event !== 'string') { res.status(400).end(); return; }
    // Replayed events only reinforce a block. Analytics are deliberately ignored.
    if (newsletterSuppressionScope(event)) await suppressNewsletterAddress(email, event);
    res.status(204).end();
  } catch (error) { await reportNewsletterFailure('webhook', error); res.status(503).end(); }
}));

export const reconcileNewsletterContacts = onSchedule({
  schedule: 'every 15 minutes', timeZone: 'America/Chicago', region: runtimeConfig.region,
  serviceAccount: runtimeIdentity.notify, secrets: newsletterSecrets, timeoutSeconds: 540,
  maxInstances: 1, concurrency: 1, retryCount: 0,
}, observedTask('reconcileNewsletterContacts', 'functions/src/callables/newsletterLifecycle.ts', async () => {
  await pruneNewsletterHistory();
  if (!newsletterConfigured()) return;
  const ref = deliverySettings();
  let stage = 'load-settings', processed = 0;
  try {
    const settings = (await ref.get()).data();
    if (!Number.isSafeInteger(settings?.listId) || settings!.listId <= 0) return;
    stage = 'retry-pending-suppressions';
    const pending = await db.collection('mailingSuppressions').where('providerSyncPending', '==', true).limit(25).get();
    for (const marker of pending.docs) {
      const index = (await db.doc(`mailingAddressIndex/${marker.id}`).get()).data();
      const id = index?.contactIds?.[0];
      const contact = typeof id === 'string' && !id.includes('/') ? (await db.doc(`mailingList/${id}`).get()).data() : undefined;
      const email = sanitizeEmail(contact?.email);
      if (email) await blockBrevoNewsletterAddress(email);
      else if (index?.brevoContactId) await blockDeletedBrevoContact(index.brevoContactId, marker.id);
      else throw new Error('A pending suppression needs manual provider reconciliation');
    }
    stage = 'page-address-index';
    let query = db.collection('mailingAddressIndex').orderBy('__name__').limit(25);
    if (typeof settings?.cursor === 'string' && settings.cursor) query = query.startAfter(settings.cursor);
    const page = await query.get();
    for (const index of page.docs) {
      stage = 'load-local-contact';
      const id = index.data()?.contactIds?.[0];
      if (typeof id !== 'string' || id.includes('/')) continue;
      const contact = (await db.doc(`mailingList/${id}`).get()).data();
      const email = sanitizeEmail(contact?.email);
      if (!email) {
        // A local deletion retains only its digest index and provider ID, not
        // a raw address. Still propagate that deletion's suppression to Brevo.
        if (index.data().brevoContactId && (await db.doc(`mailingSuppressions/${index.id}`).get()).exists) {
          stage = 'suppress-deleted-provider-contact';
          await blockDeletedBrevoContact(index.data().brevoContactId, index.id);
        }
        continue;
      }
      stage = 'check-local-consent';
      if (await addressEligible(email)) { stage = 'sync-provider-contact'; await syncNewsletterContact(email, settings!.listId); }
      else { stage = 'suppress-provider-contact'; await blockBrevoNewsletterAddress(email); }
      processed++;
    }
    stage = 'save-progress';
    await ref.set({ cursor: page.size === 25 ? page.docs.at(-1)!.id : '', lastReconciledAt: new Date().toISOString() }, { merge: true });
  } catch (error) {
    await reportNewsletterFailure('reconciliation', error, { source: 'functions/src/callables/newsletterLifecycle.ts', stage, count: processed });
    throw new Error('Newsletter reconciliation failed; original cause recorded in operational diagnostics.', { cause: error });
  }
}));
