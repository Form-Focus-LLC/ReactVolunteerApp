import {
  collection, doc, deleteDoc, getDocs, query, where, updateDoc,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { db, storage } from '../firebase';
import { logError } from '../utils/logError';
import { CleanupPartialError } from './accountErrors';

/**
 * Best-effort removal of a user's Firestore data and Storage files.
 * Continues through individual failures and reports them at the end.
 */
export async function cleanupUserData(uid: string, email: string): Promise<void> {
  const failures: string[] = [];

  // 1. Anonymize the user's forum posts (preserves conversation context).
  try {
    const postSnap = await getDocs(query(collection(db, 'forumPosts'), where('authorId', '==', uid)));
    for (const d of postSnap.docs) {
      const data = d.data();
      const update: Record<string, any> = {
        author: '[Deleted User]',
        authorId: 'deleted',
      };
      // Also anonymize the user's replies within their own posts.
      if (Array.isArray(data.replies)) {
        update.replies = data.replies.map((r: any) =>
          r.authorId === uid
            ? { ...r, author: '[Deleted User]', authorId: 'deleted' }
            : r
        );
      }
      await updateDoc(d.ref, update);
    }
  } catch (err) {
    logError(err, 'cleanup-forumPosts', { uid });
    failures.push('forum posts');
  }

  // 2. Delete RSVPs.
  try {
    const rsvpSnap = await getDocs(query(collection(db, 'rsvps'), where('userId', '==', uid)));
    for (const d of rsvpSnap.docs) await deleteDoc(d.ref);
  } catch (err) {
    logError(err, 'cleanup-rsvps', { uid });
    failures.push('RSVPs');
  }

  // 3. Delete uploaded documents and their Storage files.
  try {
    const docSnap = await getDocs(query(collection(db, 'documents'), where('userId', '==', uid)));
    for (const d of docSnap.docs) {
      const data = d.data();
      if (data.storagePath) {
        try { await deleteObject(ref(storage, data.storagePath)); } catch { /* file may already be gone */ }
      }
      if (data.thumbnailPath) {
        try { await deleteObject(ref(storage, data.thumbnailPath)); } catch { /* file may already be gone */ }
      }
      await deleteDoc(d.ref);
    }
  } catch (err) {
    logError(err, 'cleanup-documents', { uid });
    failures.push('documents');
  }

  // 4. Remove from mailing list (match by email).
  try {
    if (email) {
      const mailSnap = await getDocs(query(collection(db, 'mailingList'), where('email', '==', email.toLowerCase())));
      for (const d of mailSnap.docs) await deleteDoc(d.ref);
    }
  } catch (err) {
    logError(err, 'cleanup-mailingList', { uid });
    failures.push('mailing list');
  }

  // 5. Delete the user profile document (last, so other queries still work above).
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    logError(err, 'cleanup-userDoc', { uid });
    failures.push('user profile');
  }

  if (failures.length > 0) {
    throw new CleanupPartialError(failures);
  }
}