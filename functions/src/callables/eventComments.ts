import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAuth, requireAdmin } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import {
  sanitizeEventComment,
  detectMalicious,
  sanitizeMultiline,
  enforceLimit,
  LIMITS,
} from '../shared';

function requireId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpsError('invalid-argument', `Missing ${label}.`);
  }
  return value.trim();
}

export const submitEventComment = onCall(callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  await enforceRateLimit({ key: `eventComment:${uid}`, max: 30, windowSeconds: 3600 });

  const eventId = requireId(request.data?.eventId, 'event id');
  const eventSnap = await db.collection('events').doc(eventId).get();
  if (!eventSnap.exists) {
    throw new HttpsError('not-found', 'Event not found.');
  }

  const clean = sanitizeEventComment(request.data ?? {});
  if (!clean.text) {
    throw new HttpsError('invalid-argument', 'Comment cannot be empty.');
  }
  const check = detectMalicious(clean.text);
  if (check.blocked) {
    throw new HttpsError('invalid-argument', `Comment blocked: ${check.reason}`);
  }

  const userData = (await db.collection('users').doc(uid).get()).data() ?? {};
  const moderated = userData.moderated === true;
  const status = moderated ? 'pending' : 'approved';

  const ref = await db.collection('eventComments').add({
    eventId,
    userId: uid,
    author: userData.name || '',
    authorUserName: userData.userName || '',
    isAnonymous: clean.isAnonymous,
    text: clean.text,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: null,
    isEdited: false,
    flagged: false,
    status,
  });

  return { id: ref.id, status };
});

export const editEventComment = onCall(callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);
  await enforceRateLimit({ key: `editComment:${uid}`, max: 30, windowSeconds: 3600 });

  const commentId = requireId(request.data?.commentId, 'comment id');
  const clean = sanitizeEventComment(request.data ?? {});
  if (!clean.text) {
    throw new HttpsError('invalid-argument', 'Comment cannot be empty.');
  }
  const check = detectMalicious(clean.text);
  if (check.blocked) {
    throw new HttpsError('invalid-argument', `Comment blocked: ${check.reason}`);
  }

  const ref = db.collection('eventComments').doc(commentId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Comment not found.');
  }

  const data = snap.data() ?? {};
  const isAdmin = token.admin === true;
  if (data.userId !== uid && !isAdmin) {
    throw new HttpsError('permission-denied', 'You can only edit your own comments.');
  }

  await ref.update({
    text: clean.text,
    isAnonymous: typeof request.data?.isAnonymous === 'boolean' ? request.data.isAnonymous : data.isAnonymous,
    isEdited: true,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return { ok: true };
});

export const deleteEventComment = onCall(callableOptions, async (request) => {
  const { uid, token } = requireAuth(request);
  const commentId = requireId(request.data?.commentId, 'comment id');

  const ref = db.collection('eventComments').doc(commentId);
  const snap = await ref.get();
  if (!snap.exists) {
    return { ok: true };
  }

  const data = snap.data() ?? {};
  const isAdmin = token.admin === true;
  if (data.userId !== uid && !isAdmin) {
    throw new HttpsError('permission-denied', 'You can only delete your own comments.');
  }

  await ref.delete();
  return { ok: true };
});

export const flagEventComment = onCall(callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  await enforceRateLimit({ key: `flagComment:${uid}`, max: 20, windowSeconds: 3600 });

  const commentId = requireId(request.data?.commentId, 'comment id');
  const reason = typeof request.data?.reason === 'string' ? request.data.reason.trim().toLowerCase() : 'other';
  const details = enforceLimit(sanitizeMultiline(request.data?.details), LIMITS.comment);
  if (!details) {
    throw new HttpsError('invalid-argument', 'Please describe why you are reporting this comment.');
  }
  const check = detectMalicious(details);
  if (check.blocked) {
    throw new HttpsError('invalid-argument', `Report blocked: ${check.reason}`);
  }

  const ref = db.collection('eventComments').doc(commentId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Comment not found.');
  }

  const data = snap.data() ?? {};
  if (data.userId === uid) {
    throw new HttpsError('failed-precondition', 'You cannot report your own comment.');
  }

  const reporterSnap = await db.collection('users').doc(uid).get();
  const reporter = reporterSnap.data() ?? {};

  await db.collection('forumReports').add({
    targetType: 'eventComment',
    commentId,
    eventId: data.eventId || '',
    excerpt: data.text ? data.text.slice(0, 240) : '',
    targetAuthorId: data.userId || '',
    targetAuthorName: data.author || '',
    targetAuthorUserName: data.authorUserName || '',
    reporterId: uid,
    reporterName: reporter.name || '',
    reporterUserName: reporter.userName || '',
    reporterEmail: reporter.email || '',
    reason,
    details,
    status: 'new',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  await ref.update({ flagged: true });
  return { ok: true };
});

export const getEventComments = onCall(callableOptions, async (request) => {
  const eventId = requireId(request.data?.eventId, 'event id');
  const limitCount = Math.min(Math.max(Number(request.data?.limit) || 20, 1), 50);
  const startAfterId = typeof request.data?.startAfterId === 'string' ? request.data.startAfterId.trim() : null;

  const isAdmin = request.auth?.token?.admin === true;
  const currentUid = request.auth?.uid || null;

  let q = db.collection('eventComments')
    .where('eventId', '==', eventId);

  if (!isAdmin) {
    q = q.where('status', '==', 'approved');
  }

  q = q.orderBy('createdAt', 'asc').limit(limitCount + 1);

  if (startAfterId) {
    const startDoc = await db.collection('eventComments').doc(startAfterId).get();
    if (startDoc.exists) {
      q = q.startAfter(startDoc);
    }
  }

  const snapshot = await q.get();
  const docs = snapshot.docs;
  const hasMore = docs.length > limitCount;
  const resultDocs = hasMore ? docs.slice(0, limitCount) : docs;

  const comments = resultDocs.map(doc => {
    const data = doc.data();
    const isOwner = !!(currentUid && data.userId === currentUid);
    const createdAt = data.createdAt?.toDate?.()?.toISOString() || null;
    const updatedAt = data.updatedAt?.toDate?.()?.toISOString() || null;

    let displayAuthor = data.author || 'Anonymous';
    let displayUserName = data.authorUserName || '';
    let authorUserId = data.userId;

    if (data.isAnonymous && !isAdmin) {
      if (isOwner) {
        displayAuthor = 'You (Anonymous)';
        displayUserName = '';
      } else {
        displayAuthor = 'Anonymous Member';
        displayUserName = '';
        authorUserId = '';
      }
    }

    return {
      id: doc.id,
      eventId: data.eventId,
      userId: authorUserId,
      author: displayAuthor,
      authorUserName: displayUserName,
      isAnonymous: data.isAnonymous === true,
      text: data.text,
      createdAt,
      updatedAt,
      isEdited: data.isEdited === true,
      flagged: data.flagged === true,
      status: data.status,
      isOwner: isOwner || isAdmin,
      realAuthor: isAdmin ? {
        name: data.author,
        userName: data.authorUserName,
        userId: data.userId,
      } : undefined,
    };
  });

  return {
    comments,
    hasMore,
    nextCursor: resultDocs.length ? resultDocs[resultDocs.length - 1].id : null,
  };
});
