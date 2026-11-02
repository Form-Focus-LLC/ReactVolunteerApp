import { expect, it } from 'vitest';
import { parseNewsletterTemplate, validateNewsletterTemplate } from '../../src/libs/newsletterTemplates';
import { emailDocumentHtml, textEmailDocument } from '../../../shared/src/newsletterDocument';
import { fieldNotesStarter } from '../../../shared/src/fieldNotesStarter';
import { validateFieldNotes } from '../../../shared/src/fieldNotes';
import { fieldNotesEmail } from '../../../shared/src/fieldNotesEmail';
import path from 'node:path';
import { readFileSync } from 'node:fs';

it('imports supported HTML without scripts, unsafe links, external images or arbitrary styles', () => {
  const result = parseNewsletterTemplate('<script>window.bad=true</script><style>body{display:none}</style><h1>Hello</h1><p><strong>Neighbors</strong> <a href="javascript:alert(1)">link</a></p><img src="https://tracker.example.org/pixel" alt="tracker"><img src="https://tillerystreetvolunteers.org/photo.png" alt="Creek">', 'issue.html', 'Issue');
  const html = emailDocumentHtml(result.template.richDoc);
  expect(html).toContain('<strong>Neighbors</strong>'); expect(html).toContain('photo.png');
  expect(html).not.toMatch(/javascript:|<script|<style|tracker.example.org|window.bad/);
  expect(result.warnings.join(' ')).toContain('1 image(s) omitted');
});
it('restores the supplied editable HTML as structured Field Notes without running its scripts', () => {
  const source = readFileSync(path.resolve(process.cwd(), '../docs/design/newsletter/newsletter-editor.html'), 'utf8');
  const result = parseNewsletterTemplate(source, 'newsletter-editor.html', 'Field Notes');
  expect(result.template.fieldNotes?.sections).toHaveLength(8);
  expect(result.template.subject).toBe(fieldNotesStarter.subject);
  const html = fieldNotesEmail(result.template.fieldNotes, result.template.subject, result.template.previewText);
  expect(html).toContain('background-color:#24402c'); expect(html).toContain('OUR SHARED IMPACT');
  expect(html).not.toContain('<script');
});
it('round-trips a saved template and rejects invalid files and unsafe JSON documents', () => {
  const value = validateNewsletterTemplate({ version: 1, name: 'Reusable', subject: 'An update', previewText: 'Hello', richDoc: textEmailDocument('A message') });
  expect(parseNewsletterTemplate(JSON.stringify(value), 'copy.json', 'Reusable').template).toEqual(value);
  expect(() => parseNewsletterTemplate('{}', 'bad.json', 'Broken')).toThrow();
  expect(() => parseNewsletterTemplate('content', 'document.pdf', 'Broken')).toThrow(/HTML/);
  expect(() => validateNewsletterTemplate({ ...value, richDoc: { type: 'doc', content: [{ type: 'iframe' }] } })).toThrow();
});
it('validates Field Notes limits and preserves only the controlled unsubscribe link', () => {
  const data = validateFieldNotes(fieldNotesStarter);
  expect(() => validateFieldNotes(data, true)).toThrow();
  expect(() => validateFieldNotes({ ...data, sections: Array(13).fill(data.sections[0]) })).toThrow(/12/);
  expect(() => validateFieldNotes({ ...data, logo: 'https://tracking.example.org/a.png', logoAlt: 'Logo' })).toThrow();
  const html = fieldNotesEmail({ ...data, organization: '<script>{{ contact.EMAIL }}</script>', unsubscribe: 'https://attacker.example.org' }, 'Subject', 'Preview', true);
  expect(html).not.toContain('<script>'); expect(html).not.toContain('attacker.example.org');
  expect(html).toContain('&#123;&#123; contact.EMAIL');
  expect(html.match(/\{\{ contact\./g)).toHaveLength(1);
  expect(html).toContain('{{ contact.NEWSLETTER_UNSUBSCRIBE_URL }}');
});
