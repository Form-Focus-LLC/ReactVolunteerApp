import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  verifyBeforeUpdateEmail,
  deleteUser,
  updatePassword,
  updateProfile as updateAuthProfile,
} from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { logError } from '../utils/logError';
import { sanitizeEmail, sanitizeText, sanitizeUserName, enforceLimit, LIMITS, detectMalicious } from '../utils/sanitize';
import {
  AccountNotSignedInError,
  ReauthFailedError,
  ReauthRequiredError,
  EmailAlreadyInUseError,
  InvalidEmailError,
  UserNotFoundError,
  TooManyRequestsError,
  PasswordTooWeakError,
  AccountError,
} from './accountErrors';
import { cleanupUserData } from './accountCleanup';

function mapAuthCode(code: string): AccountError {
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':     return new ReauthFailedError();
    case 'auth/requires-recent-login':  return new ReauthRequiredError();
    case 'auth/email-already-in-use':   return new EmailAlreadyInUseError();
    case 'auth/invalid-email':          return new InvalidEmailError();
    case 'auth/user-not-found':         return new UserNotFoundError();
    case 'auth/too-many-requests':      return new TooManyRequestsError();
    case 'auth/weak-password':          return new PasswordTooWeakError();
    default:                            return new AccountError(`account/${code}`, 'An unexpected error occurred.');
  }
}

/** Re-authenticate the current user with their password. */
async function reauthenticate(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new AccountNotSignedInError();
  const credential = EmailAuthProvider.credential(user.email, password);
  try {
    await reauthenticateWithCredential(user, credential);
  } catch (err: any) {
    throw mapAuthCode(err?.code || '');
  }
}

/** Send a password reset email. Works for self-service and admin. */
export async function requestPasswordReset(email: string): Promise<void> {
  const clean = sanitizeEmail(email);
  if (!clean) throw new InvalidEmailError();
  try {
    await sendPasswordResetEmail(auth, clean);
  } catch (err: any) {
    throw mapAuthCode(err?.code || '');
  }
}

/**
 * Request an email change. Sends a verification link to the NEW email.
 * The auth email updates only after the user clicks the link.
 */
export async function requestEmailChange(newEmail: string, currentPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new AccountNotSignedInError();

  const clean = sanitizeEmail(newEmail);
  if (!clean) throw new InvalidEmailError();
  if (clean === user.email) throw new AccountError('account/same-email', 'New email is the same as your current email.');

  await reauthenticate(currentPassword);

  try {
    await verifyBeforeUpdateEmail(user, clean);
  } catch (err: any) {
    throw mapAuthCode(err?.code || '');
  }
}

export function sanitizeAccountProfile(input: { name?: string; userName?: string }) {
  const name = enforceLimit(sanitizeText(input.name || ''), LIMITS.name);
  const userName = sanitizeUserName(input.userName || '');

  if (!name) throw new AccountError('account/invalid-name', 'Please enter a valid name.');
  if (!userName) {
    throw new AccountError(
      'account/invalid-username',
      'Please enter a user name using 3-30 letters, numbers, dashes, underscores, or periods.'
    );
  }

  const nameCheck = detectMalicious(name);
  if (nameCheck.blocked) throw new AccountError('account/invalid-name', `Invalid name: ${nameCheck.reason}`);

  return { name, userName };
}

/** Update the user's public profile in Auth and Firestore. */
export async function updateAccountProfile(profile: { name?: string; userName?: string }): Promise<{ name: string; userName: string }> {
  const user = auth.currentUser;
  if (!user) throw new AccountNotSignedInError();

  const clean = sanitizeAccountProfile(profile);

  try {
    await updateAuthProfile(user, { displayName: clean.name });
  } catch (err) {
    logError(err, 'updateAccountProfile-auth', { uid: user.uid });
  }
  await updateDoc(doc(db, 'users', user.uid), clean);
  return clean;
}

/** Update only the user's display name in Firestore. Kept for older call sites. */
export async function updateDisplayName(newName: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new AccountNotSignedInError();

  const clean = enforceLimit(sanitizeText(newName), LIMITS.name);
  if (!clean) throw new AccountError('account/invalid-name', 'Please enter a valid name.');

  const { blocked, reason } = detectMalicious(clean);
  if (blocked) throw new AccountError('account/invalid-name', `Invalid name: ${reason}`);

  try {
    await updateAuthProfile(user, { displayName: clean });
  } catch (err) {
    logError(err, 'updateDisplayName-auth', { uid: user.uid });
  }
  await updateDoc(doc(db, 'users', user.uid), { name: clean });
}

/** Change the user's password directly (requires re-auth). */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new AccountNotSignedInError();
  if (newPassword.length < 6) throw new PasswordTooWeakError();

  await reauthenticate(currentPassword);

  try {
    await updatePassword(user, newPassword);
  } catch (err: any) {
    throw mapAuthCode(err?.code || '');
  }
}

/**
 * Permanently delete the current user's account.
 * 1. Re-authenticates
 * 2. Cleans up Firestore data and Storage files
 * 3. Deletes the Firebase Auth account
 */
import { signOut } from 'firebase/auth';
import { deleteOwnAccountDataFn } from '../lib/callables';
export async function deleteOwnAccount(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new AccountNotSignedInError();
  await reauthenticate(password); // must be client-side, produces the recent-login the callable requires
  try {
    await deleteOwnAccountDataFn({});
  } catch (err: any) {
    logError(err, 'deleteOwnAccount-callable', { uid: user.uid });
    throw new AccountError('account/delete-failed', err?.message || 'Account deletion failed.');
  }
  try { await signOut(auth); } catch { /* the auth listener resets the app */ }
}

/**
 * Sync the Firestore email field when it drifts from the auth email.
 * Call from the auth state listener after email verification completes.
 */
export async function syncUserEmail(uid: string, authEmail: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), { email: authEmail });
  } catch (err) {
    logError(err, 'syncUserEmail', { uid });
  }
}
