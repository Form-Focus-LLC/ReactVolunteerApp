export type MailingTopic = 'newsletters' | 'reminders';
export type MailingGroup = { id: string; name: string };
export type MailingAudience = { topic: MailingTopic; contactIds: string[]; groupIds: string[] };
export const emptyMailingAudience = (): MailingAudience => ({ topic: 'newsletters', contactIds: [], groupIds: [] });

/** No inferred consent from membership, imports without evidence, or old status. */
export function mailingEligibility(contact: {
  status?: string; archivedAt?: unknown; unsubscribedAt?: unknown; deletedAt?: unknown;
  preferences?: Partial<Record<MailingTopic, boolean>>;
}, topic: MailingTopic): boolean {
  return contact.status === 'subscribed' && !contact.archivedAt && !contact.unsubscribedAt
    && !contact.deletedAt && contact.preferences?.[topic] === true;
}
