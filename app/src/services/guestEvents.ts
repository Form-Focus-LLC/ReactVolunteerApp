export { submitGuestEventRegistrationFn as submitGuestEventRegistration,
  requestGuestEventDeletionFn as requestGuestEventDeletion,
  manageGuestEventRegistrationsFn as manageGuestEventRegistrations } from '../libs/callables';

export function newGuestReceipt() {
  const randomHex = (size: number) => Array.from(crypto.getRandomValues(new Uint8Array(size)), byte => byte.toString(16).padStart(2, '0')).join('');
  return { requestId: randomHex(16), deletionToken: randomHex(32) };
}

export function downloadGuestReceipt(receipt: {
  id: string; deletionToken: string; eventTitle: string; eventDate: string; submittedAt: string; participantCount?: number;
}) {
  const text = [
    'Friends of Tillery Fields — private registration receipt',
    '',
    `Event: ${receipt.eventTitle}`,
    `Event date: ${receipt.eventDate}`,
    `Participants: ${receipt.participantCount || 1}`,
    `Submitted: ${receipt.submittedAt}`,
    `Registration receipt: ${receipt.id}`,
    `Private deletion code: ${receipt.deletionToken}`,
    '',
    'Keep this file private. Anyone with this receipt and code can request deletion of your registration, including any minors added to it.',
    'To request deletion, visit the Privacy page on the Friends of Tillery Fields website.',
    'This receipt confirms a local registration. It does not create a GivePulse profile.',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'tillery-event-receipt.txt';
  document.body.appendChild(link);
  try { link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
