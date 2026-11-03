import { createHash } from 'node:crypto';
import { reportOperationalError } from './operationalError';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, db } from './firebaseAdmin';
import { projectId, siteUrl } from './environment';
import { mailingRecordId } from './mailingContacts';
import { mailingSuppressed } from '../../../shared/src/mailingPolicy';
import { dayBeforeEventReminder } from '../shared';
import { BrevoFailure, checkNewsletterSender, createNewsletterTest, newsletterEmulated, sendEventReminderTest, sendNewsletterTestCampaign } from './brevoCampaigns';
import { newsletterDeliveryReady } from './newsletterDelivery';

export const emailSchedules = () => db.collection('emailSchedules');
export const scheduleTestingAvailable = () => newsletterEmulated() || projectId === 'tillerystreettrail-dev';
export const reminderScheduleId = (eventId: string, uid: string) => `reminder-${createHash('sha256').update(JSON.stringify([eventId, uid])).digest('hex')}`;
const terminal = (status: string, message: string) => ({ status, message, dueAt: FieldValue.delete(), updatedAt: new Date().toISOString() });

/** Re-read canonical event data so delayed/out-of-order triggers cannot restore old dates. */
export async function refreshEventSchedule(ref: FirebaseFirestore.DocumentReference): Promise<void> {
  await db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data();
    if (data?.kind !== 'event-reminder' || data.status !== 'scheduled') return;
    const event = (await tx.get(db.collection('events').doc(data.eventId))).data();
    const rsvp = (await tx.get(db.collection('rsvps').doc(data.rsvpId))).data();
    if (!event || event.cancelled === true || event.status === 'cancelled' || !rsvp || rsvp.emailReminder !== true) {
      tx.update(ref, terminal('cancelled', 'The event or reminder-enabled RSVP is no longer active.')); return;
    }
    let dueAt: string;
    try { dueAt = dayBeforeEventReminder(event.date); }
    catch { tx.update(ref, terminal('cancelled', 'Event has no valid reminder date.')); return; }
    if (dueAt !== data.scheduledFor) {
      // An event moved to a date whose reminder time has already passed is not
      // allowed to send a surprise catch-up reminder.
      tx.update(ref, dueAt <= new Date().toISOString()
        ? terminal('missed', 'The new event reminder time has already passed.')
        : { dueAt, scheduledFor: dueAt, revision: data.revision + 1, updatedAt: new Date().toISOString() });
    }
  });
}

