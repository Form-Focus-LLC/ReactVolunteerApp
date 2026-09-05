import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAdmin, clientIp } from '../lib/guards';
import { enforceRateLimit } from '../lib/rateLimiter';
import { db } from '../lib/firebaseAdmin';
import {
  sanitizePollForm,
  detectMalicious,
} from '../shared';

function requireId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpsError('invalid-argument', `Missing ${label}.`);
  }
  return value.trim();
}

function resolveVoterUid(request: any, visitorId?: string): { uid: string; isAuthenticated: boolean } {
  if (request.auth?.uid) {
    return { uid: request.auth.uid, isAuthenticated: true };
  }
  const cleanVisitor = typeof visitorId === 'string' && visitorId.trim()
    ? visitorId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
    : '';
  const ip = clientIp(request).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 64);
  const uid = cleanVisitor ? `anon_${cleanVisitor}` : `ip_${ip}`;
  return { uid, isAuthenticated: false };
}

export const savePoll = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const clean = sanitizePollForm(request.data ?? {});
  if (!clean.title) {
    throw new HttpsError('invalid-argument', 'Please enter a poll question/title.');
  }
  if (clean.options.length < 2 || clean.options.length > 15) {
    throw new HttpsError('invalid-argument', 'Polls must have between 2 and 15 options.');
  }

  for (const [label, val] of [
    ['Title', clean.title],
    ['Description', clean.description],
    ['Notes', clean.notes],
    ...clean.options.map((opt: { id: string; text: string }, i: number) => [`Option ${i + 1}`, opt.text] as [string, string]),
  ]) {
    const check = detectMalicious(val);
    if (check.blocked) {
      throw new HttpsError('invalid-argument', `${label} blocked: ${check.reason}`);
    }
  }

  const pollId = typeof request.data?.id === 'string' && request.data.id ? request.data.id : null;
  if (pollId) {
    await db.collection('polls').doc(pollId).set({
      ...clean,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { id: pollId };
  }

  const initialOptionVotes: Record<string, number> = {};
  for (const opt of clean.options) {
    initialOptionVotes[opt.id] = 0;
  }

  const ref = await db.collection('polls').add({
    ...clean,
    totalVotes: 0,
    optionVotes: initialOptionVotes,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { id: ref.id };
});

export const setPollStatus = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'poll id');
  const validStatuses = ['draft', 'published', 'closed', 'archived'];
  const status = typeof request.data?.status === 'string' ? request.data.status.trim().toLowerCase() : '';
  if (!validStatuses.includes(status)) {
    throw new HttpsError('invalid-argument', 'Invalid poll status.');
  }

  await db.collection('polls').doc(id).update({
    status,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, status };
});

export const deletePoll = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'poll id');

  const votes = await db.collection('pollVotes').where('pollId', '==', id).get();
  const batch = db.batch();
  for (const doc of votes.docs) {
    batch.delete(doc.ref);
  }
  batch.delete(db.collection('polls').doc(id));
  await batch.commit();

  return { ok: true };
});

