import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase';
export const createAccountFn = httpsCallable(functions, 'createAccount');
export const deleteOwnAccountDataFn = httpsCallable(functions, 'deleteOwnAccountData');
export const submitVolunteerSignupFn = httpsCallable(functions, 'submitVolunteerSignup');
export const subscribeMailingListFn = httpsCallable(functions, 'subscribeMailingList');
export const submitRsvpFn = httpsCallable(functions, 'submitRsvp');
export const cancelRsvpFn = httpsCallable(functions, 'cancelRsvp');
export const submitForumPostFn = httpsCallable(functions, 'submitForumPost');
export const submitReplyFn = httpsCallable(functions, 'submitReply');
export const castVoteFn = httpsCallable(functions, 'castVote');
export const flagContentFn = httpsCallable(functions, 'flagContent');
// FunctionsError.message carries the server-side HttpsError message.
export function callableErrorMessage(err: unknown, fallback: string): string {
  const msg = (err as { message?: unknown })?.message;
  return typeof msg === 'string' && msg ? msg : fallback;
}