export async function processEmailSchedule(ref: FirebaseFirestore.DocumentReference, now = new Date()): Promise<void> {
  if (!scheduleTestingAvailable()) return;
  await refreshEventSchedule(ref);
  const claimed = await db.runTransaction<FirebaseFirestore.DocumentData | null>(async tx => {
    const data = (await tx.get(ref)).data();
    if (!data || data.status !== 'scheduled' || data.dueAt > now.toISOString()) return null;
    if (mailingSuppressed((await tx.get(db.doc(`mailingSuppressions/${mailingRecordId(data.to)}`))).data(), data.kind === 'event-reminder' ? 'reminders' : 'newsletters')) {
      tx.update(ref, terminal('cancelled', 'This mailing address was removed and suppressed.')); return null;
    }
    if (now.getTime() - Date.parse(data.dueAt) > 30 * 60000) {
      tx.update(ref, terminal('missed', 'Dispatch was more than 30 minutes late; no catch-up email was sent.')); return null;
    }
    const owner = (await tx.get(db.collection('users').doc(data.ownerUid))).data();
    // The profile role is display metadata, not the authority used by requireAdmin.
    // Keep profile safety checks, then re-read current Auth claims before claiming
    // a send. Never substitute a new recipient or revive terminal jobs.
    if (!owner || owner.email?.toLowerCase() !== data.to || owner.moderated === true || owner.accountStatus === 'deleting') {
      tx.update(ref, terminal('cancelled', 'The original dev administrator profile or address changed.')); return null;
    }
    let account;
    try { account = await adminAuth.getUser(data.ownerUid); }
    catch (error) {
      if ((error as { code?: string }).code !== 'auth/user-not-found') throw error;
      tx.update(ref, terminal('cancelled', 'The original administrator account no longer exists.')); return null;
    }
    // Infrastructure/permission errors above leave the job unclaimed for a later
    // scheduler tick; they must not masquerade as a revoked account or a send.
    if (account.disabled || !account.emailVerified || account.customClaims?.admin !== true
      || account.email?.toLowerCase() !== data.to) {
      tx.update(ref, terminal('cancelled', 'The administrator authorization or verified email changed.')); return null;
    }
    let event: FirebaseFirestore.DocumentData | undefined;
    if (data.kind === 'event-reminder') {
      event = (await tx.get(db.collection('events').doc(data.eventId))).data();
      const rsvp = (await tx.get(db.collection('rsvps').doc(data.rsvpId))).data();
      if (!event || event.cancelled === true || event.status === 'cancelled' || !rsvp
        || rsvp.emailReminder !== true || rsvp.userId !== data.ownerUid || rsvp.eventId !== data.eventId
        || dayBeforeEventReminder(event.date) !== data.scheduledFor) {
        tx.update(ref, terminal('cancelled', 'The event or reminder preference changed before dispatch.')); return null;
      }
    }
    // No timeout reclamation: a crash after provider acceptance must not resend.
    tx.update(ref, terminal('dispatching', 'Dispatch started. If this remains unconfirmed, reconcile it in Brevo before retrying.'));
    return { ...data, event };
  });
  if (!claimed) return;
  let campaignId: number | null = null;
  let providerMessageId: string | null = null;
  let status = 'unknown';
  let message = '';
  try {
    await checkNewsletterSender();
    if (claimed.kind === 'newsletter-test') {
      if (!await newsletterDeliveryReady()) throw new BrevoFailure(true, 'Newsletter delivery is paused, including scheduled tests.');
      campaignId = await createNewsletterTest({ subject: claimed.subject, body: claimed.body, richDoc: claimed.richDoc || null, fieldNotes: claimed.fieldNotes || null, previewText: claimed.previewText || '' }, ref.id);
      await ref.update({ campaignId });
      if (!await newsletterDeliveryReady()) throw new BrevoFailure(true, 'Newsletter delivery was paused before the scheduled test send.');
      await sendNewsletterTestCampaign(campaignId, claimed.to);
    } else if (claimed.kind === 'event-reminder') {
      const event = claimed.event!;
      const text = `DEV TEST: This reminder is only for your administrator RSVP.\n\n${event.title}\n${event.date} · ${event.time || ''} Central\n${event.location || ''}\n\n${siteUrl}/events/${encodeURIComponent(claimed.eventId)}\n\nYou requested an event reminder with your RSVP. Cancel your RSVP or switch off its reminder to stop pending reminders.`;
      providerMessageId = await sendEventReminderTest(claimed.to, `Reminder: ${event.title}`, text, ref.id);
    } else throw new BrevoFailure(true, 'Unsupported scheduled email type.');
    status = newsletterEmulated() ? 'simulated' : 'accepted';
    message = newsletterEmulated() ? 'Emulated only; no email was sent.' : 'Brevo accepted the email; inbox delivery still needs confirmation.';
  } catch (error) {
    await reportOperationalError(error, 'emailSchedule.dispatch', { source: 'functions/src/lib/emailSchedules.ts', operation: 'Dispatch a due scheduled email', stage: 'provider-send' });
    status = error instanceof BrevoFailure && error.definite ? 'failed' : 'unknown';
    message = error instanceof BrevoFailure ? error.message : 'Unconfirmed result. Check Brevo before retrying.';
  }
  await ref.update({ ...terminal(status, message), campaignId, providerMessageId });
}
