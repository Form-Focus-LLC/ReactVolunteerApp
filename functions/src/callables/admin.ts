import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { db, adminAuth, adminStorage } from '../lib/firebaseAdmin';
import {
  anonymizeForumPosts,
  anonymizeForumReportsForTarget,
  anonymizePendingForumReplies,
  deleteByQuery,
  deleteForumReportsForReporter,
  deleteUserDocuments,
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

async function deleteStorageFile(path: unknown): Promise<void> {
  const cleanPath = cleanStoragePath(path);
  if (!cleanPath) return;
  await adminStorage.bucket().file(cleanPath).delete().catch(() => {});
}

export const deleteVolunteer = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('volunteers').doc(requireId(request.data?.id, 'volunteer id')).delete();
  return { ok: true };
});

export const updateVolunteer = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'volunteer id');
  const clean = sanitizeVolunteerForm(request.data ?? {});
  if (!clean.name || !clean.email) throw new HttpsError('invalid-argument', 'Please enter a valid name and email.');
  assertCleanText('Name', clean.name);
  await db.collection('volunteers').doc(id).update(clean);
  return clean;
});

export const removeMailingListEntry = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('mailingList').doc(requireId(request.data?.id, 'mailing list id')).delete();
  return { ok: true };
});

export const saveEvent = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const clean = sanitizeEventForm(request.data ?? {});
  if (!clean.title) throw new HttpsError('invalid-argument', 'Please enter a valid title.');
  if (!clean.location) throw new HttpsError('invalid-argument', 'Please enter a valid location.');
  assertCleanText('Title', clean.title);
  assertCleanText('Description', clean.description);

  const eventId = typeof request.data?.id === 'string' && request.data.id ? request.data.id : null;
  if (eventId) {
    await db.collection('events').doc(eventId).update(clean);
    return { id: eventId };
  }
  const ref = await db.collection('events').add({ ...clean, createdAt: FieldValue.serverTimestamp() });
  return { id: ref.id };
});

export const deleteEvent = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('events').doc(requireId(request.data?.id, 'event id')).delete();
  return { ok: true };
});

export const approveForumPost = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('forumPosts').doc(requireId(request.data?.id, 'post id')).update({ status: 'approved', flagged: false });
  return { ok: true };
});

export const deleteForumPost = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'post id');
  await db.collection('forumPosts').doc(id).delete();
  await deleteByQuery(db.collection('forumPendingReplies').where('postId', '==', id));
  return { ok: true };
});

export const approvePendingForumReply = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const replyId = requireId(request.data?.replyId, 'reply id');
  const pendingRef = db.collection('forumPendingReplies').doc(replyId);
  await db.runTransaction(async (tx) => {
    const pendingSnap = await tx.get(pendingRef);
    if (!pendingSnap.exists) throw new HttpsError('not-found', 'Pending reply not found.');
    const pending = pendingSnap.data() ?? {};
    const postId = requireId(pending.postId, 'post id');
    const postRef = db.collection('forumPosts').doc(postId);
    const postSnap = await tx.get(postRef);
    if (!postSnap.exists) {
      tx.delete(pendingRef);
      return;
    }
    const replies = Array.isArray(postSnap.data()?.replies) ? postSnap.data()?.replies : [];
    if (replies.length >= 500) throw new HttpsError('resource-exhausted', 'This thread has reached its reply limit.');
    const reply = pending.reply;
    if (!reply || typeof reply !== 'object' || reply.id !== replyId) {
      throw new HttpsError('failed-precondition', 'Pending reply data is invalid.');
    }
    tx.update(postRef, { replies: [...replies, { ...reply, status: 'approved' }] });
    tx.delete(pendingRef);
  });
  return { ok: true };
});

export const deletePendingForumReply = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('forumPendingReplies').doc(requireId(request.data?.replyId, 'reply id')).delete();
  return { ok: true };
});

export const deleteForumReply = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const postId = requireId(request.data?.postId, 'post id');
  const replyId = requireId(request.data?.replyId, 'reply id');
  const ref = db.collection('forumPosts').doc(postId);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Post not found.');
    const replies = Array.isArray(snap.data()?.replies) ? snap.data()?.replies : [];
    tx.update(ref, { replies: replies.filter((reply: any) => reply?.id !== replyId) });
  });
  return { ok: true };
});

export const unflagForumReply = onCall(callableOptions, async (request) => {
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
  return { ok: true };
});

export const importOverlay = onCall(callableOptions, async (request) => {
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
  return { id: ref.id };
});

export const deleteOverlay = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('overlays').doc(requireId(request.data?.id, 'overlay id')).delete();
  return { ok: true };
});

export const toggleOverlayPublished = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'overlay id');
  const ref = db.collection('overlays').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Overlay not found.');
  const next = snap.data()?.published === false;
  await ref.update({ published: next });
  return { published: next };
});

