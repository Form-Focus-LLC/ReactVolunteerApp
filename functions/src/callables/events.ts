import { observedOnCall } from '../lib/operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAdmin, requireAuth, requireVerifiedEmail } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import { sanitizeRsvpForm, detectMalicious, dayBeforeEventReminder, sanitizeEmail } from '../shared';
import { emailSchedules, reminderScheduleId, scheduleTestingAvailable } from '../lib/emailSchedules';

export const submitRsvp = observedOnCall('submitRsvp', 'functions/src/callables/events.ts', callableOptions, async (request) => {
  const { uid, token } = requireVerifiedEmail(request);
  await enforceRateLimit({ key: `rsvp:${uid}`, max: 20, windowSeconds: 3600 });

  const eventId = request.data?.eventId;
  if (typeof eventId !== 'string' || !eventId) throw new HttpsError('invalid-argument', 'Missing event.');

  const eventSnap = await db.collection('events').doc(eventId).get();
  if (!eventSnap.exists) throw new HttpsError('not-found', 'Event not found.');
  if (eventSnap.data()?.registration?.guestEnabled) throw new HttpsError('failed-precondition', 'Use this event’s guest registration form or GivePulse link.');

  const clean = sanitizeRsvpForm(request.data ?? {});
  if (!clean.name) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!clean.email) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  const m = detectMalicious(clean.comments);
  if (m.blocked) throw new HttpsError('invalid-argument', `Invalid content: ${m.reason}`);

  const emailReminder = request.data?.emailReminder === true;
  let dueAt = '';
  if (emailReminder) {
    requireAdmin(request);
    if (!scheduleTestingAvailable()) throw new HttpsError('failed-precondition', 'Reminders are currently dev administrator tests only.');
    try { dueAt = dayBeforeEventReminder(eventSnap.data()?.date); }
    catch { throw new HttpsError('failed-precondition', 'This event needs a valid date before a reminder can be requested.'); }
    if (dueAt <= new Date().toISOString()) throw new HttpsError('failed-precondition', 'The day-before 9 AM Central reminder time has already passed. Uncheck the reminder to RSVP.');
  }
  const ref = db.collection('rsvps').doc();
  await db.runTransaction(async tx => {
    const currentEvent = await tx.get(eventSnap.ref);
    if (!currentEvent.exists || currentEvent.data()?.deleting) throw new HttpsError('not-found', 'Event no longer available.');
    if (currentEvent.data()?.registration?.cancelled) throw new HttpsError('failed-precondition', 'This event has been cancelled.');
    if (currentEvent.data()?.registration?.guestEnabled) throw new HttpsError('failed-precondition', 'Use this event’s guest registration form or GivePulse link.');
    const dup = await tx.get(db.collection('rsvps').where('userId', '==', uid).where('eventId', '==', eventId).limit(1));
    if (!dup.empty) throw new HttpsError('already-exists', 'You have already RSVPed to this event.');
    const schedule = emailSchedules().doc(reminderScheduleId(eventId, uid));
    const old = emailReminder ? (await tx.get(schedule)).data() : null;
    if (old && !['cancelled', 'missed', 'failed'].includes(old.status)) throw new HttpsError('failed-precondition', 'A reminder already exists for this event. Uncheck the reminder to RSVP.');
    tx.set(ref, { eventId, ...clean, userId: uid, emailReminder, createdAt: FieldValue.serverTimestamp() });
    if (emailReminder) tx.set(schedule, { kind: 'event-reminder', ownerUid: uid, to: sanitizeEmail(token.email),
      eventId, rsvpId: ref.id, dueAt, scheduledFor: dueAt, status: 'scheduled', revision: (old?.revision || 0) + 1,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      message: 'Opted in with RSVP: dev admin test only, day before at 9 AM Central.' });
  });
  return { id: ref.id };
});

export const cancelRsvp = observedOnCall('cancelRsvp', 'functions/src/callables/events.ts', callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  const rsvpId = request.data?.rsvpId;
  if (typeof rsvpId !== 'string' || !rsvpId) throw new HttpsError('invalid-argument', 'Missing RSVP id.');

  const ref = db.collection('rsvps').doc(rsvpId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    if (snap.data()?.userId !== uid) throw new HttpsError('permission-denied', 'Not your RSVP.');
    const schedule = emailSchedules().doc(reminderScheduleId(snap.data()!.eventId, uid));
    const pending = (await tx.get(schedule)).data();
    tx.delete(ref);
    if (pending?.status === 'scheduled') tx.update(schedule, { status: 'cancelled', dueAt: FieldValue.delete(),
      updatedAt: new Date().toISOString(), message: 'RSVP cancelled.' });
  });
  return { ok: true };
});
