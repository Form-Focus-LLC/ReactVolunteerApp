import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, auth } from '../firebase';

// Never throw from the logger — it must be safe to call from anywhere,
// including error handlers and the error boundary.
export async function logError(error, context = 'unknown', extra = {}) {
  // Always log to console first so you see it locally even if Firestore write fails
  console.error(`[${context}]`, error);

  try {
    await addDoc(collection(db, 'errorLogs'), {
      context: String(context).slice(0, 100),
      message: String(error?.message || error || 'Unknown error').slice(0, 1000),
      stack:   String(error?.stack || '').slice(0, 4000),
      url:     typeof window !== 'undefined' ? window.location.href : '',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      uid:     auth.currentUser?.uid || null,
      extra,
      createdAt: serverTimestamp(),
    });
  } catch (e) {
    console.warn('Failed to log error remotely', e);
  }
}