export const castPollVote = onCall(callableOptions, async (request) => {
  const { pollId, optionId, visitorId } = request.data ?? {};
  if (typeof pollId !== 'string' || !pollId) throw new HttpsError('invalid-argument', 'Missing poll id.');
  if (typeof optionId !== 'string' || !optionId) throw new HttpsError('invalid-argument', 'Missing option id.');

  const { uid, isAuthenticated } = resolveVoterUid(request, visitorId);
  await enforceRateLimit({ key: `pollVote:${uid}`, max: 30, windowSeconds: 3600 });

  const pollRef = db.collection('polls').doc(pollId);
  const voteDocId = `${pollId}_${uid}`;
  const voteRef = db.collection('pollVotes').doc(voteDocId);

  const result = await db.runTransaction(async (tx) => {
    const pollSnap = await tx.get(pollRef);
    if (!pollSnap.exists) {
      throw new HttpsError('not-found', 'Poll not found.');
    }

    const poll = pollSnap.data()!;
    // 1. Server-side open/close validation
    if (poll.status !== 'published') {
      throw new HttpsError('failed-precondition', 'This poll is not currently open for voting.');
    }
    const now = Date.now();
    if (poll.opensAt) {
      const openTime = new Date(poll.opensAt).getTime();
      if (!isNaN(openTime) && now < openTime) {
        throw new HttpsError('failed-precondition', 'This poll has not opened yet.');
      }
    }
    if (poll.closesAt) {
      const closeTime = new Date(poll.closesAt).getTime();
      if (!isNaN(closeTime) && now > closeTime) {
        throw new HttpsError('failed-precondition', 'This poll has closed.');
      }
    }

    // 2. Audience validation
    const audience = poll.targetAudience || 'both';
    if (audience === 'users' && !isAuthenticated) {
      throw new HttpsError('unauthenticated', 'You must be signed in to vote in this poll.');
    }
    if (audience === 'non-users' && isAuthenticated) {
      throw new HttpsError('permission-denied', 'This poll is for non-registered visitors only.');
    }

    // 3. Option validation
    const validOptions = Array.isArray(poll.options) ? poll.options : [];
    const matchedOption = validOptions.find((opt: any) => opt?.id === optionId);
    if (!matchedOption) {
      throw new HttpsError('invalid-argument', 'Invalid poll option.');
    }

    // 4. Duplicate vote / vote modification check
    const voteSnap = await tx.get(voteRef);
    if (voteSnap.exists) {
      if (poll.allowVoteChange !== true) {
        throw new HttpsError('already-exists', 'You have already voted in this poll.');
      }
      const prevOptionId = voteSnap.data()?.optionId;
      if (prevOptionId === optionId) {
        return { ok: true, votedOptionId: optionId, changed: false };
      }
      // Update vote record
      tx.update(voteRef, {
        optionId,
        updatedAt: FieldValue.serverTimestamp(),
      });
      // Adjust counter manipulations transactionally
      const updates: Record<string, any> = {
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (prevOptionId) {
        updates[`optionVotes.${prevOptionId}`] = FieldValue.increment(-1);
      }
      updates[`optionVotes.${optionId}`] = FieldValue.increment(1);
      tx.update(pollRef, updates);
      return { ok: true, votedOptionId: optionId, changed: true };
    }

    // First time vote
    tx.set(voteRef, {
      pollId,
      userId: uid,
      optionId,
      isAnonymous: poll.isAnonymous !== false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.update(pollRef, {
      totalVotes: FieldValue.increment(1),
      [`optionVotes.${optionId}`]: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { ok: true, votedOptionId: optionId, changed: false };
  });

  return result;
});

export const getPollResults = onCall(callableOptions, async (request) => {
  const { pollId, visitorId } = request.data ?? {};
  if (typeof pollId !== 'string' || !pollId) throw new HttpsError('invalid-argument', 'Missing poll id.');

  const { uid, isAuthenticated } = resolveVoterUid(request, visitorId);
  const isAdmin = request.auth?.token?.admin === true;

  const pollSnap = await db.collection('polls').doc(pollId).get();
  if (!pollSnap.exists) {
    throw new HttpsError('not-found', 'Poll not found.');
  }

  const poll = pollSnap.data()!;
  const voteDocId = `${pollId}_${uid}`;
  const voteSnap = await db.collection('pollVotes').doc(voteDocId).get();
  const hasVoted = voteSnap.exists;
  const votedOptionId = hasVoted ? (voteSnap.data()?.optionId ?? null) : null;

  // Determine result visibility
  const visibility = poll.resultVisibility || 'after_voting';
  const now = Date.now();
  const isClosed = poll.status === 'closed' || (poll.closesAt && new Date(poll.closesAt).getTime() < now);

  let canViewResults = false;
  if (isAdmin) {
    canViewResults = true;
  } else if (visibility === 'always' || visibility === 'public') {
    canViewResults = true;
  } else if (visibility === 'after_voting') {
    canViewResults = hasVoted || isClosed;
  } else if (visibility === 'after_closing') {
    canViewResults = isClosed;
  } else if (visibility === 'users_only') {
    canViewResults = isAuthenticated && (hasVoted || isClosed);
  }

  return {
    pollId,
    canViewResults,
    hasVoted,
    votedOptionId,
    totalVotes: canViewResults ? (poll.totalVotes || 0) : null,
    optionVotes: canViewResults ? (poll.optionVotes || {}) : null,
  };
});
