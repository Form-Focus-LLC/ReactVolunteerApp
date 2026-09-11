import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { clientIp, requireAuth } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db, adminAuth } from '../lib/firebaseAdmin';
import { requireActiveUserProfile } from '../lib/userProfile';
import {
  anonymizeForumPosts,
  anonymizeForumReportsForTarget,
  deleteByQuery,
  deleteForumReportsForReporter,
  deleteUserDocuments,
} from '../lib/userData';
import {
  sanitizeText, sanitizeUserName, sanitizeEmail, enforceLimit, detectMalicious, LIMITS,
} from '../shared';

function userNameReservation(userName: string) {
  return db.collection('userNames').doc(userName);
}

async function assertUserNameAvailable(userName: string, uid?: string): Promise<void> {
  const reserved = await userNameReservation(userName).get();
  if (reserved.exists && reserved.data()?.uid !== uid) {
    throw new HttpsError('already-exists', 'This user name is already taken.');
  }

  const matchingUsers = await db.collection('users').where('userName', '==', userName).limit(2).get();
  const duplicate = matchingUsers.docs.find((doc) => doc.id !== uid);
  if (duplicate) {
    throw new HttpsError('already-exists', 'This user name is already taken.');
  }
}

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
  await assertUserNameAvailable(cleanUserName);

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
    await db.runTransaction(async (tx) => {
      const userRef = db.collection('users').doc(userRecord.uid);
      const userNameRef = userNameReservation(cleanUserName);
      const userNameSnap = await tx.get(userNameRef);
      if (userNameSnap.exists) {
        throw new HttpsError('already-exists', 'This user name is already taken.');
      }
      tx.set(userRef, {
        name: cleanName,
        userName: cleanUserName,
        email: cleanEmail,
        joinDate: FieldValue.serverTimestamp(),
        role: 'user',
        votes: {},
        moderated: false,
      });
      tx.set(userNameRef, {
        uid: userRecord.uid,
        userName: cleanUserName,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (err) {
    await adminAuth.deleteUser(userRecord.uid).catch(() => {}); // no orphaned auth user
    if (err instanceof HttpsError) throw err;
    throw new HttpsError('internal', 'Could not complete account setup. Please try again.');
  }

  return { uid: userRecord.uid };
});

export const updateAccountProfile = onCall(callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  await enforceRateLimit({ key: `updateProfile:${uid}`, max: 20, windowSeconds: 3600 });
  await requireActiveUserProfile(uid);

  const cleanName = enforceLimit(sanitizeText(request.data?.name), LIMITS.name);
  const cleanUserName = sanitizeUserName(request.data?.userName);
  if (!cleanName) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!cleanUserName) {
    throw new HttpsError('invalid-argument', 'Please enter a user name using 3-30 letters, numbers, dashes, underscores, or periods.');
  }
  const nameCheck = detectMalicious(cleanName);
  if (nameCheck.blocked) throw new HttpsError('invalid-argument', `Invalid name: ${nameCheck.reason}`);
  await assertUserNameAvailable(cleanUserName, uid);

  await db.runTransaction(async (tx) => {
    const userRef = db.collection('users').doc(uid);
    const userSnap = await tx.get(userRef);
    const currentUserName = sanitizeUserName(userSnap.data()?.userName || '');
    const nextUserNameRef = userNameReservation(cleanUserName);
    const nextUserNameSnap = await tx.get(nextUserNameRef);
    if (nextUserNameSnap.exists && nextUserNameSnap.data()?.uid !== uid) {
      throw new HttpsError('already-exists', 'This user name is already taken.');
    }
    if (currentUserName && currentUserName !== cleanUserName) {
      tx.delete(userNameReservation(currentUserName));
    }
    tx.set(userRef, { name: cleanName, userName: cleanUserName }, { merge: true });
    tx.set(nextUserNameRef, {
      uid,
      userName: cleanUserName,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
  await adminAuth.updateUser(uid, { displayName: cleanName }).catch(() => {});
  return { name: cleanName, userName: cleanUserName };
});

export const syncUserEmail = onCall(callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);
  await requireActiveUserProfile(uid);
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
  const userName = sanitizeUserName(userSnap.data()?.userName || '');
  const failures: string[] = [];

  try { await anonymizeForumPosts(uid); await anonymizeForumReportsForTarget(uid); } catch { failures.push('forum posts'); }
  try { await deleteForumReportsForReporter(uid); } catch { failures.push('forum reports'); }
  try { await deleteByQuery(db.collection('rsvps').where('userId', '==', uid)); } catch { failures.push('RSVPs'); }
  try { await deleteUserDocuments(uid); } catch { failures.push('documents'); }
  try { if (email) await deleteByQuery(db.collection('mailingList').where('email', '==', email)); } catch { failures.push('mailing list'); }
  try { if (userName) await userNameReservation(userName).delete(); } catch { failures.push('user name reservation'); }
  try { await db.collection('users').doc(uid).delete(); } catch { failures.push('user profile'); }

  if (failures.length) {
    throw new HttpsError('internal', `Some data could not be removed: ${failures.join(', ')}. Your account was not deleted.`);
  }

  try { await adminAuth.deleteUser(uid); }
  catch { throw new HttpsError('internal', 'Your data was removed but the login could not be deleted. An admin can help.'); }

  return { ok: true };
});
