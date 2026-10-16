import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const functions = require('../functions/lib/functions/src/index.js');
const { runtimeIdentity } = require('../functions/lib/functions/src/lib/runtimeIdentity.js');
const identityFunctions = new Set([
  'createAccount', 'initializeAccountProfile', 'updateAccountProfile',
  'syncUserEmail', 'deleteOwnAccountData', 'adminDeleteUserData',
]);
const mediaFunctions = new Set([
  'listPublicDocuments', 'listAdminStorageObjects', 'createDocumentUploadTicket', 'createDocumentRecord',
  'createAdminDocumentRecord', 'setDocumentStatus', 'toggleDocumentPublished',
  'setAdminStorageObjectPublished', 'deleteDocumentRecord', 'deleteOwnDocument', 'createEventImageUploadTicket',
  'attachEventImage', 'updateEventImage', 'deleteEventImage',
  'approveOverlayUpload', 'rejectOverlayUpload', 'deleteOverlayUpload',
  'cleanupEventImages', 'cleanupDocumentUploadOrphans',
]);
const secretFunctions = new Set([
  'listPolls', 'getPoll', 'getPollResults', 'listPublicPollVotes', 'castPollVote',
]);
for (const [name, fn] of Object.entries(functions)) {
  const endpoint = fn.__endpoint;
  assert.ok(endpoint, `${name} is missing its deployment metadata`);
  const expected = ['issueDesktopAppCheckToken', 'issueDesktopSignInToken'].includes(name) ? runtimeIdentity.appCheck
    : identityFunctions.has(name) ? runtimeIdentity.identity
      : mediaFunctions.has(name) ? runtimeIdentity.media
        : secretFunctions.has(name) ? runtimeIdentity.polls : runtimeIdentity.data;
  assert.equal(endpoint.serviceAccountEmail, expected, `${name} runtime identity`);
  const secrets = endpoint.secretEnvironmentVariables || [];
  assert.equal(secrets.length, secretFunctions.has(name) ? 1 : 0, `${name} secret isolation`);
  if (secretFunctions.has(name)) assert.equal(secrets[0].key, 'POLL_VOTE_SALT');
}
assert.equal(Object.keys(functions).length, 74, 'Review the inventory when adding a function');
console.log('Verified explicit runtime identities and secret isolation for all 74 Functions.');
