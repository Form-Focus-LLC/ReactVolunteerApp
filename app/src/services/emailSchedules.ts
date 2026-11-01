import { manageEmailScheduleFn } from '../libs/callables';
import type { EmailNode } from '../../../shared/src/newsletterDocument';
export type EmailSchedule = {
  id: string; kind: 'newsletter-test' | 'event-reminder'; ownerUid: string; to: string;
  scheduledFor: string; revision: number; status: string; message: string;
  subject?: string; body?: string; eventId?: string;
  richDoc?: EmailNode | null;
};
export async function loadEmailSchedules(): Promise<EmailSchedule[]> {
  return ((await manageEmailScheduleFn({ action: 'list' })).data as { schedules: EmailSchedule[] }).schedules;
}
export async function changeEmailSchedule(data: Record<string, unknown>) {
  return (await manageEmailScheduleFn(data)).data;
}
