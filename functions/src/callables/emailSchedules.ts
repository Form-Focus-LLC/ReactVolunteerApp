import { observedOnCall } from '../lib/operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { db } from '../lib/firebaseAdmin';
import { callableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { centralEmailTime, sanitizeEmail } from '../shared';
import { newsletterContent } from '../lib/brevoCampaigns';
import { emailSchedules, scheduleTestingAvailable } from '../lib/emailSchedules';

export const manageEmailSchedule = observedOnCall('manageEmailSchedule', 'functions/src/callables/emailSchedules.ts', { ...callableOptions, serviceAccount: runtimeIdentity.notify }, async request => {
  const { uid, token } = requireAdmin(request);
  if (!scheduleTestingAvailable()) throw new HttpsError('failed-precondition', 'Email scheduling is currently a dev-only test feature.');
  await enforceRateLimit({ key: `emailSchedules:${uid}`, max: 60, windowSeconds: 3600 });
  const action = request.data?.action;
  if (action === 'list') {
    const docs = await emailSchedules().orderBy('createdAt', 'desc').limit(100).get();
    return { schedules: docs.docs.map(doc => ({ id: doc.id, ...doc.data() })), testOnly: true };
  }
  const id = request.data?.id;
  if (typeof id !== 'string' || !/^(?:[a-f0-9-]{36}|reminder-[a-f0-9]{64})$/.test(id)) throw new HttpsError('invalid-argument', 'Invalid schedule ID.');
  const ref = emailSchedules().doc(id);
  if (action === 'cancel') {
    await db.runTransaction(async tx => {
      const data = (await tx.get(ref)).data();
      if (!data || data.status === 'cancelled') return;
      if (data.status !== 'scheduled') throw new HttpsError('failed-precondition', 'This email has already started dispatching or finished; it cannot be recalled.');
      const rsvp = data.kind === 'event-reminder' ? await tx.get(db.collection('rsvps').doc(data.rsvpId)) : null;
      tx.update(ref, { status: 'cancelled', dueAt: FieldValue.delete(), revision: data.revision + 1, message: 'Cancelled by an administrator.', updatedAt: new Date().toISOString() });
      if (rsvp?.exists) tx.update(rsvp.ref, { emailReminder: false });
    });
  } else if (action === 'create' || action === 'update') {
    if (request.data?.confirmed !== true) throw new HttpsError('invalid-argument', 'Confirm the scheduled test email.');
    let dueAt: string;
    try { dueAt = centralEmailTime(request.data?.centralTime); }
    catch (error) { throw Object.assign(new HttpsError('invalid-argument', (error as Error).message), { cause: error }); }
    const wait = Date.parse(dueAt) - Date.now();
    if (wait < 60000 || wait > 366 * 86400000) throw new HttpsError('invalid-argument', 'Choose a time from one minute to one year in the future.');
    const to = sanitizeEmail(token.email);
    if (!to) throw new HttpsError('failed-precondition', 'A verified administrator email is required.');
    await db.runTransaction(async tx => {
      const old = (await tx.get(ref)).data();
      if (action === 'create' && old) {
        if (old.ownerUid !== uid) throw new HttpsError('permission-denied', 'This schedule belongs to another operation.');
        return; // A lost create response must not create a second email.
      }
      let content;
      if (action === 'create') {
        const draft = (await tx.get(db.collection('newsletterDrafts').doc('current'))).data();
        if (!draft || draft.revision !== request.data?.draftRevision) throw new HttpsError('aborted', 'Save or reload the newsletter draft before scheduling.');
        content = newsletterContent(draft);
      } else {
        if (!old || old.kind !== 'newsletter-test' || old.status !== 'scheduled' || old.ownerUid !== uid) {
          throw new HttpsError('failed-precondition', 'Only your pending newsletter tests can be edited.');
        }
        if (old.revision !== request.data?.revision) throw new HttpsError('aborted', 'This schedule changed. Refresh the list before editing.');
        if (old.richDoc && request.data?.richDoc === undefined) throw new HttpsError('failed-precondition', 'Refresh or restart the editor before changing a formatted schedule.');
        if (old.fieldNotes && request.data?.fieldNotes === undefined) throw new HttpsError('failed-precondition', 'Refresh or restart the editor before changing a Field Notes schedule.');
        content = newsletterContent(request.data);
      }
      tx.set(ref, { ...content, kind: 'newsletter-test', ownerUid: uid, to, dueAt, scheduledFor: dueAt,
        status: 'scheduled', revision: (old?.revision || 0) + 1, createdAt: old?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(), message: 'Scheduled test only; no subscribers will receive it.' });
    });
  } else throw new HttpsError('invalid-argument', 'Unknown scheduling action.');
  await recordAdminAction(request, { action: `email-schedule.${action}`, summary: 'Updated an email schedule', resourceType: 'email-schedule', resourceId: id });
  return { id };
});
