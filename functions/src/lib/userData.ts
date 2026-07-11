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
  const snap = await db.collection('documents').where('userId', '==', uid).get();
  const bucket = adminStorage.bucket();
  for (const d of snap.docs) {
    const data = d.data();
    if (data.storagePath) await bucket.file(data.storagePath).delete().catch(() => {});
    if (data.thumbnailPath) await bucket.file(data.thumbnailPath).delete().catch(() => {});
    await d.ref.delete();
  }
}
