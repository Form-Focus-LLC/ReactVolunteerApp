import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { FieldPath } from 'firebase-admin/firestore';
import { observedOnCall } from '../lib/operationalError';
import { callableOptions } from '../lib/options';
import { db } from '../lib/firebaseAdmin';
import { clientIp, requireAdmin } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { buildCsv, GUEST_CONSENT_VERSION, PLATFORM_LIABILITY_LABEL, APF_WAIVER_LABEL, ADULT_MINOR_RELEASE_LABEL, APF_WAIVER_PATH, APF_WAIVER_SHA256, GUEST_LIABILITY_PARAGRAPHS,
  GIVEPULSE_TERMS_URL, GIVEPULSE_POLICIES_URL, GIVEPULSE_LIABILITY_URL,
  guestRegistrationWindow, validateGuestParty, type GuestParticipant } from '../shared';

const registrations = () => db.collection('guestEventRegistrations');
const state = (id: string) => db.collection('guestEventRegistrationState').doc(id);
const erased = (id: string) => db.collection('guestEventRegistrationErased').doc(id);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new HttpsError('invalid-argument', 'Invalid reference.');
  return value;
}
function receiptId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{32}$/.test(value)) throw new HttpsError('invalid-argument', 'Invalid registration receipt.');
  return value;
}
function tokenHash(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw new HttpsError('invalid-argument', 'Invalid deletion code.');
  return hash(value);
}
function matches(hashA: string, hashB: unknown): boolean {
  return typeof hashB === 'string' && /^[a-f0-9]{64}$/.test(hashB)
    && timingSafeEqual(Buffer.from(hashA, 'hex'), Buffer.from(hashB, 'hex'));
}
async function publicBudget(request: Parameters<typeof clientIp>[0], operation: string) {
  await enforceRateLimit({ key: `${operation}:${hash(clientIp(request))}`, max: 15, windowSeconds: 3600 });
  await enforceRateLimit({ key: `${operation}:global`, max: 300, windowSeconds: 3600 });
}

export const submitGuestEventRegistration = observedOnCall('submitGuestEventRegistration', 'functions/src/callables/guestEvents.ts', callableOptions, async request => {
  await publicBudget(request, 'guestEventSignup');
  const eventId = id(request.data?.eventId);
  const requestId = receiptId(request.data?.requestId);
  const deletionTokenHash = tokenHash(request.data?.deletionToken);
  if (request.data?.consentVersion !== GUEST_CONSENT_VERSION) {
    throw new HttpsError('invalid-argument', 'Review and agree to the current liability releases.');
  }
  let participant: GuestParticipant, minors: GuestParticipant[];
  try { ({ participant, minors } = validateGuestParty(request.data)); }
  catch (error) { throw new HttpsError('invalid-argument', (error as Error).message); }
  const { firstName, lastName, email } = participant;
  const participantCount = 1 + minors.length;
  const ref = registrations().doc(requestId);
  return db.runTransaction(async tx => {
    const [prior, tombstone, event, capacity] = await Promise.all([
      tx.get(ref), tx.get(erased(requestId)), tx.get(db.collection('events').doc(eventId)), tx.get(state(eventId)),
    ]);
    if (tombstone.exists) throw new HttpsError('failed-precondition', 'This registration was deleted. Start a new registration if needed.');
    if (prior.exists) {
      const data = prior.data()!;
      const savedMinors = data.minors || [];
      const sameMinors = Array.isArray(savedMinors) && savedMinors.length === minors.length && minors.every((minor, index) =>
        ['firstName', 'lastName', 'email', 'platformLiability', 'apfWaiver', 'adultMinorRelease'].every(key => savedMinors[index]?.[key] === minor[key as keyof GuestParticipant]));
      if (data.eventId !== eventId || data.firstName !== firstName || data.lastName !== lastName || data.email !== email || data.consent?.version !== GUEST_CONSENT_VERSION || data.consent?.adultMinorRelease !== true || !sameMinors || !matches(deletionTokenHash, data.deletionTokenHash)) {
        throw new HttpsError('failed-precondition', 'This receipt was already used.');
      }
      if (data.status !== 'registered') throw new HttpsError('failed-precondition', 'Deletion has already been requested for this registration.');
      return { id: ref.id, submittedAt: data.submittedAt, participantCount: data.participantCount || 1 };
    }
    if (!event.exists || capacity.data()?.closed) throw new HttpsError('not-found', 'This event is no longer available.');
    const data = event.data()!;
    const unavailable = guestRegistrationWindow(data);
    if (unavailable) throw new HttpsError('failed-precondition', unavailable);
    const count = Number(capacity.data()?.count || 0);
    if (count + participantCount > data.registration.participantsNeeded) throw new HttpsError('resource-exhausted', 'There are not enough local guest places for everyone in this registration.');
    const submittedAt = new Date().toISOString();
    tx.create(ref, { eventId, eventTitle: data.title, eventDate: data.date, firstName, lastName, email, minors, participantCount,
      submittedAt, status: 'registered', deletionTokenHash,
      consent: { accepted: true, acceptedAt: submittedAt, version: GUEST_CONSENT_VERSION,
        platformLiability: true, apfWaiver: true, adultMinorRelease: true, label: `${PLATFORM_LIABILITY_LABEL}; ${APF_WAIVER_LABEL}; ${ADULT_MINOR_RELEASE_LABEL}`,
        apfWaiverPath: APF_WAIVER_PATH, apfWaiverSha256: APF_WAIVER_SHA256,
        liabilityTextHash: hash(GUEST_LIABILITY_PARAGRAPHS.join('\n\n')),
        termsUrl: GIVEPULSE_TERMS_URL, policiesUrl: GIVEPULSE_POLICIES_URL, liabilityUrl: GIVEPULSE_LIABILITY_URL } });
    tx.set(state(eventId), { count: count + participantCount }, { merge: true });
    return { id: ref.id, submittedAt, participantCount };
  });
});

