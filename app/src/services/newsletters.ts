import { getNewsletterDraftFn, saveNewsletterDraftFn, sendNewsletterTestFn, sendNewsletterFn } from '../libs/callables';
import type { MailingAudience } from '../../../shared/src/mailingAudience';
import type { FieldNotesDocument } from '../../../shared/src/fieldNotes';
import type { EmailNode } from '../../../shared/src/newsletterDocument';

export type NewsletterTest = {
  requestId: string; revision: number; to: string; at: string;
  status: 'pending' | 'unknown' | 'failed' | 'accepted' | 'simulated';
  campaignId: number | null; message: string;
};
export type NewsletterDraft = {
  subject: string; body: string; revision: number; lastTest: NewsletterTest | null;
  sender: { name: string; email: string }; testRecipient: string;
  configured: boolean; testSendingEnabled?: boolean; subscriberSendingEnabled: boolean;
  lastSend?: Omit<NewsletterTest, 'to'> & { count: number };
  schedulingEnabled?: boolean;
  audience?: MailingAudience;
  richDoc?: EmailNode | null;
  previewText?: string;
  fieldNotes?: FieldNotesDocument | null;
};
export async function loadNewsletterDraft(): Promise<NewsletterDraft> {
  return (await getNewsletterDraftFn()).data as NewsletterDraft;
}
export async function saveNewsletterDraft(draft: Pick<NewsletterDraft, 'subject' | 'body' | 'revision' | 'audience' | 'richDoc' | 'previewText' | 'fieldNotes'>) {
  return (await saveNewsletterDraftFn(draft)).data as Pick<NewsletterDraft, 'subject' | 'body' | 'revision' | 'audience' | 'richDoc' | 'previewText' | 'fieldNotes'>;
}

export type NewsletterHistoryKind = 'newsletters' | 'tests';
export type NewsletterHistoryCursor = { at: string; id: string };
export type NewsletterHistoryItem = { id: string; kind: NewsletterHistoryKind; subject: string; revision: number;
  at: string | null; status: NewsletterTest['status']; campaignId: number | null; count: number; to: string; message: string; hasSnapshot: boolean };
export type NewsletterHistoryDetail = NewsletterHistoryItem & { content: Pick<NewsletterDraft, 'subject' | 'body' | 'richDoc' | 'previewText' | 'fieldNotes'> | null };
export async function loadNewsletterHistory(kind: NewsletterHistoryKind, cursor: NewsletterHistoryCursor | null = null) {
  return (await getNewsletterDraftFn({ view: 'history', kind, cursor })).data as { items: NewsletterHistoryItem[]; nextCursor: NewsletterHistoryCursor | null };
}
export async function loadNewsletterHistoryDetail(kind: NewsletterHistoryKind, id: string) {
  return (await getNewsletterDraftFn({ view: 'history-detail', kind, id })).data as NewsletterHistoryDetail;
}
export async function sendNewsletterTest(revision: number): Promise<NewsletterTest> {
  return (await sendNewsletterTestFn({ revision, requestId: crypto.randomUUID(), confirmed: true })).data as NewsletterTest;
}
export async function sendNewsletter(revision: number): Promise<NonNullable<NewsletterDraft['lastSend']>> {
  return (await sendNewsletterFn({ revision, requestId: crypto.randomUUID(), confirmed: true })).data as NonNullable<NewsletterDraft['lastSend']>;
}
