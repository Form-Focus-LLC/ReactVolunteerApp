import { listPublicUpdatesFn, publishAnnouncementFn, publishNewsletterToSiteFn, unpublishPublicUpdateFn } from '../libs/callables';

export type PublicUpdate = {
  id: string;
  kind: 'announcement' | 'newsletter';
  title: string;
  body: string;
  previewText: string;
  publishedAt: string;
};
export type PublicUpdatesCursor = { id: string; publishedAt: string };
export type PublicUpdatesPage = { items: PublicUpdate[]; nextCursor: PublicUpdatesCursor | null };

export async function listPublicUpdates(cursor: PublicUpdatesCursor | null = null): Promise<PublicUpdatesPage> {
  return (await listPublicUpdatesFn({ cursor })).data as PublicUpdatesPage;
}
export async function publishAnnouncement(title: string, body: string, requestId: string): Promise<{ id: string }> {
  return (await publishAnnouncementFn({ title, body, requestId })).data as { id: string };
}
export async function publishNewsletterToSite(attemptId: string): Promise<{ id: string }> {
  return (await publishNewsletterToSiteFn({ attemptId })).data as { id: string };
}
export async function unpublishPublicUpdate(id: string): Promise<void> {
  await unpublishPublicUpdateFn({ id });
}