export const requestGuestEventDeletion = observedOnCall('requestGuestEventDeletion', 'functions/src/callables/guestEvents.ts', callableOptions, async request => {
  await publicBudget(request, 'guestEventDeletion');
  const ref = registrations().doc(receiptId(request.data?.id));
  const suppliedHash = tokenHash(request.data?.deletionToken);
  if (request.data?.confirmed !== true) throw new HttpsError('invalid-argument', 'Confirm the deletion request.');
  await db.runTransaction(async tx => {
    const current = await tx.get(ref);
    // Same response for absent, already erased, and invalid receipts: no lookup by name.
    if (!current.exists || !matches(suppliedHash, current.data()?.deletionTokenHash)) return;
    if (current.data()?.status !== 'deletion-requested') tx.update(ref, {
      status: 'deletion-requested', deletionRequestedAt: new Date().toISOString(),
    });
  });
  return { ok: true, message: 'If the receipt and deletion code match a registration, your deletion request is now with the organizers.' };
});

/** Removes the personal record, keeps only a random replay-blocking ID. */
export async function eraseGuestRegistration(registrationId: string, expectedEventId: string) {
  const ref = registrations().doc(registrationId);
  await db.runTransaction(async tx => {
    const current = await tx.get(ref);
    if (!current.exists) return;
    if (current.data()?.eventId !== expectedEventId) throw new HttpsError('permission-denied', 'Registration does not belong to this event.');
    const counter = await tx.get(state(expectedEventId));
    tx.delete(ref);
    tx.set(erased(registrationId), { erased: true });
    tx.set(state(expectedEventId), { count: Math.max(0, Number(counter.data()?.count || 0) - Number(current.data()?.participantCount || 1)) }, { merge: true });
  });
}

export async function eraseEventGuestRegistrations(eventId: string) {
  let count = 0;
  while (true) {
    const page = await registrations().where('eventId', '==', eventId).limit(100).get();
    if (page.empty) {
      await state(eventId).set({ count: 0 }, { merge: true });
      return count;
    }
    const batch = db.batch();
    for (const doc of page.docs) { batch.delete(doc.ref); batch.set(erased(doc.id), { erased: true }); count++; }
    await batch.commit();
  }
}

export const manageGuestEventRegistrations = observedOnCall('manageGuestEventRegistrations', 'functions/src/callables/guestEvents.ts', callableOptions, async request => {
  requireAdmin(request);
  const eventId = id(request.data?.eventId);
  const action = request.data?.action;
  if (action === 'delete') {
    if (request.data?.confirmed !== true) throw new HttpsError('invalid-argument', 'Confirm deletion and review any exported copies first.');
    const registrationId = receiptId(request.data?.id);
    await eraseGuestRegistration(registrationId, eventId);
    await recordAdminAction(request, { action: 'guest-event.delete', summary: 'Removed guest registration after reviewing exported copies', resourceType: 'event', resourceId: eventId });
    return { ok: true };
  }
  if (action !== 'list' && action !== 'export') throw new HttpsError('invalid-argument', 'Choose a registration action.');
  const page = await registrations().where('eventId', '==', eventId).orderBy(FieldPath.documentId()).limit(1001).get();
  if (page.size > 1000) throw new HttpsError('resource-exhausted', 'This event has too many records for one export. Contact the administrator.');
  const items = page.docs.map(doc => {
    const data = doc.data();
    return { id: doc.id, firstName: data.firstName, lastName: data.lastName, email: data.email || '', eventTitle: data.eventTitle,
      participantCount: data.participantCount || 1,
      minors: (Array.isArray(data.minors) ? data.minors : []).map(minor => ({ firstName: minor.firstName, lastName: minor.lastName, email: minor.email })),
      eventDate: data.eventDate, submittedAt: data.submittedAt, consentVersion: data.consent?.version,
      status: data.status, deletionRequestedAt: data.deletionRequestedAt || null };
  });
  if (action === 'list') return { items };
  const active = items.filter(item => item.status === 'registered');
  const rows = active.flatMap(item => [
    [item.firstName, item.lastName, item.email, 'Registrant', `${item.firstName} ${item.lastName}`, item.eventTitle, item.eventDate, item.submittedAt, item.consentVersion],
    ...item.minors.map(minor => [minor.firstName, minor.lastName, minor.email, 'Minor', `${item.firstName} ${item.lastName}`, item.eventTitle, item.eventDate, item.submittedAt, item.consentVersion]),
  ]);
  await recordAdminAction(request, { action: 'guest-event.export', summary: 'Exported guest registrations for manual transfer', resourceType: 'event', resourceId: eventId, details: { count: rows.length } });
  return { filename: `guest-registrations-${eventId}.csv`, count: rows.length,
    csv: buildCsv(['First Name', 'Last Name', 'Email', 'Participant Type', 'Registered By', 'Event', 'Event Date', 'Submission Date', 'Consent Version'], rows) };
});
