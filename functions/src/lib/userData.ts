import type { Query } from 'firebase-admin/firestore';
import { db, adminStorage } from './firebaseAdmin';

const DELETED_AUTHOR = '[Deleted User]';
const DELETED_AUTHOR_ID = 'deleted';
const DELETED_USER_NAME = 'deleted-user';

export async function anonymizeForumPosts(uid: string): Promise<number> {
  const snap = await db.collection('forumPosts').get();
  const batch = db.batch();
  let writes = 0;

  snap.forEach((docSnap) => {
    const post = docSnap.data();
    const update: Record<string, unknown> = {};
    let changed = false;

    if (post.authorId === uid) {
      update.author = DELETED_AUTHOR;
      update.authorId = DELETED_AUTHOR_ID;
      update.authorUserName = DELETED_USER_NAME;
      changed = true;
    }
    if (Array.isArray(post.replies)) {
      let replyChanged = false;
      const replies = post.replies.map((r: any) => {
        if (r?.authorId !== uid) return r;
        replyChanged = true;
        return { ...r, author: DELETED_AUTHOR, authorId: DELETED_AUTHOR_ID, authorUserName: DELETED_USER_NAME };
      });
      if (replyChanged) { update.replies = replies; changed = true; }
    }
    if (changed) { batch.update(docSnap.ref, update); writes++; }
  });

  if (writes) await batch.commit();
  return writes;
}

export async function anonymizeForumReportsForTarget(uid: string): Promise<number> {
  const snap = await db.collection('forumReports').where('targetAuthorId', '==', uid).get();
  if (snap.empty) return 0;
  const batch = db.batch();
  snap.forEach((d) => batch.update(d.ref, {
    targetAuthorName: DELETED_AUTHOR,
    targetAuthorId: DELETED_AUTHOR_ID,
    targetAuthorUserName: DELETED_USER_NAME,
  }));
  await batch.commit();
  return snap.size;
}

export async function anonymizePendingForumReplies(uid: string): Promise<number> {
  const snap = await db.collection('forumPendingReplies').where('authorId', '==', uid).get();
  if (snap.empty) return 0;
  const batch = db.batch();
  snap.forEach((d) => batch.update(d.ref, {
    authorId: DELETED_AUTHOR_ID,
    'reply.author': DELETED_AUTHOR,
    'reply.authorId': DELETED_AUTHOR_ID,
    'reply.authorUserName': DELETED_USER_NAME,
  }));
  await batch.commit();
  return snap.size;
}

export async function deleteForumReportsForReporter(uid: string): Promise<void> {
  await deleteByQuery(db.collection('forumReports').where('reporterId', '==', uid));
}

export async function deleteByQuery(q: Query): Promise<void> {
  const snap = await q.get();
  if (snap.empty) return;
  const batch = db.batch();
  snap.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

export async function deleteUserDocuments(uid: string): Promise<void> {
  const [snap, tickets] = await Promise.all([
    db.collection('documents').where('userId', '==', uid).get(),
    db.collection('documentUploadTickets').where('userId', '==', uid).get(),
  ]);
  const bucket = adminStorage.bucket();
  const paths = new Set<string>();
  for (const doc of [...snap.docs, ...tickets.docs]) {
    const data = doc.data();
    if (typeof data.storagePath === 'string' && data.storagePath) paths.add(data.storagePath);
    if (typeof data.thumbnailPath === 'string' && data.thumbnailPath) paths.add(data.thumbnailPath);
  }
  for (const path of paths) {
    try { await bucket.file(path).delete(); }
    catch (err: any) { if (err?.code !== 404) throw err; }
  }
  for (const doc of snap.docs) await doc.ref.delete();
  for (const ticket of tickets.docs) await ticket.ref.delete();
  await db.collection('documentUploadQuotas').doc(uid).delete();
}
