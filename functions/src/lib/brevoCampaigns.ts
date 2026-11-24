import { defineSecret } from 'firebase-functions/params';
import { HttpsError } from 'firebase-functions/v2/https';
import { projectId } from './environment';
import { validateEmailDocument, emailDocumentHtml, emailDocumentText, type EmailNode } from '../../../shared/src/newsletterDocument';
import { isDeliveryEvent } from '../../../shared/src/mailingPolicy';
import { validateFieldNotes, fieldNotesText, type FieldNotesDocument } from '../../../shared/src/fieldNotes';
import { fieldNotesEmail } from '../../../shared/src/fieldNotesEmail';

// Separate from the SMTP digest credential. Never bind a production key to dev.
export const brevoApiKey = process.env.WATERSHED_NEWSLETTERS_ENABLED === 'true'
  ? defineSecret('BREVO_API_KEY') : undefined;
export const newsletterSecrets = brevoApiKey ? [brevoApiKey] : [];
export const newsletterSender = {
  name: 'Friends of Tillery Fields', email: 'no-reply@tillerystreetvolunteers.org',
};
export const newsletterReplyTo = 'tilleryvolunteeradmin@gmail.com';
export const newsletterEmulated = () => process.env.FUNCTIONS_EMULATOR === 'true';
export const newsletterConfigured = () => newsletterEmulated() || !!brevoApiKey?.value().trim();

