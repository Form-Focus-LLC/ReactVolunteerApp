import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp, requireAuth } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db, adminAuth } from '../lib/firebaseAdmin';
import { anonymizeForumPosts, deleteByQuery, deleteUserDocuments } from '../lib/userData';
import {
  sanitizeText, sanitizeUserName, sanitizeEmail, enforceLimit, detectMalicious, LIMITS,
} from '../shared';

export const createAccount = onCall(callableOptions, async (request) => {
  await enforceRateLimit({ key: `createAccount:${clientIp(request)}`, max: 5, windowSeconds: 3600 });

  const { name, userName, email, password } = request.data ?? {};
  const cleanName = enforceLimit(sanitizeText(name), LIMITS.name);
  const cleanUserName = sanitizeUserName(userName);
  const cleanEmail = sanitizeEmail(email);

  if (!cleanName) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!cleanUserName) throw new HttpsError('invalid-argument', 'Please enter a user name using 3-30 letters, numbers, dashes, underscores, or periods.');
  if (!cleanEmail) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  if (typeof password !== 'string' || password.length < 6 || password.length > LIMITS.password) {
    throw new HttpsError('invalid-argument', 'Password must be between 6 and 128 characters.');
  }
  const malicious = detectMalicious(cleanName);
  if (malicious.blocked) throw new HttpsError('invalid-argument', `Invalid input: ${malicious.reason}`);

  let userRecord;
  try {
    userRecord = await adminAuth.createUser({ email: cleanEmail, password, displayName: cleanName });
  } catch (err: any) {
    if (err?.code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'This email address is already associated with an account.');
    }
    throw new HttpsError('internal', 'Could not create account.');
  }

  try {
    await db.collection('users').doc(userRecord.uid).set({
      name: cleanName,
      userName: cleanUserName,
      email: cleanEmail,
      joinDate: FieldValue.serverTimestamp(),
      role: 'user',
      votes: {},
      moderated: false,
    });
  } catch {
    await adminAuth.deleteUser(userRecord.uid).catch(() => {}); // no orphaned auth user
    throw new HttpsError('internal', 'Could not complete account setup. Please try again.');
  }

  return { uid: userRecord.uid };
});

export const updateAccountProfile = onCall(callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  await enforceRateLimit({ key: `updateProfile:${uid}`, max: 20, windowSeconds: 3600 });

  const cleanName = enforceLimit(sanitizeText(request.data?.name), LIMITS.name);
  const cleanUserName = sanitizeUserName(request.data?.userName);
  if (!cleanName) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!cleanUserName) {
    throw new HttpsError('invalid-argument', 'Please enter a user name using 3-30 letters, numbers, dashes, underscores, or periods.');
  }
  const nameCheck = detectMalicious(cleanName);
  if (nameCheck.blocked) throw new HttpsError('invalid-argument', `Invalid name: ${nameCheck.reason}`);

  await adminAuth.updateUser(uid, { displayName: cleanName }).catch(() => {});
  await db.collection('users').doc(uid).set({ name: cleanName, userName: cleanUserName }, { merge: true });
  return { name: cleanName, userName: cleanUserName };
});

export const syncUserEmail = onCall(callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);
  const tokenEmail = sanitizeEmail(token.email);
  const requestedEmail = sanitizeEmail(request.data?.email);
  const email = tokenEmail || requestedEmail;
  if (!email) throw new HttpsError('invalid-argument', 'Missing verified email.');
  if (requestedEmail && tokenEmail && requestedEmail !== tokenEmail) {
    throw new HttpsError('permission-denied', 'Email does not match the signed-in account.');
  }

  await db.collection('users').doc(uid).set({ email }, { merge: true });
  return { email };
});

export const deleteOwnAccountData = onCall(callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);

  // Require a recent login (the client reauthenticates right before calling this).
  const authTimeSec = typeof token.auth_time === 'number' ? token.auth_time : 0;
  if (Date.now() / 1000 - authTimeSec > 5 * 60) {
    throw new HttpsError('failed-precondition', 'Please re-authenticate and try again.');
  }

  const userSnap = await db.collection('users').doc(uid).get();
  const email = String(userSnap.data()?.email ?? '').toLowerCase();
  const failures: string[] = [];

  try { await anonymizeForumPosts(uid); } catch { failures.push('forum posts'); }
  try { await deleteByQuery(db.collection('rsvps').where('userId', '==', uid)); } catch { failures.push('RSVPs'); }
  try { await deleteUserDocuments(uid); } catch { failures.push('documents'); }
  try { if (email) await deleteByQuery(db.collection('mailingList').where('email', '==', email)); } catch { failures.push('mailing list'); }
  try { await db.collection('users').doc(uid).delete(); } catch { failures.push('user profile'); }

  if (failures.length) {
    throw new HttpsError('internal', `Some data could not be removed: ${failures.join(', ')}. Your account was not deleted.`);
  }

  try { await adminAuth.deleteUser(uid); }
  catch { throw new HttpsError('internal', 'Your data was removed but the login could not be deleted. An admin can help.'); }

  return { ok: true };
});
