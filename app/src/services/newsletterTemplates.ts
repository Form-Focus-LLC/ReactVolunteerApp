import { ref, list, getMetadata, getBytes, uploadBytes, deleteObject } from 'firebase/storage';
import { auth, storage } from '@runtime/firebase';
import { TEMPLATE_MAX_BYTES, validateNewsletterTemplate, type NewsletterTemplateContent } from '../libs/newsletterTemplates';

export type NewsletterTemplateItem = { path: string; name: string; subject: string; createdAt: string };
const prefix = 'newsletterTemplates/';
function templateRef(path: string) {
  if (!/^newsletterTemplates\/[0-9]{13}-[a-f0-9-]{36}\.json$/.test(path)) throw new Error('Invalid newsletter template.');
  return ref(storage, path);
}
export async function listNewsletterTemplates(pageToken?: string) {
  const page = await list(ref(storage, prefix), { maxResults: 20, ...(pageToken ? { pageToken } : {}) });
  const items = await Promise.all(page.items.map(async item => {
    const data = await getMetadata(item);
    return { path: item.fullPath, name: data.customMetadata?.name || 'Untitled template', subject: data.customMetadata?.subject || '', createdAt: data.timeCreated };
  }));
  return { items, nextPageToken: page.nextPageToken || null };
}
export async function saveNewsletterTemplate(value: NewsletterTemplateContent) {
  const template = validateNewsletterTemplate(value);
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in before saving a template.');
  const path = `${prefix}${String(9999999999999 - Date.now()).padStart(13, '0')}-${crypto.randomUUID()}.json`;
  await uploadBytes(templateRef(path), new TextEncoder().encode(JSON.stringify(template)), {
    contentType: 'application/json', cacheControl: 'private, no-store', contentDisposition: 'attachment; filename="newsletter-template.json"',
    customMetadata: { name: template.name, subject: template.subject, createdBy: uid },
  });
  return path;
}
export async function loadNewsletterTemplate(path: string) {
  // Authenticated byte reads honor Storage rules. Never create/share download-token URLs.
  const bytes = await getBytes(templateRef(path), TEMPLATE_MAX_BYTES);
  return validateNewsletterTemplate(JSON.parse(new TextDecoder().decode(bytes)));
}
export async function deleteNewsletterTemplate(path: string) { await deleteObject(templateRef(path)); }
export function readTemplateFile(file: File): Promise<string> {
  if (file.size > 1024 * 1024) return Promise.reject(new Error('Import a file smaller than 1 MB.'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read this file.')); reader.readAsText(file);
  });
}
