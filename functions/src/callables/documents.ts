import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { callableOptions } from '../lib/options';
import { requireAdmin, requireAuth } from '../lib/guards';
import { db, adminStorage } from '../lib/firebaseAdmin';
import { detectMalicious, enforceLimit, LIMITS, sanitizeMultiline, sanitizeText } from '../shared';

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

function documentType(contentType: unknown): 'PDF' | 'PNG' | 'JPG' {
  const type = String(contentType || '').toLowerCase();
  if (type.includes('pdf')) return 'PDF';
  if (type.includes('png')) return 'PNG';
  return 'JPG';
}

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
  await db.collection('documents').doc(id).update({ status });
  return { ok: true };
});

export const toggleDocumentPublished = onCall(callableOptions, async (request) => {
  requireAdmin(request);
  const id = requireId(request.data?.id, 'document id');
  const ref = db.collection('documents').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Document not found.');
  const data = snap.data() ?? {};
  const next = data.published !== true;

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
