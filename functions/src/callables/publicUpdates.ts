import { randomUUID } from 'node:crypto';
import { FieldPath } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { observedOnCall } from '../lib/operationalError';
import { db } from '../lib/firebaseAdmin';
import { callableOptions } from '../lib/options';
import { requireAdmin } from '../lib/guards';
import { recordAdminAction } from '../lib/adminAudit';
import { newsletterContent } from '../lib/brevoCampaigns';

const updates = () => db.collection('publicUpdates');
const pageSize = 8;
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validPostId = (value: unknown): value is string => typeof value === 'string' && /^(?:newsletter-[A-Za-z0-9_-]{1,128}|announcement-[a-f0-9-]{36})$/.test(value);

export const listPublicUpdates = observedOnCall('listPublicUpdates', 'functions/src/callables/publicUpdates.ts', callableOptions, async request => {
  const cursor = request.data?.cursor;
  if (cursor != null && (!validId(cursor.id) || typeof cursor.publishedAt !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cursor.publishedAt)
    || !Number.isFinite(Date.parse(cursor.publishedAt)))) {
    throw new HttpsError('invalid-argument', 'Invalid updates page.');
  }
  let query = updates().where('visible', '==', true)
    .orderBy('publishedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (cursor) query = query.startAfter(cursor.publishedAt, cursor.id);
  const page = await query.limit(pageSize + 1).get();
  const docs = page.docs.slice(0, pageSize);
  const last = docs.at(-1);
  return {
    items: docs.map(doc => {
      const data = doc.data();
      return { id: doc.id, kind: data.kind, title: data.title, body: data.body,
        previewText: data.previewText || '', publishedAt: data.publishedAt };
    }),
    nextCursor: page.size > pageSize && last
      ? { id: last.id, publishedAt: last.data().publishedAt } : null,
  };
});

export const publishAnnouncement = observedOnCall('publishAnnouncement', 'functions/src/callables/publicUpdates.ts', callableOptions, async request => {
  requireAdmin(request);
  const id = request.data?.requestId;
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new HttpsError('invalid-argument', 'Invalid publication request.');
  const content = newsletterContent({ subject: request.data?.title, body: request.data?.body });
  if (content.body.length > 5000) throw new HttpsError('invalid-argument', 'Announcements must be 5,000 characters or shorter.');
  const ref = updates().doc(`announcement-${id}`);
  await db.runTransaction(async tx => {
    const old = await tx.get(ref);
    if (old.exists) {
      if (old.data()?.kind !== 'announcement' || old.data()?.title !== content.subject || old.data()?.body !== content.body) {
        throw new HttpsError('failed-precondition', 'This publication request was already used.');
      }
      return;
    }
    tx.create(ref, { kind: 'announcement', title: content.subject, body: content.body,
      previewText: '', publishedAt: new Date().toISOString(), visible: true });
  });
  await recordAdminAction(request, { action: 'public-update.publish', summary: 'Published announcement', resourceType: 'public-update', resourceId: ref.id });
  return { id: ref.id };
});

export const publishNewsletterToSite = observedOnCall('publishNewsletterToSite', 'functions/src/callables/publicUpdates.ts', callableOptions, async request => {
  requireAdmin(request);
  const attemptId = request.data?.attemptId;
  if (!validId(attemptId)) throw new HttpsError('invalid-argument', 'Invalid newsletter history ID.');
  const ref = updates().doc(`newsletter-${attemptId}`);
  await db.runTransaction(async tx => {
    const [attempt, existing] = await Promise.all([tx.get(db.doc(`newsletterSendAttempts/${attemptId}`)), tx.get(ref)]);
    if (!attempt.exists || attempt.data()?.status !== 'accepted') {
      throw new HttpsError('failed-precondition', 'Only a confirmed subscriber newsletter can be posted.');
    }
    const content = newsletterContent(attempt.data()?.content);
    const post = { kind: 'newsletter', title: content.subject, body: content.body,
      previewText: content.previewText || '', newsletterAttemptId: attemptId,
      publishedAt: new Date().toISOString(), visible: true };
    if (existing.exists) {
      if (existing.data()?.kind !== 'newsletter' || existing.data()?.newsletterAttemptId !== attemptId) {
        throw new HttpsError('failed-precondition', 'This publication ID is already in use.');
      }
      if (!existing.data()?.visible) tx.update(ref, post);
    } else tx.create(ref, post);
  });
  await recordAdminAction(request, { action: 'public-update.publish-newsletter', summary: 'Posted subscriber newsletter to public site', resourceType: 'public-update', resourceId: ref.id });
  return { id: ref.id };
});

export const unpublishPublicUpdate = observedOnCall('unpublishPublicUpdate', 'functions/src/callables/publicUpdates.ts', callableOptions, async request => {
  requireAdmin(request);
  const id = request.data?.id;
  if (!validPostId(id)) throw new HttpsError('invalid-argument', 'Invalid public update ID.');
  const ref = updates().doc(id);
  await db.runTransaction(async tx => {
    const post = await tx.get(ref);
    if (!post.exists) throw new HttpsError('not-found', 'Update not found.');
    if (post.data()?.visible) tx.update(ref, { visible: false });
  });
  await recordAdminAction(request, { action: 'public-update.unpublish', summary: 'Removed update from public site', resourceType: 'public-update', resourceId: id });
  return { ok: true };
});
