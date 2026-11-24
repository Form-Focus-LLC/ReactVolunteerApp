import { observedOnCall, reportOperationalError } from '../lib/operationalError';
import { HttpsError } from 'firebase-functions/v2/https';
import { forumAuthorKey } from '../shared';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions, identityCallableOptions, mediaCallableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { db, adminStorage } from '../lib/firebaseAdmin';
import { recordAdminAction } from '../lib/adminAudit';
import { eraseEventGuestRegistrations } from './guestEvents';
import { archiveMailingContacts } from '../lib/mailingContacts';
import {
  anonymizeForumPosts,
  anonymizeForumReportsForTarget,
  anonymizePendingForumReplies,
  deleteByQuery,
  deleteAccountData,
} from '../lib/userData';
import {
  detectMalicious,
  enforceLimit,
  LIMITS,
  sanitizeEmail,
  sanitizeEventForm,
  sanitizeGeoJSON,
  sanitizeMultiline,
  sanitizeSiteContentForm,
  sanitizeText,
  sanitizeUserName,
  sanitizeVolunteerForm,
} from '../shared';

function requireId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpsError('invalid-argument', `Missing ${label}.`);
  }
  return value.trim();
}

function cleanStoragePath(value: unknown): string {
  if (typeof value !== 'string') return '';
  const path = value.trim();
  if (!path || path.startsWith('/') || path.includes('..') || path.length > 500) return '';
  return path;
}

function cleanColor(value: unknown): string {
  const color = sanitizeText(value).slice(0, 32);
  return /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#3366ff';
}

function assertCleanText(label: string, value: string): void {
  const check = detectMalicious(value);
  if (check.blocked) throw new HttpsError('invalid-argument', `${label} blocked: ${check.reason}`);
}

async function deleteDocuments(refs: FirebaseFirestore.DocumentReference[]): Promise<number> {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
    await batch.commit();
  }
  return refs.length;
}

async function purgeForumDigests(postId: string, replyId?: string): Promise<number> {
  const links = [`/forum/${encodeURIComponent(postId)}`, `/forum?post=${encodeURIComponent(postId)}`];
  const snapshots = await Promise.all(links.map(link =>
    db.collection('notificationDigestItems').where('link', '==', link).get()));
  const refs = new Map<string, FirebaseFirestore.DocumentReference>();
  for (const snap of snapshots) for (const doc of snap.docs) {
    const item = doc.data();
    // Older queued replies have no replyId. Drop those thread items too: their
    // excerpt cannot be distinguished safely once the reply has been removed.
    if (!replyId || item.replyId === replyId || (item.topic === 'forumReplies' && !item.replyId)) {
      refs.set(doc.id, doc.ref);
    }
  }
  return deleteDocuments([...refs.values()]);
}

async function deleteForumReports(postId: string, replyId?: string): Promise<number> {
  if (!replyId) return deleteByQuery(db.collection('forumReports').where('postId', '==', postId));
  const reports = await db.collection('forumReports').where('replyId', '==', replyId).get();
  return deleteDocuments(reports.docs.filter(doc => doc.data().postId === postId).map(doc => doc.ref));
}

