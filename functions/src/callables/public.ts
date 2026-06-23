import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import { sanitizeVolunteerForm, sanitizeEmail, detectMalicious } from '../shared';

export const submitVolunteerSignup = onCall(callableOptions, async (request) => {
  await enforceRateLimit({ key: `volunteerSignup:${clientIp(request)}`, max: 5, windowSeconds: 3600 });

  const clean = sanitizeVolunteerForm(request.data ?? {});
  if (!clean.name) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!clean.email) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  const m = detectMalicious(clean.name);
  if (m.blocked) throw new HttpsError('invalid-argument', `Invalid input: ${m.reason}`);

  await db.collection('volunteers').add({ ...clean, joinDate: FieldValue.serverTimestamp() });
  return { ok: true };
});

export const subscribeMailingList = onCall(callableOptions, async (request) => {
  await enforceRateLimit({ key: `mailingList:${clientIp(request)}`, max: 5, windowSeconds: 3600 });

  const email = sanitizeEmail(request.data?.email);
  if (!email) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');

  const existing = await db.collection('mailingList').where('email', '==', email).limit(1).get();
  if (existing.empty) {
    await db.collection('mailingList').add({ email, addedAt: FieldValue.serverTimestamp() });
  }
  return { ok: true };
});