import type { MailingTopic } from './mailingAudience';

// Legacy suppression records are global. New newsletter opt-outs are scoped.
export function mailingSuppressed(value: { scope?: string } | undefined, topic: MailingTopic): boolean {
  return !!value && (value.scope !== 'newsletters' || topic === 'newsletters');
}

export function isDeliveryEvent(status: unknown): status is string {
  return typeof status === 'string' && [
    'sent', 'request', 'messagesSent', 'delivered', 'hardBounce', 'hardBounces',
    'hard_bounce', 'softBounce', 'softBounces', 'soft_bounce', 'blocked', 'invalid',
    'deferred', 'error', 'unsubscribed', 'unsubscribe', 'unsubscriptions', 'spam', 'complaints',
  ].includes(status);
}

export function newsletterSuppressionScope(event: string): 'newsletters' | 'all' | null {
  if (['unsubscribed', 'unsubscribe', 'spam', 'provider-blocked'].includes(event)) return 'newsletters';
  if (['hardBounce', 'hard_bounce', 'invalid'].includes(event)) return 'all';
  return null;
}