// User documents keep vote/report markers in maps. Remove only keys for the
// deleted content; transactions preserve any simultaneous vote on another post.
async function pruneForumMarkers(postId: string, replyId?: string): Promise<number> {
  const votePrefix = `${postId}_`;
  const replyVoteKeys = replyId
    ? new Set([`${postId}_${replyId}_up`, `${postId}_${replyId}_down`])
    : null;
  const matchesVote = (key: string) => replyVoteKeys ? replyVoteKeys.has(key) : key.startsWith(votePrefix);
  const reportPrefix = `${postId}_`;
  const reportKey = replyId ? `${postId}_${replyId}` : '';
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  let changed = 0;
  while (true) {
    let query = db.collection('users').orderBy('__name__').limit(200);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    for (let i = 0; i < page.docs.length; i += 25) {
      const relevant = page.docs.slice(i, i + 25).filter(doc => {
        const data = doc.data();
        return Object.keys(data.votes ?? {}).some(matchesVote)
          || Object.keys(data.reportedContent ?? {}).some(key => replyId ? key === reportKey : key.startsWith(reportPrefix));
      });
      await Promise.all(relevant.map(async doc => {
        await db.runTransaction(async tx => {
          const current = await tx.get(doc.ref);
          if (!current.exists) return;
          const votes = { ...(current.data()?.votes ?? {}) };
          const reportedContent = { ...(current.data()?.reportedContent ?? {}) };
          for (const key of Object.keys(votes)) if (matchesVote(key)) delete votes[key];
          for (const key of Object.keys(reportedContent)) {
            if (replyId ? key === reportKey : key.startsWith(reportPrefix)) delete reportedContent[key];
          }
          tx.update(doc.ref, { votes, reportedContent });
        });
        changed++;
      }));
    }
    cursor = page.docs[page.docs.length - 1];
    if (page.size < 200) break;
  }
  return changed;
}

async function deleteStorageFile(path: unknown): Promise<void> {
  const cleanPath = cleanStoragePath(path);
  if (!cleanPath) return;
  await adminStorage.bucket().file(cleanPath).delete().catch(async error => {
    if (error?.code !== 404) await reportOperationalError(error, 'storage.cleanup', { source: 'functions/src/callables/admin.ts', stage: 'delete-orphaned-upload' });
  });
}

async function unlinkEventPolls(eventId: string): Promise<number> {
  let changed = 0;
  while (true) {
    const snap = await db.collection('polls').where('eventId', '==', eventId).limit(400).get();
    if (snap.empty) return changed;
    const batch = db.batch();
    snap.forEach(poll => batch.update(poll.ref, {
      eventId: '',
      updatedAt: FieldValue.serverTimestamp(),
    }));
    await batch.commit();
    changed += snap.size;
  }
}

export const deleteVolunteer = observedOnCall('deleteVolunteer', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'volunteer id');
  await db.collection('volunteers').doc(id).delete();
  await recordAdminAction(request, {
    action: 'volunteer.delete', summary: 'Deleted volunteer signup', resourceType: 'volunteer', resourceId: id,
  });
  return { ok: true };
});

export const updateVolunteer = observedOnCall('updateVolunteer', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'volunteer id');
  const clean = sanitizeVolunteerForm(request.data ?? {});
  if (!clean.name || !clean.email) throw new HttpsError('invalid-argument', 'Please enter a valid name and email.');
  assertCleanText('Name', clean.name);
  await db.collection('volunteers').doc(id).update(clean);
  await recordAdminAction(request, {
    action: 'volunteer.update', summary: 'Updated volunteer signup', resourceType: 'volunteer', resourceId: id,
  });
  return clean;
});

export const removeMailingListEntry = observedOnCall('removeMailingListEntry', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const id = requireId(request.data?.id, 'mailing list id');
  await archiveMailingContacts([id], uid);
  await recordAdminAction(request, {
    action: 'mailing-list.archive', summary: 'Archived mailing-list subscriber; history preserved', resourceType: 'mailing-list', resourceId: id,
  });
  return { ok: true };
});

export const saveEvent = observedOnCall('saveEvent', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  let clean: ReturnType<typeof sanitizeEventForm>;
  try { clean = sanitizeEventForm(request.data ?? {}); }
  catch (error) { throw new HttpsError('invalid-argument', (error as Error).message); }
  if (!clean.title) throw new HttpsError('invalid-argument', 'Please enter a valid title.');
  if (!clean.location) throw new HttpsError('invalid-argument', 'Please enter a valid location.');
  assertCleanText('Title', clean.title);
  assertCleanText('Description', clean.description);

  const eventId = typeof request.data?.id === 'string' && request.data.id ? request.data.id : null;
  if (eventId) {
    await db.collection('events').doc(eventId).update(clean);
    await recordAdminAction(request, {
      action: 'event.update', summary: 'Updated event', resourceType: 'event', resourceId: eventId,
    });
    return { id: eventId };
  }
  const ref = await db.collection('events').add({ ...clean, createdAt: FieldValue.serverTimestamp() });
  await recordAdminAction(request, {
    action: 'event.create', summary: 'Created event', resourceType: 'event', resourceId: ref.id,
  });
  return { id: ref.id };
});

