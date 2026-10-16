import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { identityCallableOptions as callableOptions } from '../lib/options';
import { requireAuth } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db, adminAuth } from '../lib/firebaseAdmin';
import { requireActiveUserProfile } from '../lib/userProfile';
import { deleteAccountData } from '../lib/userData';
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

// Keep the old endpoint deployed so existing clients receive a closed response
// instead of leaving an old password-accepting function active in Firebase.
export const createAccount = onCall(callableOptions, async () => {
  throw new HttpsError('failed-precondition', 'Please update the app to create an account.');
});

export const initializeAccountProfile = onCall(callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);
  await enforceRateLimit({ key: `initializeProfile:${uid}`, max: 10, windowSeconds: 3600 });

  // Recovery is explicit, not a side effect of posting. A still-valid ID token
  // must not resurrect a profile after its Auth account was disabled/deleted.
  const authUser = await adminAuth.getUser(uid).catch((error) => {
    if (error?.code === 'auth/user-not-found') {
      throw new HttpsError('failed-precondition', 'This account is no longer available.');
    }
    throw error;
  });
  if (authUser.disabled || (authUser.tokensValidAfterTime
    && Number(token.auth_time || 0) * 1000 < Date.parse(authUser.tokensValidAfterTime))) {
    throw new HttpsError('failed-precondition', 'Please sign in again before completing your profile.');
  }

  const { name, userName } = request.data ?? {};
  const cleanName = enforceLimit(sanitizeText(name), LIMITS.name);
  const cleanUserName = sanitizeUserName(userName);
  const cleanEmail = sanitizeEmail(token.email);

  if (!cleanName) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!cleanUserName) throw new HttpsError('invalid-argument', 'Please enter a user name using 3-30 letters, numbers, dashes, underscores, or periods.');
  if (!cleanEmail) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  const malicious = detectMalicious(cleanName);
  if (malicious.blocked) throw new HttpsError('invalid-argument', `Invalid input: ${malicious.reason}`);
  await assertUserNameAvailable(cleanUserName, uid);

  try {
    await db.runTransaction(async (tx) => {
      const userRef = db.collection('users').doc(uid);
      const userNameRef = userNameReservation(cleanUserName);
      const [userSnap, userNameSnap] = await Promise.all([tx.get(userRef), tx.get(userNameRef)]);
      if (userSnap.exists) {
        if (userSnap.data()?.accountStatus === 'deleting') {
          throw new HttpsError('failed-precondition', 'This account is being deleted. Contact an administrator for help.');
        }
        if (userSnap.data()?.userName === cleanUserName) return;
        throw new HttpsError('already-exists', 'This account already has a profile.');
      }
      if (userNameSnap.exists && userNameSnap.data()?.uid !== uid) {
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
        accountStatus: 'active',
      });
      tx.set(userNameRef, {
        uid,
        userName: cleanUserName,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    throw new HttpsError('internal', 'Could not complete account setup. Please try again.');
  }

  await adminAuth.updateUser(uid, { displayName: cleanName }).catch(() => {});
  return { uid };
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
    if (!userSnap.exists || userSnap.data()?.accountStatus === 'deleting') {
      throw new HttpsError('failed-precondition', 'Your account profile is unavailable. Please complete account setup or contact an administrator.');
    }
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
  if (token.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'Verify your email address before updating it.');
  }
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

export const deleteOwnAccountData = onCall({ ...callableOptions, timeoutSeconds: 540 }, async (request) => {
  const { uid, token } = requireAuth(request);

  // Require a recent login (the client reauthenticates right before calling this).
  const authTimeSec = typeof token.auth_time === 'number' ? token.auth_time : 0;
  if (Date.now() / 1000 - authTimeSec > 5 * 60) {
    throw new HttpsError('failed-precondition', 'Please re-authenticate and try again.');
  }

  try { await deleteAccountData(uid, sanitizeEmail(token.email)); }
  catch (err: any) { throw new HttpsError('internal', err?.message || 'Account deletion failed. Please contact an administrator.'); }

  return { ok: true };
});
