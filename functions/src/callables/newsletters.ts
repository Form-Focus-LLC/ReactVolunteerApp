import { observedOnCall } from '../lib/operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from '../lib/firebaseAdmin';
import { callableOptions } from '../lib/options';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { requireAdmin } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { sanitizeEmail } from '../shared';
import { scheduleTestingAvailable } from '../lib/emailSchedules';
import { parseMailingAudience, previewMailingAudience, resolveMailingAudience } from '../lib/mailingAudience';
import { authorizeNewsletterDispatch, createSubscriberCampaign, deliverySettings, newsletterDeliveryReady, prepareNewsletterDispatch, releaseNewsletterDispatch, reportNewsletterFailure, sendSubscriberCampaign } from '../lib/newsletterDelivery';
import { mailingRecordId } from '../lib/mailingContacts';
import { readNewsletterHistory } from '../lib/newsletterHistory';
import { validateFieldNotes } from '../../../shared/src/fieldNotes';
import {
  newsletterContent, newsletterSender, newsletterConfigured, newsletterSecrets,
  newsletterEmulated, checkNewsletterSender, createNewsletterTest, sendNewsletterTestCampaign, BrevoFailure,
} from '../lib/brevoCampaigns';

const options = { ...callableOptions, serviceAccount: runtimeIdentity.notify, timeoutSeconds: 120 };
const secretOptions = { ...options, secrets: newsletterSecrets };
const draftRef = () => db.collection('newsletterDrafts').doc('current');
const attemptRef = (id: string) => db.collection('newsletterTestAttempts').doc(id);

function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new HttpsError('invalid-argument', 'Invalid draft revision.');
  return value as number;
}

export const getNewsletterDraft = observedOnCall('getNewsletterDraft', 'functions/src/callables/newsletters.ts', secretOptions, async request => {
  const { uid, token } = requireAdmin(request);
  await enforceRateLimit({ key: `newsletterRead:${uid}`, max: 120, windowSeconds: 3600 });
  if (request.data?.view === 'history' || request.data?.view === 'history-detail') return readNewsletterHistory(request.data);
  if (request.data?.view !== undefined) throw new HttpsError('invalid-argument', 'Unknown newsletter view.');
  const data = (await draftRef().get()).data();
  const deliveryReady = await newsletterDeliveryReady();
  return {
    subject: data?.subject || '', body: data?.body || '', revision: data?.revision || 0,
    richDoc: data?.richDoc || null,
    previewText: data?.previewText || '',
    fieldNotes: data?.fieldNotes || null,
    lastTest: data?.lastTest || null, sender: newsletterSender,
    testRecipient: sanitizeEmail(token.email), configured: newsletterConfigured(),
    testSendingEnabled: deliveryReady,
    subscriberSendingEnabled: deliveryReady, lastSend: data?.lastSend || null, schedulingEnabled: scheduleTestingAvailable() && deliveryReady,
    audience: parseMailingAudience(data?.audience),
  };
});

export const saveNewsletterDraft = observedOnCall('saveNewsletterDraft', 'functions/src/callables/newsletters.ts', options, async request => {
  const { uid } = requireAdmin(request);
  const content = newsletterContent(request.data);
  const expected = revision(request.data?.revision);
  const audience = request.data?.audience === undefined ? undefined : parseMailingAudience(request.data.audience);
  await enforceRateLimit({ key: `newsletterSave:${uid}`, max: 60, windowSeconds: 3600 });
  if (audience) await previewMailingAudience(audience);
  const next = await db.runTransaction(async tx => {
    const ref = draftRef();
    const data = (await tx.get(ref)).data();
    if ((data?.revision || 0) !== expected) throw new HttpsError('aborted', 'Another administrator changed this draft. Reload before saving.');
    if (data?.richDoc && request.data?.richDoc === undefined) throw new HttpsError('failed-precondition', 'Refresh or restart the editor before changing a formatted draft.');
    if (data?.fieldNotes && request.data?.fieldNotes === undefined) throw new HttpsError('failed-precondition', 'Refresh or restart the editor before changing a Field Notes draft.');
    if (data?.previewText && request.data?.previewText === undefined) throw new HttpsError('failed-precondition', 'Refresh or restart the editor before changing a draft with preview text.');
    const selected = audience || parseMailingAudience(data?.audience);
    tx.set(ref, { ...content, audience: selected, revision: expected + 1, updatedBy: uid, updatedAt: new Date().toISOString() }, { merge: true });
    return { revision: expected + 1, audience: selected };
  });
  await recordAdminAction(request, { action: 'newsletter.save', summary: 'Saved newsletter draft', resourceType: 'newsletter', details: { revision: next.revision } });
  return { ...content, ...next };
});