export const deleteEvent = observedOnCall('deleteEvent', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'event id');
  const eventRef = db.collection('events').doc(id);
  const event = await eventRef.get();
  if (!event.exists) throw new HttpsError('not-found', 'Event not found.');

  // Close the transaction-locked guest gate before cleanup so a racing signup
  // cannot recreate a personal record after its event has been removed.
  await db.collection('guestEventRegistrationState').doc(id).set({ closed: true }, { merge: true });
  await eventRef.update({ deleting: true });
  await eraseEventGuestRegistrations(id);

  // Remove dependent records before the public event disappears. This keeps
  // navigation badges and admin queues from retaining orphaned work items.
  const [removedRsvps, removedComments, removedReports, unlinkedPolls] = await Promise.all([
    deleteByQuery(db.collection('rsvps').where('eventId', '==', id)),
    deleteByQuery(db.collection('eventComments').where('eventId', '==', id)),
    deleteByQuery(db.collection('eventCommentReports').where('eventId', '==', id)),
    unlinkEventPolls(id),
  ]);
  await eventRef.delete();
  await recordAdminAction(request, {
    action: 'event.delete',
    summary: 'Deleted event and related activity',
    resourceType: 'event',
    resourceId: id,
    details: { removedRsvps, removedComments, removedReports, unlinkedPolls },
  });
  return { ok: true, removedRsvps, removedComments, removedReports, unlinkedPolls };
});

export const approveForumPost = observedOnCall('approveForumPost', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'post id');
  await db.collection('forumPosts').doc(id).update({ status: 'approved', flagged: false });
  await recordAdminAction(request, {
    action: 'forum-post.approve', summary: 'Approved forum post', resourceType: 'forum-post', resourceId: id,
  });
  return { ok: true };
});

export const deleteForumPost = observedOnCall('deleteForumPost', 'functions/src/callables/admin.ts', { ...callableOptions, timeoutSeconds: 120 }, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'post id');
  await db.collection('forumPosts').doc(id).delete();
  await recordAdminAction(request, {
    action: 'forum-post.delete', summary: 'Deleted forum post', resourceType: 'forum-post', resourceId: id,
  });
  const removedPendingReplies = await deleteByQuery(db.collection('forumPendingReplies').where('postId', '==', id));
  await deleteByQuery(db.collection('forumAuthors').where('postId', '==', id));
  await db.collection('forumAnonymousThreads').doc(id).delete();
  const removedDigestItems = await purgeForumDigests(id);
  const removedReports = await deleteForumReports(id);
  const cleanedUsers = await pruneForumMarkers(id);
  return { ok: true, removedPendingReplies, removedDigestItems, removedReports, cleanedUsers };
});

