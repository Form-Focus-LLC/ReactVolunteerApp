import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAdmin, requireAuth } from '../lib/guards';
import { db, adminStorage } from '../lib/firebaseAdmin';
import { detectMalicious, enforceLimit, LIMITS, sanitizeMultiline, sanitizeText } from '../shared';

const PUBLIC_DOCUMENT_LIMIT = 100;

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

function assertOwnedDocumentPath(path: string, uid: string): void {
  if (!path.startsWith(`documents/${uid}/`)) {
    throw new HttpsError('permission-denied', 'Document path is not owned by this account.');
  }
}

function publicDocumentProjection(
  id: string,
  data: FirebaseFirestore.DocumentData,
): Record<string, unknown> | null {
  const ownerId = typeof data.userId === 'string' ? data.userId : '';
  const storagePath = cleanStoragePath(data.storagePath);
  const thumbnailPath = cleanStoragePath(data.thumbnailPath);
  if (
    data.published !== true
    || data.status !== 'approved'
    || data.visibility !== 'public'
    || !ownerId
    || !storagePath.startsWith(`documents/${ownerId}/`)
    || (thumbnailPath && !thumbnailPath.startsWith(`documents/${ownerId}/`))
  ) {
    return null;
  }

  const type = ['PDF', 'PNG', 'JPG'].includes(data.type) ? data.type : 'PDF';
  return {
    id,
    title: enforceLimit(sanitizeText(data.title), LIMITS.name),
    notes: enforceLimit(sanitizeMultiline(data.notes), LIMITS.comment),
    name: sanitizeText(data.name).slice(0, 100),
    type,
    size: sanitizeText(data.size).slice(0, 40),
    storagePath,
    thumbnailPath,
  };
}

function documentType(contentType: unknown): 'PDF' | 'PNG' | 'JPG' {
  const type = String(contentType || '').toLowerCase();
  if (type.includes('pdf')) return 'PDF';
  if (type.includes('png')) return 'PNG';
  return 'JPG';
}

// Public document records contain uploader identity and therefore cannot be
// read directly from Firestore. Return only the fields needed by the public UI
// and re-check publication state and trusted Storage paths server-side.
export const listPublicDocuments = onCall(callableOptions, async () => {
  const snap = await db.collection('documents')
    .where('published', '==', true)
    .limit(PUBLIC_DOCUMENT_LIMIT)
    .get();
  const documents = snap.docs
    .map(doc => publicDocumentProjection(doc.id, doc.data()))
    .filter((doc): doc is Record<string, unknown> => doc !== null);
  return { documents };
});

async function updatePublishedMetadata(path: unknown, published: boolean): Promise<void> {
  const cleanPath = cleanStoragePath(path);
  if (!cleanPath) return;
  await adminStorage.bucket().file(cleanPath).setMetadata({
    metadata: { published: published ? 'true' : 'false' },
  }).catch(() => {});
}

async function deleteStorageFile(path: unknown): Promise<void> {
  const cleanPath = cleanStoragePath(path);
  if (!cleanPath) return;
  await adminStorage.bucket().file(cleanPath).delete().catch(() => {});
}

export const createDocumentRecord = onCall(callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  const data = request.data ?? {};

  const storagePath = cleanStoragePath(data.storagePath);
  if (!storagePath) throw new HttpsError('invalid-argument', 'Missing uploaded document path.');
  assertOwnedDocumentPath(storagePath, uid);

  const thumbnailPath = cleanStoragePath(data.thumbnailPath);
  if (thumbnailPath) assertOwnedDocumentPath(thumbnailPath, uid);

  const cleanTitle = enforceLimit(sanitizeText(data.title), LIMITS.name) || sanitizeText(data.name) || 'Untitled';
  const cleanNotes = enforceLimit(sanitizeMultiline(data.notes), LIMITS.comment);
  for (const value of [cleanTitle, cleanNotes]) {
    const check = detectMalicious(value);
    if (check.blocked) throw new HttpsError('invalid-argument', `Invalid document content: ${check.reason}`);
  }

  const userData = (await db.collection('users').doc(uid).get()).data() ?? {};
  const record = {
    userId: uid,
    userName: userData.name || '',
    userEmail: userData.email || request.auth?.token.email || '',
    title: cleanTitle,
    notes: cleanNotes,
    name: sanitizeText(data.name).slice(0, 100),
    type: documentType(data.contentType),
    size: sanitizeText(data.size).slice(0, 40),
    visibility: data.visibility === 'public' ? 'public' : 'private',
    published: false,
    uploadDate: FieldValue.serverTimestamp(),
    status: 'pending',
    storageUrl: String(data.storageUrl || '').slice(0, 1000),
    storagePath,
    thumbnailUrl: String(data.thumbnailUrl || '').slice(0, 1000),
    thumbnailPath,
  };

  const ref = await db.collection('documents').add(record);
  return { id: ref.id };
});

