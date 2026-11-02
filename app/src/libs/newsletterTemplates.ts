import { validateFieldNotes, type FieldNotesDocument } from '../../../shared/src/fieldNotes';
import { emailDocumentText, emailUrl, textEmailDocument, validateEmailDocument, type EmailNode, type EmailMark } from '../../../shared/src/newsletterDocument';

export type NewsletterTemplateContent = { version: 1; name: string; subject: string; previewText: string; richDoc: EmailNode; fieldNotes?: FieldNotesDocument | null };
export const TEMPLATE_MAX_BYTES = 160 * 1024;
export function validateNewsletterTemplate(value: unknown): NewsletterTemplateContent {
  const data = value as Partial<NewsletterTemplateContent>;
  if (!data || data.version !== 1 || typeof data.name !== 'string' || !data.name.trim() || data.name.trim().length > 100
    || typeof data.subject !== 'string' || data.subject.length > 150 || /[\x00-\x1f]/.test(data.subject)
    || typeof data.previewText !== 'string' || data.previewText.length > 160 || /[\x00-\x1f]/.test(data.previewText)) {
    throw new Error('Use a template name, a subject up to 150 characters, and preview text up to 160 characters.');
  }
  const richDoc = validateEmailDocument(data.richDoc);
  if (!emailDocumentText(richDoc).trim()) throw new Error('Add some newsletter content first.');
  const fieldNotes = data.fieldNotes ? validateFieldNotes(data.fieldNotes) : null;
  const result = { fieldNotes, version: 1 as const, name: data.name.trim(), subject: data.subject.trim(), previewText: data.previewText.trim(), richDoc };
  if (new TextEncoder().encode(JSON.stringify(result)).length > TEMPLATE_MAX_BYTES) throw new Error('The saved template is too large (160 KB maximum).');
  return result;
}

// Parse in an inert <template>. Imported scripts, styles, frames and image URLs
// never enter the live DOM. Only the existing bounded email vocabulary survives.
export function parseNewsletterTemplate(source: string, filename: string, name: string) {
  if (new TextEncoder().encode(source).length > 1024 * 1024) throw new Error('Import a file smaller than 1 MB.');
  if (/\.json$/i.test(filename)) {
    let data;
    try { data = JSON.parse(source); } catch { throw new Error('This is not a valid newsletter JSON file.'); }
    if (!data || typeof data !== 'object') throw new Error('This is not a newsletter template.');
    const richDoc = data?.type === 'doc' ? data : data?.richDoc;
    return { template: validateNewsletterTemplate({ version: 1, name, subject: data.subject || '', previewText: data.previewText || '', richDoc, fieldNotes: data.fieldNotes }), warnings: [] as string[] };
  }
  if (!/\.html?$/i.test(filename)) throw new Error('Choose an HTML (.html/.htm) or newsletter JSON (.json) file.');
  const fragment = document.createElement('template');
  fragment.innerHTML = source;
  const editable = fragment.content.querySelector('script#newsletter-data');
  if (editable) {
    let data; try { data = JSON.parse(editable.textContent || ''); } catch { throw new Error('The editable newsletter data is invalid.'); }
    const fieldNotes = validateFieldNotes(data);
    return { template: validateNewsletterTemplate({ version: 1, name, subject: data.subject || '', previewText: data.preheader || '', fieldNotes, richDoc: textEmailDocument('Field Notes newsletter') }), warnings: [] as string[] };
  }
  const subject = (fragment.content.querySelector('title')?.textContent || '').trim().slice(0, 150);
  let removedImages = 0;
  const unsafe = fragment.content.querySelectorAll('script,style,iframe,object,embed,link,meta,title,form,input,button,svg,math,video,audio');
  const removedUnsafe = unsafe.length;
  unsafe.forEach(node => node.remove());
  function inline(node: Node, marks: EmailMark[] = []): EmailNode[] {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.replace(/\s+/g, ' ') || '';
      return text ? [{ type: 'text', text, ...(marks.length ? { marks } : {}) }] : [];
    }
    if (!(node instanceof Element)) return [];
    if (node.tagName === 'BR') return [{ type: 'hardBreak' }];
    let next = [...marks];
    const mark = ({ STRONG: 'bold', B: 'bold', EM: 'italic', I: 'italic', U: 'underline', S: 'strike', DEL: 'strike' } as Record<string, string>)[node.tagName];
    if (mark && !next.some(value => value.type === mark)) next.push({ type: mark });
    if (node.tagName === 'A') {
      try { next = [...next.filter(value => value.type !== 'link'), { type: 'link', attrs: { href: emailUrl(node.getAttribute('href')) } }]; }
      catch { /* Keep the label, never an unsafe link. */ }
    }
    return [...node.childNodes].flatMap(child => inline(child, next));
  }
  function blocks(parent: ParentNode): EmailNode[] {
    const output: EmailNode[] = []; let text: EmailNode[] = [];
    const flush = () => { if (text.some(node => node.type === 'hardBreak' || node.text?.trim())) output.push({ type: 'paragraph', content: text }); text = []; };
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE || node instanceof Element && /^(A|SPAN|FONT|STRONG|B|EM|I|U|S|DEL|BR)$/.test(node.tagName) && !node.querySelector('img')) { text.push(...inline(node)); continue; }
      if (!(node instanceof Element)) continue;
      flush();
      if (node.tagName === 'IMG') {
        try {
          const src = emailUrl(node.getAttribute('src'), true), alt = node.getAttribute('alt')?.trim();
          if (!alt) throw new Error('Missing description');
          output.push({ type: 'image', attrs: { src, alt } });
        } catch { removedImages++; }
      } else if (/^H[1-6]$/.test(node.tagName)) {
        const content = [...node.childNodes].flatMap(child => inline(child));
        if (content.length) output.push({ type: 'heading', attrs: { level: node.tagName === 'H3' ? 3 : 2 }, content });
      } else if (node.tagName === 'HR') output.push({ type: 'horizontalRule' });
      else if (node.tagName === 'UL' || node.tagName === 'OL') {
        const content = [...node.children].filter(child => child.tagName === 'LI').map(child => {
          const content = blocks(child);
          if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph' });
          return { type: 'listItem', content };
        });
        if (content.length) output.push({ type: node.tagName === 'UL' ? 'bulletList' : 'orderedList', content });
      } else if (node.tagName === 'BLOCKQUOTE') {
        const content = blocks(node); if (content.length) output.push({ type: 'blockquote', content });
      } else output.push(...blocks(node));
    }
    flush(); return output;
  }
  const content = blocks(fragment.content);
  const warnings = ['HTML layouts are simplified to supported text, links, lists and images. Review the draft before saving.'];
  if (removedUnsafe) warnings.push('Active content and embedded styles were removed.');
  if (removedImages) warnings.push(`${removedImages} image(s) omitted. Images need a public tillerystreetvolunteers.org URL and an image description.`);
  return { template: validateNewsletterTemplate({ version: 1, name, subject, previewText: '', richDoc: content.length ? { type: 'doc', content } : textEmailDocument('') }), warnings };
}
