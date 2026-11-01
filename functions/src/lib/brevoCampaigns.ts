import { defineSecret } from 'firebase-functions/params';
import { HttpsError } from 'firebase-functions/v2/https';
import { projectId } from './environment';

// Separate from the SMTP digest credential. Never bind a production key to dev.
export const brevoApiKey = process.env.WATERSHED_NEWSLETTERS_ENABLED === 'true'
  ? defineSecret('BREVO_API_KEY') : undefined;
export const newsletterSecrets = brevoApiKey ? [brevoApiKey] : [];
export const newsletterSender = {
  name: 'Friends of Tillery Street', email: 'no-reply@tillerystreetvolunteers.org',
};
export const newsletterEmulated = () => process.env.FUNCTIONS_EMULATOR === 'true';
export const newsletterConfigured = () => newsletterEmulated() || !!brevoApiKey?.value().trim();

export type NewsletterContent = { subject: string; body: string };
export function newsletterContent(data: unknown): NewsletterContent {
  const input = data as Partial<NewsletterContent> | null;
  if (typeof input?.subject !== 'string' || typeof input?.body !== 'string') {
    throw new HttpsError('invalid-argument', 'Enter a subject and message.');
  }
  const subject = input.subject.trim();
  const body = input.body.replace(/\r\n?/g, '\n').trim();
  if (!subject || subject.length > 150 || /[\x00-\x1f\x7f]/.test(subject)
    || !body || body.length > 20000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body)) {
    throw new HttpsError('invalid-argument', 'Use a subject of 1–150 characters and a message of 1–20,000 characters without control characters.');
  }
  return { subject, body };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function newsletterHtml(content: NewsletterContent): string {
  // Treat all editor input as text, including Brevo template syntax. No remote
  // images, arbitrary HTML, template variables or recipient data are accepted.
  const escape = (value: string) => escapeHtml(value).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
  return `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#243b2b;line-height:1.6;max-width:640px;margin:24px auto;padding:16px"><p>TEST PREVIEW — not sent to subscribers</p><h1>${escape(content.subject)}</h1><div>${escape(content.body).replaceAll('\n', '<br>')}</div><hr><p>${newsletterSender.name}</p><p>This preview was requested by the administrator receiving it.</p></body></html>`;
}

export class BrevoFailure extends Error {
  constructor(public readonly definite: boolean, message: string) { super(message); }
}

/** Fixed origin, no redirects, no retries and no provider response/secret logging. */
async function brevo<T>(path: string, body?: unknown): Promise<T> {
  if (newsletterEmulated()) throw new Error('Network access is prohibited in newsletter emulator runs.');
  const key = brevoApiKey?.value().trim();
  if (!key) throw new BrevoFailure(true, 'The Brevo API key is not configured for this backend.');
  let response: Response;
  try {
    response = await fetch(`https://api.brevo.com/v3/${path}`, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15000),
    });
  } catch { throw new BrevoFailure(false, 'Brevo did not confirm the result. Check the campaign in Brevo before trying again.'); }
  if (!response.ok) {
    await response.body?.cancel();
    const definite = response.status >= 400 && response.status < 500 && response.status !== 408;
    const message = response.status === 401 || response.status === 403
      ? 'Brevo rejected access. Check the API key permissions and authorized-IP settings.'
      : response.status === 429 ? 'Brevo has reached a rate limit. Try again later.'
        : response.status === 400 ? 'Brevo rejected the test. Check the sender, campaign and your test-list address in Brevo.'
          : 'Brevo could not confirm this request. Check its campaign activity before retrying.';
    throw new BrevoFailure(definite, message);
  }
  if (response.status === 204) return undefined as T;
  try { return await response.json() as T; }
  catch { throw new BrevoFailure(false, 'Brevo returned an unreadable response. Check its campaign activity before retrying.'); }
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