export const sendNewsletterTest = observedOnCall('sendNewsletterTest', 'functions/src/callables/newsletters.ts', secretOptions, async request => {
  const { uid, token } = requireAdmin(request);
  const to = sanitizeEmail(token.email);
  if (!to) throw new HttpsError('failed-precondition', 'Your administrator account needs a verified email address.');
  const expected = revision(request.data?.revision);
  const id = request.data?.requestId;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || request.data?.confirmed !== true) {
    throw new HttpsError('invalid-argument', 'Confirm the test send and supply a request ID.');
  }
  if (!newsletterConfigured()) throw new HttpsError('failed-precondition', 'The Brevo API key is not configured for this backend.');
  if (!await newsletterDeliveryReady()) throw new HttpsError('failed-precondition', 'Newsletter delivery is paused, including test emails.');
  await enforceRateLimit({ key: `newsletterTest:${uid}`, max: 5, windowSeconds: 3600 });
  // One persisted attempt per click; lost HTTP responses must never resend.
  // Unknown/pending provider outcomes remain blocked for manual reconciliation.
  const claim = await db.runTransaction(async tx => {
    const ref = draftRef();
    const [draft, previous] = await Promise.all([tx.get(ref), tx.get(attemptRef(id))]);
    const old = previous.data();
    if (old) {
      if (old.uid !== uid || old.revision !== expected) throw new HttpsError('permission-denied', 'This test request belongs to a different operation.');
      return { previous: old, content: null };
    }
    if ((await tx.get(db.doc(`mailingSuppressions/${mailingRecordId(to)}`))).exists) throw new HttpsError('failed-precondition', 'This mailing address was deleted and suppressed. A test cannot override that removal.');
    const data = draft.data();
    if (!data || data.revision !== expected) throw new HttpsError('aborted', 'Save or reload the current draft before sending a test.');
    if (['pending', 'unknown'].includes(data.lastTest?.status)) {
      throw new HttpsError('failed-precondition', 'The previous test has an unconfirmed result. Check Brevo before another send.');
    }
    const content = newsletterContent(data);
    const attempt = { requestId: id, revision: expected, uid, to, subject: content.subject, status: 'pending', at: new Date().toISOString(), campaignId: null, message: '' };
    tx.create(attemptRef(id), { ...attempt, content, sender: newsletterSender });
    tx.set(ref, { lastTest: attempt }, { merge: true });
    return { previous: null, content };
  });
  if (claim.previous) return claim.previous;
  let campaignId: number | null = null;
  let status = 'unknown';
  let message = '';
  try {
    await checkNewsletterSender();
    campaignId = await createNewsletterTest(claim.content!, id);
    // Persist campaign identity BEFORE contacting the irreversible send endpoint.
    await attemptRef(id).update({ campaignId });
    if (!await newsletterDeliveryReady()) throw new BrevoFailure(true, 'Newsletter delivery was paused before the test send.');
    await sendNewsletterTestCampaign(campaignId, to);
    status = newsletterEmulated() ? 'simulated' : 'accepted';
    message = newsletterEmulated() ? 'Emulated only: no email was sent.' : 'Brevo accepted the test. Check your inbox and spam folder; delivery is not yet confirmed.';
  } catch (error) {
    status = error instanceof BrevoFailure && error.definite ? 'failed' : 'unknown';
    message = error instanceof BrevoFailure ? error.message : 'The result is unconfirmed. Check Brevo before trying again.';
    await reportNewsletterFailure('test-send', error);
  }
  const result = { requestId: id, revision: expected, to, status, campaignId, message, at: new Date().toISOString() };
  await db.runTransaction(async tx => {
    const ref = draftRef();
    const data = (await tx.get(ref)).data();
    tx.update(attemptRef(id), result);
    if (data?.lastTest?.requestId === id) tx.set(ref, { lastTest: result }, { merge: true });
  });
  await recordAdminAction(request, { action: 'newsletter.test', summary: 'Recorded newsletter test outcome', resourceType: 'newsletter', resourceId: id, details: { status, campaignId, revision: expected } });
  return result;
});

