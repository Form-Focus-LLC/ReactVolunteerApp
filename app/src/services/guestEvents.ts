export { submitGuestEventRegistrationFn as submitGuestEventRegistration,
  requestGuestEventDeletionFn as requestGuestEventDeletion,
  manageGuestEventRegistrationsFn as manageGuestEventRegistrations } from '../libs/callables';

export function newGuestReceipt() {
  const randomHex = (size: number) => Array.from(crypto.getRandomValues(new Uint8Array(size)), byte => byte.toString(16).padStart(2, '0')).join('');
  return { requestId: randomHex(16), deletionToken: randomHex(32) };
}