export const approveOverlayUpload = onCall(callableOptions, async (request) => {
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
  return { id: overlayRef.id };
});

export const rejectOverlayUpload = onCall(callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const note = enforceLimit(sanitizeMultiline(request.data?.note), LIMITS.comment);
  await db.collection('overlayUploads').doc(requireId(request.data?.uploadId, 'overlay upload id')).update({
    status: 'rejected',
    reviewedBy: uid,
    reviewedAt: FieldValue.serverTimestamp(),
    ...(note ? { reviewNote: note } : {}),
  });
  return { ok: true };
});

export const deleteOverlayUpload = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  await db.collection('overlayUploads').doc(requireId(request.data?.uploadId, 'overlay upload id')).delete();
  return { ok: true };
});

export const toggleUserModeration = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const uid = requireId(request.data?.uid, 'user id');
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'User not found.');
  const moderated = typeof request.data?.moderated === 'boolean'
    ? request.data.moderated
    : snap.data()?.moderated !== true;
  await userRef.update({ moderated });
  return { moderated };
});

export const saveAdminUserProfile = onCall(callableOptions, async (request) => {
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
  }

  return saved;
});

export const adminAnonymizeForumPosts = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const uid = requireId(request.data?.uid, 'user id');
  const changedPosts = await anonymizeForumPosts(uid);
  const changedReports = await anonymizeForumReportsForTarget(uid);
  const changedPendingReplies = await anonymizePendingForumReplies(uid);
  return { changed: changedPosts + changedReports + changedPendingReplies };
});

export const adminDeleteUserData = onCall(callableOptions, async (request) => {
  const { uid: adminUid } = requireAdmin(request);
  const uid = requireId(request.data?.uid, 'user id');
  if (uid === adminUid) throw new HttpsError('failed-precondition', 'You cannot delete your own admin account here.');
  const userSnap = await db.collection('users').doc(uid).get();
  const email = sanitizeEmail(request.data?.email) || sanitizeEmail(userSnap.data()?.email);
  const userName = sanitizeUserName(userSnap.data()?.userName || '');
  const failures: string[] = [];

  // Fail closed before any long-running cleanup begins. Existing ID tokens
  // can remain usable briefly after Auth deletion, so content callables also
  // reject this profile state immediately.
  if (userSnap.exists) {
    try { await userSnap.ref.update({ accountStatus: 'deleting', moderated: true }); }
    catch { failures.push('account lock'); }
  }
  try { await adminAuth.deleteUser(uid); }
  catch (err: any) {
    if (err?.code !== 'auth/user-not-found') failures.push('login account');
  }

  try { await anonymizeForumPosts(uid); await anonymizeForumReportsForTarget(uid); await anonymizePendingForumReplies(uid); } catch { failures.push('forum posts'); }
  try { await deleteForumReportsForReporter(uid); } catch { failures.push('forum reports'); }
  try { await deleteByQuery(db.collection('rsvps').where('userId', '==', uid)); } catch { failures.push('RSVPs'); }
  try { await deleteUserDocuments(uid); } catch { failures.push('documents'); }
  try { if (email) await deleteByQuery(db.collection('mailingList').where('email', '==', email)); } catch { failures.push('mailing list'); }
  try { if (userName) await db.collection('userNames').doc(userName).delete(); } catch { failures.push('user name reservation'); }
  try { await db.collection('users').doc(uid).delete(); } catch { failures.push('user profile'); }

  if (failures.length) {
    throw new HttpsError('internal', `Some data could not be removed: ${failures.join(', ')}.`);
  }
  return { ok: true };
});

// Sends an admin reply back to a member who used the "Message the Team" form.
// The reply is stored on the original profileMessages document, which the
// sender is allowed to read, closing the two-way contact loop.
export const replyToProfileMessage = onCall(callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const id = requireId(request.data?.id, 'message id');
  const reply = enforceLimit(sanitizeMultiline(request.data?.reply), LIMITS.comment);
  if (!reply) throw new HttpsError('invalid-argument', 'Please enter a reply message.');
  assertCleanText('Reply', reply);

  const ref = db.collection('profileMessages').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Message not found.');

  const adminProfile = (await db.collection('users').doc(uid).get()).data() ?? {};
  const adminName = enforceLimit(sanitizeText(adminProfile.name || 'Team'), LIMITS.name) || 'Team';

  await ref.update({
    adminReply: reply,
    adminReplyBy: uid,
    adminReplyByName: adminName,
    adminReplyAt: FieldValue.serverTimestamp(),
    status: 'replied',
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, status: 'replied' };
});

export const saveSiteContent = onCall(callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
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
    updatedBy: uid,
  }, { merge: true });

  if (oldPath && oldPath !== newPath) await deleteStorageFile(oldPath);
  return { ok: true };
});