export const createAdminDocumentRecord = onCall(callableOptions, async (request) => {
  const { uid } = requireAdmin(request);
  const data = request.data ?? {};

  const storagePath = cleanStoragePath(data.storagePath);
  if (!storagePath) throw new HttpsError('invalid-argument', 'Missing uploaded document path.');
  assertOwnedDocumentPath(storagePath, uid);

  const thumbnailPath = cleanStoragePath(data.thumbnailPath);
  if (thumbnailPath) assertOwnedDocumentPath(thumbnailPath, uid);

  const publish = data.publish === true;
  const cleanTitle = enforceLimit(sanitizeText(data.title), LIMITS.name) || sanitizeText(data.name) || 'Untitled';
  const cleanNotes = enforceLimit(sanitizeMultiline(data.notes), LIMITS.comment);
  for (const value of [cleanTitle, cleanNotes]) {
    const check = detectMalicious(value);
    if (check.blocked) throw new HttpsError('invalid-argument', `Invalid document content: ${check.reason}`);
  }

  const userData = (await db.collection('users').doc(uid).get()).data() ?? {};
  const ref = await db.collection('documents').add({
    userId: uid,
    userName: userData.name || '',
    userEmail: userData.email || request.auth?.token.email || '',
    title: cleanTitle,
    notes: cleanNotes,
    name: sanitizeText(data.name).slice(0, 100),
    type: documentType(data.contentType),
    size: sanitizeText(data.size).slice(0, 40),
    visibility: 'public',
    published: publish,
    uploadDate: FieldValue.serverTimestamp(),
    status: 'approved',
    storageUrl: String(data.storageUrl || '').slice(0, 1000),
    storagePath,
    thumbnailUrl: String(data.thumbnailUrl || '').slice(0, 1000),
    thumbnailPath,
    uploadedByAdmin: true,
  });
  return { id: ref.id };
});

export const setDocumentStatus = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'document id');
  const status = request.data?.status;
  if (status !== 'approved' && status !== 'rejected') {
    throw new HttpsError('invalid-argument', 'Invalid document status.');
  }

  const ref = db.collection('documents').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Document not found.');
  const data = snap.data() ?? {};

  if (status === 'rejected') {
    // A rejection must never leave a document publicly visible. Force it
    // unpublished in Firestore AND in Storage so a status:rejected +
    // published:true combination can never slip through.
    await Promise.all([
      updatePublishedMetadata(data.storagePath, false),
      updatePublishedMetadata(data.thumbnailPath, false),
    ]);
    await ref.update({ status: 'rejected', published: false });
    return { ok: true, status: 'rejected', published: false };
  }

  await ref.update({ status: 'approved' });
  return { ok: true, status: 'approved', published: data.published === true };
});

export const toggleDocumentPublished = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'document id');
  const ref = db.collection('documents').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Document not found.');
  const data = snap.data() ?? {};
  const next = data.published !== true;

  if (next) {
    // Publishing is only ever allowed for approved, public documents. This
    // guards against publishing rejected/pending or private uploads even if a
    // stale client sends the request.
    if (data.status !== 'approved') {
      throw new HttpsError('failed-precondition', 'Only approved documents can be published.');
    }
    if (data.visibility !== 'public') {
      throw new HttpsError('failed-precondition', 'Only public documents can be published.');
    }
  }

  await Promise.all([
    updatePublishedMetadata(data.storagePath, next),
    updatePublishedMetadata(data.thumbnailPath, next),
  ]);
  await ref.update({ published: next });
  return { published: next };
});

export const deleteDocumentRecord = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'document id');
  const ref = db.collection('documents').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return { ok: true };
  const data = snap.data() ?? {};
  await Promise.all([
    deleteStorageFile(data.storagePath),
    deleteStorageFile(data.thumbnailPath),
  ]);
  await ref.delete();
  return { ok: true };
});

// Lets a signed-in member permanently remove one of their own documents,
// regardless of its moderation status (pending, approved, or published).
// Runs with trusted Admin credentials so the Storage objects are always
// cleaned up alongside the Firestore record.
export const deleteOwnDocument = onCall(callableOptions, async (request) => {
  const { uid } = requireAuth(request);
  const id = requireId(request.data?.id, 'document id');
  const ref = db.collection('documents').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return { ok: true, id };
  const data = snap.data() ?? {};
  if (data.userId !== uid) {
    throw new HttpsError('permission-denied', 'You can only delete your own documents.');
  }
  await Promise.all([
    deleteStorageFile(data.storagePath),
    deleteStorageFile(data.thumbnailPath),
  ]);
  await ref.delete();
  return { ok: true, id };
});