export const sendNewsletter = observedOnCall('sendNewsletter', 'functions/src/callables/newsletters.ts', { ...secretOptions, timeoutSeconds: 540 }, async request => {
  const { uid } = requireAdmin(request);
  const expected = revision(request.data?.revision), id = request.data?.requestId;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || request.data?.confirmed !== true) throw new HttpsError('invalid-argument', 'Confirm the newsletter send.');
  if (!await newsletterDeliveryReady()) throw new HttpsError('failed-precondition', 'Newsletter delivery setup is not complete.');
  await enforceRateLimit({ key: `newsletterSend:${uid}`, max: 3, windowSeconds: 3600 });
  const attempt = db.doc(`newsletterSendAttempts/${id}`);
  const claim = await db.runTransaction(async tx => {
    const [old, draft] = await Promise.all([tx.get(attempt), tx.get(draftRef())]);
    if (old.exists) {
      if (old.data()?.uid !== uid || old.data()?.revision !== expected) throw new HttpsError('permission-denied', 'Request belongs to another operation.');
      return { previous: old.data()!, draft: null };
    }
    const data = draft.data();
    if (!data || data.revision !== expected) throw new HttpsError('aborted', 'Save or reload this draft first.');
    if (data.lastSend && (data.lastSend.revision === expected || ['pending', 'unknown'].includes(data.lastSend.status))) throw new HttpsError('failed-precondition', 'This draft was already submitted or its result is unconfirmed. Review Brevo before another send.');
    const audience = parseMailingAudience(data.audience);
    if (audience.topic !== 'newsletters') throw new HttpsError('invalid-argument', 'Choose Newsletter as the message type.');
    const content = newsletterContent(data);
    const pending = { requestId: id, uid, revision: expected, status: 'pending', campaignId: null, count: 0, at: new Date().toISOString(), message: 'Preparing newsletter delivery.' };
    if (content.fieldNotes) {
      try {
        validateFieldNotes(content.fieldNotes, true);
        if (/\[[^\]]*\]/.test(content.subject + content.previewText)) throw new Error('Replace bracketed subject and preview text prompts before sending.');
      } catch (error) { throw Object.assign(new HttpsError('failed-precondition', (error as Error).message), { cause: error }); }
    }
    tx.create(attempt, { ...pending, content, sender: newsletterSender }); tx.set(draftRef(), { lastSend: pending }, { merge: true });
    return { previous: null, draft: { content, audience } };
  });
  if (claim.previous) return claim.previous;
  let campaignId: number | null = null, count = 0, status = 'unknown', message = '';
  let dispatchStarted = false;
  try {
    const audience = await resolveMailingAudience(claim.draft!.audience);
    if (!audience.emails.length || audience.emails.length > 200) throw new BrevoFailure(true, 'Choose between 1 and 200 eligible recipients for this rollout.');
    await checkNewsletterSender();
    const settings = (await deliverySettings().get()).data()!;
    const campaign = await createSubscriberCampaign(claim.draft!.content, id, audience.emails, settings.folderId);
    campaignId = campaign.campaignId; count = campaign.count;
    await attempt.update({ campaignId, count, listId: campaign.listId });
    const dispatch = await prepareNewsletterDispatch(id, campaign.listId, audience.emails);
    count = dispatch.count;
    await attempt.update({ count });
    await authorizeNewsletterDispatch(id, dispatch.generation);
    dispatchStarted = true;
    await sendSubscriberCampaign(campaignId);
    status = newsletterEmulated() ? 'simulated' : 'accepted';
    message = newsletterEmulated() ? 'Emulated only; no email was sent.' : `Brevo accepted the newsletter for up to ${count} subscribers. Delivery is not yet confirmed.`;
  } catch (error) {
    status = !dispatchStarted || (error instanceof BrevoFailure && error.definite) ? 'failed' : 'unknown';
    message = error instanceof BrevoFailure ? error.message : 'Newsletter outcome needs review in Brevo before another send.';
    await reportNewsletterFailure('subscriber-send', error);
  }
  const result = { requestId: id, revision: expected, campaignId, count, status, message, at: new Date().toISOString() };
  await db.runTransaction(async tx => {
    const draft = (await tx.get(draftRef())).data();
    tx.update(attempt, result);
    if (draft?.lastSend?.requestId === id) tx.set(draftRef(), { lastSend: result }, { merge: true });
  });
  try { await releaseNewsletterDispatch(id); }
  catch (error) { await reportNewsletterFailure('release-dispatch-lease', error); }
  await recordAdminAction(request, { action: 'newsletter.send', summary: 'Recorded newsletter send outcome', resourceType: 'newsletter', resourceId: id, details: { status, count, campaignId } });
  return result;
});
