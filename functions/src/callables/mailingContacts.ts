import { observedOnCall } from '../lib/operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { identityCallableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { recordAdminAction } from '../lib/adminAudit';
import { archiveMailingContacts, deleteMailingContacts, linkMailingContacts, mailingIds } from '../lib/mailingContacts';
import { listMailingGroups, createMailingGroup, parseMailingAudience, previewMailingAudience, updateMailingMembership } from '../lib/mailingAudience';

export const manageMailingContacts = observedOnCall('manageMailingContacts', 'functions/src/callables/mailingContacts.ts', { ...identityCallableOptions, timeoutSeconds: 120 }, async request => {
  const { uid } = requireAdmin(request);
  const action = request.data?.action;
  if (action === 'listGroups' || action === 'previewAudience') {
    await enforceRateLimit({ key: `mailingRead:${uid}`, max: 120, windowSeconds: 3600 });
    return action === 'listGroups' ? { groups: await listMailingGroups() } : previewMailingAudience(parseMailingAudience(request.data?.audience));
  }
  if (action === 'createGroup') {
    if (request.data?.confirmed !== true) throw new HttpsError('invalid-argument', 'Confirm group creation.');
    await enforceRateLimit({ key: `mailingManage:${uid}`, max: 60, windowSeconds: 3600 });
    const groups = await createMailingGroup(request.data?.name, uid);
    await recordAdminAction(request, { action: 'mailing-list.create-group', summary: 'Created mailing group', resourceType: 'mailing-list' });
    return { groups };
  }
  const ids = mailingIds(request.data?.ids);
  if (request.data?.confirmed !== true) throw new HttpsError('invalid-argument', 'Confirm the selected contacts before continuing.');
  await enforceRateLimit({ key: `mailingManage:${uid}`, max: 30, windowSeconds: 3600 });
  const result = action === 'archive' ? { archived: await archiveMailingContacts(ids, uid) }
    : action === 'delete' && request.data?.deleteHistory === true ? { deleted: await deleteMailingContacts(ids) }
    : action === 'link' ? await linkMailingContacts(ids)
      : action === 'membership' || action === 'preferences' ? { updated: await updateMailingMembership(ids, request.data, uid) }
      : null;
  if (!result) throw new HttpsError('invalid-argument', 'Choose a supported mailing action.');
  await recordAdminAction(request, { action: `mailing-list.${action}`, summary: 'Updated selected mailing contacts', resourceType: 'mailing-list', details: { count: ids.length } });
  return result;
});
