import { getDocumentContentFn } from '../libs/callables';
import { CSV_MAX_BYTES, sanitizeCsvDocument } from '@watershed/shared';

export async function prepareAdminDocument(file: File): Promise<File> {
  if (!/\.csv$/i.test(file.name)) return file;
  if (file.size > CSV_MAX_BYTES) throw new Error('CSV files must be 1 MB or smaller.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  return new File([sanitizeCsvDocument(text)], file.name, { type: 'text/csv' });
}

export async function fetchDocumentContent(doc: { id: string; storagePath?: string; inventoryPreview?: boolean }): Promise<Blob> {
  const response = await getDocumentContentFn(doc.inventoryPreview
    ? { storagePath: doc.storagePath } : { id: doc.id });
  const data = response.data as { base64: string; contentType: string; sizeBytes: number };
  if (!data || typeof data.base64 !== 'string' || data.base64.length > 14 * 1024 * 1024
    || !['application/pdf', 'image/jpeg', 'image/png', 'text/csv'].includes(data.contentType)) {
    throw new Error('The document response is invalid.');
  }
  const bytes = Uint8Array.from(atob(data.base64), char => char.charCodeAt(0));
  if (bytes.length !== data.sizeBytes) throw new Error('The document response is incomplete.');
  return new Blob([bytes], { type: data.contentType });
}
