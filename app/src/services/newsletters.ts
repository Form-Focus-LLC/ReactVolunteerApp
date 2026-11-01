import { getNewsletterDraftFn, saveNewsletterDraftFn, sendNewsletterTestFn } from '../libs/callables';

export type NewsletterTest = {
  requestId: string; revision: number; to: string; at: string;
  status: 'pending' | 'unknown' | 'failed' | 'accepted' | 'simulated';
  campaignId: number | null; message: string;
};
export type NewsletterDraft = {
  subject: string; body: string; revision: number; lastTest: NewsletterTest | null;
  sender: { name: string; email: string }; testRecipient: string;
  configured: boolean; subscriberSendingEnabled: false;
  schedulingEnabled?: boolean;
};
export async function loadNewsletterDraft(): Promise<NewsletterDraft> {
  return (await getNewsletterDraftFn()).data as NewsletterDraft;
}
export async function saveNewsletterDraft(draft: Pick<NewsletterDraft, 'subject' | 'body' | 'revision'>) {
  return (await saveNewsletterDraftFn(draft)).data as Pick<NewsletterDraft, 'subject' | 'body' | 'revision'>;
}
export async function sendNewsletterTest(revision: number): Promise<NewsletterTest> {
  return (await sendNewsletterTestFn({ revision, requestId: crypto.randomUUID(), confirmed: true })).data as NewsletterTest;
}
