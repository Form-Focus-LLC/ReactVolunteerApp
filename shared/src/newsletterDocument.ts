/** Small, bounded email vocabulary. Never accept arbitrary HTML or CSS. */
export type EmailMark = { type: string; attrs?: { href: string } };
export type EmailNode = { type: string; text?: string; attrs?: Record<string, string | number>; marks?: EmailMark[]; content?: EmailNode[] };
export const emailEscape = (text: string) => text.replace(/[&<>"'{}]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;', '}': '&#125;' })[c]!);
const NEWSLETTER_IMAGE_HOSTS = new Set(['tillerystreetvolunteers.org']);

export function emailUrl(input: unknown, image = false): string {
  if (typeof input !== 'string' || input.length > 2048 || /[\x00-\x20{}]/.test(input)) throw new Error('Use a public HTTPS URL without spaces or template variables.');
  if (!image && /^mailto:[^\s@?]+@[^\s@?]+\.[^\s@?]+$/.test(input)) return input;
  let url: URL;
  try { url = new URL(input); } catch { throw new Error('Enter a valid public HTTPS URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')
    || !url.hostname.includes('.') || /^[\d.]+$/.test(url.hostname) || url.hostname.includes(':')
    || /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(url.hostname)) throw new Error('Use a public HTTPS URL, not a local address or embedded image.');
  if (image && !NEWSLETTER_IMAGE_HOSTS.has(url.hostname)) {
    throw new Error('Newsletter images must be published on tillerystreetvolunteers.org.');
  }
  return url.href;
}

export function textEmailDocument(body: string): EmailNode {
  return { type: 'doc', content: body.split('\n').map(text => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })) };
}

export function validateEmailDocument(input: unknown): EmailNode {
  if (JSON.stringify(input)?.length > 120000) throw new Error('Formatted message is too large (120 KB maximum).');
  let nodes = 0, images = 0, characters = 0;
  const inline = new Set(['text', 'hardBreak']);
  const block = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'image']);
  function read(value: any, parent: string, depth: number): EmailNode {
    if (!value || typeof value !== 'object' || ++nodes > 2000 || depth > 12) throw new Error('Message structure is too complex.');
    const type = value.type;
    const allowed = parent === '' ? type === 'doc'
      : ['paragraph', 'heading'].includes(parent) ? inline.has(type)
        : ['bulletList', 'orderedList'].includes(parent) ? type === 'listItem' : block.has(type);
    if (!allowed) throw new Error('Unsupported email formatting.');
    const node: EmailNode = { type };
    if (type === 'text') {
      if (typeof value.text !== 'string' || !value.text || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value.text)) throw new Error('Invalid message text.');
      characters += value.text.length;
      if (characters > 20000) throw new Error('Use at most 20,000 message characters.');
      node.text = value.text;
      if (value.marks !== undefined) {
        if (!Array.isArray(value.marks) || value.marks.length > 5) throw new Error('Invalid text formatting.');
        node.marks = value.marks.map((mark: any): EmailMark => {
          if (!['bold', 'italic', 'underline', 'strike', 'link'].includes(mark?.type)) throw new Error('Unsupported text formatting.');
          return mark.type === 'link' ? { type: 'link', attrs: { href: emailUrl(mark.attrs?.href) } } : { type: mark.type };
        });
      }
    } else if (type === 'image') {
      if (++images > 8) throw new Error('Use at most eight images per message.');
      const alt = typeof value.attrs?.alt === 'string' ? value.attrs.alt.trim() : '';
      if (!alt || alt.length > 300 || /[\x00-\x1f]/.test(alt)) throw new Error('Every image needs descriptive alt text (1–300 characters).');
      node.attrs = { src: emailUrl(value.attrs?.src, true), alt };
    } else if (type === 'heading') {
      if (![2, 3].includes(value.attrs?.level)) throw new Error('Choose heading 2 or 3.');
      node.attrs = { level: value.attrs.level };
    } else if (type === 'orderedList') {
      const start = value.attrs?.start ?? 1;
      if (!Number.isSafeInteger(start) || start < 1 || start > 1000) throw new Error('Invalid list numbering.');
      node.attrs = { start };
    }
    if (['text', 'hardBreak', 'horizontalRule', 'image'].includes(type)) {
      if (value.content?.length) throw new Error('Invalid nested message content.');
    } else {
      if (value.content !== undefined && !Array.isArray(value.content)) throw new Error('Invalid message structure.');
      node.content = (value.content || []).map((child: unknown) => read(child, type, depth + 1));
      if (['doc', 'bulletList', 'orderedList', 'listItem', 'blockquote'].includes(type) && !node.content?.length) throw new Error('Empty message structure.');
      if (type === 'listItem' && node.content?.[0]?.type !== 'paragraph') throw new Error('List items must start with a paragraph.');
    }
    return node;
  }
  return read(input, '', 0);
}

export function emailDocumentText(node: EmailNode): string {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'image') return `[Image: ${node.attrs?.alt}]`;
  return (node.content || []).map(emailDocumentText).join(['paragraph', 'heading'].includes(node.type) ? '' : '\n');
}

/** Accepts validated data, revalidates at the HTML boundary for defense in depth. */
export function emailDocumentHtml(input: unknown): string {
  const document = validateEmailDocument(input);
  function render(node: EmailNode): string {
    if (node.type === 'text') {
      let html = emailEscape(node.text || '');
      for (const mark of node.marks || []) {
        if (mark.type === 'link') html = `<a href="${emailEscape(mark.attrs!.href)}" target="_blank" rel="noopener noreferrer" style="color:#065f46;text-decoration:underline">${html}</a>`;
        else { const tag = { bold: 'strong', italic: 'em', underline: 'u', strike: 's' }[mark.type]!; html = `<${tag}>${html}</${tag}>`; }
      }
      return html;
    }
    if (node.type === 'hardBreak') return '<br>';
    if (node.type === 'horizontalRule') return '<hr style="border:0;border-top:1px solid #9ca3af;margin:16px 0">';
    if (node.type === 'image') return `<img src="${emailEscape(String(node.attrs!.src))}" alt="${emailEscape(String(node.attrs!.alt))}" width="600" referrerpolicy="no-referrer" style="display:block;max-width:100%;height:auto;margin:12px 0;border:0">`;
    const children = (node.content || []).map(render).join('');
    switch (node.type) {
      case 'doc': return children;
      case 'paragraph': return `<p style="margin:0 0 12px;white-space:pre-wrap">${children || '<br>'}</p>`;
      case 'heading': return `<h${node.attrs!.level} style="margin:18px 0 12px;font-size:${node.attrs!.level === 2 ? 24 : 20}px;font-weight:bold">${children}</h${node.attrs!.level}>`;
      case 'bulletList': return `<ul style="list-style-type:disc;padding-left:24px;margin:12px 0">${children}</ul>`;
      case 'orderedList': return `<ol start="${node.attrs!.start}" style="list-style-type:decimal;padding-left:24px;margin:12px 0">${children}</ol>`;
      case 'listItem': return `<li style="margin:6px 0">${children}</li>`;
      case 'blockquote': return `<blockquote style="border-left:3px solid #6b7280;padding-left:16px;margin:12px 0">${children}</blockquote>`;
      default: throw new Error('Unsupported email node.');
    }
  }
  return render(document);
}