export const approvePendingForumReply = observedOnCall('approvePendingForumReply', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const replyId = requireId(request.data?.replyId, 'reply id');
  const pendingRef = db.collection('forumPendingReplies').doc(replyId);
  const outcome = await db.runTransaction(async (tx) => {
    const pendingSnap = await tx.get(pendingRef);
    if (!pendingSnap.exists) throw new HttpsError('not-found', 'Pending reply not found.');
    const pending = pendingSnap.data() ?? {};
    const postId = requireId(pending.postId, 'post id');
    const postRef = db.collection('forumPosts').doc(postId);
    const postSnap = await tx.get(postRef);
    if (!postSnap.exists) {
      tx.delete(pendingRef);
      tx.delete(db.collection('forumAuthors').doc(forumAuthorKey(postId, replyId)));
      return { postId, discarded: true };
    }
    const replies = Array.isArray(postSnap.data()?.replies) ? postSnap.data()?.replies : [];
    if (replies.length >= 500) throw new HttpsError('resource-exhausted', 'This thread has reached its reply limit.');
    const reply = pending.reply;
    if (!reply || typeof reply !== 'object' || reply.id !== replyId) {
      throw new HttpsError('failed-precondition', 'Pending reply data is invalid.');
    }
    tx.update(postRef, { replies: [...replies, { ...reply, status: 'approved' }] });
    tx.delete(pendingRef);
    return { postId, discarded: false };
  });
  await recordAdminAction(request, {
    action: outcome.discarded ? 'forum-reply.discard-orphan' : 'forum-reply.approve',
    summary: outcome.discarded ? 'Discarded reply whose forum post no longer exists' : 'Approved forum reply',
    resourceType: 'forum-reply',
    resourceId: replyId,
    details: { postId: outcome.postId },
  });
  return { ok: true };
});

export const deletePendingForumReply = observedOnCall('deletePendingForumReply', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const replyId = requireId(request.data?.replyId, 'reply id');
  const pendingRef = db.collection('forumPendingReplies').doc(replyId);
  await db.runTransaction(async tx => {
    const pending = await tx.get(pendingRef);
    if (pending.exists) {
      tx.delete(db.collection('forumAuthors').doc(forumAuthorKey(pending.data()!.postId, replyId)));
      tx.delete(pendingRef);
    }
  });
  await recordAdminAction(request, {
    action: 'forum-reply.reject', summary: 'Rejected pending forum reply', resourceType: 'forum-reply', resourceId: replyId,
  });
  return { ok: true };
});

export const deleteForumReply = observedOnCall('deleteForumReply', 'functions/src/callables/admin.ts', { ...callableOptions, timeoutSeconds: 120 }, async (request) => {
  requireAdmin(request);
  const postId = requireId(request.data?.postId, 'post id');
  const replyId = requireId(request.data?.replyId, 'reply id');
  const ref = db.collection('forumPosts').doc(postId);
  const removedReply = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Post not found.');
    const replies = Array.isArray(snap.data()?.replies) ? snap.data()?.replies : [];
    const found = replies.some((reply: any) => reply?.id === replyId);
    if (found) tx.update(ref, { replies: replies.filter((reply: any) => reply?.id !== replyId) });
    tx.delete(db.collection('forumAuthors').doc(forumAuthorKey(postId, replyId)));
    return found;
  });
  await recordAdminAction(request, {
    action: removedReply ? 'forum-reply.delete' : 'forum-reply.cleanup',
    summary: removedReply ? 'Deleted forum reply' : 'Cleaned up removed forum reply',
    resourceType: 'forum-reply', resourceId: replyId,
    details: { postId },
  });
  const removedDigestItems = await purgeForumDigests(postId, replyId);
  const removedReports = await deleteForumReports(postId, replyId);
  const cleanedUsers = await pruneForumMarkers(postId, replyId);
  return { ok: true, removedDigestItems, removedReports, cleanedUsers };
});

export const unflagForumReply = observedOnCall('unflagForumReply', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const postId = requireId(request.data?.postId, 'post id');
  const replyId = requireId(request.data?.replyId, 'reply id');
  const ref = db.collection('forumPosts').doc(postId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Post not found.');
    const replies = Array.isArray(snap.data()?.replies) ? snap.data()?.replies : [];
    tx.update(ref, { replies: replies.map((reply: any) => (reply?.id === replyId ? { ...reply, flagged: false } : reply)) });
  });
  await recordAdminAction(request, {
    action: 'forum-reply.unflag', summary: 'Cleared flag from forum reply', resourceType: 'forum-reply', resourceId: replyId,
    details: { postId },
  });
  return { ok: true };
});

