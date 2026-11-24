import { observedOnCall } from '../lib/operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { mailingAddressIndexRef, mailingAddressIndexStateRef, mailingRecordId } from '../lib/mailingContacts';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp, requireAuth } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import {
  LIMITS,
  detectMalicious,
  enforceLimit,
  sanitizeEmail,
  sanitizeMultiline,
  sanitizeText,
  sanitizeVolunteerForm,
} from '../shared';

const PROFILE_MESSAGE_TOPICS = new Map([
  ['general', 'General question'],
  ['volunteering', 'Volunteering'],
  ['events', 'Events'],
  ['documents', 'Documents'],
  ['account', 'Account help'],
  ['privacy', 'Privacy request'],
  ['technical', 'Technical issue'],
]);

const FEEDBACK_TOPICS = new Map([
  ['feedback', 'General feedback'],
  ['complaint', 'Complaint'],
  ['suggestion', 'Suggestion'],
  ['bug', 'Bug or feature not working'],
  ['group', 'Group feedback'],
]);

export const submitVolunteerSignup = observedOnCall('submitVolunteerSignup', 'functions/src/callables/public.ts', callableOptions, async (request) => {
  await enforceRateLimit({ key: `volunteerSignup:${clientIp(request)}`, max: 5, windowSeconds: 3600 });

  const clean = sanitizeVolunteerForm(request.data ?? {});
  if (!clean.name) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!clean.email) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  const m = detectMalicious(clean.name);
  if (m.blocked) throw new HttpsError('invalid-argument', `Invalid input: ${m.reason}`);

  await db.collection('volunteers').add({ ...clean, joinDate: FieldValue.serverTimestamp() });
  return { ok: true };
});

export const subscribeMailingList = observedOnCall('subscribeMailingList', 'functions/src/callables/public.ts', callableOptions, async (request) => {
  await enforceRateLimit({ key: `mailingList:${clientIp(request)}`, max: 5, windowSeconds: 3600 });
  await enforceRateLimit({ key: 'mailingListGlobal', max: 200, windowSeconds: 3600 });

  const email = sanitizeEmail(request.data?.email);
  if (!email) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');

  await db.runTransaction(async tx => {
    const ref = db.collection('mailingList').doc(mailingRecordId(email));
    const indexRef = mailingAddressIndexRef(email);
    const [migration, suppression, index, existing] = await Promise.all([
      tx.get(mailingAddressIndexStateRef()),
      tx.get(db.doc(`mailingSuppressions/${mailingRecordId(email)}`)),
      tx.get(indexRef),
      tx.get(ref),
    ]);
    // The one-time index migration prevents a mixed-case/random-ID legacy
    // contact from being bypassed without scanning the list in a public call.
    if (migration.data()?.complete !== true) {
      throw new HttpsError('unavailable', 'Newsletter signup is temporarily unavailable. Please try again later.');
    }
    if (suppression.exists || index.exists || existing.exists) return;
    tx.create(ref, {
      email,
      contactId: ref.id,
      source: 'website',
      status: 'subscribed',
      mailboxConfirmationRequired: false,
      consentMethod: 'single-opt-in',
      consentVersion: 'newsletter-2026-11-01',
      preferences: { newsletters: true, reminders: false },
      consentSource: 'Website newsletter signup',
      consentRecordedAt: FieldValue.serverTimestamp(),
      addedAt: FieldValue.serverTimestamp(),
    });
    tx.create(indexRef, { contactIds: [ref.id], createdAt: FieldValue.serverTimestamp() });
  });
  return { ok: true, pendingConfirmation: false };
});

export const submitFeedback = observedOnCall('submitFeedback', 'functions/src/callables/public.ts', callableOptions, async (request) => {
  await enforceRateLimit({ key: `publicFeedback:${clientIp(request)}`, max: 5, windowSeconds: 3600 });
  await enforceRateLimit({ key: 'publicFeedbackGlobal', max: 100, windowSeconds: 3600 });

  const topic = typeof request.data?.topic === 'string' ? request.data.topic : '';
  const topicLabel = FEEDBACK_TOPICS.get(topic);
  if (!topicLabel) throw new HttpsError('invalid-argument', 'Choose a feedback topic.');

  const contactMode = request.data?.contactMode;
  if (contactMode !== 'anonymous' && contactMode !== 'email') {
    throw new HttpsError('invalid-argument', 'Choose anonymous feedback or an email response.');
  }
  if (contactMode === 'anonymous' && request.data?.email) {
    throw new HttpsError('invalid-argument', 'Anonymous feedback cannot include an email address.');
  }
  const email = contactMode === 'email' ? sanitizeEmail(request.data?.email) : '';
  if (contactMode === 'email' && !email) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address for a response.');
  }

  const rawMessage = request.data?.message;
  if (typeof rawMessage !== 'string' || rawMessage.length > 2000) {
    throw new HttpsError('invalid-argument', 'Feedback must be 2,000 characters or fewer.');
  }
  const check = detectMalicious(rawMessage);
  if (check.blocked) throw new HttpsError('invalid-argument', `Invalid feedback: ${check.reason}`);
  const message = sanitizeMultiline(rawMessage);
  if (message.length < 10) throw new HttpsError('invalid-argument', 'Please enter at least 10 characters of feedback.');

  await db.collection('profileMessages').add({
    source: 'public-feedback',
    userId: null,
    userName: contactMode === 'anonymous' ? 'Anonymous visitor' : '',
    userEmail: email,
    contactMode,
    topic,
    topicLabel,
    message,
    status: 'new',
    emailNotificationStatus: 'pending',
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

export const submitProfileMessage = observedOnCall('submitProfileMessage', 'functions/src/callables/public.ts', callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);
  await enforceRateLimit({ key: `profileMessage:${uid}`, max: 10, windowSeconds: 3600 });

  const topic = sanitizeText(request.data?.topic).toLowerCase();
  const topicLabel = PROFILE_MESSAGE_TOPICS.get(topic);
  if (!topicLabel) throw new HttpsError('invalid-argument', 'Please choose a valid topic.');

  const message = enforceLimit(sanitizeMultiline(request.data?.message), LIMITS.comment);
  if (!message) throw new HttpsError('invalid-argument', 'Please enter a message.');

  const messageCheck = detectMalicious(message);
  if (messageCheck.blocked) throw new HttpsError('invalid-argument', `Invalid message: ${messageCheck.reason}`);

  const user = (await db.collection('users').doc(uid).get()).data() as Record<string, unknown> | undefined;
  const userName = enforceLimit(sanitizeText(user?.userName || 'Member'), LIMITS.userName);
  const userEmail = sanitizeEmail(user?.email || token.email || '');

  await db.collection('profileMessages').add({
    userId: uid,
    userName,
    userEmail,
    topic,
    topicLabel,
    message,
    status: 'new',
    createdAt: FieldValue.serverTimestamp(),
  });

  return { ok: true };
});
