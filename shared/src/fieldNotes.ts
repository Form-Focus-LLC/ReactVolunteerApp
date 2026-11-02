import { emailUrl } from './newsletterDocument';

export const fieldNotesLabels = { event: 'Event invitation', impact: 'Impact snapshot', update: 'Project update', spotlight: 'Volunteer / partner spotlight', announcement: 'Announcement / training', support: 'Ways to help', photo: 'Photo story', resources: 'Resources & links' };
export type FieldNotesSectionType = keyof typeof fieldNotesLabels;
export const fieldNotesFields = ['organization', 'publication', 'tagline', 'issue', 'website', 'logo', 'logoAlt', 'headline', 'deck', 'greeting', 'intro', 'closing', 'signature', 'mailingAddress', 'subscriptionReason', 'preferences', 'contact', 'archive'] as const;
export type FieldNotesField = typeof fieldNotesFields[number];
const sectionFields = ['eyebrow', 'title', 'body', 'date', 'location', 'bring', 'button', 'url', 'period', 'value1', 'value2', 'value3', 'label1', 'label2', 'label3', 'url1', 'url2', 'url3', 'image', 'alt', 'caption'] as const;
export type FieldNotesSection = Record<string, any> & { id: string; type: FieldNotesSectionType; enabled: boolean };
export type FieldNotesDocument = Record<FieldNotesField, string> & { version: 1; sections: FieldNotesSection[] };

export function validateFieldNotes(input: unknown, readyToSend = false): FieldNotesDocument {
  const data = input as Record<string, unknown>;
  if (!data || typeof data !== 'object' || !Array.isArray(data.sections) || data.sections.length > 12
    || JSON.stringify(data).length > 80000) throw new Error('Use at most 12 Field Notes sections within 80 KB.');
  const read = (object: Record<string, unknown>, key: string, max = 2000) => {
    const value = object[key] ?? '';
    if (typeof value !== 'string' || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error(`Invalid Field Notes ${key}.`);
    return value.trim();
  };
  const document = { version: 1 } as FieldNotesDocument;
  for (const key of fieldNotesFields) document[key] = read(data, key);
  const ids = new Set<string>();
  document.sections = data.sections.map((input, index) => {
    const value = input as Record<string, unknown>;
    if (!value || typeof value !== 'object' || !Object.hasOwn(fieldNotesLabels, String(value.type)) || typeof value.enabled !== 'boolean') throw new Error('Unknown Field Notes section.');
    const id = read(value, 'id', 80) || `section-${index}`;
    if (!/^[A-Za-z0-9_-]+$/.test(id) || ids.has(id)) throw new Error('Field Notes sections need unique IDs.');
    ids.add(id);
    const section: FieldNotesSection = { id, type: value.type as FieldNotesSectionType, enabled: value.enabled };
    for (const key of sectionFields) section[key] = read(value, key);
    return section;
  });
  let images = 0;
  function checkURL(value: string, image = false) {
    if (!value) return;
    if (!image && /^\[[A-Z][A-Z0-9_]*\]$/.test(value) && !readyToSend) return;
    emailUrl(value, image);
    if (image && ++images > 8) throw new Error('Use at most eight images, including the logo.');
  }
  for (const key of ['website', 'preferences', 'contact', 'archive'] as const) checkURL(document[key]);
  checkURL(document.logo, true);
  if (document.logo && !document.logoAlt) throw new Error('Describe the Field Notes logo.');
  for (const section of document.sections) {
    if (!section.enabled) continue;
    for (const key of ['url', 'url1', 'url2', 'url3']) checkURL(section[key]);
    checkURL(section.image, true);
    if (section.image && !section.alt) throw new Error('Describe each Field Notes photo.');
    if (readyToSend && section.type === 'photo' && !section.image) throw new Error('Add a photo or hide the photo section.');
    if (readyToSend && section.button && !section.url) throw new Error('Add the section button URL or clear its text.');
  }
  if (fieldNotesText(document).length > 20000) throw new Error('Use at most 20,000 Field Notes text characters.');
  if (readyToSend) {
    if (!document.organization || !document.headline || !document.mailingAddress) throw new Error('Complete the organization, headline, and mailing address before sending.');
    const values = [...fieldNotesFields.map(key => document[key]), ...document.sections.filter(section => section.enabled).flatMap(section => sectionFields.map(key => section[key]))];
    if (values.some(value => /\[[^\]]*\]/.test(value))) throw new Error('Replace bracketed Field Notes prompts or hide unfinished sections before sending.');
  }
  return document;
}
export function fieldNotesText(data: FieldNotesDocument): string {
  return [...fieldNotesFields.filter(key => !['logo', 'logoAlt', 'preferences', 'archive'].includes(key)).map(key => data[key]),
    ...data.sections.filter(section => section.enabled).flatMap(section => sectionFields.map(key => section[key]))].filter(Boolean).join('\n\n');
}