export const importOverlay = observedOnCall('importOverlay', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const cleanGeojson = sanitizeGeoJSON(JSON.parse(String(request.data?.geojson || '{}')));
  const name = enforceLimit(sanitizeText(request.data?.name), LIMITS.name);
  if (!name) throw new HttpsError('invalid-argument', 'Please enter a valid overlay name.');
  const description = enforceLimit(sanitizeMultiline(request.data?.description), LIMITS.comment);
  assertCleanText('Name', name);
  assertCleanText('Description', description);

  const ref = await db.collection('overlays').add({
    name,
    description,
    color: cleanColor(request.data?.color || cleanGeojson.features?.[0]?.properties?.stroke),
    geojson: JSON.stringify(cleanGeojson),
    featureCount: cleanGeojson.features.length,
    createdAt: FieldValue.serverTimestamp(),
    published: true,
  });
  await recordAdminAction(request, {
    action: 'overlay.import', summary: 'Imported map overlay', resourceType: 'overlay', resourceId: ref.id,
    details: { featureCount: cleanGeojson.features.length },
  });
  return { id: ref.id };
});

export const deleteOverlay = observedOnCall('deleteOverlay', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'overlay id');
  await db.collection('overlays').doc(id).delete();
  await recordAdminAction(request, {
    action: 'overlay.delete', summary: 'Deleted map overlay', resourceType: 'overlay', resourceId: id,
  });
  return { ok: true };
});

export const toggleOverlayPublished = observedOnCall('toggleOverlayPublished', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'overlay id');
  const ref = db.collection('overlays').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Overlay not found.');
  const next = snap.data()?.published === false;
  await ref.update({ published: next });
  await recordAdminAction(request, {
    action: next ? 'overlay.publish' : 'overlay.unpublish',
    summary: next ? 'Published map overlay' : 'Unpublished map overlay',
    resourceType: 'overlay',
    resourceId: id,
  });
  return { published: next };
});

export const approveOverlayUpload = observedOnCall('approveOverlayUpload', 'functions/src/callables/admin.ts', mediaCallableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const uploadId = requireId(request.data?.uploadId, 'overlay upload id');
  const uploadRef = db.collection('overlayUploads').doc(uploadId);
  const uploadSnap = await uploadRef.get();
  if (!uploadSnap.exists) throw new HttpsError('not-found', 'Overlay upload not found.');
  const upload = uploadSnap.data() ?? {};
  const cleanGeojson = sanitizeGeoJSON(JSON.parse(String(upload.geojson || '{}')));

  const overlayRef = db.collection('overlays').doc();
  const batch = db.batch();
  batch.set(overlayRef, {
    name: enforceLimit(sanitizeText(upload.name), LIMITS.name) || 'Overlay',
    description: enforceLimit(sanitizeMultiline(upload.description), LIMITS.comment),
    color: cleanColor(upload.color || cleanGeojson.features?.[0]?.properties?.stroke),
    geojson: JSON.stringify(cleanGeojson),
    featureCount: cleanGeojson.features.length,
    createdAt: FieldValue.serverTimestamp(),
    sourceUploadId: uploadId,
    published: true,
  });
  batch.update(uploadRef, {
    status: 'approved',
    deployedOverlayId: overlayRef.id,
    reviewedBy: uid,
    reviewedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  await recordAdminAction(request, {
    action: 'overlay-upload.approve', summary: 'Approved uploaded map overlay', resourceType: 'overlay-upload', resourceId: uploadId,
    details: { overlayId: overlayRef.id },
  });
  return { id: overlayRef.id };
});

export const rejectOverlayUpload = observedOnCall('rejectOverlayUpload', 'functions/src/callables/admin.ts', mediaCallableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const note = enforceLimit(sanitizeMultiline(request.data?.note), LIMITS.comment);
  const uploadId = requireId(request.data?.uploadId, 'overlay upload id');
  await db.collection('overlayUploads').doc(uploadId).update({
    status: 'rejected',
    reviewedBy: uid,
    reviewedAt: FieldValue.serverTimestamp(),
    ...(note ? { reviewNote: note } : {}),
  });
  await recordAdminAction(request, {
    action: 'overlay-upload.reject', summary: 'Rejected uploaded map overlay', resourceType: 'overlay-upload', resourceId: uploadId,
  });
  return { ok: true };
});

