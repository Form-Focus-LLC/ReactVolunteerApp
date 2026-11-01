import { expect, it } from 'vitest';
import { emailDocumentHtml, emailDocumentText, textEmailDocument, validateEmailDocument, emailUrl } from '../../../shared/src/newsletterDocument';
const text = (value: string) => ({ type: 'text', text: value });
const document = (content: any[]) => ({ type: 'doc', content });
it('renders formatting, images and accessible alt text without trusting raw HTML or template syntax', () => {
  const doc = document([
    { type: 'paragraph', content: [{ ...text('<script>{{ test }}'), marks: [{ type: 'bold' }, { type: 'underline' }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [text('Bring gloves')] }] }] },
    { type: 'image', attrs: { src: 'https://tillerystreetvolunteers.org/newsletter/cleanup.png', alt: 'People "cleaning" the creek', onerror: 'alert(1)' } },
  ]);
  const html = emailDocumentHtml(doc);
  expect(html).toContain('<u><strong>'); expect(html).toContain('<ul'); expect(html).toContain('<li');
  expect(html).toContain('alt="People &quot;cleaning&quot; the creek"');
  expect(html).not.toMatch(/<script|onerror|\{\{/);
  expect(emailDocumentText(validateEmailDocument(doc))).toContain('Bring gloves');
});
it('rejects executable URLs, local/private destinations, data images and missing alt text', () => {
  for (const src of ['javascript:alert(1)', 'data:image/png;base64,aaa', 'http://example.org/a.png', 'https://localhost/a', 'https://127.0.0.1/a', 'https://169.254.169.254/a', 'https://[::1]/a', 'https://user:pass@example.org/a']) {
    expect(() => emailUrl(src, true)).toThrow();
  }
  expect(() => emailUrl('https://tracking.example.org/a.png', true)).toThrow(/tillerystreetvolunteers/);
  expect(() => emailDocumentHtml(document([{ type: 'image', attrs: { src: 'https://tillerystreetvolunteers.org/newsletter/a.png', alt: '' } }]))).toThrow(/alt text/);
  expect(() => emailDocumentHtml(document([{ type: 'paragraph', content: [{ ...text('Click'), marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }]))).toThrow();
});
it('limits images, text, nesting and unsupported nodes or marks on the backend boundary', () => {
  expect(() => validateEmailDocument(document(Array.from({ length: 9 }, () => ({ type: 'image', attrs: { src: 'https://tillerystreetvolunteers.org/newsletter/image.png', alt: 'Image' } }))))).toThrow(/eight/);
  expect(() => validateEmailDocument(textEmailDocument('a'.repeat(20001)))).toThrow(/20,000/);
  expect(() => validateEmailDocument(document([{ type: 'iframe' }]))).toThrow(/Unsupported/);
  expect(() => validateEmailDocument(document([{ type: 'paragraph', content: [{ ...text('Hi'), marks: [{ type: 'customHtml' }] }] }]))).toThrow(/Unsupported/);
  let node: any = { type: 'paragraph' }; for (let i = 0; i < 20; i++) node = { type: 'blockquote', content: [node] };
  expect(() => validateEmailDocument(document([node]))).toThrow(/complex/);
});
it('migrates legacy plain text as literal text rather than interpreting it as HTML', () => {
  const doc = textEmailDocument('<b>Legacy</b>\nSecond line');
  expect(emailDocumentText(doc)).toBe('<b>Legacy</b>\nSecond line');
  expect(emailDocumentHtml(doc)).toContain('&lt;b&gt;Legacy&lt;/b&gt;');
  expect(emailDocumentHtml(doc)).not.toContain('<b>Legacy');
});
