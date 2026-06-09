import {
  writeBatch, doc, collection, serverTimestamp, deleteDoc, updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { sanitizeGeoJSON } from '../utils/geojson';
import { logError } from '../utils/logError';

/**
 * Atomically deploys an uploaded overlay:
 * 1. Sanitizes the GeoJSON (trust boundary).
 * 2. Creates a published document in the `overlays` collection.
 * 3. Marks the upload as approved with traceability fields.
 */
export async function approveUpload(
  uploadId: string,
  upload: { name: string; description: string; color: string; geojson: string; featureCount: number },
  reviewerUid: string,
): Promise<string> {
  let sanitized: ReturnType<typeof sanitizeGeoJSON>;
  try {
    sanitized = sanitizeGeoJSON(JSON.parse(upload.geojson));
  } catch (err: any) {
    throw new Error(err?.message || 'Invalid GeoJSON in upload.');
  }

  const batch = writeBatch(db);

  const overlayRef = doc(collection(db, 'overlays'));
  batch.set(overlayRef, {
    name: upload.name,
    description: upload.description,
    color: upload.color,
    geojson: JSON.stringify(sanitized),
    featureCount: sanitized.features.length,
    createdAt: serverTimestamp(),
    sourceUploadId: uploadId,
    published: true,
  });

  batch.update(doc(db, 'overlayUploads', uploadId), {
    status: 'approved',
    deployedOverlayId: overlayRef.id,
    reviewedBy: reviewerUid,
    reviewedAt: serverTimestamp(),
  });

  await batch.commit();
  return overlayRef.id;
}

/**
 * Marks an upload as rejected with an optional note.
 */
export async function rejectUpload(
  uploadId: string,
  reviewerUid: string,
  note: string,
): Promise<void> {
  await updateDoc(doc(db, 'overlayUploads', uploadId), {
    status: 'rejected',
    reviewedBy: reviewerUid,
    reviewedAt: serverTimestamp(),
    ...(note.trim() ? { reviewNote: note.trim() } : {}),
  });
}

/**
 * Permanently deletes an overlay upload document.
 */
export async function deleteUpload(uploadId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'overlayUploads', uploadId));
  } catch (err) {
    logError(err, 'deleteUpload', { uploadId });
    throw err;
  }
}

/**
 * Toggles the published state of an active overlay.
 */
export async function togglePublished(overlayId: string, currentlyPublished: boolean): Promise<void> {
  await updateDoc(doc(db, 'overlays', overlayId), {
    published: !currentlyPublished,
  });
}

// import {
//   writeBatch, doc, collection, serverTimestamp, deleteDoc,
//   updateDoc,
// } from 'firebase/firestore';
// import { db } from '../firebase';
// import { sanitizeGeoJSON } from '../utils/geojson';
// import { logError } from '../utils/logError';

// /**
//  * Atomically deploys an uploaded overlay:
//  * 1. Sanitizes the GeoJSON (trust boundary).
//  * 2. Creates a document in the `overlays` collection.
//  * 3. Marks the upload as approved with traceability fields.
//  */
// export async function approveUpload(
//   uploadId: string,
//   upload: { name: string; description: string; color: string; geojson: string; featureCount: number },
//   reviewerUid: string,
// ): Promise<string> {
//   // Sanitize at the trust boundary — the overlay builder is external.
//   let sanitized: ReturnType<typeof sanitizeGeoJSON>;
//   try {
//     sanitized = sanitizeGeoJSON(JSON.parse(upload.geojson));
//   } catch (err: any) {
//     throw new Error(err?.message || 'Invalid GeoJSON in upload.');
//   }

//   const batch = writeBatch(db);

//   const overlayRef = doc(collection(db, 'overlays'));
//   batch.set(overlayRef, {
//     name: upload.name,
//     description: upload.description,
//     color: upload.color,
//     geojson: JSON.stringify(sanitized),
//     featureCount: sanitized.features.length,
//     createdAt: serverTimestamp(),
//     sourceUploadId: uploadId,
//   });

//   batch.update(doc(db, 'overlayUploads', uploadId), {
//     status: 'approved',
//     deployedOverlayId: overlayRef.id,
//     reviewedBy: reviewerUid,
//     reviewedAt: serverTimestamp(),
//   });

//   await batch.commit();
//   return overlayRef.id;
// }

// /**
//  * Marks an upload as rejected with an optional note.
//  */
// export async function rejectUpload(
//   uploadId: string,
//   reviewerUid: string,
//   note: string,
// ): Promise<void> {
//   await updateDoc(doc(db, 'overlayUploads', uploadId), {
//     status: 'rejected',
//     reviewedBy: reviewerUid,
//     reviewedAt: serverTimestamp(),
//     ...(note.trim() ? { reviewNote: note.trim() } : {}),
//   });
// }

// /**
//  * Permanently deletes an overlay upload document.
//  */
// export async function deleteUpload(uploadId: string): Promise<void> {
//   try {
//     await deleteDoc(doc(db, 'overlayUploads', uploadId));
//   } catch (err) {
//     logError(err, 'deleteUpload', { uploadId });
//     throw err;
//   }
// }