export const deleteOverlayUpload = observedOnCall('deleteOverlayUpload', 'functions/src/callables/admin.ts', mediaCallableOptions, async (request) => {
  requireAdmin(request);
  const uploadId = requireId(request.data?.uploadId, 'overlay upload id');
  await db.collection('overlayUploads').doc(uploadId).delete();
  await recordAdminAction(request, {
    action: 'overlay-upload.delete', summary: 'Deleted uploaded map overlay', resourceType: 'overlay-upload', resourceId: uploadId,
  });
  return { ok: true };
});

export const toggleUserModeration = observedOnCall('toggleUserModeration', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const uid = requireId(request.data?.uid, 'user id');
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'User not found.');
  const moderated = typeof request.data?.moderated === 'boolean'
    ? request.data.moderated
    : snap.data()?.moderated !== true;
  await userRef.update({ moderated });
  await recordAdminAction(request, {
    action: moderated ? 'user.moderate' : 'user.unmoderate',
    summary: moderated ? 'Placed user in moderated mode' : 'Removed user from moderated mode',
    resourceType: 'user',
    resourceId: uid,
  });
  return { moderated };
});

export const saveAdminUserProfile = observedOnCall('saveAdminUserProfile', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const uid = typeof request.data?.uid === 'string' && request.data.uid ? request.data.uid : '';
  const volunteerId = typeof request.data?.volunteerId === 'string' && request.data.volunteerId ? request.data.volunteerId : '';
  if (uid && !volunteerId) {
    throw new HttpsError('failed-precondition', 'Registered user profile fields are self-service. Admins can moderate accounts or send password resets.');
  }

  const cleanName = enforceLimit(sanitizeText(request.data?.name), LIMITS.name);
  const cleanEmail = sanitizeEmail(request.data?.email);
  const cleanPhone = enforceLimit(sanitizeText(request.data?.phone || ''), LIMITS.phone);
  if (!cleanName) throw new HttpsError('invalid-argument', 'Please enter a valid name.');
  if (!cleanEmail) throw new HttpsError('invalid-argument', 'Please enter a valid email address.');
  assertCleanText('Name', cleanName);

  const saved: Record<string, unknown> = {
    ...request.data,
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
  };

  if (volunteerId) {
    await db.collection('volunteers').doc(volunteerId).update({ name: cleanName, email: cleanEmail, phone: cleanPhone });
    await recordAdminAction(request, {
      action: 'volunteer.update-profile', summary: 'Updated volunteer profile', resourceType: 'volunteer', resourceId: volunteerId,
    });
  }

  return saved;
});

export const adminAnonymizeForumPosts = observedOnCall('adminAnonymizeForumPosts', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const uid = requireId(request.data?.uid, 'user id');
  const changedPosts = await anonymizeForumPosts(uid);
  const changedReports = await anonymizeForumReportsForTarget(uid);
  const changedPendingReplies = await anonymizePendingForumReplies(uid);
  await recordAdminAction(request, {
    action: 'user.anonymize-forum', summary: 'Anonymized user forum activity', resourceType: 'user', resourceId: uid,
    details: { changedPosts, changedReports, changedPendingReplies },
  });
  return { changed: changedPosts + changedReports + changedPendingReplies };
});

export const adminDeleteUserData = observedOnCall('adminDeleteUserData', 'functions/src/callables/admin.ts', { ...identityCallableOptions, timeoutSeconds: 540 }, async (request) => {
  const { uid: adminUid } = requireAdmin(request);
  const uid = requireId(request.data?.uid, 'user id');
  if (uid === adminUid) throw new HttpsError('failed-precondition', 'You cannot delete your own admin account here.');
  try { await deleteAccountData(uid, sanitizeEmail(request.data?.email)); }
  catch (err: any) { throw Object.assign(new HttpsError('internal', err?.message || 'Account deletion failed.'), { cause: err }); }
  await recordAdminAction(request, {
    action: 'user.delete-data', summary: 'Deleted user account data', resourceType: 'user', resourceId: uid,
  });
  return { ok: true };
});