export type NewsletterContent = { subject: string; body: string; richDoc?: EmailNode | null; previewText?: string; fieldNotes?: FieldNotesDocument | null };
export function newsletterContent(data: unknown): NewsletterContent {
  const input = data as Partial<NewsletterContent> | null;
  if (typeof input?.subject !== 'string' || typeof input?.body !== 'string') {
    throw new HttpsError('invalid-argument', 'Enter a subject and message.');
  }
  const subject = input.subject.trim();
  const previewText = typeof input.previewText === 'string' ? input.previewText.trim() : '';
  if (input.previewText != null && typeof input.previewText !== 'string'
    || previewText.length > 160 || /[\x00-\x1f\x7f]/.test(previewText)) {
    throw new HttpsError('invalid-argument', 'Use preview text of at most 160 characters without control characters.');
  }
  let richDoc: EmailNode | null = null;
  let fieldNotes: FieldNotesDocument | null = null;
  try { if (input.fieldNotes != null) fieldNotes = validateFieldNotes(input.fieldNotes); }
  catch (error) { throw new HttpsError('invalid-argument', (error as Error).message); }
  try { if (input.richDoc != null) richDoc = validateEmailDocument(input.richDoc); }
  catch (error) { throw new HttpsError('invalid-argument', (error as Error).message); }
  const body = (fieldNotes ? fieldNotesText(fieldNotes) : richDoc ? emailDocumentText(richDoc) : input.body).replace(/\r\n?/g, '\n').trim();
  if (!subject || subject.length > 150 || /[\x00-\x1f\x7f]/.test(subject)
    || !body || body.length > 20000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body)) {
    throw new HttpsError('invalid-argument', 'Use a subject of 1–150 characters and a message of 1–20,000 characters without control characters.');
  }
  return { subject, body, richDoc, previewText, fieldNotes };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function newsletterHtml(content: NewsletterContent): string {
  if (content.fieldNotes) return fieldNotesEmail(content.fieldNotes, content.subject, content.previewText || '').replace(/(<body[^>]*>)/, '$1<p style="padding:12px;text-align:center;font:12px Arial,sans-serif">TEST PREVIEW — not sent to subscribers</p>');
  // Only a bounded validated document is rendered. Legacy plain text remains
  // escaped; arbitrary HTML, CSS and template variables are never accepted.
  const escape = (value: string) => escapeHtml(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
  const body = content.richDoc ? emailDocumentHtml(content.richDoc) : escape(content.body).replaceAll('\n', '<br>');
  const preheader = content.previewText ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all" aria-hidden="true">${escape(content.previewText)}</div>` : '';
  return `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#243b2b;line-height:1.6;max-width:640px;margin:24px auto;padding:16px">${preheader}<p>TEST PREVIEW — not sent to subscribers</p><h1>${escape(content.subject)}</h1><div>${body}</div><hr><p>${newsletterSender.name}</p><p>This preview was requested by the administrator receiving it.</p></body></html>`;
}

export class BrevoFailure extends Error {
  providerOperation?: string;
  constructor(public readonly definite: boolean, message: string, public readonly statusCode?: number, cause?: unknown) { super(message, { cause }); }
}

/** Fixed origin, no redirects, no retries and no provider response/secret logging. */
export async function brevo<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  if (newsletterEmulated()) throw new Error('Network access is prohibited in newsletter emulator runs.');
  const key = brevoApiKey?.value().trim();
  if (!key) throw new BrevoFailure(true, 'The Brevo API key is not configured for this backend.');
  let response: Response;
  try {
    response = await fetch(`https://api.brevo.com/v3/${path}`, {
      method, redirect: 'error',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (cause) {
    const error = new BrevoFailure(false, 'Brevo did not confirm the result. Check the campaign in Brevo before trying again.', undefined, cause);
    error.providerOperation = `${method} ${path.split('?')[0].split('/').map(part => /^[A-Za-z]+$/.test(part) ? part : ':id').join('/')}`;
    throw error;
  }
  if (!response.ok) {
    await response.body?.cancel();
    const definite = response.status >= 400 && response.status < 500 && response.status !== 408;
    const message = response.status === 401 || response.status === 403
      ? 'Brevo rejected access. Check the API key permissions and authorized-IP settings.'
      : response.status === 429 ? 'Brevo has reached a rate limit. Try again later.'
        : response.status === 400 ? 'Brevo rejected the test. Check the sender, campaign and your test-list address in Brevo.'
          : 'Brevo could not confirm this request. Check its campaign activity before retrying.';
    const error = new BrevoFailure(definite, message, response.status);
    error.providerOperation = `${method} ${path.split('?')[0].split('/').map(part => /^[A-Za-z]+$/.test(part) ? part : ':id').join('/')}`;
    throw error;
  }
  if (response.status === 204) return undefined as T;
  try { return await response.json() as T; }
  catch (cause) { throw new BrevoFailure(false, 'Brevo returned an unreadable response. Check its campaign activity before retrying.', undefined, cause); }
}

export async function checkNewsletterSender(): Promise<void> {
  if (newsletterEmulated()) return;
  const data = await brevo<{ senders?: { email: string; active: boolean }[] }>('senders');
  if (!data.senders?.some(sender => sender.email === newsletterSender.email && sender.active === true)) {
    throw new BrevoFailure(true, 'The configured newsletter sender is not active in Brevo.');
  }
}

export async function createNewsletterTest(content: NewsletterContent, requestId: string): Promise<number> {
  if (newsletterEmulated()) return 1;
  const result = await brevo<{ id: number }>('emailCampaigns', {
    name: `[TEST ${projectId}] ${requestId}`, sender: newsletterSender,
    replyTo: newsletterReplyTo,
    subject: `[TEST] ${content.subject}`, htmlContent: newsletterHtml(content),
    // Deliberately no recipients, schedule or sendNow endpoint in this release.
  });
  if (!Number.isSafeInteger(result.id) || result.id <= 0) throw new BrevoFailure(false, 'Brevo did not return a campaign ID. Check Brevo before retrying.');
  return result.id;
}

export async function sendNewsletterTestCampaign(campaignId: number, to: string): Promise<void> {
  // Empty emailTo would send to the ENTIRE Brevo test list. Fail closed.
  if (!Number.isSafeInteger(campaignId) || campaignId <= 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new BrevoFailure(true, 'A valid campaign and verified administrator email are required.');
  }
  if (newsletterEmulated()) return;
  await brevo(`emailCampaigns/${campaignId}/sendTest`, { emailTo: [to] });
}

export async function sendEventReminderTest(to: string, subject: string, text: string, requestId: string): Promise<string> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new BrevoFailure(true, 'A verified recipient is required.');
  if (newsletterEmulated()) return 'emulated-reminder';
  const result = await brevo<{ messageId?: string }>('smtp/email', {
    sender: newsletterSender, to: [{ email: to }], subject: `[TEST] ${subject}`,
    textContent: text, headers: { 'IdempotencyKey': requestId }, tags: ['dev-event-reminder'],
  });
  if (!result.messageId) throw new BrevoFailure(false, 'Brevo did not confirm the reminder. Do not automatically retry.');
  return result.messageId;
}

export type RecipientEvent = { status: string; at: string };
/** Read-only reports; never return another recipient's events or tracking IPs. */
export async function readRecipientEvents(to: string, messageId?: string, campaignId?: number): Promise<{ events: RecipientEvent[]; limited: boolean }> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new BrevoFailure(true, 'Invalid recipient.');
  if (newsletterEmulated()) return { events: [], limited: false };
  const events: RecipientEvent[] = [];
  const add = (status: unknown, at: unknown) => {
    if (isDeliveryEvent(status) && typeof at === 'string' && Number.isFinite(Date.parse(at))) events.push({ status, at: new Date(at).toISOString() });
  };
  if (messageId) {
    const query = new URLSearchParams({ email: to, messageId, days: '90', limit: '100', sort: 'desc' });
    const report = await brevo<{ events?: { email?: string; messageId?: string; event?: string; date?: string }[] }>(`smtp/statistics/events?${query}`);
    for (const event of report.events || []) if (event.email?.toLowerCase() === to && event.messageId === messageId) add(event.event, event.date);
    return { events, limited: (report.events?.length || 0) >= 100 };
  }
  if (!Number.isSafeInteger(campaignId) || !campaignId || campaignId < 1) return { events, limited: false };
  try {
    const report = await brevo<{ email?: string; statistics?: Record<string, { campaignId?: number; eventTime?: string; links?: { eventTime?: string }[] }[]> }>(`contacts/${encodeURIComponent(to)}?identifierType=email_id`);
    if (report.email?.toLowerCase() !== to) return { events, limited: false };
    for (const status of ['messagesSent', 'delivered', 'hardBounces', 'softBounces', 'unsubscriptions', 'complaints']) {
      for (const event of report.statistics?.[status] || []) {
        if (event.campaignId !== campaignId) continue;
        add(status, event.eventTime);
      }
    }
  } catch (error) {
    if (!(error instanceof BrevoFailure) || error.statusCode !== 404) throw error;
    // A campaign test recipient is not necessarily a Brevo contact.
  }
  return { events: events.slice(0, 100), limited: events.length > 100 };
}
