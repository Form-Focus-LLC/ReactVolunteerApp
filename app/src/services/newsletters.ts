import { getNewsletterDraftFn, saveNewsletterDraftFn, sendNewsletterTestFn, sendNewsletterFn } from '../libs/callables';
import type { MailingAudience } from '../../../shared/src/mailingAudience';
import type { EmailNode } from '../../../shared/src/newsletterDocument';

export type NewsletterTest = {
  requestId: string; revision: number; to: string; at: string;
  status: 'pending' | 'unknown' | 'failed' | 'accepted' | 'simulated';
  campaignId: number | null; message: string;
};
export type NewsletterDraft = {
  subject: string; body: string; revision: number; lastTest: NewsletterTest | null;
  sender: { name: string; email: string }; testRecipient: string;
  configured: boolean; subscriberSendingEnabled: boolean;
  lastSend?: Omit<NewsletterTest, 'to'> & { count: number };
  schedulingEnabled?: boolean;
  audience?: MailingAudience;
  richDoc?: EmailNode | null;
};
export async function loadNewsletterDraft(): Promise<NewsletterDraft> {
  return (await getNewsletterDraftFn()).data as NewsletterDraft;
}
export async function saveNewsletterDraft(draft: Pick<NewsletterDraft, 'subject' | 'body' | 'revision' | 'audience' | 'richDoc'>) {
  return (await saveNewsletterDraftFn(draft)).data as Pick<NewsletterDraft, 'subject' | 'body' | 'revision' | 'audience' | 'richDoc'>;
}
export async function sendNewsletterTest(revision: number): Promise<NewsletterTest> {
  return (await sendNewsletterTestFn({ revision, requestId: crypto.randomUUID(), confirmed: true })).data as NewsletterTest;
}
export async function sendNewsletter(revision: number): Promise<NonNullable<NewsletterDraft['lastSend']>> {
  return (await sendNewsletterFn({ revision, requestId: crypto.randomUUID(), confirmed: true })).data as NonNullable<NewsletterDraft['lastSend']>;
}
