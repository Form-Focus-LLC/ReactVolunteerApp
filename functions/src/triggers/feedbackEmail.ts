import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { runtimeConfig } from '../generatedConfig';
import { brevo, newsletterConfigured, newsletterEmulated, newsletterReplyTo, newsletterSecrets, newsletterSender } from '../lib/brevoCampaigns';
import { db } from '../lib/firebaseAdmin';
import { projectId } from '../lib/environment';
import { observedTask, reportOperationalError } from '../lib/operationalError';
import { runtimeIdentity } from '../lib/runtimeIdentity';

// Email delivery is separate from feedback acceptance. The admin inbox keeps
// the original submission even if the provider cannot accept a notification.
export const notifyFeedbackByEmail = onDocumentCreated({
  document: 'profileMessages/{messageId}',
  region: runtimeConfig.region,
  serviceAccount: runtimeIdentity.notify,
  secrets: newsletterSecrets,
  retry: false,
  timeoutSeconds: 60,
  maxInstances: 3,
}, observedTask('notifyFeedbackByEmail', 'functions/src/triggers/feedbackEmail.ts', async event => {
  const initial = event.data?.data();
  if (!initial || initial.source !== 'public-feedback') return;

  const ref = db.collection('profileMessages').doc(event.params.messageId);
  const claimed = await db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (snapshot.data()?.emailNotificationStatus !== 'pending') return false;
    tx.update(ref, {
      emailNotificationStatus: 'processing',
      emailNotificationAttemptedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!claimed) return;

  if (!newsletterConfigured()) {
    await ref.update({ emailNotificationStatus: 'unavailable' });
    return;
  }
  if (newsletterEmulated()) {
    await ref.update({ emailNotificationStatus: 'emulated' });
    return;
  }

  const replyEmail = typeof initial.userEmail === 'string' ? initial.userEmail : '';
  const topic = typeof initial.topicLabel === 'string' ? initial.topicLabel : 'General feedback';
  const message = typeof initial.message === 'string' ? initial.message : '';
  const idempotencyKey = createHash('sha256').update(`${projectId}:feedback:${ref.id}`).digest('hex');
  try {
    const result = await brevo<{ messageId?: string }>('smtp/email', {
      sender: newsletterSender,
      to: [{ email: newsletterReplyTo }],
      ...(replyEmail ? { replyTo: { email: replyEmail } } : {}),
      subject: `Friends of Tillery Fields feedback: ${topic}`,
      textContent: `Feedback ID: ${ref.id}\nTopic: ${topic}\nReply address: ${replyEmail || 'None (anonymous)'}\n\n${message}`,
      headers: { IdempotencyKey: idempotencyKey },
      tags: ['website-feedback'],
    });
    if (!result.messageId) throw new Error('Brevo did not confirm feedback notification delivery.');
    await ref.update({
      emailNotificationStatus: 'accepted',
      emailNotificationMessageId: result.messageId,
      emailNotificationSentAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    // Do not auto-retry an uncertain provider outcome; the admin inbox still
    // shows the feedback, and a retry could send duplicate messages.
    try { await ref.update({ emailNotificationStatus: 'needs-review' }); }
    catch (updateError) { await reportOperationalError(updateError, 'feedback.email-status'); }
    await reportOperationalError(error, 'feedback.email-send', { stage: 'brevo-transactional-send' });
  }
}));