// Sends an admin reply back to a member who used the "Message the Team" form.
// The reply is stored on the original profileMessages document, which the
// sender is allowed to read, closing the two-way contact loop.
export const replyToProfileMessage = observedOnCall('replyToProfileMessage', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const id = requireId(request.data?.id, 'message id');
  const reply = enforceLimit(sanitizeMultiline(request.data?.reply), LIMITS.comment);
  if (!reply) throw new HttpsError('invalid-argument', 'Please enter a reply message.');
  assertCleanText('Reply', reply);

  const ref = db.collection('profileMessages').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Message not found.');
  if (snap.data()?.source === 'public-feedback') {
    throw new HttpsError('failed-precondition', 'Guest feedback must be answered through the provided email address.');
  }

  const adminProfile = (await db.collection('users').doc(uid).get()).data() ?? {};
  const adminName = enforceLimit(sanitizeText(adminProfile.userName || 'Team'), LIMITS.userName) || 'Team';

  await ref.update({
    adminReply: reply,
    adminReplyBy: uid,
    adminReplyByName: adminName,
    adminReplyAt: FieldValue.serverTimestamp(),
    status: 'replied',
    updatedAt: FieldValue.serverTimestamp(),
  });
  await recordAdminAction(request, {
    action: 'profile-message.reply', summary: 'Replied to member message', resourceType: 'profile-message', resourceId: id,
  });
  return { ok: true, status: 'replied' };
});

export const markFeedbackReviewed = observedOnCall('markFeedbackReviewed', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const id = requireId(request.data?.id, 'feedback id');
  const ref = db.collection('profileMessages').doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.source !== 'public-feedback') {
    throw new HttpsError('not-found', 'Feedback not found.');
  }
  if (snap.data()?.status !== 'reviewed') {
    await ref.update({ status: 'reviewed', reviewedAt: FieldValue.serverTimestamp(), reviewedBy: uid });
    await recordAdminAction(request, {
      action: 'feedback.review', summary: 'Marked public feedback as reviewed',
      resourceType: 'profile-message', resourceId: id,
    });
  }
  return { ok: true };
});

export const saveSiteContent = observedOnCall('saveSiteContent', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  const clean = sanitizeSiteContentForm(request.data ?? {});
  for (const [label, value] of [
    ['Mission', clean.mission],
    ['Goals', clean.goals],
    ['Name', clean.about.name],
    ['Bio', clean.about.bio],
  ] as const) {
    assertCleanText(label, value);
  }

  const existing = await db.collection('siteContent').doc('main').get();
  const oldPath = cleanStoragePath(existing.data()?.about?.imagePath);
  const newPath = cleanStoragePath(clean.about.imagePath);
  if (newPath && !newPath.startsWith('siteContent/profile_')) {
    throw new HttpsError('invalid-argument', 'Invalid profile image path.');
  }

  await db.collection('siteContent').doc('main').set({
    ...clean,
    updatedAt: FieldValue.serverTimestamp(),
    // Attribution belongs in the MFA-admin-only audit log below. Firestore
    // cannot field-filter this otherwise-public presentation document.
    updatedBy: FieldValue.delete(),
  }, { merge: true });

  if (oldPath && oldPath !== newPath) await deleteStorageFile(oldPath);
  await recordAdminAction(request, {
    action: 'site-content.update', summary: 'Updated public site content', resourceType: 'site-content', resourceId: 'main',
  });
  return { ok: true };
});

export const recordAdminLogsExport = observedOnCall('recordAdminLogsExport', 'functions/src/callables/admin.ts', callableOptions, async (request) => {
  requireAdmin(request);
  await recordAdminAction(request, {
    action: 'admin-log.export', summary: 'Requested complete administrator log export', resourceType: 'admin-log',
  });
  return { ok: true };
});
