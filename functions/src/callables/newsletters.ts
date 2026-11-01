import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { db } from '../lib/firebaseAdmin';
import { callableOptions } from '../lib/options';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { requireAdmin } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { sanitizeEmail } from '../shared';
import { scheduleTestingAvailable } from '../lib/emailSchedules';
import { parseMailingAudience, previewMailingAudience } from '../lib/mailingAudience';
import { mailingRecordId } from '../lib/mailingContacts';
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

export const getNewsletterDraft = onCall(secretOptions, async request => {
  const { uid, token } = requireAdmin(request);
  await enforceRateLimit({ key: `newsletterRead:${uid}`, max: 120, windowSeconds: 3600 });
  const data = (await draftRef().get()).data();
  return {
    subject: data?.subject || '', body: data?.body || '', revision: data?.revision || 0,
    richDoc: data?.richDoc || null,
    lastTest: data?.lastTest || null, sender: newsletterSender,
    testRecipient: sanitizeEmail(token.email), configured: newsletterConfigured(),
    subscriberSendingEnabled: false, schedulingEnabled: scheduleTestingAvailable(),
    audience: parseMailingAudience(data?.audience),
  };
});

export const saveNewsletterDraft = onCall(options, async request => {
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
    const selected = audience || parseMailingAudience(data?.audience);
    tx.set(ref, { ...content, audience: selected, revision: expected + 1, updatedBy: uid, updatedAt: new Date().toISOString() }, { merge: true });
    return { revision: expected + 1, audience: selected };
  });
  await recordAdminAction(request, { action: 'newsletter.save', summary: 'Saved newsletter draft', resourceType: 'newsletter', details: { revision: next.revision } });
  return { ...content, ...next };
});

export const sendNewsletterTest = onCall(secretOptions, async request => {
  const { uid, token } = requireAdmin(request);
  const to = sanitizeEmail(token.email);
  if (!to) throw new HttpsError('failed-precondition', 'Your administrator account needs a verified email address.');
  const expected = revision(request.data?.revision);
  const id = request.data?.requestId;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || request.data?.confirmed !== true) {
    throw new HttpsError('invalid-argument', 'Confirm the test send and supply a request ID.');
  }
  if (!newsletterConfigured()) throw new HttpsError('failed-precondition', 'The Brevo API key is not configured for this backend.');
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
    tx.create(attemptRef(id), attempt);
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
    await sendNewsletterTestCampaign(campaignId, to);
    status = newsletterEmulated() ? 'simulated' : 'accepted';
    message = newsletterEmulated() ? 'Emulated only: no email was sent.' : 'Brevo accepted the test. Check your inbox and spam folder; delivery is not yet confirmed.';
  } catch (error) {
    status = error instanceof BrevoFailure && error.definite ? 'failed' : 'unknown';
    message = error instanceof BrevoFailure ? error.message : 'The result is unconfirmed. Check Brevo before trying again.';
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
